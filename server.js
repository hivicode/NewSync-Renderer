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
const LOCAL_LYRICS_DIR = path.resolve(ROOT_DIR, '../NewSync/local lyric');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const OUTPUT_DIR = path.join(ROOT_DIR, 'output');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(OUTPUT_DIR, { recursive: true });

app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(ROOT_DIR, 'public')));
app.use('/newsync', express.static(NEWSYNC_SRC_DIR));
app.use('/uploads', express.static(UPLOADS_DIR));
app.use('/output', express.static(OUTPUT_DIR));

const KPOE_SERVERS = [
  'https://lyricsplus.prjktla.my.id',
  'https://lyricsplus.binimum.org',
  'https://lyricsplus.atomix.one',
  'https://lyricsplus-seven.vercel.app',
  'https://lyricsplus.prjktla.workers.dev'
];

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

// Fetch lyrics using NewSync's exact providers (KPoe: apple/lyricsplus/musixmatch/spotify, plus LRCLIB)
app.post('/api/lyrics/fetch', async (req, res) => {
  const { title = '', artist = '', album = '', duration = 0, source = 'auto' } = req.body || {};
  if (!title || !artist) {
    return res.status(400).json({ error: 'Judul dan Artist wajib diisi.' });
  }

  // LRCLIB direct
  if (source === 'lrclib') {
    try {
      const params = new URLSearchParams({ artist_name: artist, track_name: title });
      if (album) params.append('album_name', album);
      if (duration > 0) params.append('duration', String(Math.round(duration)));
      const resp = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        signal: AbortSignal.timeout(8000)
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.syncedLyrics) {
          return res.json({
            found: true,
            provider: 'lrclib',
            format: 'lrc',
            lyricsText: data.syncedLyrics
          });
        }
      }
      return res.json({ found: false, error: 'Lirik tidak ditemukan di LRCLIB.' });
    } catch (err) {
      return res.json({ found: false, error: err.message });
    }
  }

  // KPoe servers (same as NewSync KPoeService)
  const sourceOrder = source === 'auto' ? 'apple,lyricsplus,musixmatch,spotify,musixmatch-word' : source;
  for (const baseUrl of KPOE_SERVERS) {
    try {
      const params = new URLSearchParams({ title, artist, source: sourceOrder });
      if (album) params.append('album', album);
      if (duration > 0) params.append('duration', String(Math.round(duration)));
      const resp = await fetch(`${baseUrl}/v2/lyrics/get?${params.toString()}`, {
        signal: AbortSignal.timeout(8000)
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data && Array.isArray(data.lyrics) && data.lyrics.length > 0) {
          return res.json({
            found: true,
            provider: data.metadata?.source || source,
            format: 'kpoe',
            kpoeData: data
          });
        }
      }
    } catch (_) {
      // Try next mirror
    }
  }

  return res.json({ found: false, error: `Lirik tidak ditemukan di source "${source}".` });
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
