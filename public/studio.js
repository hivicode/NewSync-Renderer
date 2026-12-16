const state = {
  mode: 'simple',
  activeTab: 'source',
  inspectorOpen: true,
  title: 'Judul lagu',
  artist: 'nama artist',
  album: 'nama album',
  coverUrl: '',
  animatedArtUrl: '',
  audioUrl: '',
  audioFilename: '',
  lyricsText: '',
  lyricsFormat: 'auto',
  videoId: '',
  kpoeData: null,
  unisonData: null,
  parsedLines: [],
  enableTranslate: false,
  enableRomanize: false,
  translateLang: 'id',
  translateProvider: 'google',
  translatedLines: null,
  romanizedLines: null,
  lyricOffsetMs: 0,
  lyricFontSize: 56,
  credits: [
    { name: 'Bintang Fathir', imageUrl: 'https://github.com/hivicode.png?size=64' }
  ],
  bgStyle: 'ipad',
  duration: 180,
  currentTime: 0,
  playing: false,
  stageReady: false,
  hasLoadedContent: false
};

const els = {
  tabSimple: document.getElementById('tab-simple'),
  tabManual: document.getElementById('tab-manual'),
  panelSimple: document.getElementById('panel-simple'),
  manualOnly: document.getElementById('manual-only-fields'),
  btnToggleInspector: document.getElementById('btn-toggle-inspector'),
  inspectorRail: document.getElementById('inspector-rail'),
  drawerBackdrop: document.getElementById('drawer-backdrop'),
  emptyCue: document.getElementById('empty-cue'),
  itabSource: document.getElementById('itab-source'),
  itabStyle: document.getElementById('itab-style'),
  itabExport: document.getElementById('itab-export'),
  paneSource: document.getElementById('pane-source'),
  paneStyle: document.getElementById('pane-style'),
  paneExport: document.getElementById('pane-export'),
  ytUrl: document.getElementById('input-yt-url'),
  btnFetchYt: document.getElementById('btn-fetch-yt'),
  ytStatus: document.getElementById('yt-status'),
  chkAnimatedArt: document.getElementById('chk-animated-art'),
  title: document.getElementById('input-title'),
  artist: document.getElementById('input-artist'),
  album: document.getElementById('input-album'),
  lyricSource: document.getElementById('select-lyric-source'),
  btnFetchLyrics: document.getElementById('btn-fetch-lyrics'),
  lyricStatus: document.getElementById('lyric-status'),
  chkTranslate: document.getElementById('chk-translate'),
  chkRomanize: document.getElementById('chk-romanize'),
  translateLang: document.getElementById('select-translate-lang'),
  translateProvider: document.getElementById('select-translate-provider'),
  translateStatus: document.getElementById('translate-status'),
  lyricFileStatus: document.getElementById('lyric-file-status'),
  offsetDisplay: document.getElementById('offset-display'),
  offsetInput: document.getElementById('input-offset'),
  btnOffsetMinus: document.getElementById('btn-offset-minus'),
  btnOffsetPlus: document.getElementById('btn-offset-plus'),
  btnOffsetReset: document.getElementById('btn-offset-reset'),
  fontSizeDisplay: document.getElementById('fontsize-display'),
  fontSizeInput: document.getElementById('input-fontsize'),
  btnFontMinus: document.getElementById('btn-font-minus'),
  btnFontPlus: document.getElementById('btn-font-plus'),
  btnFontReset: document.getElementById('btn-font-reset'),
  btnAddCredit: document.getElementById('btn-add-credit'),
  creditsList: document.getElementById('credits-list'),
  coverInput: document.getElementById('input-cover'),
  coverStatus: document.getElementById('cover-status'),
  audioInput: document.getElementById('input-audio'),
  audioStatus: document.getElementById('audio-status'),
  localLyricSelect: document.getElementById('select-local-lyric'),
  lyricInput: document.getElementById('input-lyric'),
  fps: document.getElementById('select-fps'),
  start: document.getElementById('input-start'),
  duration: document.getElementById('input-duration'),
  crf: document.getElementById('select-crf'),
  btnPreset5s: document.getElementById('btn-preset-5s'),
  btnPreset15s: document.getElementById('btn-preset-15s'),
  btnPresetFull: document.getElementById('btn-preset-full'),
  summaryFrames: document.getElementById('summary-frames'),
  btnRender: document.getElementById('btn-render'),
  btnCancelRender: document.getElementById('btn-cancel-render'),
  progressWrap: document.getElementById('render-progress-wrap'),
  progressFill: document.getElementById('render-progress-fill'),
  statusText: document.getElementById('render-status-text'),
  btnDownload: document.getElementById('btn-download'),
  gpuReadout: document.getElementById('gpu-readout'),
  viewport: document.getElementById('stage-viewport'),
  scaler: document.getElementById('stage-scaler'),
  iframe: document.getElementById('stage-iframe'),
  btnRewind: document.getElementById('btn-rewind'),
  btnSkipBack: document.getElementById('btn-skip-back'),
  btnSkipFwd: document.getElementById('btn-skip-fwd'),
  btnPlay: document.getElementById('btn-play'),
  iconPlay: document.getElementById('icon-play'),
  iconPause: document.getElementById('icon-pause'),
  scrubber: document.getElementById('timeline-scrubber'),
  timeCurrent: document.getElementById('time-current'),
  timeTotal: document.getElementById('time-total'),
  audio: document.getElementById('audio-player')
};

function setStatus(el, text, variant = '') {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('is-loading', 'is-success', 'is-error');
  if (variant) el.classList.add(`is-${variant}`);
}

function markContentLoaded() {
  if (!state.hasLoadedContent) {
    state.hasLoadedContent = true;
    els.emptyCue?.classList.add('hidden');
    requestAnimationFrame(fitStageToViewport);
  }
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function fitStageToViewport() {
  const rect = els.viewport.getBoundingClientRect();
  const pad = window.innerWidth <= 960 ? 20 : 40;
  const availW = Math.max(120, rect.width - pad);
  const availH = Math.max(80, rect.height - pad);
  const scale = Math.min(availW / 1920, availH / 1080);
  els.scaler.style.transform = `scale(${scale})`;
}

window.addEventListener('resize', () => {
  fitStageToViewport();
  syncBackdrop();
});
fitStageToViewport();

// Inspector collapse / mobile drawer (R-03, R-26, R-32)
function isMobileViewport() {
  return window.innerWidth <= 960;
}

function syncBackdrop() {
  const showBackdrop = isMobileViewport() && state.inspectorOpen;
  els.drawerBackdrop.classList.toggle('hidden', !showBackdrop);
}

function setInspectorOpen(open, returnFocus = false) {
  state.inspectorOpen = !!open;
  els.inspectorRail.classList.toggle('collapsed', !state.inspectorOpen);
  els.btnToggleInspector.setAttribute('aria-expanded', String(state.inspectorOpen));
  syncBackdrop();
  if (!state.inspectorOpen && returnFocus) {
    els.btnToggleInspector.focus();
  }
  setTimeout(fitStageToViewport, 230);
}

// Start collapsed on narrow mobile viewports so preview is immediately visible
if (isMobileViewport()) {
  setInspectorOpen(false);
}

els.btnToggleInspector.addEventListener('click', () => setInspectorOpen(!state.inspectorOpen));
els.drawerBackdrop.addEventListener('click', () => setInspectorOpen(false, true));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && isMobileViewport() && state.inspectorOpen) {
    setInspectorOpen(false, true);
  }
  if (e.code === 'Space' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement?.tagName || '')) {
    e.preventDefault();
    setPlaying(!state.playing);
  }
});

// Inspector category tabs
const tabMap = [
  { key: 'source', btn: els.itabSource, pane: els.paneSource },
  { key: 'style', btn: els.itabStyle, pane: els.paneStyle },
  { key: 'export', btn: els.itabExport, pane: els.paneExport }
];

function setInspectorTab(key) {
  state.activeTab = key;
  for (const item of tabMap) {
    const active = item.key === key;
    item.btn.classList.toggle('active', active);
    item.btn.setAttribute('aria-selected', String(active));
    item.pane.classList.toggle('hidden', !active);
  }
}

for (const item of tabMap) {
  item.btn.addEventListener('click', () => setInspectorTab(item.key));
}

// Load active GPU readout
fetch('/api/system')
  .then((r) => r.json())
  .then((d) => {
    if (els.gpuReadout) {
      els.gpuReadout.textContent = d.gpuName || d.encoderLabel || 'Hardware GPU';
    }
  })
  .catch(() => {
    if (els.gpuReadout) els.gpuReadout.textContent = 'GPU lokal';
  });

// Workflow mode switcher
function setMode(mode) {
  state.mode = mode;
  const isSimple = mode === 'simple';
  els.tabSimple.classList.toggle('active', isSimple);
  els.tabSimple.setAttribute('aria-pressed', String(isSimple));
  els.tabManual.classList.toggle('active', !isSimple);
  els.tabManual.setAttribute('aria-pressed', String(!isSimple));
  els.panelSimple.classList.toggle('hidden', !isSimple);
  els.manualOnly.classList.toggle('hidden', isSimple);
  setInspectorTab('source');
}

els.tabSimple.addEventListener('click', () => setMode('simple'));
els.tabManual.addEventListener('click', () => setMode('manual'));
setMode('simple');

function updateFrameSummary() {
  const fpsVal = Number(els.fps.value) || 60;
  const durVal = Math.max(1, Number(els.duration.value) || 15);
  const frames = Math.ceil(fpsVal * durVal);
  if (els.summaryFrames) {
    els.summaryFrames.textContent = `${frames.toLocaleString('id-ID')} frame`;
  }
}

els.fps.addEventListener('change', updateFrameSummary);
els.duration.addEventListener('input', updateFrameSummary);
updateFrameSummary();

els.btnPreset5s.addEventListener('click', () => {
  els.duration.value = 5;
  updateFrameSummary();
});
els.btnPreset15s.addEventListener('click', () => {
  els.duration.value = 15;
  updateFrameSummary();
});
els.btnPresetFull.addEventListener('click', () => {
  els.start.value = 0;
  els.duration.value = Math.max(1, Math.ceil(state.duration));
  updateFrameSummary();
});

function getDisplayMode() {
  if (state.enableTranslate && state.enableRomanize) return 'both';
  if (state.enableTranslate) return 'translate';
  if (state.enableRomanize) return 'romanize';
  return 'none';
}

function syncConfigToStage() {
  if (!state.stageReady) return;
  els.iframe.contentWindow.postMessage({
    type: 'STUDIO_CONFIG',
    payload: {
      title: state.title || 'Judul lagu',
      artist: state.artist || 'nama artist',
      album: state.album || 'nama album',
      coverUrl: state.coverUrl,
      animatedArtUrl: els.chkAnimatedArt?.checked ? state.animatedArtUrl : '',
      lyricsText: state.lyricsText,
      lyricsFormat: state.lyricsFormat,
      kpoeData: state.kpoeData,
      unisonData: state.unisonData,
      displayMode: getDisplayMode(),
      translatedLines: state.enableTranslate ? state.translatedLines : null,
      romanizedLines: state.enableRomanize ? state.romanizedLines : null,
      lyricOffsetMs: state.lyricOffsetMs,
      lyricFontSize: state.lyricFontSize,
      credits: state.credits,
      bgStyle: state.bgStyle
    }
  }, '*');
}

let lastProcessedLinesKey = '';
async function refreshTranslationAndRomanization(force = false) {
  const mode = getDisplayMode();
  if (mode === 'none') {
    setStatus(els.translateStatus, 'Nonaktif. Aktifkan untuk menampilkan terjemahan atau romanisasi.', '');
    syncConfigToStage();
    return;
  }
  if (!state.parsedLines || state.parsedLines.length === 0) {
    setStatus(els.translateStatus, 'Menunggu lirik dimuat...', '');
    return;
  }

  const linesKey = `${state.parsedLines.join('\n')}::${state.translateLang}::${state.translateProvider}`;
  if (force || linesKey !== lastProcessedLinesKey) {
    state.translatedLines = null;
    state.romanizedLines = null;
    lastProcessedLinesKey = linesKey;
  }

  const tasks = [];
  if (state.enableTranslate && !state.translatedLines) {
    setStatus(els.translateStatus, `Menerjemahkan ke (${state.translateLang}) via ${state.translateProvider}...`, 'loading');
    tasks.push(
      fetch('/api/lyrics/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: state.parsedLines,
          targetLang: state.translateLang,
          provider: state.translateProvider,
          videoId: state.videoId
        })
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.ok) {
            state.translatedLines = d.translatedLines;
            if (d.romanizedLines && !state.romanizedLines) {
              state.romanizedLines = d.romanizedLines;
            }
          }
        })
    );
  }

  if (state.enableRomanize && !state.romanizedLines) {
    setStatus(els.translateStatus, `Membuat romanisasi via ${state.translateProvider}...`, 'loading');
    tasks.push(
      fetch('/api/lyrics/romanize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lines: state.parsedLines,
          provider: state.translateProvider,
          videoId: state.videoId
        })
      })
        .then((r) => r.json())
        .then((d) => {
          if (d.ok && !state.romanizedLines) {
            state.romanizedLines = d.romanizedLines;
          }
        })
    );
  }

  try {
    if (tasks.length > 0) await Promise.all(tasks);
    const activeLabels = [];
    if (state.enableTranslate) activeLabels.push(`Terjemahan (${state.translateLang})`);
    if (state.enableRomanize) activeLabels.push('Romanisasi');
    setStatus(els.translateStatus, `${activeLabels.join(' & ')} aktif.`, 'success');
    syncConfigToStage();
  } catch (err) {
    setStatus(els.translateStatus, `Gagal memproses terjemahan/romanisasi: ${err.message}`, 'error');
  }
}

els.chkTranslate?.addEventListener('change', () => {
  state.enableTranslate = els.chkTranslate.checked;
  refreshTranslationAndRomanization();
});
els.chkRomanize?.addEventListener('change', () => {
  state.enableRomanize = els.chkRomanize.checked;
  refreshTranslationAndRomanization();
});
els.translateLang?.addEventListener('change', () => {
  state.translateLang = els.translateLang.value;
  state.translatedLines = null;
  if (state.enableTranslate) refreshTranslationAndRomanization(true);
});
els.translateProvider?.addEventListener('change', () => {
  state.translateProvider = els.translateProvider.value;
  if (state.enableTranslate || state.enableRomanize) refreshTranslationAndRomanization(true);
});

function syncTimeToStage(sec) {
  const clamped = Math.max(0, Math.min(state.duration, Number(sec) || 0));
  state.currentTime = clamped;
  els.scrubber.value = clamped;
  els.timeCurrent.textContent = formatTime(clamped);
  if (state.stageReady) {
    els.iframe.contentWindow.postMessage({ type: 'STUDIO_TIME', time: clamped }, '*');
  }
}

function updateOffset(ms) {
  state.lyricOffsetMs = Math.max(-2000, Math.min(2000, Number(ms) || 0));
  els.offsetInput.value = state.lyricOffsetMs;
  els.offsetDisplay.textContent = `${state.lyricOffsetMs > 0 ? '+' : ''}${state.lyricOffsetMs} ms`;
  if (state.stageReady) {
    els.iframe.contentWindow.postMessage({ type: 'STUDIO_OFFSET', offsetMs: state.lyricOffsetMs }, '*');
  }
}

els.offsetInput.addEventListener('input', () => updateOffset(els.offsetInput.value));
els.btnOffsetMinus.addEventListener('click', () => updateOffset(state.lyricOffsetMs - 100));
els.btnOffsetPlus.addEventListener('click', () => updateOffset(state.lyricOffsetMs + 100));
els.btnOffsetReset.addEventListener('click', () => updateOffset(0));

function updateFontSize(px) {
  state.lyricFontSize = Math.max(24, Math.min(84, Number(px) || 56));
  els.fontSizeInput.value = state.lyricFontSize;
  els.fontSizeDisplay.textContent = `${state.lyricFontSize} px`;
  if (state.stageReady) {
    els.iframe.contentWindow.postMessage({ type: 'STUDIO_FONTSIZE', fontSize: state.lyricFontSize }, '*');
  }
}

els.fontSizeInput.addEventListener('input', () => updateFontSize(els.fontSizeInput.value));
els.btnFontMinus.addEventListener('click', () => updateFontSize(state.lyricFontSize - 2));
els.btnFontPlus.addEventListener('click', () => updateFontSize(state.lyricFontSize + 2));
els.btnFontReset.addEventListener('click', () => updateFontSize(56));

// Custom Credits UI
function renderCreditsList() {
  els.creditsList.innerHTML = '';
  if (state.credits.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'status-note';
    empty.textContent = 'Belum ada credit tambahan. Klik "+ Tambah" untuk menambahkan.';
    els.creditsList.appendChild(empty);
    return;
  }

  state.credits.forEach((credit, idx) => {
    const row = document.createElement('div');
    row.className = 'credit-row';

    const top = document.createElement('div');
    top.className = 'credit-row-top';

    if (credit.imageUrl) {
      const thumb = document.createElement('img');
      thumb.className = 'credit-thumb';
      thumb.width = 32;
      thumb.height = 32;
      thumb.alt = credit.name ? `Avatar ${credit.name}` : 'Avatar credit';
      thumb.src = /^https?:\/\//i.test(credit.imageUrl)
        ? `/api/proxy-image?url=${encodeURIComponent(credit.imageUrl)}`
        : credit.imageUrl;
      top.appendChild(thumb);
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'credit-thumb-empty';
      placeholder.setAttribute('aria-hidden', 'true');
      placeholder.textContent = (credit.name || '?').trim().charAt(0).toUpperCase() || '?';
      top.appendChild(placeholder);
    }

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.setAttribute('aria-label', `Nama credit ${idx + 1}`);
    nameInput.placeholder = 'Nama credit';
    nameInput.value = credit.name || '';
    nameInput.addEventListener('input', () => {
      state.credits[idx].name = nameInput.value;
      syncConfigToStage();
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn-remove';
    removeBtn.setAttribute('aria-label', `Hapus credit ${credit.name || idx + 1}`);
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      state.credits.splice(idx, 1);
      renderCreditsList();
      syncConfigToStage();
    });

    top.append(nameInput, removeBtn);

    const bottom = document.createElement('div');
    bottom.className = 'credit-row-bottom';

    const imgInput = document.createElement('input');
    imgInput.type = 'text';
    imgInput.setAttribute('aria-label', `Link gambar credit ${idx + 1}`);
    imgInput.placeholder = 'Link gambar (opsional)';
    imgInput.value = credit.imageUrl || '';
    imgInput.addEventListener('change', () => {
      state.credits[idx].imageUrl = imgInput.value.trim();
      renderCreditsList();
      syncConfigToStage();
    });

    const uploadLabel = document.createElement('label');
    uploadLabel.className = 'btn-file';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = 'Unggah';
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.setAttribute('aria-label', `Unggah gambar credit ${idx + 1}`);
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      labelSpan.textContent = 'Memuat...';
      try {
        const data = await uploadFile(file);
        state.credits[idx].imageUrl = data.url;
        renderCreditsList();
        syncConfigToStage();
      } catch (_) {
        labelSpan.textContent = 'Gagal';
        setTimeout(() => { labelSpan.textContent = 'Unggah'; }, 1500);
      }
    });
    uploadLabel.append(labelSpan, fileInput);

    bottom.append(imgInput, uploadLabel);
    row.append(top, bottom);
    els.creditsList.appendChild(row);
  });
}

els.btnAddCredit.addEventListener('click', () => {
  state.credits.push({ name: '', imageUrl: '' });
  renderCreditsList();
});
renderCreditsList();

window.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'STAGE_READY') {
    state.stageReady = true;
    syncConfigToStage();
    syncTimeToStage(state.currentTime);
  } else if (msg.type === 'STAGE_SEEK') {
    if (state.audioUrl) els.audio.currentTime = msg.time;
    syncTimeToStage(msg.time);
  } else if (msg.type === 'STAGE_LYRIC_LINES' && Array.isArray(msg.lines)) {
    const newKey = msg.lines.join('\n');
    const oldKey = (state.parsedLines || []).join('\n');
    if (newKey !== oldKey) {
      state.parsedLines = msg.lines;
      state.translatedLines = null;
      state.romanizedLines = null;
      if (state.enableTranslate || state.enableRomanize) {
        refreshTranslationAndRomanization(true);
      }
    }
  }
});

// Metadata inputs
els.title.addEventListener('input', () => {
  state.title = els.title.value;
  markContentLoaded();
  syncConfigToStage();
});
els.artist.addEventListener('input', () => {
  state.artist = els.artist.value;
  syncConfigToStage();
});
els.album.addEventListener('input', () => {
  state.album = els.album.value;
  syncConfigToStage();
});

// Fetch Lyrics from NewSync providers
async function fetchLyricsFromSource() {
  if (!state.title || state.title === 'Judul lagu') {
    setStatus(els.lyricStatus, 'Isi Judul Lagu dan Artist terlebih dahulu sebelum mencari lirik.', 'error');
    return;
  }
  els.btnFetchLyrics.disabled = true;
  setStatus(els.lyricStatus, `Mencari lirik di ${els.lyricSource.value}...`, 'loading');
  try {
    const resp = await fetch('/api/lyrics/fetch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: state.title,
        artist: state.artist,
        album: state.album,
        duration: state.duration,
        videoId: state.videoId,
        source: els.lyricSource.value
      })
    });
    const data = await resp.json();
    if (data.found) {
      if (data.format === 'kpoe') {
        state.kpoeData = data.kpoeData;
        state.unisonData = null;
        state.lyricsText = '';
        state.lyricsFormat = 'kpoe';
      } else if (data.format === 'unison') {
        state.kpoeData = null;
        state.unisonData = data.unisonData;
        state.lyricsText = '';
        state.lyricsFormat = 'unison';
      } else {
        state.kpoeData = null;
        state.unisonData = null;
        state.lyricsText = data.lyricsText;
        state.lyricsFormat = data.format || 'lrc';
      }
      setStatus(els.lyricStatus, `Lirik dimuat dari: ${data.provider}`, 'success');
      markContentLoaded();
      syncConfigToStage();
    } else {
      setStatus(els.lyricStatus, data.error || 'Lirik tidak ditemukan. Coba pilih provider lain.', 'error');
    }
  } catch (err) {
    setStatus(els.lyricStatus, `Gagal menghubungi server lirik: ${err.message}`, 'error');
  } finally {
    els.btnFetchLyrics.disabled = false;
  }
}
els.btnFetchLyrics.addEventListener('click', fetchLyricsFromSource);

// Mode Simple: Fetch YouTube Music Info + Artwork + Animated Art + Lyrics + Audio
async function fetchFromYouTubeMusic() {
  const url = els.ytUrl.value.trim();
  if (!url) {
    setStatus(els.ytStatus, 'Tempel tautan YouTube Music terlebih dahulu.', 'error');
    els.ytUrl.focus();
    return;
  }
  els.btnFetchYt.disabled = true;
  setStatus(els.ytStatus, 'Mengambil metadata dan artwork dari YouTube Music...', 'loading');
  try {
    const resp = await fetch('/api/ytmusic/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || 'Gagal mengambil metadata lagu.');

    state.videoId = data.videoId || '';
    state.title = data.title;
    state.artist = data.artist;
    state.album = data.album;
    state.coverUrl = data.proxiedArtworkUrl;
    state.animatedArtUrl = '';

    els.title.value = data.title;
    els.artist.value = data.artist;
    els.album.value = data.album;
    if (data.duration > 0) {
      state.duration = data.duration;
      els.scrubber.max = data.duration;
      els.timeTotal.textContent = formatTime(data.duration);
      els.duration.value = Math.ceil(data.duration);
      updateFrameSummary();
    }

    setStatus(els.ytStatus, `Berhasil dimuat: ${data.title}, ${data.artist}`, 'success');
    markContentLoaded();
    syncConfigToStage();

    if (els.chkAnimatedArt.checked) {
      fetch('/api/artwork/animated', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: state.title,
          artist: state.artist,
          album: state.album,
          duration: state.duration
        })
      })
        .then((r) => r.json())
        .then((art) => {
          if (art.found && art.videoUrl) {
            state.animatedArtUrl = art.videoUrl;
            setStatus(els.ytStatus, `Berhasil dimuat: ${data.title} (Animated Artwork aktif)`, 'success');
            syncConfigToStage();
          }
        })
        .catch(() => {});
    }

    await fetchLyricsFromSource();

    setStatus(els.audioStatus, 'Mengunduh audio dari YouTube Music...', 'loading');
    fetch('/api/ytmusic/audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url })
    })
      .then((r) => r.json())
      .then((audioData) => {
        if (audioData.filename && audioData.url) {
          state.audioUrl = audioData.url;
          state.audioFilename = audioData.filename;
          els.audio.src = audioData.url;
          els.audio.load();
          setStatus(
            els.audioStatus,
            audioData.cached ? 'Audio YouTube Music siap (dari cache).' : `Audio YouTube Music siap (${audioData.filename}).`,
            'success'
          );
          if (state.playing) {
            els.audio.currentTime = state.currentTime;
            els.audio.play().catch(() => {});
          }
        } else {
          setStatus(els.audioStatus, `Audio gagal diunduh: ${audioData.error || 'coba unggah file audio manual.'}`, 'error');
        }
      })
      .catch((err) => {
        setStatus(els.audioStatus, `Audio gagal diunduh: ${err.message}`, 'error');
      });
  } catch (err) {
    setStatus(els.ytStatus, `Gagal memuat tautan: ${err.message}`, 'error');
  } finally {
    els.btnFetchYt.disabled = false;
  }
}

els.btnFetchYt.addEventListener('click', fetchFromYouTubeMusic);
els.ytUrl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    fetchFromYouTubeMusic();
  }
});

async function uploadFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/upload', { method: 'POST', body: fd });
  if (!res.ok) throw new Error('Gagal mengunggah file.');
  return res.json();
}

// Cover upload
els.coverInput.addEventListener('change', async () => {
  const file = els.coverInput.files?.[0];
  if (!file) return;
  setStatus(els.coverStatus, 'Mengunggah gambar cover...', 'loading');
  try {
    const data = await uploadFile(file);
    state.coverUrl = data.url;
    state.animatedArtUrl = '';
    setStatus(els.coverStatus, `Terpasang: ${file.name}`, 'success');
    markContentLoaded();
    syncConfigToStage();
  } catch (_) {
    setStatus(els.coverStatus, 'Gagal mengunggah gambar cover.', 'error');
  }
});

// Audio upload
els.audioInput.addEventListener('change', async () => {
  const file = els.audioInput.files?.[0];
  if (!file) return;
  setStatus(els.audioStatus, 'Mengunggah file audio...', 'loading');
  try {
    const data = await uploadFile(file);
    state.audioUrl = data.url;
    state.audioFilename = data.filename;
    els.audio.src = data.url;
    els.audio.load();
    setStatus(els.audioStatus, `Terpasang: ${file.name}`, 'success');
    markContentLoaded();
  } catch (_) {
    setStatus(els.audioStatus, 'Gagal mengunggah audio.', 'error');
  }
});

els.audio.addEventListener('loadedmetadata', () => {
  if (Number.isFinite(els.audio.duration) && els.audio.duration > 0) {
    state.duration = els.audio.duration;
    els.scrubber.max = state.duration;
    els.timeTotal.textContent = formatTime(state.duration);
    els.duration.value = Math.ceil(state.duration);
    updateFrameSummary();
  }
});

els.chkAnimatedArt?.addEventListener('change', () => {
  if (!els.chkAnimatedArt.checked) {
    syncConfigToStage();
    return;
  }
  if (state.animatedArtUrl) {
    syncConfigToStage();
    return;
  }
  if (state.title) {
    fetch('/api/artwork/animated', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: state.title,
        artist: state.artist,
        album: state.album
      })
    })
      .then((r) => r.json())
      .then((art) => {
        if (art.found && art.videoUrl) {
          state.animatedArtUrl = art.videoUrl;
          syncConfigToStage();
        }
      })
      .catch(() => {});
  }
});

// Local lyrics list
async function loadLocalLyricsList() {
  try {
    const res = await fetch('/api/local-lyrics');
    const files = await res.json();
    for (const f of files) {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = f;
      els.localLyricSelect.appendChild(opt);
    }
  } catch (_) {}
}
loadLocalLyricsList();

els.localLyricSelect.addEventListener('change', async () => {
  const filename = els.localLyricSelect.value;
  if (!filename) return;
  setStatus(els.lyricStatus, `Memuat ${filename}...`, 'loading');
  try {
    const res = await fetch(`/api/local-lyrics/${encodeURIComponent(filename)}`);
    const data = await res.json();
    state.kpoeData = null;
    state.lyricsText = data.content;
    state.lyricsFormat = filename.toLowerCase().endsWith('.ttml') ? 'ttml' : 'lrc';
    setStatus(els.lyricStatus, `Lirik lokal dimuat: ${filename}`, 'success');
    markContentLoaded();
    syncConfigToStage();
  } catch (_) {
    setStatus(els.lyricStatus, 'Gagal memuat file lirik lokal.', 'error');
  }
});

// Lyric file upload
els.lyricInput.addEventListener('change', async () => {
  const file = els.lyricInput.files?.[0];
  if (!file) return;
  const text = await file.text();
  state.kpoeData = null;
  state.lyricsText = text;
  state.lyricsFormat = file.name.toLowerCase().endsWith('.ttml') ? 'ttml' : 'auto';
  setStatus(els.lyricStatus, `File lirik dimuat: ${file.name}`, 'success');
  if (els.lyricFileStatus) setStatus(els.lyricFileStatus, file.name, 'success');
  els.localLyricSelect.value = '';
  markContentLoaded();
  syncConfigToStage();
});

// Playback loop
let lastTick = null;
function playbackLoop(now) {
  if (state.playing) {
    if (state.audioUrl && !els.audio.paused) {
      syncTimeToStage(els.audio.currentTime);
    } else if (lastTick !== null) {
      const dt = (now - lastTick) / 1000;
      const next = state.currentTime + dt;
      if (next >= state.duration) {
        setPlaying(false);
        syncTimeToStage(0);
      } else {
        syncTimeToStage(next);
      }
    }
    lastTick = now;
    requestAnimationFrame(playbackLoop);
  } else {
    lastTick = null;
  }
}

function setPlaying(play) {
  state.playing = play;
  els.iconPlay.classList.toggle('hidden', play);
  els.iconPause.classList.toggle('hidden', !play);
  els.btnPlay.setAttribute('aria-label', play ? 'Jeda preview' : 'Putar preview');
  if (state.stageReady) {
    els.iframe.contentWindow.postMessage({ type: 'STUDIO_PLAYSTATE', playing: play }, '*');
  }
  if (play) {
    if (state.audioUrl) {
      els.audio.currentTime = state.currentTime;
      els.audio.play().catch(() => {});
    }
    lastTick = performance.now();
    requestAnimationFrame(playbackLoop);
  } else if (state.audioUrl) {
    els.audio.pause();
  }
}

els.btnPlay.addEventListener('click', () => setPlaying(!state.playing));
els.btnRewind.addEventListener('click', () => {
  if (state.audioUrl) els.audio.currentTime = 0;
  syncTimeToStage(0);
});
els.btnSkipBack.addEventListener('click', () => {
  const next = Math.max(0, state.currentTime - 5);
  if (state.audioUrl) els.audio.currentTime = next;
  syncTimeToStage(next);
});
els.btnSkipFwd.addEventListener('click', () => {
  const next = Math.min(state.duration, state.currentTime + 5);
  if (state.audioUrl) els.audio.currentTime = next;
  syncTimeToStage(next);
});

els.scrubber.addEventListener('input', () => {
  const sec = Number(els.scrubber.value) || 0;
  if (state.audioUrl) els.audio.currentTime = sec;
  syncTimeToStage(sec);
});

// Render MP4 with ETA and Cancel support
let activeRenderJobId = null;

function formatEta(sec) {
  if (sec === null || sec === undefined || !Number.isFinite(sec)) return '';
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `Sisa ~${s}d`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `Sisa ~${m}m ${r}d`;
}

els.btnCancelRender.addEventListener('click', async () => {
  if (!activeRenderJobId) return;
  els.btnCancelRender.disabled = true;
  els.statusText.textContent = 'Membatalkan render...';
  try {
    await fetch(`/api/render/${activeRenderJobId}/cancel`, { method: 'POST' });
  } catch (_) {}
});

els.btnRender.addEventListener('click', async () => {
  setPlaying(false);
  els.btnRender.disabled = true;
  els.btnCancelRender.disabled = false;
  els.btnCancelRender.classList.remove('hidden');
  els.btnDownload.classList.add('hidden');
  els.progressWrap.classList.remove('hidden');
  els.progressFill.style.width = '0%';
  els.statusText.classList.remove('is-error');
  els.statusText.textContent = 'Memulai proses render...';

  try {
    const res = await fetch('/api/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: state.title || 'lyric-video',
        artist: state.artist || '',
        album: state.album || '',
        coverUrl: state.coverUrl,
        animatedArtUrl: state.animatedArtUrl,
        audioFilename: state.audioFilename,
        lyricsText: state.lyricsText,
        lyricsFormat: state.lyricsFormat,
        kpoeData: state.kpoeData,
        unisonData: state.unisonData,
        displayMode: getDisplayMode(),
        translatedLines: state.enableTranslate ? state.translatedLines : null,
        romanizedLines: state.enableRomanize ? state.romanizedLines : null,
        lyricOffsetMs: state.lyricOffsetMs,
        lyricFontSize: state.lyricFontSize,
        credits: state.credits,
        bgStyle: state.bgStyle,
        fps: Number(els.fps.value) || 60,
        startTime: Number(els.start.value) || 0,
        duration: Number(els.duration.value) || 15,
        crf: Number(els.crf.value) || 16
      })
    });

    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Gagal memulai render.');

    const jobId = data.jobId;
    activeRenderJobId = jobId;
    const poll = setInterval(async () => {
      try {
        const jr = await fetch(`/api/render/${jobId}`);
        const job = await jr.json();
        els.progressFill.style.width = `${job.progress || 0}%`;

        if (job.status === 'rendering') {
          const eta = formatEta(job.etaSeconds);
          els.statusText.textContent = eta
            ? `Frame ${job.currentFrame}/${job.totalFrames} (${job.progress}%) | ${eta}`
            : `Frame ${job.currentFrame}/${job.totalFrames} (${job.progress}%)`;
        } else if (job.status === 'finalizing') {
          els.statusText.textContent = 'Menyelesaikan encoding MP4...';
        } else if (job.status === 'cancelled') {
          clearInterval(poll);
          activeRenderJobId = null;
          els.btnCancelRender.classList.add('hidden');
          els.statusText.textContent = 'Render dibatalkan.';
          els.btnRender.disabled = false;
        } else if (job.status === 'done') {
          clearInterval(poll);
          activeRenderJobId = null;
          els.btnCancelRender.classList.add('hidden');
          const elapsed = ((job.finishedAt - job.startedAt) / 1000).toFixed(1);
          els.statusText.textContent = `Selesai dalam ${elapsed}d (${job.outputFilename})`;
          els.btnDownload.href = job.outputUrl;
          els.btnDownload.setAttribute('download', job.outputFilename);
          els.btnDownload.classList.remove('hidden');
          els.btnRender.disabled = false;
        } else if (job.status === 'error') {
          clearInterval(poll);
          activeRenderJobId = null;
          els.btnCancelRender.classList.add('hidden');
          els.statusText.classList.add('is-error');
          els.statusText.textContent = `Render gagal: ${job.error}`;
          els.btnRender.disabled = false;
        } else {
          els.statusText.textContent = `Menyiapkan (${job.status})...`;
        }
      } catch (err) {
        clearInterval(poll);
        activeRenderJobId = null;
        els.btnCancelRender.classList.add('hidden');
        els.statusText.classList.add('is-error');
        els.statusText.textContent = `Koneksi terputus: ${err.message}`;
        els.btnRender.disabled = false;
      }
    }, 500);
  } catch (err) {
    activeRenderJobId = null;
    els.btnCancelRender.classList.add('hidden');
    els.statusText.classList.add('is-error');
    els.statusText.textContent = `Gagal memulai: ${err.message}`;
    els.btnRender.disabled = false;
  }
});

// ============================================================================
// SING TAB — AI VOCAL REMOVER & VOCAL EXTRACTOR (Powered by Sing MDX-Net)
// ============================================================================
(() => {
  const stabLyrics = document.getElementById('stab-lyrics');
  const stabSing = document.getElementById('stab-sing');
  const panelLyrics = document.getElementById('panel-lyrics-mode');
  const panelSing = document.getElementById('panel-sing-mode');

  if (!stabLyrics || !stabSing || !panelLyrics || !panelSing) return;

  const setSideTab = (mode) => {
    const isSing = mode === 'sing';
    stabLyrics.classList.toggle('active', !isSing);
    stabLyrics.setAttribute('aria-selected', String(!isSing));
    stabSing.classList.toggle('active', isSing);
    stabSing.setAttribute('aria-selected', String(isSing));
    panelLyrics.classList.toggle('hidden', isSing);
    panelSing.classList.toggle('hidden', !isSing);
  };

  stabLyrics.addEventListener('click', () => setSideTab('lyrics'));
  stabSing.addEventListener('click', () => setSideTab('sing'));

  const singEls = {
    ytUrl: document.getElementById('sing-yt-url'),
    btnFetchYt: document.getElementById('btn-sing-fetch-yt'),
    btnUseCurrent: document.getElementById('btn-sing-use-current'),
    fileInput: document.getElementById('sing-audio-file'),
    sourceStatus: document.getElementById('sing-source-status'),
    backendBadge: document.getElementById('sing-backend-badge'),
    modelSelect: document.getElementById('sing-model-select'),
    overlapSelect: document.getElementById('sing-overlap-select'),
    btnProcess: document.getElementById('btn-sing-process'),
    btnCancel: document.getElementById('btn-sing-cancel'),
    progressWrap: document.getElementById('sing-progress-wrap'),
    progressFill: document.getElementById('sing-progress-fill'),
    statusText: document.getElementById('sing-status-text'),
    resultBox: document.getElementById('sing-result-box'),
    trackLabel: document.getElementById('sing-track-label'),
    previewAudio: document.getElementById('sing-preview-audio'),
    dlInst: document.getElementById('btn-sing-dl-inst'),
    dlVocal: document.getElementById('btn-sing-dl-vocal'),
    stemBtns: Array.from(document.querySelectorAll('.sing-stem-btn'))
  };

  const singState = {
    title: '',
    audioUrl: '',
    localBlobUrl: '',
    instUrl: '',
    vocalUrl: '',
    activeStem: 'inst',
    worker: null,
    jobId: 0,
    processing: false
  };

  const setSingStatus = (el, text, tone = '') => {
    if (!el) return;
    el.textContent = text;
    el.className = 'status-note' + (tone ? ` ${tone}` : '');
  };

  const sanitizeFilename = (name) => (name || 'sing-audio')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .trim()
    .slice(0, 80) || 'sing-audio';

  const revokeUrl = (url) => {
    if (url && url.startsWith('blob:')) {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }
  };

  // Encode stereo Float32Array to standard 16-bit PCM WAV Blob
  function encodeWavBlob(left, right, sampleRate) {
    const numSamples = left.length;
    const buffer = new ArrayBuffer(44 + numSamples * 4);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 4, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 2, true); // Stereo
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 4, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      let l = Math.max(-1, Math.min(1, left[i]));
      let r = Math.max(-1, Math.min(1, right[i]));
      view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7FFF, true);
      view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7FFF, true);
      offset += 4;
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  // Decode audio URL to 44.1kHz Stereo Float32Arrays (required by MDX-Net)
  async function decodeTo44100Stereo(audioUrl) {
    const res = await fetch(audioUrl);
    if (!res.ok) throw new Error(`Gagal mengunduh audio (${res.status})`);
    const arrayBuf = await res.arrayBuffer();

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    let decoded;
    try {
      decoded = await ctx.decodeAudioData(arrayBuf);
    } finally {
      ctx.close().catch(() => {});
    }

    const targetRate = 44100;
    if (decoded.sampleRate === targetRate && decoded.numberOfChannels >= 2) {
      return {
        sampleRate: targetRate,
        left: new Float32Array(decoded.getChannelData(0)),
        right: new Float32Array(decoded.getChannelData(1))
      };
    }

    const targetLen = Math.ceil(decoded.duration * targetRate);
    const offline = new OfflineAudioContext(2, targetLen, targetRate);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start(0);
    const rendered = await offline.startRendering();
    return {
      sampleRate: targetRate,
      left: new Float32Array(rendered.getChannelData(0)),
      right: new Float32Array(rendered.getChannelData(1))
    };
  }

  function updateStemPreview(stem) {
    singState.activeStem = stem;
    singEls.stemBtns.forEach((b) => b.classList.toggle('active', b.dataset.stem === stem));
    const targetUrl = stem === 'inst'
      ? singState.instUrl
      : (stem === 'vocal' ? singState.vocalUrl : singState.audioUrl);
    if (!targetUrl || !singEls.previewAudio) return;

    const prevTime = singEls.previewAudio.currentTime || 0;
    const wasPlaying = !singEls.previewAudio.paused;
    singEls.previewAudio.src = targetUrl;
    singEls.previewAudio.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(prevTime) && prevTime > 0 && prevTime < singEls.previewAudio.duration) {
        singEls.previewAudio.currentTime = prevTime;
      }
      if (wasPlaying) singEls.previewAudio.play().catch(() => {});
    }, { once: true });
  }

  singEls.stemBtns.forEach((btn) => {
    btn.addEventListener('click', () => updateStemPreview(btn.dataset.stem));
  });

  // 1. Fetch YouTube / YouTube Music Audio
  singEls.btnFetchYt?.addEventListener('click', async () => {
    const url = singEls.ytUrl.value.trim();
    if (!url) {
      setSingStatus(singEls.sourceStatus, 'Masukkan link YouTube / YouTube Music terlebih dahulu.', 'error');
      return;
    }
    singEls.btnFetchYt.disabled = true;
    setSingStatus(singEls.sourceStatus, 'Mengambil info dan audio YouTube...', 'loading');
    try {
      const infoRes = await fetch('/api/ytmusic/info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });
      const info = await infoRes.json();
      if (!infoRes.ok) throw new Error(info.error || 'Gagal mengambil info YouTube');

      setSingStatus(singEls.sourceStatus, `Mengunduh audio: ${info.title}...`, 'loading');
      const audioRes = await fetch('/api/ytmusic/audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url })
      });
      const audioData = await audioRes.json();
      if (!audioRes.ok) throw new Error(audioData.error || 'Gagal mengunduh audio YouTube');

      revokeUrl(singState.localBlobUrl);
      singState.localBlobUrl = '';
      singState.title = info.artist ? `${info.artist} - ${info.title}` : (info.title || 'sing-track');
      singState.audioUrl = audioData.audioUrl || audioData.url;
      setSingStatus(singEls.sourceStatus, `Audio siap diproses: ${singState.title}`, 'success');
    } catch (err) {
      setSingStatus(singEls.sourceStatus, err.message || 'Gagal memuat audio YouTube.', 'error');
    } finally {
      singEls.btnFetchYt.disabled = false;
    }
  });

  // 2. Reuse audio already loaded in Lirik tab
  singEls.btnUseCurrent?.addEventListener('click', () => {
    if (typeof state === 'undefined' || !state.audioUrl) {
      setSingStatus(singEls.sourceStatus, 'Belum ada audio yang dimuat di tab Lirik.', 'error');
      return;
    }
    revokeUrl(singState.localBlobUrl);
    singState.localBlobUrl = '';
    singState.audioUrl = state.audioUrl;
    singState.title = state.artist ? `${state.artist} - ${state.title}` : (state.title || 'sing-track');
    setSingStatus(singEls.sourceStatus, `Menggunakan audio dari tab Lirik: ${singState.title}`, 'success');
  });

  // 3. Upload local audio file
  singEls.fileInput?.addEventListener('change', () => {
    const file = singEls.fileInput.files?.[0];
    if (!file) return;
    revokeUrl(singState.localBlobUrl);
    singState.localBlobUrl = URL.createObjectURL(file);
    singState.audioUrl = singState.localBlobUrl;
    singState.title = file.name.replace(/\.[^.]+$/, '');
    setSingStatus(singEls.sourceStatus, `File audio siap: ${file.name}`, 'success');
  });

  // 4. Separate Vocals & Instrumental using Sing MDX-Net Web Worker
  singEls.btnProcess?.addEventListener('click', async () => {
    if (singState.processing) return;
    if (!singState.audioUrl) {
      setSingStatus(singEls.sourceStatus, 'Muat audio dulu (link YouTube, tab Lirik, atau unggah file).', 'error');
      return;
    }

    singState.processing = true;
    const jobId = ++singState.jobId;
    singEls.btnProcess.disabled = true;
    singEls.btnCancel.classList.remove('hidden');
    singEls.progressWrap.classList.remove('hidden');
    singEls.progressFill.style.width = '4%';
    singEls.statusText.textContent = 'Mendekode & resampling audio ke 44.1kHz stereo...';
    singEls.resultBox.classList.add('hidden');

    try {
      const { left, right, sampleRate } = await decodeTo44100Stereo(singState.audioUrl);
      if (!singState.processing || singState.jobId !== jobId) return;

      if (!singState.worker) {
        singState.worker = new Worker('/sing-worker.js', { type: 'module' });
      }

      const worker = singState.worker;
      worker.onmessage = (e) => {
        const m = e.data;
        if (!m || (m.jobId && m.jobId !== jobId)) return;

        if (m.type === 'status') {
          singEls.statusText.textContent = m.message;
        } else if (m.type === 'backend') {
          singEls.backendBadge.textContent = m.backend === 'webgpu' ? 'WebGPU' : 'WASM';
          singEls.statusText.textContent = `Memisahkan vokal (${m.backend.toUpperCase()})...`;
        } else if (m.type === 'progress') {
          singEls.progressFill.style.width = `${m.percent}%`;
          singEls.statusText.textContent = `Memproses chunk ${m.done}/${m.total} (${m.percent}%) — ${m.backend.toUpperCase()}`;
        } else if (m.type === 'done') {
          singEls.progressFill.style.width = '100%';
          singEls.statusText.textContent = 'Selesai! Mengemas file WAV Instrumental & Vocal Only...';

          const instL = new Float32Array(m.instL);
          const instR = new Float32Array(m.instR);
          const vocL = new Float32Array(m.vocL);
          const vocR = new Float32Array(m.vocR);

          revokeUrl(singState.instUrl);
          revokeUrl(singState.vocalUrl);

          const instBlob = encodeWavBlob(instL, instR, m.sampleRate || 44100);
          const vocBlob = encodeWavBlob(vocL, vocR, m.sampleRate || 44100);
          singState.instUrl = URL.createObjectURL(instBlob);
          singState.vocalUrl = URL.createObjectURL(vocBlob);

          const baseName = sanitizeFilename(singState.title);
          singEls.dlInst.href = singState.instUrl;
          singEls.dlInst.download = `${baseName} (Instrumental).wav`;
          singEls.dlVocal.href = singState.vocalUrl;
          singEls.dlVocal.download = `${baseName} (Vocal Only).wav`;
          singEls.trackLabel.textContent = singState.title;

          singEls.resultBox.classList.remove('hidden');
          updateStemPreview('inst');

          singState.processing = false;
          singEls.btnProcess.disabled = false;
          singEls.btnCancel.classList.add('hidden');
          singEls.statusText.textContent = `Selesai dipisahkan (${m.backend.toUpperCase()}). Siap diputar & diunduh!`;
        } else if (m.type === 'cancelled') {
          singState.processing = false;
          singEls.btnProcess.disabled = false;
          singEls.btnCancel.classList.add('hidden');
          singEls.statusText.textContent = 'Proses dibatalkan.';
        } else if (m.type === 'error') {
          singState.processing = false;
          singEls.btnProcess.disabled = false;
          singEls.btnCancel.classList.add('hidden');
          singEls.statusText.textContent = `Error: ${m.message}`;
        }
      };

      worker.postMessage(
        {
          type: 'separate',
          jobId,
          modelId: singEls.modelSelect.value || 'inst_hq_5',
          overlap: Number(singEls.overlapSelect.value) || 0.25,
          sampleRate,
          mixL: left.buffer,
          mixR: right.buffer
        },
        [left.buffer, right.buffer]
      );
    } catch (err) {
      singState.processing = false;
      singEls.btnProcess.disabled = false;
      singEls.btnCancel.classList.add('hidden');
      singEls.statusText.textContent = `Gagal: ${err.message || err}`;
    }
  });

  singEls.btnCancel?.addEventListener('click', () => {
    if (!singState.processing) return;
    singState.worker?.postMessage({ type: 'cancel', jobId: singState.jobId });
    singState.processing = false;
    singEls.btnProcess.disabled = false;
    singEls.btnCancel.classList.add('hidden');
    singEls.statusText.textContent = 'Membatalkan proses...';
  });
})();
