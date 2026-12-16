import * as ort from '/sing/vendor/ort/ort.min.mjs';
import { STFT } from '/sing/src/dsp/stft.js';
import { MdxGrid, MdxAccumulator } from '/sing/src/dsp/mdx.js';

ort.env.wasm.wasmPaths = new URL('/sing/vendor/ort/', self.location.origin).href;
ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;

const sessions = new Map();
let registry = null;
let currentJobId = 0;
let cancelledJobId = 0;

async function loadRegistry() {
  if (registry) return registry;
  const res = await fetch('/sing/models/models.json');
  if (!res.ok) throw new Error('Gagal memuat daftar model Sing');
  registry = await res.json();
  return registry;
}

async function hasWebGPU() {
  try {
    if (!navigator.gpu) return false;
    const adapter = await navigator.gpu.requestAdapter();
    return !!adapter;
  } catch (_) {
    return false;
  }
}

async function getSession(modelId) {
  if (sessions.has(modelId)) return sessions.get(modelId);
  const reg = await loadRegistry();
  const spec = reg.models[modelId] || reg.models[reg.default];
  if (!spec) throw new Error('Model tidak ditemukan: ' + modelId);

  const modelUrl = new URL('/sing/models/' + spec.file, self.location.origin).href;
  let session = null;
  let backend = 'wasm';

  if (await hasWebGPU()) {
    try {
      session = await ort.InferenceSession.create(modelUrl, {
        executionProviders: ['webgpu'],
        graphOptimizationLevel: 'all'
      });
      backend = 'webgpu';
    } catch (err) {
      self.postMessage({ type: 'log', message: 'WebGPU tidak tersedia, fallback ke WASM: ' + (err?.message || err) });
    }
  }

  if (!session) {
    session = await ort.InferenceSession.create(modelUrl, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all'
    });
    backend = 'wasm';
  }

  const entry = {
    session,
    backend,
    spec,
    inputName: session.inputNames[0],
    outputName: session.outputNames[0]
  };
  sessions.set(modelId, entry);
  return entry;
}

self.onmessage = async (e) => {
  const msg = e.data;
  if (!msg) return;

  if (msg.type === 'cancel') {
    cancelledJobId = msg.jobId || currentJobId;
    return;
  }

  if (msg.type === 'separate') {
    const jobId = msg.jobId;
    currentJobId = jobId;
    try {
      self.postMessage({ type: 'status', jobId, stage: 'loading', message: 'Memuat model AI Sing (MDX-Net)...' });
      const { session, backend, spec, inputName, outputName } = await getSession(msg.modelId || 'inst_hq_5');
      if (cancelledJobId === jobId) {
        self.postMessage({ type: 'cancelled', jobId });
        return;
      }

      self.postMessage({ type: 'backend', jobId, backend, modelLabel: spec.label });

      const mixL = new Float32Array(msg.mixL);
      const mixR = new Float32Array(msg.mixR);
      const totalSamples = mixL.length;
      const overlap = typeof msg.overlap === 'number' ? msg.overlap : 0.25;
      const blockSize = 1024;

      const grid = new MdxGrid({
        nFft: spec.nFft,
        hop: spec.hop,
        dimT: spec.dimT,
        overlap,
        totalSamples,
        blockSize
      });
      const stft = new STFT({ nFft: spec.nFft, hop: spec.hop, dimF: spec.dimF });

      const instL = new Float32Array(totalSamples);
      const instR = new Float32Array(totalSamples);

      const acc = new MdxAccumulator(grid, {
        compensate: spec.compensate || 1.0,
        onBlockFinal: (b, l, r) => {
          const at = b * blockSize;
          for (let i = 0; i < l.length; i++) {
            const x = at + i;
            if (x < totalSamples) {
              instL[x] = Math.max(-1, Math.min(1, l[i]));
              instR[x] = Math.max(-1, Math.min(1, r[i]));
            }
          }
        }
      });

      const chunkL = new Float32Array(grid.chunkSize);
      const chunkR = new Float32Array(grid.chunkSize);
      const specBuf = new Float32Array(4 * spec.dimF * spec.dimT);

      for (let k = 0; k < grid.numChunks; k++) {
        if (cancelledJobId === jobId) {
          self.postMessage({ type: 'cancelled', jobId });
          return;
        }

        const start = grid.chunkStart(k);
        for (let i = 0; i < grid.chunkSize; i++) {
          const idx = start + i;
          if (idx >= 0 && idx < totalSamples) {
            chunkL[i] = mixL[idx];
            chunkR[i] = mixR[idx];
          } else {
            chunkL[i] = 0;
            chunkR[i] = 0;
          }
        }

        stft.forward([chunkL, chunkR], specBuf, 3);
        const inputTensor = new ort.Tensor('float32', specBuf, [1, 4, spec.dimF, spec.dimT]);
        const result = await session.run({ [inputName]: inputTensor });
        const outSpec = result[outputName].data;

        const outL = new Float32Array(grid.chunkSize);
        const outR = new Float32Array(grid.chunkSize);
        stft.inverse(outSpec, spec.dimT, [outL, outR]);
        acc.addChunkOutput(k, outL, outR);

        const done = k + 1;
        const percent = Math.round((done / grid.numChunks) * 100);
        self.postMessage({
          type: 'progress',
          jobId,
          done,
          total: grid.numChunks,
          percent,
          backend
        });
      }

      // Compute Vocal Only stem = Original Mix - Instrumental
      const vocL = new Float32Array(totalSamples);
      const vocR = new Float32Array(totalSamples);
      for (let i = 0; i < totalSamples; i++) {
        vocL[i] = Math.max(-1, Math.min(1, mixL[i] - instL[i]));
        vocR[i] = Math.max(-1, Math.min(1, mixR[i] - instR[i]));
      }

      self.postMessage(
        {
          type: 'done',
          jobId,
          backend,
          sampleRate: msg.sampleRate || 44100,
          instL: instL.buffer,
          instR: instR.buffer,
          vocL: vocL.buffer,
          vocR: vocR.buffer
        },
        [instL.buffer, instR.buffer, vocL.buffer, vocR.buffer]
      );
    } catch (err) {
      self.postMessage({
        type: 'error',
        jobId,
        message: err?.message || String(err)
      });
    }
  }
};
