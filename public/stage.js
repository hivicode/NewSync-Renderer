import { parseSyncedLyrics, parseAppleTTML, convertToStandardJson } from '/newsync/lib/parser.js';
import { DataParser } from '/newsync/background/utils/dataParser.js';

const urlParams = new URLSearchParams(window.location.search);
const isRenderMode = urlParams.get('mode') === 'render';

let renderer = null;
let currentTimeSec = 0;
let lyricOffsetMs = 0;
let isPlaying = false;
let bgInitialized = false;
let hlsInstance = null;

function ensureDynamicBg() {
  if (bgInitialized) return;
  try {
    if (typeof window.LYPLUS_setupBlurEffect === 'function') {
      window.LYPLUS_setupBlurEffect();
      const blurContainer = document.querySelector('.lyplus-blur-container');
      const dynamicBgHost = document.getElementById('dynamicbg');
      if (blurContainer && dynamicBgHost && blurContainer.parentElement !== dynamicBgHost) {
        dynamicBgHost.appendChild(blurContainer);
      }
      if (typeof window.handleResize === 'function') {
        window.handleResize();
      }
      bgInitialized = true;
    }
  } catch (err) {
    console.warn('[Stage] DynamicBg init warning:', err);
  }
}

function parseLyricsInput(lyricsText, format = 'auto', kpoeData = null, unisonData = null, songInfo = {}) {
  if (unisonData) {
    return DataParser.parseUnisonFormat(unisonData, songInfo);
  }
  if (kpoeData) {
    return DataParser.parseKPoeFormat(kpoeData);
  }
  if (!lyricsText || !lyricsText.trim()) return null;
  const trimmed = lyricsText.trim();
  const isTtml = format === 'ttml' || (format === 'auto' && (trimmed.startsWith('<?xml') || trimmed.includes('<tt')));
  if (isTtml) {
    const parsed = parseAppleTTML(trimmed);
    return DataParser.parseKPoeFormat(parsed);
  }
  const normalizedLrc = trimmed.replace(/^\[(\d):/gm, '[0$1:');
  const parsed = parseSyncedLyrics(normalizedLrc);
  const kpoeConverted = DataParser.parseKPoeFormat(parsed);
  if (kpoeConverted && kpoeConverted.data && kpoeConverted.data.length > 0) {
    return kpoeConverted;
  }
  return DataParser.parseLRCLibFormat({ syncedLyrics: normalizedLrc });
}

function initRenderer() {
  if (renderer) return renderer;
  const slot = document.getElementById('lyrics-slot');
  const uiConfig = {
    player: 'video',
    patchParent: '#lyrics-slot',
    selectors: ['#lyrics-slot'],
    disableNativeTick: true,
    seekTo: (timeSec) => {
      currentTimeSec = timeSec;
      window.parent?.postMessage({ type: 'STAGE_SEEK', time: timeSec }, '*');
    },
    getCurrentTime: () => currentTimeSec + lyricOffsetMs / 1000
  };

  renderer = new LyricsPlusRenderer(uiConfig);
  renderer.lyricsContainer = null;
  if (typeof renderer._getContainer === 'function') {
    const container = renderer._getContainer();
    if (container && container.parentElement !== slot) {
      slot.appendChild(container);
    }
  }
  return renderer;
}

function setupAnimatedArtwork(animatedArtUrl) {
  const videoEl = document.getElementById('cover-video');
  if (hlsInstance) {
    hlsInstance.destroy();
    hlsInstance = null;
  }
  if (!animatedArtUrl) {
    videoEl.classList.remove('active');
    videoEl.pause();
    videoEl.removeAttribute('src');
    return Promise.resolve();
  }

  videoEl.classList.add('active');
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      videoEl.removeEventListener('loadeddata', done);
      videoEl.removeEventListener('error', done);
      resolve();
    };
    const timer = setTimeout(done, 3000);
    videoEl.addEventListener('loadeddata', done, { once: true });
    videoEl.addEventListener('error', done, { once: true });

    if (animatedArtUrl.includes('.m3u8') && window.Hls && window.Hls.isSupported()) {
      hlsInstance = new window.Hls({ enableWorker: true });
      hlsInstance.loadSource(animatedArtUrl);
      hlsInstance.attachMedia(videoEl);
      hlsInstance.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (isRenderMode) {
          videoEl.pause();
        } else {
          videoEl.play().catch(() => {});
        }
      });
    } else {
      videoEl.src = animatedArtUrl;
      videoEl.load();
      if (isRenderMode) {
        videoEl.pause();
      } else {
        videoEl.play().catch(() => {});
      }
    }
  });
}

async function applyStageConfig(cfg) {
  const {
    title = 'Judul lagu',
    artist = 'nama artist',
    album = 'nama album',
    coverUrl = '',
    animatedArtUrl = '',
    lyricsText = '',
    lyricsFormat = 'auto',
    kpoeData = null,
    unisonData = null,
    displayMode = 'none',
    translatedLines = null,
    romanizedLines = null,
    lyricOffsetMs: offset = 0,
    lyricFontSize = 56,
    credits = [{ name: 'Bintang Fathir', imageUrl: 'https://github.com/hivicode.png?size=64' }],
    bgStyle = 'ipad'
  } = cfg || {};

  lyricOffsetMs = Number(offset) || 0;

  // Update text metadata & measure marquee overflow
  document.getElementById('song-title').textContent = title || 'Judul lagu';
  document.getElementById('song-artist').textContent = artist || 'nama artist';
  document.getElementById('song-album').textContent = album || 'nama album';
  measureMarquees();

  // Update dynamic background style
  if (window.currentSettings) {
    window.currentSettings.dynamicBgStyle = bgStyle || 'ipad';
  }
  ensureDynamicBg();

  // Update cover art & trigger NewSync dynamicBkg.js with ABSOLUTE http:// URL
  const coverEl = document.getElementById('cover-art');
  if (coverUrl) {
    const absoluteCoverUrl = coverUrl.startsWith('data:')
      ? coverUrl
      : new URL(coverUrl, window.location.origin).href;

    await new Promise((resolve) => {
      coverEl.onload = () => {
        coverEl.classList.add('loaded');
        resolve();
      };
      coverEl.onerror = () => resolve();
      coverEl.crossOrigin = 'anonymous';
      coverEl.src = absoluteCoverUrl;
    });

    if (typeof window.LYPLUS_requestProcessNewArtwork === 'function') {
      window.LYPLUS_requestProcessNewArtwork(absoluteCoverUrl);
    }
  } else {
    coverEl.classList.remove('loaded');
    coverEl.removeAttribute('src');
  }

  // Animated artwork (optional) — await loadeddata so frame 0 is ready immediately
  await setupAnimatedArtwork(animatedArtUrl);

  // Parse and display lyrics
  const r = initRenderer();
  const songInfo = { title, artist, album, duration: 0 };
  const parsedLyrics = parseLyricsInput(lyricsText, lyricsFormat, kpoeData, unisonData, songInfo);

  if (parsedLyrics && parsedLyrics.data && parsedLyrics.data.length > 0) {
    // Notify Studio of parsed lyric lines so it can translate/romanize them
    if (!isRenderMode) {
      window.parent?.postMessage({
        type: 'STAGE_LYRIC_LINES',
        lines: parsedLyrics.data.map((l) => l.text || '')
      }, '*');
    }

    // Apply external translation & romanization onto parsed lines
    if (Array.isArray(translatedLines) && translatedLines.length > 0) {
      parsedLyrics.data.forEach((line, idx) => {
        if (!line.translatedText && translatedLines[idx]) {
          line.translatedText = translatedLines[idx];
        }
      });
    }
    if (Array.isArray(romanizedLines) && romanizedLines.length > 0) {
      parsedLyrics.data.forEach((line, idx) => {
        if (!line.romanizedText && romanizedLines[idx] && romanizedLines[idx] !== line.text) {
          line.romanizedText = romanizedLines[idx];
        }
      });
    }

    r.displayLyrics(
      parsedLyrics,
      songInfo,
      displayMode || 'none',
      window.currentSettings,
      null,
      null,
      'lyrics',
      0
    );
    // Append "Made with NewSync" + custom credits separated by em dash (—)
    const metaBox = document.querySelector('#lyrics-plus-container .lyrics-plus-metadata');
    if (metaBox) {
      const existing = metaBox.querySelector('.lyrics-made-with-newsync');
      if (existing) existing.remove();

      const creditEl = document.createElement('div');
      creditEl.className = 'lyrics-source-provider lyrics-made-with-newsync';

      const newSyncPart = `<span class="credit-item">
          <img class="credit-icon" src="/newsync-icon.png" alt="NewSync" />
          <span>Made with NewSync</span>
        </span>`;

      const creditParts = [];
      const validCredits = Array.isArray(credits) ? credits.filter((c) => c && (c.name || c.imageUrl)) : [];
      for (const c of validCredits) {
        let imgTag = '';
        if (c.imageUrl) {
          const src = /^https?:\/\//i.test(c.imageUrl)
            ? `/api/proxy-image?url=${encodeURIComponent(c.imageUrl)}`
            : c.imageUrl;
          imgTag = `<img class="credit-avatar" src="${src}" alt="" />`;
        }
        const safeName = (c.name || '').replace(/[<>&"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[ch]));
        creditParts.push(`<span class="credit-item">${imgTag}<span>${safeName}</span></span>`);
      }

      creditEl.innerHTML = creditParts.length > 0
        ? `${newSyncPart}<span class="credit-sep">—</span>${creditParts.join('<span class="credit-sep">,</span>')}`
        : newSyncPart;
      metaBox.appendChild(creditEl);
    }
    applyLyricFontSize(lyricFontSize);
    updateLyricsAtTime(currentTimeSec);
  } else {
    applyLyricFontSize(lyricFontSize);
  }
}

function applyLyricFontSize(px) {
  const size = Math.max(24, Math.min(84, Number(px) || 56));
  const linePad = Math.round(size * 0.36);
  const slot = document.getElementById('lyrics-slot');
  if (slot) slot.style.fontSize = `${size}px`;
  const container = document.getElementById('lyrics-plus-container');
  if (container) {
    container.style.fontSize = `${size}px`;
    container.style.setProperty('--lyplus-font-size-base', `${size}px`);
    container.style.setProperty('--lyplus-padding-line', `${linePad}px`);
  }
}

// Deterministic Apple Music-style marquee (3s pause -> 38px/s scroll -> 2s pause -> 0.8s smooth return)
const marquees = [
  { boxId: 'title-marquee', innerId: 'song-title', overflow: 0 },
  { boxId: 'meta-marquee', innerId: 'song-meta', overflow: 0 }
];

function measureMarquees() {
  for (const m of marquees) {
    const box = document.getElementById(m.boxId);
    const inner = document.getElementById(m.innerId);
    if (!box || !inner) continue;
    inner.style.transform = 'translateX(0px)';
    const diff = Math.ceil(inner.scrollWidth - box.clientWidth);
    m.overflow = diff > 2 ? diff + 16 : 0;
    box.classList.toggle('is-overflowing', m.overflow > 0);
  }
}

function updateMarqueesAtTime(sec) {
  const pauseStart = 3.0;
  const speedPxPerSec = 38;
  const pauseEnd = 2.0;
  const returnDur = 0.8;

  for (const m of marquees) {
    if (m.overflow <= 0) continue;
    const inner = document.getElementById(m.innerId);
    if (!inner) continue;
    const scrollDur = m.overflow / speedPxPerSec;
    const cycle = pauseStart + scrollDur + pauseEnd + returnDur;
    const t = ((sec % cycle) + cycle) % cycle;

    let x = 0;
    if (t < pauseStart) {
      x = 0;
    } else if (t < pauseStart + scrollDur) {
      const p = (t - pauseStart) / scrollDur;
      x = -m.overflow * p;
    } else if (t < pauseStart + scrollDur + pauseEnd) {
      x = -m.overflow;
    } else {
      const p = (t - pauseStart - scrollDur - pauseEnd) / returnDur;
      const ease = 1 - Math.pow(1 - p, 3);
      x = -m.overflow * (1 - ease);
    }
    inner.style.transform = `translateX(${x.toFixed(2)}px)`;
  }
}

function updateLyricsAtTime(sec) {
  currentTimeSec = sec;
  updateMarqueesAtTime(sec);
  const effectiveSec = Math.max(0, sec + lyricOffsetMs / 1000);
  if (!renderer) return;
  try {
    if (typeof renderer.updateCurrentTick === 'function') {
      renderer.updateCurrentTick(effectiveSec);
    }
  } catch (err) {
    console.warn('[Stage] updateCurrentTick warning:', err);
  }
}

// Track previous render time for deterministic CSS animation stepping
let lastRenderSec = null;

// Expose deterministic hooks for Playwright headless renderer
window.__initStage = async (cfg) => {
  lastRenderSec = null;
  await applyStageConfig(cfg);
  // Warm up dynamicBkg.js so artworkTransitionProgress reaches 1.0 (no black fade-in on frame 0)
  if (typeof window.animateWebGLBackground === 'function') {
    for (let t = 0; t <= 2400; t += 200) {
      window.animateWebGLBackground(t);
    }
  }
  return true;
};

window.__setRenderTime = async (sec) => {
  updateLyricsAtTime(sec);

  // Deterministically seek animated artwork video and wait for decoded frame
  const videoEl = document.getElementById('cover-video');
  if (videoEl && videoEl.classList.contains('active') && Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
    videoEl.pause();
    const target = ((sec % videoEl.duration) + videoEl.duration) % videoEl.duration;
    if (Math.abs(videoEl.currentTime - target) > 0.005) {
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          videoEl.removeEventListener('seeked', onSeeked);
          resolve();
        }, 200);
        const onSeeked = () => {
          clearTimeout(timer);
          resolve();
        };
        videoEl.addEventListener('seeked', onSeeked, { once: true });
        videoEl.currentTime = target;
      });
    }
  }
  if (typeof window.animateWebGLBackground === 'function') {
    // Offset by +2500ms so timestamp stays monotonically ahead of the warm-up phase
    window.animateWebGLBackground(2500 + sec * 1000);
  }
  const raf = window.__origRAF || window.requestAnimationFrame;
  await new Promise((resolve) => raf(resolve));
};

// Preview mode: listen for postMessage from Studio parent
window.addEventListener('message', async (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'STUDIO_CONFIG') {
    await applyStageConfig(msg.payload);
  } else if (msg.type === 'STUDIO_TIME') {
    updateLyricsAtTime(msg.time);
  } else if (msg.type === 'STUDIO_OFFSET') {
    lyricOffsetMs = Number(msg.offsetMs) || 0;
    updateLyricsAtTime(currentTimeSec);
  } else if (msg.type === 'STUDIO_FONTSIZE') {
    applyLyricFontSize(msg.fontSize);
  } else if (msg.type === 'STUDIO_PLAYSTATE') {
    isPlaying = !!msg.playing;
  }
});

if (!isRenderMode && window.parent !== window) {
  window.parent.postMessage({ type: 'STAGE_READY' }, '*');
}
