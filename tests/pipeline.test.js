// ============================================================================
// TESTES AUTOMATIZADOS ISOLADOS (100% MOCKS SINTÉTICOS — ZERO CHAVES/ÁUDIOS REAIS)
// Compatível com Node.js e JavaScriptCore (jsc).
// ============================================================================

(async function runAllPipelineTests() {
  const isJsc = typeof readFile === 'function' && typeof print === 'function' && typeof require === 'undefined';
  if (typeof globalThis.console === 'undefined') {
    globalThis.console = {
      log: (...a) => print(a.join(' ')),
      info: (...a) => print(a.join(' ')),
      debug: () => {},
      warn: (...a) => print('[WARN]', a.join(' ')),
      error: (...a) => print('[ERR]', a.join(' '))
    };
  } else if (typeof globalThis.console.debug !== 'function') {
    globalThis.console.debug = () => {};
  }
  const log = (...args) => (typeof console !== 'undefined' && console.log ? console.log(...args) : print(args.join(' ')));
  const readSource = (relPath) => {
    if (isJsc) return readFile(relPath);
    const fs = require('fs');
    const path = require('path');
    return fs.readFileSync(path.resolve(relPath), 'utf8');
  };

  function assert(cond, msg) {
    if (!cond) throw new Error('ASSERTION FAILED: ' + msg);
  }
  function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(`ASSERTION FAILED: ${msg} (expected=${JSON.stringify(expected)}, actual=${JSON.stringify(actual)})`);
    }
  }

  // --- Shims leves de Browser/DOM/IndexedDB para executar db.js e app.js reais ---
  const storageData = new Map();
  const makeStorage = () => ({
    get length() { return storageData.size; },
    key(i) { return Array.from(storageData.keys())[i] || null; },
    getItem(k) { return storageData.has(k) ? storageData.get(k) : null; },
    setItem(k, v) { storageData.set(k, String(v)); },
    removeItem(k) { storageData.delete(k); },
    clear() { storageData.clear(); }
  });

  if (typeof globalThis.setInterval === 'undefined') {
    globalThis.setInterval = (fn, ms) => {
      let active = true;
      const obj = { cancel: () => { active = false; } };
      const tick = () => {
        if (!active) return;
        try { fn(); } catch (_) {}
        if (active) setTimeout(tick, Math.max(10, ms || 50));
      };
      setTimeout(tick, Math.max(10, ms || 50));
      return obj;
    };
    globalThis.clearInterval = (obj) => { if (obj && obj.cancel) obj.cancel(); };
  }
  if (typeof globalThis.clearTimeout === 'undefined') {
    globalThis.clearTimeout = () => {};
  }
  const origSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms) => {
    // Evita que timers longos de watchdog/idle (> 1500ms) mantenham o event loop de jsc aberto após o término
    if ((ms || 0) > 1500) return { __skippedLongTimer: true };
    return origSetTimeout(fn, ms);
  };
  if (typeof globalThis.AbortController === 'undefined') {
    globalThis.AbortController = class AbortController {
      constructor() {
        this._listeners = [];
        this.signal = {
          aborted: false,
          addEventListener: (ev, fn) => { if (ev === 'abort') this._listeners.push(fn); },
          removeEventListener: (ev, fn) => { this._listeners = this._listeners.filter(f => f !== fn); }
        };
      }
      abort() {
        if (this.signal.aborted) return;
        this.signal.aborted = true;
        for (const fn of [...this._listeners]) {
          try { fn(); } catch (_) {}
        }
      }
    };
  }

  class MockBlob {
    constructor(parts = [], opts = {}) {
      this._parts = parts;
      this.type = opts.type || '';
      let total = 0;
      for (const p of parts) {
        if (typeof p === 'string') total += p.length;
        else if (p instanceof ArrayBuffer) total += p.byteLength;
        else if (ArrayBuffer.isView(p)) total += p.byteLength;
        else if (p && typeof p.size === 'number') total += p.size;
      }
      this.size = total;
      this.lastModified = opts.lastModified || 1700000000000;
    }
    async arrayBuffer() {
      const buf = new ArrayBuffer(this.size);
      const u8 = new Uint8Array(buf);
      let off = 0;
      for (const p of this._parts) {
        if (p instanceof ArrayBuffer) {
          u8.set(new Uint8Array(p), off);
          off += p.byteLength;
        } else if (ArrayBuffer.isView(p)) {
          u8.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), off);
          off += p.byteLength;
        } else if (p instanceof MockBlob) {
          const ab = await p.arrayBuffer();
          u8.set(new Uint8Array(ab), off);
          off += ab.byteLength;
        } else if (typeof p === 'string') {
          for (let i = 0; i < p.length; i++) u8[off++] = p.charCodeAt(i) & 0xff;
        }
      }
      return buf;
    }
  }
  globalThis.Blob = MockBlob;

  globalThis.FileReader = class MockFileReader {
    readAsDataURL(blob) {
      Promise.resolve().then(() => {
        const mime = blob?.type || 'application/octet-stream';
        this.result = `data:${mime};base64,U1lOVEhFVElDX0FVRElPX0RBVEE=`;
        if (this.onloadend) this.onloadend();
      });
    }
  };

  // IndexedDB em memória com suporte a transações, put, get, getAll, index e keyCursor
  const idbStores = {
    consultations: new Map(),
    audio_chunks: new Map(),
    exam_files: new Map()
  };
  const makeKey = (storeName, val) => {
    if (storeName === 'consultations') return String(val.id);
    if (storeName === 'audio_chunks') return `${val.consultationId}::${val.chunkIndex}`;
    return String(val.fileId);
  };
  globalThis.IDBKeyRange = { only: (v) => ({ __only: v }) };
  globalThis.indexedDB = {
    open() {
      const req = {};
      Promise.resolve().then(() => {
        const dbObj = {
          objectStoreNames: { contains: () => true },
          transaction(storeNames) {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames];
            const tx = {
              oncomplete: null,
              onerror: null,
              objectStore(name) {
                if (!names.includes(name)) throw new Error('Store not in tx: ' + name);
                const map = idbStores[name];
                return {
                  put(val) {
                    map.set(makeKey(name, val), JSON.parse(JSON.stringify(val, (k, v) => v instanceof MockBlob ? { __blobSize: v.size, __blobType: v.type } : v)));
                    // Preserva Blob real fora do JSON clone quando for chunk
                    if (val && val.blob instanceof MockBlob) {
                      map.get(makeKey(name, val)).blob = val.blob;
                    }
                  },
                  get(key) {
                    const r = {};
                    Promise.resolve().then(() => {
                      r.result = map.has(String(key)) ? map.get(String(key)) : undefined;
                      if (r.onsuccess) r.onsuccess({ target: r });
                    });
                    return r;
                  },
                  getAll() {
                    const r = {};
                    Promise.resolve().then(() => {
                      r.result = Array.from(map.values());
                      if (r.onsuccess) r.onsuccess({ target: r });
                    });
                    return r;
                  },
                  openCursor() {
                    const r = {};
                    const entries = Array.from(map.entries());
                    let i = 0;
                    const step = () => {
                      if (i < entries.length) {
                        const [k, v] = entries[i];
                        r.result = {
                          key: k,
                          primaryKey: k,
                          value: v,
                          continue: () => { i++; step(); }
                        };
                      } else {
                        r.result = null;
                      }
                      if (r.onsuccess) r.onsuccess({ target: r });
                    };
                    Promise.resolve().then(step);
                    return r;
                  },
                  delete(key) {
                    map.delete(String(key));
                  },
                  clear() {
                    map.clear();
                  },
                  index(idxName) {
                    return {
                      getAll(range) {
                        const target = range && range.__only;
                        const r = {};
                        Promise.resolve().then(() => {
                          r.result = Array.from(map.values()).filter(v => v[idxName] === target);
                          if (r.onsuccess) r.onsuccess({ target: r });
                        });
                        return r;
                      },
                      openKeyCursor(range) {
                        const target = range && range.__only;
                        const r = {};
                        const matchingKeys = [];
                        for (const [k, v] of map.entries()) {
                          if (v[idxName] === target) matchingKeys.push(k);
                        }
                        let i = 0;
                        const step = () => {
                          if (i < matchingKeys.length) {
                            r.result = {
                              primaryKey: matchingKeys[i],
                              continue: () => { i++; step(); }
                            };
                          } else {
                            r.result = null;
                          }
                          if (r.onsuccess) r.onsuccess({ target: r });
                        };
                        Promise.resolve().then(step);
                        return r;
                      }
                    };
                  }
                };
              }
            };
            setTimeout(() => { if (tx.oncomplete) tx.oncomplete(); }, 0);
            return tx;
          }
        };
        if (req.onsuccess) req.onsuccess({ target: { result: dbObj } });
      });
      return req;
    }
  };

  const domElements = new Map();
  const makeMockEl = (id) => {
    if (domElements.has(id)) return domElements.get(id);
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      style: {},
      checked: false,
      disabled: false,
      options: [],
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
      listeners: {},
      addEventListener(ev, fn) { this.listeners[ev] = this.listeners[ev] || []; this.listeners[ev].push(fn); },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      appendChild() {}
    };
    domElements.set(id, el);
    return el;
  };
  ['rawTranscriptSummary', 'rawTranscriptText', 'auditAlertsBox', 'dailyTokenCounter', 'liveProcessingBanner', 'liveProcessingText', 'liveProcessingPercentBadge', 'liveProcessingBarWrap', 'liveProcessingBarFill', 'liveProcSpinner', 'btnCancelLiveProcessing', 'queueTotalBadge', 'mainEvolutionEditor', 'modalPrevConsultationEditor', 'modalPrevConsultationSummary', 'apiKeysQuotaDashboard'].forEach(makeMockEl);

  const docListeners = {};
  globalThis.localStorage = makeStorage();
  globalThis.sessionStorage = makeStorage();
  globalThis.document = {
    title: 'UBS Medical Scribe Test',
    documentElement: makeMockEl('__html__'),
    body: makeMockEl('__body__'),
    getElementById: (id) => makeMockEl(id),
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: (tag) => makeMockEl(`_tmp_${tag}_${Math.random()}`),
    addEventListener(ev, fn) { docListeners[ev] = docListeners[ev] || []; docListeners[ev].push(fn); }
  };
  globalThis.navigator = { userAgent: 'MockBrowser', language: 'pt-BR', storage: {} };
  globalThis.addEventListener = globalThis.addEventListener || (() => {});
  globalThis.removeEventListener = globalThis.removeEventListener || (() => {});
  globalThis.location = globalThis.location || { protocol: 'http:', hostname: 'localhost', href: 'http://localhost/' };
  if (typeof globalThis.URL === 'undefined') {
    globalThis.URL = class MockURL {
      constructor(u) { this.href = String(u || ''); }
      static createObjectURL() { return 'blob:mock'; }
      static revokeObjectURL() {}
    };
  } else {
    globalThis.URL.createObjectURL = () => 'blob:mock';
    globalThis.URL.revokeObjectURL = () => {};
  }
  globalThis.matchMedia = globalThis.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {} }));
  globalThis.crypto = globalThis.crypto || { subtle: { digest: async () => new Uint8Array(32).buffer } };
  globalThis.window = globalThis;
  globalThis.window.addEventListener = globalThis.addEventListener;
  globalThis.window.removeEventListener = globalThis.removeEventListener;
  globalThis.__UBS_ENABLE_TEST_HOOKS__ = true;
  globalThis.DEFAULT_TEMPLATES = {
    geral: { id: 'geral', name: 'Consulta Geral (SOAP)', icon: '🩺', templateText: 'SUBJETIVO\nOBJETIVO\nAVALIAÇÃO\nCONDUTA' }
  };
  globalThis.buildVerbatimAudioTranscriptionPrompt = () => 'Transcreva literalmente o áudio clínico.';
  globalThis.buildMedicalEvolutionPrompt = () => 'Estruture o SOAP em JSON.';
  globalThis.Worker = class MockWorker {
    constructor() { this.listeners = {}; this.onmessage = null; this.onerror = null; }
    addEventListener(ev, fn) { this.listeners[ev] = this.listeners[ev] || []; this.listeners[ev].push(fn); }
    postMessage(msg) {
      if (globalThis.__MOCK_WORKER_HANDLER__) {
        globalThis.__MOCK_WORKER_HANDLER__(msg, (resp) => {
          Promise.resolve().then(() => {
            const ev = { data: resp };
            if (typeof this.onmessage === 'function') this.onmessage(ev);
            for (const fn of (this.listeners.message || [])) fn(ev);
          });
        });
      }
    }
    terminate() {}
  };
  globalThis.WebSocket = class MockWebSocket {
    constructor(url) {
      this.url = url;
      setTimeout(() => {
        if (globalThis.__MOCK_WS_BEHAVIOR__) {
          globalThis.__MOCK_WS_BEHAVIOR__(this);
        } else {
          if (this.onopen) this.onopen();
          setTimeout(() => {
            if (this.onmessage) this.onmessage({ data: JSON.stringify({ setupComplete: true }) });
            if (this.onmessage) this.onmessage({ data: JSON.stringify({ serverContent: { modelTurn: { parts: [{ text: 'Texto parcial cortado sem turnComplete longo suficiente' }] } } }) });
            if (this.onclose) this.onclose({ code: 1006, reason: 'abrupt' });
          }, 0);
        }
      }, 0);
    }
    send() {}
    close() {}
  };

  // Decoder sintético de áudio 16 kHz mono: retorna Float32Array diretamente de buffers PCM ou por metadado do blob
  let mockAudioContextPcmQueue = [];
  globalThis.AudioContext = class MockAudioContext {
    async decodeAudioData(arrayBuf) {
      const custom = mockAudioContextPcmQueue.shift();
      const samples = custom || new Float32Array(Math.max(16000, Math.floor(arrayBuf.byteLength / 2)));
      if (!custom) {
        for (let i = 0; i < samples.length; i++) samples[i] = 0.05 * Math.sin(i * 0.1);
      }
      return {
        sampleRate: 16000,
        length: samples.length,
        duration: samples.length / 16000,
        numberOfChannels: 1,
        getChannelData: () => samples
      };
    }
    async close() {}
  };

  const baseDir = isJsc ? '/Users/matheus/.gemini/antigravity/scratch/ubs-medical-scribe/' : './';
  (0, eval)(readSource(baseDir + 'db.js'));
  (0, eval)(readSource(baseDir + 'app.js'));
  for (const fn of (docListeners.DOMContentLoaded || [])) {
    await fn();
  }

  const hooks = globalThis.__UBS_TEST_HOOKS__;
  assert(hooks && typeof hooks.callGeminiWithFallbackAndRetry === 'function', '__UBS_TEST_HOOKS__ disponível');

  const SYNTH_KEY_1 = 'SYNTH_TEST_KEY_ALPHA_0000000001';
  const SYNTH_KEY_2 = 'SYNTH_TEST_KEY_BETA_0000000002';

  const makeMockResponse = (status, bodyObj, headersObj = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (h) => headersObj[h] || headersObj[h.toLowerCase()] || null },
    async json() { return bodyObj; }
  });

  function setupTwoSyntheticKeys() {
    storageData.clear();
    localStorage.setItem('ubs_gemini_api_key', SYNTH_KEY_1);
    localStorage.setItem('ubs_second_api_key', SYNTH_KEY_2);
    localStorage.setItem('ubs_preferred_model', 'auto');
    localStorage.setItem('ubs_audio_engine_mode', 'cloud');
    hooks.resetTestState();
  }

  const results = [];
  async function runScenario(name, fn) {
    try {
      await fn();
      results.push({ name, status: 'PASS' });
      log(`✅ PASS: ${name}`);
    } catch (err) {
      results.push({ name, status: 'FAIL', error: err.message });
      log(`❌ FAIL: ${name} -> ${err.message}`);
    }
  }

  // CENÁRIO A: Rotação chave-primeiro dentro do mesmo modelo
  await runScenario('Cenário A — Rotação chave-primeiro (Modelo A × Chave 1 -> 429, Modelo A × Chave 2 -> 200)', async () => {
    setupTwoSyntheticKeys();
    const callLog = [];
    globalThis.fetch = async (url, init) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent\?key=([^&]+)/);
      const model = m[1];
      const key = decodeURIComponent(m[2]);
      const keySlot = key === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      callLog.push(`${model}|${keySlot}`);
      if (model === 'gemini-3-flash' && key === SYNTH_KEY_1) {
        return makeMockResponse(429, { error: { message: 'Quota exceeded per minute (RPM) retry in 4s' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[MÉDICO]: Tudo bem?' }] } }],
        usageMetadata: { totalTokenCount: 42 }
      });
    };

    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Teste' }] }] },
      SYNTH_KEY_1,
      null,
      { maxRounds: 1, baseBackoffMs: 10 }
    );
    assertEqual(callLog[0], 'gemini-3-flash|Chave 1', '1ª tentativa deve ser Modelo A + Chave 1');
    assertEqual(callLog[1], 'gemini-3-flash|Chave 2', '2ª tentativa deve ser Modelo A + Chave 2 antes de Modelo B');
    assert(!callLog.some(x => x.startsWith('gemini-2.5-flash')), 'Modelo B não deve ser chamado enquanto Chave 2 atende Modelo A');
    assertEqual(res.modelUsed, 'gemini-3-flash', 'Modelo usado deve ser gemini-3-flash');
    assertEqual(res.keySlot, 'Chave 2', 'Chave usada deve ser Chave 2');
  });

  // CENÁRIO B: fileUri preso à chave faz re-upload transparente para Chave 2 mantendo o mesmo modelo
  await runScenario('Cenário B — fileData.fileUri preso à Chave 1 destrava e re-envia na Chave 2 no mesmo modelo', async () => {
    setupTwoSyntheticKeys();
    const callLog = [];
    const uploadKeys = [];
    globalThis.fetch = async (url, init) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      if (url.includes('/upload/v1beta/files?key=')) {
        const key = decodeURIComponent(url.split('key=')[1]);
        const keySlot = key === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
        uploadKeys.push(keySlot);
        return makeMockResponse(200, {}, { 'X-Goog-Upload-URL': `https://mock-upload.local/${keySlot}` });
      }
      if (url.startsWith('https://mock-upload.local/')) {
        const slot = url.split('/').pop();
        return makeMockResponse(200, { file: { uri: `https://generativelanguage.googleapis.com/v1beta/files/synth_${slot.replace(/\s+/g, '_')}` } });
      }
      const m = url.match(/models\/([^:]+):generateContent\?key=([^&]+)/);
      const model = m[1];
      const key = decodeURIComponent(m[2]);
      const keySlot = key === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      const parsedBody = JSON.parse(init.body);
      const sentUri = parsedBody.contents[0].parts[0].fileData.fileUri;
      callLog.push({ model, keySlot, sentUri });
      if (key === SYNTH_KEY_1) {
        return makeMockResponse(429, { error: { message: 'Quota exceeded per minute (RPM) retry in 4s' } });
      }
      assert(sentUri.includes('Chave_2'), 'fileUri deve pertencer à Chave 2 após re-upload');
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ok fileUri' }] } }]
      });
    };

    const bigBlob = new MockBlob([new Uint8Array(20 * 1024 * 1024)], { type: 'audio/webm' });
    const uriKey1 = await hooks.uploadLargeFileToGeminiFileAPI(bigBlob, 'audio/webm', SYNTH_KEY_1);
    assert(uriKey1.includes('Chave_1'), 'Upload inicial feito na Chave 1');

    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ fileData: { mimeType: 'audio/webm', fileUri: uriKey1 } }, { text: 'Transcreva' }] }] },
      SYNTH_KEY_1,
      null,
      { maxRounds: 1, baseBackoffMs: 10 }
    );
    assertEqual(uploadKeys.join(','), 'Chave 1,Chave 2', 'Re-upload transparente feito na Chave 2');
    assertEqual(callLog.length, 2, 'Duas chamadas: Chave 1 depois Chave 2');
    assertEqual(callLog[1].model, 'gemini-3-flash', 'Chave 2 manteve o mesmo Modelo A');
    assertEqual(res.keySlot, 'Chave 2', 'Sucesso na Chave 2');
  });

  // CENÁRIO C: Cooldown granular — 429 diário na Chave 1 para Modelo A NÃO bloqueia Modelo A na Chave 2
  await runScenario('Cenário C — Cooldown granular (429 diário na Chave 1 não bloqueia Modelo A na Chave 2)', async () => {
    setupTwoSyntheticKeys();
    const callLog = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent\?key=([^&]+)/);
      const model = m[1];
      const key = decodeURIComponent(m[2]);
      const keySlot = key === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      callLog.push(`${model}|${keySlot}`);
      if (model === 'gemini-3-flash' && key === SYNTH_KEY_1) {
        return makeMockResponse(429, { error: { message: 'Quota exceeded for quota metric requests_per_day PerDay limit: 20' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ok granular' }] } }]
      });
    };

    const res1 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Bloco 1' }] }] },
      SYNTH_KEY_1,
      null,
      { maxRounds: 1, baseBackoffMs: 10 }
    );
    assertEqual(res1.modelUsed, 'gemini-3-flash', 'Bloco 1 usa Modelo A na Chave 2');
    assertEqual(res1.keySlot, 'Chave 2', 'Bloco 1 caiu para Chave 2 no mesmo Modelo A');

    // Na 2ª chamada, Chave 1 está marcada como esgotada hoje para Modelo A, mas Chave 2 deve continuar atendendo Modelo A direto!
    const callLog2Start = callLog.length;
    const res2 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Bloco 2' }] }] },
      SYNTH_KEY_1,
      null,
      { maxRounds: 1, baseBackoffMs: 10 }
    );
    const secondCallSeq = callLog.slice(callLog2Start);
    assertEqual(secondCallSeq.length, 1, 'Bloco 2 não insiste na Chave 1 esgotada e vai direto para Chave 2');
    assertEqual(secondCallSeq[0], 'gemini-3-flash|Chave 2', 'Modelo A permanece disponível na Chave 2');
    assertEqual(res2.modelUsed, 'gemini-3-flash', 'Modelo A preservado na Chave 2');
  });

  // CENÁRIO D: Truncamento / falha no segmento 2 da Etapa 1 segmentada
  await runScenario('Cenário D — Truncamento MAX_TOKENS no segmento 2 gera marcador, _stage1Complete=false e auditAlerts', async () => {
    setupTwoSyntheticKeys();
    idbStores.consultations.clear();
    idbStores.audio_chunks.clear();
    idbStores.exam_files.clear();

    // 300 segundos de PCM sintético -> gera 3 segmentos WAV (115s + 112s + overlap)
    const totalSamples = 300 * 16000;
    const pcm400 = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) pcm400[i] = 0.05 * Math.sin(i * 0.05);
    mockAudioContextPcmQueue = [pcm400];

    const consultId = 'cons_test_scen_d';
    const consultObj = {
      id: consultId,
      patientLabel: 'Paciente Teste D',
      templateId: 'geral',
      status: 'uploading',
      durationSeconds: 300,
      chunkCount: 1,
      audioBytes: 1024,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    await window.ScribeDB.saveConsultation(consultObj);
    await window.ScribeDB.saveAudioChunk(consultId, 0, new MockBlob([new Uint8Array(1024)], { type: 'audio/webm' }), 'audio/webm');

    let segCallIdx = 0;
    globalThis.fetch = async (url, init) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }]
        });
      }
      const parsed = JSON.parse(init.body);
      const userText = parsed.contents[0].parts.map(p => p.text || '').join('\n');
      const longSeg1 = Array.from({ length: 120 }, () => '[MÉDICO]: Qual a sua queixa principal hoje na consulta de rotina? [PACIENTE]: Sinto cefaleia leve.').join(' ');
      const longSeg3 = Array.from({ length: 120 }, () => '[MÉDICO]: Vou prescrever dipirona 500mg e orientar retorno se piorar. [PACIENTE]: Tudo bem, doutor.').join(' ');
      if (userText.includes('[PARTE 1 DE 3')) {
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: longSeg1 }] } }]
        });
      }
      if (userText.includes('[PARTE 2 DE 3')) {
        segCallIdx++;
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '[PACIENTE]: Estou com dor há três dias...' }] } }]
        });
      }
      if (userText.includes('[PARTE 3 DE 3')) {
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: longSeg3 }] } }]
        });
      }
      // Etapa 2 SOAP
      return makeMockResponse(200, {
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{
              text: JSON.stringify({
                evolucao_completa: '# Alergias: Nega\n# Tabagista: Não\n\nSUBJETIVO\nDor há 3 dias.\n\nOBJETIVO\nBEG, LOC, MUC.\n\nAVALIAÇÃO\nCefaleia.\n\nCONDUTA\nPrescrevo dipirona 500mg.',
                codigos_cid_ciap: ['R51'],
                alertas_auditoria: []
              })
            }]
          }
        }]
      });
    };

    const result = await hooks.processSingleConsultationWithGemini(consultObj, SYNTH_KEY_1);
    const saved = await window.ScribeDB.getConsultation(consultId);
    assert(segCallIdx >= 2, 'Parte 2 foi retentada após MAX_TOKENS');
    assert(result.rawTranscript.includes('[PARTE 2/3 INCOMPLETA/FALHOU]'), 'Marcador explícito presente na posição da parte 2');
    assertEqual(result.stage1Complete, false, 'stage1Complete deve ser false após truncamento');
    assertEqual(saved._stage1Complete, false, '_stage1Complete persistido no DB deve ser false');
    assert(result.auditAlerts.some(a => /Parte 2\/3/i.test(a)), 'auditAlerts deve conter alerta explícito da Parte 2/3');
    const summaryStr = hooks.formatRawTranscriptSummaryText(saved);
    assert(summaryStr.includes('2/3 partes ok') && summaryStr.includes('1 com falha/corte'), `Resumo deve refletir contagem (${summaryStr})`);
  });

  // CENÁRIO E: Concorrência / runToken e patchConsultation atômico
  await runScenario('Cenário E — Concorrência / runToken evita sobrescrita stale e patchConsultation preserva campos', async () => {
    setupTwoSyntheticKeys();
    idbStores.consultations.clear();
    idbStores.audio_chunks.clear();

    const consultId = 'cons_test_scen_e';
    await window.ScribeDB.saveConsultation({
      id: consultId,
      patientLabel: 'Paciente E',
      templateId: 'geral',
      status: 'uploading',
      rawTranscript: '',
      previousConsultationText: '',
      evolutionText: '',
      chunkCount: 1,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    await window.ScribeDB.saveAudioChunk(consultId, 0, new MockBlob([new Uint8Array(512)], { type: 'audio/webm' }), 'audio/webm');

    // 1. Testa atomicidade do patchConsultation: lê antes, mas patch preserva alteração concorrente
    await window.ScribeDB.patchConsultation(consultId, (cur) => { cur.previousConsultationText = 'Texto concorrente editado no modal'; });
    await window.ScribeDB.patchConsultation(consultId, (cur) => { cur.status = 'queued'; });
    const afterPatch = await window.ScribeDB.getConsultation(consultId);
    assertEqual(afterPatch.previousConsultationText, 'Texto concorrente editado no modal', 'patchConsultation preservou campo concorrente');
    assertEqual(afterPatch.status, 'queued', 'patchConsultation aplicou novo status');

    // 2. Testa runToken: inicia execução antiga, dispara retranscribeConsultationAudioById durante a execução e garante que worker antigo NÃO grava
    let resolveOldWorker;
    const oldToken = hooks.issueConsultationRunToken(consultId);
    let writeCountOld = 0;
    const oldWorkerPromise = (async () => {
      await new Promise(r => { resolveOldWorker = r; });
      if (!hooks.isRunTokenStillValid(consultId, oldToken)) return 'discarded';
      writeCountOld++;
      await hooks.saveConsultationFields(consultId, (cur) => {
        if (!hooks.isRunTokenStillValid(consultId, oldToken)) return false;
        cur.rawTranscript = 'RESULTADO_OBSOLETO';
      });
      return 'written';
    })();

    // Evita queue rodando de verdade na chamada retranscribe mantendo status controlado via fetch mock
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ evolucao_completa: '# Alergias: Nega\n# Tabagista: Não\n\nSUBJETIVO\nNovo.\n\nOBJETIVO\nBEG.\n\nAVALIAÇÃO\nOk.\n\nCONDUTA\nOk.' }) }] } }]
      });
    };
    mockAudioContextPcmQueue = [];
    // Seta state.queueRunning temporariamente true para testar apenas invalidação e enfileiramento síncrono sem corrida de loop
    hooks.getStateForTest().queueRunning = true;
    await hooks.retranscribeConsultationAudioById(consultId);
    hooks.getStateForTest().queueRunning = false;

    const newToken = hooks.issueConsultationRunToken(consultId);
    assert(newToken !== oldToken, 'Novo runToken emitido');
    assertEqual(hooks.isRunTokenStillValid(consultId, oldToken), false, 'runToken antigo foi invalidado');

    resolveOldWorker();
    const oldOutcome = await oldWorkerPromise;
    assertEqual(oldOutcome, 'discarded', 'Worker antigo descartou escrita silenciosamente');
    assertEqual(writeCountOld, 0, 'Worker antigo não escreveu no IndexedDB');
    const latestRec = await window.ScribeDB.getConsultation(consultId);
    assert(latestRec.rawTranscript !== 'RESULTADO_OBSOLETO', 'Registro no IndexedDB não foi sobrescrito pelo worker antigo');
  });

  // CENÁRIO F: Overlap dedup sem apagar respostas curtas legítimas
  await runScenario('Cenário F — Deduplicação de overlap preserva "Não." e remove sobreposição real >= 4 palavras', async () => {
    const seg1 = '[MÉDICO]: Você sente alguma dor no peito ao respirar fundo?\n[PACIENTE]: Paciente não refere dor torácica.';
    const seg2 = '[PACIENTE]: Não.\n[MÉDICO]: Certo, vamos avaliar a pressão arterial agora.';
    const joinedShort = hooks.joinStage1SegmentsText([seg1, seg2]);
    assert(joinedShort.includes('[PACIENTE]: Não.'), 'Resposta curta "Não." NÃO deve ser apagada por substring');

    const segA = '[MÉDICO]: Bom dia dona Maria.\n[PACIENTE]: Estou tomando losartana cinquenta miligramas toda manhã.';
    const segB = '[PACIENTE]: Estou tomando losartana cinquenta miligramas toda manhã.\n[MÉDICO]: Ótimo, e a pressão tem ficado controlada?';
    const joinedOverlap = hooks.joinStage1SegmentsText([segA, segB]);
    const occurrences = joinedOverlap.match(/losartana cinquenta miligramas toda manhã/gi) || [];
    assertEqual(occurrences.length, 1, 'Linha sobreposta idêntica (>= 15 chars / >= 4 palavras) deve ser deduplicada');
    assert(joinedOverlap.includes('e a pressão tem ficado controlada?'), 'Conteúdo novo após overlap preservado');
  });

  // CENÁRIO G: Whisper — 23s silêncio + 5s fala baixa não descartado + retry em texto vazio
  await runScenario('Cenário G — Whisper não descarta bloco 28s (23s silêncio + 5s fala baixa) e faz retry', async () => {
    const sr = 16000;
    const pcm = new Float32Array(28 * sr); // 23s silêncio (zeros) + 5s fala baixa (amp 0.003)
    for (let i = 23 * sr; i < 28 * sr; i++) {
      pcm[i] = 0.003 * Math.sin(i * 0.25);
    }
    const metrics = hooks.computeAudioSpeechMetrics(pcm, sr);
    assert(metrics.rms < 0.0012, `RMS global deve ser < 0.0012 (atual=${metrics.rms.toFixed(6)}) para validar que filtro antigo falharia`);
    assert(metrics.activeSpeechSec >= 4.5, `activeSpeechSec deve ser ~5s (atual=${metrics.activeSpeechSec})`);
    assertEqual(hooks.shouldSkipWhisperSilentSegment(pcm, sr), false, 'Bloco com 5s de fala baixa NÃO deve ser descartado como silêncio');

    // Testa retry automático no transcribeAudioBlobsWithLocalWhisper quando 1ª resposta volta vazia
    hooks.setWhisperCapsForTest({ hasWebGpu: true, hasF16: true, isStrongGpu: true });
    let transcribeCalls = 0;
    globalThis.__MOCK_WORKER_HANDLER__ = (msg, reply) => {
      if (msg.type === 'preload') {
        reply({ type: 'preload_done', requestId: msg.requestId, device: 'webgpu', label: 'Whisper Mock' });
      } else if (msg.type === 'transcribe_segment') {
        transcribeCalls++;
        reply({
          type: 'segment_done',
          requestId: msg.requestId,
          segmentIndex: msg.segmentIndex,
          text: transcribeCalls === 1 ? '' : 'Paciente relata dor lombar leve.'
        });
      }
    };
    mockAudioContextPcmQueue = [pcm];
    const whisperRes = await hooks.transcribeAudioBlobsWithLocalWhisper([new MockBlob([new Uint8Array(1000)], { type: 'audio/webm' })]);
    assertEqual(transcribeCalls, 2, 'Whisper deve fazer 1 retry quando bloco com fala ativa retorna vazio');
    // Cenário G: testa também idle timer sem travar event loop
    assert(whisperRes.transcript.includes('Paciente relata dor lombar leve.'), 'Texto recuperado no retry do Whisper');
  });

  // BÔNUS: Gemma 4 multi-chave + timeout + validação JSON
  await runScenario('Bônus 1 — Gemma 4 rotaciona multi-chave e valida JSON na Etapa 2', async () => {
    setupTwoSyntheticKeys();
    const gemmaCalls = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent\?key=([^&]+)/);
      const model = m[1];
      const key = decodeURIComponent(m[2]);
      const keySlot = key === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      if (model.startsWith('gemma-4')) {
        gemmaCalls.push(`${model}|${keySlot}`);
        if (key === SYNTH_KEY_1) {
          return makeMockResponse(429, { error: { message: 'Quota exceeded per minute (RPM) retry in 4s' } });
        }
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
        });
      }
      return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
    };
    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Organizar SOAP' }] }], generationConfig: { responseMimeType: 'application/json' } },
      SYNTH_KEY_1,
      null,
      { allowGemmaFallback: true, maxRounds: 1, baseBackoffMs: 10, gemmaTimeoutMs: 5000 }
    );
    assert(gemmaCalls.includes('gemma-4-31b-it|Chave 1'), 'Gemma 4 tentou Chave 1');
    assert(gemmaCalls.includes('gemma-4-31b-it|Chave 2'), 'Gemma 4 rotacionou para Chave 2');
    assertEqual(res.isGemmaFallback, true, 'Marcado como isGemmaFallback');
  });

  // BÔNUS 2: Live WS bloqueado para áudio encapsulado + onclose sem turnComplete rejeita
  await runScenario('Bônus 2 — Live WebSocket rejeita áudio encapsulado e onclose sem turnComplete', async () => {
    let rejectedAudio = false;
    try {
      await hooks.callGeminiLiveWebSocket(
        { contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/webm', data: 'AAAA' } }] }] },
        SYNTH_KEY_1,
        'gemini-3-flash-live'
      );
    } catch (e) {
      rejectedAudio = /bloqueado/i.test(e.message);
    }
    assert(rejectedAudio, 'Live WS deve bloquear áudio encapsulado WebM/WAV');

    let rejectedIncomplete = false;
    try {
      await hooks.callGeminiLiveWebSocket(
        { contents: [{ role: 'user', parts: [{ text: 'Teste texto' }] }] },
        SYNTH_KEY_1,
        'gemini-3-flash-live'
      );
    } catch (e) {
      rejectedIncomplete = /sem turnComplete/i.test(e.message);
    }
    assert(rejectedIncomplete, 'Live WS onclose sem turnComplete deve rejeitar em vez de resolver texto parcial');
  });

  // CENÁRIO H: Prioridade Etapa 1 (Lite 500 RPD antes de principal) vs Etapa 2 (principal 20 RPD antes de Lite)
  await runScenario('Cenário H — Prioridade separada por etapa (Etapa 1 Lite antes de Hydrogen/3.8 vs Etapa 2 principal antes de Lite)', async () => {
    setupTwoSyntheticKeys();
    const stage1Order = [];
    const stage2Order = [];
    let currentPhase = 'stage1';
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent\?key=([^&]+)/);
      const model = m[1];
      const keySlot = decodeURIComponent(m[2]) === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      if (currentPhase === 'stage1') {
        stage1Order.push(`${model}|${keySlot}`);
        if (model === 'gemini-3.5-flash-lite' && keySlot === 'Chave 1') {
          return makeMockResponse(429, { error: { message: 'RPM limit retry in 4s' } });
        }
        return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[MÉDICO]: Ok' }] } }] });
      }
      stage2Order.push(`${model}|${keySlot}`);
      if (model === 'gemini-4-hydrogen' && keySlot === 'Chave 1') {
        return makeMockResponse(429, { error: { message: 'RPM limit retry in 4s' } });
      }
      return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }] });
    };

    const res1 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Transcrever' }] }] },
      SYNTH_KEY_1,
      null,
      { preferLiteFirst: true, maxRounds: 1, baseBackoffMs: 10 }
    );
    assertEqual(stage1Order[0], 'gemini-3.5-flash-lite|Chave 1', 'Etapa 1 inicia por 3.5-flash-lite');
    assertEqual(stage1Order[1], 'gemini-3.5-flash-lite|Chave 2', 'Etapa 1 rotaciona chave-primeiro no 3.5-flash-lite');
    assertEqual(res1.downgradedFrom, '', 'Etapa 1 usando high-quota-lite não gera falso downgrade');

    currentPhase = 'stage2';
    const res2 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Estruturar SOAP' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10 }
    );
    assertEqual(stage2Order[0], 'gemini-4-hydrogen|Chave 1', 'Etapa 2 inicia por gemini-4-hydrogen');
    assertEqual(stage2Order[1], 'gemini-4-hydrogen|Chave 2', 'Etapa 2 rotaciona chave-primeiro no gemini-4-hydrogen antes de Lite');
    assertEqual(res2.modelUsed, 'gemini-4-hydrogen', 'Etapa 2 usou modelo principal');
  });

  // CENÁRIO I: Trava de TPM (>12K tokens) e intervalo de 60s por chave no Gemma 4
  await runScenario('Cenário I — Gemma 4 respeita trava de 12K tokens e intervalo de 60s por chave', async () => {
    setupTwoSyntheticKeys();
    const gemmaHitLog = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent\?key=([^&]+)/);
      const model = m[1];
      const keySlot = decodeURIComponent(m[2]) === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      if (model.startsWith('gemma-4')) {
        gemmaHitLog.push(`${model}|${keySlot}`);
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
        });
      }
      return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
    };

    // 1. Payload > 12K tokens (~46.000 chars) deve pular Gemma 4 completamente
    const hugeText = 'palavra '.repeat(6000);
    let threwTpm = false;
    try {
      await hooks.callGeminiWithFallbackAndRetry(
        { contents: [{ role: 'user', parts: [{ text: hugeText }] }] },
        SYNTH_KEY_1,
        null,
        { allowGemmaFallback: true, maxRounds: 1, baseBackoffMs: 10, gemmaTimeoutMs: 5000 }
      );
    } catch (e) {
      threwTpm = true;
    }
    assert(threwTpm, 'Payload >12K tokens deve pular Gemma 4 e não disparar chamada');
    assertEqual(gemmaHitLog.length, 0, 'Nenhuma chamada Gemma 4 deve ocorrer acima de 12K tokens');

    // 2. Duas chamadas seguidas (<60s) em payload pequeno: 1ª usa Chave 1, 2ª pula Chave 1 e usa Chave 2
    const r1 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Texto curto 1' }] }] },
      SYNTH_KEY_1,
      null,
      { allowGemmaFallback: true, maxRounds: 1, baseBackoffMs: 10, gemmaTimeoutMs: 5000 }
    );
    assertEqual(r1.keySlot, 'Chave 1', '1ª chamada Gemma 4 usa Chave 1');
    const r2 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Texto curto 2' }] }] },
      SYNTH_KEY_1,
      null,
      { allowGemmaFallback: true, maxRounds: 1, baseBackoffMs: 10, gemmaTimeoutMs: 5000 }
    );
    assertEqual(r2.keySlot, 'Chave 2', '2ª chamada (<60s) pula Chave 1 e usa Chave 2');
  });

  // CENÁRIO J: Remoção de tools em Gemini 3+ e 4 (mantendo em 2.5)
  await runScenario('Cenário J — Remove tools (google_search) em Gemini 3+ e 4 e mantém em 2.5', async () => {
    setupTwoSyntheticKeys();
    assertEqual(hooks.shouldStripToolsForModel('gemini-4-hydrogen'), true, 'Strip tools em 4-hydrogen');
    assertEqual(hooks.shouldStripToolsForModel('gemini-3.8-flash'), true, 'Strip tools em 3.8-flash');
    assertEqual(hooks.shouldStripToolsForModel('gemini-3-flash'), true, 'Strip tools em 3-flash');
    assertEqual(hooks.shouldStripToolsForModel('gemini-2.5-flash'), false, 'Mantém tools em 2.5-flash');

    let sentHasTools = null;
    globalThis.fetch = async (url, init) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [{ name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }]
        });
      }
      const parsed = JSON.parse(init.body);
      sentHasTools = Boolean(parsed.tools);
      return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ok' }] } }] });
    };
    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Pesquisar' }] }], tools: [{ google_search: {} }] },
      SYNTH_KEY_1,
      null,
      { maxRounds: 1, baseBackoffMs: 10 }
    );
    assertEqual(sentHasTools, false, 'tools não deve ser enviado ao endpoint para Gemini 3.8');
    assertEqual(res.usedWebGrounding, false, 'usedWebGrounding deve ser false quando tools removido');
  });

  // CENÁRIO K: Painel de cotas (2.5 Lite 20/dia, Hydrogen 20/dia, fuso America/Los_Angeles, Em uso exclusivo)
  await runScenario('Cenário K — Painel de cotas (2.5 Lite 20/dia, Hydrogen 20/dia, PST/PDT, Em uso único)', async () => {
    setupTwoSyntheticKeys();
    assertEqual(hooks.getModelDailyLimit('gemini-2.5-flash-lite'), 20, '2.5 Flash Lite deve ter limite 20/dia');
    assertEqual(hooks.getModelDailyLimit('gemini-4-hydrogen'), 20, 'Gemini 4 Hydrogen deve ter limite 20/dia');
    assert(hooks.MODEL_QUOTA_CATALOG.some(m => m.id === 'gemini-4-hydrogen'), 'Hydrogen consta no catálogo do painel');

    // 2026-12-18T03:00:00Z = 00:00 BRT (18/12), mas ainda 19:00 PST do dia 17/12 em Los Angeles!
    const pacificDate = hooks.getPacificQuotaDateString(new Date('2026-12-18T03:00:00Z'));
    assertEqual(pacificDate, '2026-12-17', 'Virada diária segue America/Los_Angeles (~05:00 BRT em dezembro)');

    hooks.recordKeyModelUsage(SYNTH_KEY_1, 'gemini-3.5-flash-lite', 100);
    hooks.recordKeyModelUsage(SYNTH_KEY_2, 'gemini-3.5-flash-lite', 120);
    hooks.renderApiKeysQuotaDashboard();
    const dashHtml = document.getElementById('apiKeysQuotaDashboard').innerHTML;
    const badgeMatches = dashHtml.match(/>Em uso</g) || [];
    const statusMatches = dashHtml.match(/🟢 Em uso \(/g) || [];
    assertEqual(badgeMatches.length, 1, 'Badge "Em uso" deve aparecer exatamente 1 vez (não duplicado nas 2 chaves)');
    assertEqual(statusMatches.length, 1, 'Status "Em uso" deve aparecer em apenas 1 chave/modelo');
  });

  // CENÁRIO L: validateGeminiResponse aceita resposta íntegra sem finishReason sem mascarar falhas
  await runScenario('Cenário L — validateGeminiResponse trata finishReason ausente com conteúdo íntegro sem mascarar MAX_TOKENS/SAFETY', async () => {
    const intactNoFinish = hooks.validateGeminiResponse({
      candidates: [{ content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nPaciente refere melhora clínica."}' }] } }]
    }, { expectJson: true });
    assertEqual(intactNoFinish.ok, true, 'JSON íntegro sem finishReason deve ser aceito');
    assertEqual(intactNoFinish.isAbnormalFinish, false, 'Não deve disparar retry falso');

    const truncNoFinish = hooks.validateGeminiResponse({
      candidates: [{ content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nTexto cortado no meio' }] } }]
    }, { expectJson: true });
    assertEqual(truncNoFinish.ok, false, 'JSON truncado sem finishReason NÃO deve ser aceito');

    const maxTok = hooks.validateGeminiResponse({
      candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
    }, { expectJson: true });
    assertEqual(maxTok.isTruncated, true, 'MAX_TOKENS nunca pode ser mascarado');
    assertEqual(maxTok.ok, false, 'MAX_TOKENS não deve passar como ok');

    const safety = hooks.validateGeminiResponse({
      candidates: [{ finishReason: 'SAFETY', content: { parts: [{ text: 'Texto' }] } }]
    });
    assertEqual(safety.isBlocked, true, 'SAFETY nunca pode ser mascarado');
  });

  // CENÁRIO M: Espaço obrigatório após ":" em rótulos de falante
  await runScenario('Cenário M — Espaço obrigatório após Médico:/Paciente: na normalização e renderização', async () => {
    const norm = hooks.normalizeTranscriptSpeakerLabels('Médico:Assi, como o senhor está? Paciente:Melhor hoje. Tudo bem, Médico:Assi de novo.');
    assert(norm.includes('[MÉDICO]: Assi, como o senhor está?'), 'Médico:Assi no início deve ganhar espaço após ":"');
    assert(norm.includes('[PACIENTE]: Melhor hoje.'), 'Paciente:Melhor deve quebrar linha e ganhar espaço após ":"');
    assert(norm.includes('[MÉDICO]: Assi de novo.'), 'Médico:Assi no meio da linha após vírgula deve quebrar linha e ganhar espaço');

    const containerEl = { innerHTML: '', textContent: '' };
    hooks.renderFormattedRawTranscript(containerEl, '[MÉDICO]: Assi, como vai?');
    assert(containerEl.innerHTML.includes('>Médico: </span><span>Assi, como vai?</span>'), 'renderFormattedRawTranscript deve manter espaço após Médico:');
    assert(!containerEl.innerHTML.includes('Médico:</span><span>'), 'Não pode colar Médico: sem espaço antes da fala');
  });

  // CENÁRIO N: Captura de HTTP 503 em fallbackEvents e Relatório Técnico da aba Bug
  await runScenario('Cenário N — Captura de 503 em fallbackEvents e Relatório Técnico enriquecido na aba Bug', async () => {
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      const model = m[1];
      if (model === 'gemini-4-hydrogen') {
        return makeMockResponse(503, { error: { message: 'High demand / Service Unavailable 503' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
      });
    };

    const callEvents = [];
    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Estruturar SOAP teste' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2', fallbackEventsOut: callEvents }
    );
    assertEqual(res.modelUsed, 'gemini-3.8-flash', 'Após 503 no 4-hydrogen deve cair para 3.8-flash');
    assert(callEvents.length >= 1, 'fallbackEventsOut deve registrar o evento 503');
    assertEqual(callEvents[0].status, 503, 'Evento capturado deve ter status 503');
    assertEqual(callEvents[0].model, 'gemini-4-hydrogen', 'Evento deve apontar modelo 4-hydrogen');
    assertEqual(callEvents[0].keySlot, 'Chave 1', 'Evento deve mascarar chave como Chave 1');
    assertEqual(callEvents[0].nextModel, 'gemini-3.8-flash', 'Evento deve registrar próximo modelo do fallback');

    const bugConsultId = 'bug_diag_synth_001';
    await window.ScribeDB.saveConsultation({
      id: bugConsultId,
      patientLabel: 'Paciente Teste Sigiloso',
      templateId: 'geral',
      status: 'done',
      transcriptionEngine: 'gemini-cloud',
      modelUsed: 'gemini-3.8-flash',
      durationSeconds: 136,
      chunkCount: 45,
      examFileCount: 0,
      rawTranscript: 'Texto de consulta sintético que não pode vazar no bug report.',
      previousConsultationText: 'Texto prévio sintético de 4210 caracteres.',
      _stage1Complete: false,
      auditAlerts: [
        '⚠️ Etapa 1 possivelmente incompleta (MAX_TOKENS, 412 chars) — conferir áudio original.',
        'Paciente relata dor torácica sensível não deve vazar'
      ],
      _diagTelemetry: {
        stage1Model: 'gemini-3.5-flash-lite',
        stage1KeySlot: 'Chave 1',
        stage1FinishReason: 'MAX_TOKENS',
        stage1EstTokens: 18801,
        stage1Chars: 412,
        stage1Complete: false,
        stage2Model: 'gemini-3.8-flash',
        stage2KeySlot: 'Chave 1',
        stage2FinishReason: 'STOP',
        stage2ElapsedMs: 106420,
        hasPreviousConsultation: true,
        previousConsultationChars: 4210,
        fallbackEvents: callEvents
      }
    });

    const md = await hooks.buildBugReportMarkdown(bugConsultId);
    assert(md.includes('stage1Model: gemini-3.5-flash-lite'), 'Relatório deve incluir stage1Model');
    assert(md.includes('stage1KeySlot: Chave 1'), 'Relatório deve incluir stage1KeySlot');
    assert(md.includes('stage1FinishReason: MAX_TOKENS'), 'Relatório deve incluir stage1FinishReason');
    assert(md.includes('stage1EstTokens: 18801'), 'Relatório deve incluir stage1EstTokens');
    assert(md.includes('stage1Chars: 412'), 'Relatório deve incluir stage1Chars');
    assert(md.includes('stage1Complete: false'), 'Relatório deve incluir stage1Complete');
    assert(md.includes('stage2Model: gemini-3.8-flash'), 'Relatório deve incluir stage2Model');
    assert(md.includes('stage2KeySlot: Chave 1'), 'Relatório deve incluir stage2KeySlot');
    assert(md.includes('stage2FinishReason: STOP'), 'Relatório deve incluir stage2FinishReason');
    assert(md.includes('stage2ElapsedMs: 106420'), 'Relatório deve incluir stage2ElapsedMs');
    assert(md.includes('hasPreviousConsultation: true | previousConsultationChars: 4210'), 'Relatório deve incluir hasPreviousConsultation e previousConsultationChars');
    assert(md.includes('STAGE1_INCOMPLETE'), 'Relatório deve incluir código sanitizado de auditAlerts');
    assert(md.includes('HTTP/Status 503'), 'Relatório deve incluir evento 503 em fallbackEvents');
    assert(!md.includes(SYNTH_KEY_1) && !md.includes(SYNTH_KEY_2), 'Relatório JAMAIS pode conter chave de API');
    assert(!md.includes('Paciente Teste Sigiloso') && !md.includes('dor torácica'), 'Relatório JAMAIS pode vazar nome de paciente ou texto clínico');
  });

  // CENÁRIO O: OBJETIVO com teleconsulta/não examinado bloqueia BEG, LOC, MUC e LABS antigos não vazam em template geral
  await runScenario('Cenário O — Teleconsulta/não examinado mantém "Não referido / não examinado" e bloqueia LABS antigos', async () => {
    const rawTeleNoExam = '[MÉDICO]: Teleconsulta de acompanhamento. Paciente refere insônia há dois meses e tem 39 anos, sem exame físico presencial.\n[MÉDICO]: Vou prescrever dipirona e mirtazapina para acompanhamento.';
    const evoWithInventedObj = [
      '## CONSULTA CLÍNICA (SOAP) ##',
      '# MUC:',
      '# Tabagista: Nega',
      '# Alergias: Nega',
      '',
      'SUBJETIVO',
      'Paciente de 39 anos refere insônia há dois meses.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'EXAMES COMPLEMENTARES',
      '- LABS 02/02/2026: Hb 56 | Ht 39 | HbA1c 6%',
      '',
      'AVALIAÇÃO',
      'Insônia.',
      '',
      'CONDUTA',
      'Prescrevo mirtazapina.'
    ].join('\n');

    const origParsePrev = window.parsePreviousConsultationData;
    window.parsePreviousConsultationData = () => ({
      headerLines: ['# HAS', '# MUC:', '# Tabagista: Nega', '# Alergias: Nega'],
      promotedFromAvaliacao: [],
      labLines: ['- LABS 02/02/2026: Hb 15.6 | Ht 39 | HbA1c 6%'],
      usgLines: [],
      prevMucDirectives: null
    });
    try {
      const cleaned = hooks.cleanAndExtractCidFromEvolution(
        evoWithInventedObj,
        [],
        'geral',
        'EVOLUÇÃO ANTERIOR SINTÉTICA\n- LABS 02/02/2026: Hb 15.6 | Ht 39 | HbA1c 6%',
        '',
        '39',
        '',
        rawTeleNoExam,
        '',
        '',
        '',
        false,
        ''
      );
      const outText = cleaned.cleanText;
      assert(!/\bBEG,\s*LOC,\s*MUC\b/.test(outText), 'Em teleconsulta/sem exame físico, não pode manter BEG, LOC, MUC');
      assert(outText.includes('Não referido / não examinado'), 'OBJETIVO em teleconsulta deve conter "Não referido / não examinado"');
      assert(!/02\/02\/2026/.test(outText), 'LABS antigos de 02/02/2026 da evolução anterior não podem vazar para EXAMES COMPLEMENTARES de hoje');
    } finally {
      window.parsePreviousConsultationData = origParsePrev;
    }
  });

  // CENÁRIO P: Timeout rápido (<= 25000ms) na Etapa 2 para todos os modelos quando !isLastInPlan + gemini-3.5-flash abaixo de gemini-3-flash
  await runScenario('Cenário P — Timeout rápido <=25s em 3.8/3.6 quando !isLastInPlan e prioridade 3-flash-preview > 3.5-flash', async () => {
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    assert(hooks.scoreGeminiModelPriority('gemini-3-flash') > hooks.scoreGeminiModelPriority('gemini-3.5-flash'), 'gemini-3-flash deve ter prioridade maior que gemini-3.5-flash');
    assert(hooks.scoreGeminiModelPriority('gemini-3-flash-preview') > hooks.scoreGeminiModelPriority('gemini-3.5-flash'), 'gemini-3-flash-preview deve ter prioridade maior que gemini-3.5-flash');

    const timeoutsObserved = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      const model = m[1];
      if (model === 'gemini-3-flash-preview') {
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
        });
      }
      return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
    };

    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Estruturar SOAP' }] }] },
      SYNTH_KEY_1,
      null,
      {
        preferFullModel: true,
        fastTimeoutMs: 65000,
        maxRounds: 1,
        baseBackoffMs: 10,
        stageLabel: 'stage2',
        onAttemptTimeoutComputed: (info) => timeoutsObserved.push(info)
      }
    );
    assertEqual(res.modelUsed, 'gemini-3-flash-preview', 'Deve cair até gemini-3-flash-preview');
    const byModel = new Map(timeoutsObserved.map(t => [t.model, t]));
    assert(byModel.get('gemini-4-hydrogen').timeoutMs <= 25000, '4-hydrogen (!isLastInPlan) deve usar timeout rápido <= 25000ms');
    assert(byModel.get('gemini-3.8-flash').timeoutMs <= 25000, '3.8-flash (!isLastInPlan) deve usar timeout rápido <= 25000ms');
    assert(byModel.get('gemini-3.6-flash').timeoutMs <= 25000, '3.6-flash (!isLastInPlan) deve usar timeout rápido <= 25000ms');
    assert(byModel.get('gemini-3-flash-preview').isLastInPlan === true, 'gemini-3-flash-preview era o último da fila');
    assertEqual(byModel.get('gemini-3-flash-preview').timeoutMs, 65000, 'Último modelo da fila mantém fastTimeoutMs=65000');
  });

  // CENÁRIO Q: Cooldown escalonado (10m -> 30m -> 60m, zera em STOP) e promoção de lastHealthyStage2Pair
  await runScenario('Cenário Q — Cooldown escalonado em 503/timeout e promoção de lastHealthyStage2Pair', async () => {
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    const run2Calls = [];
    let phase = 'run1';
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.6-flash', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      const model = m[1];
      if (phase === 'run2') run2Calls.push(model);
      if (model === 'gemini-3-flash-preview') {
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
        });
      }
      return makeMockResponse(503, { error: { message: 'Service Unavailable 503' } });
    };

    const r1 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'SOAP 1' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(r1.modelUsed, 'gemini-3-flash-preview', 'Run 1 conclui em gemini-3-flash-preview');
    const internalAfterRun1 = hooks.getInternalState();
    assertEqual(internalAfterRun1.lastHealthyStage2Pair.model, 'gemini-3-flash-preview', 'lastHealthyStage2Pair registrado');

    const now = Date.now();
    const keyHash1 = SYNTH_KEY_1.slice(-8);
    const cool38 = internalAfterRun1.pairCooldownUntil[`text|${keyHash1}|gemini-3.8-flash`];
    assert(cool38 && (cool38.until - now) >= 9 * 60 * 1000 && (cool38.until - now) <= 11 * 60 * 1000, '1ª falha 503 aplica cooldown de ~10 min');

    // Run 2 imediata: deve ir direto em gemini-3-flash-preview sem tentar 4-hydrogen/3.8/3.6
    phase = 'run2';
    const r2 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'SOAP 2' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(r2.modelUsed, 'gemini-3-flash-preview', 'Run 2 usa gemini-3-flash-preview');
    assertEqual(run2Calls[0], 'gemini-3-flash-preview', '1ª tentativa da Run 2 vai direto ao lastHealthyStage2Pair');
    assertEqual(run2Calls.length, 1, 'Não deve insistir nos modelos em cooldown antes do par saudável');

    // Escalonamento direto: 2ª falha -> 30 min, 3ª -> 60 min, STOP zera para 10 min na próxima
    assertEqual(hooks.computeEscalatedOverloadCooldownMs(SYNTH_KEY_1, 'gemini-3.8-flash', 'text'), 30 * 60 * 1000, '2ª sobrecarga consecutiva -> 30 min');
    assertEqual(hooks.computeEscalatedOverloadCooldownMs(SYNTH_KEY_1, 'gemini-3.8-flash', 'text'), 60 * 60 * 1000, '3ª sobrecarga consecutiva -> 60 min');
    delete internalAfterRun1.pairCooldownUntil[`text|${keyHash1}|gemini-3.8-flash`];
    delete internalAfterRun1.pairOverloadStreak[`text|${keyHash1}|gemini-3.8-flash`];
    assertEqual(hooks.computeEscalatedOverloadCooldownMs(SYNTH_KEY_1, 'gemini-3.8-flash', 'text'), 10 * 60 * 1000, 'Após reset em STOP, próxima falha reinicia em 10 min');
  });

  // CENÁRIO R: Prompt da Etapa 2 e templates.js liberam AC expandida quando citada, proíbem # MUC: Nega indevido, dose redundante e inferências
  await runScenario('Cenário R — Prompt da Etapa 2 e templates.js: AC: BNF quando citada, dose sem prefixo redundante e sem # MUC: Nega indevido', async () => {
    const sys = hooks.buildStage2MedicalSystemInstruction();
    const txt = sys?.parts?.[0]?.text || '';
    assert(txt.includes('PROIBIDO "corrigir", recalcular, reduzir, converter em número de comprimidos/gotas/mL/embalagem'), 'System prompt deve proibir recalcular/reduzir/converter dose');
    assert(txt.includes('Dipirona 1g (dois comprimidos de 1g)'), 'System prompt deve proibir prefixar dose redundante');
    assert(txt.includes('2 comprimidos de 1g') && txt.includes('(02 comprimidos de 500mg)'), 'System prompt deve proibir trocar 2 comprimidos de 1g por (02 comprimidos de 500mg)');
    assert(txt.includes('alertas_auditoria'), 'Dose incomum deve manter texto literal e apenas sinalizar em alertas_auditoria');
    assert(txt.includes('AC: BNF, 2T, RR, sem sopros') && txt.includes('Não referido / não examinado'), 'System prompt deve liberar AC: BNF quando citada e manter Não referido / não examinado sem exame');
    assert(txt.includes('Alguma dúvida? Não.') && txt.includes('sem resolução completa') && txt.includes('Dor em membros inferiores') && txt.includes('Mialgia'), 'System prompt deve proibir # MUC: Nega por encerramento e inferência de falha/Mialgia');

    const tplSrc = readSource(baseDir + 'templates.js');
    assert(tplSrc.includes('EXPANSÃO PERMITIDA APENAS PARA AUSCULTA CARDÍACA CITADA') && tplSrc.includes('AC: BNF, 2T, RR, sem sopros'), 'templates.js deve permitir AC: BNF, 2T, RR, sem sopros apenas quando citada');
    assert(tplSrc.includes('SUBSTITUIÇÃO POR COMPONENTE') && tplSrc.includes('Não referido / não examinado'), 'templates.js deve ter regra de baseline dinâmico BEG/LOC/MUC e substituição por componente');
    assert(tplSrc.includes('Dipirona 1g (dois comprimidos de 1g)') && tplSrc.includes('(02 comprimidos de 500mg)'), 'templates.js deve proibir prefixo redundante e conversão de dose');
    assert(tplSrc.includes('Alguma dúvida? Não.') && tplSrc.includes('Dor em membros inferiores') && tplSrc.includes('sem resolução completa'), 'templates.js deve proibir # MUC: Nega indevido e inferências');
  });

  // CENÁRIO S: Persistência de lastHealthyStage2Pair e cooldowns 503/timeout em localStorage (sem expor chaves)
  await runScenario('Cenário S — Persistência de lastHealthyStage2Pair e cooldowns 503/timeout em localStorage após reload', async () => {
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      if (url.includes('gemini-4-hydrogen')) {
        return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
      });
    };

    const res = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'SOAP persistência' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(res.modelUsed, 'gemini-3-flash-preview', 'Deve concluir em gemini-3-flash-preview');

    const rawPair = localStorage.getItem('ubs_last_healthy_stage2_pair_v1') || '';
    const rawOv = localStorage.getItem('ubs_pair_overload_state_v1') || '';
    assert(rawPair.includes('gemini-3-flash-preview'), 'lastHealthyStage2Pair persistido em localStorage');
    assert(rawOv.includes('gemini-4-hydrogen'), 'Cooldown 503 do 4-hydrogen persistido em localStorage');
    assert(!rawPair.includes(SYNTH_KEY_1) && !rawOv.includes(SYNTH_KEY_1), 'localStorage NUNCA pode armazenar chave de API inteira');

    // Simula reload limpando apenas memória em runtime e chamando loadPersistedRoutingState()
    const st = hooks.getInternalState();
    delete st.pairCooldownUntil[`text|${SYNTH_KEY_1.slice(-8)}|gemini-4-hydrogen`];
    st.lastHealthyStage2Pair.model = '';
    st.lastHealthyStage2Pair.keyHash = '';
    hooks.loadPersistedRoutingState();

    const stReloaded = hooks.getInternalState();
    assertEqual(stReloaded.lastHealthyStage2Pair.model, 'gemini-3-flash-preview', 'Reload restaura lastHealthyStage2Pair do localStorage');
    assert(Boolean(stReloaded.pairCooldownUntil[`text|${SYNTH_KEY_1.slice(-8)}|gemini-4-hydrogen`]), 'Reload restaura cooldown 503 do localStorage');

    // Simula expiração do cooldown após 10 min (mantendo streak ativo): STOP no 4-hydrogen deve zerar cooldown e streak no localStorage
    const pairKey4h = `text|${SYNTH_KEY_1.slice(-8)}|gemini-4-hydrogen`;
    stReloaded.pairCooldownUntil[pairKey4h].until = Date.now() - 1000;
    localStorage.setItem('ubs_last_healthy_stage2_pair_v1', '');
    stReloaded.lastHealthyStage2Pair.model = '';
    stReloaded.lastHealthyStage2Pair.keyHash = '';
    localStorage.setItem('ubs_preferred_model', 'gemini-4-hydrogen');
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [{ name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }]
        });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
      });
    };
    const rStop4h = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'SOAP recupera 4-hydrogen' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(rStop4h.modelUsed, 'gemini-4-hydrogen', '4-hydrogen recuperado após expirar cooldown');
    const ovAfterStop = localStorage.getItem('ubs_pair_overload_state_v1') || '';
    assert(!ovAfterStop.includes('gemini-4-hydrogen'), 'STOP limpa cooldown e streak persistidos no localStorage');
  });

  // CENÁRIO T: Bloqueio determinístico de "# MUC: Nega" sem menção + alerta de dipirona >= 6g/dia sem alterar SOAP
  await runScenario('Cenário T — Bloqueia "# MUC: Nega" por encerramento e gera alerta determinístico para dipirona >= 6g/dia', async () => {
    const rawWithoutMucMention = '[MÉDICO]: Vou prescrever Dipirona, dois comprimidos de um grama, a cada seis horas. Alguma dúvida?\n[PACIENTE]: Não.';
    const evoHallucinatedNega = [
      '## DEMANDA ESPONTÂNEA ##',
      '# MUC: Nega',
      '# Tabagista: Nega',
      '# Alergias: Nega',
      '',
      'SUBJETIVO',
      'Dor em membros inferiores.',
      '',
      'OBJETIVO',
      'Não referido / não examinado',
      '',
      'AVALIAÇÃO',
      'Dor em membros inferiores',
      '',
      'CONDUTA',
      'Prescrevo dipirona, dois comprimidos de 1g, a cada 6 horas.'
    ].join('\n');

    const cleanedNoMention = hooks.cleanAndExtractCidFromEvolution(
      evoHallucinatedNega,
      [],
      'geral',
      '',
      '',
      '',
      '',
      rawWithoutMucMention
    ).cleanText;
    assert(/^#\s*MUC\s*:\s*$/im.test(cleanedNoMention), 'Sem menção explícita a medicações contínuas, # MUC: deve ficar vazio');
    assert(/^#\s*Tabagista\s*:\s*$/im.test(cleanedNoMention), 'Sem menção a tabagismo, # Tabagista: deve ficar vazio');
    assert(/^#\s*Alergias\s*:\s*$/im.test(cleanedNoMention), 'Sem menção a alergias, # Alergias: deve ficar vazio');
    assert(cleanedNoMention.includes('Prescrevo dipirona, dois comprimidos de 1g, a cada 6 horas.'), 'Texto clínico do SOAP deve permanecer intacto');

    // Quando há negação explícita de MUC, preserva # MUC: Nega
    const rawExplicitMucDeny = '[MÉDICO]: Toma algum remédio de uso contínuo?\n[PACIENTE]: Não tomo nenhum remédio contínuo.';
    const cleanedExplicit = hooks.cleanAndExtractCidFromEvolution(
      evoHallucinatedNega,
      [],
      'geral',
      '',
      '',
      '',
      '',
      rawExplicitMucDeny
    ).cleanText;
    assert(/^#\s*MUC\s*:\s*Nega$/im.test(cleanedExplicit), 'Quando paciente nega explicitamente uso contínuo, deve manter # MUC: Nega');

    // Alerta determinístico de dipirona >= 6g/dia
    assertEqual(
      hooks.detectHighDoseDipironaAlert('Paciente usou dipirona dois comprimidos de um grama a cada seis horas em casa.'),
      'Dose relatada de dipirona acima da habitual (conferir)',
      '2 cp de 1g 6/6h (8g/dia) deve gerar alerta de dose alta'
    );
    assertEqual(
      hooks.detectHighDoseDipironaAlert('Prescrevo Dipirona 1g de 6/6h se dor.'),
      '',
      '1g 6/6h (4g/dia) não deve gerar alerta de dose excessiva'
    );
  });

  // CENÁRIO U: Baseline dinâmico BEG, LOC, MUC no template geral e substituição limpa por componente
  await runScenario('Cenário U — Baseline dinâmico BEG, LOC, MUC no geral e substituição limpa por componente', async () => {
    const mkEvo = (objLine, headerExtra = '# MUC: Losartana 50mg') => [
      '## DEMANDA ESPONTÂNEA ##',
      headerExtra,
      '# Tabagista: Nega',
      '# Alergias: Nega',
      '',
      'SUBJETIVO',
      'Paciente comparece para consulta presencial.',
      '',
      'OBJETIVO',
      objLine,
      '',
      'AVALIAÇÃO',
      'Dor lombar',
      '',
      'CONDUTA',
      'Oriento retorno.'
    ].join('\n');

    const getObjBody = (full) => {
      const m = full.match(/OBJETIVO\s*\n([\s\S]*?)\n\s*AVALIAÇÃO/);
      return m ? m[1].trim() : '';
    };

    // 1) Consulta presencial sem exame contraditório nem teleconsulta -> baseline BEG, LOC, MUC (sem inventar PA/AC/AP/ABD/MMII)
    const c1 = hooks.cleanAndExtractCidFromEvolution(
      mkEvo('BEG, LOC, MUC'),
      [],
      'geral',
      '', '', '', '',
      '[MÉDICO]: Bom dia, dor lombar há 3 dias.\n[PACIENTE]: Isso mesmo, sem outros sintomas.'
    ).cleanText;
    assertEqual(getObjBody(c1), 'BEG, LOC, MUC', 'Baseline presencial sem contradição deve resultar em BEG, LOC, MUC');

    // 2) "regular estado geral" (mesmo com LLM deixando BEG junto) -> REG, LOC, MUC sem BEG nem duplicata
    const c2 = hooks.cleanAndExtractCidFromEvolution(
      mkEvo('BEG, LOC, MUC, REG'),
      [],
      'geral',
      '', '', '', '',
      '[MÉDICO]: Ao exame, paciente em regular estado geral.\n[PACIENTE]: Estou bem abatido.'
    ).cleanText;
    assertEqual(getObjBody(c2), 'REG, LOC, MUC', 'Regular estado geral deve trocar BEG por REG sem contradição nem duplicação');

    // 3) "mucosas hipocoradas 2+/4+" com "# MUC: Losartana 50mg" no cabeçalho -> remove MUC do OBJETIVO e mantém hipocoradas + cabeçalho intacto
    const c3 = hooks.cleanAndExtractCidFromEvolution(
      mkEvo('BEG, LOC, MUC, mucosas hipocoradas 2+/4+', '# MUC: Losartana 50mg'),
      [],
      'geral',
      '', '', '', '',
      '[MÉDICO]: Usa Losartana contínua? Ao exame, mucosas hipocoradas 2+/4+.\n[PACIENTE]: Sim, uso todo dia.'
    ).cleanText;
    const obj3 = getObjBody(c3);
    assert(obj3.includes('BEG') && obj3.includes('LOC') && obj3.includes('mucosas hipocoradas 2+/4+'), 'Deve manter BEG, LOC e mucosas hipocoradas 2+/4+');
    assert(!/\bMUC\b/.test(obj3), 'Não pode deixar sigla MUC junto de mucosas hipocoradas 2+/4+');
    assert(/^#\s*MUC:\s*Losartana 50mg/im.test(c3), 'Cabeçalho # MUC: deve permanecer intacto sem falso positivo');

    // 4) "paciente desorientado no tempo" -> remove LOC e mantém desorientado no tempo
    const c4 = hooks.cleanAndExtractCidFromEvolution(
      mkEvo('BEG, LOC, MUC'),
      [],
      'geral',
      '', '', '', '',
      '[MÉDICO]: Ao exame físico, paciente desorientado no tempo.\n[ACOMPANHANTE]: Começou hoje pela manhã.'
    ).cleanText;
    const obj4 = getObjBody(c4);
    assert(obj4.includes('BEG') && obj4.includes('MUC') && /desorientado no tempo/i.test(obj4), 'Deve manter BEG, MUC e desorientado no tempo');
    assert(!/\bLOC\b/.test(obj4), 'Não pode deixar LOC quando paciente está desorientado no tempo');

    // 5) "nega icterícia / sem palidez" e queixa subjetiva "cansaço / vontade de só dormir" -> preservam MUC e LOC
    const c5 = hooks.cleanAndExtractCidFromEvolution(
      mkEvo('BEG, LOC, MUC'),
      [],
      'geral',
      '', '', '', '',
      '[PACIENTE]: Sinto muito cansaço e vontade de só dormir essa semana.\n[MÉDICO]: Ao exame, paciente nega icterícia / sem palidez.'
    ).cleanText;
    assertEqual(getObjBody(c5), 'BEG, LOC, MUC', 'Negativa (nega icterícia/sem palidez) e queixa subjetiva de sono/cansaço devem preservar MUC e LOC');

    // 6) "teleconsulta / não examinado" -> mantém "Não referido / não examinado"
    const c6 = hooks.cleanAndExtractCidFromEvolution(
      mkEvo('BEG, LOC, MUC'),
      [],
      'geral',
      '', '', '', '',
      '[MÉDICO]: Atendimento por teleconsulta, paciente não examinado.\n[PACIENTE]: Preciso renovar minha receita.'
    ).cleanText;
    assertEqual(getObjBody(c6), 'Não referido / não examinado', 'Teleconsulta / não examinado deve manter "Não referido / não examinado"');
  });

  // CENÁRIO V: stage1EstTokens coerente para 1397s, timeout Stage 1 <60s + cooldown, filtro objetivo de agitação/sonolência, telemetria anônima e AVALIAÇÃO sem editorialização
  await runScenario('Cenário V — Tokens Stage 1 (1397s), failover <60s + cooldown, guarda objetiva BEG/LOC/MUC e AVALIAÇÃO sem editorialização', async () => {
    // 1. stage1EstTokens para 8 segmentos WAV de ~175s (~1397s total) e monolítico chunks=1 (sem inflar 8.2x nem somar retries)
    const fakeWavBase64 = 'A'.repeat(Math.ceil((5600000 * 4) / 3)); // ~5.6MB WAV (~175s 16kHz PCM)
    let sumSegTokens = 0;
    for (let i = 0; i < 8; i++) {
      const segDur = i === 7 ? 172 : 175;
      sumSegTokens += hooks.estimateRequestTokens({
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: fakeWavBase64 } }, { text: 'Transcreva literalmente.' }] }]
      }, { audioDurationSec: segDur });
    }
    assert(sumSegTokens >= 40000 && sumSegTokens <= 90000, `8 segmentos WAV de 1397s devem estimar ~45K-60K tokens (obtido=${sumSegTokens})`);

    const fakeWebmBase64 = 'B'.repeat(Math.ceil((5588000 * 4) / 3)); // ~5.6MB compressed webm (chunks: 1 de 1397s)
    const monoTokensWithDur = hooks.estimateRequestTokens({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/webm', data: fakeWebmBase64 } }, { text: 'Transcreva literalmente.' }] }]
    }, { audioDurationSec: 1397 });
    const monoTokensByBytes = hooks.estimateRequestTokens({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/webm', data: fakeWebmBase64 } }, { text: 'Transcreva literalmente.' }] }]
    });
    assert(monoTokensWithDur >= 40000 && monoTokensWithDur <= 80000, `chunks:1 com durationSeconds=1397 deve estimar ~45K tokens (obtido=${monoTokensWithDur})`);
    assert(monoTokensByBytes >= 40000 && monoTokensByBytes <= 90000, `chunks:1 webm por bytes também fica coerente sem explodir p/ 1.4M (obtido=${monoTokensByBytes})`);

    // 2. Timeout rápido da Etapa 1 (<60000ms) quando !isLastInPlan + cooldown 503/timeout em localStorage
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    const stage1Timeouts = [];
    const stage1CallOrderRun2 = [];
    let phaseV = 'run1';
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      const model = m[1];
      if (phaseV === 'run2') stage1CallOrderRun2.push(model);
      if (phaseV === 'run1' && (model === 'gemini-3.5-flash-lite' || model === 'gemini-3.1-flash-lite')) {
        return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[MÉDICO]: Ok' }] } }]
      });
    };

    const audioBodyMock = {
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: 'AAAA' } }, { text: 'Transcreva' }] }]
    };
    const rStage1 = await hooks.callGeminiWithFallbackAndRetry(audioBodyMock, SYNTH_KEY_1, null, {
      preferLiteFirst: true,
      fastTimeoutMs: 110000,
      maxRounds: 1,
      baseBackoffMs: 10,
      stageLabel: 'stage1',
      onAttemptTimeoutComputed: (info) => stage1Timeouts.push(info)
    });
    assertEqual(rStage1.modelUsed, 'gemini-3-flash-preview', 'Após 503 nos lite, conclui no 3-flash-preview');
    const byM = new Map(stage1Timeouts.map(x => [x.model, x]));
    assert(byM.get('gemini-3.5-flash-lite').timeoutMs < 60000, '3.5-flash-lite (!isLastInPlan) deve ter timeout <60000ms na Etapa 1');
    assert(byM.get('gemini-3.1-flash-lite').timeoutMs < 60000, '3.1-flash-lite (!isLastInPlan) deve ter timeout <60000ms na Etapa 1');
    assertEqual(byM.get('gemini-3-flash-preview').timeoutMs, 110000, 'Último modelo da Etapa 1 mantém 110000ms');

    // Simula reload -> modelos lite em cooldown devem ser pulados na Etapa 1; após expirar, voltam ao topo
    const stV = hooks.getInternalState();
    delete stV.pairCooldownUntil[`audio|${SYNTH_KEY_1.slice(-8)}|gemini-3.5-flash-lite`];
    hooks.loadPersistedRoutingState();
    phaseV = 'run2';
    await hooks.callGeminiWithFallbackAndRetry(audioBodyMock, SYNTH_KEY_1, null, {
      preferLiteFirst: true,
      fastTimeoutMs: 110000,
      maxRounds: 1,
      baseBackoffMs: 10,
      stageLabel: 'stage1'
    });
    assertEqual(stage1CallOrderRun2[0], 'gemini-3-flash-preview', 'Com lite em cooldown persistido, próxima Etapa 1 pula direto para 3-flash-preview');

    // Expira cooldown do 3.5-flash-lite -> Etapa 1 volta a priorizar lite
    stV.pairCooldownUntil[`audio|${SYNTH_KEY_1.slice(-8)}|gemini-3.5-flash-lite`].until = Date.now() - 1000;
    const stage1OrderAfterExpire = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3-flash-preview', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      stage1OrderAfterExpire.push(m[1]);
      return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[MÉDICO]: Ok' }] } }] });
    };
    await hooks.callGeminiWithFallbackAndRetry(audioBodyMock, SYNTH_KEY_1, null, {
      preferLiteFirst: true,
      fastTimeoutMs: 110000,
      maxRounds: 1,
      baseBackoffMs: 10,
      stageLabel: 'stage1'
    });
    assertEqual(stage1OrderAfterExpire[0], 'gemini-3.5-flash-lite', 'Após expirar cooldown, Etapa 1 volta a priorizar 3.5-flash-lite');

    // 3. Filtro objetivo de BEG, LOC, MUC vs relato subjetivo ("quadros de agitação e ansiedade", "sonolência com losartana")
    const mkEvoV = (obj) => [
      '## DEMANDA ESPONTÂNEA ##',
      '# HAS',
      '# MUC: Losartana 50mg',
      '# Tabagista: Nega',
      '# Alergias: Nega',
      '',
      'SUBJETIVO',
      'Relato clínico.',
      '',
      'OBJETIVO',
      obj,
      '',
      'AVALIAÇÃO',
      'Hipertensão arterial sistêmica',
      '',
      'CONDUTA',
      'Mantenho conduta.'
    ].join('\n');
    const getObjV = (txt) => (txt.match(/OBJETIVO\s*\n([\s\S]*?)\n\s*AVALIAÇÃO/) || ['', ''])[1].trim();

    const subjRelato = '[PACIENTE]: Venho associando os picos hipertensivos a quadros de agitação e ansiedade. Também senti sonolência com losartana à noite.';
    const cleanedSubj = hooks.cleanAndExtractCidFromEvolution(mkEvoV('BEG, agitado, MUC'), [], 'geral', '', '', '', '', subjRelato).cleanText;
    assertEqual(getObjV(cleanedSubj), 'BEG, LOC, MUC', 'Queixa subjetiva ("quadros de agitação e ansiedade" / "sonolência com losartana") NUNCA deve trocar LOC por agitado/sonolento');

    const objExameRelato = '[MÉDICO]: Ao exame: paciente agitado e confuso, apresenta-se em REG, mucosas úmidas e coradas.';
    const cleanedObj = hooks.cleanAndExtractCidFromEvolution(mkEvoV('BEG, LOC, MUC'), [], 'geral', '', '', '', '', objExameRelato).cleanText;
    const objOut = getObjV(cleanedObj);
    assert(objOut.startsWith('REG, ') && !/\bBEG\b/.test(objOut) && !/\bLOC\b/.test(objOut) && /agitado/i.test(objOut) && objOut.includes('MUC'), `Achado objetivo ao exame ("ao exame: paciente agitado e confuso, apresenta-se em REG") deve trocar BEG->REG e LOC->agitado (obtido="${objOut}")`);

    // 4. Telemetria anônima stage1Segments/stage1AudioBytes/stage1MimeType na aba Bug + AVALIAÇÃO sem editorialização
    const bugIdV = 'bug_diag_stage1_meta_v';
    await window.ScribeDB.saveConsultation({
      id: bugIdV,
      patientLabel: 'Paciente Oculto Teste V',
      templateId: 'geral',
      status: 'done',
      transcriptionEngine: 'gemini-cloud',
      modelUsed: 'gemini-3-flash-preview',
      durationSeconds: 1397,
      chunkCount: 1,
      examFileCount: 0,
      fileName: 'nome_paciente_privado.ogg',
      rawTranscript: 'Conteúdo clínico privado.',
      _stage1Complete: true,
      _diagTelemetry: {
        stage1Model: 'gemini-3-flash-preview',
        stage1KeySlot: 'Chave 1',
        stage1FinishReason: 'STOP',
        stage1EstTokens: 56000,
        stage1Segments: 8,
        stage1AudioBytes: 44704000,
        stage1MimeType: 'audio/wav',
        stage1Chars: 14200,
        stage1Complete: true,
        stage2Model: 'gemini-3-flash-preview',
        stage2KeySlot: 'Chave 1',
        stage2FinishReason: 'STOP',
        stage2ElapsedMs: 15578,
        hasPreviousConsultation: true,
        previousConsultationChars: 5298,
        fallbackEvents: []
      }
    });
    const mdV = await hooks.buildBugReportMarkdown(bugIdV);
    assert(mdV.includes('stage1Segments: 8 | stage1AudioBytes: 44704000 | stage1MimeType: audio/wav'), 'Aba Bug deve incluir stage1Segments, stage1AudioBytes e stage1MimeType');
    assert(!mdV.includes('nome_paciente_privado') && !mdV.includes('Paciente Oculto'), 'Aba Bug NUNCA pode vazar nome de arquivo ou nome do paciente');

    const sysTxtV = hooks.buildStage2MedicalSystemInstruction()?.parts?.[0]?.text || '';
    const tplSrcV = readSource(baseDir + 'templates.js');
    assert(sysTxtV.includes('controle glicêmico inadequado por dieta') && tplSrcV.includes('controle glicêmico inadequado por dieta'), 'Prompt e templates.js devem proibir editorialização causal/de controle na AVALIAÇÃO');
  });

  // CENÁRIO W: Cooldown 503/timeout em audio não afeta stage2 (text), preserva lastHealthyStage2Pair e mantém 429 RPM compartilhado
  await runScenario('Cenário W — Cooldown de 503/timeout em audio não afeta Etapa 2 (text) nem apaga lastHealthyStage2Pair', async () => {
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    const stage2Calls = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      const model = m[1];
      if (url.includes('stage2_probe') || stage2Calls._active) {
        stage2Calls.push(model);
        return makeMockResponse(200, {
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
        });
      }
      if (model === 'gemini-4-hydrogen' || model === 'gemini-3.5-flash-lite') {
        return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[MÉDICO]: Ok' }] } }]
      });
    };

    // Primeiro registra lastHealthyStage2Pair em gemini-4-hydrogen
    stage2Calls._active = true;
    await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'SOAP inicial' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(hooks.getInternalState().lastHealthyStage2Pair.model, 'gemini-4-hydrogen', '4-hydrogen salvo como par saudável da Etapa 2');

    // Agora Etapa 1 (audio) falha com 503 e timeout em gemini-4-hydrogen e 3.5-flash-lite
    stage2Calls._active = false;
    await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'audio/wav', data: 'AAAA' } }, { text: 'Transcreva' }] }] },
      SYNTH_KEY_1,
      null,
      { preferLiteFirst: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage1' }
    );
    hooks.setPairCooldown(SYNTH_KEY_1, 'gemini-4-hydrogen', 600000, 'timeout', 'audio');

    // Cooldown audio não pode apagar lastHealthyStage2Pair nem bloquear Stage 2 (text)
    assertEqual(hooks.getInternalState().lastHealthyStage2Pair.model, 'gemini-4-hydrogen', 'Timeout/503 de audio não apaga lastHealthyStage2Pair');
    assert(Boolean(hooks.getPairCooldownInfo(SYNTH_KEY_1, 'gemini-4-hydrogen', Date.now(), 'audio')), 'Cooldown audio ativo');
    assertEqual(hooks.getPairCooldownInfo(SYNTH_KEY_1, 'gemini-4-hydrogen', Date.now(), 'text'), null, 'Escopo text permanece livre');

    const rawOvW = localStorage.getItem('ubs_pair_overload_state_v1') || '';
    assert(rawOvW.includes('"scope":"audio"') && !rawOvW.includes(SYNTH_KEY_1), 'localStorage persiste escopo audio sem expor chave real');

    stage2Calls.length = 0;
    stage2Calls._active = true;
    const resStage2 = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'SOAP seguinte' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(resStage2.modelUsed, 'gemini-4-hydrogen', 'Etapa 2 (text) usa 4-hydrogen normalmente');
    assertEqual(stage2Calls[0], 'gemini-4-hydrogen', 'Etapa 2 não é desviada por cooldown de audio');

    // Já erro 429 RPM continua compartilhado entre audio e text
    hooks.setPairCooldown(SYNTH_KEY_1, 'gemini-3-flash-preview', 30000, 'rpm', 'audio');
    assert(Boolean(hooks.getPairCooldownInfo(SYNTH_KEY_1, 'gemini-3-flash-preview', Date.now(), 'audio')), 'RPM bloqueia audio');
    assert(Boolean(hooks.getPairCooldownInfo(SYNTH_KEY_1, 'gemini-3-flash-preview', Date.now(), 'text')), 'RPM também bloqueia text (shared)');
  });

  // CENÁRIO X: Piso de qualidade na Etapa 2: *-lite nunca é promovido à frente dos principais mesmo com principais em cooldown
  await runScenario('Cenário X — Piso de qualidade na Etapa 2: *-lite fica no fim da fila mesmo com principais em cooldown', async () => {
    setupTwoSyntheticKeys();
    localStorage.setItem('ubs_second_api_key', '');
    const mainModels = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-3.5-flash'];
    for (const m of mainModels) {
      hooks.setPairCooldown(SYNTH_KEY_1, m, 600000, '503', 'text');
    }

    const callOrderX = [];
    globalThis.fetch = async (url) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            ...mainModels.map(m => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 })),
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-3.1-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const m = url.match(/models\/([^:]+):generateContent/);
      const model = m[1];
      callOrderX.push(model);
      if (mainModels.includes(model)) {
        return makeMockResponse(503, { error: { message: 'Overloaded 503' } });
      }
      return makeMockResponse(200, {
        candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '{"evolucao_completa":"SUBJETIVO\\nOk"}' }] } }]
      });
    };

    const resX = await hooks.callGeminiWithFallbackAndRetry(
      { contents: [{ role: 'user', parts: [{ text: 'Estruturar SOAP completo' }] }] },
      SYNTH_KEY_1,
      null,
      { preferFullModel: true, lockMainModelsBeforeLite: true, maxRounds: 1, baseBackoffMs: 10, stageLabel: 'stage2' }
    );
    assertEqual(resX.modelUsed, 'gemini-3.5-flash-lite', 'Usa *-lite apenas como último recurso quando todos os principais falham');
    assertEqual(callOrderX.slice(0, 5).join(','), mainModels.join(','), 'Todos os 5 modelos principais devem ser tentados antes de qualquer *-lite');
    assert(hooks.getInternalState().lastHealthyStage2Pair.model !== 'gemini-3.5-flash-lite', '*-lite como último recurso não vira lastHealthyStage2Pair');

    // Mesmo se lastHealthyStage2Pair tivesse um *-lite legado, buildModelKeyPlan ainda coloca principais na frente
    const stX = hooks.getInternalState();
    stX.lastHealthyStage2Pair.keyHash = SYNTH_KEY_1.slice(-8);
    stX.lastHealthyStage2Pair.model = 'gemini-3.5-flash-lite';
    stX.lastHealthyStage2Pair.updatedAt = Date.now();
    const planX = hooks.buildModelKeyPlan({
      keysToTry: [SYNTH_KEY_1],
      perKeyModels: [[...mainModels, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']],
      preferFullModel: true,
      lockMainModelsBeforeLite: true,
      stageLabel: 'stage2',
      hasAudioInBody: false
    });
    assertEqual(planX.attemptPlan[0].model, 'gemini-4-hydrogen', 'Mesmo com *-lite em lastHealthyStage2Pair, 4-hydrogen permanece à frente');
    assert(planX.attemptPlan.findIndex(e => e.model === 'gemini-3.5-flash-lite') >= mainModels.length, '*-lite fica após todos os modelos principais');
  });

  // CENÁRIO Y: buildModelKeyPlan chave-primeiro (08:42:24) e redução de WAV na Etapa 1 (<4 MB, 16 kHz, overlap 3s)
  await runScenario('Cenário Y — buildModelKeyPlan chave-primeiro com 2 chaves livres e splitLongAudioBlobsForGeminiStage1 (<4 MB/seg)', async () => {
    setupTwoSyntheticKeys();
    const key1 = SYNTH_KEY_1;
    const key2 = SYNTH_KEY_2;
    const planFree = hooks.buildModelKeyPlan({
      keysToTry: [key1, key2],
      perKeyModels: [
        ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
        ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
      ],
      preferLiteFirst: true,
      stageLabel: 'stage1',
      hasAudioInBody: true
    });
    const orderFree = planFree.attemptPlan.map(e => `${e.model}|${e.keySlot}`);
    assertEqual(orderFree[0], 'gemini-3.5-flash-lite|Chave 1', 'Com chaves livres, 1º par é 3.5-flash-lite|Chave 1');
    assertEqual(orderFree[1], 'gemini-3.5-flash-lite|Chave 2', 'Com chaves livres, 2º par é 3.5-flash-lite|Chave 2 (chave-primeiro)');
    assertEqual(orderFree[2], 'gemini-3.1-flash-lite|Chave 1', 'Só desce para 3.1-flash-lite após tentar ambas as chaves');

    // Simula situação das 08:42:24: apenas 3.5-flash-lite (Chave 1) em cooldown prévio na fila
    hooks.setPairCooldown(key1, 'gemini-3.5-flash-lite', 600000, '503', 'audio');
    const planCooling = hooks.buildModelKeyPlan({
      keysToTry: [key1, key2],
      perKeyModels: [
        ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'],
        ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
      ],
      preferLiteFirst: true,
      stageLabel: 'stage1',
      hasAudioInBody: true
    });
    const orderCooling = planCooling.attemptPlan.map(e => `${e.model}|${e.keySlot}`);
    assertEqual(orderCooling[0], 'gemini-3.5-flash-lite|Chave 2', 'Com Chave 1 em cooldown prévio, abre em Chave 2');
    assertEqual(orderCooling[1], 'gemini-3.1-flash-lite|Chave 1', 'Depois vai para 3.1-flash-lite|Chave 1');
    assertEqual(orderCooling[3], 'gemini-3.5-flash-lite|Chave 1', 'Par em cooldown fica no final (explicando 08:42:24 -> 08:49:36)');

    // Valida parâmetros e tamanho WAV de splitLongAudioBlobsForGeminiStage1
    assertEqual(hooks.STAGE1_WAV_SAMPLE_RATE, 16000, 'Sample rate 16 kHz preservado para STT médico');
    assert(hooks.STAGE1_WAV_SEGMENT_SECONDS >= 100 && hooks.STAGE1_WAV_SEGMENT_SECONDS <= 120, 'Janela WAV reduzida para ~110-120s');
    assertEqual(hooks.STAGE1_WAV_OVERLAP_SECONDS, 3, 'Overlap de 3s preservado nas bordas');
    const pcm300 = new Float32Array(300 * 16000);
    for (let i = 0; i < pcm300.length; i++) pcm300[i] = 0.04 * Math.sin(i * 0.03);
    mockAudioContextPcmQueue = [pcm300];
    const segs = await hooks.splitLongAudioBlobsForGeminiStage1([new MockBlob([new Uint8Array(2048)], { type: 'audio/webm' })], 300);
    assert(Array.isArray(segs) && segs.length === 3, `300s deve gerar 3 segmentos WAV (obtido=${segs ? segs.length : 0})`);
    for (let i = 0; i < segs.length; i++) {
      assertEqual(segs[i].blob.type, 'audio/wav', `Segmento ${i + 1} é audio/wav`);
      assert(segs[i].blob.size < 4 * 1024 * 1024, `Segmento ${i + 1} < 4 MB (obtido=${segs[i].blob.size})`);
    }
  });

  // CENÁRIO Z: stage1-segment-incomplete enriquecido, retry único com próximo par saudável em STOP+truncated e campos novos na aba Bug
  await runScenario('Cenário Z — stage1-segment-incomplete enriquecido, retry único com próximo par e aba Bug com activeCooldownsAtStart/stage1SegmentSummary', async () => {
    setupTwoSyntheticKeys();
    idbStores.consultations.clear();
    idbStores.audio_chunks.clear();
    idbStores.exam_files.clear();

    // Diagnóstico direto de motivos exatos
    const dRepeat = hooks.diagnoseStage1SegmentIncompleteness({
      segVal: { isComplete: true, isBlocked: false, isTruncated: false, isAbnormalFinish: false, effectiveReason: 'STOP' },
      segText: Array.from({ length: 6 }, () => '[PACIENTE]: Estou sentindo dor lombar constante.').join(' '),
      activeSpeechSec: 90,
      durationSec: 115,
      expectedMinChars: 450
    });
    assertEqual(dRepeat.reason, 'repeat', 'Deve diagnosticar motivo exato repeat');

    const dLowPunct = hooks.diagnoseStage1SegmentIncompleteness({
      segVal: { isComplete: true, isBlocked: false, isTruncated: false, isAbnormalFinish: false, effectiveReason: 'STOP' },
      segText: '[PACIENTE]: Estou com dor no peito desde ontem',
      activeSpeechSec: 90,
      durationSec: 115,
      expectedMinChars: 450
    });
    assertEqual(dLowPunct.reason, 'low-density,no-end-punct', 'Deve diagnosticar low-density,no-end-punct em STOP truncado');

    // Cooldown prévio ativo ao iniciar Etapa 1
    hooks.setPairCooldown(SYNTH_KEY_1, 'gemini-4-hydrogen', 600000, '503', 'audio');

    const totalSamples = 300 * 16000;
    const pcm300 = new Float32Array(totalSamples);
    for (let i = 0; i < totalSamples; i++) pcm300[i] = 0.05 * Math.sin(i * 0.05);
    mockAudioContextPcmQueue = [pcm300];

    const consultId = 'cons_test_scen_z';
    const consultObj = {
      id: consultId,
      patientLabel: 'Paciente Oculto Z',
      templateId: 'geral',
      status: 'uploading',
      durationSeconds: 300,
      chunkCount: 1,
      audioBytes: 2048,
      createdAt: Date.now(),
      updatedAt: Date.now()
    };
    await window.ScribeDB.saveConsultation(consultObj);
    await window.ScribeDB.saveAudioChunk(consultId, 0, new MockBlob([new Uint8Array(2048)], { type: 'audio/webm' }), 'audio/webm');

    const seg2AttemptKeys = [];
    globalThis.fetch = async (url, init) => {
      if (url.includes('/v1beta/models?')) {
        return makeMockResponse(200, {
          models: [
            { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 },
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'], outputTokenLimit: 65536 }
          ]
        });
      }
      const keyMatch = url.match(/key=([^&]+)/);
      const key = keyMatch ? decodeURIComponent(keyMatch[1]) : '';
      const keySlot = key === SYNTH_KEY_1 ? 'Chave 1' : 'Chave 2';
      const parsed = JSON.parse(init.body);
      const userText = parsed.contents[0].parts.map(p => p.text || '').join('\n');
      const okSeg = Array.from({ length: 30 }, (_, idx) => `[MÉDICO]: Pergunta clínica ${idx + 1} sobre sintomas e pressão arterial? [PACIENTE]: Resposta ${idx + 1} estável com medicação.`).join(' ');

      if (userText.includes('[PARTE 1 DE 3')) {
        return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: okSeg }] } }] });
      }
      if (userText.includes('[PARTE 2 DE 3')) {
        seg2AttemptKeys.push(keySlot);
        if (seg2AttemptKeys.length === 1) {
          return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[PACIENTE]: Dor lombar há três dias' }] } }] });
        }
        return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: '[PACIENTE]: Dor lombar intensa há três dias sem melhora' }] } }] });
      }
      if (userText.includes('[PARTE 3 DE 3')) {
        return makeMockResponse(200, { candidates: [{ finishReason: 'STOP', content: { parts: [{ text: okSeg }] } }] });
      }
      // Etapa 2 SOAP
      return makeMockResponse(200, {
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{
              text: JSON.stringify({
                evolucao_completa: '# Alergias: Nega\n# Tabagista: Nega\n\nSUBJETIVO\nDor lombar.\n\nOBJETIVO\nBEG, LOC, MUC.\n\nAVALIAÇÃO\nLombalgia.\n\nCONDUTA\nOriento retorno.',
                codigos_cid_ciap: ['M54.5'],
                alertas_auditoria: []
              })
            }]
          }
        }]
      });
    };

    const resultZ = await hooks.processSingleConsultationWithGemini(consultObj, SYNTH_KEY_1);
    assertEqual(seg2AttemptKeys[0], 'Chave 1', 'Parte 2 tenta inicialmente em Chave 1');
    assertEqual(seg2AttemptKeys[1], 'Chave 2', 'Retry único após STOP+truncated deve ir para próximo par saudável (Chave 2)');
    assertEqual(resultZ.stage1Complete, false, 'Parte 2 seguiu incompleta após retry');

    const techErrs = hooks.getTechnicalErrorsForTest();
    const incompleteErr = techErrs.find(e => e.includes('stage1-segment-incomplete'));
    assert(Boolean(incompleteErr), 'Erro stage1-segment-incomplete registrado');
    assert(
      incompleteErr.includes('model=gemini-3.5-flash-lite')
      && incompleteErr.includes('keySlot=Chave 2')
      && incompleteErr.includes('reason=low-density,no-end-punct')
      && incompleteErr.includes('chars=')
      && incompleteErr.includes('durationSec='),
      `stage1-segment-incomplete deve conter model, keySlot, reason, chars e durationSec (obtido=${incompleteErr})`
    );

    // Salva diagTelemetry na consulta e valida buildBugReportMarkdown
    await window.ScribeDB.saveConsultation({
      ...consultObj,
      status: 'done',
      _stage1Complete: resultZ.stage1Complete,
      _stage1SegmentStates: resultZ.stage1SegmentStates,
      _diagTelemetry: resultZ.diagTelemetry,
      auditAlerts: resultZ.auditAlerts
    });
    const mdZ = await hooks.buildBugReportMarkdown(consultId);
    assert(mdZ.includes('activeCooldownsAtStart: stage1 (1): audio/gemini-4-hydrogen/Chave 1 | stage2 (0): nenhum'), `Aba Bug deve incluir activeCooldownsAtStart (obtido=${mdZ})`);
    assert(mdZ.includes('stage1SegmentSummary: ok=2, truncated=1 | segs: P1:gemini-3.5-flash-lite(Chave 1), P2:gemini-3.5-flash-lite(Chave 2)[truncated], P3:gemini-3.5-flash-lite(Chave 2)'), `Aba Bug deve incluir stage1SegmentSummary sem texto clínico (obtido=${mdZ})`);
    assert(!mdZ.includes('Dor lombar') && !mdZ.includes('Paciente Oculto Z') && !mdZ.includes(SYNTH_KEY_1) && !mdZ.includes(SYNTH_KEY_2), 'Aba Bug não pode vazar texto clínico nem chaves de API');
  });

  const failed = results.filter(r => r.status !== 'PASS');
  log(`\nRESUMO: ${results.length - failed.length}/${results.length} cenários passaram.`);
  if (failed.length > 0) {
    throw new Error(`Falhas: ${failed.map(f => f.name).join('; ')}`);
  }
  if (isJsc && typeof quit === 'function') quit(0);
  if (!isJsc && typeof process !== 'undefined' && typeof process.exit === 'function') process.exit(0);
})().catch((err) => {
  if (typeof console !== 'undefined' && console.error) console.error(err);
  else if (typeof print === 'function') print('FATAL:', err && err.stack ? err.stack : err);
  if (typeof process !== 'undefined' && process.exit) process.exit(1);
  else if (typeof quit === 'function') quit(1);
  else throw err;
});
