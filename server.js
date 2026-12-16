const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const { chromium } = require('playwright-core');
const ffmpegPath = require('ffmpeg-static');
const YTDLP_PATH = path.join(__dirname, 'bin', 'yt-dlp.exe');

const app = express();
const PORT = process.env.PORT || 3456;

const ROOT_DIR = __dirname;
const NEWSYNC_SRC_DIR = path.resolve(ROOT_DIR, '../NewSync/src');
const SING_DIR = path.resolve(ROOT_DIR, '../sing');
const LOCAL_LYRICS_DIR = path.resolve(ROOT_DIR, '../NewSync/local lyric');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const OUTPUT_DIR = path.join(ROOT_DIR, 'output');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(ROOT_DIR, 'public')));
app.use('/newsync', express.static(NEWSYNC_SRC_DIR));
app.use('/sing', express.static(SING_DIR));
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/output', express.static(OUTPUT_DIR));

const KPOE_SERVERS = [
  'https://lyricsplus.prjktla.my.id',
  'https://lyricsplus.binimum.org',
  'https://lyricsplus.atomix.one',
  'https://lyricsplus-seven.vercel.app',
  'https://lyricsplus.prjktla.workers.dev'
];

const UNISON_BASE_URLS = [
  'https://unison.betterlyrics.org',
  'https://unison.boidu.dev'
];

const LRCRED_BASE_URL = 'https://lrc.red/api/v1';
const KUGOU_SEARCH_URL = 'https://lyrics.kugou.com/search';
const KUGOU_DOWNLOAD_URL = 'https://lyrics.kugou.com/download';

// Detect best available hardware H.264 encoder in ffmpeg-static
function detectBestEncoder() {
  const candidates = [
    { name: 'h264_nvenc', label: 'NVIDIA NVENC (GPU)', args: ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '16', '-pix_fmt', 'yuv420p'] },
    { name: 'h264_amf', label: 'AMD AMF (GPU)', args: ['-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', '16', '-qp_p', '16', '-pix_fmt', 'yuv420p'] },
    { name: 'h264_qsv', label: 'Intel QSV (GPU)', args: ['-c:v', 'h264_qsv', '-global_quality', '18', '-pix_fmt', 'yuv420p'] },
    { name: 'h264_mf', label: 'Windows Media Foundation (GPU)', args: ['-c:v', 'h264_mf', '-b:v', '18M', '-pix_fmt', 'yuv420p'] }
  ];

  for (const enc of candidates) {
    try {
      execFileSync(
        ffmpegPath,
        ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=256x256:d=0.1', '-frames:v', '1', '-c:v', enc.name, '-f', 'null', '-'],
        { timeout: 4000, stdio: 'ignore' }
      );
      return enc;
    } catch (_) {
      // Encoder not available on this hardware
    }
  }
  return {
    name: 'libx264',
    label: 'CPU libx264 (veryfast)',
    args: ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p']
  };
}

// Detect actual GPU name on Windows (fast via nvidia-smi, fallback to PowerShell)
function detectGpuName() {
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=name', '--format=csv,noheader'], {
      timeout: 3000,
      encoding: 'utf8'
    }).trim();
    if (out) return out.split(/\r?\n/)[0].trim();
  } catch (_) {}
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name)'], {
      timeout: 5000,
      encoding: 'utf8'
    }).trim();
    if (out) return out;
  } catch (_) {}
  return 'Hardware GPU';
}

const DETECTED_GPU_NAME = detectGpuName();
const DETECTED_ENCODER = detectBestEncoder();
console.log(`[GPU] ${DETECTED_GPU_NAME} | [Encoder] ${DETECTED_ENCODER.label} (${DETECTED_ENCODER.name})`);

// Multer storage
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const id = crypto.randomBytes(6).toString('hex');
    cb(null, `${Date.now()}-${id}${ext}`);
  }
});
const upload = multer({ storage });

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.LocalAppData || '', 'Google\\Chrome\\Application\\chrome.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft\\Edge\\Application\\msedge.exe'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft\\Edge\\Application\\msedge.exe')
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

// System info (GPU & encoder)
app.get('/api/system', (_req, res) => {
  res.json({
    gpuName: DETECTED_GPU_NAME,
    encoder: DETECTED_ENCODER.name,
    encoderLabel: DETECTED_ENCODER.label
  });
});

// Proxy external images (so WebGL dynamicBkg.js never hits CORS errors)
app.get('/api/proxy-image', async (req, res) => {
  try {
    const targetUrl = req.query.url;
    if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
      return res.status(400).send('Invalid URL');
    }
    const resp = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (!resp.ok) return res.status(resp.status).send('Image fetch failed');
    const contentType = resp.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await resp.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

// Extract videoId from YouTube / YouTube Music URL
function extractVideoId(urlStr) {
  if (!urlStr) return null;
  const trimmed = urlStr.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    if (u.hostname.includes('youtu.be')) return u.pathname.slice(1).split('/')[0];
    return u.searchParams.get('v');
  } catch (_) {
    const m = trimmed.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    return m ? m[1] : null;
  }
}

// Fetch YouTube Music metadata via Innertube / oEmbed
app.post('/api/ytmusic/info', async (req, res) => {
  try {
    const videoId = extractVideoId(req.body?.url);
    if (!videoId) return res.status(400).json({ error: 'Link YouTube Music tidak valid.' });

    let title = '';
    let artist = '';
    let album = '';
    let duration = 0;
    let artworkUrl = `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;

    // Try YouTube Music Innertube player API
    try {
      const playerResp = await fetch('https://music.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20240501.01.00'
            }
          },
          videoId
        })
      });
      if (playerResp.ok) {
        const data = await playerResp.json();
        const vd = data?.videoDetails;
        if (vd) {
          title = vd.title || '';
          artist = (vd.author || '').replace(/\s*-\s*Topic$/i, '').trim();
          duration = Number(vd.lengthSeconds) || 0;
          const thumbs = vd.thumbnail?.thumbnails || [];
          if (thumbs.length > 0) {
            const best = thumbs[thumbs.length - 1].url;
            // Upgrade Googleusercontent thumbnail to high-res 1200x1200
            artworkUrl = best.replace(/=w\d+-h\d+[^&]*/i, '=w1200-h1200-l90-rj');
          }
        }
      }
    } catch (_) {}

    // Try Innertube next endpoint for album name
    try {
      const nextResp = await fetch('https://music.youtube.com/youtubei/v1/next?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        body: JSON.stringify({
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20240501.01.00'
            }
          },
          videoId
        })
      });
      if (nextResp.ok) {
        const nd = await nextResp.json();
        const runs =
          nd?.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer?.watchNextTabbedResultsRenderer
            ?.tabs?.[0]?.tabRenderer?.content?.musicQueueRenderer?.content?.playlistPanelRenderer?.contents?.[0]
            ?.playlistPanelVideoRenderer?.longBylineText?.runs || [];
        // Usually [artist, " • ", album, " • ", year]
        const nonSep = runs.filter((r) => r.text && !/^\s*[•·]\s*$/.test(r.text));
        if (nonSep.length >= 2) {
          if (!artist) artist = nonSep[0].text.trim();
          const candidateAlbum = nonSep[1].text.trim();
          if (!/^\d{4}$/.test(candidateAlbum) && !/views|plays/i.test(candidateAlbum)) {
            album = candidateAlbum;
          }
        }
      }
    } catch (_) {}

    // Fallback oEmbed
    if (!title) {
      const oe = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`);
      if (oe.ok) {
        const od = await oe.json();
        title = od.title || '';
        artist = (od.author_name || '').replace(/\s*-\s*Topic$/i, '').trim();
        artworkUrl = od.thumbnail_url || artworkUrl;
      }
    }

    res.json({
      videoId,
      title: title || 'Unknown Title',
      artist: artist || 'Unknown Artist',
      album: album || title || 'Single',
      duration,
      artworkUrl,
      proxiedArtworkUrl: `/api/proxy-image?url=${encodeURIComponent(artworkUrl)}`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Download best audio directly from YouTube Music via yt-dlp-exec + ffmpeg-static
app.post('/api/ytmusic/audio', async (req, res) => {
  try {
    const videoId = extractVideoId(req.body?.url);
    if (!videoId) return res.status(400).json({ error: 'Link YouTube Music tidak valid.' });

    const outFilename = `ytm-${videoId}.m4a`;
    const outPath = path.join(UPLOADS_DIR, outFilename);

    // Reuse cached file if already downloaded
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 10000) {
      return res.json({
        filename: outFilename,
        url: `/uploads/${outFilename}`,
        cached: true
      });
    }

    if (!fs.existsSync(YTDLP_PATH)) {
      return res.status(500).json({ error: 'yt-dlp.exe tidak ditemukan di folder bin/.' });
    }

    const ytUrl = `https://music.youtube.com/watch?v=${videoId}`;
    await new Promise((resolve, reject) => {
      const proc = spawn(YTDLP_PATH, [
        '-x',
        '--audio-format', 'm4a',
        '--audio-quality', '0',
        '--ffmpeg-location', ffmpegPath,
        '--no-playlist',
        '--no-warnings',
        '-o', outPath,
        ytUrl
      ]);
      let errText = '';
      proc.stderr.on('data', (d) => { errText += d.toString(); });
      proc.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(errText.trim() || `yt-dlp exited with code ${code}`));
      });
      proc.on('error', reject);
    });

    if (!fs.existsSync(outPath)) {
      return res.status(500).json({ error: 'Audio gagal diunduh.' });
    }

    res.json({
      filename: outFilename,
      url: `/uploads/${outFilename}`,
      cached: false
    });
  } catch (err) {
    res.status(500).json({ error: err.shortMessage || err.message || 'Gagal mengunduh audio.' });
  }
});

// Fetch animated artwork (same endpoint as NewSync animatedArtManager.js)
app.post('/api/artwork/animated', async (req, res) => {
  try {
    const { title = '', artist = '', album = '', duration = 0 } = req.body || {};
    const params = new URLSearchParams({
      s: title,
      a: artist,
      d: String(Math.round(Number(duration) || 0)),
      al: album || ''
    });
    const resp = await fetch(`https://artwork.boidu.dev?${params.toString()}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return res.json({ found: false });
    const data = await resp.json();
    const videoUrl = data?.videoUrl || data?.url || null;
    if (!videoUrl) return res.json({ found: false });
    res.json({ found: true, videoUrl });
  } catch (err) {
    res.json({ found: false, error: err.message });
  }
});

// ============================================================================
// LYRICS PROVIDERS (ported from NewSync/src/background/services)
// ============================================================================

function cleanVideoTitle(title) {
  return (title || '')
    .replace(/[\(\[](?:official(?:\s+music)?\s+video|music\s+video|mv|lyrics?|visualizer|audio)[\)\]]/gi, '')
    .trim();
}

function normalizeMatchText(str) {
  return (str || '')
    .toLowerCase()
    .replace(/[\(\[][^\)\]]*[\)\]]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchKPoeLyrics({ title, artist, album = '', duration = 0, sourceOrder = 'apple,lyricsplus,musixmatch,spotify,musixmatch-word' }) {
  const attempt = async (baseUrl, t, al, d) => {
    const params = new URLSearchParams({ title: t, artist, source: sourceOrder });
    if (al) params.append('album', al);
    if (d > 0) params.append('duration', String(Math.round(d)));
    const resp = await fetch(`${baseUrl}/v2/lyrics/get?${params.toString()}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data && Array.isArray(data.lyrics) && data.lyrics.length > 0) {
      return {
        found: true,
        provider: data.metadata?.source || sourceOrder,
        format: 'kpoe',
        kpoeData: data
      };
    }
    return null;
  };

  const cleaned = cleanVideoTitle(title) || title;
  for (const baseUrl of KPOE_SERVERS) {
    try {
      const res1 = await attempt(baseUrl, title, album, duration);
      if (res1) return res1;
      // Fallback without album & duration (YouTube Music album/duration often differs)
      if (album || duration > 0 || cleaned !== title) {
        const res2 = await attempt(baseUrl, cleaned, '', 0);
        if (res2) return res2;
      }
    } catch (_) {}
  }
  return null;
}

async function fetchUnisonLyrics({ title, artist, album = '', duration = 0, videoId = '' }) {
  const fetchPath = async (urlPath) => {
    for (const baseUrl of UNISON_BASE_URLS) {
      try {
        const resp = await fetch(`${baseUrl}${urlPath}`, {
          signal: AbortSignal.timeout(8000)
        });
        if (!resp.ok) continue;
        const json = await resp.json();
        if (json?.success && json?.data) {
          return {
            found: true,
            provider: 'Unison',
            format: 'unison',
            unisonData: json.data
          };
        }
      } catch (_) {}
    }
    return null;
  };

  if (videoId) {
    const byId = await fetchPath(`/lyrics?v=${encodeURIComponent(videoId)}`);
    if (byId) return byId;
  }

  const byMeta = async (t, d) => {
    const params = new URLSearchParams({ song: t, artist });
    if (album) params.append('album', album);
    if (d > 0) params.append('duration', String(Math.round(d)));
    return fetchPath(`/lyrics?${params.toString()}`);
  };

  const res1 = await byMeta(title, duration);
  if (res1) return res1;

  const cleaned = cleanVideoTitle(title);
  if (cleaned && (cleaned !== title || duration > 0)) {
    const res2 = await byMeta(cleaned, 0);
    if (res2) return res2;
  }
  return null;
}

function findBestLrcredMatch(songInfo, results) {
  if (!Array.isArray(results) || results.length === 0) return null;
  const targetDuration = Number(songInfo.duration) || 0;
  const targetTitle = normalizeMatchText(songInfo.title);
  const targetArtist = normalizeMatchText(songInfo.artist);
  const targetAlbum = normalizeMatchText(songInfo.album);

  let bestItem = null;
  let maxScore = -Infinity;

  for (const item of results) {
    if (!item?.lyricsUrl) continue;
    let itemDuration = Number(item.duration) || 0;
    if (itemDuration > 1000) itemDuration = itemDuration / 1000;
    if (targetDuration > 0 && itemDuration > 0 && Math.abs(itemDuration - targetDuration) > 10) {
      continue;
    }

    const itemTitle = normalizeMatchText(item.track_name);
    const itemArtist = normalizeMatchText(item.artist_name);
    const itemAlbum = normalizeMatchText(item.album_name);
    let score = 0;

    if (targetTitle && itemTitle) {
      if (targetTitle === itemTitle) score += 50;
      else if (itemTitle.includes(targetTitle) || targetTitle.includes(itemTitle)) score += 20;
      else score -= 40;
    }
    if (targetArtist && itemArtist) {
      if (targetArtist === itemArtist) score += 30;
      else if (itemArtist.includes(targetArtist) || targetArtist.includes(itemArtist)) score += 15;
      else score -= 40;
    }
    if (targetAlbum && itemAlbum) {
      if (targetAlbum === itemAlbum) score += 25;
      else if (itemAlbum.includes(targetAlbum) || targetAlbum.includes(itemAlbum)) score += 12;
    }
    if (targetDuration > 0 && itemDuration > 0) {
      const diff = Math.abs(itemDuration - targetDuration);
      if (diff <= 1) score += 25;
      else if (diff <= 2) score += 15;
    }
    if (item.timing_type === 'word') score += 15;

    if (score > maxScore) {
      maxScore = score;
      bestItem = item;
    }
  }
  return maxScore > 0 ? bestItem : null;
}

async function fetchLrcredLyrics({ title, artist, album = '', duration = 0 }) {
  const attempt = async (t, d) => {
    const query = `${t || ''} ${artist || ''}`.trim();
    if (!query) return null;
    const resp = await fetch(`${LRCRED_BASE_URL}?q=${encodeURIComponent(query)}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!Array.isArray(data?.results) || data.results.length === 0) return null;

    const match = findBestLrcredMatch({ title: t, artist, album, duration: d }, data.results);
    if (!match?.lyricsUrl) return null;

    const ttmlResp = await fetch(match.lyricsUrl, { signal: AbortSignal.timeout(8000) });
    if (!ttmlResp.ok) return null;
    const ttmlText = await ttmlResp.text();
    if (!ttmlText || !ttmlText.includes('<tt')) return null;

    return {
      found: true,
      provider: 'lrc.red',
      format: 'ttml',
      lyricsText: ttmlText
    };
  };

  try {
    const res1 = await attempt(title, duration);
    if (res1) return res1;
    const cleaned = cleanVideoTitle(title);
    if (cleaned && (cleaned !== title || duration > 0)) {
      const res2 = await attempt(cleaned, 0);
      if (res2) return res2;
    }
  } catch (_) {}
  return null;
}

async function fetchLrclibLyrics({ title, artist, album = '', duration = 0 }) {
  const headers = { 'User-Agent': 'NewSync-Renderer/1.0 (https://github.com/NewSync)' };
  const cleaned = cleanVideoTitle(title) || title;

  const tryGet = async (t, a, al, d) => {
    const params = new URLSearchParams({ artist_name: a, track_name: t });
    if (al) params.append('album_name', al);
    if (d > 0) params.append('duration', String(Math.round(d)));
    const resp = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      headers,
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data?.syncedLyrics) {
      return {
        found: true,
        provider: 'LRCLIB',
        format: 'lrc',
        lyricsText: data.syncedLyrics
      };
    }
    return null;
  };

  try {
    // 1. Exact get with album & duration
    const exact = await tryGet(title, artist, album, duration);
    if (exact) return exact;

    // 2. Relaxed get without album/duration (handles YouTube Music album/duration mismatches)
    const relaxed = await tryGet(cleaned, artist, '', 0);
    if (relaxed) return relaxed;

    // 3. Fallback to LRCLIB /api/search
    const searchParams = new URLSearchParams({ track_name: cleaned, artist_name: artist });
    let searchResp = await fetch(`https://lrclib.net/api/search?${searchParams.toString()}`, {
      headers,
      signal: AbortSignal.timeout(8000)
    });
    let list = searchResp.ok ? await searchResp.json() : [];

    if (!Array.isArray(list) || list.length === 0) {
      const qParams = new URLSearchParams({ q: `${cleaned} ${artist}`.trim() });
      searchResp = await fetch(`https://lrclib.net/api/search?${qParams.toString()}`, {
        headers,
        signal: AbortSignal.timeout(8000)
      });
      list = searchResp.ok ? await searchResp.json() : [];
    }

    if (Array.isArray(list) && list.length > 0) {
      const withSynced = list.filter((item) => item && typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim());
      if (withSynced.length > 0) {
        const targetDur = Number(duration) || 0;
        const targetTitle = normalizeMatchText(cleaned);
        const targetArtist = normalizeMatchText(artist);

        let best = withSynced[0];
        let bestScore = -Infinity;
        for (const item of withSynced) {
          let score = 0;
          const itTitle = normalizeMatchText(item.trackName);
          const itArtist = normalizeMatchText(item.artistName);
          if (itTitle === targetTitle) score += 50;
          else if (itTitle.includes(targetTitle) || targetTitle.includes(itTitle)) score += 20;
          if (itArtist === targetArtist) score += 35;
          else if (itArtist.includes(targetArtist) || targetArtist.includes(itArtist)) score += 15;
          if (targetDur > 0 && item.duration > 0) {
            const diff = Math.abs(item.duration - targetDur);
            if (diff <= 2) score += 25;
            else if (diff <= 5) score += 12;
            else if (diff > 15) score -= 25;
          }
          if (score > bestScore) {
            bestScore = score;
            best = item;
          }
        }
        return {
          found: true,
          provider: 'LRCLIB',
          format: 'lrc',
          lyricsText: best.syncedLyrics
        };
      }
    }
  } catch (_) {}
  return null;
}

async function fetchKuGouLyrics({ title, artist, duration = 0 }) {
  const attempt = async (t, d) => {
    const keyword = artist ? `${artist} - ${t}` : t;
    if (!keyword) return null;

    const durationMs = d > 0 ? Math.round(d * 1000) : '';
    const searchParams = new URLSearchParams({
      ver: '1',
      man: 'yes',
      client: 'pc',
      keyword,
      hash: ''
    });
    if (durationMs) searchParams.set('duration', String(durationMs));

    const searchRes = await fetch(`${KUGOU_SEARCH_URL}?${searchParams.toString()}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (!searchRes.ok) return null;
    const searchData = await searchRes.json();
    const candidates = searchData?.candidates;
    if (!Array.isArray(candidates) || candidates.length === 0) return null;

    const targetTitle = normalizeMatchText(t);
    const targetArtist = normalizeMatchText(artist);
    const targetDurationMs = Math.round((d || 0) * 1000);

    let best = null;
    let bestScore = -Infinity;
    for (const item of candidates) {
      if (!item?.id || !item?.accesskey) continue;
      const itemDurationMs = Number(item.duration) || 0;
      if (targetDurationMs > 0 && itemDurationMs > 0 && Math.abs(itemDurationMs - targetDurationMs) > 15000) continue;

      const itemTitle = normalizeMatchText(item.song);
      const itemArtist = normalizeMatchText(item.singer);
      let score = Math.min(Number(item.score) || 0, 60);

      if (targetTitle && itemTitle) {
        if (targetTitle === itemTitle) score += 50;
        else if (itemTitle.includes(targetTitle) || targetTitle.includes(itemTitle)) score += 25;
        else score -= 35;
      }
      if (targetArtist && itemArtist) {
        if (targetArtist === itemArtist) score += 35;
        else if (itemArtist.includes(targetArtist) || targetArtist.includes(itemArtist)) score += 18;
        else score -= 30;
      }
      if (targetDurationMs > 0 && itemDurationMs > 0) {
        const diffSec = Math.abs(itemDurationMs - targetDurationMs) / 1000;
        if (diffSec <= 2) score += 25;
        else if (diffSec <= 5) score += 12;
        else if (diffSec > 10) score -= 15;
      }
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    if (!best || bestScore <= 10) return null;

    const dlParams = new URLSearchParams({
      ver: '1',
      client: 'pc',
      id: String(best.id),
      accesskey: String(best.accesskey),
      fmt: 'lrc',
      charset: 'utf8'
    });
    const dlRes = await fetch(`${KUGOU_DOWNLOAD_URL}?${dlParams.toString()}`, {
      signal: AbortSignal.timeout(8000)
    });
    if (!dlRes.ok) return null;
    const dlData = await dlRes.json();
    if (!dlData?.content) return null;

    const rawLrc = Buffer.from(dlData.content, 'base64').toString('utf8');
    const normalizedLrc = rawLrc.replace(/^\[(\d):/gm, '[0$1:');
    if (!normalizedLrc.trim()) return null;

    return {
      found: true,
      provider: 'KuGou (Legato)',
      format: 'lrc',
      lyricsText: normalizedLrc
    };
  };

  try {
    const res1 = await attempt(title, duration);
    if (res1) return res1;
    const cleaned = cleanVideoTitle(title);
    if (cleaned && (cleaned !== title || duration > 0)) {
      const res2 = await attempt(cleaned, 0);
      if (res2) return res2;
    }
  } catch (_) {}
  return null;
}

// Fetch lyrics using ALL NewSync providers (KPoe, Unison, lrc.red, LRCLIB, KuGou)
app.post('/api/lyrics/fetch', async (req, res) => {
  const { title = '', artist = '', album = '', duration = 0, videoId = '', source = 'auto' } = req.body || {};
  if (!title || !artist) {
    return res.status(400).json({ error: 'Judul dan Artist wajib diisi.' });
  }

  const songInfo = { title, artist, album, duration: Number(duration) || 0, videoId };

  try {
    if (source === 'lrclib') {
      const r = await fetchLrclibLyrics(songInfo);
      return res.json(r || { found: false, error: 'Lirik tidak ditemukan di LRCLIB.' });
    }
    if (source === 'unison') {
      const r = await fetchUnisonLyrics(songInfo);
      return res.json(r || { found: false, error: 'Lirik tidak ditemukan di Unison.' });
    }
    if (source === 'lrcred') {
      const r = await fetchLrcredLyrics(songInfo);
      return res.json(r || { found: false, error: 'Lirik tidak ditemukan di lrc.red.' });
    }
    if (source === 'kugou') {
      const r = await fetchKuGouLyrics(songInfo);
      return res.json(r || { found: false, error: 'Lirik tidak ditemukan di KuGou.' });
    }
    if (source === 'auto') {
      const rKpoe = await fetchKPoeLyrics(songInfo);
      if (rKpoe) return res.json(rKpoe);
      const rUnison = await fetchUnisonLyrics(songInfo);
      if (rUnison) return res.json(rUnison);
      const rLrcred = await fetchLrcredLyrics(songInfo);
      if (rLrcred) return res.json(rLrcred);
      const rLrclib = await fetchLrclibLyrics(songInfo);
      if (rLrclib) return res.json(rLrclib);
      const rKugou = await fetchKuGouLyrics(songInfo);
      if (rKugou) return res.json(rKugou);
      return res.json({ found: false, error: 'Lirik tidak ditemukan di semua sumber NewSync.' });
    }

    // Specific KPoe source (apple, lyricsplus, musixmatch, musixmatch-word, spotify, kpoe)
    const sourceOrder = source === 'kpoe' ? 'apple,lyricsplus,musixmatch,spotify,musixmatch-word' : source;
    const r = await fetchKPoeLyrics({ ...songInfo, sourceOrder });
    return res.json(r || { found: false, error: `Lirik tidak ditemukan di source "${source}".` });
  } catch (err) {
    return res.json({ found: false, error: err.message });
  }
});

// ============================================================================
// TRANSLATION & ROMANIZATION (ported from NewSync GoogleService & UnisonService)
// ============================================================================

async function fetchUnisonTranslateBatch(lines, targetLang = 'id', videoId = '') {
  const bodyObj = { lines, to: targetLang };
  if (videoId) bodyObj.videoId = videoId;
  const body = JSON.stringify(bodyObj);

  for (const baseUrl of UNISON_BASE_URLS) {
    try {
      const resp = await fetch(`${baseUrl}/translate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(10000)
      });
      if (!resp.ok) continue;
      const json = await resp.json();
      const payload = json?.data || json;
      if (Array.isArray(payload?.lines) && payload.lines.length === lines.length) {
        return payload.lines;
      }
    } catch (_) {}
  }
  return null;
}

async function googleTranslateLines(lines, targetLang = 'id') {
  const results = new Array(lines.length).fill('');
  const BATCH_SIZE = 25;

  for (let i = 0; i < lines.length; i += BATCH_SIZE) {
    const batch = lines.slice(i, i + BATCH_SIZE);
    const nonEmptyIndices = [];
    const nonEmptyTexts = [];
    batch.forEach((t, idx) => {
      const trimmed = (t || '').trim();
      if (trimmed) {
        nonEmptyIndices.push(i + idx);
        nonEmptyTexts.push(trimmed);
      }
    });
    if (nonEmptyTexts.length === 0) continue;

    const joined = nonEmptyTexts.join('\n');
    const googleEndpoints = [
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(joined)}`,
      `https://clients5.google.com/translate_a/single?client=dict-chrome-ex&sl=auto&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(joined)}`
    ];

    let translatedBatch = false;
    for (const url of googleEndpoints) {
      try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!resp.ok) continue;
        const data = await resp.json();
        const fullTranslated = (data?.[0] || []).map((seg) => seg?.[0] || '').join('');
        if (!fullTranslated) continue;
        const splitLines = fullTranslated.split('\n');
        if (splitLines.length === nonEmptyTexts.length) {
          nonEmptyIndices.forEach((origIdx, k) => {
            results[origIdx] = (splitLines[k] || '').trim();
          });
          translatedBatch = true;
          break;
        }
      } catch (_) {}
    }

    if (!translatedBatch) {
      // Fallback to Unison batch if Google is rate-limited (429)
      const unisonFallback = await fetchUnisonTranslateBatch(nonEmptyTexts, targetLang);
      if (unisonFallback) {
        nonEmptyIndices.forEach((origIdx, k) => {
          const item = unisonFallback[k];
          results[origIdx] = typeof item === 'string' ? item : (item?.translation || item?.translated || item?.text || '');
        });
      }
    }
  }
  return results;
}

async function googleRomanizeLines(lines) {
  const nonLatinRegex = /[^\u0000-\u024F\s\d\p{P}\p{S}]/u;
  const results = lines.map((l) => l || '');
  const validIndices = [];
  const textsToFetch = [];

  lines.forEach((text, idx) => {
    if (text && nonLatinRegex.test(text)) {
      validIndices.push(idx);
      textsToFetch.push(text.trim());
    }
  });

  if (textsToFetch.length === 0) return results;

  const BATCH_SIZE = 40;
  for (let i = 0; i < textsToFetch.length; i += BATCH_SIZE) {
    const batch = textsToFetch.slice(i, i + BATCH_SIZE);
    const batchText = batch.join('|');
    const romEndpoints = [
      `https://clients5.google.com/translate_a/single?client=dict-chrome-ex&sl=auto&tl=en&dt=rm&q=${encodeURIComponent(batchText)}`,
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=en&dt=rm&q=${encodeURIComponent(batchText)}`
    ];
    for (const url of romEndpoints) {
      try {
        const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!resp.ok) continue;
        const data = await resp.json();
        const fullRom = (data?.[0] || []).map((seg) => seg?.[3] || seg?.[0] || '').join('');
        if (!fullRom) continue;
        const parts = fullRom.replace(/\s*\|\s*/g, '|').split('|');
        batch.forEach((orig, k) => {
          if (parts[k] && parts[k].trim()) {
            results[validIndices[i + k]] = parts[k].trim();
          }
        });
        break;
      } catch (_) {}
    }
  }
  return results;
}

app.post('/api/lyrics/translate', async (req, res) => {
  try {
    const { lines = [], targetLang = 'id', provider = 'google', videoId = '' } = req.body || {};
    if (!Array.isArray(lines) || lines.length === 0) {
      return res.json({ ok: true, translatedLines: [], romanizedLines: null });
    }

    if (provider === 'unison') {
      const unisonLines = await fetchUnisonTranslateBatch(lines, targetLang, videoId);
      if (unisonLines) {
        const translatedLines = unisonLines.map((item, idx) =>
          typeof item === 'string' ? item : (item?.translated || item?.translation || item?.text || lines[idx] || '')
        );
        const romanizedLines = unisonLines.map((item, idx) =>
          typeof item === 'object' ? (item?.romanized || item?.romanization || '') : ''
        );
        return res.json({
          ok: true,
          provider: 'Unison',
          translatedLines,
          romanizedLines: romanizedLines.some(Boolean) ? romanizedLines : null
        });
      }
    }

    const translatedLines = await googleTranslateLines(lines, targetLang);
    return res.json({ ok: true, provider: 'Google Translate', translatedLines, romanizedLines: null });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/lyrics/romanize', async (req, res) => {
  try {
    const { lines = [], provider = 'google', videoId = '' } = req.body || {};
    if (!Array.isArray(lines) || lines.length === 0) {
      return res.json({ ok: true, romanizedLines: [] });
    }

    if (provider === 'unison') {
      const unisonLines = await fetchUnisonTranslateBatch(lines, 'en', videoId);
      if (unisonLines) {
        const romanizedLines = unisonLines.map((item, idx) =>
          typeof item === 'object' ? (item?.romanized || item?.romanization || lines[idx] || '') : (lines[idx] || '')
        );
        if (romanizedLines.some((r, i) => r && r !== lines[i])) {
          return res.json({ ok: true, provider: 'Unison', romanizedLines });
        }
      }
    }

    const romanizedLines = await googleRomanizeLines(lines);
    return res.json({ ok: true, provider: 'Google Romanize', romanizedLines });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// List local lyrics from NewSync/local lyric
app.get('/api/local-lyrics', (_req, res) => {
  try {
    if (!fs.existsSync(LOCAL_LYRICS_DIR)) return res.json([]);
    const files = fs.readdirSync(LOCAL_LYRICS_DIR)
      .filter((f) => /\.(ttml|lrc)$/i.test(f))
      .sort((a, b) => a.localeCompare(b));
    res.json(files);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/local-lyrics/:filename', (req, res) => {
  try {
    const safeName = path.basename(req.params.filename);
    const fullPath = path.join(LOCAL_LYRICS_DIR, safeName);
    if (!fs.existsSync(fullPath)) return res.status(404).json({ error: 'File not found' });
    const content = fs.readFileSync(fullPath, 'utf8');
    res.json({ filename: safeName, content });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Upload audio / cover / lyrics
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
  res.json({
    filename: req.file.filename,
    originalName: req.file.originalname,
    url: `/uploads/${req.file.filename}`
  });
});

// Render jobs store
const jobs = new Map();

app.get('/api/render/:jobId', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

app.post('/api/render/:jobId/cancel', (req, res) => {
  const job = jobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  job.cancelled = true;
  if (typeof job._cancelFn === 'function') {
    job._cancelFn();
  }
  res.json({ ok: true, status: 'cancelling' });
});

app.post('/api/render', async (req, res) => {
  const {
    title = 'Judul lagu',
    artist = 'nama artist',
    album = 'nama album',
    coverUrl = '',
    animatedArtUrl = '',
    audioFilename = '',
    lyricsText = '',
    lyricsFormat = 'auto',
    kpoeData = null,
    unisonData = null,
    displayMode = 'none',
    translatedLines = null,
    romanizedLines = null,
    lyricOffsetMs = 0,
    lyricFontSize = 56,
    credits = [],
    fps = 60,
    duration = 15,
    startTime = 0,
    bgStyle = 'ipad',
    crf = 16
  } = req.body || {};

  const browserPath = findBrowserExecutable();
  if (!browserPath) {
    return res.status(500).json({ error: 'Chrome/Edge executable not found on this machine.' });
  }
  if (!ffmpegPath) {
    return res.status(500).json({ error: 'ffmpeg-static binary not found.' });
  }

  const jobId = crypto.randomBytes(6).toString('hex');
  const safeTitle = (title || 'lyric-video').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48);
  const outputFilename = `${safeTitle}-${jobId}.mp4`;
  const outputPath = path.join(OUTPUT_DIR, outputFilename);

  const totalFrames = Math.max(1, Math.ceil(Number(duration) * Number(fps)));
  const job = {
    id: jobId,
    status: 'starting',
    progress: 0,
    currentFrame: 0,
    totalFrames,
    etaSeconds: null,
    cancelled: false,
    fps: Number(fps),
    encoder: DETECTED_ENCODER.label,
    outputFilename,
    outputUrl: `/output/${outputFilename}`,
    error: null,
    startedAt: Date.now()
  };
  jobs.set(jobId, job);

  res.json({ jobId, totalFrames, outputFilename, encoder: DETECTED_ENCODER.label });

  (async () => {
    let browser = null;
    let ffmpeg = null;
    job._cancelFn = () => {
      if (ffmpeg && !ffmpeg.killed) {
        try { ffmpeg.kill('SIGKILL'); } catch (_) {}
      }
    };
    try {
      job.status = 'launching-browser';
      // Use real Hardware GPU (D3D11 ANGLE) instead of slow CPU swiftshader!
      browser = await chromium.launch({
        executablePath: browserPath,
        headless: true,
        args: [
          '--use-gl=angle',
          '--use-angle=d3d11',
          '--enable-gpu',
          '--enable-webgl',
          '--ignore-gpu-blocklist',
          '--autoplay-policy=no-user-gesture-required',
          '--no-sandbox'
        ]
      });

      const context = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
        deviceScaleFactor: 1
      });
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);

      await page.goto(`http://127.0.0.1:${PORT}/stage.html?mode=render`, {
        waitUntil: 'networkidle'
      });

      job.status = 'initializing-stage';

      // If animatedArtUrl is an HLS (.m3u8) stream, download it once to a local MP4 so frame-accurate seeking is instant & lossless
      let resolvedAnimatedArtUrl = animatedArtUrl;
      if (animatedArtUrl && /\.m3u8/i.test(animatedArtUrl)) {
        try {
          const hash = crypto.createHash('md5').update(animatedArtUrl).digest('hex').slice(0, 12);
          const localArtName = `art-${hash}.mp4`;
          const localArtPath = path.join(UPLOADS_DIR, localArtName);
          if (!fs.existsSync(localArtPath) || fs.statSync(localArtPath).size < 10000) {
            await new Promise((resolve, reject) => {
              const p = spawn(ffmpegPath, [
                '-y', '-i', animatedArtUrl,
                '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-g', '1', '-an',
                '-pix_fmt', 'yuv420p', localArtPath
              ], { stdio: 'ignore' });
              p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`art ffmpeg ${code}`))));
              p.on('error', reject);
            });
          }
          if (fs.existsSync(localArtPath)) {
            resolvedAnimatedArtUrl = `/uploads/${localArtName}`;
          }
        } catch (_) {
          // Fallback to original URL if download fails
        }
      }

      await page.evaluate(
        async (cfg) => {
          await window.__initStage(cfg);
        },
        {
          title,
          artist,
          album,
          coverUrl,
          animatedArtUrl: resolvedAnimatedArtUrl,
          lyricsText,
          lyricsFormat,
          kpoeData,
          unisonData,
          displayMode,
          translatedLines,
          romanizedLines,
          lyricOffsetMs: Number(lyricOffsetMs) || 0,
          lyricFontSize: Number(lyricFontSize) || 56,
          credits: Array.isArray(credits) ? credits : [],
          bgStyle
        }
      );

      await page.waitForTimeout(450);

      const audioPath = audioFilename ? path.join(UPLOADS_DIR, path.basename(audioFilename)) : null;
      const hasAudio = audioPath && fs.existsSync(audioPath);

      // Use MJPEG image2pipe (5-8x faster than PNG on CPU, indistinguishable at Q95 before H.264)
      const ffArgs = [
        '-y',
        '-f', 'image2pipe',
        '-vcodec', 'mjpeg',
        '-r', String(fps),
        '-i', 'pipe:0'
      ];

      if (hasAudio) {
        if (Number(startTime) > 0) {
          ffArgs.push('-ss', String(startTime));
        }
        ffArgs.push('-i', audioPath);
      }

      // Use detected GPU encoder (or fast CPU fallback)
      if (DETECTED_ENCODER.name === 'libx264') {
        ffArgs.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), '-pix_fmt', 'yuv420p');
      } else {
        ffArgs.push(...DETECTED_ENCODER.args);
      }
      ffArgs.push('-movflags', '+faststart');

      if (hasAudio) {
        ffArgs.push('-c:a', 'aac', '-b:a', '320k', '-shortest');
      }

      ffArgs.push(outputPath);

      ffmpeg = spawn(ffmpegPath, ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
      let ffErr = '';
      let ffmpegExited = false;
      ffmpeg.stdin.on('error', (err) => {
        // Ignore EPIPE/EOF when ffmpeg finishes early (e.g. -shortest with audio)
        if (err.code !== 'EPIPE' && err.code !== 'EOF') {
          ffErr += `\nstdin error: ${err.message}`;
        }
      });
      ffmpeg.stderr.on('data', (chunk) => {
        ffErr += chunk.toString();
        if (ffErr.length > 4000) ffErr = ffErr.slice(-4000);
      });

      const ffDone = new Promise((resolve, reject) => {
        ffmpeg.on('close', (code) => {
          ffmpegExited = true;
          if (code === 0) resolve();
          else reject(new Error(`FFmpeg exited with code ${code}: ${ffErr.slice(-600)}`));
        });
        ffmpeg.on('error', (err) => {
          ffmpegExited = true;
          reject(err);
        });
      });

      job.status = 'rendering';
      // Sync Chrome's CSS/Web Animations playbackRate to match actual frame-capture speed
      await cdp.send('Animation.enable');
      const targetFrameMs = 1000 / Number(fps);
      let avgFrameMs = 75;
      await cdp.send('Animation.setPlaybackRate', { playbackRate: Math.min(1, targetFrameMs / avgFrameMs) });

      const dt = 1 / Number(fps);
      for (let i = 0; i < totalFrames; i++) {
        if (job.cancelled || ffmpegExited || ffmpeg.stdin.destroyed) break;
        const frameStart = Date.now();
        const t = Number(startTime) + i * dt;
        await page.evaluate(async (sec) => {
          await window.__setRenderTime(sec);
        }, t);

        if (job.cancelled) break;

        const { data: b64 } = await cdp.send('Page.captureScreenshot', {
          format: 'jpeg',
          quality: 95
        });
        if (job.cancelled || ffmpegExited || ffmpeg.stdin.destroyed) break;
        const jpgBuffer = Buffer.from(b64, 'base64');
        if (!ffmpeg.stdin.write(jpgBuffer)) {
          await new Promise((resolve) => ffmpeg.stdin.once('drain', resolve));
        }

        const elapsedMs = Math.max(10, Date.now() - frameStart);
        avgFrameMs = avgFrameMs * 0.8 + elapsedMs * 0.2;
        if (i % 5 === 0) {
          const rate = Math.max(0.05, Math.min(1, targetFrameMs / avgFrameMs));
          await cdp.send('Animation.setPlaybackRate', { playbackRate: rate }).catch(() => {});
        }

        job.currentFrame = i + 1;
        job.progress = Math.round(((i + 1) / totalFrames) * 100);
        const remainingFrames = totalFrames - job.currentFrame;
        job.etaSeconds = Math.max(0, Math.ceil((remainingFrames * avgFrameMs) / 1000));
      }

      if (job.cancelled) {
        job.status = 'cancelled';
        job.etaSeconds = 0;
        if (ffmpeg && !ffmpeg.killed) {
          try { ffmpeg.kill('SIGKILL'); } catch (_) {}
        }
        try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
      } else {
        job.status = 'finalizing';
        job.etaSeconds = 0;
        ffmpeg.stdin.end();
        await ffDone;

        job.status = 'done';
        job.progress = 100;
        job.finishedAt = Date.now();
      }
    } catch (err) {
      if (job.cancelled) {
        job.status = 'cancelled';
        try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch (_) {}
      } else {
        job.status = 'error';
        job.error = err.message || String(err);
      }
      if (ffmpeg && !ffmpeg.killed) {
        try { ffmpeg.kill('SIGKILL'); } catch (_) {}
      }
    } finally {
      delete job._cancelFn;
      if (browser) {
        try { await browser.close(); } catch (_) {}
      }
    }
  })();
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`NewSync Renderer Studio running at http://127.0.0.1:${PORT}`);
});
