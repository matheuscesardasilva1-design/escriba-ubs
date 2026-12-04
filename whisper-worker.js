// ============================================================================
// WHISPER LOCAL WORKER (WEBGPU / WASM NO NAVEGADOR — SEM INSTALAR NADA)
// Processa janelas nativas <= 28s com return_timestamps:false (evita travamentos
// conhecidos de chunking/timestamp no WebGPU) + autoteste de inferência no load.
// ============================================================================

let transformersModule = null;
let activePipeline = null;
let activeProfileKey = '';
let activeDeviceUsed = '';
let activeModelIdUsed = '';

const WHISPER_PROFILES = {
  turbo_compact: {
    modelId: 'onnx-community/whisper-large-v3-turbo',
    label: 'Whisper Turbo Intermediário'
  },
  turbo: {
    modelId: 'onnx-community/whisper-large-v3-turbo',
    label: 'Whisper Turbo FP16'
  },
  small: {
    modelId: 'onnx-community/whisper-small',
    label: 'Whisper Small'
  },
  base: {
    modelId: 'onnx-community/whisper-base',
    label: 'Whisper Base (CPU/UBS)'
  }
};

async function loadTransformersLibrary() {
  if (transformersModule) return transformersModule;
  const cdnUrls = [
    'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1',
    'https://esm.sh/@huggingface/transformers@3.8.1'
  ];
  let lastErr = null;
  for (const url of cdnUrls) {
    try {
      const mod = await import(url);
      if (mod && typeof mod.pipeline === 'function') {
        if (mod.env) {
          mod.env.allowLocalModels = false;
          mod.env.useBrowserCache = true;
          // Trava anti-travamento para PCs de clínica/UBS:
          // Sem Cross-Origin Isolation (COOP/COEP), ONNX WASM com >1 thread pode travar em Web Workers no Windows!
          if (mod.env.backends && mod.env.backends.onnx && mod.env.backends.onnx.wasm) {
            const canUseThreads = typeof self !== 'undefined' && Boolean(self.crossOriginIsolated);
            const hwCores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 2;
            mod.env.backends.onnx.wasm.numThreads = canUseThreads ? Math.max(1, Math.min(2, Math.floor(hwCores / 2))) : 1;
            mod.env.backends.onnx.wasm.proxy = false;
          }
        }
        transformersModule = mod;
        return mod;
      }
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Não foi possível carregar Transformers.js (${lastErr?.message || 'rede bloqueada'}).`);
}

async function detectWebGpuCapability() {
  try {
    if (typeof navigator === 'undefined' || !navigator.gpu) {
      return { hasWebGpu: false, hasF16: false, isStrongGpu: false };
    }
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return { hasWebGpu: false, hasF16: false, isStrongGpu: false };
    }
    const hasF16 = Boolean(adapter.features && adapter.features.has('shader-f16'));
    const maxBuf = Number(adapter.limits?.maxBufferSize || 0);
    const infoDesc = String(adapter.info?.description || adapter.info?.architecture || adapter.info?.vendor || '');
    const isSoftwareOrWeak = /swiftshader|llvmpipe|microsoft\s+basic|warp|software/i.test(infoDesc)
      || Boolean(adapter.isFallbackAdapter)
      || (maxBuf > 0 && maxBuf < 512 * 1024 * 1024);
    const isStrongGpu = Boolean(hasF16 && !isSoftwareOrWeak);
    return { hasWebGpu: !isSoftwareOrWeak, hasF16, isStrongGpu };
  } catch (_) {
    return { hasWebGpu: false, hasF16: false, isStrongGpu: false };
  }
}

function getDtypeForProfile(profileKey, device, hasF16) {
  if (profileKey === 'base' || profileKey === 'small') {
    if (device === 'webgpu') {
      return hasF16
        ? { encoder_model: 'fp16', decoder_model_merged: 'q4' }
        : { encoder_model: 'fp32', decoder_model_merged: 'q4' };
    }
    return { encoder_model: 'q8', decoder_model_merged: 'q8' };
  }
  if (profileKey === 'turbo_compact') {
    if (device === 'webgpu') {
      return hasF16
        ? { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' }
        : { encoder_model: 'q4', decoder_model_merged: 'q4' };
    }
    return { encoder_model: 'q4', decoder_model_merged: 'q4' };
  }
  // Receita oficial Transformers.js WebGPU para Máxima Precisão sem pico excessivo de VRAM:
  if (device === 'webgpu') {
    return hasF16
      ? { encoder_model: 'fp16', decoder_model_merged: 'q4' }
      : { encoder_model: 'q4', decoder_model_merged: 'q4' };
  }
  return { encoder_model: 'q8', decoder_model_merged: 'q8' };
}

function cleanWhisperPortugueseArtifacts(rawText) {
  let t = String(rawText || '').trim();
  if (!t) return '';

  const silenceArtifacts = [
    /(?:^|\s)(?:Legendas?\s+pela\s+comunidade\s+Amara\.org|Subt[íi]tulos\s+realizados\s+por\s+la\s+comunidad\s+de\s+Amara\.org|Amara\.org)\.?/gi,
    /(?:^|\s)(?:Obrigado\s+por\s+assistir(?:\s+ao\s+v[íi]deo)?|Obrigada\s+por\s+assistir|Inscreva-se\s+no\s+canal|Curta\s+e\s+compartilhe|Ative\s+o\s+sininho|Deixe\s+seu\s+like)\.?/gi,
    /(?:^|\s)(?:Traduzido\s+por|Legendado\s+por|Revisado\s+por)[^.\n]{0,40}\.?/gi
  ];
  for (const re of silenceArtifacts) {
    t = t.replace(re, ' ');
  }

  t = t.replace(/(\b[^.!?\n]{8,90}[.!?]?)(?:\s+\1){2,}/gi, '$1');
  t = t.replace(/(\b\w+(?:\s+\w+){0,4}\b)(?:,?\s+\1){3,}/gi, '$1');

  return t.replace(/\s{2,}/g, ' ').trim();
}

async function getCachedFilesSetForModel(modelId) {
  const cachedSet = new Set();
  try {
    if (typeof caches === 'undefined') return cachedSet;
    const cache = await caches.open('transformers-cache');
    const keys = await cache.keys();
    for (const req of keys) {
      const url = String(req?.url || '');
      if (url.includes(modelId)) {
        const marker = '/resolve/main/';
        const idx = url.indexOf(marker);
        if (idx >= 0) {
          cachedSet.add(decodeURIComponent(url.slice(idx + marker.length).split('?')[0]));
        }
      }
    }
  } catch (_) {}
  return cachedSet;
}

async function ensureWhisperPipeline(profileKey, requestId) {
  const safeKey = WHISPER_PROFILES[profileKey] ? profileKey : 'turbo_compact';
  const profile = WHISPER_PROFILES[safeKey];

  if (activePipeline && activeProfileKey === safeKey) {
    return {
      pipe: activePipeline,
      device: activeDeviceUsed,
      modelId: activeModelIdUsed,
      label: profile.label
    };
  }

  if (activePipeline && typeof activePipeline.dispose === 'function') {
    try { await activePipeline.dispose(); } catch (_) {}
  }
  activePipeline = null;
  activeProfileKey = '';

  self.postMessage({
    type: 'status',
    requestId,
    stage: 'loading_lib',
    message: `Preparando motor ${profile.label}...`
  });

  const { pipeline } = await loadTransformersLibrary();
  const gpu = await detectWebGpuCapability();
  const cachedFilesSet = await getCachedFilesSetForModel(profile.modelId);

  const fileProgressMap = new Map();
  const progressCallback = (ev) => {
    if (!ev) return;
    if (ev.status === 'progress' && ev.file) {
      const isFileCached = cachedFilesSet.has(ev.file);
      fileProgressMap.set(ev.file, {
        loaded: Number(ev.loaded || 0),
        total: Number(ev.total || 0),
        progress: Number(ev.progress || 0),
        fromCache: isFileCached
      });
      let totalLoaded = 0;
      let totalBytes = 0;
      let allFromCache = true;
      for (const info of fileProgressMap.values()) {
        totalLoaded += info.loaded;
        totalBytes += info.total;
        if (!info.fromCache) allFromCache = false;
      }
      const overallPct = totalBytes > 0
        ? Math.min(99, Math.round((totalLoaded / totalBytes) * 100))
        : Math.min(99, Math.round(ev.progress || 0));
      self.postMessage({
        type: 'download_progress',
        requestId,
        file: ev.file,
        percent: overallPct,
        fromCache: allFromCache,
        loadedMB: Math.round(totalLoaded / 1048576),
        totalMB: totalBytes > 0 ? Math.round(totalBytes / 1048576) : 0
      });
    } else if (ev.status === 'ready') {
      self.postMessage({
        type: 'status',
        requestId,
        stage: 'ready',
        message: `${profile.label} carregado! Validando inferência...`
      });
    }
  };

  // SEGURANÇA ANTI-TRAVAMENTO:
  // - Modelos grandes (turbo / turbo_compact) SÓ rodam se a máquina tiver GPU WebGPU forte (FP16).
  //   JAMAIS tenta rodar Whisper Turbo na CPU/WASM de um PC comum de clínica/UBS (isso congela o Windows!).
  // - Apenas o Whisper Small pode rodar em CPU/WASM (com no máximo 2 threads).
  const attempts = [];
  if (safeKey === 'turbo' || safeKey === 'turbo_compact') {
    if (!gpu.isStrongGpu) {
      throw new Error('Este computador não possui GPU WebGPU FP16 forte para o Whisper Turbo (evitado p/ não travar o PC — usando Gemini na nuvem).');
    }
    attempts.push({ device: 'webgpu', dtype: getDtypeForProfile(safeKey, 'webgpu', gpu.hasF16) });
    if (safeKey === 'turbo') {
      attempts.push({ device: 'webgpu', dtype: { encoder_model: 'q4f16', decoder_model_merged: 'q4f16' } });
    }
  } else {
    if (gpu.hasWebGpu) {
      attempts.push({ device: 'webgpu', dtype: getDtypeForProfile(safeKey, 'webgpu', gpu.hasF16) });
    }
    attempts.push({ device: 'wasm', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } });
    attempts.push({ device: 'wasm', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' } });
  }

  let lastErr = null;
  for (const attempt of attempts) {
    try {
      self.postMessage({
        type: 'status',
        requestId,
        stage: 'loading_model',
        message: `Carregando ${profile.label} (${attempt.device === 'webgpu' ? 'WebGPU • Acelerado' : 'CPU / WASM'})...`
      });
      const pipe = await pipeline('automatic-speech-recognition', profile.modelId, {
        device: attempt.device,
        dtype: attempt.dtype,
        progress_callback: progressCallback
      });

      // Autoteste rápido de 1s de áudio silencioso: garante que o shader WebGPU/WASM realmente executa inferência sem travar!
      self.postMessage({
        type: 'status',
        requestId,
        stage: 'warmup',
        message: `Validando motor ${profile.label} (${attempt.device === 'webgpu' ? 'WebGPU' : 'CPU'})...`
      });
      await pipe(new Float32Array(16000), {
        language: 'portuguese',
        task: 'transcribe',
        return_timestamps: false
      });

      activePipeline = pipe;
      activeProfileKey = safeKey;
      activeDeviceUsed = attempt.device;
      activeModelIdUsed = profile.modelId;
      return {
        pipe,
        device: attempt.device,
        modelId: profile.modelId,
        label: profile.label
      };
    } catch (err) {
      lastErr = err;
      fileProgressMap.clear();
    }
  }

  throw new Error(`Falha ao iniciar ${profile.label}: ${lastErr?.message || 'erro desconhecido'}`);
}

self.addEventListener('message', async (event) => {
  const msg = event.data || {};
  const { type, requestId } = msg;

  try {
    if (type === 'check_capabilities') {
      const gpu = await detectWebGpuCapability();
      self.postMessage({
        type: 'capabilities_result',
        requestId,
        hasWebGpu: gpu.hasWebGpu,
        hasF16: gpu.hasF16,
        loadedProfile: activeProfileKey || '',
        loadedDevice: activeDeviceUsed || ''
      });
      return;
    }

    if (type === 'preload') {
      const info = await ensureWhisperPipeline(msg.profile || 'turbo_compact', requestId);
      self.postMessage({
        type: 'preload_done',
        requestId,
        profile: activeProfileKey,
        device: info.device,
        modelId: info.modelId,
        label: info.label
      });
      return;
    }

    if (type === 'transcribe_segment') {
      const info = await ensureWhisperPipeline(msg.profile || 'turbo_compact', requestId);
      const audioData = msg.audio instanceof Float32Array ? msg.audio : new Float32Array(msg.audio);

      // Cada segmento já chega <= 28s (janela nativa única do Whisper) -> return_timestamps:false (zero travamentos WebGPU!)
      const out = await info.pipe(audioData, {
        language: 'portuguese',
        task: 'transcribe',
        return_timestamps: false
      });

      const rawText = (out && typeof out.text === 'string' && out.text.trim())
        ? out.text
        : (out && Array.isArray(out.chunks) ? out.chunks.map(c => c?.text || '').join(' ') : '');
      const cleaned = cleanWhisperPortugueseArtifacts(rawText);

      self.postMessage({
        type: 'segment_done',
        requestId,
        segmentIndex: msg.segmentIndex,
        text: cleaned,
        device: info.device,
        label: info.label
      });
      return;
    }

    if (type === 'unload') {
      if (activePipeline && typeof activePipeline.dispose === 'function') {
        try { await activePipeline.dispose(); } catch (_) {}
      }
      activePipeline = null;
      activeProfileKey = '';
      activeDeviceUsed = '';
      activeModelIdUsed = '';
      self.postMessage({ type: 'unloaded', requestId });
      return;
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      message: err?.message || String(err)
    });
  }
});
