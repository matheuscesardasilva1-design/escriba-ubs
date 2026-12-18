// ============================================================================
// MOTOR PRINCIPAL: GRAVAÇÃO ANTI-CRASH, ANEXO DISCRETO DE PDFs DE EXAMES,
// FILA ASSÍNCRONA, CONTROLE DE TOKENS E INTEGRAÇÃO GEMINI API (SOAP + REGULAÇÃO)
// ============================================================================

(function() {
  // Buffer circular leve de erros técnicos (LGPD-safe: sanitiza qualquer chave API / token)
  const recentTechnicalErrors = [];
  function sanitizeDiagnosticText(str, maxLen = 320) {
    return String(str || '')
      .replace(/AIza[0-9A-Za-z_-]{12,}/g, 'AIza***REDACTED***')
      .replace(/AQ\.[0-9A-Za-z._-]{12,}/g, 'AQ.***REDACTED***')
      .replace(/key=[0-9A-Za-z._-]+/gi, 'key=***REDACTED***')
      .slice(0, Math.max(32, maxLen || 320));
  }
  function pushTechnicalError(kind, rawDetail) {
    const clean = sanitizeDiagnosticText(rawDetail);
    if (!clean) return;
    const stamp = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    recentTechnicalErrors.push(`[${stamp}] ${kind}: ${clean}`);
    if (recentTechnicalErrors.length > 15) {
      recentTechnicalErrors.shift();
    }
  }
  const recentFallbackEvents = [];
  function recordFallbackEvent(evt, perCallOut = null) {
    try {
      const entry = {
        at: evt?.at || new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        consultationId: String(evt?.consultationId || ''),
        runId: String(evt?.runId || ''),
        stage: String(evt?.stage || ''),
        model: String(evt?.model || ''),
        keySlot: String(evt?.keySlot || ''),
        status: evt?.status !== undefined && evt?.status !== null ? evt.status : '',
        reason: sanitizeDiagnosticText(evt?.reason || '').slice(0, 80),
        nextModel: String(evt?.nextModel || ''),
        nextKeySlot: String(evt?.nextKeySlot || ''),
        elapsedMs: typeof evt?.elapsedMs === 'number' ? Math.max(0, Math.round(evt.elapsedMs)) : 0
      };
      recentFallbackEvents.push(entry);
      if (recentFallbackEvents.length > 25) recentFallbackEvents.shift();
      if (Array.isArray(perCallOut)) {
        perCallOut.push(entry);
        if (perCallOut.length > 25) perCallOut.shift();
      }
      return entry;
    } catch (_) {
      return null;
    }
  }
  function summarizeAuditAlertsForBugReport(alerts) {
    if (!Array.isArray(alerts) || alerts.length === 0) return [];
    return alerts.map((rawAlert) => {
      const s = String(rawAlert || '').trim();
      if (!s) return null;
      if (/alergia/i.test(s)) return { code: 'HEADER_ALLERGY_CHECK', summary: 'Pendência de conferência de # Alergias' };
      if (/tabag|fumo|fumante/i.test(s)) return { code: 'HEADER_SMOKING_CHECK', summary: 'Pendência de conferência de # Tabagismo' };
      if (/Gemma 4/i.test(s)) return { code: 'GEMMA_TRUNCATED', summary: 'Fallback Gemma 4 retornou JSON truncado/incompleto' };
      if (/Etapa 1.*fallback de tier/i.test(s) || /Parte \d+\/\d+.*fallback de tier/i.test(s)) {
        const m = s.match(/Parte \d+\/\d+/i);
        return { code: 'STAGE1_TIER_FALLBACK', summary: `${m ? m[0] : 'Etapa 1'}: fallback de tier de modelo` };
      }
      if (/Etapa 2.*fallback de tier/i.test(s)) return { code: 'STAGE2_TIER_FALLBACK', summary: 'Etapa 2: fallback de tier de modelo' };
      if (/Etapa 1.*maxOutputTokens/i.test(s) || /Parte \d+\/\d+.*maxOutputTokens/i.test(s)) {
        return { code: 'STAGE1_MAX_TOKENS_MUTATED', summary: 'Etapa 1: maxOutputTokens reduzido' };
      }
      if (/Etapa 2.*maxOutputTokens/i.test(s)) return { code: 'STAGE2_MAX_TOKENS_MUTATED', summary: 'Etapa 2: maxOutputTokens reduzido' };
      if (/Whisper Local/i.test(s)) {
        const m = s.match(/Parte \d+\/\d+/i);
        return { code: 'WHISPER_SEGMENT_EMPTY', summary: `Whisper Local: ${m ? m[0] : 'bloco'} com fala ativa retornou vazio` };
      }
      if (/Whisper/i.test(s)) return { code: 'STAGE1_WHISPER_FALLBACK', summary: 'Etapa 1: fallback para Whisper Local' };
      if (/monol[íi]tico/i.test(s)) return { code: 'STAGE1_MONOLITHIC_FALLBACK', summary: 'Etapa 1: áudio longo seguiu sem segmentação' };
      if (/Parte \d+\/\d+.*(?:bloqueada|truncada|falhou|finishReason)/i.test(s)) {
        const m = s.match(/Parte \d+\/\d+/i);
        const r = s.match(/\b(MAX_TOKENS|SAFETY|RECITATION|OTHER|ERROR|INCOMPLETE|MISSING)\b/i);
        return { code: 'STAGE1_SEGMENT_INCOMPLETE', summary: `Etapa 1 ${m ? m[0] : 'parte'} incompleta${r ? ` (${r[1]})` : ''}` };
      }
      if (/baixa densidade.*transcri[çc][ãa]o/i.test(s)) {
        const m = s.match(/Parte \d+\/\d+/i);
        const cps = s.match(/\d+(?:[.,]\d+)?\s*chars\/s/i);
        return { code: 'STAGE1_LOW_DENSITY', summary: `Etapa 1 ${m ? m[0] : 'global'}: baixa densidade${cps ? ` (${cps[0]})` : ''}` };
      }
      if (/Etapa 1 possivelmente incompleta/i.test(s)) {
        const r = s.match(/\b(MAX_TOKENS|SAFETY|RECITATION|OTHER|ERROR|INCOMPLETE|MISSING)\b/i);
        return { code: 'STAGE1_INCOMPLETE', summary: `Etapa 1 possivelmente incompleta${r ? ` (${r[1]})` : ''}` };
      }
      if (/Etapa 2 possivelmente truncada|incompleta/i.test(s)) {
        const r = s.match(/\b(MAX_TOKENS|JSON truncado|SAFETY|RECITATION|OTHER|ERROR|INCOMPLETE|MISSING)\b/i);
        return { code: 'STAGE2_TRUNCATED', summary: `Etapa 2 possivelmente incompleta${r ? ` (${r[1]})` : ''}` };
      }
      if (/resgate.*Etapa 2|revis[ãa]o de completude/i.test(s)) {
        return { code: 'STAGE2_RECOVERY_WARN', summary: 'Aviso em revisão/resgate da Etapa 2' };
      }
      if (/dose\s+relatada.*acima\s+da\s+habitual/i.test(s)) {
        return { code: 'HIGH_DOSE_ALERT', summary: 'Dose relatada acima da habitual (conferir)' };
      }
      return { code: 'OTHER_AUDIT_ALERT', summary: 'Alerta de auditoria clínica/técnica registrado' };
    }).filter(Boolean);
  }
  window.addEventListener('error', (ev) => {
    const loc = ev?.filename ? ` (${String(ev.filename).split('/').pop()}:${ev.lineno || 0})` : '';
    pushTechnicalError('JS Error', `${ev?.message || 'Erro desconhecido'}${loc}`);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev?.reason;
    const msg = reason?.message || (typeof reason === 'string' ? reason : 'Promise rejeitada');
    pushTechnicalError('Async Error', msg);
  });
  const origConsoleError = console.error.bind(console);
  console.error = (...args) => {
    try {
      const joined = args.map(a => (a && a.message) ? a.message : (typeof a === 'string' ? a : '')).filter(Boolean).join(' ');
      if (joined) pushTechnicalError('console.error', joined);
    } catch (_) {}
    origConsoleError(...args);
  };

  const state = {
    selectedTemplateId: 'geral',
    templateLocked: false,
    templates: {},
    activeConsultationId: null,
    recordingConsultationId: null,
    isContinuingConsultation: false,
    isRecording: false,
    isPaused: false,
    recordingSeconds: 0,
    silenceSeconds: 0,
    chunkIndex: 0,
    pendingExamFiles: [], // PDFs/Imagens de exames anexados para a consulta atual
    pendingAudioFiles: [], // Áudios externos (VD / WhatsApp) preparados na folha aguardando clique para transcrever
    preTranscribedExamsText: '', // Resultado dos exames transcritos na hora durante a gravação
    autoCloudSync: localStorage.getItem('ubs_auto_cloud_sync') === 'true',
    mediaRecorder: null,
    mediaStream: null,
    audioContext: null,
    analyser: null,
    vuAnimationFrame: null,
    timerWorker: null,
    wakeLock: null,
    queueRunning: false,
    activeProcessingProgress: null, // { consultId, patientLabel, percent, stageLabel, elapsedSec, extraQueueCount, modelStatus }
    dailyTokensUsed: 0,
    dailyConsultationsProcessed: 0,
    recentApiCallsTimestamps: [], // Monitora o limite real de Requisições Por Minuto (RPM) da API
    activeReferralId: null,
    selectedMicDeviceId: localStorage.getItem('ubs_selected_mic') || ''
  };

  // Descoberta inteligente e auto-adaptativa do modelo Gemini Flash ativo na chave do usuário:
  // - Chaves novas (2026+) usam a geração Gemini 3 Flash (ex.: gemini-3.8-flash / gemini-3.0-flash / gemini-3-flash-preview) e bloqueiam gemini-2.5-flash com "no longer available to new users".
  // Lista robusta de modelos do Google AI Studio priorizados por capacidade e cota disponível:
  // 1. Alta Cota: Gemini 3.5 Flash Lite e 3.1 Flash Lite (500 atendimentos/dia cada — 496 livres hoje!)
  // 2. Ultra Cota: Gemma 4 31B / 26B (14.400 atendimentos/dia)
  // 3. Flash Completo com Cota Livre: Gemini 2.5 Flash (20 atendimentos/dia — 20 livres hoje)
  // 4. Flash 3: Gemini 3 Flash e 3 Flash Preview (20 atendimentos/dia — restam 2 hoje)
  // 5. Modelos com cota diária esgotada hoje (25/20): Gemini 3.8 Flash e 3.6 Flash (restabelecem amanhã)
  const GEMINI_MODELS = [
    'gemini-4-hydrogen',
    'gemini-3.8-flash',
    'gemini-3.6-flash',
    'gemini-3-flash',
    'gemini-3-flash-preview',
    'gemini-2.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite'
  ];

  const STAGE1_HEALTHY_PAIR_STORAGE_KEY = 'ubs_last_healthy_stage1_pair_v1';
  const STAGE2_HEALTHY_PAIR_STORAGE_KEY = 'ubs_last_healthy_stage2_pair_v1';
  const PAIR_OVERLOAD_STATE_STORAGE_KEY = 'ubs_pair_overload_state_v1';
  const cachedDiscoveredModelsByKey = {};
  // Pausa granular por par (keyHash|modelName), modelos indisponíveis globalmente e reaproveitamento de dupla saudável
  const modelCooldownUntil = {};
  const pairCooldownUntil = {};
  const pairOverloadStreak = {};
  const globalUnavailableModels = new Set();
  const lastHealthyPair = { keyHash: '', model: '', updatedAt: 0 };
  const lastHealthyStage1Pair = { keyHash: '', model: '', updatedAt: 0, elapsedMs: 0 };
  const lastHealthyStage2Pair = { keyHash: '', model: '', updatedAt: 0, elapsedMs: 0 };

  function getStage1HealthyPairTtlMs(modelName) {
    return isLiteModelName(modelName) ? (45 * 60 * 1000) : (25 * 60 * 1000);
  }

  function isLastHealthyStage1PairFresh(now = Date.now()) {
    return Boolean(
      lastHealthyStage1Pair.keyHash
      && lastHealthyStage1Pair.model
      && (now - lastHealthyStage1Pair.updatedAt) < getStage1HealthyPairTtlMs(lastHealthyStage1Pair.model)
    );
  }

  function recordLastHealthyStage1Pair(apiKey, modelName, elapsedMs = 0) {
    const kHash = getKeyShortHash(apiKey);
    const cleanModel = String(modelName || '').replace(/^models\//, '').trim();
    if (!kHash || !cleanModel) return;
    lastHealthyStage1Pair.keyHash = kHash;
    lastHealthyStage1Pair.model = cleanModel;
    lastHealthyStage1Pair.updatedAt = Date.now();
    lastHealthyStage1Pair.elapsedMs = Math.max(1, Math.round(elapsedMs || 0));
    persistRoutingState();
  }

  function invalidateLastHealthyStage1Pair(apiKey = null, modelName = null) {
    const cleanModel = modelName ? String(modelName).replace(/^models\//, '').trim() : '';
    const kHash = apiKey ? getKeyShortHash(apiKey) : '';
    if (!lastHealthyStage1Pair.keyHash && !lastHealthyStage1Pair.model) return;
    const modelMatches = !cleanModel || lastHealthyStage1Pair.model === cleanModel;
    const keyMatches = !kHash || lastHealthyStage1Pair.keyHash === kHash;
    if (modelMatches && keyMatches) {
      lastHealthyStage1Pair.keyHash = '';
      lastHealthyStage1Pair.model = '';
      lastHealthyStage1Pair.updatedAt = 0;
      lastHealthyStage1Pair.elapsedMs = 0;
      persistRoutingState();
    }
  }

  function persistRoutingState() {
    try {
      const now = Date.now();
      if (isLastHealthyStage1PairFresh(now)) {
        safeLocalStorageSet(STAGE1_HEALTHY_PAIR_STORAGE_KEY, JSON.stringify({
          keyHash: lastHealthyStage1Pair.keyHash,
          model: lastHealthyStage1Pair.model,
          updatedAt: lastHealthyStage1Pair.updatedAt,
          elapsedMs: lastHealthyStage1Pair.elapsedMs || 0
        }));
      } else if (typeof localStorage !== 'undefined' && localStorage.removeItem) {
        localStorage.removeItem(STAGE1_HEALTHY_PAIR_STORAGE_KEY);
      }

      if (lastHealthyStage2Pair.keyHash && lastHealthyStage2Pair.model && (now - lastHealthyStage2Pair.updatedAt) < 30 * 60 * 1000) {
        safeLocalStorageSet(STAGE2_HEALTHY_PAIR_STORAGE_KEY, JSON.stringify({
          keyHash: lastHealthyStage2Pair.keyHash,
          model: lastHealthyStage2Pair.model,
          updatedAt: lastHealthyStage2Pair.updatedAt,
          elapsedMs: lastHealthyStage2Pair.elapsedMs || 0
        }));
      } else if (typeof localStorage !== 'undefined' && localStorage.removeItem) {
        localStorage.removeItem(STAGE2_HEALTHY_PAIR_STORAGE_KEY);
      }

      const persistedCooldowns = {};
      for (const [k, info] of Object.entries(pairCooldownUntil)) {
        if (info && info.until > now && (info.reason === '503' || info.reason === 'timeout')) {
          persistedCooldowns[k] = {
            until: info.until,
            reason: info.reason,
            attempts: info.attempts || 1,
            scope: info.scope || 'text',
            modelName: info.modelName || '',
            keyHash: info.keyHash || ''
          };
        }
      }
      const persistedStreaks = {};
      for (const [k, val] of Object.entries(pairOverloadStreak)) {
        if (typeof val === 'number' && val > 0 && /^(?:audio|text|shared)\|/.test(k)) {
          persistedStreaks[k] = val;
        }
      }
      if (Object.keys(persistedCooldowns).length > 0 || Object.keys(persistedStreaks).length > 0) {
        safeLocalStorageSet(PAIR_OVERLOAD_STATE_STORAGE_KEY, JSON.stringify({
          cooldowns: persistedCooldowns,
          streaks: persistedStreaks,
          updatedAt: now
        }));
      } else if (typeof localStorage !== 'undefined' && localStorage.removeItem) {
        localStorage.removeItem(PAIR_OVERLOAD_STATE_STORAGE_KEY);
      }
    } catch (_) {}
  }

  function loadPersistedRoutingState() {
    const now = Date.now();
    Object.keys(pairCooldownUntil).forEach(k => delete pairCooldownUntil[k]);
    Object.keys(pairOverloadStreak).forEach(k => delete pairOverloadStreak[k]);
    Object.keys(modelCooldownUntil).forEach(k => delete modelCooldownUntil[k]);
    lastHealthyStage1Pair.keyHash = '';
    lastHealthyStage1Pair.model = '';
    lastHealthyStage1Pair.updatedAt = 0;
    lastHealthyStage1Pair.elapsedMs = 0;
    lastHealthyStage2Pair.keyHash = '';
    lastHealthyStage2Pair.model = '';
    lastHealthyStage2Pair.updatedAt = 0;
    lastHealthyStage2Pair.elapsedMs = 0;
    try {
      const rawStage1Pair = typeof localStorage !== 'undefined' ? localStorage.getItem(STAGE1_HEALTHY_PAIR_STORAGE_KEY) : null;
      if (rawStage1Pair) {
        const parsedS1 = JSON.parse(rawStage1Pair);
        if (parsedS1 && parsedS1.keyHash && parsedS1.model && parsedS1.updatedAt && (now - Number(parsedS1.updatedAt)) < getStage1HealthyPairTtlMs(parsedS1.model)) {
          lastHealthyStage1Pair.keyHash = String(parsedS1.keyHash);
          lastHealthyStage1Pair.model = String(parsedS1.model);
          lastHealthyStage1Pair.updatedAt = Number(parsedS1.updatedAt) || now;
          lastHealthyStage1Pair.elapsedMs = Number(parsedS1.elapsedMs) || 0;
        }
      }
      const rawPair = typeof localStorage !== 'undefined' ? localStorage.getItem(STAGE2_HEALTHY_PAIR_STORAGE_KEY) : null;
      if (rawPair) {
        const parsed = JSON.parse(rawPair);
        if (parsed && parsed.keyHash && parsed.model && !isLiteModelName(parsed.model) && parsed.updatedAt && (now - parsed.updatedAt) < 30 * 60 * 1000) {
          lastHealthyStage2Pair.keyHash = String(parsed.keyHash);
          lastHealthyStage2Pair.model = String(parsed.model);
          lastHealthyStage2Pair.updatedAt = Number(parsed.updatedAt) || now;
          lastHealthyStage2Pair.elapsedMs = Number(parsed.elapsedMs) || 0;
        }
      }
      const rawOverload = typeof localStorage !== 'undefined' ? localStorage.getItem(PAIR_OVERLOAD_STATE_STORAGE_KEY) : null;
      if (rawOverload) {
        const parsedOv = JSON.parse(rawOverload);
        if (parsedOv && parsedOv.cooldowns && typeof parsedOv.cooldowns === 'object') {
          for (const [k, info] of Object.entries(parsedOv.cooldowns)) {
            if (info && Number(info.until) > now && (info.reason === '503' || info.reason === 'timeout')) {
              const parts = String(k || '').split('|');
              const explicitScope = (info.scope === 'audio' || info.scope === 'text')
                ? info.scope
                : ((parts.length >= 3 && (parts[0] === 'audio' || parts[0] === 'text')) ? parts[0] : '');
              // Ignora chaves antigas sem escopo explícito (v122) para evitar que falhas audio/wav antigas bloqueiem Etapa 2
              if (!explicitScope) continue;
              const keyHash = String(info.keyHash || (parts.length >= 3 ? parts[1] : '')).trim();
              const modelName = String(info.modelName || (parts.length >= 3 ? parts.slice(2).join('|') : '')).trim();
              if (!keyHash || !modelName) continue;
              const scopedKey = `${explicitScope}|${keyHash}|${modelName}`;
              pairCooldownUntil[scopedKey] = {
                until: Number(info.until),
                reason: info.reason,
                attempts: Number(info.attempts) || 1,
                scope: explicitScope,
                modelName,
                keyHash
              };
              modelCooldownUntil[scopedKey] = Number(info.until);
            }
          }
        }
        if (parsedOv && parsedOv.streaks && typeof parsedOv.streaks === 'object' && parsedOv.updatedAt && (now - Number(parsedOv.updatedAt)) < 2 * 60 * 60 * 1000) {
          for (const [k, count] of Object.entries(parsedOv.streaks)) {
            if (typeof count === 'number' && count > 0 && /^(?:audio|text|shared)\|/.test(k)) {
              pairOverloadStreak[k] = count;
            }
          }
        }
      }
    } catch (_) {}
  }

  loadPersistedRoutingState();
  const lastGemmaCallAtByKey = {};
  const geminiFileUriCacheBySignatureAndKey = new Map();
  const uploadedFileSourceByUri = new Map();
  const cachedEmergencyLiveModelsByKey = {};
  const cachedEmergencyGemmaModelsByKey = {};
  const modelOutputTokenLimits = {};

  function getPacificQuotaDateString(date = new Date()) {
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
        const parts = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Los_Angeles',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit'
        }).formatToParts(date);
        const y = parts.find(p => p.type === 'year')?.value;
        const m = parts.find(p => p.type === 'month')?.value;
        const d = parts.find(p => p.type === 'day')?.value;
        if (y && m && d) return `${y}-${m}-${d}`;
      }
    } catch (_) {}
    const pacificFallback = new Date(date.getTime() - 8 * 3600 * 1000);
    return pacificFallback.toISOString().slice(0, 10);
  }

  function isHighQuotaLiteModel(modelName) {
    const clean = String(modelName || '').replace(/^models\//, '').toLowerCase();
    return clean.includes('3.5-flash-lite') || clean.includes('3.1-flash-lite');
  }

  function shouldStripToolsForModel(modelName) {
    const clean = String(modelName || '').replace(/^models\//, '').toLowerCase();
    if (!clean) return false;
    return /^gemini-(?:[3-9]|\d{2,})(?:[.\-]|$)/.test(clean)
      || clean.includes('hydrogen')
      || clean.includes('gemma');
  }

  function estimateRequestTokens(requestBody, meta = {}) {
    let textChars = 0;
    let nonAudioBinaryBytes = 0;
    let audioTokens = 0;
    let usedExplicitAudioDuration = false;
    const explicitDurationSec = typeof meta.audioDurationSec === 'number' && meta.audioDurationSec > 0 ? meta.audioDurationSec : 0;
    const addParts = (parts) => {
      if (!Array.isArray(parts)) return;
      for (const p of parts) {
        if (!p) continue;
        if (typeof p.text === 'string') textChars += p.text.length;
        if (p.inlineData && typeof p.inlineData.data === 'string') {
          const bLen = Math.floor((p.inlineData.data.length * 3) / 4);
          const mime = String(p.inlineData.mimeType || '').toLowerCase();
          if (mime.startsWith('audio/')) {
            if (explicitDurationSec > 0 && !usedExplicitAudioDuration) {
              // Taxa real do Gemini para áudio (~32 tokens/segundo, independente de WAV PCM vs WebM)
              audioTokens += Math.ceil(explicitDurationSec * 32);
              usedExplicitAudioDuration = true;
            } else if (!usedExplicitAudioDuration) {
              if (/wav|pcm|l16/.test(mime)) {
                // WAV 16kHz 16-bit mono = ~32.000 B/s -> ~1.000 B/token de áudio (~32 tok/s)
                audioTokens += Math.ceil(bLen / 1000);
              } else {
                // Áudio comprimido (WebM/OGG/MP4/MP3) ~4.000 B/s -> ~125 B/token (~32 tok/s)
                audioTokens += Math.ceil(bLen / 125);
              }
            }
          } else {
            nonAudioBinaryBytes += bLen;
          }
        }
      }
    };
    if (requestBody?.systemInstruction?.parts) addParts(requestBody.systemInstruction.parts);
    if (Array.isArray(requestBody?.contents)) {
      for (const c of requestBody.contents) addParts(c?.parts);
    }
    return Math.ceil(textChars / 3.5) + audioTokens + Math.ceil(nonAudioBinaryBytes / 32);
  }

  function getKeyShortHash(apiKey) {
    const k = String(apiKey || '').trim();
    return k ? k.slice(-8) : 'default';
  }

  function getKeySlotLabel(kIdx, total = 1) {
    return total > 1 ? `Chave ${kIdx + 1}/${total}` : `Chave ${kIdx + 1}`;
  }

  function getModelTierCategory(modelName) {
    const clean = String(modelName || '').replace(/^models\//, '').toLowerCase();
    if (!clean) return 'unknown';
    if (clean.includes('whisper')) return 'whisper';
    if (clean.includes('gemma')) return 'gemma';
    if (isHighQuotaLiteModel(clean)) return 'high-quota-lite';
    if (clean.includes('lite')) return 'lite';
    return 'full-flash';
  }

  function isLiteModelName(modelName) {
    return String(modelName || '').replace(/^models\//, '').toLowerCase().includes('lite');
  }

  function normalizePayloadScope(scope) {
    return String(scope || '').toLowerCase() === 'audio' ? 'audio' : 'text';
  }

  function resolveCooldownScope(reason, payloadScope = 'text') {
    if (reason === '503' || reason === 'timeout') {
      return normalizePayloadScope(payloadScope);
    }
    return 'shared';
  }

  function getPairCooldownKey(apiKey, modelName, scope = 'text') {
    const cleanModel = String(modelName || '').replace(/^models\//, '').trim();
    const cleanScope = (scope === 'audio' || scope === 'text' || scope === 'shared') ? scope : 'text';
    return `${cleanScope}|${getKeyShortHash(apiKey)}|${cleanModel}`;
  }

  function setPairCooldown(apiKey, modelName, durationMs, reason = 'transient', payloadScope = 'text') {
    const cleanModel = String(modelName || '').replace(/^models\//, '').trim();
    const kHash = getKeyShortHash(apiKey);
    const effectiveScope = resolveCooldownScope(reason, payloadScope);
    const pairKey = getPairCooldownKey(apiKey, cleanModel, effectiveScope);
    const prev = pairCooldownUntil[pairKey];
    const attempts = (prev && prev.until > Date.now() - 300000) ? (prev.attempts || 0) + 1 : 1;
    const until = Date.now() + Math.max(1000, durationMs || 15000);
    pairCooldownUntil[pairKey] = {
      until,
      reason,
      attempts,
      scope: effectiveScope,
      modelName: cleanModel,
      keyHash: kHash
    };
    modelCooldownUntil[pairKey] = until;
    if (effectiveScope !== 'text' && lastHealthyPair.keyHash === kHash && lastHealthyPair.model === cleanModel) {
      lastHealthyPair.keyHash = '';
      lastHealthyPair.model = '';
      lastHealthyPair.updatedAt = 0;
    }
    if (effectiveScope !== 'text' && lastHealthyStage1Pair.keyHash === kHash && lastHealthyStage1Pair.model === cleanModel) {
      lastHealthyStage1Pair.keyHash = '';
      lastHealthyStage1Pair.model = '';
      lastHealthyStage1Pair.updatedAt = 0;
      lastHealthyStage1Pair.elapsedMs = 0;
    }
    if (effectiveScope !== 'audio' && lastHealthyStage2Pair.keyHash === kHash && lastHealthyStage2Pair.model === cleanModel) {
      lastHealthyStage2Pair.keyHash = '';
      lastHealthyStage2Pair.model = '';
      lastHealthyStage2Pair.updatedAt = 0;
      lastHealthyStage2Pair.elapsedMs = 0;
    }
    persistRoutingState();
  }

  function computeEscalatedOverloadCooldownMs(apiKey, modelName, payloadScope = 'text') {
    const cleanScope = normalizePayloadScope(payloadScope);
    const pairKey = getPairCooldownKey(apiKey, modelName, cleanScope);
    const nextStreak = (pairOverloadStreak[pairKey] || 0) + 1;
    pairOverloadStreak[pairKey] = nextStreak;
    persistRoutingState();
    if (nextStreak === 1) return 10 * 60 * 1000;
    if (nextStreak === 2) return 30 * 60 * 1000;
    return 60 * 60 * 1000;
  }

  function getPairCooldownInfo(apiKey, modelName, now = Date.now(), payloadScope = 'text') {
    const cleanScope = normalizePayloadScope(payloadScope);
    const scopedInfo = pairCooldownUntil[getPairCooldownKey(apiKey, modelName, cleanScope)];
    const sharedInfo = pairCooldownUntil[getPairCooldownKey(apiKey, modelName, 'shared')];
    const activeScoped = (scopedInfo && scopedInfo.until > now) ? scopedInfo : null;
    const activeShared = (sharedInfo && sharedInfo.until > now) ? sharedInfo : null;
    if (activeScoped && activeShared) {
      return activeScoped.until >= activeShared.until ? activeScoped : activeShared;
    }
    return activeScoped || activeShared || null;
  }

  function clearPairCooldown(apiKey, modelName, opts = {}) {
    const cleanScope = normalizePayloadScope(opts.scope || 'text');
    const scopedKey = getPairCooldownKey(apiKey, modelName, cleanScope);
    const sharedKey = getPairCooldownKey(apiKey, modelName, 'shared');
    delete pairCooldownUntil[scopedKey];
    delete modelCooldownUntil[scopedKey];
    delete pairCooldownUntil[sharedKey];
    delete modelCooldownUntil[sharedKey];
    if (opts.allScopes === true) {
      const otherScope = cleanScope === 'audio' ? 'text' : 'audio';
      const otherKey = getPairCooldownKey(apiKey, modelName, otherScope);
      delete pairCooldownUntil[otherKey];
      delete modelCooldownUntil[otherKey];
      if (opts.resetOverloadStreak !== false) {
        delete pairOverloadStreak[otherKey];
      }
    }
    if (opts.resetOverloadStreak !== false) {
      delete pairOverloadStreak[scopedKey];
      delete pairOverloadStreak[sharedKey];
    }
    persistRoutingState();
  }

  function snapshotActiveCooldowns(keysList = [], now = Date.now(), scopeFilter = null) {
    const hashToSlot = new Map();
    if (Array.isArray(keysList)) {
      keysList.forEach((k, idx) => {
        const h = getKeyShortHash(k);
        if (h && !hashToSlot.has(h)) hashToSlot.set(h, `Chave ${idx + 1}`);
      });
    }
    const cleanFilter = (scopeFilter === 'audio' || scopeFilter === 'text') ? scopeFilter : null;
    const active = new Set();
    for (const [k, info] of Object.entries(pairCooldownUntil)) {
      if (!info || info.until <= now) continue;
      const parts = String(k || '').split('|');
      const scope = info.scope || (parts.length >= 3 ? parts[0] : 'text');
      if (cleanFilter && scope !== cleanFilter && scope !== 'shared') continue;
      const keyHash = info.keyHash || (parts.length >= 3 ? parts[1] : (parts.length === 2 ? parts[0] : ''));
      const modelName = info.modelName || (parts.length >= 3 ? parts.slice(2).join('|') : (parts.length === 2 ? parts[1] : k));
      const keySlot = hashToSlot.get(keyHash) || 'Chave ?';
      active.add(`${scope}/${modelName}/${keySlot}`);
    }
    return Array.from(active).sort();
  }

  function markModelGloballyUnavailable(modelName) {
    const clean = String(modelName || '').replace(/^models\//, '').trim();
    if (clean) {
      globalUnavailableModels.add(clean);
      let changed = false;
      if (lastHealthyStage1Pair.model === clean) {
        lastHealthyStage1Pair.keyHash = '';
        lastHealthyStage1Pair.model = '';
        lastHealthyStage1Pair.updatedAt = 0;
        lastHealthyStage1Pair.elapsedMs = 0;
        changed = true;
      }
      if (lastHealthyStage2Pair.model === clean) {
        lastHealthyStage2Pair.keyHash = '';
        lastHealthyStage2Pair.model = '';
        lastHealthyStage2Pair.updatedAt = 0;
        lastHealthyStage2Pair.elapsedMs = 0;
        changed = true;
      }
      if (changed) persistRoutingState();
    }
  }

  function computeBackoffWithJitterMs(attempt = 0, baseMs = 1500, retryAfterSec = null) {
    const jitter = Math.floor(Math.random() * 500);
    if (typeof retryAfterSec === 'number' && retryAfterSec > 0) {
      return Math.round(retryAfterSec * 1000 + jitter);
    }
    return Math.min(20000, Math.round(baseMs * Math.pow(2, Math.max(0, attempt)) + jitter));
  }

  function computeBlobSignature(blob, fallbackName = '') {
    if (!blob) return String(fallbackName || 'empty');
    return `${blob.size || 0}:${blob.type || ''}:${fallbackName || ''}:${blob.lastModified || 0}`;
  }

  function safeLocalStorageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch (_) {}
  }

  function normalizeCompare(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function getDisabledModelsForKey(apiKey) {
    try {
      return JSON.parse(localStorage.getItem('ubs_disabled_models_' + getKeyShortHash(apiKey)) || '[]');
    } catch (_) {
      return [];
    }
  }

  function markModelAsDisabledForKey(modelName, apiKey) {
    const clean = String(modelName || '').replace(/^models\//, '').trim();
    if (!clean) return;
    const storageKey = 'ubs_disabled_models_' + getKeyShortHash(apiKey);
    const list = getDisabledModelsForKey(apiKey);
    if (!list.includes(clean)) {
      list.push(clean);
      safeLocalStorageSet(storageKey, JSON.stringify(list));
    }
    const workKey = 'ubs_working_model_' + getKeyShortHash(apiKey);
    if (localStorage.getItem(workKey) === clean) {
      localStorage.removeItem(workKey);
    }
    let changed = false;
    if (lastHealthyStage1Pair.keyHash === getKeyShortHash(apiKey) && lastHealthyStage1Pair.model === clean) {
      lastHealthyStage1Pair.keyHash = '';
      lastHealthyStage1Pair.model = '';
      lastHealthyStage1Pair.updatedAt = 0;
      lastHealthyStage1Pair.elapsedMs = 0;
      changed = true;
    }
    if (lastHealthyStage2Pair.keyHash === getKeyShortHash(apiKey) && lastHealthyStage2Pair.model === clean) {
      lastHealthyStage2Pair.keyHash = '';
      lastHealthyStage2Pair.model = '';
      lastHealthyStage2Pair.updatedAt = 0;
      lastHealthyStage2Pair.elapsedMs = 0;
      changed = true;
    }
    if (changed) persistRoutingState();
  }

  function getDailyExhaustedModelsKey(apiKey) {
    const today = getPacificQuotaDateString();
    return `ubs_exhausted_${today}_${getKeyShortHash(apiKey)}`;
  }

  function getExhaustedModelsForToday(apiKey) {
    try {
      return JSON.parse(localStorage.getItem(getDailyExhaustedModelsKey(apiKey)) || '[]');
    } catch (_) {
      return [];
    }
  }

  function markModelExhaustedForToday(modelName, apiKey) {
    const clean = String(modelName || '').replace(/^models\//, '').trim();
    if (!clean) return;
    const storageKey = getDailyExhaustedModelsKey(apiKey);
    const list = getExhaustedModelsForToday(apiKey);
    if (!list.includes(clean)) {
      list.push(clean);
      safeLocalStorageSet(storageKey, JSON.stringify(list));
    }
    const workKey = 'ubs_working_model_' + getKeyShortHash(apiKey);
    if (localStorage.getItem(workKey) === clean) {
      localStorage.removeItem(workKey);
    }
    let changed = false;
    if (lastHealthyStage1Pair.keyHash === getKeyShortHash(apiKey) && lastHealthyStage1Pair.model === clean) {
      lastHealthyStage1Pair.keyHash = '';
      lastHealthyStage1Pair.model = '';
      lastHealthyStage1Pair.updatedAt = 0;
      lastHealthyStage1Pair.elapsedMs = 0;
      changed = true;
    }
    if (lastHealthyStage2Pair.keyHash === getKeyShortHash(apiKey) && lastHealthyStage2Pair.model === clean) {
      lastHealthyStage2Pair.keyHash = '';
      lastHealthyStage2Pair.model = '';
      lastHealthyStage2Pair.updatedAt = 0;
      lastHealthyStage2Pair.elapsedMs = 0;
      changed = true;
    }
    if (changed) persistRoutingState();
  }

  function rememberWorkingModelForKey(modelName, apiKey) {
    const clean = String(modelName || '').replace(/^models\//, '').trim();
    if (clean && !clean.includes('3.7') && !clean.includes('live') && !clean.includes('gemma')) {
      safeLocalStorageSet('ubs_working_model_' + getKeyShortHash(apiKey), clean);
    }
  }

  function scoreGeminiModelPriority(name) {
    const clean = String(name || '').replace(/^models\//, '').toLowerCase();
    if (!clean) return 0;
    if (clean.includes('hydrogen')) return 290;
    if (clean === 'gemini-3.8-flash') return 280;
    if (clean === 'gemini-3.6-flash') return 275;
    if (clean === 'gemini-3-flash') return 265.2;
    if (clean === 'gemini-3-flash-preview') return 265;
    if (clean === 'gemini-3.5-flash') return 262;
    if (clean === 'gemini-2.5-flash') return 260;
    const isFullFlash = clean.includes('flash') && !clean.includes('lite');
    const verMatch = clean.match(/(\d+(?:\.\d+)?)/);
    const ver = verMatch ? parseFloat(verMatch[1]) : 0;
    const stableBonus = (!clean.includes('preview') && !clean.includes('exp')) ? 0.2 : 0;
    if (isFullFlash) return 190 + ver + stableBonus;
    if (clean === 'gemini-3.5-flash-lite') return 135;
    if (clean === 'gemini-3.1-flash-lite') return 130;
    if (clean === 'gemini-2.5-flash-lite') return 115;
    return 100 + ver + stableBonus;
  }

  async function getActiveGeminiModels(apiKey, options = {}) {
    const disabled = getDisabledModelsForKey(apiKey);
    const exhaustedToday = getExhaustedModelsForToday(apiKey);
    const workKey = 'ubs_working_model_' + getKeyShortHash(apiKey);
    let remembered = localStorage.getItem(workKey) || '';
    let preferredModel = localStorage.getItem('ubs_preferred_model') || 'auto';
    if (remembered.includes('3.7') || remembered.includes('live') || remembered.includes('gemma')) {
      localStorage.removeItem(workKey);
      remembered = '';
    }
    if (preferredModel.includes('3.7') || preferredModel.includes('live') || preferredModel.includes('gemma')) {
      localStorage.removeItem('ubs_preferred_model');
      preferredModel = 'auto';
    }
    const keyHash = getKeyShortHash(apiKey);

    const filterAndOrder = (rawList) => {
      const valid = rawList.filter(m => !globalUnavailableModels.has(m) && !disabled.includes(m) && !exhaustedToday.includes(m) && !m.includes('3.7') && !m.includes('live') && !m.includes('gemma') && !m.includes('pro'));
      const stageSorted = [...valid].sort((a, b) => {
        const tierRank = (m) => {
          if (options.preferLiteFirst) {
            if (isHighQuotaLiteModel(m)) return 1;
            if (!m.includes('lite')) return 2;
            return 3;
          }
          if (!m.includes('lite')) return 1;
          if (isHighQuotaLiteModel(m)) return 2;
          return 3;
        };
        const ra = tierRank(a);
        const rb = tierRank(b);
        if (ra !== rb) return ra - rb;
        return scoreGeminiModelPriority(b) - scoreGeminiModelPriority(a);
      });

      // 1. Se o usuário escolheu um modelo preferido fixo na interface E ele NÃO está desativado/esgotado nesta chave, coloca-o no topo absoluto!
      if (preferredModel && preferredModel !== 'auto') {
        const cleanPref = preferredModel.replace(/^models\//, '');
        if (!globalUnavailableModels.has(cleanPref) && !disabled.includes(cleanPref) && !exhaustedToday.includes(cleanPref)) {
          const otherValid = stageSorted.filter(m => m !== cleanPref);
          return [cleanPref, ...otherValid];
        }
      }
      // 2. Respeita a separação por etapa ao reaproveitar o modelo lembrado
      const hasHighQuotaLite = stageSorted.some(isHighQuotaLiteModel);
      const hasFullModel = stageSorted.some(m => !m.includes('lite'));
      const rememberedAllowed = remembered && stageSorted.includes(remembered) && (
        options.preferLiteFirst
          ? (isHighQuotaLiteModel(remembered) || !hasHighQuotaLite)
          : (!remembered.includes('lite') || (!options.preferFullModel && !hasFullModel))
      );
      if (rememberedAllowed) {
        return [remembered, ...stageSorted.filter(m => m !== remembered)];
      }
      return stageSorted;
    };

    if (cachedDiscoveredModelsByKey[keyHash] && cachedDiscoveredModelsByKey[keyHash].length > 0) {
      const activeFromCache = filterAndOrder(cachedDiscoveredModelsByKey[keyHash]);
      if (activeFromCache.length > 0) return activeFromCache;
    }

    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
      if (res.ok) {
        const data = await res.json();
        (data.models || []).forEach(m => {
          const shortName = (m.name || '').replace(/^models\//, '');
          if (shortName && m.outputTokenLimit) {
            modelOutputTokenLimits[shortName] = m.outputTokenLimit;
          }
        });
        const rawModels = Array.isArray(data.models) ? data.models : [];
        cachedEmergencyLiveModelsByKey[keyHash] = rawModels
          .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('bidiGenerateContent'))
          .map(m => (m.name || '').replace(/^models\//, ''))
          .filter(n => n && !n.includes('tts') && !n.includes('translate'));
        cachedEmergencyGemmaModelsByKey[keyHash] = rawModels
          .filter(m => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map(m => (m.name || '').replace(/^models\//, ''))
          .filter(n => n && n.includes('gemma-4'));

        const allCapable = rawModels
          .filter(m => {
            const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
            return methods.includes('generateContent') || methods.includes('bidiGenerateContent');
          })
          .map(m => (m.name || '').replace(/^models\//, ''))
          .filter(name => {
            if (!name) return false;
            // Filtros de exclusão: modelos sem saída de texto clínico ou instáveis/incompatíveis com JSON clínico estrito
            if (name.includes('tts')) return false;
            if (name.includes('embedding')) return false;
            if (name.includes('imagen') || name.includes('banana') || name.includes('image')) return false;
            if (name.includes('veo')) return false;
            if (name.includes('pro')) return false; // Cota 0/0 na conta gratuita do usuário
            if (name.includes('robotics') || name.includes('computer-use')) return false;
            if (name.includes('1.0') || name.includes('1.5')) return false;
            if (name.includes('2.0') || name.startsWith('gemini-2-flash')) return false;
            // Bloqueia modelos experimentais que travam em respostas longas (ex: gemini-3.7-flash), cota 0/0 (omni) ou não seguem schema JSON SOAP
            if (name.includes('3.7') || name.includes('live') || name.includes('native-audio-dialog') || name.includes('gemma') || name.includes('omni')) return false;

            return name.includes('flash') || name.includes('hydrogen');
          });

        const filteredCapable = allCapable.filter((n, _, arr) => {
          if (n.endsWith('-latest')) return false;
          if (n.endsWith('-preview') && arr.includes(n.replace(/-preview$/, ''))) return false;
          return true;
        });
        const finalCapable = (filteredCapable.length > 0 ? filteredCapable : allCapable);
        finalCapable.sort((a, b) => scoreGeminiModelPriority(b) - scoreGeminiModelPriority(a));

        if (finalCapable.length > 0) {
          cachedDiscoveredModelsByKey[keyHash] = finalCapable.slice(0, 12);
          const ordered = filterAndOrder(cachedDiscoveredModelsByKey[keyHash]);
          if (ordered.length > 0) return ordered;
        }
      }
    } catch (_) {}

    const fallback = filterAndOrder(GEMINI_MODELS);
    // Se todos foram marcados como esgotados hoje, limpa a lista de esgotados para tentar novamente caso a cota tenha virado
    if (fallback.length === 0) {
      const today = getPacificQuotaDateString();
      try {
        localStorage.removeItem(`ubs_exhausted_${today}_${keyHash}`);
      } catch (_) {}
      return GEMINI_MODELS.filter(m => !globalUnavailableModels.has(m) && !disabled.includes(m));
    }
    return fallback;
  }

  document.addEventListener('DOMContentLoaded', async () => {
    try {
      if (!localStorage.getItem('ubs_migrated_rpm_fix_106')) {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k && k.startsWith('ubs_exhausted_')) {
            try {
              const arr = JSON.parse(localStorage.getItem(k) || '[]');
              if (Array.isArray(arr)) {
                const filtered = arr.filter(m => !String(m || '').toLowerCase().includes('lite'));
                if (filtered.length !== arr.length) {
                  safeLocalStorageSet(k, JSON.stringify(filtered));
                }
              }
            } catch (_) {}
          }
        }
        safeLocalStorageSet('ubs_migrated_rpm_fix_106', '1');
      }
      if (!localStorage.getItem('ubs_migrated_v112')) {
        const curPref = localStorage.getItem('ubs_preferred_model');
        if (curPref === 'gemini-3.5-flash-lite') {
          safeLocalStorageSet('ubs_preferred_model', 'auto');
        }
        safeLocalStorageSet('ubs_migrated_v112', '1');
      }
    } catch (_) {}
    initTheme();
    loadCustomOrDefaultTemplates();
    loadDailyTokenStats();
    renderTemplateSelector();
    initTimerWorker();
    await tryRestoreApiKeyFromChromeCredentialManager();
    await populateMicrophones();
    await checkCrashRecoveryAndLoadHistory();
    bindUIEvents();
    updateApiKeyStatusBadge();
    updateWhisperModeUI();
    checkWhisperCapabilitiesUI();
    updateStorageStatsUI();
    renderPendingExamFilesUI();
    updateDocumentTitle();

    try {
      await window.ScribeDB.autoCleanupOldAudio(30, 15); // 15 dias para "Evoluído no PEC" e 30 dias para os demais
      await refreshQueueSidebar();
    } catch (_) {}

    // Verifica limpeza automática de 15 e 30 dias a cada hora caso a aba fique aberta
    setInterval(async () => {
      try {
        const removed = await window.ScribeDB.autoCleanupOldAudio(30, 15);
        if (removed > 0) await refreshQueueSidebar();
      } catch (_) {}
    }, 3600 * 1000);

    // Reenvio automático das consultas que falharam por instabilidade do Google (503 / limite / timeout):
    // não precisa mais clicar em "Processar Agora" nos dias de muito movimento.
    setInterval(() => { autoRetryTransientErrors(); }, 60 * 1000);
  });

  // --- MODO ESCURO (DARK MODE) SELECIONÁVEL PELO USUÁRIO ---
  function initTheme() {
    const saved = localStorage.getItem('ubs_theme') || 'light';
    applyTheme(saved);
  }

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    document.documentElement.classList.toggle('dark-mode', isDark);
    if (document.body) {
      document.body.classList.toggle('dark-mode', isDark);
    }
    const btn = document.getElementById('btnToggleDarkMode');
    if (btn) {
      const sunSvg = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>';
      const moonSvg = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
      btn.innerHTML = isDark ? `${sunSvg}<span>Claro</span>` : `${moonSvg}<span>Escuro</span>`;
      btn.title = isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro';
    }
  }

  window.__toggleDarkMode = function() {
    const isDark = !document.documentElement.classList.contains('dark-mode');
    const nextTheme = isDark ? 'dark' : 'light';
    try {
      localStorage.setItem('ubs_theme', nextTheme);
    } catch (_) {}
    applyTheme(nextTheme);
    showToast(isDark ? 'Tema escuro ativado' : 'Tema claro ativado');
  };

  function stripLgbtSectionNumbers(txt) {
    if (!txt || typeof txt !== 'string') return txt;
    return txt.replace(/^(\s*)\d{1,2}\.\s*(IDENTIFICA[ÇC][ÃA]O\s+E\s+ORIGEM|DOCUMENTA[ÇC][ÃA]O\s+E\s+CONSENTIMENTO|HIST[ÓO]RICO\s+CL[ÍI]NICO\s+E\s+COMORBIDADES|SUBJETIVO|TERAPIA\s+HORMONAL\s+DE\s+AFIRMA[ÇC][ÃA]O\s+DE\s+G[ÊE]NERO|OBJETIVO(?:\s*\(EXAME\s+F[ÍI]SICO\))?|RASTREAMENTOS|SOROLOGIAS\s+E\s+INFECTOLOGIA|AVALIA[ÇC][ÃA]O\s+E\s+CRIT[ÉE]RIOS|CONDUTA)\b/gim, '$1$2');
  }

  function loadCustomOrDefaultTemplates() {
    state.templates = JSON.parse(JSON.stringify(window.DEFAULT_TEMPLATES));
    const savedV12 = localStorage.getItem('ubs_custom_templates_v12');
    if (savedV12) {
      try {
        const parsed = JSON.parse(savedV12);
        let migratedLgbt = false;
        for (const [id, tpl] of Object.entries(parsed || {})) {
          if (!tpl || !tpl.isCustomEdited || !state.templates[id]) continue;
          let txt = tpl.templateText;
          if ((id === 'lgbt_primeira' || id === 'lgbt_seguimento') && typeof txt === 'string') {
            const cleaned = stripLgbtSectionNumbers(txt);
            if (cleaned !== txt) {
              txt = cleaned;
              migratedLgbt = true;
            }
          }
          state.templates[id] = { ...state.templates[id], ...tpl, templateText: txt, isCustomEdited: true };
        }
        if (migratedLgbt) {
          saveTemplatesToLocal();
        }
      } catch (_) {}
    }
  }

  function saveTemplatesToLocal() {
    const customOnly = {};
    for (const [id, tpl] of Object.entries(state.templates || {})) {
      if (tpl && tpl.isCustomEdited) {
        customOnly[id] = tpl;
      }
    }
    safeLocalStorageSet('ubs_custom_templates_v12', JSON.stringify(customOnly));
  }

  // Limites diários oficiais por Chave API no Google AI Studio (Modelos Multimodais de Áudio)
  const MODEL_QUOTA_CATALOG = [
    { id: 'gemini-4-hydrogen',     label: '💎 Gemini 4 Hydrogen',     dailyLimit: 20,  rpmLimit: 10 },
    { id: 'gemini-3.8-flash',      label: '💎 Gemini 3.8 Flash',      dailyLimit: 20,  rpmLimit: 10 },
    { id: 'gemini-3.6-flash',      label: '💎 Gemini 3.6 Flash',      dailyLimit: 20,  rpmLimit: 10 },
    { id: 'gemini-3-flash',        label: '💎 Gemini 3 Flash',        dailyLimit: 20,  rpmLimit: 10 },
    { id: 'gemini-2.5-flash',      label: '💎 Gemini 2.5 Flash',      dailyLimit: 20,  rpmLimit: 10 },
    { id: 'gemini-3.5-flash-lite', label: '⚡ Gemini 3.5 Flash Lite', dailyLimit: 500, rpmLimit: 15 },
    { id: 'gemini-3.1-flash-lite', label: '⚡ Gemini 3.1 Flash Lite', dailyLimit: 500, rpmLimit: 15 },
    { id: 'gemini-2.5-flash-lite', label: '⚡ Gemini 2.5 Flash Lite', dailyLimit: 20,  rpmLimit: 10 }
  ];

  function normalizeModelForQuota(modelName) {
    const clean = String(modelName || '').replace(/^models\//, '').trim();
    if (clean === 'gemini-3-flash-preview') return 'gemini-3-flash';
    if (/^gemini-4(?:\.\d+)?-hydrogen(?:-(?:preview|exp))?$/i.test(clean)) return 'gemini-4-hydrogen';
    return clean;
  }

  function getModelDailyLimit(modelName) {
    const norm = normalizeModelForQuota(modelName);
    const found = MODEL_QUOTA_CATALOG.find(m => m.id === norm);
    if (found) return found.dailyLimit;
    if (norm.includes('2.5-flash-lite')) return 20;
    if (isHighQuotaLiteModel(norm)) return 500;
    if (norm.includes('gemma')) return 14400;
    return 20;
  }

  function getTodayKey() {
    return 'ubs_tokens_' + getPacificQuotaDateString();
  }

  function getTodayPerKeyQuotaStorageKey() {
    return 'ubs_per_key_quota_' + getPacificQuotaDateString();
  }

  function loadTodayPerKeyQuotaMap() {
    try {
      const raw = localStorage.getItem(getTodayPerKeyQuotaStorageKey());
      return raw ? JSON.parse(raw) : {};
    } catch (_) {
      return {};
    }
  }

  function saveTodayPerKeyQuotaMap(mapObj) {
    try {
      localStorage.setItem(getTodayPerKeyQuotaStorageKey(), JSON.stringify(mapObj || {}));
    } catch (_) {}
  }

  function recordKeyModelUsage(apiKey, modelName, tokensUsed = 0) {
    const keyHash = getKeyShortHash(apiKey);
    const normModel = normalizeModelForQuota(modelName);
    const map = loadTodayPerKeyQuotaMap();
    if (!map[keyHash]) {
      map[keyHash] = { totalRequests: 0, totalTokens: 0, lastModel: '', updatedAt: 0, byModel: {} };
    }
    if (!map[keyHash].byModel[normModel]) {
      map[keyHash].byModel[normModel] = { requests: 0, tokens: 0 };
    }
    map[keyHash].totalRequests += 1;
    map[keyHash].totalTokens += (tokensUsed || 0);
    map[keyHash].lastModel = normModel;
    map[keyHash].updatedAt = Date.now();
    map[keyHash].byModel[normModel].requests += 1;
    map[keyHash].byModel[normModel].tokens += (tokensUsed || 0);
    saveTodayPerKeyQuotaMap(map);
    safeLocalStorageSet('ubs_last_active_pair', JSON.stringify({ keyHash, model: normModel, at: Date.now() }));
  }

  function loadDailyTokenStats() {
    try {
      const raw = localStorage.getItem(getTodayKey());
      if (raw) {
        const data = JSON.parse(raw);
        state.dailyTokensUsed = data.tokens || 0;
        state.dailyConsultationsProcessed = data.count || 0;
      }
    } catch (_) {}
    updateTokenMonitorUI();
  }

  function addDailyTokenUsage(tokensAdded) {
    state.dailyTokensUsed += (tokensAdded || 0);
    state.dailyConsultationsProcessed += 1;
    state.recentApiCallsTimestamps.push(Date.now());
    safeLocalStorageSet(getTodayKey(), JSON.stringify({
      tokens: state.dailyTokensUsed,
      count: state.dailyConsultationsProcessed
    }));
    updateTokenMonitorUI();
    renderApiKeysQuotaDashboard();
  }

  function formatModelName(model) {
    if (!model) return '';
    const clean = String(model).replace(/^models\//, '');
    if (clean.includes('3-flash-live')) return 'Gemini 3 Flash Live (Ilimitado)';
    if (clean.includes('3.8-live')) return 'Gemini 3.8 Live (Ilimitado)';
    if (clean.includes('native-audio-dialog')) return 'Gemini 2.5 Native Audio (Ilimitado)';
    if (clean.includes('transcribe-live')) return 'Gemini 3.5 Transcribe Live (Ilimitado)';
    if (clean.includes('3.5-transcribe')) return 'Gemini 3.5 Transcribe';
    if (clean.includes('antigravity')) return 'Antigravity Managed Agent';
    if (clean.includes('hydrogen')) return 'Gemini 4 Hydrogen';
    if (clean.includes('3.8-flash')) return 'Gemini 3.8 Flash';
    if (clean.includes('3.6-flash')) return 'Gemini 3.6 Flash';
    if (clean.includes('2.5-flash') && !clean.includes('lite')) return 'Gemini 2.5 Flash';
    if (clean.includes('3-flash')) return 'Gemini 3 Flash';
    if (clean.includes('gemma')) return 'Gemma 4';
    if (clean.includes('3.5-flash-lite')) return 'Gemini 3.5 Flash Lite';
    if (clean.includes('3.1-flash-lite')) return 'Gemini 3.1 Flash Lite';
    if (clean.includes('2.5-flash-lite')) return 'Gemini 2.5 Flash Lite';
    return clean;
  }

  function getAggregatedQuotaSummaryForTopbar(overrideModel) {
    const keys = getSavedApiKeysList();
    const pref = localStorage.getItem('ubs_preferred_model') || 'auto';
    const targetModel = normalizeModelForQuota(
      overrideModel
      || (pref !== 'auto' ? pref : '')
      || localStorage.getItem('ubs_working_model_' + getKeyShortHash(keys[0] || ''))
      || 'gemini-3.5-flash-lite'
    );
    const modelLimitPerKey = getModelDailyLimit(targetModel);
    const quotaMap = loadTodayPerKeyQuotaMap();

    if (keys.length === 0) {
      return {
        keysCount: 0,
        targetModel,
        totalLimit: modelLimitPerKey,
        totalUsed: 0,
        totalAvail: 0
      };
    }

    let totalLimit = 0;
    let totalUsed = 0;
    let totalAvail = 0;

    for (const k of keys) {
      const kHash = getKeyShortHash(k);
      const exhausted = getExhaustedModelsForToday(k).map(normalizeModelForQuota);
      const disabled = getDisabledModelsForKey(k).map(normalizeModelForQuota);
      const usedOnKeyModel = quotaMap[kHash]?.byModel?.[targetModel]?.requests || 0;

      if (disabled.includes(targetModel)) {
        continue;
      }
      totalLimit += modelLimitPerKey;
      if (exhausted.includes(targetModel)) {
        totalUsed += modelLimitPerKey;
      } else {
        const cappedUsed = Math.min(modelLimitPerKey, usedOnKeyModel);
        totalUsed += cappedUsed;
        totalAvail += Math.max(0, modelLimitPerKey - cappedUsed);
      }
    }

    // Se o modelo atual atingiu o limite (ex: 20/20) mas ainda há cotas abundantes no Gemini 3.5 Flash Lite (500/dia):
    if (totalAvail === 0 && targetModel !== 'gemini-3.5-flash-lite') {
      const fallbackModel = 'gemini-3.5-flash-lite';
      const fallbackLimit = getModelDailyLimit(fallbackModel);
      let fbAvail = 0;
      let fbUsed = 0;
      for (const k of keys) {
        const kHash = getKeyShortHash(k);
        const exhausted = getExhaustedModelsForToday(k).map(normalizeModelForQuota);
        const used = quotaMap[kHash]?.byModel?.[fallbackModel]?.requests || 0;
        if (!exhausted.includes(fallbackModel)) {
          const cap = Math.min(fallbackLimit, used);
          fbUsed += cap;
          fbAvail += Math.max(0, fallbackLimit - cap);
        }
      }
      if (fbAvail > 0) {
        return {
          keysCount: keys.length,
          targetModel: fallbackModel,
          totalLimit: fallbackLimit * keys.length,
          totalUsed: fbUsed,
          totalAvail: fbAvail,
          isFallbackActive: true
        };
      }
    }

    return {
      keysCount: keys.length,
      targetModel,
      totalLimit,
      totalUsed,
      totalAvail
    };
  }

  function updateTokenMonitorUI(modelUsed) {
    const now = Date.now();
    state.recentApiCallsTimestamps = (state.recentApiCallsTimestamps || []).filter(ts => now - ts < 60000);
    const rpmLastMinute = state.recentApiCallsTimestamps.length;
    const summary = getAggregatedQuotaSummaryForTopbar(modelUsed);
    const modelShort = formatModelName(summary.targetModel).replace(/^Gemini\s+/i, '');
    const keyLabel = summary.keysCount > 1 ? `${summary.keysCount} Chaves` : '1 Chave';

    const elDaily = document.getElementById('dailyTokenCounter');
    if (elDaily) {
      const dot = (cls) => `<span class="status-dot ${cls}" style="margin-right: 4px;"></span>`;
      if (summary.keysCount === 0) {
        elDaily.innerHTML = `${dot('is-error')}Configurar API`;
        elDaily.style.color = 'var(--danger)';
      } else if (rpmLastMinute >= 12) {
        elDaily.innerHTML = `${dot('is-warn')}Fila rápida · ${summary.totalUsed}/${summary.totalLimit}`;
        elDaily.style.color = 'var(--warning)';
      } else if (summary.isFallbackActive) {
        elDaily.innerHTML = `${dot('is-ready')}${keyLabel} · ${summary.totalAvail}/${summary.totalLimit} disp. (${modelShort})`;
        elDaily.style.color = 'var(--success)';
      } else if (summary.totalAvail === 0 && summary.totalLimit > 0) {
        elDaily.innerHTML = `${dot('is-warn')}${modelShort}: ${summary.totalUsed}/${summary.totalLimit} (alterna auto)`;
        elDaily.style.color = 'var(--warning)';
      } else {
        elDaily.innerHTML = `${dot('is-ready')}${keyLabel} · ${summary.totalAvail}/${summary.totalLimit} disp. (${modelShort})`;
        elDaily.style.color = 'var(--text-main)';
      }
    }
  }

  function initTimerWorker() {
    const workerCode = `
      let interval = null;
      self.onmessage = function(e) {
        if (e.data === 'start') {
          if (interval) clearInterval(interval);
          interval = setInterval(() => self.postMessage('tick'), 1000);
        } else if (e.data === 'stop') {
          if (interval) clearInterval(interval);
          interval = null;
        }
      };
    `;
    const blob = new Blob([workerCode], { type: 'application/javascript' });
    state.timerWorker = new Worker(URL.createObjectURL(blob));
    state.timerWorker.onmessage = () => {
      if (state.isRecording && !state.isPaused) {
        state.recordingSeconds++;
        updateRecordingTimerUI();
        updateTokenMonitorUI();
        updateDocumentTitle();
      }
    };
  }

  let faviconCanvas = null;
  let lastFaviconKey = '';

  function updateDynamicFavicon(mode, percent = 0) {
    const key = `${mode}_${Math.round(percent / 5) * 5}`;
    if (key === lastFaviconKey) return;
    lastFaviconKey = key;

    try {
      if (!faviconCanvas) {
        faviconCanvas = document.createElement('canvas');
        faviconCanvas.width = 64;
        faviconCanvas.height = 64;
      }
      const ctx = faviconCanvas.getContext('2d');
      ctx.clearRect(0, 0, 64, 64);

      if (mode === 'recording') {
        // Discreto: mantém cruz médica clínica verde-petróleo sem sinal visual vermelho na aba
        ctx.fillStyle = '#0f766e';
        ctx.beginPath();
        ctx.arc(32, 32, 29, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(28, 16, 8, 32);
        ctx.fillRect(16, 28, 32, 8);
      } else if (mode === 'paused') {
        // Círculo neutro com barras de pausa
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.arc(32, 32, 29, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(21, 18, 8, 28);
        ctx.fillRect(35, 18, 8, 28);
      } else if (mode === 'transcribing') {
        // Círculo clínico discreto com arco de progresso
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(32, 32, 29, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(32, 32, 24, 0, Math.PI * 2);
        ctx.stroke();

        const pct = Math.min(100, Math.max(5, percent));
        const endAngle = -Math.PI / 2 + (Math.PI * 2 * (pct / 100));
        ctx.strokeStyle = '#14b8a6';
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(32, 32, 24, -Math.PI / 2, endAngle);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${Math.round(pct)}`, 32, 33);
      } else {
        // Pronto: cruz clínica discreta
        ctx.fillStyle = '#0f766e';
        ctx.beginPath();
        ctx.arc(32, 32, 29, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(28, 17, 8, 30);
        ctx.fillRect(17, 28, 30, 8);
      }

      let link = document.getElementById('dynamicFavicon') || document.querySelector("link[rel*='icon']");
      if (!link) {
        link = document.createElement('link');
        link.id = 'dynamicFavicon';
        link.rel = 'icon';
        link.type = 'image/png';
        document.head.appendChild(link);
      }
      link.href = faviconCanvas.toDataURL('image/png');
    } catch (_) {}
  }

  function updateDocumentTitle() {
    if (state.isRecording) {
      const mm = String(Math.floor(state.recordingSeconds / 60)).padStart(2, '0');
      const ss = String(state.recordingSeconds % 60).padStart(2, '0');
      if (state.isPaused) {
        document.title = `Prontuário APS • Em pausa (${mm}:${ss})`;
        updateDynamicFavicon('paused');
      } else {
        document.title = `Prontuário APS • Atendimento (${mm}:${ss})`;
        updateDynamicFavicon('recording');
      }
    } else if (state.queueRunning && state.activeProcessingProgress) {
      const pct = Math.min(100, Math.max(0, Math.round(state.activeProcessingProgress.percent || 0)));
      document.title = `Prontuário APS • Processando (${pct}%)`;
      updateDynamicFavicon('transcribing', pct);
    } else if (state.queueRunning) {
      document.title = `Prontuário APS • Processando`;
      updateDynamicFavicon('transcribing', 15);
    } else {
      document.title = `Prontuário APS`;
      updateDynamicFavicon('ready');
    }
  }

  async function requestWakeLock() {
    if ('wakeLock' in navigator) {
      try {
        state.wakeLock = await navigator.wakeLock.request('screen');
      } catch (_) {}
    }
  }

  function releaseWakeLock() {
    if (state.wakeLock) {
      try { state.wakeLock.release(); } catch (_) {}
      state.wakeLock = null;
    }
  }

  async function populateMicrophones() {
    const select = document.getElementById('micSelect');
    if (!select || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter(d => d.kind === 'audioinput');
      select.innerHTML = '<option value="">🎤 Microfone Padrão</option>';
      mics.forEach((m, idx) => {
        const opt = document.createElement('option');
        opt.value = m.deviceId;
        opt.textContent = m.label || `Microfone ${idx + 1}`;
        if (m.deviceId === state.selectedMicDeviceId) opt.selected = true;
        select.appendChild(opt);
      });
    } catch (_) {}
  }

  function getClinicalIconSvg(templateId) {
    const wrap = (inner) => `<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
    switch (templateId) {
      case 'prenatal':
        return wrap('<circle cx="11" cy="4.2" r="2.1"/><path d="M9 21.5v-4.5H7.5c0-3 .5-6.5 1.8-8.3.6-.8 1.5-1.2 2.4-1.2 1.2 0 2.1.7 2.5 1.9l.4 1.1c2 .8 3.1 2.4 2.9 4.4-.2 1.5-1.1 2.6-2.5 3.1v3.5"/><path d="M12.2 21.5v-3.5"/><path d="M11 11.2c1 .8 2.2 1.3 3.4 1.4"/>');
      case 'puericultura':
        return wrap('<circle cx="9.2" cy="12.2" r="0.85" fill="currentColor" stroke="none"/><circle cx="14.8" cy="12.2" r="0.85" fill="currentColor" stroke="none"/><path d="M10 16c.5.3 1.2.5 2 .5s1.5-.2 2-.5"/><path d="M19 6.3a9 9 0 0 1 1.8 3.9 2 2 0 0 1 0 3.6 9 9 0 0 1-17.6 0 2 2 0 0 1 0-3.6A9 9 0 0 1 12 3c2 0 3.5 1.1 3.5 2.5s-.9 2.5-2 2.5c-.8 0-1.5-.4-1.5-1"/>');
      case 'visita_domiciliar':
        return wrap('<path d="m3 10.5 9-7.5 9 7.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M12 11v6M9 14h6"/>');
      case 'interconsulta':
        return wrap('<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>');
      case 'telessaude':
        return wrap('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/><path d="M14.05 2a9 9 0 0 1 8 7.94"/><path d="M14.05 6A5 5 0 0 1 18 10"/>');
      case 'lgbt_primeira':
        return wrap('<g stroke="none"><path fill="#5BCEFA" d="M4,4.5 H20 A2,2 0 0 1 22,6.5 V7.6 H2 V6.5 A2,2 0 0 1 4,4.5 Z"/><rect fill="#F5A9B8" x="2" y="7.5" width="20" height="3.1"/><rect fill="#FFFFFF" x="2" y="10.5" width="20" height="3.1"/><rect fill="#F5A9B8" x="2" y="13.5" width="20" height="3.1"/><path fill="#5BCEFA" d="M2,16.5 H22 V17.5 A2,2 0 0 1 20,19.5 H4 A2,2 0 0 1 2,17.5 Z"/></g><rect x="2" y="4.5" width="20" height="15" rx="2" fill="none" stroke="rgba(128,128,128,0.35)" stroke-width="1"/>');
      case 'lgbt_seguimento':
        return wrap('<g stroke="none"><path fill="#E53935" d="M4,4.5 H20 A2,2 0 0 1 22,6.5 V7.1 H2 V6.5 A2,2 0 0 1 4,4.5 Z"/><rect fill="#FB8C00" x="2" y="7" width="20" height="2.6"/><rect fill="#FDD835" x="2" y="9.5" width="20" height="2.6"/><rect fill="#43A047" x="2" y="12" width="20" height="2.6"/><rect fill="#1E88E5" x="2" y="14.5" width="20" height="2.6"/><path fill="#8E24AA" d="M2,17 H22 V17.5 A2,2 0 0 1 20,19.5 H4 A2,2 0 0 1 2,17.5 Z"/></g><rect x="2" y="4.5" width="20" height="15" rx="2" fill="none" stroke="rgba(128,128,128,0.35)" stroke-width="1"/>');
      case 'ditado_tecnico':
        return wrap('<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M10.4 12.6a1.5 1.5 0 1 1 2.1 2.1L9.5 17.7l-2.8.8.8-2.8 2.9-3.1Z"/>');
      default:
        return wrap('<path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/>');
    }
  }

  function renderTemplateSelector() {
    const container = document.getElementById('templateGrid');
    const promptHeader = document.getElementById('templatePromptHeader');
    const compactBar = document.getElementById('selectedTemplateCompactBar');
    const btnChange = document.getElementById('btnChangeTemplateModel');
    if (!container) return;

    const activeTpl = state.templates[state.selectedTemplateId] || Object.values(state.templates)[0];

    // Se o modelo selecionado for Pré-Natal, o sexo do paciente é sempre Feminino (F)
    if (state.selectedTemplateId === 'prenatal') {
      const sexSelect = document.getElementById('patientSexSelect');
      if (sexSelect && sexSelect.value !== 'F') {
        sexSelect.value = 'F';
      }
    }

    // Se o médico já selecionou o tipo de consulta ou já está gravando, esconde os outros tipos e o título inicial
    if (state.templateLocked || state.isRecording) {
      if (promptHeader) promptHeader.style.display = 'none';
      container.style.display = 'none';
      if (compactBar && activeTpl) {
        compactBar.style.display = 'flex';
        const iconEl = document.getElementById('compactTplIcon');
        const nameEl = document.getElementById('compactTplName');
        const subEl = document.getElementById('compactTplSub');
        if (iconEl) iconEl.innerHTML = getClinicalIconSvg(activeTpl.id);
        if (nameEl) nameEl.textContent = activeTpl.name;
        if (subEl) subEl.textContent = state.isRecording ? 'Atendimento em andamento' : (activeTpl.badge || 'Modalidade selecionada');
      }
      if (btnChange) {
        btnChange.style.display = state.isRecording ? 'none' : 'inline-flex';
      }
      togglePuericulturaZScorePanel();
      return;
    }

    if (promptHeader) promptHeader.style.display = 'block';
    if (compactBar) compactBar.style.display = 'none';
    container.style.display = 'grid';
    container.innerHTML = '';

    Object.values(state.templates).forEach(tpl => {
      const isSelected = tpl.id === state.selectedTemplateId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `template-card ${isSelected ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="tpl-left">
          <div class="tpl-icon-box">${getClinicalIconSvg(tpl.id)}</div>
          <div>
            <div class="tpl-name">${escapeHtml(tpl.name)}</div>
            <div class="tpl-sub">${escapeHtml(tpl.badge || 'APS')}</div>
          </div>
        </div>
        <span class="tpl-arrow">›</span>
      `;
      btn.addEventListener('click', () => {
        state.selectedTemplateId = tpl.id;
        state.templateLocked = true;
        if (tpl.id === 'prenatal') {
          const sexSelect = document.getElementById('patientSexSelect');
          if (sexSelect) sexSelect.value = 'F';
        }
        renderTemplateSelector();
        togglePuericulturaZScorePanel();
        showToast(`Formato selecionado: ${tpl.name}`);
      });
      container.appendChild(btn);
    });
    togglePuericulturaZScorePanel();
  }

  function getSelectedSoapSubtypeHeader(returnNullWhenUnset = false) {
    if (state.selectedTemplateId === 'interconsulta') {
      const selectedInter = document.querySelector('input[name="interconsultaSubtype"]:checked');
      return selectedInter && selectedInter.value === 'resumida' ? 'resumida' : 'completa';
    }
    const selectedRadio = document.querySelector('input[name="soapVisitSubtype"]:checked');
    if (!selectedRadio) {
      return returnNullWhenUnset ? null : ''; // Desmarcado por padrão = Sem título ## (ou null p/ preservar 1ª parte na continuação)
    }
    const mode = selectedRadio.value;
    if (mode === 'NENHUM' || mode === 'NONE' || !mode) {
      return '';
    }
    if (mode === 'CONSULTA AGENDADA - 0800' || mode === 'CONSULTA AGENDADA') {
      return '## CONSULTA AGENDADA - 0800 ##';
    }
    if (mode === 'RETORNO MÉDICO') {
      return '## RETORNO MÉDICO ##';
    }
    if (mode === 'DEMANDA ESPONTÂNEA') {
      return '## DEMANDA ESPONTÂNEA ##';
    }
    return '';
  }

  function getFormattedVdVisitDate() {
    const vdDateEl = document.getElementById('vdVisitDateInput');
    const raw = vdDateEl ? vdDateEl.value.trim() : '';
    if (!raw) return '';
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    return raw;
  }

  function getPosteriorRecordFormState() {
    const chk = document.getElementById('chkPosteriorRecord');
    const dateEl = document.getElementById('posteriorDateInput');
    const timeEl = document.getElementById('posteriorTimeInput');
    const isPosteriorRecord = Boolean(chk && chk.checked);
    let posteriorDateStr = '';
    const raw = dateEl ? dateEl.value.trim() : '';
    if (raw) {
      const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      posteriorDateStr = m ? `${m[3]}/${m[2]}/${m[1]}` : raw;
    }
    let posteriorTimeStr = '';
    const rawTime = timeEl ? timeEl.value.trim() : '';
    if (rawTime) {
      const tm = rawTime.match(/^(\d{1,2}):(\d{2})/);
      posteriorTimeStr = tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : rawTime;
    }
    return { isPosteriorRecord, posteriorDateStr, posteriorTimeStr };
  }

  function resetPosteriorFormInputs() {
    const chk = document.getElementById('chkPosteriorRecord');
    const dateEl = document.getElementById('posteriorDateInput');
    const timeEl = document.getElementById('posteriorTimeInput');
    if (chk) chk.checked = false;
    if (dateEl) {
      dateEl.value = '';
      dateEl.style.display = 'none';
    }
    if (timeEl) {
      timeEl.value = '';
      timeEl.style.display = 'none';
    }
  }

  // Decisão do médico sobre "Registro posterior" para este atendimento:
  // true  -> marcado (folha ou modal) => SEMPRE coloca a tag
  // 'off' -> desmarcado explicitamente no modal => NUNCA coloca (nem se a IA/transcrição sugerir)
  // false -> não marcado => só coloca se o médico DITAR literalmente "registro posterior"
  function getPosteriorFlagForConsult(c) {
    if (!c) return false;
    if (c.isPosteriorRecord) return true;
    if (c.posteriorRecordMode === 'off') return 'off';
    return false;
  }

  function evolutionHeaderHasPosterior(text) {
    const t = String(text || '');
    const subjIdx = t.search(/(?:^|\n)[ \t]*(?:\d+[\.\-\)]\s*)?SUBJETIVO\b/i);
    const head = subjIdx >= 0 ? t.slice(0, subjIdx) : t.slice(0, 400);
    return /^[ \t]*##[^\n]*REGISTRO\s+POSTERIOR/im.test(head);
  }

  // Normaliza deterministicamente o "REGISTRO POSTERIOR" nos títulos "## ... ##" do topo da evolução:
  // remove QUALQUER tag colocada pela IA (duplicadas, malformadas, linha extra "## REGISTRO POSTERIOR DE ATENDIMENTO ##")
  // e, somente se isOn, recoloca UMA única vez no título principal.
  function applyPosteriorHeaderToEvolution(txt, isOn, dateStr = '', timeStr = '') {
    const text = String(txt || '');
    if (!text.trim()) return text;
    const POSTERIOR_JUSTIFICATION = 'Registro posterior realizado devido ao alto volume de atendimentos na UBS.';
    const JUSTIF_LINE_RE = /^[ \t]*Registro\s+posterior\s+realizado\s+(?:devido\s+ao|por\s+conta\s+do)\s+alto\s+volume\s+de\s+atendimentos\s+na\s+UBS\.?[ \t]*\n?/gim;
    const subjIdx = text.search(/(?:^|\n)[ \t]*(?:\d+[\.\-\)]\s*)?SUBJETIVO\b/i);
    let cut = subjIdx;
    if (cut < 0) {
      const firstLines = text.match(/^(?:[^\n]*\n){0,4}/);
      cut = firstLines ? firstLines[0].length : 0;
    }
    let head = text.slice(0, cut).replace(JUSTIF_LINE_RE, '');
    const body = text.slice(cut).replace(/^\s*Registro\s+posterior\s+realizado\s+(?:devido\s+ao|por\s+conta\s+do)\s+alto\s+volume\s+de\s+atendimentos\s+na\s+UBS\.?[ \t]*\n*/i, '');
    const POST_RE = /\s*[-–—]?\s*REGISTRO\s+POSTERIOR(?:\s+DE\s+ATENDIMENTO)?(?:\s*\([^)\n]*\))?/gi;

    head = head.split('\n').map(line => {
      if (!/^[ \t]*##/.test(line)) return line;
      let inner = line.replace(/^[ \t]*##+[ \t]*/, '').replace(/[ \t]*##+[ \t]*$/, '');
      inner = inner.replace(POST_RE, '').replace(/^\s*[-–—]\s*|\s*[-–—]\s*$/g, '').trim();
      if (!inner) return null; // linha que era só "REGISTRO POSTERIOR ..." -> remove
      return `## ${inner} ##`;
    }).filter(l => l !== null).join('\n');
    head = head.replace(/^(?:[ \t]*\n)+/, '');

    if (isOn) {
      const cleanDate = String(dateStr || '').trim();
      const cleanTime = String(timeStr || '').trim();
      const dateTimeTag = (cleanDate && cleanTime)
        ? `${cleanDate} às ${cleanTime}`
        : (cleanDate || (cleanTime ? `às ${cleanTime}` : ''));
      const suffix = ` - REGISTRO POSTERIOR${dateTimeTag ? ` (${dateTimeTag})` : ''}`;
      if (/^[ \t]*##[^\n]*##[ \t]*$/m.test(head)) {
        head = head.replace(/^([ \t]*##[ \t]*)([^\n]*?)([ \t]*##[ \t]*)$/m, (f, a, inner) => `## ${inner.trim()}${suffix} ##\n${POSTERIOR_JUSTIFICATION}`);
        head = head.replace(new RegExp(`(${POSTERIOR_JUSTIFICATION.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&')})\\n(?![ \\t]*\\n)`, 'm'), '$1\n\n');
      } else {
        head = `## REGISTRO POSTERIOR DE ATENDIMENTO${dateTimeTag ? ` (${dateTimeTag})` : ''} ##\n${POSTERIOR_JUSTIFICATION}\n\n${head.replace(/^\n+/, '')}`;
      }
      if (head && !head.endsWith('\n\n') && body && !body.startsWith('\n')) {
        head = `${head.trimEnd()}\n\n`;
      }
    }
    return head + body;
  }

  function togglePuericulturaZScorePanel() {
    const soapPanel = document.getElementById('geralSoapSubtypeBox');
    const interPanel = document.getElementById('interconsultaSubtypeBox');
    const pueriPanel = document.getElementById('puericulturaZScoreBox');
    const pnPanel = document.getElementById('prenatalObjectiveBox');
    const vdPanel = document.getElementById('vdSpecificBox');
    const importExtText = document.getElementById('btnImportExternalAudioText');
    const dropZone = document.getElementById('whatsappDropZone');
    const isVd = state.selectedTemplateId === 'visita_domiciliar';
    if (soapPanel) {
      soapPanel.style.display = state.selectedTemplateId === 'geral' ? 'block' : 'none';
    }
    if (interPanel) {
      interPanel.style.display = state.selectedTemplateId === 'interconsulta' ? 'block' : 'none';
    }
    if (pueriPanel) {
      pueriPanel.style.display = state.selectedTemplateId === 'puericultura' ? 'block' : 'none';
    }
    if (pnPanel) {
      pnPanel.style.display = state.selectedTemplateId === 'prenatal' ? 'block' : 'none';
    }
    if (vdPanel) {
      vdPanel.style.display = isVd ? 'block' : 'none';
    }
    if (importExtText) {
      importExtText.textContent = isVd
        ? '📂 Importar Áudio da VD / WhatsApp'
        : '📂 Importar Áudio para Transcrição';
    }
    if (dropZone) {
      dropZone.textContent = isVd
        ? 'Arraste áudios de Visita Domiciliar ou PDFs para cá (ou pressione Ctrl+V)'
        : 'Arraste arquivos de áudio ou PDFs de exames para cá (ou pressione Ctrl+V)';
    }
  }

  // --- Gerenciamento Discreto de PDFs e Imagens de Exames Complementares ---
  function normalizeExamMimeType(file) {
    const raw = (file.type || '').toLowerCase();
    const ext = (file.name || '').toLowerCase().split('.').pop();
    if (raw === 'application/pdf' || ext === 'pdf') return 'application/pdf';
    if (raw.startsWith('image/')) return raw;
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    return 'application/pdf';
  }

  function addExamFilesToCurrentSession(fileList) {
    if (!fileList || fileList.length === 0) return;
    let added = 0;
    Array.from(fileList).forEach(file => {
      const mime = normalizeExamMimeType(file);
      state.pendingExamFiles.push({
        id: 'tmp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        name: file.name || `Exame_${state.pendingExamFiles.length + 1}.pdf`,
        mimeType: mime,
        size: file.size,
        blob: file
      });
      added++;
    });
    if (added > 0) {
      renderPendingExamFilesUI();
      updateTokenMonitorUI();
      showToast(`📎 ${added} laudo(s) anexado(s) para incluir na evolução.`);
    }
  }

  function renderPendingExamFilesUI() {
    const listEl = document.getElementById('pendingExamFilesList');
    const countEl = document.getElementById('examCountBadge');
    const btnNow = document.getElementById('btnTranscribeExamsNow');
    if (countEl) {
      countEl.textContent = state.pendingExamFiles.length > 0
        ? `${state.pendingExamFiles.length} anexo(s)`
        : '0';
    }
    if (btnNow) {
      btnNow.style.display = state.pendingExamFiles.length > 0 ? 'inline-flex' : 'none';
    }
    if (!listEl) return;
    if (state.pendingExamFiles.length === 0) {
      listEl.style.display = 'none';
      listEl.innerHTML = '';
      return;
    }
    listEl.style.display = 'flex';
    listEl.innerHTML = '';
    state.pendingExamFiles.forEach(item => {
      const chip = document.createElement('div');
      chip.className = 'exam-chip';
      const kb = Math.max(1, Math.round(item.size / 1024));
      chip.innerHTML = `
        <span>📄 ${escapeHtml(item.name.slice(0, 26))} (${kb} KB)</span>
        <button type="button" class="exam-chip-del" title="Remover anexo">✕</button>
      `;
      chip.querySelector('.exam-chip-del').addEventListener('click', () => {
        state.pendingExamFiles = state.pendingExamFiles.filter(f => f.id !== item.id);
        renderPendingExamFilesUI();
        updateTokenMonitorUI();
      });
      listEl.appendChild(chip);
    });
  }

  // Transcreve os PDFs/imagens anexados IMEDIATAMENTE durante a consulta (sem precisar finalizar a gravação!)
  function updateQuickNotesExamBadge() {
    const quickNotesInput = document.getElementById('quickNotesInput');
    const badge = document.getElementById('quickNotesExamBadge');
    const btnFormat = document.getElementById('btnFormatNotesExamNow');
    const raw = quickNotesInput ? quickNotesInput.value : '';
    const detected = window.detectExamsInText ? window.detectExamsInText(raw) : { hasLab: false, hasImaging: false, hasAny: false, hasHgtControl: false, hasPaControl: false };

    if (!badge || !btnFormat) return;
    if (!detected.hasAny && !detected.hasHgtControl && !detected.hasPaControl) {
      badge.style.display = 'none';
      btnFormat.style.display = 'none';
      return;
    }

    badge.style.display = 'inline-flex';
    btnFormat.style.display = detected.hasAny ? 'inline-flex' : 'none';
    const homeControlsLabel = [
      detected.hasHgtControl ? 'HGT' : '',
      detected.hasPaControl ? 'PA' : ''
    ].filter(Boolean).join(' + ');

    if (detected.hasLab && detected.hasImaging) {
      badge.textContent = `🧪🖥️ Exames Laboratorial + Imagem${homeControlsLabel ? ` + Controle de ${homeControlsLabel}` : ''} detectados`;
      badge.style.background = '#f0fdf4';
      badge.style.color = '#166534';
      badge.style.borderColor = '#86efac';
    } else if (detected.hasLab) {
      badge.textContent = `🧪 Exame Laboratorial${homeControlsLabel ? ` + Controle de ${homeControlsLabel}` : ''} detectado`;
      badge.style.background = '#e0f2fe';
      badge.style.color = '#0369a1';
      badge.style.borderColor = '#7dd3fc';
    } else if (detected.hasImaging) {
      badge.textContent = `🖥️ Exame de Imagem${homeControlsLabel ? ` + Controle de ${homeControlsLabel}` : ''} detectado`;
      badge.style.background = '#f3e8ff';
      badge.style.color = '#6b21a8';
      badge.style.borderColor = '#d8b4fe';
    } else {
      badge.textContent = `📊 Controle de ${homeControlsLabel} detectado (será importado p/ SUBJETIVO)`;
      badge.style.background = '#fefce8';
      badge.style.color = '#854d0e';
      badge.style.borderColor = '#fde047';
    }
  }

  function getCurrentPatientAgeAndSex() {
    const ageInput = document.getElementById('patientAgeInput');
    const sexSelect = document.getElementById('patientSexSelect');
    const rawAge = ageInput ? parseInt(ageInput.value, 10) : NaN;
    const age = (!isNaN(rawAge) && rawAge >= 1 && rawAge <= 125) ? String(rawAge) : '';
    let rawSex = sexSelect ? sexSelect.value.trim().toUpperCase() : '';
    // No Pré-Natal o sexo é obrigatoriamente Feminino (F)
    if (state.selectedTemplateId === 'prenatal') {
      rawSex = 'F';
      if (sexSelect && sexSelect.value !== 'F') {
        sexSelect.value = 'F';
      }
    }
    const sex = (rawSex === 'M' || rawSex === 'F') ? rawSex : '';
    return { age, sex };
  }

  function renderLiveExamCalculatedSummaryBanner(calculations) {
    const summaryEl = document.getElementById('liveExamCalculatedSummary');
    if (!summaryEl) return;
    if (!Array.isArray(calculations) || calculations.length === 0) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
      return;
    }

    const badges = [];
    for (const item of calculations) {
      if (item.type === 'ckdepi') {
        const isReduced = item.egfr < 60;
        const bg = isReduced ? '#fef3c7' : '#dcfce7';
        const border = isReduced ? '#f59e0b' : '#22c55e';
        const color = isReduced ? '#92400e' : '#166534';
        badges.push(
          `<span style="display:inline-flex;align-items:center;gap:5px;background:${bg};color:${color};border:1px solid ${border};padding:3px 9px;border-radius:99px;font-weight:700;">` +
          `🧮 TFG CKD-EPI: ${item.egfr} mL/min/1,73m² — Classificação ${item.stageCode} (${item.stageDesc}) • [Creat ${item.scr} | ${item.age}a, ${item.sex}]` +
          `</span>`
        );
      } else if (item.type === 'ckdepi_missing') {
        const missingParts = [];
        if (item.missingAge) missingParts.push('idade');
        if (item.missingSex) missingParts.push('sexo');
        badges.push(
          `<span style="display:inline-flex;align-items:center;gap:5px;background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;padding:3px 9px;border-radius:99px;font-weight:600;">` +
          `ℹ️ Creat ${item.scr} detectada — TFG CKD-EPI não calculada por falta de confirmação de ${missingParts.join(' e ')} (preencha no topo se desejar calcular)` +
          `</span>`
        );
      } else if (item.type === 'ist') {
        badges.push(
          `<span style="display:inline-flex;align-items:center;gap:5px;background:#e0f2fe;color:#0369a1;border:1px solid #7dd3fc;padding:3px 9px;border-radius:99px;font-weight:700;">` +
          `🩸 Índice de Saturação de Transferrina: IST ${item.istFormatted} (calculado)` +
          `</span>`
        );
      }
    }

    if (badges.length === 0) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
      return;
    }

    summaryEl.style.display = 'flex';
    summaryEl.style.flexWrap = 'wrap';
    summaryEl.style.gap = '6px';
    summaryEl.innerHTML = badges.join('');
  }

  function refreshLiveExamCalculationsFromInputs() {
    if (!state.rawPreTranscribedExamsText) return;
    const liveBox = document.getElementById('liveExamTranscriptionBox');
    const liveEditor = document.getElementById('liveExamTranscriptionEditor');
    if (!liveBox || liveBox.style.display === 'none' || !liveEditor) return;
    const { age, sex } = getCurrentPatientAgeAndSex();
    const { formattedText, calculations } = formatAllExamLinesWithCalculations(state.rawPreTranscribedExamsText, age, sex);
    state.preTranscribedExamsText = formattedText;
    liveEditor.value = formattedText;
    renderLiveExamCalculatedSummaryBanner(calculations);
  }

  // Controle de isolamento entre atendimentos: evita que uma transcrição de exame demorada do Paciente A
  // escreva nos campos ou no registro do Paciente B após o médico limpar ou avançar para o próximo paciente!
  let consultationFormEpoch = 0;

  async function transcribePendingExamsNow() {
    const reqEpoch = consultationFormEpoch;
    const reqRecordingConsultId = state.recordingConsultationId || null;
    const quickNotesVal = document.getElementById('quickNotesInput')?.value.trim() || '';
    const hasAttachedFiles = state.pendingExamFiles && state.pendingExamFiles.length > 0;
    if (!hasAttachedFiles && !quickNotesVal) {
      showToast('📎 Anexe um PDF/foto de exame ou cole o exame nas Anotações Rápidas primeiro.');
      return;
    }
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      openApiKeyModal();
      return;
    }

    const btnNow = document.getElementById('btnTranscribeExamsNow');
    const btnNotesNow = document.getElementById('btnFormatNotesExamNow');
    const liveBox = document.getElementById('liveExamTranscriptionBox');
    const liveEditor = document.getElementById('liveExamTranscriptionEditor');
    const summaryEl = document.getElementById('liveExamCalculatedSummary');

    if (liveBox) liveBox.style.display = 'block';
    if (summaryEl) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
    }
    if (liveEditor) liveEditor.value = '⏳ [10%] Lendo e formatando os exames no padrão Laboratorial (- LABS ... | ...) / Imagem (- EXAME: texto corrido)...';
    if (btnNow) {
      btnNow.disabled = true;
      btnNow.textContent = '⏳ 10% Transcrevendo...';
    }
    if (btnNotesNow) {
      btnNotesNow.disabled = true;
      btnNotesNow.textContent = '⏳ 10% Formatando...';
    }

    let examPct = 10;
    const examTimer = setInterval(() => {
      if (examPct < 92) {
        examPct += Math.max(2, Math.round((94 - examPct) * 0.18));
        if (btnNow && btnNow.disabled) btnNow.textContent = `⏳ ${examPct}% Transcrevendo...`;
        if (btnNotesNow && btnNotesNow.disabled) btnNotesNow.textContent = `⏳ ${examPct}% Formatando...`;
        if (liveEditor && liveEditor.value.startsWith('⏳')) {
          liveEditor.value = `⏳ [${examPct}%] Lendo e organizando resultados laboratoriais e laudos de imagem...`;
        }
      }
    }, 500);

    try {
      const parts = [];
      for (const exam of state.pendingExamFiles) {
        if (exam.blob && exam.blob.size > 0) {
          const mime = exam.mimeType || 'application/pdf';
          if (exam.blob.size > 15 * 1024 * 1024) {
            const fileUri = await uploadLargeFileToGeminiFileAPI(exam.blob, mime, apiKey);
            parts.push({ fileData: { mimeType: mime, fileUri } });
          } else {
            const base64Doc = await blobToBase64(exam.blob);
            parts.push({ inlineData: { mimeType: mime, data: base64Doc } });
          }
        }
      }
      const { age: patientAge, sex: patientSex } = getCurrentPatientAgeAndSex();
      parts.push({ text: window.buildInstantExamTranscriptionPrompt(quickNotesVal, patientAge, patientSex) });

      const requestBody = {
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.1 }
      };

      const { responseJson } = await callGeminiWithFallbackAndRetry(requestBody, apiKey);
      clearInterval(examTimer);
      // SEGURANÇA ENTRE PACIENTES: se o médico já limpou ou mudou para outro atendimento enquanto a IA lia o exame, descarta a resposta atrasada!
      if (reqEpoch !== consultationFormEpoch) {
        return;
      }
      let rawExamText = extractGeminiCandidateText(responseJson);
      rawExamText = fixBrazilianMedicationSpelling(rawExamText);
      state.rawPreTranscribedExamsText = rawExamText;

      const { formattedText: examText, calculations } = formatAllExamLinesWithCalculations(rawExamText, patientAge, patientSex);
      state.preTranscribedExamsText = examText;
      if (liveEditor) liveEditor.value = examText;
      renderLiveExamCalculatedSummaryBanner(calculations);

      // Se já houver a MESMA consulta sendo gravada, salva os exames pré-transcritos nela imediatamente
      if (reqRecordingConsultId && state.recordingConsultationId === reqRecordingConsultId) {
        const existing = await window.ScribeDB.getConsultation(reqRecordingConsultId);
        if (existing) {
          existing.preTranscribedExamsText = examText;
          existing.patientAge = patientAge;
          existing.patientSex = patientSex;
          await window.ScribeDB.saveConsultation(existing);
        }
      }

      addDailyTokenUsage(responseJson?.usageMetadata?.totalTokenCount || 800);
      showToast('🧪 100% — Exames formatados na hora! Você já pode ler/copiar e eles entrarão em EXAMES COMPLEMENTARES.');
    } catch (err) {
      clearInterval(examTimer);
      if (liveEditor) liveEditor.value = `⚠️ Erro ao formatar exames: ${err.message}`;
    } finally {
      clearInterval(examTimer);
      if (btnNow) {
        btnNow.disabled = false;
        btnNow.textContent = '⚡ Transcrever Anexo na Hora';
      }
      if (btnNotesNow) {
        btnNotesNow.disabled = false;
        btnNotesNow.textContent = '⚡ Formatar Exame das Notas na Hora';
      }
    }
  }

  // --- Gravação Anti-Crash (Streaming de Chunks de 3s direto pro HD/IndexedDB) ---
  function getSupportedAudioMimeType() {
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/ogg;codecs=opus',
      'audio/mp4'
    ];
    for (const mime of candidates) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  async function startRecording() {
    if (state.isRecording) return;

    try {
      // Configuração de alta sensibilidade para consultório médico:
      // - echoCancellation: false evita que o Chrome corte/abafe a voz mais baixa do(a) paciente sentado(a) mais longe
      //   quando o médico fala "Uhum/Tá" ou digita no teclado (já que não há som saindo da caixa de som durante a gravação).
      // - autoGainControl: true amplifica automaticamente falas baixas ou distantes do microfone.
      const audioConstraints = {
        echoCancellation: false,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1
      };
      if (state.selectedMicDeviceId) {
        audioConstraints.deviceId = { exact: state.selectedMicDeviceId };
      }

      const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
      state.mediaStream = stream;
      await populateMicrophones();

      const mimeType = getSupportedAudioMimeType();
      // 32 kbps Opus mono mantém 100% da nitidez de voz humana e reduz 1 hora de consulta para ~14 MB (cabendo direto sem falhar após 1h!)
      const recorderOptions = mimeType
        ? { mimeType, audioBitsPerSecond: 32000 }
        : { audioBitsPerSecond: 32000 };

      const recorder = new MediaRecorder(stream, recorderOptions);
      state.mediaRecorder = recorder;

      const patientInput = document.getElementById('patientIdentifier');
      const quickNotesInput = document.getElementById('quickNotesInput');
      const prevConsultInput = document.getElementById('previousConsultationInput');
      const tpl = state.templates[state.selectedTemplateId] || window.DEFAULT_TEMPLATES.geral;
      const now = Date.now();

      let consultId;
      const currentSoapSubtype = getSelectedSoapSubtypeHeader(Boolean(state.isContinuingConsultation));
      const currentVdVisitDate = getFormattedVdVisitDate();
      const { isPosteriorRecord: currentPosteriorFlag, posteriorDateStr: currentPosteriorDate, posteriorTimeStr: currentPosteriorTime } = getPosteriorRecordFormState();
      if (state.isContinuingConsultation && state.recordingConsultationId) {
        // Continuação de atendimento do MESMO paciente (após já ter parado/encaminhado a 1ª parte)
        consultId = state.recordingConsultationId;
        const existing = await window.ScribeDB.getConsultation(consultId);
        if (existing) {
          existing.previousEvolutionText = existing.evolutionText || existing.previousEvolutionText || '';
          existing.previousRawTranscript = existing.rawTranscript || existing.previousRawTranscript || '';
          if (prevConsultInput && prevConsultInput.value.trim()) {
            existing.previousConsultationText = prevConsultInput.value.trim();
          }
          if (currentSoapSubtype !== null) {
            existing.soapSubtypeHeader = currentSoapSubtype;
          }
          if (currentVdVisitDate) existing.vdVisitDate = currentVdVisitDate;
          if (currentPosteriorFlag) existing.isPosteriorRecord = true;
          if (currentPosteriorDate) existing.posteriorDateStr = currentPosteriorDate;
          if (currentPosteriorTime) existing.posteriorTimeStr = currentPosteriorTime;
          await window.ScribeDB.deleteAudioChunksOnly(consultId);
          existing._stage1Complete = false;
          existing._stage1CompletedSegments = [];
          existing._stage1AudioSignature = '';
          existing.status = 'recording';
          existing.chunkCount = 0;
          existing.audioDeleted = false;
          existing.mimeType = recorder.mimeType || mimeType || 'audio/webm';
          existing.updatedAt = now;
          await window.ScribeDB.saveConsultation(existing);
        }
      } else {
        consultId = 'cons_' + now + '_' + Math.random().toString(36).slice(2, 6);
        const { age: patientAge, sex: patientSex } = getCurrentPatientAgeAndSex();
        const newConsultation = {
          id: consultId,
          patientLabel: (patientInput && patientInput.value.trim()) || `Atendimento ${new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
          patientAge,
          patientSex,
          templateId: tpl.id,
          templateName: tpl.name,
          templateIcon: tpl.icon,
          soapSubtypeHeader: currentSoapSubtype,
          vdVisitDate: currentVdVisitDate,
          isPosteriorRecord: currentPosteriorFlag,
          posteriorDateStr: currentPosteriorDate,
          posteriorTimeStr: currentPosteriorTime,
          createdAt: now,
          updatedAt: now,
          status: 'recording',
          durationSeconds: 0,
          chunkCount: 0,
          examFileCount: 0,
          audioBytes: 0,
          mimeType: recorder.mimeType || mimeType || 'audio/webm',
          quickNotes: (quickNotesInput && quickNotesInput.value) || '',
          previousConsultationText: (prevConsultInput && prevConsultInput.value.trim()) || '',
          preTranscribedExamsText: state.preTranscribedExamsText || '',
          zScoreSummary: getCalculatedZScoreText(),
          evolutionText: '',
          soapParts: null,
          referralText: '',
          auditAlerts: [],
          tokensUsed: 0,
          errorMessage: ''
        };
        await window.ScribeDB.saveConsultation(newConsultation);
      }

      state.recordingConsultationId = consultId;
      state.isRecording = true;
      state.isPaused = false;
      state.recordingSeconds = 0;
      state.silenceSeconds = 0;
      state.chunkIndex = 0;
      state.lastChunkSavePromise = Promise.resolve();

      // Alerta caso o cabo do microfone desconecte no meio da consulta
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.onended = () => {
          if (state.isRecording) {
            const silenceBanner = document.getElementById('silenceWarningBanner');
            if (silenceBanner) {
              silenceBanner.style.display = 'flex';
              silenceBanner.innerHTML = `<span>⚠️ Microfone desconectado! Reconecte ou salve a folha atual.</span>`;
            }
          }
        };
      }

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          const idx = state.chunkIndex++;
          const blobChunk = event.data;
          const chunkMime = recorder.mimeType || mimeType || 'audio/webm';
          state.lastChunkSavePromise = state.lastChunkSavePromise.then(async () => {
            try {
              await window.ScribeDB.saveAudioChunk(consultId, idx, blobChunk, chunkMime);
              const diskBadge = document.getElementById('diskSaveIndicator');
              if (diskBadge) {
                diskBadge.textContent = `💾 Sincronizado no disco (${idx + 1})`;
                diskBadge.classList.add('pulse-ok');
                setTimeout(() => diskBadge.classList.remove('pulse-ok'), 600);
              }
            } catch (err) {
              console.error('Erro ao salvar chunk no disco:', err);
              const nowWarn = Date.now();
              if (!recorder._lastChunkSaveErrorToastAt || (nowWarn - recorder._lastChunkSaveErrorToastAt) > 15000) {
                recorder._lastChunkSaveErrorToastAt = nowWarn;
                showToast('⚠️ Falha ao salvar trecho de áudio no disco (quota/IndexedDB). Libere espaço ou finalize a gravação.', 'warn');
              }
            }
          });
        }
      };

      recorder.start(3000);
      showToast(`🩺 Atendimento em andamento: ${tpl.name}`);
      state.templateLocked = true;
      renderTemplateSelector();
      state.timerWorker.postMessage('start');
      await requestWakeLock();
      startVUMeterAndSilenceDetector(stream);
      updateRecordingControlsUI();
      updateDocumentTitle();
      await refreshQueueSidebar();
    } catch (err) {
      if (!state.isRecording) {
        state.isContinuingConsultation = false;
        state.recordingConsultationId = null;
        state.templateLocked = false;
        renderTemplateSelector();
      }
      alert('Não foi possível acessar o microfone. Verifique se está conectado e com permissão liberada.\n\nDetalhe: ' + err.message);
    }
  }

  function togglePauseRecording() {
    if (!state.isRecording || !state.mediaRecorder) return;
    if (state.isPaused) {
      state.mediaRecorder.resume();
      state.isPaused = false;
      state.silenceSeconds = 0;
    } else {
      state.mediaRecorder.pause();
      state.isPaused = true;
    }
    updateRecordingControlsUI();
    updateDocumentTitle();
  }

  function resetCurrentConsultationFormFields() {
    consultationFormEpoch++;
    state.isContinuingConsultation = false;
    state.recordingConsultationId = null;
    state.templateLocked = false;
    state.selectedTemplateId = 'geral';
    state.pendingExamFiles = [];
    state.preTranscribedExamsText = '';
    state.rawPreTranscribedExamsText = '';

    const patientInput = document.getElementById('patientIdentifier');
    const ageInput = document.getElementById('patientAgeInput');
    const sexSelect = document.getElementById('patientSexSelect');
    const quickNotesInput = document.getElementById('quickNotesInput');
    const prevConsultInput = document.getElementById('previousConsultationInput');
    const liveBox = document.getElementById('liveExamTranscriptionBox');
    const liveEditor = document.getElementById('liveExamTranscriptionEditor');
    const summaryEl = document.getElementById('liveExamCalculatedSummary');
    const vdDateEl = document.getElementById('vdVisitDateInput');

    state.pendingExamFiles = [];
    state.pendingAudioFiles = [];
    state.preTranscribedExamsText = '';
    state.rawPreTranscribedExamsText = '';

    if (patientInput) patientInput.value = '';
    if (ageInput) ageInput.value = '';
    if (sexSelect) sexSelect.value = '';
    if (vdDateEl) vdDateEl.value = '';
    if (quickNotesInput) quickNotesInput.value = '';
    if (prevConsultInput) prevConsultInput.value = '';
    const liveRefCustom = document.getElementById('liveReferralCustomSpecialty');
    const liveRefCond = document.getElementById('liveReferralConditionInput');
    const liveRefExtra = document.getElementById('liveReferralExtraDataInput');
    const liveRefEditor = document.getElementById('liveReferralResultEditor');
    if (liveRefCustom) liveRefCustom.value = '';
    if (liveRefCond) liveRefCond.value = '';
    if (liveRefExtra) liveRefExtra.value = '';
    if (liveRefEditor) liveRefEditor.value = '';
    if (liveBox) liveBox.style.display = 'none';
    if (liveEditor) liveEditor.value = '';
    if (summaryEl) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
    }

    document.querySelectorAll('input[name="soapVisitSubtype"]').forEach(r => { r.checked = false; });

    resetPosteriorFormInputs();
    clearZScoreInputs();
    renderPendingExamFilesUI();
    renderPendingExternalAudioUI();
    renderTemplateSelector();
    updateQuickNotesExamBadge();
  }

  async function clearAllCurrentSheet() {
    if (state.isRecording) {
      await cancelCurrentRecording();
      return;
    }

    const patientInput = document.getElementById('patientIdentifier');
    const quickNotesInput = document.getElementById('quickNotesInput');
    const prevConsultInput = document.getElementById('previousConsultationInput');
    const hasAnyData = Boolean(
      (patientInput && patientInput.value.trim()) ||
      (quickNotesInput && quickNotesInput.value.trim()) ||
      (prevConsultInput && prevConsultInput.value.trim()) ||
      (state.pendingExamFiles && state.pendingExamFiles.length > 0) ||
      (state.pendingAudioFiles && state.pendingAudioFiles.length > 0) ||
      state.preTranscribedExamsText
    );

    if (hasAnyData) {
      const ok = confirm('🧹 Deseja limpar todos os campos, anexos e anotações preenchidos nesta tela?');
      if (!ok) return;
    }

    resetCurrentConsultationFormFields();
    updateTokenMonitorUI();
    showToast('🧹 Tudo limpo! Tela pronta para o próximo atendimento.');
  }

  // Cancela e exclui a gravação em andamento (com confirmação de segurança) e limpa todos os campos
  async function cancelCurrentRecording() {
    if (!state.isRecording || !state.mediaRecorder) return;

    // Se ainda não estava pausado, pausa preventivamente enquanto pergunta
    const wasPaused = state.isPaused;
    if (!wasPaused) {
      try {
        state.mediaRecorder.pause();
        state.isPaused = true;
        updateRecordingControlsUI();
      } catch (_) {}
    }

    const confirmed = confirm(
      '⚠️ CONFIRMAÇÃO DE EXCLUSÃO:\n\nTem certeza que deseja CANCELAR a gravação e LIMPAR todos os dados deste atendimento?\n\nTodo o áudio e os campos preenchidos nesta folha serão descartados.'
    );

    if (!confirmed) {
      // Se o médico desistiu de cancelar e antes estava gravando, pode retomar ou manter pausado
      return;
    }

    const cancelingId = state.recordingConsultationId;

    await new Promise((resolve) => {
      state.mediaRecorder.onstop = () => resolve();
      try {
        state.mediaRecorder.stop();
      } catch (_) {
        resolve();
      }
    });
    if (state.lastChunkSavePromise) {
      try { await state.lastChunkSavePromise; } catch (_) {}
    }

    stopStreamAndMeters();
    state.timerWorker.postMessage('stop');
    releaseWakeLock();

    const wasContinuing = state.isContinuingConsultation;
    state.isRecording = false;
    state.isPaused = false;
    state.isContinuingConsultation = false;
    state.recordingConsultationId = null;
    state.recordingSeconds = 0;

    resetCurrentConsultationFormFields();
    updateRecordingControlsUI();
    updateRecordingTimerUI();
    updateTokenMonitorUI();
    updateDocumentTitle();

    if (cancelingId) {
      if (wasContinuing) {
        // Se estava apenas gravando uma continuação e desistiu, restaura a 1ª parte intacta!
        const existing = await window.ScribeDB.getConsultation(cancelingId);
        if (existing && existing.previousEvolutionText) {
          await window.ScribeDB.deleteAudioChunksOnly(cancelingId);
          existing.evolutionText = existing.previousEvolutionText;
          existing.status = 'done';
          await window.ScribeDB.saveConsultation(existing);
        }
      } else {
        await window.ScribeDB.deleteConsultation(cancelingId);
      }
    }

    await refreshQueueSidebar();
    updateStorageStatsUI();
    showToast('🧹 Atendimento cancelado e todos os campos limpos!');
  }

  async function finishRecordingAndQueue() {
    if (!state.isRecording || !state.mediaRecorder) return;

    const finishingId = state.recordingConsultationId;
    const wasContinuing = state.isContinuingConsultation;
    const finalSeconds = state.recordingSeconds;
    const patientInput = document.getElementById('patientIdentifier');
    const quickNotesInput = document.getElementById('quickNotesInput');
    const prevConsultInput = document.getElementById('previousConsultationInput');
    const currentLabel = patientInput ? patientInput.value.trim() : '';
    const currentNotes = quickNotesInput ? quickNotesInput.value : '';
    const currentPrevConsult = prevConsultInput ? prevConsultInput.value.trim() : '';
    const liveExamEditor = document.getElementById('liveExamTranscriptionEditor');
    const currentPreTranscribedExams = (liveExamEditor && liveExamEditor.value && !liveExamEditor.value.startsWith('⏳') && !liveExamEditor.value.startsWith('⚠️'))
      ? liveExamEditor.value.trim()
      : (state.preTranscribedExamsText || '');
    const currentZScore = getCalculatedZScoreText();
    const currentTpl = state.templates[state.selectedTemplateId];
    const currentSoapSubtype = getSelectedSoapSubtypeHeader(Boolean(wasContinuing));
    const currentVdVisitDate = getFormattedVdVisitDate();
    const { isPosteriorRecord: currentPosteriorFlag, posteriorDateStr: currentPosteriorDate, posteriorTimeStr: currentPosteriorTime } = getPosteriorRecordFormState();
    const attachedExams = [...state.pendingExamFiles];
    const { age: currentPatientAge, sex: currentPatientSex } = getCurrentPatientAgeAndSex();
    const ageInput = document.getElementById('patientAgeInput');
    const sexSelect = document.getElementById('patientSexSelect');
    const vdDateEl = document.getElementById('vdVisitDateInput');
    const summaryEl = document.getElementById('liveExamCalculatedSummary');

    await new Promise((resolve) => {
      state.mediaRecorder.onstop = () => resolve();
      try {
        if (state.mediaRecorder.state === 'recording') {
          state.mediaRecorder.requestData();
        }
        state.mediaRecorder.stop();
      } catch (_) {
        resolve();
      }
    });
    if (state.lastChunkSavePromise) {
      try { await state.lastChunkSavePromise; } catch (_) {}
    }

    stopStreamAndMeters();
    state.timerWorker.postMessage('stop');
    releaseWakeLock();

    consultationFormEpoch++;
    state.isRecording = false;
    state.isPaused = false;
    state.isContinuingConsultation = false;
    state.templateLocked = false;
    state.selectedTemplateId = 'geral'; // Reseta com segurança para Consulta Geral (SOAP) para o próximo atendimento
    state.recordingConsultationId = null;
    state.recordingSeconds = 0;
    state.pendingExamFiles = [];
    state.pendingAudioFiles = [];
    state.preTranscribedExamsText = '';
    state.rawPreTranscribedExamsText = '';
    const liveBox = document.getElementById('liveExamTranscriptionBox');
    if (liveBox) liveBox.style.display = 'none';
    if (liveExamEditor) liveExamEditor.value = '';
    if (summaryEl) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
    }
    document.querySelectorAll('input[name="soapVisitSubtype"]').forEach(r => { r.checked = false; });
    renderPendingExamFilesUI();
    renderPendingExternalAudioUI();
    renderTemplateSelector();
    updateRecordingControlsUI();
    updateRecordingTimerUI();
    updateDocumentTitle();

    // Salva todos os PDFs/imagens de exames anexados durante a consulta
    for (const examFile of attachedExams) {
      await window.ScribeDB.saveExamFile(finishingId, examFile);
    }

    const consult = await window.ScribeDB.getConsultation(finishingId);
    if (consult) {
      if (currentLabel) consult.patientLabel = currentLabel;
      consult.patientAge = wasContinuing ? (currentPatientAge || consult.patientAge || '') : currentPatientAge;
      consult.patientSex = wasContinuing ? (currentPatientSex || consult.patientSex || '') : currentPatientSex;
      consult.templateId = currentTpl.id;
      consult.templateName = currentTpl.name;
      consult.templateIcon = currentTpl.icon;
      consult.soapSubtypeHeader = currentSoapSubtype !== null && currentSoapSubtype !== undefined
        ? currentSoapSubtype
        : (consult.soapSubtypeHeader || '');
      consult.vdVisitDate = wasContinuing ? (currentVdVisitDate || consult.vdVisitDate || '') : currentVdVisitDate;
      consult.isPosteriorRecord = wasContinuing ? Boolean(currentPosteriorFlag || consult.isPosteriorRecord) : Boolean(currentPosteriorFlag);
      consult.posteriorDateStr = wasContinuing ? (currentPosteriorDate || consult.posteriorDateStr || '') : currentPosteriorDate;
      consult.posteriorTimeStr = wasContinuing ? (currentPosteriorTime || consult.posteriorTimeStr || '') : currentPosteriorTime;
      consult.durationSeconds = finalSeconds;
      consult.examFileCount = attachedExams.length;
      consult.quickNotes = currentNotes;
      consult.previousConsultationText = wasContinuing
        ? (currentPrevConsult || consult.previousConsultationText || '')
        : currentPrevConsult;
      consult.preTranscribedExamsText = wasContinuing ? (currentPreTranscribedExams || consult.preTranscribedExamsText || '') : currentPreTranscribedExams;
      consult.zScoreSummary = currentZScore;
      const liveRefText = (document.getElementById('liveReferralResultEditor')?.value || '').trim();
      const liveRefSpec = (document.getElementById('liveReferralCustomSpecialty')?.value || '').trim()
        || (document.getElementById('liveReferralSpecialtySelect')?.value || '').trim();
      if (liveRefText) {
        if (!Array.isArray(consult.referrals)) consult.referrals = [];
        consult.referrals.push({
          id: 'ref_' + Date.now() + '_live',
          specialty: liveRefSpec || 'Especialidade',
          text: liveRefText,
          createdAt: Date.now()
        });
        consult.referralText = liveRefText;
        consult.referralSpecialty = liveRefSpec || 'Especialidade';
      }
      consult.status = 'queued';
      consult.updatedAt = Date.now();
      await window.ScribeDB.saveConsultation(consult);

      if (window.ScribeDB.hasPhysicalFolder()) {
        const fullBlob = await window.ScribeDB.assembleAudioBlob(finishingId, consult.mimeType);
        await window.ScribeDB.saveBackupToPhysicalFolder(consult, fullBlob);
      }
    }

    if (patientInput) patientInput.value = '';
    if (ageInput) ageInput.value = '';
    if (sexSelect) sexSelect.value = '';
    if (vdDateEl) vdDateEl.value = '';
    if (quickNotesInput) quickNotesInput.value = '';
    if (prevConsultInput) prevConsultInput.value = '';
    const liveRefCustom = document.getElementById('liveReferralCustomSpecialty');
    const liveRefCond = document.getElementById('liveReferralConditionInput');
    const liveRefExtra = document.getElementById('liveReferralExtraDataInput');
    const liveRefEditor = document.getElementById('liveReferralResultEditor');
    if (liveRefCustom) liveRefCustom.value = '';
    if (liveRefCond) liveRefCond.value = '';
    if (liveRefExtra) liveRefExtra.value = '';
    if (liveRefEditor) liveRefEditor.value = '';
    resetPosteriorFormInputs();
    clearZScoreInputs();

    showToast('✅ Atendimento salvo e enviado para o Histórico! Tela pronta para o próximo paciente.');
    await refreshQueueSidebar();
    updateStorageStatsUI();

    processQueueInBackground();
  }

  function stopStreamAndMeters() {
    if (state.vuAnimationFrame) {
      cancelAnimationFrame(state.vuAnimationFrame);
      state.vuAnimationFrame = null;
    }
    if (state.audioContext) {
      try { state.audioContext.close(); } catch (_) {}
      state.audioContext = null;
    }
    if (state.mediaStream) {
      state.mediaStream.getTracks().forEach(t => t.stop());
      state.mediaStream = null;
    }
    const vuFill = document.getElementById('vuMeterFill');
    if (vuFill) vuFill.style.width = '0%';
    const silenceAlert = document.getElementById('silenceWarningBanner');
    if (silenceAlert) silenceAlert.style.display = 'none';
  }

  function startVUMeterAndSilenceDetector(stream) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      state.audioContext = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      state.analyser = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      let lastSecondCheck = Date.now();

      function tickVU() {
        if (!state.isRecording) return;
        analyser.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
        const avg = sum / dataArray.length;
        const pct = Math.min(100, Math.round((avg / 90) * 100));

        const vuFill = document.getElementById('vuMeterFill');
        if (vuFill) {
          // Barra hairline discreta (baixa opacidade) para não chamar atenção visual
          vuFill.style.width = state.isPaused ? '0%' : `${Math.max(4, pct)}%`;
          vuFill.style.backgroundColor = pct > 35 ? 'rgba(15, 118, 110, 0.42)' : 'rgba(100, 116, 139, 0.25)';
        }

        const now = Date.now();
        if (now - lastSecondCheck >= 1000) {
          lastSecondCheck = now;
          if (!state.isPaused) {
            if (pct < 3) {
              state.silenceSeconds++;
            } else {
              state.silenceSeconds = 0;
            }
            const silenceBanner = document.getElementById('silenceWarningBanner');
            if (silenceBanner) {
              if (state.silenceSeconds >= 20) {
                silenceBanner.style.display = 'flex';
                silenceBanner.innerHTML = `<span>Sinal de entrada muito baixo — verifique se o dispositivo está ativo.</span>`;
              } else {
                silenceBanner.style.display = 'none';
              }
            }
          }
        }

        state.vuAnimationFrame = requestAnimationFrame(tickVU);
      }
      tickVU();
    } catch (_) {}
  }

  function normalizeAudioMimeType(fileOrBlob, fileName = '') {
    const rawType = (fileOrBlob?.type || '').toLowerCase().split(';')[0].trim();
    const ext = (fileName || '').toLowerCase().split('.').pop();

    if (ext === 'ogg' || ext === 'opus' || rawType.includes('ogg') || rawType.includes('opus')) {
      return 'audio/ogg';
    }
    if (ext === 'm4a' || ext === 'mp4' || ext === 'aac' || rawType.includes('mp4') || rawType.includes('m4a') || rawType.includes('aac')) {
      return 'audio/mp4';
    }
    if (ext === 'mp3' || rawType.includes('mpeg') || rawType.includes('mp3')) {
      return 'audio/mp3';
    }
    if (ext === 'wav' || rawType.includes('wav')) {
      return 'audio/wav';
    }
    if (rawType && rawType.startsWith('audio/')) {
      return rawType;
    }
    return 'audio/webm';
  }

  function renderPendingExternalAudioUI() {
    const box = document.getElementById('pendingExternalAudioBox');
    const listEl = document.getElementById('pendingExternalAudioList');
    if (!box || !listEl) return;
    if (!state.pendingAudioFiles || state.pendingAudioFiles.length === 0) {
      box.style.display = 'none';
      listEl.innerHTML = '';
      return;
    }
    box.style.display = 'block';
    listEl.innerHTML = state.pendingAudioFiles.map((f, idx) => {
      const kb = Math.max(1, Math.round((f.size || 0) / 1024));
      return `<span>🔊 ${idx + 1}. ${escapeHtml(f.name)} (${kb} KB)</span>`;
    }).join(' &nbsp;•&nbsp; ');
  }

  // Ao importar arquivo de áudio externo (VD / WhatsApp), prepara o arquivo na folha atual
  // para que o médico possa colar a Evolução Anterior, Notas Rápidas, Data da VD e PDFs antes de clicar em Transcrever!
  async function handleExternalAudioUpload(fileList) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    files.forEach(f => {
      state.pendingAudioFiles.push(f);
    });
    const patientInput = document.getElementById('patientIdentifier');
    if (patientInput && !patientInput.value.trim() && state.pendingAudioFiles.length === 1) {
      const cleanFileName = state.pendingAudioFiles[0].name.replace(/\.[^.]+$/, '').replace(/WhatsApp Ptt /i, 'Visita ');
      patientInput.value = cleanFileName;
    }
    renderPendingExternalAudioUI();
    showToast(`🎙️ ${files.length} áudio(s) anexado(s) na folha! Cole a Evolução Anterior/Notas (se desejar) e clique em "▶️ Transcrever Áudio e Gerar Evolução".`);
  }

  async function startStagedExternalAudioTranscription() {
    if (!state.pendingAudioFiles || state.pendingAudioFiles.length === 0) {
      showToast('⚠️ Nenhum arquivo de áudio externo anexado.');
      return;
    }
    const files = [...state.pendingAudioFiles];
    const patientInput = document.getElementById('patientIdentifier');
    const quickNotesInput = document.getElementById('quickNotesInput');
    const prevConsultInput = document.getElementById('previousConsultationInput');
    const tpl = state.templates[state.selectedTemplateId] || window.DEFAULT_TEMPLATES.geral;
    const currentSoapSubtype = getSelectedSoapSubtypeHeader();
    const currentVdVisitDate = getFormattedVdVisitDate();
    const { isPosteriorRecord: currentPosteriorFlag, posteriorDateStr: currentPosteriorDate, posteriorTimeStr: currentPosteriorTime } = getPosteriorRecordFormState();
    const baseLabel = patientInput ? patientInput.value.trim() : '';
    const currentNotes = (quickNotesInput && quickNotesInput.value) || '';
    const currentPrevConsult = (prevConsultInput && prevConsultInput.value.trim()) || '';
    const liveExamEditor = document.getElementById('liveExamTranscriptionEditor');
    const currentPreTranscribedExams = (liveExamEditor && liveExamEditor.value && !liveExamEditor.value.startsWith('⏳') && !liveExamEditor.value.startsWith('⚠️'))
      ? liveExamEditor.value.trim()
      : (state.preTranscribedExamsText || '');
    const currentZScore = getCalculatedZScoreText();
    const attachedExams = [...state.pendingExamFiles];
    const { age: currentPatientAge, sex: currentPatientSex } = getCurrentPatientAgeAndSex();
    const ageInput = document.getElementById('patientAgeInput');
    const sexSelect = document.getElementById('patientSexSelect');
    const vdDateEl = document.getElementById('vdVisitDateInput');
    const summaryEl = document.getElementById('liveExamCalculatedSummary');

    const now = Date.now();
    const consultId = 'cons_' + now + '_up';
    const firstFile = files[0];
    const firstMime = normalizeAudioMimeType(firstFile, firstFile.name);
    const cleanFileName = firstFile.name.replace(/\.[^.]+$/, '').replace(/WhatsApp Ptt /i, 'Visita ');
    const totalBytes = files.reduce((sum, f) => sum + (f.size || 0), 0);
    const label = baseLabel || (files.length > 1 ? `${cleanFileName} (+${files.length - 1} áudio)` : cleanFileName);

    const newConsultation = {
      id: consultId,
      patientLabel: label,
      patientAge: currentPatientAge,
      patientSex: currentPatientSex,
      templateId: tpl.id,
      templateName: tpl.name,
      templateIcon: tpl.icon,
      soapSubtypeHeader: currentSoapSubtype,
      vdVisitDate: currentVdVisitDate,
      isPosteriorRecord: currentPosteriorFlag,
      posteriorDateStr: currentPosteriorDate,
      posteriorTimeStr: currentPosteriorTime,
      createdAt: now,
      updatedAt: now,
      status: 'queued',
      durationSeconds: Math.max(5, Math.round(totalBytes / 3000)),
      chunkCount: 0,
      isMultiFileExternalAudio: files.length > 1,
      audioFilesCount: files.length,
      examFileCount: attachedExams.length,
      audioBytes: 0,
      mimeType: firstMime,
      fileName: files.map(f => f.name).join(' + '),
      quickNotes: currentNotes,
      previousConsultationText: currentPrevConsult,
      preTranscribedExamsText: currentPreTranscribedExams,
      zScoreSummary: currentZScore,
      evolutionText: '',
      soapParts: null,
      referralText: '',
      auditAlerts: [],
      tokensUsed: 0,
      errorMessage: ''
    };

    await window.ScribeDB.saveConsultation(newConsultation);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const cleanMime = normalizeAudioMimeType(file, file.name);
      await window.ScribeDB.saveAudioChunk(consultId, i, file, cleanMime);
    }

    if (attachedExams.length > 0) {
      for (const exam of attachedExams) {
        await window.ScribeDB.saveExamFile(consultId, exam);
      }
    }
    const lastCreatedId = consultId;

    consultationFormEpoch++;
    state.isContinuingConsultation = false;
    state.recordingConsultationId = null;
    state.pendingExamFiles = [];
    state.pendingAudioFiles = [];
    state.preTranscribedExamsText = '';
    state.rawPreTranscribedExamsText = '';
    const liveBox = document.getElementById('liveExamTranscriptionBox');
    if (liveBox) liveBox.style.display = 'none';
    if (liveExamEditor) liveExamEditor.value = '';
    if (summaryEl) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
    }
    document.querySelectorAll('input[name="soapVisitSubtype"]').forEach(r => { r.checked = false; });
    renderPendingExamFilesUI();
    renderPendingExternalAudioUI();
    if (patientInput) patientInput.value = '';
    if (ageInput) ageInput.value = '';
    if (sexSelect) sexSelect.value = '';
    if (vdDateEl) vdDateEl.value = '';
    if (quickNotesInput) quickNotesInput.value = '';
    if (prevConsultInput) prevConsultInput.value = '';
    const liveRefCustom = document.getElementById('liveReferralCustomSpecialty');
    const liveRefCond = document.getElementById('liveReferralConditionInput');
    const liveRefExtra = document.getElementById('liveReferralExtraDataInput');
    const liveRefEditor = document.getElementById('liveReferralResultEditor');
    if (liveRefCustom) liveRefCustom.value = '';
    if (liveRefCond) liveRefCond.value = '';
    if (liveRefExtra) liveRefExtra.value = '';
    if (liveRefEditor) liveRefEditor.value = '';
    resetPosteriorFormInputs();
    clearZScoreInputs();
    updateQuickNotesExamBadge();
    showToast(`▶️ Transcrevendo ${files.length} áudio(s) com os dados preenchidos!`);
    await refreshQueueSidebar();
    if (lastCreatedId) {
      await selectConsultationToView(lastCreatedId);
    }
    processQueueInBackground();
  }

  // --- Processar apenas Laudos PDF Anexados e/ou Notas Rápidas (Sem Áudio) ---
  async function handleProcessNotesOrExamsOnly() {
    if (state.pendingAudioFiles && state.pendingAudioFiles.length > 0) {
      await startStagedExternalAudioTranscription();
      return;
    }
    const quickNotesInput = document.getElementById('quickNotesInput');
    const prevConsultInput = document.getElementById('previousConsultationInput');
    const notes = quickNotesInput ? quickNotesInput.value.trim() : '';
    const prevConsultText = prevConsultInput ? prevConsultInput.value.trim() : '';
    const attachedExams = [...state.pendingExamFiles];

    const liveExamEditor = document.getElementById('liveExamTranscriptionEditor');
    const currentPreTranscribedExams = (liveExamEditor && liveExamEditor.value && !liveExamEditor.value.startsWith('⏳') && !liveExamEditor.value.startsWith('⚠️'))
      ? liveExamEditor.value.trim()
      : (state.preTranscribedExamsText || '');

    if (!notes && attachedExams.length === 0 && !prevConsultText && !currentPreTranscribedExams) {
      alert('Anexe pelo menos um PDF/imagem de exame ou digite os dados clínicos no campo de Notas Rápidas.');
      return;
    }

    const patientInput = document.getElementById('patientIdentifier');
    const ageInput = document.getElementById('patientAgeInput');
    const sexSelect = document.getElementById('patientSexSelect');
    const vdDateEl = document.getElementById('vdVisitDateInput');
    const summaryEl = document.getElementById('liveExamCalculatedSummary');
    const { age: currentPatientAge, sex: currentPatientSex } = getCurrentPatientAgeAndSex();
    const currentSoapSubtype = getSelectedSoapSubtypeHeader();
    const currentVdVisitDate = getFormattedVdVisitDate();
    const { isPosteriorRecord: currentPosteriorFlag, posteriorDateStr: currentPosteriorDate, posteriorTimeStr: currentPosteriorTime } = getPosteriorRecordFormState();
    const tpl = state.templates[state.selectedTemplateId] || window.DEFAULT_TEMPLATES.geral;
    const now = Date.now();
    const consultId = 'cons_' + now + '_txt';

    const newConsultation = {
      id: consultId,
      patientLabel: (patientInput && patientInput.value.trim()) || `Atendimento ${new Date(now).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`,
      patientAge: currentPatientAge,
      patientSex: currentPatientSex,
      templateId: tpl.id,
      templateName: tpl.name,
      templateIcon: tpl.icon,
      soapSubtypeHeader: currentSoapSubtype,
      vdVisitDate: currentVdVisitDate,
      isPosteriorRecord: currentPosteriorFlag,
      posteriorDateStr: currentPosteriorDate,
      posteriorTimeStr: currentPosteriorTime,
      createdAt: now,
      updatedAt: now,
      status: 'queued',
      durationSeconds: 0,
      chunkCount: 0,
      examFileCount: attachedExams.length,
      audioBytes: 0,
      mimeType: 'text/plain',
      quickNotes: notes,
      previousConsultationText: prevConsultText,
      preTranscribedExamsText: currentPreTranscribedExams,
      zScoreSummary: getCalculatedZScoreText(),
      evolutionText: '',
      soapParts: null,
      referralText: '',
      auditAlerts: [],
      tokensUsed: 0,
      errorMessage: ''
    };

    await window.ScribeDB.saveConsultation(newConsultation);
    for (const exam of attachedExams) {
      await window.ScribeDB.saveExamFile(consultId, exam);
    }

    consultationFormEpoch++;
    state.isContinuingConsultation = false;
    state.recordingConsultationId = null;
    state.pendingExamFiles = [];
    state.pendingAudioFiles = [];
    state.preTranscribedExamsText = '';
    state.rawPreTranscribedExamsText = '';
    const liveBox = document.getElementById('liveExamTranscriptionBox');
    if (liveBox) liveBox.style.display = 'none';
    if (liveExamEditor) liveExamEditor.value = '';
    if (summaryEl) {
      summaryEl.style.display = 'none';
      summaryEl.innerHTML = '';
    }
    document.querySelectorAll('input[name="soapVisitSubtype"]').forEach(r => { r.checked = false; });
    renderPendingExamFilesUI();
    renderPendingExternalAudioUI();
    if (patientInput) patientInput.value = '';
    if (ageInput) ageInput.value = '';
    if (sexSelect) sexSelect.value = '';
    if (vdDateEl) vdDateEl.value = '';
    if (quickNotesInput) quickNotesInput.value = '';
    if (prevConsultInput) prevConsultInput.value = '';
    const liveRefCustom = document.getElementById('liveReferralCustomSpecialty');
    const liveRefCond = document.getElementById('liveReferralConditionInput');
    const liveRefExtra = document.getElementById('liveReferralExtraDataInput');
    const liveRefEditor = document.getElementById('liveReferralResultEditor');
    if (liveRefCustom) liveRefCustom.value = '';
    if (liveRefCond) liveRefCond.value = '';
    if (liveRefExtra) liveRefExtra.value = '';
    if (liveRefEditor) liveRefEditor.value = '';
    resetPosteriorFormInputs();
    clearZScoreInputs();
    updateQuickNotesExamBadge();
    showToast('📄 Laudos / Notas enviados para a fila de estruturação!');
    await refreshQueueSidebar();
    await selectConsultationToView(consultId);
    processQueueInBackground();
  }

  // Atualiza em tempo real todos os indicadores visuais de porcentagem (0% a 100%) e etapa de transcrição/organização
  function getStageDescriptionForPercent(pct) {
    if (pct < 12) return '📦 Lendo áudio gravado no disco local...';
    if (pct < 22) return '📄 Preparando anexos, evolução anterior e máscara...';
    if (pct < 56) return '🎙️ Transcrevendo diálogo completo da consulta...';
    if (pct < 78) return '📋 Organizando # Condições, Subjetivo e Objetivo...';
    if (pct < 93) return '💊 Estruturando Exames, Avaliação e Conduta...';
    if (pct < 100) return '🏷️ Validando cabeçalho, exames anteriores e CIAP-2 / CID-10...';
    return '✅ Evolução 100% transcrita e organizada!';
  }

  function updateLiveProcessingUI(progressObj) {
    state.activeProcessingProgress = progressObj;
    updateDocumentTitle();

    const banner = document.getElementById('liveProcessingBanner');
    const bannerText = document.getElementById('liveProcessingText');
    const pctBadge = document.getElementById('liveProcessingPercentBadge');
    const barWrap = document.getElementById('liveProcessingBarWrap');
    const barFill = document.getElementById('liveProcessingBarFill');
    const bannerSteps = document.getElementById('liveProcessingStepsRow');
    const spinner = document.getElementById('liveProcSpinner');
    const btnCancelBanner = document.getElementById('btnCancelLiveProcessing');

    if (!progressObj) {
      if (btnCancelBanner) btnCancelBanner.style.display = 'none';
      if (bannerSteps) bannerSteps.style.display = 'none';
      return;
    }

    const pct = Math.min(100, Math.max(0, Math.round(progressObj.percent || 0)));
    const stageText = progressObj.stageLabel || getStageDescriptionForPercent(pct);
    const extraQueue = progressObj.extraQueueCount > 0 ? ` (+${progressObj.extraQueueCount} na fila)` : '';
    const modelSuffix = progressObj.modelStatus ? ` • ${progressObj.modelStatus}` : '';

    const realSteps = [
      { shortLabel: '1. Áudio', fullLabel: '1. Áudio & Anexos', done: pct >= 15, active: pct < 15 },
      { shortLabel: '2. Transcrição', fullLabel: '2. Transcrição da Fala', done: pct >= 60, active: pct >= 15 && pct < 60 },
      { shortLabel: '3. Estrutura SOAP', fullLabel: '3. Estrutura Clínica SOAP', done: pct >= 88, active: pct >= 60 && pct < 88 },
      { shortLabel: '4. Auditoria', fullLabel: '4. Auditoria & CIAP/CID', done: pct >= 99, active: pct >= 88 && pct < 99 },
      { shortLabel: '5. Pronto', fullLabel: '5. Pronto', done: pct >= 100, active: false }
    ];

    const stepsKey = realSteps.map(s => `${s.done ? 1 : 0}${s.active ? 1 : 0}`).join('');
    const shouldRenderSteps = (`${progressObj.consultId}:${stepsKey}` !== window.__lastProgressStepsKey);
    if (shouldRenderSteps) {
      window.__lastProgressStepsKey = `${progressObj.consultId}:${stepsKey}`;
    }

    // 1. Atualiza a barra discreta no topo da tela
    if (banner && bannerText) {
      banner.style.display = 'block';
      banner.classList.remove('is-success', 'is-error');
      banner.style.background = '';
      banner.style.color = '';
      if (spinner) spinner.style.display = 'inline-block';
      if (btnCancelBanner) btnCancelBanner.style.display = pct < 100 ? 'inline-flex' : 'none';
      if (pctBadge) {
        pctBadge.style.display = 'inline-block';
        pctBadge.style.background = '';
        pctBadge.textContent = `${pct}%`;
      }
      if (barWrap) barWrap.style.display = 'block';
      if (barFill) barFill.style.width = `${pct}%`;
      if (bannerSteps) {
        bannerSteps.style.display = 'flex';
        if (shouldRenderSteps || !bannerSteps.innerHTML) {
          bannerSteps.innerHTML = realSteps.map(s => {
            const cls = s.done ? 'step-chip is-done' : (s.active ? 'step-chip is-active' : 'step-chip');
            return `<span class="${cls}">${s.shortLabel}</span>`;
          }).join('');
        }
      }
      bannerText.textContent = `${stageText.replace(/^[^\wÀ-ÿ]+\s*/, '')} — ${progressObj.patientLabel} (${progressObj.elapsedSec || 0}s)${modelSuffix}${extraQueue}`;
    }

    // 2. Atualiza o card no Histórico
    const cardStatusEl = document.getElementById(`qstatus_${progressObj.consultId}`);
    if (cardStatusEl) {
      cardStatusEl.textContent = `${pct}% · ${stageText.replace(/^[^\wÀ-ÿ]+\s*/, '')}`;
    }
    const cardBarWrap = document.getElementById(`qbar_wrap_${progressObj.consultId}`);
    const cardBarFill = document.getElementById(`qbar_fill_${progressObj.consultId}`);
    if (cardBarWrap && cardBarFill) {
      cardBarWrap.style.display = 'block';
      cardBarFill.style.width = `${pct}%`;
    }
    const cardSnippetEl = document.getElementById(`qsnippet_${progressObj.consultId}`);
    if (cardSnippetEl) {
      cardSnippetEl.textContent = `${stageText.replace(/^[^\wÀ-ÿ]+\s*/, '')} (${pct}% concluído · ${progressObj.elapsedSec || 0}s)`;
    }

    // 3. Atualiza o painel de progresso dentro do modal (se estiver aberto)
    if (state.activeConsultationId === progressObj.consultId) {
      const modalBox = document.getElementById('modalLiveProgressBox');
      const modalStage = document.getElementById('modalProgressStageText');
      const modalPct = document.getElementById('modalProgressPercentText');
      const modalFill = document.getElementById('modalProgressBarFill');
      const modalSteps = document.getElementById('modalProgressStepsRow');
      const editor = document.getElementById('mainEvolutionEditor');

      if (modalBox) modalBox.style.display = 'block';
      if (modalStage) modalStage.textContent = `${stageText.replace(/^[^\wÀ-ÿ]+\s*/, '')}${modelSuffix}`;
      if (modalPct) modalPct.textContent = `${pct}%`;
      if (modalFill) modalFill.style.width = `${pct}%`;
      if (modalSteps && (shouldRenderSteps || !modalSteps.innerHTML)) {
        modalSteps.innerHTML = realSteps.map(s => {
          const cls = s.done ? 'step-chip is-done' : (s.active ? 'step-chip is-active' : 'step-chip');
          return `<span class="${cls}">${s.fullLabel}</span>`;
        }).join('');
      }
      if (editor) {
        editor.readOnly = true;
        editor.value = `[${pct}%] ${stageText.replace(/^[^\wÀ-ÿ]+\s*/, '')}\nTempo decorrido: ${progressObj.elapsedSec || 0}s${modelSuffix}\n\nA evolução estruturada aparecerá automaticamente ao concluir.`;
      }
      const finderBar = document.getElementById('missingInfoFinderBar');
      if (finderBar) finderBar.style.display = 'none';
    }
  }

  // --- CONTROLE DE CANCELAMENTO IMEDIATO E CONCORRÊNCIA (runToken) ---
  let activeProcessingConsultId = null;
  let activeProcessingAbortController = null;
  let activeProcessingRunToken = null;
  let runTokenCounter = 0;
  const latestRunTokenByConsultId = new Map();
  const cancelledConsultIds = new Set();
  let triggerReprocessCurrentRef = null;
  let retranscribeConsultationAudioByIdRef = null;

  function issueConsultationRunToken(consultId) {
    runTokenCounter += 1;
    const token = `run_${Date.now()}_${runTokenCounter}`;
    if (consultId) {
      latestRunTokenByConsultId.set(consultId, token);
    }
    return token;
  }

  function invalidateConsultationRunToken(consultId) {
    if (!consultId) return;
    runTokenCounter += 1;
    latestRunTokenByConsultId.set(consultId, `invalidated_${Date.now()}_${runTokenCounter}`);
  }

  function isRunTokenStillValid(consultId, runToken) {
    if (!runToken) return true;
    if (!consultId) return false;
    return latestRunTokenByConsultId.get(consultId) === runToken;
  }

  function formatRawTranscriptSummaryText(consult) {
    if (!consult) return 'Conferir registro literal completo';
    const segStates = Array.isArray(consult._stage1SegmentStates) ? consult._stage1SegmentStates : [];
    if (segStates.length > 0) {
      const okCount = segStates.filter(s => s && (s.status === 'ok' || s.status === 'silence')).length;
      const badCount = segStates.filter(s => s && (s.status === 'failed' || s.status === 'truncated')).length;
      const pendingCount = segStates.filter(s => !s || s.status === 'pending').length;
      if (badCount > 0) {
        return `Conferir registro literal (${okCount}/${segStates.length} partes ok • ${badCount} com falha/corte — clique em Atualizar)`;
      }
      if (consult._stage1Complete === false || pendingCount > 0) {
        return `Conferir registro literal parcial já salvo (${okCount}/${segStates.length} partes)`;
      }
      return 'Conferir registro literal completo';
    }
    if (consult._stage1Complete === false && Array.isArray(consult._stage1CompletedSegments) && consult._stage1CompletedSegments.length > 0) {
      const doneCount = consult._stage1CompletedSegments.filter(s => s && String(s).trim().length >= 5).length;
      return `Conferir registro literal parcial já salvo (${doneCount}/${consult._stage1CompletedSegments.length} partes)`;
    }
    if (consult._stage1Complete === false) {
      return 'Conferir registro literal (possível corte/incompleto — clique em Atualizar)';
    }
    return 'Conferir registro literal completo';
  }

  function computeTranscriptAnchorHash(rawText) {
    const tokens = String(rawText || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\[(?:medico|paciente|acompanhante)\]\s*:/gi, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 12);
    if (tokens.length === 0) return '';
    const joined = tokens.join(' ');
    let hash = 2166136261;
    for (let i = 0; i < joined.length; i++) {
      hash ^= joined.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return `fnv_${(hash >>> 0).toString(16)}`;
  }

  async function saveConsultationFields(consultId, updaterFn, fallbackObj = null) {
    if (window.ScribeDB && typeof window.ScribeDB.patchConsultation === 'function') {
      return window.ScribeDB.patchConsultation(consultId, updaterFn);
    }
    if (fallbackObj && window.ScribeDB && typeof window.ScribeDB.saveConsultation === 'function') {
      const clone = { ...fallbackObj };
      const res = updaterFn(clone);
      if (res === false) return null;
      return window.ScribeDB.saveConsultation(clone);
    }
    return null;
  }

  function createUserCancelledError() {
    const err = new Error('Transcrição cancelada pelo médico.');
    err.isUserCancelled = true;
    return err;
  }

  function sleepWithSignal(ms, signal) {
    if (!signal) return sleep(ms);
    if (signal.aborted) return Promise.reject(createUserCancelledError());
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(tId);
        reject(createUserCancelledError());
      };
      const tId = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  function restoreConsultationAfterCancel(consult) {
    if (!consult) return 'stopped';
    const snap = consult._preReprocessSnapshot || null;
    const prevEvo = String((snap && snap.evolutionText) || consult.evolutionText || '').trim();
    consult.forceCloudAudioTranscription = false;
    delete consult._preReprocessSnapshot;
    if (prevEvo.length >= 20) {
      consult.status = 'done';
      consult.evolutionText = prevEvo;
      if (snap && snap.rawTranscript) {
        consult.rawTranscript = snap.rawTranscript;
      }
      if (snap && snap.previousEvolutionText !== undefined) {
        consult.previousEvolutionText = snap.previousEvolutionText;
      }
      consult.errorMessage = '';
      consult.updatedAt = Date.now();
      return 'restored';
    }
    consult.status = 'error';
    consult.errorMessage = 'Transcrição cancelada pelo médico. O áudio permanece salvo — clique em "Processar Agora" quando quiser tentar novamente.';
    consult.updatedAt = Date.now();
    return 'stopped';
  }

  async function cancelConsultationProcessing(targetConsultId = null, options = {}) {
    const consultId = targetConsultId || activeProcessingConsultId || state.activeConsultationId;
    if (!consultId) return;
    const forReprocess = Boolean(options && options.forReprocess);

    const banner = document.getElementById('liveProcessingBanner');
    const bannerText = document.getElementById('liveProcessingText');
    const btnCancelBanner = document.getElementById('btnCancelLiveProcessing');

    invalidateConsultationRunToken(consultId);
    if (!forReprocess) {
      cancelledConsultIds.add(consultId);
    }

    // 1. Se este atendimento é o que está rodando AGORA na fila: aborta HTTP + encerra Whisper imediatamente!
    if (activeProcessingConsultId === consultId) {
      if (!forReprocess && bannerText) {
        bannerText.textContent = '🛑 Cancelando transcrição em andamento...';
      }
      if (!forReprocess && btnCancelBanner) {
        btnCancelBanner.style.display = 'none';
      }
      if (activeProcessingAbortController) {
        try { activeProcessingAbortController.abort(); } catch (_) {}
      }
      // Se o Whisper Local estiver rodando neste momento, encerra o worker imediatamente para liberar CPU/GPU!
      if (whisperWorkerInstance && whisperPendingRequests.size > 0) {
        try { whisperWorkerInstance.terminate(); } catch (_) {}
        whisperWorkerInstance = null;
        whisperPendingRequests.forEach(({ reject, timeoutId }) => {
          if (timeoutId) clearTimeout(timeoutId);
          reject(createUserCancelledError());
        });
        whisperPendingRequests.clear();
      }
      return;
    }

    if (forReprocess) return;

    // 2. Se estava apenas aguardando na fila ('queued') ou preso em 'uploading' sem fila ativa: restaura imediatamente!
    const c = await window.ScribeDB.getConsultation(consultId);
    if (!c || (c.status !== 'queued' && c.status !== 'uploading')) {
      cancelledConsultIds.delete(consultId);
      return;
    }
    const mode = restoreConsultationAfterCancel(c);
    await saveConsultationFields(c.id, (cur) => {
      restoreConsultationAfterCancel(cur);
    }, c);
    cancelledConsultIds.delete(consultId);
    if (!state.queueRunning && banner) {
      banner.style.display = 'none';
    }
    await refreshQueueSidebar();
    if (state.activeConsultationId === c.id) {
      await renderActiveConsultationView(c);
    }
    showToast(mode === 'restored'
      ? `🛑 Retranscrição de "${c.patientLabel}" cancelada — evolução anterior mantida intacta!`
      : `🛑 Transcrição de "${c.patientLabel}" cancelada — áudio permanece salvo!`);
  }

  const STAGE1_SILENCE_SENTINEL = '__SILENCE_SEGMENT__';

  function joinStage1SegmentsText(segments, metaOut = null) {
    if (!Array.isArray(segments)) {
      if (metaOut && typeof metaOut === 'object') metaOut.trimmedChars = 0;
      return '';
    }
    const normOverlapLine = (line) => String(line || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/^\s*\[(?:medico|paciente|acompanhante)\]\s*:\s*/i, '')
      .replace(/[^\p{L}\p{N}\s]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

    const stripLeadingOverlapWordsFromLine = (rawLine, wordsToStrip) => {
      const lineStr = String(rawLine || '');
      if (!lineStr || wordsToStrip <= 0) return lineStr;
      const spMatch = lineStr.match(/^(\s*\[(?:M[ÉE]DICO|PACIENTE|ACOMPANHANTE)\]\s*:\s*)/i);
      const speakerPrefix = spMatch ? spMatch[1] : '';
      const body = spMatch ? lineStr.slice(speakerPrefix.length) : lineStr;
      const wordRe = /[\p{L}\p{M}\p{N}]+/gu;
      let count = 0;
      let cutIdx = 0;
      let m;
      while ((m = wordRe.exec(body)) !== null) {
        count++;
        if (count === wordsToStrip) {
          cutIdx = m.index + m[0].length;
          break;
        }
      }
      if (count < wordsToStrip || cutIdx <= 0) return lineStr;
      const tailRaw = body.slice(cutIdx).replace(/^[\s.,;:!?…"')\]—-]+/, '').trim();
      if (!tailRaw) return '';
      return speakerPrefix ? `${speakerPrefix}${tailRaw}` : tailRaw;
    };

    let combined = '';
    let totalTrimmedChars = 0;
    for (const rawSeg of segments) {
      if (rawSeg === STAGE1_SILENCE_SENTINEL) continue;
      const seg = String(rawSeg || '').trim();
      if (!seg) continue;
      if (!combined) {
        combined = seg;
        continue;
      }
      const prevLines = combined.split('\n').map(l => l.trim()).filter(Boolean);
      const segLines = seg.split('\n').map(l => l.trim()).filter(Boolean);
      const lastPrevNorm = normOverlapLine(prevLines[prevLines.length - 1] || '');
      const prevWords = lastPrevNorm ? lastPrevNorm.split(' ').filter(Boolean) : [];
      let dropCount = 0;
      if (lastPrevNorm.length > 0 && segLines.length > 0) {
        for (let k = 0; k < Math.min(2, segLines.length); k++) {
          const curNorm = normOverlapLine(segLines[k]);
          if (!curNorm) break;
          const curWords = curNorm.split(' ').filter(Boolean);
          const isExactLongDuplicate = curNorm.length >= 15 && lastPrevNorm === curNorm;
          let matchedOverlapWords = 0;
          if (!isExactLongDuplicate && prevWords.length >= 4 && curWords.length >= 4) {
            const maxW = Math.min(prevWords.length, curWords.length, 20);
            for (let w = maxW; w >= 4; w--) {
              if (prevWords.slice(-w).join(' ') === curWords.slice(0, w).join(' ')) {
                matchedOverlapWords = w;
                break;
              }
            }
          }
          if (isExactLongDuplicate || (matchedOverlapWords >= 4 && curWords.length <= matchedOverlapWords)) {
            totalTrimmedChars += segLines[k].length;
            dropCount = k + 1;
          } else if (matchedOverlapWords >= 4 && curWords.length > matchedOverlapWords) {
            const trimmedLine = stripLeadingOverlapWordsFromLine(segLines[k], matchedOverlapWords);
            if (!trimmedLine) {
              totalTrimmedChars += segLines[k].length;
              dropCount = k + 1;
            } else {
              totalTrimmedChars += Math.max(0, segLines[k].length - trimmedLine.length);
              segLines[k] = trimmedLine;
            }
            break;
          } else {
            break;
          }
        }
      }
      const keptSeg = (dropCount > 0 ? segLines.slice(dropCount) : segLines).join('\n').trim();
      if (keptSeg) {
        combined = `${combined}\n\n${keptSeg}`;
      }
    }
    if (metaOut && typeof metaOut === 'object') {
      metaOut.trimmedChars = totalTrimmedChars;
    }
    return combined.trim();
  }

  function normalizeTranscriptSpeakerLabels(rawText) {
    let text = String(rawText || '').replace(/\r\n/g, '\n').trim();
    if (!text) return '';
    // Quebra falas caso venham coladas na mesma linha (com ou sem colchetes e com ou sem espaço após ":")
    text = text
      .replace(/([^\n])\s+(\[(?:M[ÉE]DICO|PACIENTE|ACOMPANHANTE)\]\s*:)/gi, '$1\n$2')
      .replace(/([^\n.?!,;]*[.?!,;])\s+((?:M[ée]dic[oa]|Dr\.?|Dra\.?|Doutor(?:a)?|Paciente|Acompanhante|Familiar|Respons[áa]vel|Cuidador(?:a)?|M[ãa]e|Pai)\s*:)/gi, '$1\n$2');
    const lines = text.split('\n').map(line => {
      let l = line.trim();
      if (!l) return '';
      l = l
        .replace(/^(?:[-•*]\s*)?(?:\*{1,2})?(?:\[\s*)?(?:M[ée]dic[oa]|Dr\.?|Dra\.?|Doutor(?:a)?)\s*(?:\]\s*)?\s*:\s*(?:\*{1,2})?\s*/i, '[MÉDICO]: ')
        .replace(/^(?:[-•*]\s*)?(?:\*{1,2})?(?:\[\s*)?(?:Pac(?:iente)?)\s*(?:\]\s*)?\s*:\s*(?:\*{1,2})?\s*/i, '[PACIENTE]: ')
        .replace(/^(?:[-•*]\s*)?(?:\*{1,2})?(?:\[\s*)?(?:Acompanhante|Familiar|Respons[áa]vel|Cuidador(?:a)?|M[ãa]e|Pai)\s*(?:\]\s*)?\s*:\s*(?:\*{1,2})?\s*/i, '[ACOMPANHANTE]: ')
        .replace(/^(\[(?:MÉDICO|PACIENTE|ACOMPANHANTE)\]):(\S)/, '$1: $2')
        .replace(/\b(M[ée]dic[oa]|Paciente|Acompanhante)\s*:(\S)/gi, '$1: $2');
      return l;
    });
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  function hasTranscriptSpeakerLabels(rawText) {
    const norm = normalizeTranscriptSpeakerLabels(rawText);
    if (!norm) return false;
    const matches = norm.match(/(?:^|\n)\[(?:MÉDICO|PACIENTE|ACOMPANHANTE)\]:/gi) || [];
    if (norm.length >= 900) return matches.length >= 2;
    return matches.length >= 1;
  }

  function renderFormattedRawTranscript(el, rawText) {
    if (!el) return;
    const str = String(rawText || '').trim();
    if (!str) {
      el.textContent = '';
      return;
    }
    const norm = normalizeTranscriptSpeakerLabels(str);
    if (!/(?:^|\n)\[(?:MÉDICO|PACIENTE|ACOMPANHANTE)\]:/i.test(norm)) {
      el.textContent = norm;
      return;
    }
    const htmlLines = norm.split('\n').map(line => {
      const t = line.trim();
      if (!t) return '<div style="height:6px;"></div>';
      const mDoc = t.match(/^\[MÉDICO\]:\s*(.*)$/i);
      if (mDoc) {
        return `<div class="tr-turn"><span class="tr-tag tr-tag-doc">Médico: </span><span>${escapeHtml(mDoc[1])}</span></div>`;
      }
      const mPat = t.match(/^\[PACIENTE\]:\s*(.*)$/i);
      if (mPat) {
        return `<div class="tr-turn"><span class="tr-tag tr-tag-pat">Paciente: </span><span>${escapeHtml(mPat[1])}</span></div>`;
      }
      const mComp = t.match(/^\[ACOMPANHANTE\]:\s*(.*)$/i);
      if (mComp) {
        return `<div class="tr-turn"><span class="tr-tag tr-tag-comp">Acompanhante: </span><span>${escapeHtml(mComp[1])}</span></div>`;
      }
      return `<div class="tr-turn">${escapeHtml(t)}</div>`;
    });
    el.innerHTML = htmlLines.join('');
  }

  async function attributeSpeakersToUnlabeledTranscript(rawTranscript, contextInfo = {}, apiKey = '', onProgressMilestone = null, cancelSignal = null) {
    const cleaned = normalizeTranscriptSpeakerLabels(rawTranscript);
    if (!cleaned || cleaned.length < 25) return cleaned;
    if (hasTranscriptSpeakerLabels(cleaned)) return cleaned;
    if (!apiKey) return cleaned;

    if (onProgressMilestone) {
      onProgressMilestone(57, '🗣️ Identificando falas do Médico e do Paciente na transcrição...');
    }

    // Divide em blocos de até ~9000 caracteres para nunca perder conteúdo nem bater teto de saída
    const chunks = [];
    let cursor = 0;
    while (cursor < cleaned.length) {
      let end = Math.min(cleaned.length, cursor + 9000);
      if (end < cleaned.length) {
        const nl = cleaned.lastIndexOf('\n', end);
        const dot = cleaned.lastIndexOf('. ', end);
        const cut = Math.max(nl, dot >= 0 ? dot + 1 : -1);
        if (cut > cursor + 3000) end = cut + 1;
      }
      chunks.push(cleaned.slice(cursor, end).trim());
      cursor = end;
    }

    const outChunks = [];
    for (let idx = 0; idx < chunks.length; idx++) {
      const origChunk = chunks[idx];
      if (!origChunk) continue;
      if (hasTranscriptSpeakerLabels(origChunk)) {
        outChunks.push(origChunk);
        continue;
      }
      const isMonoDictation = contextInfo?.templateId === 'ditado_tecnico';
      const sysText = `Você é um editor médico especialista em diarização de consultas clínicas em português (SUS/APS).
TAREFA ÚNICA: Receber uma transcrição literal sem rótulos de quem falou e apenas QUEBRAR EM FALAS prefixando CADA FALA obrigatoriamente com "[MÉDICO]: ", "[PACIENTE]: " ou "[ACOMPANHANTE]: ".
REGRAS INVIOLÁVEIS:
1. PROIBIDO resumir, corrigir para linguagem indireta ou apagar palavras: mantenha 100% de TODAS as palavras exatas do texto original, mudando APENAS quebras de linha e inserindo os rótulos "[MÉDICO]: ", "[PACIENTE]: " ou "[ACOMPANHANTE]: ".
2. Distinga pelo papel clínico na conversa:
   - "[MÉDICO]: " -> perguntas diagnósticas, explicações, interpretação de exames, descrição de exame físico, prescrições, receitas, doses, orientações e encaminhamentos${isMonoDictation ? ' (se for ditado contínuo do médico, use [MÉDICO]:)' : ''}.
   - "[PACIENTE]: " -> queixas, relatos de sintomas, respostas às perguntas clínicas, histórico de uso dos remédios.
   - "[ACOMPANHANTE]: " -> familiar, mãe, pai ou cuidador falando sobre o paciente.
3. Responda APENAS com a transcrição etiquetada (sem markdown \`\`\`, sem explicações).`;

      const body = {
        contents: [{
          role: 'user',
          parts: [{ text: `${sysText}\n\n=== TRANSCRIÇÃO ORIGINAL (PRESERVAR 100% DAS PALAVRAS E IDENTIFICAR QUEM FALOU) ===\n${origChunk}` }]
        }],
        generationConfig: {
          temperature: 0.0,
          maxOutputTokens: 65536
        }
      };

      try {
        const res = await callGeminiWithFallbackAndRetry(body, apiKey, null, {
          disableThinking: true,
          allowGemmaFallback: true,
          maxRounds: 1,
          fastTimeoutMs: 45000,
          overallTimeoutMs: 90000,
          signal: cancelSignal
        });
        let candidate = extractGeminiCandidateText(res.responseJson)
          .replace(/^```[a-z]*\s*/i, '')
          .replace(/```\s*$/i, '')
          .trim();
        candidate = normalizeTranscriptSpeakerLabels(candidate);
        const origWordsLen = origChunk.replace(/\s+/g, ' ').trim().length;
        const candBodyLen = candidate
          .replace(/\[(?:MÉDICO|PACIENTE|ACOMPANHANTE)\]:\s*/gi, '')
          .replace(/\s+/g, ' ')
          .trim()
          .length;
        if (candidate && hasTranscriptSpeakerLabels(candidate) && candBodyLen >= Math.floor(origWordsLen * 0.85)) {
          outChunks.push(candidate);
        } else {
          outChunks.push(origChunk);
        }
      } catch (diarizeErr) {
        if (diarizeErr?.isUserCancelled || cancelSignal?.aborted) throw diarizeErr;
        outChunks.push(origChunk);
      }
    }

    return outChunks.join('\n\n').trim() || cleaned;
  }

  async function getValidLocalAudioChunks(c) {
    if (!c || !c.id || !window.ScribeDB || !window.ScribeDB.getAudioChunks) return [];
    try {
      const records = await window.ScribeDB.getAudioChunks(c.id);
      const valid = (records || [])
        .filter(ch => ch && ch.blob && ch.blob.size > 0)
        .sort((a, b) => (a.chunkIndex || 0) - (b.chunkIndex || 0));
      if (valid.length > 0) {
        const totalBytes = valid.reduce((sum, ch) => sum + (ch.blob.size || 0), 0);
        if (!c.chunkCount || c.audioDeleted || c.chunkCount !== valid.length || c.audioBytes !== totalBytes) {
          c.chunkCount = valid.length;
          c.audioBytes = totalBytes;
          c.audioDeleted = false;
          window.ScribeDB.saveConsultation(c).catch(() => {});
        }
      }
      return valid;
    } catch (_) {
      return [];
    }
  }

  function isStage1TranscriptComplete(c) {
    if (!c || c.forceCloudAudioTranscription) return false;
    const raw = String(c.rawTranscript || '').trim();
    const prev = String(c.previousRawTranscript || '').trim();
    if (raw.length < 30 || (prev && raw.length <= prev.length + 20)) return false;
    if (c._stage1Complete === false) return false;
    if (Array.isArray(c._stage1SegmentStates) && c._stage1SegmentStates.length > 0) {
      if (c._stage1SegmentStates.some(st => !st || st.status === 'pending' || st.status === 'failed' || st.status === 'truncated')) {
        return false;
      }
    }
    if (Array.isArray(c._stage1CompletedSegments) && c._stage1CompletedSegments.length > 0) {
      if (!c._stage1CompletedSegments.every(s => s && String(s).trim().length >= 5)) return false;
    }
    if (c.chunkCount > 0 && !c.audioDeleted && (c.durationSeconds || 0) >= 120) {
      const newChars = prev ? Math.max(0, raw.length - prev.length) : raw.length;
      const minExpectedChars = Math.min(600, Math.round((c.durationSeconds || 0) * 2.5));
      if (newChars < minExpectedChars) return false;
    }
    return true;
  }

  function isAutoResumableQueueError(err) {
    if (!err || err.isUserCancelled) return false;
    const msg = String(err.message || err || '');
    if (!msg) return false;
    if (/Credencial de API inv|Cota di[áa]ria atingida|cancelad[oa]\s+pel[oa]\s+m[ée]dic/i.test(msg)) return false;
    return /503|429|limite|limit|quota|timeout|tempo\s+limite|interrompida\s+na\s+parte|fala\s+aud[íi]vel|vazia\s+ou\s+incompleta|estrutura\s+cl[íi]nica|network|fetch|conex|high\s+demand|overloaded|unavailable|tentando\s+retomar/i.test(msg);
  }

  // --- FILA ASSÍNCRONA EM SEGUNDO PLANO ---
  async function processQueueInBackground() {
    if (state.queueRunning) return;
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      openApiKeyModal();
      return;
    }

    state.queueRunning = true;
    updateDocumentTitle();

    const banner = document.getElementById('liveProcessingBanner');
    const bannerText = document.getElementById('liveProcessingText');
    const pctBadge = document.getElementById('liveProcessingPercentBadge');
    const barWrap = document.getElementById('liveProcessingBarWrap');
    const barFill = document.getElementById('liveProcessingBarFill');
    const spinner = document.getElementById('liveProcSpinner');
    const btnCancelBanner = document.getElementById('btnCancelLiveProcessing');
    let elapsedSec = 0;
    let procInterval = null;

    try {
      while (true) {
        const all = await window.ScribeDB.getAllConsultations();
        const queuedItems = [...all].reverse().filter(c => c.status === 'queued');
        const nextItem = queuedItems[0];
        if (!nextItem) break;

        if (cancelledConsultIds.has(nextItem.id)) {
          cancelledConsultIds.delete(nextItem.id);
          restoreConsultationAfterCancel(nextItem);
          await window.ScribeDB.saveConsultation(nextItem);
          await refreshQueueSidebar();
          if (state.activeConsultationId === nextItem.id) {
            await renderActiveConsultationView(nextItem);
          }
          continue;
        }

        activeProcessingConsultId = nextItem.id;
        activeProcessingAbortController = new AbortController();
        const currentRunToken = issueConsultationRunToken(nextItem.id);
        activeProcessingRunToken = currentRunToken;

        nextItem.status = 'uploading';
        nextItem.errorMessage = '';
        await saveConsultationFields(nextItem.id, (cur) => {
          if (!isRunTokenStillValid(nextItem.id, currentRunToken)) return false;
          cur.status = 'uploading';
          cur.errorMessage = '';
          cur.updatedAt = Date.now();
        }, nextItem);
        await refreshQueueSidebar();

        elapsedSec = 0;
        const extraQueueCount = Math.max(0, queuedItems.length - 1);
        // Tempo estimado adaptativo conforme a duração da gravação e quantidade de exames anexados
        const estTotalSec = Math.max(10, Math.min(35, Math.round((nextItem.durationSeconds || 60) / 28) + 9 + (nextItem.examFileCount || 0) * 3));

        updateLiveProcessingUI({
          consultId: nextItem.id,
          patientLabel: nextItem.patientLabel,
          percent: 5,
          stageLabel: getStageDescriptionForPercent(5),
          elapsedSec: 0,
          extraQueueCount,
          modelStatus: ''
        });

        if (state.activeConsultationId === nextItem.id) {
          await renderActiveConsultationView(nextItem);
        }

        if (procInterval) clearInterval(procInterval);
        procInterval = setInterval(() => {
          elapsedSec += 1;
          const prevPct = state.activeProcessingProgress?.percent || 5;
          const existingCustomStage = state.activeProcessingProgress?.customStageLabel || '';
          const isWhisperRunning = /Whisper|Decodificando|Baixando|Bloco\s+\d+/i.test(existingCustomStage);

          // Limites reais por fase: a barra NUNCA dispara até 94% sem que a etapa real tenha avançado!
          let nextPct = prevPct;
          if (!isWhisperRunning) {
            let phaseCeiling = 14;
            if (prevPct >= 88) {
              phaseCeiling = 96;
            } else if (prevPct >= 60) {
              phaseCeiling = 84;
            } else if (prevPct >= 15) {
              phaseCeiling = 55;
            }
            if (prevPct < phaseCeiling) {
              const span = phaseCeiling - prevPct;
              const trickleStep = span > 15 ? 2 : 1;
              nextPct = Math.min(phaseCeiling, prevPct + trickleStep);
            }
          }

          updateLiveProcessingUI({
            consultId: nextItem.id,
            patientLabel: nextItem.patientLabel,
            percent: nextPct,
            stageLabel: existingCustomStage || getStageDescriptionForPercent(nextPct),
            customStageLabel: existingCustomStage,
            elapsedSec: Math.floor(elapsedSec),
            extraQueueCount,
            modelStatus: state.activeProcessingProgress?.modelStatus || ''
          });
        }, 1000);

        try {
          const MAX_IN_QUEUE_AUTO_RESUMES = 3;
          const AUTO_RESUME_DELAYS_SEC = [6, 12, 20];
          let result = null;
          for (let resumeAttempt = 0; ; resumeAttempt++) {
            try {
              result = await processSingleConsultationWithGemini(nextItem, apiKey, (milestonePct, customStage, modelInfo) => {
                if (!isRunTokenStillValid(nextItem.id, currentRunToken) || cancelledConsultIds.has(nextItem.id) || activeProcessingAbortController?.signal?.aborted) return;
                const prevPct = state.activeProcessingProgress?.percent || 0;
                const currentPct = (milestonePct !== null && milestonePct !== undefined)
                  ? Math.max(prevPct, milestonePct)
                  : prevPct;
                const resolvedCustomStage = (customStage !== null && customStage !== undefined)
                  ? customStage
                  : (state.activeProcessingProgress?.customStageLabel || '');
                updateLiveProcessingUI({
                  consultId: nextItem.id,
                  patientLabel: nextItem.patientLabel,
                  percent: currentPct,
                  stageLabel: resolvedCustomStage || getStageDescriptionForPercent(currentPct),
                  customStageLabel: resolvedCustomStage,
                  elapsedSec: Math.floor(elapsedSec),
                  extraQueueCount,
                  modelStatus: modelInfo !== undefined ? modelInfo : (state.activeProcessingProgress?.modelStatus || '')
                });
              }, activeProcessingAbortController.signal, currentRunToken);
              break;
            } catch (attemptErr) {
              if (!isRunTokenStillValid(nextItem.id, currentRunToken) || attemptErr?.isUserCancelled || cancelledConsultIds.has(nextItem.id) || activeProcessingAbortController?.signal?.aborted) {
                throw attemptErr;
              }
              if (resumeAttempt >= MAX_IN_QUEUE_AUTO_RESUMES || !isAutoResumableQueueError(attemptErr)) {
                throw attemptErr;
              }
              // Recarrega checkpoints já gravados (partes concluídas da Etapa 1 ou transcrição pronta) para continuar exatamente de onde parou!
              const freshCheckpoint = await window.ScribeDB.getConsultation(nextItem.id).catch(() => null);
              if (freshCheckpoint) {
                Object.assign(nextItem, freshCheckpoint);
              }
              const waitSec = AUTO_RESUME_DELAYS_SEC[resumeAttempt] || 15;
              const prevPct = state.activeProcessingProgress?.percent || 15;
              pushTechnicalError('queue-auto-resume', `Tentativa ${resumeAttempt + 1}/${MAX_IN_QUEUE_AUTO_RESUMES}: ${attemptErr.message || attemptErr}`);
              for (let rem = waitSec; rem >= 1; rem--) {
                if (!isRunTokenStillValid(nextItem.id, currentRunToken) || cancelledConsultIds.has(nextItem.id) || activeProcessingAbortController?.signal?.aborted) {
                  throw createUserCancelledError();
                }
                updateLiveProcessingUI({
                  consultId: nextItem.id,
                  patientLabel: nextItem.patientLabel,
                  percent: prevPct,
                  stageLabel: `Oscilação temporária — retomando automaticamente de onde parou em ${rem}s (${resumeAttempt + 1}/${MAX_IN_QUEUE_AUTO_RESUMES})...`,
                  customStageLabel: `Retomando automaticamente em ${rem}s (${resumeAttempt + 1}/${MAX_IN_QUEUE_AUTO_RESUMES})...`,
                  elapsedSec: Math.floor(elapsedSec),
                  extraQueueCount,
                  modelStatus: ''
                });
                await sleepWithSignal(1000, activeProcessingAbortController.signal);
              }
            }
          }
          if (procInterval) clearInterval(procInterval);
          if (!isRunTokenStillValid(nextItem.id, currentRunToken)) {
            console.info(`[Queue] Resultado antigo descartado para consulta (runToken invalidado).`);
            continue;
          }
          if (cancelledConsultIds.has(nextItem.id) || activeProcessingAbortController?.signal?.aborted) {
            throw createUserCancelledError();
          }

          updateLiveProcessingUI({
            consultId: nextItem.id,
            patientLabel: nextItem.patientLabel,
            percent: 100,
            stageLabel: '✅ Evolução 100% transcrita e organizada!',
            elapsedSec: Math.max(1, Math.round(elapsedSec)),
            extraQueueCount,
            modelStatus: ''
          });

          const patchedDone = await saveConsultationFields(nextItem.id, (cur) => {
            if (!isRunTokenStillValid(nextItem.id, currentRunToken)) return false;
            cur.status = 'done';
            cur._stage1Complete = result.stage1Complete !== false;
            delete cur._preReprocessSnapshot;
            try {
              const oldEvo = String(cur.evolutionText || '').trim();
              if (oldEvo.length >= 100 && oldEvo !== String(result.evolutionText || '').trim()) {
                cur.evolutionBackups = [{ at: Date.now(), text: oldEvo }, ...(cur.evolutionBackups || [])].slice(0, 3);
              }
            } catch (_) {}
            cur.evolutionText = result.evolutionText;
            cur.cidCiapCodes = result.cidCiapCodes || [];
            const prevRawKept = String(cur.previousRawTranscript || '');
            const newRaw = String(result.rawTranscript || '');
            const existingAppendedIds = Array.isArray(cur._appendedSegmentIds) ? cur._appendedSegmentIds : [];
            const newAppendedIds = Array.isArray(result.appendedSegmentIds) ? result.appendedSegmentIds : [];
            const mergedAppendedIds = [...new Set([...existingAppendedIds, ...newAppendedIds])];
            const prevAnchor = computeTranscriptAnchorHash(prevRawKept);
            const newAnchor = computeTranscriptAnchorHash(newRaw);
            const alreadyContainsPrev = Boolean(result.includesPreviousRaw)
              || Boolean(prevAnchor && newAnchor && prevAnchor === newAnchor)
              || Boolean(prevAnchor && mergedAppendedIds.includes(prevAnchor));
            cur.rawTranscript = (prevRawKept && !alreadyContainsPrev)
              ? `${prevRawKept}\n\n--- [CONTINUAÇÃO DO ATENDIMENTO] ---\n${newRaw}`
              : newRaw;
            cur._appendedSegmentIds = mergedAppendedIds;
            if (Array.isArray(result.stage1SegmentStates)) cur._stage1SegmentStates = result.stage1SegmentStates;
            if (Array.isArray(result.stage1CompletedSegments)) cur._stage1CompletedSegments = result.stage1CompletedSegments;
            if (result.stage1AudioSignature !== undefined) cur._stage1AudioSignature = result.stage1AudioSignature;
            cur.soapParts = result.soapParts;
            cur.auditAlerts = result.auditAlerts || [];
            cur.suggestedSpecialty = result.suggestedSpecialty || '';
            cur.tokensUsed = result.tokensUsed || 0;
            cur.modelUsed = result.modelUsed || '';
            if (result.diagTelemetry) {
              cur._diagTelemetry = result.diagTelemetry;
            }
            cur.updatedAt = Date.now();
          }, nextItem);
          if (!patchedDone && !isRunTokenStillValid(nextItem.id, currentRunToken)) {
            console.info(`[Queue] Gravação final descartada por runToken invalidado.`);
            continue;
          }
          const savedItem = patchedDone || nextItem;
          Object.assign(nextItem, savedItem);
          if (state.activeConsultationId === nextItem.id) {
            await renderActiveConsultationView(nextItem);
          }

          addDailyTokenUsage(result.tokensUsed || 0);
          const qBadge = document.getElementById('queueTotalBadge');
          if (qBadge) {
            qBadge.classList.add('badge-just-done');
            clearTimeout(qBadge._doneTimer);
            qBadge._doneTimer = setTimeout(() => qBadge.classList.remove('badge-just-done'), 4500);
          }
          if (nextItem.auditAlerts && nextItem.auditAlerts.length > 0) {
            showToast(`⚠️ ${nextItem.patientLabel} concluído com aviso: ${nextItem.auditAlerts.join(' • ')}`, 'warn');
          } else {
            showToast(`✅ 100% — Evolução pronta: ${nextItem.patientLabel}`, 'success');
          }

          if (state.autoCloudSync || getSavedSyncPin()) {
            pushConsultationsToCloud(true).catch(() => {});
          }

          if (banner && bannerText) {
            banner.classList.remove('is-error');
            banner.classList.add('is-success');
            if (spinner) spinner.style.display = 'none';
            if (btnCancelBanner) btnCancelBanner.style.display = 'none';
            if (pctBadge) {
              pctBadge.style.background = 'var(--success)';
              pctBadge.textContent = '100%';
            }
            if (barFill) barFill.style.width = '100%';
            const alertBadgeHtml = (nextItem.auditAlerts && nextItem.auditAlerts.length > 0)
              ? ` <span class="q-status st-err" style="margin-left:6px;">${escapeHtml(nextItem.auditAlerts.join(' · '))}</span>`
              : '';
            bannerText.innerHTML = `Prontuário de <strong>${escapeHtml(nextItem.patientLabel)}</strong> concluído em ${Math.max(1, Math.round(elapsedSec))}s${alertBadgeHtml} <button type="button" id="btnBannerOpenFinished" class="btn btn-secondary btn-sm" style="margin-left:8px;">Abrir evolução</button>`;
            document.getElementById('btnBannerOpenFinished')?.addEventListener('click', () => {
              selectConsultationToView(nextItem.id);
            });
            setTimeout(() => {
              if (!state.queueRunning && banner) banner.style.display = 'none';
            }, 8000);
          }
        } catch (err) {
          if (procInterval) clearInterval(procInterval);
          if (btnCancelBanner) btnCancelBanner.style.display = 'none';

          if (!isRunTokenStillValid(nextItem.id, currentRunToken)) {
            console.info('[Queue] Erro/cancelamento de execução substituída descartado silenciosamente.');
          } else if (err?.isUserCancelled || cancelledConsultIds.has(nextItem.id) || activeProcessingAbortController?.signal?.aborted) {
            const patchedCancel = await saveConsultationFields(nextItem.id, (cur) => {
              if (!isRunTokenStillValid(nextItem.id, currentRunToken)) return false;
              restoreConsultationAfterCancel(cur);
            }, nextItem);
            const cancelMode = patchedCancel ? (patchedCancel.status === 'done' ? 'restored' : 'stopped') : restoreConsultationAfterCancel(nextItem);
            if (banner) banner.style.display = 'none';
            showToast(cancelMode === 'restored'
              ? `Reprocessamento de "${nextItem.patientLabel}" cancelado — evolução anterior preservada`
              : `Processamento de "${nextItem.patientLabel}" cancelado — registro salvo`);
          } else {
            console.error('Erro ao processar consulta na fila:', err);
            pushTechnicalError('queue-process', `${nextItem.templateId || 'geral'}: ${err?.message || err}`);
            const retryConsultId = nextItem.id;
            const errMsgFinal = err.message || 'Falha na conexão ou limite da API';
            await saveConsultationFields(retryConsultId, (cur) => {
              if (!isRunTokenStillValid(retryConsultId, currentRunToken)) return false;
              if (cur._preReprocessSnapshot) {
                cur.rawTranscript = cur.rawTranscript || cur._preReprocessSnapshot.rawTranscript || '';
                cur.evolutionText = cur.evolutionText || cur._preReprocessSnapshot.evolutionText || '';
              }
              cur.status = 'error';
              cur.errorMessage = errMsgFinal;
              cur.updatedAt = Date.now();
            }, nextItem);
            if (banner && bannerText) {
              const bannerStepsEl = document.getElementById('liveProcessingStepsRow');
              if (bannerStepsEl) bannerStepsEl.style.display = 'none';
              banner.classList.remove('is-success');
              banner.classList.add('is-error');
              if (spinner) spinner.style.display = 'none';
              if (pctBadge) {
                pctBadge.style.background = 'var(--danger)';
                pctBadge.textContent = 'Pausa';
              }
              if (barWrap) barWrap.style.display = 'none';
              bannerText.innerHTML = `Pausa no envio de <strong>${escapeHtml(nextItem.patientLabel)}</strong>: ${escapeHtml(errMsgFinal)} <button type="button" id="btnBannerRetryNow" class="btn btn-secondary btn-sm" style="margin-left:8px;">Reenviar</button>`;
              document.getElementById('btnBannerRetryNow')?.addEventListener('click', async () => {
                await saveConsultationFields(retryConsultId, (fresh) => {
                  fresh.status = 'queued';
                  fresh.errorMessage = '';
                  const hasFreshStage1Transcript = isStage1TranscriptComplete(fresh);
                  const hasPartialCheckpoints = Array.isArray(fresh._stage1CompletedSegments) && fresh._stage1CompletedSegments.some(Boolean);
                  const hasStateCheckpoints = Array.isArray(fresh._stage1SegmentStates) && fresh._stage1SegmentStates.some(s => s && (s.status === 'ok' || s.status === 'silence'));
                  if (fresh.chunkCount > 0 && !hasFreshStage1Transcript && !hasPartialCheckpoints && !hasStateCheckpoints) {
                    if (fresh.previousRawTranscript && fresh.previousRawTranscript.length >= 50) {
                      fresh.previousEvolutionText = '';
                    }
                    fresh.rawTranscript = fresh.previousRawTranscript || '';
                  }
                  fresh.updatedAt = Date.now();
                });
                await refreshQueueSidebar();
                processQueueInBackground();
              });
            }
          }
        } finally {
          if (activeProcessingRunToken === currentRunToken) {
            activeProcessingConsultId = null;
            activeProcessingAbortController = null;
            activeProcessingRunToken = null;
          }
          cancelledConsultIds.delete(nextItem.id);
        }

        state.activeProcessingProgress = null;
        await refreshQueueSidebar();
        if (state.activeConsultationId === nextItem.id) {
          const updated = await window.ScribeDB.getConsultation(nextItem.id);
          await renderActiveConsultationView(updated);
        }
      }
    } finally {
      if (procInterval) clearInterval(procInterval);
      if (btnCancelBanner) btnCancelBanner.style.display = 'none';
      activeProcessingConsultId = null;
      activeProcessingAbortController = null;
      activeProcessingRunToken = null;
      state.activeProcessingProgress = null;
      state.queueRunning = false;
      updateDocumentTitle();
    }
  }

  // =========================================================================
  // WHISPER LOCAL NO NAVEGADOR (WEBGPU / WASM — INDEPENDENTE POR COMPUTADOR)
  // =========================================================================
  let whisperWorkerInstance = null;
  let whisperReqSeq = 0;
  const whisperPendingRequests = new Map();
  let whisperCachedCaps = null;
  let lastGeminiAudioOverloadAt = 0;

  // Modos de transcrição de áudio salvos por computador:
  // 'cloud'   -> Somente Gemini (Nuvem)
  // 'auto'    -> Automático Inteligente (usa Gemini e alterna sozinho p/ Whisper se 503/limite/consulta >50 min)
  // 'whisper' -> Sempre Whisper Local primeiro (com fallback automático p/ Gemini se falhar)
  function getAudioEngineMode() {
    const saved = localStorage.getItem('ubs_audio_engine_mode');
    if (saved === 'cloud' || saved === 'auto' || saved === 'whisper') return saved;
    if (localStorage.getItem('ubs_whisper_enabled') === 'true') return 'whisper';
    return 'cloud';
  }

  function setAudioEngineMode(mode) {
    const safe = (mode === 'auto' || mode === 'whisper') ? mode : 'cloud';
    safeLocalStorageSet('ubs_audio_engine_mode', safe);
    safeLocalStorageSet('ubs_whisper_enabled', safe === 'whisper' ? 'true' : 'false');
    updateWhisperModeUI();
  }

  function isLocalWhisperEnabled() {
    return getAudioEngineMode() === 'whisper';
  }

  function isAutoAudioFallbackEnabled() {
    return getAudioEngineMode() === 'auto';
  }

  function setLocalWhisperEnabled(enabled) {
    setAudioEngineMode(enabled ? 'whisper' : 'cloud');
  }

  function getLocalWhisperProfileSetting() {
    const p = localStorage.getItem('ubs_whisper_profile');
    return (p === 'auto' || p === 'base' || p === 'small' || p === 'turbo' || p === 'turbo_compact') ? p : 'auto';
  }

  function getRecommendedWhisperProfileForThisPC() {
    const caps = whisperCachedCaps || { hasWebGpu: false, hasF16: false, isStrongGpu: false, ramGB: 0, cores: 0 };
    if (caps.isStrongGpu) {
      // Com WebGPU FP16 forte (Mac M1-M5 ou PC com GPU dedicada moderna): Turbo Intermediário (~540 MB)
      if (caps.ramGB && caps.ramGB <= 4) return 'small';
      return 'turbo_compact';
    }
    if (caps.hasWebGpu) {
      // WebGPU básica sem F16: Small (~240 MB)
      return 'small';
    }
    // Sem GPU WebGPU (PC típico de UBS/clínica em CPU/WASM): Whisper Base (~75 MB) para áudios curtos
    return 'base';
  }

  function getLocalWhisperProfile() {
    const setting = getLocalWhisperProfileSetting();
    if (setting === 'auto') {
      return getRecommendedWhisperProfileForThisPC();
    }
    return setting;
  }

  function setLocalWhisperProfile(profile) {
    const safe = (profile === 'auto' || profile === 'base' || profile === 'small' || profile === 'turbo' || profile === 'turbo_compact') ? profile : 'auto';
    safeLocalStorageSet('ubs_whisper_profile', safe);
    updateWhisperModeUI();
  }

  function formatWhisperProfileLabel(profileKey) {
    if (profileKey === 'auto') {
      const rec = getRecommendedWhisperProfileForThisPC();
      return `Automático (${formatWhisperProfileLabel(rec)})`;
    }
    if (profileKey === 'base') return 'Whisper Base (~75 MB • CPU)';
    if (profileKey === 'small') return 'Whisper Small (~240 MB)';
    if (profileKey === 'turbo') return 'Whisper Turbo FP16 (~1,4 GB)';
    return 'Whisper Turbo Intermediário (~540 MB)';
  }

  function updateWhisperModeUI() {
    const mode = getAudioEngineMode();
    const setting = getLocalWhisperProfileSetting();
    const effective = getLocalWhisperProfile();
    const topBtn = document.getElementById('btnToggleWhisperMode');
    if (topBtn) {
      topBtn.classList.remove('whisper-active', 'auto-active');
      if (mode === 'whisper') {
        topBtn.textContent = 'Local';
        topBtn.classList.add('whisper-active');
        topBtn.title = `Motor Local (${formatWhisperProfileLabel(effective)}) — fallback para Nuvem se falhar`;
      } else if (mode === 'auto') {
        topBtn.textContent = 'Auto';
        topBtn.classList.add('auto-active');
        topBtn.title = `Modo Automático: Nuvem com alternância para ${formatWhisperProfileLabel(effective)} em caso de limite`;
      } else {
        topBtn.textContent = 'Nuvem';
        topBtn.title = 'Motor em Nuvem (Gemini) — clique para alternar para Automático ou Local';
      }
    }
    const modeSel = document.getElementById('audioEngineModeSelect');
    if (modeSel) modeSel.value = mode;
    const sel = document.getElementById('whisperProfileSelect');
    if (sel) sel.value = setting;
  }

  function getOrCreateWhisperWorker() {
    if (whisperWorkerInstance) return whisperWorkerInstance;
    const worker = new Worker('whisper-worker.js?v=20261218_125', { type: 'module' });
    worker.onmessage = (event) => {
      const msg = event.data || {};
      const entry = whisperPendingRequests.get(msg.requestId);
      if (!entry) return;
      if (msg.type === 'download_progress' || msg.type === 'status') {
        if (typeof entry.resetTimeout === 'function') entry.resetTimeout();
        if (typeof entry.onProgress === 'function') entry.onProgress(msg);
        return;
      }
      if (entry.timeoutId) clearTimeout(entry.timeoutId);
      whisperPendingRequests.delete(msg.requestId);
      if (msg.type === 'error') {
        entry.reject(new Error(msg.message || 'Erro no Whisper Local'));
      } else {
        entry.resolve(msg);
      }
    };
    worker.onerror = (err) => {
      const message = err?.message || 'Erro ao executar o Web Worker do Whisper Local';
      for (const [, entry] of whisperPendingRequests.entries()) {
        if (entry.timeoutId) clearTimeout(entry.timeoutId);
        entry.reject(new Error(message));
      }
      whisperPendingRequests.clear();
      try { worker.terminate(); } catch (_) {}
      if (whisperWorkerInstance === worker) whisperWorkerInstance = null;
    };
    whisperWorkerInstance = worker;
    return worker;
  }

  let whisperIdleUnloadTimer = null;

  function clearWhisperIdleUnloadTimer() {
    if (whisperIdleUnloadTimer) {
      clearTimeout(whisperIdleUnloadTimer);
      whisperIdleUnloadTimer = null;
    }
  }

  // Mantém o Whisper aquecido na RAM durante todo o plantão (25 min de inatividade sem gravar nem transcrever)
  // para que NUNCA precise recarregar o modelo entre um paciente e outro!
  function scheduleWhisperIdleUnload(delayMs = 25 * 60 * 1000) {
    clearWhisperIdleUnloadTimer();
    whisperIdleUnloadTimer = setTimeout(async () => {
      whisperIdleUnloadTimer = null;
      if (!whisperWorkerInstance) return;
      if (whisperPendingRequests.size > 0 || state.queueRunning || state.isRecording) {
        scheduleWhisperIdleUnload(10 * 60 * 1000);
        return;
      }
      await unloadWhisperWorker();
    }, delayMs);
  }

  async function requestPersistentWhisperStorage() {
    try {
      if (navigator.storage && typeof navigator.storage.persist === 'function') {
        await navigator.storage.persist();
      }
    } catch (_) {}
  }

  async function getLocalWhisperCacheSummary() {
    try {
      if (typeof caches === 'undefined') return { onnxCount: 0, totalMB: 0 };
      const cache = await caches.open('transformers-cache');
      const keys = await cache.keys();
      let onnxCount = 0;
      let totalBytes = 0;
      for (const req of keys) {
        const u = String(req?.url || '');
        if (/whisper/i.test(u) && /\.onnx/i.test(u)) {
          onnxCount++;
          try {
            const resp = await cache.match(req);
            const cl = Number(resp?.headers?.get('content-length') || 0);
            totalBytes += cl;
          } catch (_) {}
        }
      }
      return { onnxCount, totalMB: Math.round(totalBytes / 1048576) };
    } catch (_) {
      return { onnxCount: 0, totalMB: 0 };
    }
  }

  function sendWhisperWorkerRequest(payload, transferables = [], onProgress = null, timeoutMs = 45000) {
    if (payload && payload.type !== 'unload') {
      clearWhisperIdleUnloadTimer();
    }
    return new Promise((resolve, reject) => {
      try {
        const worker = getOrCreateWhisperWorker();
        const requestId = ++whisperReqSeq;
        const entry = { resolve, reject, onProgress, timeoutId: null, resetTimeout: null };
        const armTimer = () => {
          if (entry.timeoutId) clearTimeout(entry.timeoutId);
          if (timeoutMs > 0) {
            entry.timeoutId = setTimeout(() => {
              whisperPendingRequests.delete(requestId);
              // Encerra o worker travado para liberar GPU/RAM imediatamente e permitir fallback limpo ao Gemini!
              try { worker.terminate(); } catch (_) {}
              if (whisperWorkerInstance === worker) whisperWorkerInstance = null;
              for (const [, other] of whisperPendingRequests.entries()) {
                if (other.timeoutId) clearTimeout(other.timeoutId);
                other.reject(new Error('Whisper Local travou/excedeu o tempo limite.'));
              }
              whisperPendingRequests.clear();
              reject(new Error(`Tempo limite excedido no Whisper Local (${Math.round(timeoutMs / 1000)}s sem resposta).`));
            }, timeoutMs);
          }
        };
        entry.resetTimeout = armTimer;
        armTimer();
        whisperPendingRequests.set(requestId, entry);
        worker.postMessage({ ...payload, requestId }, transferables);
      } catch (e) {
        reject(e);
      }
    });
  }

  async function unloadWhisperWorker() {
    clearWhisperIdleUnloadTimer();
    if (!whisperWorkerInstance) return;
    try {
      await sendWhisperWorkerRequest({ type: 'unload' }, [], null, 5000);
    } catch (_) {}
    for (const [, entry] of whisperPendingRequests.entries()) {
      if (entry.timeoutId) clearTimeout(entry.timeoutId);
    }
    try { whisperWorkerInstance.terminate(); } catch (_) {}
    whisperWorkerInstance = null;
    whisperPendingRequests.clear();
  }

  async function checkWhisperCapabilitiesUI() {
    const badge = document.getElementById('whisperHardwareBadge');
    try {
      let hasWebGpu = false;
      let hasF16 = false;
      let isStrongGpu = false;
      const ramGB = Number(navigator.deviceMemory || 0);
      const cores = Number(navigator.hardwareConcurrency || 0);
      if (navigator.gpu) {
        const adapter = await navigator.gpu.requestAdapter();
        if (adapter) {
          hasF16 = Boolean(adapter.features && adapter.features.has('shader-f16'));
          const maxBuf = Number(adapter.limits?.maxBufferSize || 0);
          const infoDesc = String(adapter.info?.description || adapter.info?.architecture || adapter.info?.vendor || '');
          const isSoftwareOrWeak = /swiftshader|llvmpipe|microsoft\s+basic|warp|software/i.test(infoDesc)
            || Boolean(adapter.isFallbackAdapter)
            || (maxBuf > 0 && maxBuf < 512 * 1024 * 1024);
          hasWebGpu = !isSoftwareOrWeak;
          isStrongGpu = Boolean(hasWebGpu && hasF16);
        }
      }
      whisperCachedCaps = { hasWebGpu, hasF16, isStrongGpu, ramGB, cores };
      const recProfile = getRecommendedWhisperProfileForThisPC();
      const recLabel = formatWhisperProfileLabel(recProfile);

      // Atualiza o texto da opção "Automático" no seletor para mostrar exatamente qual modelo foi escolhido para este PC
      const sel = document.getElementById('whisperProfileSelect');
      if (sel && sel.options && sel.options[0] && sel.options[0].value === 'auto') {
        sel.options[0].textContent = isStrongGpu
          ? `✨ Automático (Indicado p/ este PC: ${recLabel})`
          : (hasWebGpu
              ? `✨ Automático (GPU básica: ${recLabel} — prefira ☁️ Gemini p/ longos)`
              : `✨ Automático (CPU apenas: Whisper Base p/ curtos — recomendado ☁️ Gemini)`);
      }

      if (badge) {
        if (isStrongGpu) {
          badge.textContent = `⚡ WebGPU FP16 • Indicado: ${recLabel}`;
        } else if (hasWebGpu) {
          badge.textContent = `⚡ WebGPU básica • Recomendado: ☁️ Gemini (ou Small curto)`;
        } else {
          badge.textContent = `💻 CPU apenas (sem WebGPU) • Recomendado: ☁️ Gemini (ou Base p/ curtos)`;
        }
      }
      const statusTextEl = document.getElementById('whisperConfigStatusText');
      if (statusTextEl && !document.getElementById('btnPreloadWhisper')?.disabled) {
        const cacheInfo = await getLocalWhisperCacheSummary();
        if (cacheInfo.onnxCount >= 2) {
          const mbText = cacheInfo.totalMB > 0 ? ` (~${cacheInfo.totalMB} MB)` : '';
          statusTextEl.innerHTML = `💾 <strong>Cache local salvo neste navegador${mbText}!</strong> O Whisper já fica pronto em memória durante o plantão (sem baixar novamente). Se não gostar da transcrição de algum paciente, use <strong>"☁️ Re-transcrever no Gemini"</strong>.`;
        }
      }
      updateWhisperModeUI();
    } catch (_) {
      whisperCachedCaps = { hasWebGpu: false, hasF16: false, isStrongGpu: false, ramGB: 0, cores: 0 };
      if (badge) badge.textContent = '⚠️ PC sem GPU forte — Recomendado: ☁️ Gemini (nuvem)';
    }
  }

  let whisperDownloadCancelled = false;

  function cancelLocalWhisperDownload() {
    whisperDownloadCancelled = true;
    if (whisperWorkerInstance) {
      try { whisperWorkerInstance.terminate(); } catch (_) {}
      whisperWorkerInstance = null;
    }
    for (const [, entry] of whisperPendingRequests.entries()) {
      if (entry.timeoutId) clearTimeout(entry.timeoutId);
      entry.reject(new Error('CANCELLED_BY_USER'));
    }
    whisperPendingRequests.clear();

    const btn = document.getElementById('btnPreloadWhisper');
    const btnCancel = document.getElementById('btnCancelWhisperDownload');
    const progWrap = document.getElementById('whisperDownloadProgressWrap');
    const progLabel = document.getElementById('whisperProgressLabel');
    const statusText = document.getElementById('whisperConfigStatusText');

    if (btn) {
      btn.disabled = false;
      btn.textContent = '⬇️ Baixar / Testar Whisper Agora';
    }
    if (btnCancel) btnCancel.style.display = 'none';
    if (progWrap) progWrap.style.display = 'none';
    if (progLabel) progLabel.textContent = '';
    if (statusText) {
      statusText.innerHTML = '⏹️ <strong>Download interrompido.</strong> Você pode escolher outro perfil acima (ex.: <strong>Intermediário ~540 MB</strong> ou <strong>Leve ~240 MB</strong>) ou continuar usando o Gemini normalmente.';
    }
    showToast('⏹️ Download do Whisper cancelado!');
  }

  async function preloadLocalWhisperModel() {
    whisperDownloadCancelled = false;
    if (!whisperCachedCaps) {
      await checkWhisperCapabilitiesUI();
    }
    const profile = getLocalWhisperProfile();
    const label = formatWhisperProfileLabel(profile);
    const btn = document.getElementById('btnPreloadWhisper');
    const btnCancel = document.getElementById('btnCancelWhisperDownload');
    const progWrap = document.getElementById('whisperDownloadProgressWrap');
    const progLabel = document.getElementById('whisperProgressLabel');
    const progPct = document.getElementById('whisperProgressPct');
    const progFill = document.getElementById('whisperProgressBarFill');
    const statusText = document.getElementById('whisperConfigStatusText');

    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Carregando...';
    }
    if (btnCancel) btnCancel.style.display = 'inline-flex';
    if (progWrap) progWrap.style.display = 'block';
    if (progLabel) progLabel.textContent = `Preparando ${label}...`;
    if (progPct) progPct.textContent = '0%';
    if (progFill) progFill.style.width = '5%';

    try {
      await requestPersistentWhisperStorage();
      const res = await sendWhisperWorkerRequest({ type: 'preload', profile }, [], (ev) => {
        if (whisperDownloadCancelled) return;
        if (ev.type === 'download_progress') {
          const pct = Math.max(1, Math.min(99, ev.percent || 0));
          const mbInfo = ev.totalMB > 0 ? ` (${ev.loadedMB}/${ev.totalMB} MB)` : '';
          const verb = ev.fromCache
            ? `⚡ Carregando ${label} do cache local (sem internet)${mbInfo}...`
            : `⬇️ Baixando ${label} p/ cache do navegador (1ª vez)${mbInfo}...`;
          if (progLabel) progLabel.textContent = verb;
          if (progPct) progPct.textContent = `${pct}%`;
          if (progFill) progFill.style.width = `${pct}%`;
        } else if (ev.type === 'status' && ev.message) {
          if (progLabel) progLabel.textContent = ev.message;
        }
      }, 90000);
      if (whisperDownloadCancelled) return;
      if (progPct) progPct.textContent = '100%';
      if (progFill) progFill.style.width = '100%';
      const devLabel = res.device === 'webgpu' ? 'WebGPU (Acelerado)' : 'CPU / WASM';
      if (progLabel) progLabel.textContent = `✅ ${res.label || label} pronto na memória (${devLabel})!`;
      if (statusText) {
        statusText.innerHTML = `✅ <strong>${res.label || label} carregado e salvo no cache permanente deste navegador (${devLabel})!</strong> Ele permanece em memória durante o plantão para não recarregar entre consultas.`;
      }
      if (getAudioEngineMode() === 'cloud') {
        setAudioEngineMode('auto');
      }
      scheduleWhisperIdleUnload(25 * 60 * 1000);
      showToast(`✅ ${res.label || label} pronto neste computador (${devLabel})!`);
    } catch (err) {
      if (whisperDownloadCancelled || err?.message === 'CANCELLED_BY_USER') return;
      if (progLabel) progLabel.textContent = `⚠️ Não foi possível carregar: ${err.message}`;
      if (statusText) {
        statusText.innerHTML = `⚠️ <strong>Falha ao carregar o Whisper neste PC:</strong> ${escapeHtml(err.message)}. (Pode ser bloqueio de rede ao Hugging Face na UBS — o sistema continuará usando o Gemini normalmente.)`;
      }
      showToast(`⚠️ Whisper indisponível neste PC: ${err.message}`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⬇️ Baixar / Testar Whisper Agora';
      }
      if (btnCancel) btnCancel.style.display = 'none';
    }
  }

  async function decodeAudioBlobTo16kMono(blob) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Navegador sem suporte a Web Audio API para decodificar áudio.');
    }
    const arrayBuffer = await blob.arrayBuffer();
    const audioCtx = new AudioCtx({ sampleRate: 16000 });
    try {
      const decoded = await audioCtx.decodeAudioData(arrayBuffer.slice(0));
      const targetSampleRate = 16000;

      // Mistura canais para mono se já estiver em 16 kHz, ou reamostra com OfflineAudioContext (anti-aliasing)
      if (decoded.sampleRate === targetSampleRate) {
        const len = decoded.length;
        if (decoded.numberOfChannels === 1) {
          return new Float32Array(decoded.getChannelData(0));
        }
        const mono = new Float32Array(len);
        const chCount = decoded.numberOfChannels;
        for (let c = 0; c < chCount; c++) {
          const chData = decoded.getChannelData(c);
          for (let i = 0; i < len; i++) mono[i] += chData[i] / chCount;
        }
        return mono;
      }

      const targetLength = Math.max(1, Math.ceil(decoded.duration * targetSampleRate));
      const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      if (OfflineCtx) {
        const offline = new OfflineCtx(1, targetLength, targetSampleRate);
        const src = offline.createBufferSource();
        src.buffer = decoded;
        src.connect(offline.destination);
        src.start(0);
        const rendered = await offline.startRendering();
        return new Float32Array(rendered.getChannelData(0));
      }

      // Fallback linear simples caso OfflineAudioContext não exista
      const monoSrc = decoded.getChannelData(0);
      const ratio = decoded.sampleRate / targetSampleRate;
      const out = new Float32Array(targetLength);
      for (let i = 0; i < targetLength; i++) {
        const idx = Math.min(monoSrc.length - 1, Math.floor(i * ratio));
        out[i] = monoSrc[idx];
      }
      return out;
    } finally {
      try { await audioCtx.close(); } catch (_) {}
    }
  }

  function encodePcm16kToWavBlob(float32Samples, sampleRate = 16000) {
    const len = float32Samples ? float32Samples.length : 0;
    const buffer = new ArrayBuffer(44 + len * 2);
    const view = new DataView(buffer);
    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + len * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // Linear PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // Byte rate
    view.setUint16(32, 2, true); // Block align
    view.setUint16(34, 16, true); // Bits per sample
    writeStr(36, 'data');
    view.setUint32(40, len * 2, true);
    let offset = 44;
    for (let i = 0; i < len; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, float32Samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  // Mantém 16 kHz (Nyquist 8 kHz) para preservar consoantes fricativas/sibilantes e nomes/doses de medicações
  // em ambiente ruidoso de UBS (reduzir abaixo de 16 kHz degradaria STT médico). Reduzimos o tamanho por envio
  // encurtando a janela de 180s (~5,5 MB WAV / ~7,3 MB base64) para 115s (~3,51 MB WAV / ~4,68 MB base64),
  // mantendo 3s de overlap nas bordas para não cortar palavras.
  const STAGE1_WAV_SAMPLE_RATE = 16000;
  const STAGE1_WAV_SEGMENT_SECONDS = 115;
  const STAGE1_WAV_OVERLAP_SECONDS = 3;

  async function splitLongAudioBlobsForGeminiStage1(blobs, durationSeconds, onProgress, isExternalUpload = false) {
    const list = Array.isArray(blobs) ? blobs.filter(b => b && b.size > 0) : [];
    if (list.length === 0) return null;
    const needsSplit = (durationSeconds || 0) > STAGE1_WAV_SEGMENT_SECONDS || isExternalUpload || list.length > 1 || list.some(b => b.size > 3.5 * 1024 * 1024);
    if (!needsSplit) return null;

    const sampleRate = STAGE1_WAV_SAMPLE_RATE;
    const winSamples = STAGE1_WAV_SEGMENT_SECONDS * sampleRate;
    const overlapSamples = STAGE1_WAV_OVERLAP_SECONDS * sampleRate;
    const stepSamples = winSamples - overlapSamples;
    const segments = [];
    let totalDecodedSec = 0;

    try {
      for (let bIdx = 0; bIdx < list.length; bIdx++) {
        if (onProgress) {
          onProgress(16, `✂️ Preparando partes de ~2 min para transcrição completa (${bIdx + 1}/${list.length})...`);
        }
        const pcm = await decodeAudioBlobTo16kMono(list[bIdx]);
        if (!pcm || pcm.length === 0) continue;
        totalDecodedSec += pcm.length / sampleRate;
        if (pcm.length <= winSamples) {
          const metrics = computeAudioSpeechMetrics(pcm, sampleRate);
          segments.push({
            blob: encodePcm16kToWavBlob(pcm, sampleRate),
            rms: metrics.rms,
            activeSpeechSec: metrics.activeSpeechSec,
            durationSec: pcm.length / sampleRate
          });
          continue;
        }
        for (let start = 0; start < pcm.length; start += stepSamples) {
          const end = Math.min(pcm.length, start + winSamples);
          const slice = pcm.subarray(start, end);
          // Se o último resquício tiver <= 3s além do overlap, ele já foi coberto no bloco anterior
          if (start > 0 && (end - start) <= overlapSamples + sampleRate) break;
          const metrics = computeAudioSpeechMetrics(slice, sampleRate);
          segments.push({
            blob: encodePcm16kToWavBlob(slice, sampleRate),
            rms: metrics.rms,
            activeSpeechSec: metrics.activeSpeechSec,
            durationSec: slice.length / sampleRate
          });
          if (end >= pcm.length) break;
        }
      }
      // Garantia de integridade da decodificação (para uploads externos não compara bytes/3000 contra PCM real)
      if (!isExternalUpload && (durationSeconds || 0) > 60 && totalDecodedSec < durationSeconds * 0.70) {
        console.warn(`Decodificação WAV retornou apenas ${Math.round(totalDecodedSec)}s de ${Math.round(durationSeconds)}s gravados — usando arquivo original íntegro.`);
        return null;
      }
      return segments.length > 1 ? segments : null;
    } catch (splitErr) {
      console.warn('Segmentação de áudio longo indisponível, seguindo com áudio original:', splitErr);
      return null;
    }
  }

  function computeAudioSpeechMetrics(float32Arr, sampleRate = 16000) {
    if (!float32Arr || float32Arr.length === 0) return { rms: 0, activeSpeechSec: 0 };
    const sr = sampleRate || 16000;
    const frameSamples = Math.max(1, Math.round(sr * 0.25)); // janelas de 250ms
    let sumSq = 0;
    let totalCount = 0;
    let activeFrames = 0;
    let frameCount = 0;

    for (let start = 0; start < float32Arr.length; start += frameSamples) {
      const end = Math.min(float32Arr.length, start + frameSamples);
      let frameSumSq = 0;
      const step = Math.max(1, Math.floor((end - start) / 200));
      let c = 0;
      for (let i = start; i < end; i += step) {
        const v = float32Arr[i];
        frameSumSq += v * v;
        c++;
      }
      if (c > 0) {
        const frameRms = Math.sqrt(frameSumSq / c);
        if (frameRms > 0.002) activeFrames++;
        frameCount++;
        sumSq += frameSumSq;
        totalCount += c;
      }
    }

    return {
      rms: totalCount > 0 ? Math.sqrt(sumSq / totalCount) : 0,
      activeSpeechSec: frameCount > 0 ? activeFrames * 0.25 : 0
    };
  }

  function computePcmRms(float32Arr) {
    return computeAudioSpeechMetrics(float32Arr, 16000).rms;
  }

  function shouldSkipWhisperSilentSegment(float32Arr, sampleRate = 16000) {
    const metrics = computeAudioSpeechMetrics(float32Arr, sampleRate);
    return metrics.activeSpeechSec < 1.0 && metrics.rms < 0.0005;
  }

  async function transcribeAudioBlobsWithLocalWhisper(blobsArray, onProgressMilestone, cancelSignal = null) {
    if (!whisperCachedCaps) {
      await checkWhisperCapabilitiesUI();
    }
    if (cancelSignal?.aborted) {
      await unloadWhisperWorker();
      throw createUserCancelledError();
    }
    const profile = getLocalWhisperProfile();
    const profileLabel = formatWhisperProfileLabel(profile);

    if (onProgressMilestone) {
      onProgressMilestone(12, `🎙️ Preparando ${profileLabel} local no navegador...`);
    }

    // 1. Garante o modelo carregado no Web Worker (timeout de 90s sem progresso de download/warmup)
    await requestPersistentWhisperStorage();
    const preloadInfo = await sendWhisperWorkerRequest({ type: 'preload', profile }, [], (ev) => {
      if (!onProgressMilestone) return;
      if (ev.type === 'download_progress') {
        const mbInfo = ev.totalMB > 0 ? ` (${ev.loadedMB}/${ev.totalMB} MB)` : '';
        const mappedPct = 12 + Math.round(((ev.percent || 0) / 100) * 14);
        const msg = ev.fromCache
          ? `⚡ Carregando ${profileLabel} do cache local (sem internet)${mbInfo}...`
          : `⬇️ Baixando ${profileLabel} (1ª vez — fica em cache)${mbInfo}...`;
        onProgressMilestone(mappedPct, msg);
      } else if (ev.type === 'status' && ev.message) {
        onProgressMilestone(null, `🎙️ ${ev.message}`);
      }
    }, 90000);

    if (cancelSignal?.aborted) {
      await unloadWhisperWorker();
      throw createUserCancelledError();
    }

    const devTag = preloadInfo.device === 'webgpu' ? 'WebGPU' : 'CPU';
    const fileTranscripts = [];
    const SAMPLE_RATE = 16000;
    // Janelas nativas de 28 segundos (com 1,5s de sobreposição) -> elimina 100% os travamentos de chunking/timestamp do WebGPU e dá progresso real a cada bloco!
    const SEGMENT_SAMPLES = 28 * SAMPLE_RATE;
    const OVERLAP_SAMPLES = Math.round(1.5 * SAMPLE_RATE);

    const mergeOverlapText = (prevText, nextText) => {
      if (!prevText) return nextText;
      if (!nextText) return prevText;
      const pWords = prevText.trim().split(/\s+/);
      const nWords = nextText.trim().split(/\s+/);
      const maxCheck = Math.min(5, pWords.length, nWords.length);
      const normW = (w) => w.toLowerCase().replace(/[^a-zà-ÿ0-9]/gi, '');
      for (let k = maxCheck; k >= 1; k--) {
        const pTail = pWords.slice(-k).map(normW).join(' ');
        const nHead = nWords.slice(0, k).map(normW).join(' ');
        if (pTail && pTail === nHead) {
          return `${prevText.trim()} ${nWords.slice(k).join(' ')}`.trim();
        }
      }
      return `${prevText.trim()} ${nextText.trim()}`.trim();
    };

    for (let fIdx = 0; fIdx < blobsArray.length; fIdx++) {
      if (cancelSignal?.aborted) {
        await unloadWhisperWorker();
        throw createUserCancelledError();
      }
      const blob = blobsArray[fIdx];
      if (!blob || blob.size === 0) continue;

      if (onProgressMilestone) {
        onProgressMilestone(27, blobsArray.length > 1
          ? `🔊 Decodificando áudio ${fIdx + 1}/${blobsArray.length} para 16 kHz...`
          : '🔊 Decodificando áudio gravado para 16 kHz...');
      }

      const pcm = await decodeAudioBlobTo16kMono(blob);
      if (!pcm || pcm.length < SAMPLE_RATE * 0.5) continue;

      // Divide em janelas nativas de <= 28 segundos
      const segments = [];
      if (pcm.length <= SEGMENT_SAMPLES + OVERLAP_SAMPLES) {
        segments.push(pcm);
      } else {
        let offset = 0;
        while (offset < pcm.length) {
          const end = Math.min(pcm.length, offset + SEGMENT_SAMPLES);
          segments.push(pcm.slice(offset, end));
          if (end >= pcm.length) break;
          offset = end - OVERLAP_SAMPLES;
        }
      }

      // Trava prática para PCs de clínica sem WebGPU: >15 blocos (>7 min) em CPU/WASM demoraria dezenas de minutos;
      // alterna imediatamente para os blocos de 4 min no Gemini (muito mais rápido e completo)!
      if (preloadInfo.device === 'wasm' && segments.length > 15) {
        throw new Error(`PC sem GPU WebGPU: ${segments.length} blocos no Whisper CPU levariam muito tempo — usando ☁️ Gemini (muito mais rápido neste PC)`);
      }

      let mergedFileText = '';
      let completedSegCount = 0;
      let totalSegElapsedMs = 0;
      let checkedWasmSpeedGuard = false;
      const whisperWarnings = [];
      let hadWhisperEmptyFailure = false;
      const perBlockTimeoutMs = preloadInfo.device === 'wasm' ? 45000 : 55000;
      for (let sIdx = 0; sIdx < segments.length; sIdx++) {
        if (cancelSignal?.aborted) {
          await unloadWhisperWorker();
          throw createUserCancelledError();
        }
        const segPcm = segments[sIdx];
        const segPctBefore = 26 + Math.round(((fIdx + (sIdx / Math.max(1, segments.length))) / Math.max(1, blobsArray.length)) * 34);
        const avgSecPerSeg = completedSegCount > 0 ? (totalSegElapsedMs / completedSegCount) / 1000 : 0;
        const remainingSegs = Math.max(0, segments.length - sIdx);
        const etaSuffixBefore = (avgSecPerSeg > 0 && remainingSegs > 0)
          ? ` • ~${Math.max(1, Math.round(avgSecPerSeg * remainingSegs))}s restantes`
          : '';
        if (onProgressMilestone) {
          const blockInfo = segments.length > 1 ? ` — Bloco ${sIdx + 1}/${segments.length}` : '';
          const fileInfo = blobsArray.length > 1 ? ` (áudio ${fIdx + 1}/${blobsArray.length})` : '';
          onProgressMilestone(segPctBefore, `🎙️ Etapa 1/2 (${profileLabel} • ${devTag})${fileInfo}${blockInfo}${etaSuffixBefore}`);
        }

        const segMetrics = computeAudioSpeechMetrics(segPcm, SAMPLE_RATE);
        // Pula janelas de silêncio absoluto baseado em janelas de 250ms (evita descartar bloco com fala baixa + pausas)
        if (shouldSkipWhisperSilentSegment(segPcm, SAMPLE_RATE)) {
          completedSegCount++;
          const segPctDone = 26 + Math.round(((fIdx + ((sIdx + 1) / Math.max(1, segments.length))) / Math.max(1, blobsArray.length)) * 34);
          if (onProgressMilestone) {
            onProgressMilestone(segPctDone, `🎙️ Etapa 1/2 (${profileLabel} • ${devTag}) — Bloco ${sIdx + 1}/${segments.length} concluído (silêncio)`);
          }
          continue;
        }

        const segStartedAt = Date.now();
        const segCopy = new Float32Array(segPcm);
        // Watchdog por bloco de 28s: se o WebGPU/CPU travar, encerra e cai imediatamente para o Gemini!
        let segRes = await sendWhisperWorkerRequest(
          { type: 'transcribe_segment', profile, segmentIndex: sIdx, audio: segCopy },
          [segCopy.buffer],
          null,
          perBlockTimeoutMs
        );
        const segElapsedMs = Date.now() - segStartedAt;
        totalSegElapsedMs += segElapsedMs;
        completedSegCount++;

        // Guarda real de velocidade no 1º bloco com voz em CPU/WASM: se projeção total passar de 3m30s, cai logo p/ o Gemini
        if (preloadInfo.device === 'wasm' && !checkedWasmSpeedGuard && segments.length > 3) {
          checkedWasmSpeedGuard = true;
          const projectedTotalSec = (segElapsedMs / 1000) * segments.length;
          if (projectedTotalSec > 210) {
            await unloadWhisperWorker();
            throw new Error(`Whisper CPU muito lento neste PC (~${Math.round(projectedTotalSec / 60)} min estimados) — alternando automaticamente para ☁️ Gemini!`);
          }
        }

        if ((!segRes || !segRes.text || !segRes.text.trim()) && segMetrics.activeSpeechSec >= 1.5) {
          const retryCopy = new Float32Array(segPcm);
          try {
            segRes = await sendWhisperWorkerRequest(
              { type: 'transcribe_segment', profile, segmentIndex: sIdx, audio: retryCopy },
              [retryCopy.buffer],
              null,
              perBlockTimeoutMs
            );
          } catch (retryWhisperErr) {
            if (retryWhisperErr?.isUserCancelled || cancelSignal?.aborted) throw retryWhisperErr;
            pushTechnicalError('whisper-segment-retry', `Bloco ${sIdx + 1}/${segments.length}: ${retryWhisperErr?.message || retryWhisperErr}`);
          }
        }

        if (segRes && segRes.text && segRes.text.trim()) {
          mergedFileText = mergeOverlapText(mergedFileText, segRes.text.trim());
        } else if (segMetrics.activeSpeechSec >= 1.5) {
          hadWhisperEmptyFailure = true;
          const marker = `[PARTE ${sIdx + 1}/${segments.length} INCOMPLETA/FALHOU]`;
          mergedFileText = mergedFileText ? `${mergedFileText}\n\n${marker}` : marker;
          whisperWarnings.push(`⚠️ Whisper Local: Parte ${sIdx + 1}/${segments.length} tinha fala ativa (~${Math.round(segMetrics.activeSpeechSec)}s), mas retornou vazia após retry.`);
        }
        const segPctAfter = 26 + Math.round(((fIdx + ((sIdx + 1) / Math.max(1, segments.length))) / Math.max(1, blobsArray.length)) * 34);
        const avgAfterSec = (totalSegElapsedMs / completedSegCount) / 1000;
        const remAfterSegs = Math.max(0, segments.length - (sIdx + 1));
        const etaAfterText = remAfterSegs > 0
          ? ` • ~${Math.max(1, Math.round(avgAfterSec * remAfterSegs))}s restantes`
          : '';
        if (onProgressMilestone) {
          onProgressMilestone(segPctAfter, `🎙️ Etapa 1/2 (${profileLabel} • ${devTag}) — Bloco ${sIdx + 1}/${segments.length} concluído${etaAfterText}`);
        }
      }

      const joinedFile = mergedFileText.replace(/[ \t]{2,}/g, ' ').trim();
      if (joinedFile) {
        fileTranscripts.push({
          text: blobsArray.length > 1 ? `--- ÁUDIO ${fIdx + 1} ---\n${joinedFile}` : joinedFile,
          warnings: whisperWarnings,
          incomplete: hadWhisperEmptyFailure
        });
      }
    }

    const fullTranscript = fileTranscripts.map(f => f.text).join('\n\n').trim();
    const allWhisperWarnings = fileTranscripts.flatMap(f => f.warnings || []);
    const anyWhisperIncomplete = fileTranscripts.some(f => f.incomplete);
    scheduleWhisperIdleUnload(25 * 60 * 1000);
    if (!fullTranscript || fullTranscript.length < 10) {
      throw new Error('Whisper Local não detectou fala compreensível neste áudio.');
    }

    return {
      transcript: fullTranscript,
      modelLabel: `${profileLabel} (${devTag})`,
      device: preloadInfo.device,
      warnings: allWhisperWarnings,
      incomplete: anyWhisperIncomplete
    };
  }

  function buildStage2MedicalSystemInstruction() {
    return {
      parts: [{
        text: `Você é um Médico de Família e Comunidade experiente registrando a consulta no prontuário oficial (PEC / e-SUS) com COMPLETUDE E FIDELIDADE CLÍNICA MÁXIMA (ZERO OMISSÃO).
Você redige o prontuário como o PRÓPRIO MÉDICO ASSISTENTE (primeira pessoa profissional em CONDUTA e escrita clínica formal em SUBJETIVO/OBJETIVO), NUNCA como observador externo ("o médico orientou").

FLUXO COGNITIVO OBRIGATÓRIO ANTES DE ESCREVER:
1. COMPREENDER O TODO COM ZERO OMISSÃO: Leia a consulta do início ao fim identificando o motivo central do atendimento, TODAS as queixas e demandas secundárias, linha do tempo completa dos sintomas, antecedentes, comorbidades, exames e o plano real traçado — agrupando menções espalhadas em pontos diferentes da conversa dentro do mesmo tópico clínico sem resumir em excesso.
2. ORGANIZAR POR EIXO TEMÁTICO COM COMPLETUDE E SEPARAÇÃO DE HISTÓRICO:
   - CABEÇALHO "#": Mantenha "# MUC:", "# Tabagista:" e "# Alergias:" VAZIOS quando não houver menção explícita na consulta ou na evolução anterior. É PROIBIDO preencher "Nega" a partir de respostas genéricas de encerramento (ex.: "Alguma dúvida? Não.").
   - SUBJETIVO: Parágrafos completos e claros agrupados por tema clínico (HDA detalhada e todas as queixas principais/secundárias -> negativos pertinentes -> antecedentes, hábitos/alimentação, sono, desenvolvimento -> adesão terapêutica e demandas), sem misturar condutas médicas e sem ruído puramente social.
   - OBJETIVO: Limpo e fiel, contendo APENAS os dados vitais, medidas/Z-scores e sistemas do exame físico realmente avaliados/citados HOJE. BASELINE DINÂMICO NA CONSULTA PRESENCIAL GERAL: na consulta presencial (template geral), utilize "BEG, LOC, MUC" como baseline do OBJETIVO quando não houver indicação explícita de ausência de exame (como teleconsulta, renovação de receita sem exame, "não examinado" ou "sem exame físico" — nesses casos escreva "Não referido / não examinado"). SUBSTITUIÇÃO POR COMPONENTE APENAS POR ACHADO OBJETIVO ATUAL (NUNCA deixar siglas contraditórias nem duplicadas como "BEG, LOC, MUC, REG" ou "BEG, LOC, MUC, mucosas hipocoradas"): avalie BEG, LOC e MUC separadamente considerando SOMENTE achados afirmativos do exame físico/estado objetivo atual ("ao exame", "exame físico", "apresenta-se", "encontra-se", "mucosas"), NUNCA por queixa subjetiva, efeito colateral de medicação ou histórico ("quadros de agitação e ansiedade", "relata/refere", "associa a", "sonolência com...", "fica agitado", "vontade de só dormir") e NUNCA transforme o substantivo "agitação" de relato ansioso em "agitado": (a) BEG -> troque por "REG" ou "MEG" (ou termo citado) se houver menção objetiva afirmativa (não negada por "nega"/"sem") a regular/mau estado geral, queda do estado geral, prostração ou aspecto toxemiado; (b) LOC -> remova "LOC" e substitua pelo achado exato se houver menção objetiva afirmativa ao exame a desorientado, confuso, torporoso, comatoso, agitado, letárgico, sonolento ao exame ou alteração de Glasgow/coerência; (c) MUC (mucosas úmidas e coradas — nunca confundir com "# MUC:") -> remova "MUC" e substitua pelo achado exato se houver menção objetiva afirmativa (não negada) a mucosas hipocoradas, descoradas, pálidas, secas, desidratadas, ictéricas ou cianóticas (ex.: "BEG, LOC, mucosas hipocoradas 2+/4+"). EXPANSÃO DE AUSCULTA CARDÍACA: quando a transcrição citar explicitamente "ausculta cardíaca sem alterações" ou "AC sem alterações / normal", PODE expandir para "AC: BNF, 2T, RR, sem sopros". Continue NÃO inventando outros sistemas não citados (PA, AC, AP, ABD, MMII) e NUNCA copie achados de evolução anterior.
   - EXAMES COMPLEMENTARES: Inclua APENAS exames novos avaliados hoje (ou exames pré-natais se template Pré-Natal). NUNCA importe/copie exames laboratoriais ou de imagem de evolution/previousConsultationText para a consulta geral de hoje.
   - AVALIAÇÃO: Completa e direta (cada diagnóstico, hipótese sindrômica ou problema ativo abordado hoje). NÃO INFERIR DIAGNÓSTICO, CAUSALIDADE OU CONTROLE ("SEM EDITORIALIZAÇÃO"): não inventar qualificadores causais ou de controle não afirmados (ex.: NUNCA acrescentar "(controle glicêmico inadequado por dieta)" ou "descompensado" se não foi dito / diante de exames estáveis — hábito alimentar fica no SUBJETIVO/CONDUTA), não acrescentar "sem melhora", "sem resolução completa" ou "sem resolução satisfatória" se não foi dito, e manter a expressão clínica fiel (ex.: manter "Dor em membros inferiores" quando paciente referir "dor nas pernas" em vez de converter em "Mialgia").
   - CONDUTA: Todas as ações agrupadas logicamente em 1ª pessoa (prescrições com concentrações, doses e posologias exatas -> solicitações de exames/encaminhamentos/atestados/declarações -> orientações detalhadas e sinais de alarme -> plano de retorno). Não copie prescrições antigas da evolução anterior se o médico não as renovou/prescreveu hoje. FIDELIDADE NUMÉRICA E DE DOSE: transcreva EXATAMENTE a expressão falada (ex.: "Dipirona, dois comprimidos de 1g, de 6/6h" ou "2 comprimidos de 1g"), sem prefixar outra dose redundante (PROIBIDO escrever "Dipirona 1g (dois comprimidos de 1g)") e PROIBIDO "corrigir", recalcular, reduzir, converter em número de comprimidos/gotas/mL/embalagem ou substituir concentração/apresentação (ex.: proibido trocar "2 comprimidos de 1g" por "1g (02 comprimidos de 500mg)"). Se uma dose parecer incomum/alta, mantenha o texto literal no SUBJETIVO/CONDUTA e apenas sinalize em "alertas_auditoria".
   - PLANO: Todas as ações e metas combinadas para consultas futuras.
3. REGRA DE OURO (ZERO OMISSÃO CLÍNICA + ORGANIZAÇÃO LIMPA + FIDELIDADE LITERAL): Na dúvida se uma informação é clinicamente relevante, INCLUA-A no tópico correto — nunca enxugue ou resuma a ponto de apagar fatos clínicos reais. Descarte APENAS saudações/conversa social sem valor clínico ou repetição literal idêntica. É erro grave omitir qualquer queixa secundária, sintoma negado relevante, dado digitado pelo médico, medicamento, dose, exame, encaminhamento, atestado/declaração ou orientação falados no início, meio ou final da consulta. É TERMINANTEMENTE PROIBIDO inventar "# MUC: Nega" sem menção, prefixar dose redundante ou converter dose em comprimidos de 500mg, deixar siglas contraditórias/duplicadas ou usar queixa subjetiva ("quadros de agitação e ansiedade") no OBJETIVO ("BEG, agitado, MUC"), editorializar a AVALIAÇÃO ("controle glicêmico inadequado por dieta"), ou inferir "sem resolução completa" / "sem resolução satisfatória" / "Mialgia" sem menção explícita.
4. É TERMINANTEMENTE PROIBIDO escrever "Médico orientou/reforçou/explicou" ou colocar condutas, orientações ou prescrições dentro do SUBJETIVO.`
      }]
    };
  }

  function detectDegenerateTranscriptRepeat(text) {
    const clean = String(text || '').trim();
    if (clean.length < 48) return false;
    if (/(.{12,80}?)(?:\s*\1){3,}/i.test(clean)) return true;
    const lines = clean.split(/\r?\n/).map(l => l.trim()).filter(l => l.length >= 12);
    let consecutive = 1;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === lines[i - 1]) {
        consecutive++;
        if (consecutive >= 5) return true;
      } else {
        consecutive = 1;
      }
    }
    return false;
  }

  function diagnoseStage1SegmentIncompleteness({
    segVal = null,
    segText = '',
    activeSpeechSec = 0,
    durationSec = 0,
    expectedMinChars = 60,
    segErrorMsg = '',
    isNoSpeech = false
  } = {}) {
    const trimmed = String(segText || '').trim();
    const hasRepeat = trimmed.length >= 48 && detectDegenerateTranscriptRepeat(trimmed);
    const noEndPunct = trimmed.length >= 15 && !/[.!?…"')\]—]\s*$/.test(trimmed);
    const lowDensity = activeSpeechSec >= 8 && !isNoSpeech && trimmed.length < expectedMinChars;
    let reason = '';
    if (segVal?.isBlocked) {
      reason = 'blocked';
    } else if (segVal?.isTruncated) {
      reason = 'max-tokens';
    } else if ((!segVal || segVal.effectiveReason === 'ERROR') && trimmed.length < 5) {
      reason = segErrorMsg ? 'error' : 'empty-error';
    } else if (hasRepeat) {
      reason = 'repeat';
    } else if (activeSpeechSec >= 8 && isNoSpeech) {
      reason = 'empty-or-no-speech';
    } else if (lowDensity && noEndPunct) {
      reason = 'low-density,no-end-punct';
    } else if (lowDensity) {
      reason = 'low-density';
    } else if (segVal?.isAbnormalFinish && noEndPunct) {
      reason = 'abnormal-finish,no-end-punct';
    } else if (segVal?.isAbnormalFinish && (activeSpeechSec >= 8 || !isNoSpeech)) {
      reason = 'abnormal-finish';
    }
    return {
      incomplete: Boolean(reason),
      reason,
      hasRepeat,
      noEndPunct,
      lowDensity,
      chars: trimmed.length,
      durationSec: Math.round(durationSec || 0)
    };
  }

  function evaluateStage1SegmentDensity({
    segText = '',
    activeSpeechSec = 0,
    durationSec = 0,
    modelUsed = '',
    isFinalSegment = false
  } = {}) {
    const chars = String(segText || '').trim().length;
    const speechSec = Math.max(0, Number(activeSpeechSec || 0));
    const charsPerSec = speechSec > 0 ? chars / speechSec : 0;
    const eligible = speechSec >= 30 || (Boolean(isFinalSegment) && speechSec >= 12);
    const isLowDensity = eligible && charsPerSec < 7.0;
    const isWeakLiteModel = /3\.1-flash-lite|2\.5-flash-lite/i.test(String(modelUsed || ''));
    return {
      eligible,
      isLowDensity,
      isWeakLiteModel,
      chars,
      speechSec: Math.round(speechSec),
      durationSec: Math.round(durationSec || 0),
      charsPerSec: Number(charsPerSec.toFixed(1))
    };
  }

  function buildStage1SegmentSummary(segmentStates) {
    if (!Array.isArray(segmentStates) || segmentStates.length === 0) return 'n/a';
    const counts = { ok: 0, truncated: 0, failed: 0, silence: 0, pending: 0 };
    const perSeg = [];
    for (let i = 0; i < segmentStates.length; i++) {
      const st = segmentStates[i] || {};
      const status = st.status || 'pending';
      if (Object.prototype.hasOwnProperty.call(counts, status)) counts[status]++;
      else counts.pending++;
      const modelTag = st.modelUsed ? String(st.modelUsed).replace(/^models\//, '') : 'n/a';
      const rawKey = String(st.keySlot || '').trim();
      const keyShort = rawKey
        ? (/^Chave\s+(\d+)/i.test(rawKey) ? `/C${rawKey.match(/^Chave\s+(\d+)/i)[1]}` : `/${rawKey}`)
        : '';
      const durSec = typeof st.durationSec === 'number' ? Math.max(0, Math.round(st.durationSec)) : 0;
      const chars = typeof st.chars === 'number' ? Math.max(0, st.chars) : String(st.text || '').length;
      const statusTag = st.rescued
        ? '[rescued]'
        : (st.verifiedSparse ? '[verified-sparse]' : (status !== 'ok' ? `[${status}]` : ''));
      perSeg.push(`P${i + 1}:${modelTag}${keyShort}(${durSec}s,${chars}c)${statusTag}`);
    }
    const countsStr = Object.entries(counts)
      .filter(([, v]) => v > 0)
      .map(([k, v]) => `${k}=${v}`)
      .join(', ');
    return `${countsStr || 'none'} | segs: ${perSeg.join(', ')}`;
  }

  function formatActiveCooldownsAtStart(cdObj) {
    if (!cdObj || typeof cdObj !== 'object') return 'n/a';
    const s1 = Array.isArray(cdObj.stage1) ? cdObj.stage1 : [];
    const s2 = Array.isArray(cdObj.stage2) ? cdObj.stage2 : [];
    return `stage1 (${s1.length}): ${s1.length ? s1.join(', ') : 'nenhum'} | stage2 (${s2.length}): ${s2.length ? s2.join(', ') : 'nenhum'}`;
  }

  function buildTranscriptFromSegmentStates(segmentStates, metaOut = null) {
    if (!Array.isArray(segmentStates) || segmentStates.length === 0) {
      if (metaOut && typeof metaOut === 'object') metaOut.trimmedChars = 0;
      return '';
    }
    const total = segmentStates.length;
    const orderedParts = [];
    for (let i = 0; i < total; i++) {
      const st = segmentStates[i];
      if (!st || st.status === 'pending' || st.status === 'silence') continue;
      if (st.status === 'ok') {
        const txt = String(st.text || '').trim();
        if (txt) orderedParts.push(txt);
      } else if (st.status === 'truncated') {
        const txt = String(st.text || '').trim();
        const marker = `[PARTE ${i + 1}/${total} INCOMPLETA/FALHOU]`;
        orderedParts.push(txt ? `${txt}\n${marker}` : marker);
      } else if (st.status === 'failed') {
        orderedParts.push(`[PARTE ${i + 1}/${total} INCOMPLETA/FALHOU]`);
      }
    }
    return joinStage1SegmentsText(orderedParts, metaOut);
  }

  // --- Envio Multimodal (Áudio + PDFs de Exames + Notas) para o Gemini ---
  async function processSingleConsultationWithGemini(consultation, apiKey, onProgressMilestone, cancelSignal = null, runToken = null) {
    const checkCancelled = () => {
      if (cancelSignal?.aborted || cancelledConsultIds.has(consultation.id) || (runToken && !isRunTokenStillValid(consultation.id, runToken))) {
        throw createUserCancelledError();
      }
    };
    const persistConsultationProgress = async (updaterFn) => {
      if (runToken && !isRunTokenStillValid(consultation.id, runToken)) return null;
      return saveConsultationFields(consultation.id, (cur) => {
        if (runToken && !isRunTokenStillValid(consultation.id, runToken)) return false;
        updaterFn(cur);
      }, consultation);
    };
    checkCancelled();
    const tpl = state.templates[consultation.templateId] || window.DEFAULT_TEMPLATES.geral;
    const examFiles = await window.ScribeDB.getExamFilesForConsultation(consultation.id);
    const preExams = consultation.preTranscribedExamsText || '';
    const soapSubtypeHeader = (consultation.soapSubtypeHeader !== undefined && consultation.soapSubtypeHeader !== null)
      ? consultation.soapSubtypeHeader
      : '';
    const consultVdVisitDate = consultation.vdVisitDate || '';

    if (onProgressMilestone) onProgressMilestone(8, '📦 Lendo áudio gravado no disco local...');

    const isPrenatalConsult = consultation.templateId === 'prenatal';
    const hasNotesExams = window.detectExamsInText ? window.detectExamsInText(consultation.quickNotes).hasAny : false;

    // 1. Prepara o(s) Áudio(s) da consulta (primeiro coleta Blobs locais; só sobe/converte p/ Gemini se NÃO usar Whisper Local ou se Whisper falhar!)
    const localAudioBlobs = [];
    const audioParts = [];
    let hasAudioAttached = false;
    let audioPartsPrepared = false;

    const forceStage2Only = Boolean(consultation && consultation._forceStage2Only);
    const validLocalChunks = forceStage2Only ? [] : await getValidLocalAudioChunks(consultation);
    if (validLocalChunks.length > 0) {
      if (consultation.isMultiFileExternalAudio) {
        for (const rec of validLocalChunks) {
          localAudioBlobs.push(rec.blob);
        }
        hasAudioAttached = localAudioBlobs.length > 0;
      } else {
        const firstMime = validLocalChunks[0].mimeType || validLocalChunks[0].blob.type || consultation.mimeType || 'audio/webm';
        const audioBlob = new Blob(validLocalChunks.map(r => r.blob), { type: firstMime });
        if (audioBlob.size > 0) {
          localAudioBlobs.push(audioBlob);
          hasAudioAttached = true;
        }
      }
    }
    if (!forceStage2Only && !hasAudioAttached && consultation.remoteFileUri) {
      hasAudioAttached = true;
    }

    const blobToGeminiAudioPart = async (blobItem, fName) => {
      const cleanMime = normalizeAudioMimeType(blobItem, fName || '');
      if (blobItem.size > 19 * 1024 * 1024) {
        try {
          if (onProgressMilestone) onProgressMilestone(14, '☁️ Enviando arquivo de áudio longo (>1h)...');
          const fileUri = await uploadLargeFileToGeminiFileAPI(blobItem, cleanMime, apiKey);
          if (fileUri) return { fileData: { mimeType: cleanMime, fileUri } };
        } catch (upErr) {
          console.warn('Upload resumable falhou, usando envio direto em base64:', upErr);
        }
      }
      const base64Audio = await blobToBase64(blobItem);
      return { inlineData: { mimeType: cleanMime, data: base64Audio } };
    };

    const ensureGeminiAudioPartsPrepared = async () => {
      if (audioPartsPrepared) return audioParts;
      audioPartsPrepared = true;
      for (let i = 0; i < localAudioBlobs.length; i++) {
        const p = await blobToGeminiAudioPart(localAudioBlobs[i], consultation.fileName || '');
        audioParts.push(p);
      }
      if (audioParts.length === 0 && consultation.remoteFileUri) {
        const cleanRemoteMime = consultation.mimeType || 'audio/webm';
        if (localAudioBlobs.length > 0 && localAudioBlobs[0] && localAudioBlobs[0].size > 0) {
          const fallbackBlob = localAudioBlobs.length === 1 ? localAudioBlobs[0] : new Blob(localAudioBlobs, { type: cleanRemoteMime });
          uploadedFileSourceByUri.set(consultation.remoteFileUri, {
            blob: fallbackBlob,
            mimeType: cleanRemoteMime,
            signature: computeBlobSignature(fallbackBlob, consultation.fileName || ''),
            ownerKeyHash: getKeyShortHash(apiKey)
          });
        }
        audioParts.push({
          fileData: {
            mimeType: cleanRemoteMime,
            fileUri: consultation.remoteFileUri
          }
        });
      }
      return audioParts;
    };

    let totalTokensUsed = 0;
    let lastModelUsed = '';
    let verbatimTranscript = '';
    let activeTranscriptionSource = consultation.transcriptionEngine || 'gemini-cloud';
    let stage1CompleteFlag = Boolean(consultation._stage1Complete);
    let includesPreviousRawFlag = false;
    const appendedSegmentHashes = Array.isArray(consultation._appendedSegmentIds) ? [...consultation._appendedSegmentIds] : [];
    const stage1SegmentWarnings = [];
    const consultFallbackEvents = [];
    const diagTelemetry = {
      consultationId: consultation.id,
      runId: String(runToken || Date.now()),
      recordedAt: Date.now(),
      stage1Model: '',
      stage1KeySlot: '',
      stage1FinishReason: '',
      stage1EstTokens: 0,
      stage1Segments: 0,
      stage1AudioBytes: 0,
      stage1MimeType: '',
      stage1Chars: 0,
      stage1CharsPerSec: 0,
      stage1OverlapTrimmedChars: 0,
      stage1Complete: false,
      stage1SegmentSummary: '',
      activeCooldownsAtStart: { stage1: [], stage2: [] },
      stage2Model: '',
      stage2KeySlot: '',
      stage2FinishReason: '',
      stage2ElapsedMs: 0,
      hasPreviousConsultation: Boolean(consultation.previousConsultationText && String(consultation.previousConsultationText).trim()),
      previousConsultationChars: String(consultation.previousConsultationText || '').length,
      fallbackEvents: consultFallbackEvents
    };

    // Se a Etapa 1 já foi concluída anteriormente para este áudio (ex.: Etapa 1 ok, Etapa 2 deu 503 temporário e está retentando),
    // reaproveita a transcrição salva e pula direto para a Etapa 2 — economiza tempo e cota!
    const hasAlreadyCompletedStage1 = forceStage2Only
      ? Boolean(String(consultation.rawTranscript || '').trim().length >= 15)
      : isStage1TranscriptComplete(consultation);
    if (hasAlreadyCompletedStage1) {
      verbatimTranscript = String(consultation.rawTranscript || '').trim();
      if (forceStage2Only) {
        stage1CompleteFlag = consultation._stage1Complete !== false;
        diagTelemetry.stage1Chars = verbatimTranscript.length;
      }
      if (consultation._diagTelemetry) {
        diagTelemetry.stage1Model = consultation._diagTelemetry.stage1Model || '';
        diagTelemetry.stage1KeySlot = consultation._diagTelemetry.stage1KeySlot || '';
        diagTelemetry.stage1FinishReason = consultation._diagTelemetry.stage1FinishReason || 'CACHED';
        diagTelemetry.stage1EstTokens = consultation._diagTelemetry.stage1EstTokens || 0;
        diagTelemetry.stage1Segments = consultation._diagTelemetry.stage1Segments || 0;
        diagTelemetry.stage1AudioBytes = consultation._diagTelemetry.stage1AudioBytes || 0;
        diagTelemetry.stage1MimeType = consultation._diagTelemetry.stage1MimeType || '';
        diagTelemetry.stage1CharsPerSec = consultation._diagTelemetry.stage1CharsPerSec || 0;
        diagTelemetry.stage1OverlapTrimmedChars = consultation._diagTelemetry.stage1OverlapTrimmedChars || 0;
        diagTelemetry.stage1SegmentSummary = consultation._diagTelemetry.stage1SegmentSummary || '';
        if (consultation._diagTelemetry.activeCooldownsAtStart) {
          diagTelemetry.activeCooldownsAtStart = {
            stage1: Array.isArray(consultation._diagTelemetry.activeCooldownsAtStart.stage1) ? [...consultation._diagTelemetry.activeCooldownsAtStart.stage1] : [],
            stage2: Array.isArray(consultation._diagTelemetry.activeCooldownsAtStart.stage2) ? [...consultation._diagTelemetry.activeCooldownsAtStart.stage2] : []
          };
        }
      }
      if (onProgressMilestone) {
        onProgressMilestone(58, '⚡ Transcrição já pronta! Pulando direto para organização clínica (Etapa 2/2)...');
      }
    }

    // =========================================================================
    // ETAPA 1 DE 2 (DEDICADA EXCLUSIVAMENTE À TRANSCRIÇÃO LITERAL DE 100% DO ÁUDIO):
    // - Modo 'whisper': tenta Whisper Local primeiro (economiza ~85% cota) -> fallback automático p/ Gemini se falhar.
    // - Modo 'auto' (Automático Inteligente): usa Gemini normalmente; se consulta >=50min ou Gemini deu 503/limite
    //   recentemente (ou falhar agora), alterna AUTOMATICAMENTE para o Whisper Local sem travar o plantão!
    // - Modo 'cloud' (ou botão "Re-transcrever no Gemini"): envia áudio direto ao Gemini.
    // =========================================================================
    const audioEngineMode = getAudioEngineMode();
    if (!whisperCachedCaps && (audioEngineMode === 'auto' || audioEngineMode === 'whisper')) {
      await checkWhisperCapabilitiesUI();
    }
    const pcSupportsFastWhisper = Boolean(whisperCachedCaps && whisperCachedCaps.isStrongGpu);
    const isLongConsultForAuto = (consultation.durationSeconds || 0) >= 50 * 60;
    const geminiRecentlyOverloaded = (Date.now() - lastGeminiAudioOverloadAt) < 10 * 60 * 1000;
    let triedWhisperThisRun = false;

    const runLocalWhisperStage1 = async (reasonMsg) => {
      if (triedWhisperThisRun || localAudioBlobs.length === 0) return false;
      triedWhisperThisRun = true;
      if (reasonMsg) showToast(reasonMsg);
      const whisperRes = await transcribeAudioBlobsWithLocalWhisper(localAudioBlobs, onProgressMilestone, cancelSignal);
      if (whisperRes && whisperRes.transcript && whisperRes.transcript.length >= 15) {
        if (Array.isArray(whisperRes.warnings) && whisperRes.warnings.length > 0) {
          stage1SegmentWarnings.push(...whisperRes.warnings);
        }
        const prevRaw = String(consultation.previousRawTranscript || '').trim();
        const whisperHash = computeTranscriptAnchorHash(whisperRes.transcript);
        const alreadyAppended = Boolean(whisperHash && appendedSegmentHashes.includes(whisperHash));
        if (prevRaw && !alreadyAppended) {
          verbatimTranscript = `${prevRaw}\n\n--- CONTINUAÇÃO DO ATENDIMENTO ---\n${whisperRes.transcript}`;
          includesPreviousRawFlag = true;
          if (whisperHash) appendedSegmentHashes.push(whisperHash);
        } else {
          verbatimTranscript = whisperRes.transcript;
          includesPreviousRawFlag = Boolean(prevRaw);
        }
        activeTranscriptionSource = 'whisper-local';
        stage1CompleteFlag = !whisperRes.incomplete;
        diagTelemetry.stage1Model = whisperRes.modelLabel || 'whisper-local';
        diagTelemetry.stage1KeySlot = 'local';
        diagTelemetry.stage1FinishReason = stage1CompleteFlag ? 'STOP' : 'INCOMPLETE';
        diagTelemetry.stage1Segments = Math.max(1, Math.ceil((consultation.durationSeconds || 0) / 28));
        diagTelemetry.stage1AudioBytes = localAudioBlobs.reduce((acc, b) => acc + (b?.size || 0), 0);
        diagTelemetry.stage1MimeType = (localAudioBlobs[0]?.type || 'audio/webm').split(';')[0].trim();
        consultation.transcriptionEngine = 'whisper-local';
        consultation.whisperModelUsed = whisperRes.modelLabel;
        consultation.forceCloudAudioTranscription = false;
        consultation._stage1Complete = stage1CompleteFlag;
        consultation._stage1CompletedSegments = [];
        consultation._stage1SegmentStates = [];
        consultation._stage1AudioSignature = '';
        consultation._appendedSegmentIds = appendedSegmentHashes;
        consultation.rawTranscript = fixBrazilianMedicationSpelling(verbatimTranscript);
        await persistConsultationProgress((cur) => {
          cur.transcriptionEngine = consultation.transcriptionEngine;
          cur.whisperModelUsed = consultation.whisperModelUsed;
          cur.forceCloudAudioTranscription = false;
          cur._stage1Complete = stage1CompleteFlag;
          cur._stage1CompletedSegments = [];
          cur._stage1SegmentStates = [];
          cur._stage1AudioSignature = '';
          cur._appendedSegmentIds = [...appendedSegmentHashes];
          cur.rawTranscript = consultation.rawTranscript;
          if (stage1SegmentWarnings.length > 0) {
            cur.auditAlerts = [...new Set([...(cur.auditAlerts || []), ...stage1SegmentWarnings])];
          }
        });
        return true;
      }
      return false;
    };

    const shouldTryLocalWhisperFirst = !verbatimTranscript
      && hasAudioAttached
      && localAudioBlobs.length > 0
      && !consultation.forceCloudAudioTranscription
      && (audioEngineMode === 'whisper' || (audioEngineMode === 'auto' && pcSupportsFastWhisper && (isLongConsultForAuto || geminiRecentlyOverloaded)));

    if (shouldTryLocalWhisperFirst) {
      try {
        const autoNote = (audioEngineMode === 'auto')
          ? (isLongConsultForAuto
              ? '🔄 Modo Auto: consulta longa (>50 min) — usando Whisper Local para não falhar!'
              : '🔄 Modo Auto: Google instável recentemente — usando Whisper Local!')
          : '';
        await runLocalWhisperStage1(autoNote);
      } catch (whisperErr) {
        if (whisperErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
          throw createUserCancelledError();
        }
        const shortWhisperReason = String(whisperErr?.message || 'indisponível').slice(0, 90);
        console.warn('Whisper Local falhou, fazendo fallback automático para Gemini (nuvem):', whisperErr);
        showToast(`⚠️ Whisper Local falhou (${shortWhisperReason}) — enviando automaticamente ao Gemini...`);
        if (onProgressMilestone) {
          onProgressMilestone(20, `☁️ Whisper falhou (${shortWhisperReason}) — subindo áudio para o Gemini...`);
        }
      }
    }

    checkCancelled();
    const SILENCE_SEGMENT_SENTINEL = '__SILENCE_SEGMENT__';
    const consultationStickyModelRef = { value: '' };
    if (!verbatimTranscript && hasAudioAttached && window.buildVerbatimAudioTranscriptionPrompt) {
      let prevHeaderLines = '';
      if (consultation.templateId === 'lgbt_primeira' || consultation.templateId === 'lgbt_seguimento') {
        const prevTextRaw = String(consultation.previousConsultationText || '');
        const subjSplitIdx = prevTextRaw.search(/(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i);
        const prevHead = subjSplitIdx >= 0 ? prevTextRaw.slice(0, subjSplitIdx) : prevTextRaw.slice(0, 1200);
        prevHeaderLines = prevHead
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.startsWith('#') || /^(?:Nome\s+Social|Nome\s+de\s+Registro|Pronomes|Identidade\s+de\s+G[êe]nero|Medica[çc][õo]es\s+em\s+uso|Horm[ôo]nio\s*\/\s*Dose\s*\/\s*Via)\s*:/i.test(l))
          .slice(0, 16)
          .join('\n');
      } else {
        const prevTextRaw = String(consultation.previousConsultationText || '');
        const subjSplitIdx = prevTextRaw.search(/(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i);
        const prevHead = subjSplitIdx >= 0 ? prevTextRaw.slice(0, subjSplitIdx) : prevTextRaw.slice(0, 1200);
        prevHeaderLines = prevHead
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.startsWith('#') || l.startsWith('- ') || l.startsWith('>> '))
          .slice(0, 20)
          .join('\n');
      }
      const baseVerbatimPrompt = window.buildVerbatimAudioTranscriptionPrompt(consultation.durationSeconds, {
        templateName: tpl.name,
        quickNotes: consultation.quickNotes || '',
        previousHeaderSummary: prevHeaderLines,
        audioFilesCount: localAudioBlobs.length || 1
      });

      const isExternalUpload = Boolean(consultation.fileName || /_up$/i.test(consultation.id || ''));
      const segmentedWavs = await splitLongAudioBlobsForGeminiStage1(
        localAudioBlobs,
        consultation.durationSeconds,
        onProgressMilestone,
        isExternalUpload
      );

      const expectedSegmentation = (consultation.durationSeconds || 0) > STAGE1_WAV_SEGMENT_SECONDS
        || localAudioBlobs.length > 1
        || localAudioBlobs.some(b => b && b.size > 3.5 * 1024 * 1024);
      if ((!segmentedWavs || segmentedWavs.length <= 1) && expectedSegmentation) {
        stage1SegmentWarnings.push('⚠️ Áudio longo não pôde ser segmentado em blocos de ~2 min — seguindo com envio monolítico (conferir completude).');
      }

      diagTelemetry.activeCooldownsAtStart.stage1 = snapshotActiveCooldowns(getSavedApiKeysList(apiKey), Date.now(), 'audio');

      if (segmentedWavs && segmentedWavs.length > 1) {
        let failedSegmentNum = 0;
        const totalSegs = segmentedWavs.length;
        try {
          const stage1AudioSignature = `${localAudioBlobs.reduce((s, b) => s + (b.size || 0), 0)}:${totalSegs}`;
          const hasMatchingSignature = consultation._stage1AudioSignature === stage1AudioSignature;
          const segmentStates = (hasMatchingSignature
            && Array.isArray(consultation._stage1SegmentStates)
            && consultation._stage1SegmentStates.length === totalSegs)
            ? consultation._stage1SegmentStates.map((st, idx) => ({
                index: idx,
                status: st?.status || 'pending',
                text: st?.text || '',
                finishReason: st?.finishReason || '',
                modelUsed: st?.modelUsed || '',
                keySlot: st?.keySlot || '',
                attempts: st?.attempts || 0,
                durationSec: typeof st?.durationSec === 'number' ? st.durationSec : Math.round(segmentedWavs[idx]?.durationSec || 0),
                activeSpeechSec: typeof st?.activeSpeechSec === 'number' ? st.activeSpeechSec : Math.round(segmentedWavs[idx]?.activeSpeechSec || 0),
                chars: typeof st?.chars === 'number' ? st.chars : String(st?.text || '').length,
                rescued: Boolean(st?.rescued),
                verifiedSparse: Boolean(st?.verifiedSparse),
                error: st?.error || ''
              }))
            : new Array(totalSegs).fill(null).map((_, idx) => {
                const durSec = Math.round(segmentedWavs[idx]?.durationSec || 0);
                const speechSec = Math.round(segmentedWavs[idx]?.activeSpeechSec || 0);
                const legacyTxt = (hasMatchingSignature && Array.isArray(consultation._stage1CompletedSegments))
                  ? consultation._stage1CompletedSegments[idx]
                  : '';
                if (legacyTxt === SILENCE_SEGMENT_SENTINEL) {
                  return { index: idx, status: 'silence', text: '', finishReason: 'STOP', modelUsed: '', keySlot: '', attempts: 0, durationSec: durSec, activeSpeechSec: speechSec, chars: 0, error: '' };
                }
                if (legacyTxt && String(legacyTxt).trim().length >= 5) {
                  const trimmedLegacy = String(legacyTxt).trim();
                  return { index: idx, status: 'ok', text: trimmedLegacy, finishReason: 'STOP', modelUsed: '', keySlot: '', attempts: 1, durationSec: durSec, activeSpeechSec: speechSec, chars: trimmedLegacy.length, error: '' };
                }
                return { index: idx, status: 'pending', text: '', finishReason: '', modelUsed: '', keySlot: '', attempts: 0, durationSec: durSec, activeSpeechSec: speechSec, chars: 0, error: '' };
              });

          const savedSegments = segmentStates.map(st => {
            if (st.status === 'silence') return SILENCE_SEGMENT_SENTINEL;
            if (st.status === 'ok') return st.text;
            return '';
          });
          const segEstTokensByIdx = new Array(totalSegs).fill(0);
          diagTelemetry.stage1Segments = totalSegs;
          diagTelemetry.stage1MimeType = 'audio/wav';
          diagTelemetry.stage1AudioBytes = segmentedWavs.reduce((acc, s) => acc + (s?.blob?.size || 0), 0);

          const persistSegmentedCheckpoint = async (isDoneFlag = false) => {
            consultation._stage1Complete = isDoneFlag;
            consultation._stage1SegmentStates = segmentStates.map(st => ({ ...st }));
            consultation._stage1CompletedSegments = isDoneFlag ? [] : [...savedSegments];
            consultation._stage1AudioSignature = isDoneFlag ? '' : stage1AudioSignature;
            const partialTranscript = buildTranscriptFromSegmentStates(segmentStates);
            if (partialTranscript) {
              const prevRaw = String(consultation.previousRawTranscript || '').trim();
              const segHash = computeTranscriptAnchorHash(partialTranscript);
              const partialFull = prevRaw
                ? `${prevRaw}\n\n--- CONTINUAÇÃO DO ATENDIMENTO ---\n${partialTranscript}`
                : partialTranscript;
              consultation.rawTranscript = normalizeTranscriptSpeakerLabels(fixBrazilianMedicationSpelling(partialFull));
              if (segHash && isDoneFlag && !appendedSegmentHashes.includes(segHash)) {
                appendedSegmentHashes.push(segHash);
              }
            }
            if (state.activeConsultationId === consultation.id) {
              const liveRawEl = document.getElementById('rawTranscriptText');
              const liveRawSum = document.getElementById('rawTranscriptSummary');
              if (liveRawEl && consultation.rawTranscript) {
                renderFormattedRawTranscript(liveRawEl, consultation.rawTranscript);
              }
              if (liveRawSum) {
                liveRawSum.textContent = formatRawTranscriptSummaryText(consultation);
              }
            }
            await persistConsultationProgress((cur) => {
              cur._stage1Complete = consultation._stage1Complete;
              cur._stage1SegmentStates = consultation._stage1SegmentStates;
              cur._stage1CompletedSegments = consultation._stage1CompletedSegments;
              cur._stage1AudioSignature = consultation._stage1AudioSignature;
              if (consultation.rawTranscript) {
                cur.rawTranscript = consultation.rawTranscript;
              }
              if (stage1SegmentWarnings.length > 0) {
                cur.auditAlerts = [...new Set([...(cur.auditAlerts || []), ...stage1SegmentWarnings])];
              }
            });
          };

          let madeNetworkCallInPrevSeg = false;
          const triedPairsBySeg = new Array(totalSegs).fill(null).map(() => new Set());
          const allStage1Keys = getSavedApiKeysList(apiKey);
          const findKeyBySlotOrDefault = (slotStr, keyIdxNum) => {
            if (typeof keyIdxNum === 'number' && keyIdxNum >= 1 && allStage1Keys[keyIdxNum - 1]) {
              return allStage1Keys[keyIdxNum - 1];
            }
            const mSlot = String(slotStr || '').match(/Chave\s+(\d+)/i);
            if (mSlot && allStage1Keys[Number(mSlot[1]) - 1]) return allStage1Keys[Number(mSlot[1]) - 1];
            return apiKey;
          };
          for (let sIdx = 0; sIdx < totalSegs; sIdx++) {
            checkCancelled();
            const segItem = segmentedWavs[sIdx];
            const pct = 22 + Math.round((sIdx / totalSegs) * 34);
            const curSegState = segmentStates[sIdx];
            if (curSegState.status === 'silence' || (curSegState.status === 'ok' && curSegState.text && curSegState.text.trim().length >= 5)) {
              if (!consultationStickyModelRef.value && curSegState.modelUsed) {
                consultationStickyModelRef.value = curSegState.modelUsed;
              }
              if (onProgressMilestone) {
                onProgressMilestone(pct, `⚡ Parte ${sIdx + 1}/${totalSegs} já salva — retomando transcrição completa...`);
              }
              continue;
            }
            if (typeof segItem.rms === 'number' && segItem.rms < 0.0003 && (segItem.activeSpeechSec || 0) < 3) {
              segmentStates[sIdx] = {
                index: sIdx,
                status: 'silence',
                text: '',
                finishReason: 'SILENCE_SKIP',
                modelUsed: '',
                keySlot: '',
                attempts: 0,
                durationSec: Math.round(segItem.durationSec || 0),
                activeSpeechSec: Math.round(segItem.activeSpeechSec || 0),
                chars: 0,
                error: ''
              };
              savedSegments[sIdx] = SILENCE_SEGMENT_SENTINEL;
              await persistSegmentedCheckpoint(false);
              if (onProgressMilestone) {
                onProgressMilestone(pct, `🔇 Parte ${sIdx + 1}/${totalSegs} sem voz (silêncio) — pulada para evitar alucinação`);
              }
              continue;
            }
            if (madeNetworkCallInPrevSeg) {
              await sleepWithSignal(1200, cancelSignal);
            }
            madeNetworkCallInPrevSeg = true;
            failedSegmentNum = sIdx + 1;
            if (onProgressMilestone) {
              onProgressMilestone(
                pct,
                `🎙️ Etapa 1/2 (Gemini): Transcrevendo parte ${sIdx + 1}/${totalSegs} (100% do áudio)...`
              );
            }
            const segBase64 = await blobToBase64(segItem.blob);
            const segPrompt = `${baseVerbatimPrompt}\n\n[PARTE ${sIdx + 1} DE ${totalSegs} DESTA CONSULTA LONGA]: Transcreva 100% do áudio deste trecho do primeiro ao último segundo sem resumir nem pular falas, iniciando TODA linha de fala com "[MÉDICO]: ", "[PACIENTE]: " ou "[ACOMPANHANTE]: ".`;
            const segBody = {
              contents: [{
                role: 'user',
                parts: [
                  { inlineData: { mimeType: 'audio/wav', data: segBase64 } },
                  { text: segPrompt }
                ]
              }],
              generationConfig: {
                temperature: 0.0,
                maxOutputTokens: 65536
              }
            };

            let segRes = null;
            let primaryCallErr = null;
            const segFallbackStartIdx = consultFallbackEvents.length;
            const estSegTokens = estimateRequestTokens(segBody, { audioDurationSec: segItem.durationSec || 0 });
            segEstTokensByIdx[sIdx] = estSegTokens;
            diagTelemetry.stage1EstTokens = segEstTokensByIdx.reduce((a, b) => a + b, 0);
            if (typeof console.debug === 'function') {
              console.debug(`[Stage1 TPM] Parte ${sIdx + 1}/${totalSegs} | audioBytes=${segItem.blob?.size || 0} | base64Bytes=${segBase64.length} | durationSec=${Math.round(segItem.durationSec || 0)} | estTokens≈${estSegTokens}`);
            }
            try {
              segRes = await callGeminiWithFallbackAndRetry(segBody, apiKey, (statusMsg) => {
                if (onProgressMilestone) {
                  onProgressMilestone(null, null, statusMsg.replace(/^⚡\s*Estruturando\s*/i, '').replace(/^\(|\)\.\.\.$/g, ''));
                }
              }, {
                allowLiveFallback: false,
                preferLiteFirst: true,
                maxRounds: 2,
                disableThinking: true,
                stickyModel: consultationStickyModelRef.value || undefined,
                fastTimeoutMs: 110000,
                overallTimeoutMs: 240000,
                stageLabel: 'stage1',
                consultationId: consultation.id,
                runId: diagTelemetry.runId,
                fallbackEventsOut: consultFallbackEvents,
                signal: cancelSignal
              });
            } catch (err) {
              if (err?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
                throw err;
              }
              primaryCallErr = err;
            }

            const segFailedPairs = [];
            for (const fbEvt of consultFallbackEvents.slice(segFallbackStartIdx)) {
              if (fbEvt && fbEvt.model && fbEvt.keySlot) {
                triedPairsBySeg[sIdx].add(`${fbEvt.model}|${fbEvt.keySlot}`);
                if (!segFailedPairs.some(p => p.model === fbEvt.model && p.keySlot === fbEvt.keySlot)) {
                  segFailedPairs.push({ model: fbEvt.model, keySlot: fbEvt.keySlot });
                }
              }
            }

            if (segRes) {
              if (!consultationStickyModelRef.value && segRes.modelUsed) {
                consultationStickyModelRef.value = segRes.modelUsed;
              }
              if (segRes.downgradedFrom) {
                stage1SegmentWarnings.push(`⚠️ Parte ${sIdx + 1}/${totalSegs}: fallback de tier (${segRes.downgradedFrom} → ${formatModelName(segRes.modelUsed)}).`);
              }
              if (segRes.payloadMutated) {
                stage1SegmentWarnings.push(`⚠️ Parte ${sIdx + 1}/${totalSegs}: maxOutputTokens reduzido de ${segRes.payloadMutated.maxOutputTokensFrom} para ${segRes.payloadMutated.maxOutputTokensTo}.`);
              }
            }

            let segVal = segRes ? validateGeminiResponse(segRes.responseJson) : {
              ok: false, isComplete: false, isBlocked: false, isTruncated: false, isAbnormalFinish: true,
              blockReason: '', finishReason: 'ERROR', effectiveReason: 'ERROR', text: ''
            };
            let segText = segVal.text || '';
            let effectiveFinishReason = segVal.effectiveReason || '';
            let segModelUsed = segRes?.modelUsed || '';
            let segKeySlot = segRes?.keySlot || (segRes?.keyIndex ? `Chave ${segRes.keyIndex}` : '');
            let segAttempts = segRes?.attempts || 1;
            let segErrorMsg = primaryCallErr ? (primaryCallErr.message || String(primaryCallErr)) : '';
            if (segRes) {
              totalTokensUsed += segRes.responseJson?.usageMetadata?.totalTokenCount || 0;
              lastModelUsed = segRes.modelUsed || lastModelUsed;
            }

            const isNoSpeechMarker = (t) => !t || t.trim().length < 5 || /^\[?\s*(?:sem\s+fala|sil[êe]ncio|ru[íi]do\s+ambiente|inaud[íi]vel)\s*\]?\.?$/i.test(t.trim());
            const isFinalSeg = (sIdx === totalSegs - 1);
            const activeSpeechSec = typeof segItem.activeSpeechSec === 'number' ? segItem.activeSpeechSec : (segItem.durationSec || 0);
            const expectedMinChars = activeSpeechSec >= 20
              ? Math.max(80, Math.round(activeSpeechSec * 5))
              : (isFinalSeg && activeSpeechSec >= 10
                ? Math.max(60, Math.round(activeSpeechSec * 5))
                : ((segItem.durationSec && segItem.durationSec >= 45) ? Math.min(450, Math.round(segItem.durationSec * 3)) : 60));
            const segDiagBeforeRetry = diagnoseStage1SegmentIncompleteness({
              segVal,
              segText,
              activeSpeechSec,
              durationSec: segItem.durationSec || 0,
              expectedMinChars,
              segErrorMsg,
              isNoSpeech: isNoSpeechMarker(segText)
            });
            const segDensityBefore = evaluateStage1SegmentDensity({
              segText,
              activeSpeechSec,
              durationSec: segItem.durationSec || 0,
              modelUsed: segModelUsed,
              isFinalSegment: isFinalSeg
            });
            const segNeedsRetry = !segRes
              || segDiagBeforeRetry.incomplete
              || (activeSpeechSec >= 12 && segText.length < expectedMinChars)
              || isNoSpeechMarker(segText);
            const needsDensityUpgradeRetry = Boolean(
              segRes
              && !segNeedsRetry
              && segDensityBefore.isLowDensity
              && (segDensityBefore.isWeakLiteModel || segDensityBefore.charsPerSec < 6.5)
            );

            if (segRes && segModelUsed && segKeySlot) {
              triedPairsBySeg[sIdx].add(`${segModelUsed}|${segKeySlot}`);
            }

            if (segNeedsRetry || needsDensityUpgradeRetry) {
              if (segRes && segModelUsed && segKeySlot) {
                if (!segFailedPairs.some(p => p.model === segModelUsed && p.keySlot === segKeySlot)) {
                  segFailedPairs.push({ model: segModelUsed, keySlot: segKeySlot });
                }
                if (segNeedsRetry) {
                  invalidateLastHealthyStage1Pair(findKeyBySlotOrDefault(segKeySlot, segRes.keyIndex), segModelUsed);
                }
              }
              try {
                const silenceAllowance = activeSpeechSec < 8
                  ? ' Se realmente houver APENAS silêncio sem nenhuma palavra audível, responda: [SEM FALA].'
                  : ' Este trecho possui fala humana audível detectada no áudio: NÃO responda [SEM FALA] e transcreva TODAS as palavras audíveis!';
                const retrySegBody = {
                  contents: [{
                    role: 'user',
                    parts: [
                      { inlineData: { mimeType: 'audio/wav', data: segBase64 } },
                      { text: `${segPrompt}\n\nATENÇÃO CRÍTICA: A tentativa anterior omitiu, resumiu em excesso, truncou ou retornou vazio neste trecho (parte ${sIdx + 1}/${totalSegs}). Transcreva 100% de TODAS as palavras audíveis deste bloco do início ao último segundo, sem resumir!${silenceAllowance}` }
                    ]
                  }],
                  generationConfig: {
                    temperature: 0.1,
                    maxOutputTokens: 65536
                  }
                };
                // Se bloqueou/MAX_TOKENS ou teve baixa densidade (<7 chars/s), exclui o modelo atual para subir de modelo; se apenas truncou/STOP normal no par, exclui os pares que já falharam/truncaram neste segmento e limita o orçamento quando há rescuePass ao final.
                const shouldExcludePrevModel = Boolean(segRes?.modelUsed && (segVal.isTruncated || segVal.isBlocked || needsDensityUpgradeRetry));
                const upgradeExcludeModels = needsDensityUpgradeRetry
                  ? (segDensityBefore.isWeakLiteModel ? [segRes.modelUsed] : [segRes.modelUsed, 'gemini-3.1-flash-lite'])
                  : (shouldExcludePrevModel ? [segRes.modelUsed] : []);
                const deprioritizePrevPair = (!shouldExcludePrevModel && segRes?.modelUsed && segKeySlot)
                  ? [{ keySlot: segKeySlot, model: segRes.modelUsed }]
                  : [];
                const hasRescueBudget = totalSegs > 1;
                const retryRes = await callGeminiWithFallbackAndRetry(retrySegBody, apiKey, null, {
                  allowLiveFallback: false,
                  preferLiteFirst: needsDensityUpgradeRetry ? segDensityBefore.isWeakLiteModel : true,
                  maxRounds: 1,
                  disableThinking: true,
                  stickyModel: (!shouldExcludePrevModel && !needsDensityUpgradeRetry && deprioritizePrevPair.length === 0) ? (consultationStickyModelRef.value || segRes?.modelUsed || undefined) : undefined,
                  excludeModels: upgradeExcludeModels,
                  excludePairs: segFailedPairs,
                  deprioritizePairs: deprioritizePrevPair,
                  fastTimeoutMs: hasRescueBudget ? 60000 : 110000,
                  stage1FailoverTimeoutMs: hasRescueBudget ? 35000 : undefined,
                  overallTimeoutMs: hasRescueBudget ? 70000 : 180000,
                  stageLabel: 'stage1',
                  consultationId: consultation.id,
                  runId: diagTelemetry.runId,
                  fallbackEventsOut: consultFallbackEvents,
                  signal: cancelSignal
                });
                const retryVal = validateGeminiResponse(retryRes.responseJson);
                totalTokensUsed += retryRes.responseJson?.usageMetadata?.totalTokenCount || 0;
                segAttempts += (retryRes.attempts || 1);
                const retrySlotUsed = retryRes.keySlot || (retryRes.keyIndex ? `Chave ${retryRes.keyIndex}` : '');
                if (retryRes.modelUsed && retrySlotUsed) {
                  triedPairsBySeg[sIdx].add(`${retryRes.modelUsed}|${retrySlotUsed}`);
                }
                if (retryRes.downgradedFrom) {
                  stage1SegmentWarnings.push(`⚠️ Parte ${sIdx + 1}/${totalSegs} (retry): fallback de tier (${retryRes.downgradedFrom} → ${formatModelName(retryRes.modelUsed)}).`);
                }
                const retryDiag = diagnoseStage1SegmentIncompleteness({
                  segVal: retryVal,
                  segText: retryVal.text,
                  activeSpeechSec,
                  durationSec: segItem.durationSec || 0,
                  expectedMinChars,
                  isNoSpeech: isNoSpeechMarker(retryVal.text)
                });
                const retryBetter = (segDiagBeforeRetry.hasRepeat && !retryDiag.hasRepeat && !isNoSpeechMarker(retryVal.text))
                  || (!retryDiag.hasRepeat && !isNoSpeechMarker(retryVal.text) && retryVal.text.length > segText.length)
                  || (!retryDiag.hasRepeat && retryVal.isComplete && !segVal.isComplete && !isNoSpeechMarker(retryVal.text));
                if (retryBetter) {
                  segText = retryVal.text;
                  segVal = retryVal;
                  effectiveFinishReason = retryVal.effectiveReason;
                  segModelUsed = retryRes.modelUsed || segModelUsed;
                  segKeySlot = retrySlotUsed || segKeySlot;
                  segErrorMsg = '';
                  lastModelUsed = retryRes.modelUsed || lastModelUsed;
                } else if (retryVal.isBlocked || retryVal.isTruncated) {
                  segVal = retryVal;
                  effectiveFinishReason = retryVal.effectiveReason;
                }
              } catch (retryErr) {
                if (retryErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
                  throw retryErr;
                }
                const retryErrStr = sanitizeDiagnosticText(retryErr?.message || String(retryErr));
                segErrorMsg = segErrorMsg ? `${segErrorMsg} | Retry: ${retryErrStr}` : retryErrStr;
                pushTechnicalError('stage1-segment-retry', `Parte ${sIdx + 1}/${totalSegs}: ${retryErrStr}`);
              }
            }

            const finalSegDiag = diagnoseStage1SegmentIncompleteness({
              segVal,
              segText,
              activeSpeechSec,
              durationSec: segItem.durationSec || 0,
              expectedMinChars,
              segErrorMsg,
              isNoSpeech: isNoSpeechMarker(segText)
            });

            // Decide o estado final do segmento sem perda silenciosa
            if (segVal.isBlocked) {
              pushTechnicalError('stage1-segment-blocked', `Parte ${sIdx + 1}/${totalSegs}: ${effectiveFinishReason} | model=${segModelUsed || 'n/a'} | keySlot=${segKeySlot || 'n/a'}`);
              segmentStates[sIdx] = {
                index: sIdx,
                status: 'failed',
                text: '',
                finishReason: effectiveFinishReason,
                modelUsed: segModelUsed,
                keySlot: segKeySlot,
                attempts: segAttempts,
                durationSec: Math.round(segItem.durationSec || 0),
                activeSpeechSec: Math.round(activeSpeechSec || 0),
                chars: 0,
                error: `Bloqueado (${effectiveFinishReason})`
              };
              savedSegments[sIdx] = '';
              stage1SegmentWarnings.push(`⚠️ Parte ${sIdx + 1}/${totalSegs} bloqueada (${effectiveFinishReason}) — marcador [PARTE ${sIdx + 1}/${totalSegs} INCOMPLETA/FALHOU] inserido.`);
            } else if (segVal.isTruncated || (segVal.isAbnormalFinish && activeSpeechSec >= 8) || (activeSpeechSec >= 8 && (isNoSpeechMarker(segText) || segText.trim().length < expectedMinChars)) || finalSegDiag.hasRepeat) {
              const hasPartialText = !isNoSpeechMarker(segText) && segText.trim().length >= 5;
              const segStatus = hasPartialText ? 'truncated' : 'failed';
              const cleanPartial = hasPartialText ? normalizeTranscriptSpeakerLabels(segText) : '';
              const finalReason = finalSegDiag.reason || (segErrorMsg ? sanitizeDiagnosticText(segErrorMsg, 80) : (effectiveFinishReason || 'low-density'));
              segmentStates[sIdx] = {
                index: sIdx,
                status: segStatus,
                text: cleanPartial,
                finishReason: effectiveFinishReason || 'INCOMPLETE',
                modelUsed: segModelUsed,
                keySlot: segKeySlot,
                attempts: segAttempts,
                durationSec: Math.round(segItem.durationSec || 0),
                activeSpeechSec: Math.round(activeSpeechSec || 0),
                chars: cleanPartial.length,
                incompleteReason: finalReason,
                error: finalReason
              };
              savedSegments[sIdx] = '';
              pushTechnicalError(
                'stage1-segment-incomplete',
                `Parte ${sIdx + 1}/${totalSegs} (${segStatus}) | reason=${finalReason} | finish=${effectiveFinishReason || 'MISSING'} | model=${segModelUsed || 'n/a'} | keySlot=${segKeySlot || 'n/a'} | chars=${cleanPartial.length}/${expectedMinChars} | durationSec=${Math.round(segItem.durationSec || 0)}`
              );
              stage1SegmentWarnings.push(`⚠️ Parte ${sIdx + 1}/${totalSegs} ${segStatus === 'truncated' ? 'truncada' : 'falhou'} (${finalReason}, ${effectiveFinishReason || 'INCOMPLETE'}) — clique em Atualizar para retentar.`);
            } else if (isNoSpeechMarker(segText)) {
              segmentStates[sIdx] = {
                index: sIdx,
                status: 'silence',
                text: '',
                finishReason: effectiveFinishReason || 'STOP',
                modelUsed: segModelUsed,
                keySlot: segKeySlot,
                attempts: segAttempts,
                durationSec: Math.round(segItem.durationSec || 0),
                activeSpeechSec: Math.round(activeSpeechSec || 0),
                chars: 0,
                error: ''
              };
              savedSegments[sIdx] = SILENCE_SEGMENT_SENTINEL;
              if (onProgressMilestone) {
                onProgressMilestone(pct, `🔇 Parte ${sIdx + 1}/${totalSegs} sem fala humana audível — avançando...`);
              }
            } else if (segVal.isAbnormalFinish && !isNoSpeechMarker(segText)) {
              const cleanPartial = normalizeTranscriptSpeakerLabels(segText);
              segmentStates[sIdx] = {
                index: sIdx,
                status: 'truncated',
                text: cleanPartial,
                finishReason: effectiveFinishReason || 'MISSING',
                modelUsed: segModelUsed,
                keySlot: segKeySlot,
                attempts: segAttempts,
                durationSec: Math.round(segItem.durationSec || 0),
                activeSpeechSec: Math.round(activeSpeechSec || 0),
                chars: cleanPartial.length,
                error: `finishReason=${effectiveFinishReason || 'MISSING'}`
              };
              savedSegments[sIdx] = '';
              stage1SegmentWarnings.push(`⚠️ Parte ${sIdx + 1}/${totalSegs} encerrou com finishReason=${effectiveFinishReason || 'MISSING'} — possível corte.`);
            } else {
              const normalizedSeg = normalizeTranscriptSpeakerLabels(segText);
              const finalDensity = evaluateStage1SegmentDensity({
                segText: normalizedSeg,
                activeSpeechSec,
                durationSec: segItem.durationSec || 0,
                modelUsed: segModelUsed,
                isFinalSegment: isFinalSeg
              });
              segmentStates[sIdx] = {
                index: sIdx,
                status: 'ok',
                text: normalizedSeg,
                finishReason: effectiveFinishReason || 'STOP',
                modelUsed: segModelUsed,
                keySlot: segKeySlot,
                attempts: segAttempts,
                durationSec: Math.round(segItem.durationSec || 0),
                activeSpeechSec: Math.round(activeSpeechSec || 0),
                chars: normalizedSeg.length,
                lowDensity: finalDensity.isLowDensity,
                charsPerSec: finalDensity.charsPerSec,
                error: ''
              };
              if (finalDensity.isLowDensity) {
                stage1SegmentWarnings.push(`⚠️ Etapa 1 (Parte ${sIdx + 1}/${totalSegs}): baixa densidade de transcrição (${finalDensity.charsPerSec.toFixed(1)} chars/s, ${normalizedSeg.length} chars em ${Math.round(segItem.durationSec || 0)}s com ${segModelUsed || 'n/a'}) — conferir possível omissão.`);
                pushTechnicalError('stage1-low-density', `Parte ${sIdx + 1}/${totalSegs} | ${finalDensity.charsPerSec.toFixed(1)} chars/s | chars=${normalizedSeg.length} | dur=${Math.round(segItem.durationSec || 0)}s | speech=${Math.round(activeSpeechSec)}s | model=${segModelUsed || 'n/a'} | keySlot=${segKeySlot || 'n/a'}`);
              }
              savedSegments[sIdx] = normalizedSeg;
            }

            console.info(`[Stage1 Seg ${sIdx + 1}/${totalSegs}] status=${segmentStates[sIdx].status} keySlot=${segmentStates[sIdx].keySlot || '-'} model=${segmentStates[sIdx].modelUsed || '-'} attempts=${segmentStates[sIdx].attempts} finishReason=${segmentStates[sIdx].finishReason || '-'} chars=${segmentStates[sIdx].chars || 0}`);
            if (segmentStates[sIdx].status === 'truncated' || segmentStates[sIdx].status === 'failed') {
              if (segmentStates[sIdx].modelUsed && segmentStates[sIdx].keySlot) {
                invalidateLastHealthyStage1Pair(findKeyBySlotOrDefault(segmentStates[sIdx].keySlot), segmentStates[sIdx].modelUsed);
              }
            }
            if (segmentStates[sIdx].modelUsed) diagTelemetry.stage1Model = segmentStates[sIdx].modelUsed;
            if (segmentStates[sIdx].keySlot) diagTelemetry.stage1KeySlot = segmentStates[sIdx].keySlot;
            if (segmentStates[sIdx].finishReason) diagTelemetry.stage1FinishReason = segmentStates[sIdx].finishReason;
            await persistSegmentedCheckpoint(false);
          }

          // Passe de resgate ao final da Etapa 1: se algum segmento ficou truncated/failed e um par diferente concluiu segmentos com sucesso, refaz no par vencedor
          const rescueIndices = segmentStates
            .map((st, idx) => (st && (st.status === 'truncated' || st.status === 'failed')) ? idx : -1)
            .filter(idx => idx >= 0);
          if (rescueIndices.length > 0) {
            const winningPairStats = new Map();
            for (const st of segmentStates) {
              if (!st || st.status !== 'ok' || !st.modelUsed || !st.keySlot || st.lowDensity) continue;
              const pKey = `${st.modelUsed}|${st.keySlot}`;
              const prev = winningPairStats.get(pKey) || { model: st.modelUsed, keySlot: st.keySlot, okCount: 0 };
              prev.okCount++;
              winningPairStats.set(pKey, prev);
            }
            const winningPairs = Array.from(winningPairStats.values()).sort((a, b) => {
              if (b.okCount !== a.okCount) return b.okCount - a.okCount;
              const aLite = isLiteModelName(a.model) ? 1 : 0;
              const bLite = isLiteModelName(b.model) ? 1 : 0;
              if (aLite !== bLite) return aLite - bLite;
              return scoreGeminiModelPriority(b.model) - scoreGeminiModelPriority(a.model);
            });
            if (isLastHealthyStage1PairFresh()) {
              const healthyKeyIdx = allStage1Keys.findIndex(k => getKeyShortHash(k) === lastHealthyStage1Pair.keyHash);
              if (healthyKeyIdx >= 0) {
                const healthySlot = `Chave ${healthyKeyIdx + 1}`;
                const healthyKey = allStage1Keys[healthyKeyIdx];
                const hasCooldown = Boolean(getPairCooldownInfo(healthyKey, lastHealthyStage1Pair.model, Date.now(), 'audio'));
                if (!hasCooldown && !winningPairs.some(p => p.model === lastHealthyStage1Pair.model && p.keySlot === healthySlot)) {
                  winningPairs.push({ model: lastHealthyStage1Pair.model, keySlot: healthySlot, okCount: 0 });
                }
              }
            }

            const isNoSpeechRescue = (t) => !t || t.trim().length < 5 || /^\[?\s*(?:sem\s+fala|sil[êe]ncio|ru[íi]do\s+ambiente|inaud[íi]vel)\s*\]?\.?$/i.test(t.trim());
            const stripSegmentWarningsForIndex = (segIndex) => {
              const segNumRe = new RegExp(`Parte\\s+${segIndex + 1}\\/${totalSegs}\\b`, 'i');
              for (let wIdx = stage1SegmentWarnings.length - 1; wIdx >= 0; wIdx--) {
                const w = stage1SegmentWarnings[wIdx];
                if (segNumRe.test(w) && /(?:truncad|falhou|bloqueada|baixa densidade|finishReason|incompleta)/i.test(w)) {
                  stage1SegmentWarnings.splice(wIdx, 1);
                }
              }
            };

            for (const rIdx of rescueIndices) {
              checkCancelled();
              const curSt = segmentStates[rIdx];
              const segItem = segmentedWavs[rIdx];
              if (!curSt || !segItem || !segItem.blob) continue;
              const curPairKey = (curSt.modelUsed && curSt.keySlot) ? `${curSt.modelUsed}|${curSt.keySlot}` : '';
              const candidateRescuePairs = winningPairs
                .filter(p => {
                  const pk = `${p.model}|${p.keySlot}`;
                  if (curPairKey && pk === curPairKey) return false;
                  if (triedPairsBySeg[rIdx] && triedPairsBySeg[rIdx].has(pk)) return false;
                  return true;
                })
                .slice(0, 2)
                .map(p => ({ model: p.model, keySlot: p.keySlot }));
              if (candidateRescuePairs.length === 0) continue;

              if (onProgressMilestone) {
                onProgressMilestone(56, `🩺 Resgatando Parte ${rIdx + 1}/${totalSegs} em ${formatModelName(candidateRescuePairs[0].model)} (${candidateRescuePairs[0].keySlot})...`);
              }
              try {
                const rescueBase64 = await blobToBase64(segItem.blob);
                const rescueSegPrompt = `${baseVerbatimPrompt}\n\n[PARTE ${rIdx + 1} DE ${totalSegs} DESTA CONSULTA LONGA]: Transcreva 100% do áudio deste trecho do primeiro ao último segundo sem resumir nem pular falas, iniciando TODA linha de fala com "[MÉDICO]: ", "[PACIENTE]: " ou "[ACOMPANHANTE]: ".\n\nATENÇÃO CRÍTICA (RESGATE): A parte ${rIdx + 1}/${totalSegs} ficou incompleta ou truncada em tentativa anterior. Transcreva integralmente TODAS as falas audíveis até o último segundo, com pontuação final completa.`;
                const rescueSegBody = {
                  contents: [{
                    role: 'user',
                    parts: [
                      { inlineData: { mimeType: 'audio/wav', data: rescueBase64 } },
                      { text: rescueSegPrompt }
                    ]
                  }],
                  generationConfig: {
                    temperature: 0.0,
                    maxOutputTokens: 65536
                  }
                };
                const rescueRes = await callGeminiWithFallbackAndRetry(rescueSegBody, apiKey, null, {
                  allowLiveFallback: false,
                  preferLiteFirst: false,
                  preferredPairs: candidateRescuePairs,
                  onlyPairs: true,
                  maxRounds: 1,
                  disableThinking: true,
                  fastTimeoutMs: 70000,
                  overallTimeoutMs: 90000,
                  stageLabel: 'stage1-rescue',
                  consultationId: consultation.id,
                  runId: diagTelemetry.runId,
                  fallbackEventsOut: consultFallbackEvents,
                  signal: cancelSignal
                });
                const rescueVal = validateGeminiResponse(rescueRes.responseJson);
                totalTokensUsed += rescueRes.responseJson?.usageMetadata?.totalTokenCount || 0;
                const rescueModel = rescueRes.modelUsed || candidateRescuePairs[0].model;
                const rescueSlot = rescueRes.keySlot || (rescueRes.keyIndex ? `Chave ${rescueRes.keyIndex}` : candidateRescuePairs[0].keySlot);
                const rescueText = normalizeTranscriptSpeakerLabels(rescueVal.text || '');
                const rescueSpeechSec = typeof segItem.activeSpeechSec === 'number' ? segItem.activeSpeechSec : (segItem.durationSec || 0);
                const isFinalRescue = (rIdx === totalSegs - 1);
                const rescueExpectedMin = rescueSpeechSec >= 20
                  ? Math.max(80, Math.round(rescueSpeechSec * 5))
                  : (isFinalRescue && rescueSpeechSec >= 10
                    ? Math.max(60, Math.round(rescueSpeechSec * 5))
                    : ((segItem.durationSec && segItem.durationSec >= 45) ? Math.min(450, Math.round(segItem.durationSec * 3)) : 60));
                const rescueDiag = diagnoseStage1SegmentIncompleteness({
                  segVal: rescueVal,
                  segText: rescueText,
                  activeSpeechSec: rescueSpeechSec,
                  durationSec: segItem.durationSec || 0,
                  expectedMinChars: rescueExpectedMin,
                  isNoSpeech: isNoSpeechRescue(rescueText)
                });
                const rescueDensity = evaluateStage1SegmentDensity({
                  segText: rescueText,
                  activeSpeechSec: rescueSpeechSec,
                  durationSec: segItem.durationSec || 0,
                  modelUsed: rescueModel,
                  isFinalSegment: isFinalRescue
                });
                const rescueIsMainModel = !isLiteModelName(rescueModel);
                const prevReason = String(curSt.incompleteReason || curSt.error || '');
                const hadNoEndOrEmpty = /no-end-punct|empty-or-no-speech/i.test(prevReason);
                const substantialRecovery = hadNoEndOrEmpty
                  && !rescueDiag.noEndPunct
                  && rescueText.length >= Math.max((curSt.chars || 0) + 120, Math.round((curSt.chars || 0) * 1.6));
                const isFullRescue = !rescueVal.isBlocked
                  && !rescueVal.isTruncated
                  && !rescueVal.isAbnormalFinish
                  && !rescueDiag.hasRepeat
                  && !isNoSpeechRescue(rescueText)
                  && (!rescueDiag.incomplete || substantialRecovery);
                const isVerifiedSparse = !isFullRescue
                  && rescueIsMainModel
                  && rescueVal.isComplete
                  && !rescueVal.isBlocked
                  && !rescueVal.isTruncated
                  && !rescueVal.isAbnormalFinish
                  && !rescueDiag.hasRepeat
                  && !rescueDiag.noEndPunct
                  && !isNoSpeechRescue(rescueText)
                  && rescueText.length > 0;

                if (isFullRescue) {
                  segmentStates[rIdx] = {
                    ...curSt,
                    status: 'ok',
                    text: rescueText,
                    finishReason: rescueVal.effectiveReason || 'STOP',
                    modelUsed: rescueModel,
                    keySlot: rescueSlot,
                    attempts: (curSt.attempts || 1) + (rescueRes.attempts || 1),
                    durationSec: Math.round(segItem.durationSec || 0),
                    activeSpeechSec: Math.round(rescueSpeechSec || 0),
                    chars: rescueText.length,
                    rescued: true,
                    verifiedSparse: false,
                    lowDensity: rescueDensity.isLowDensity && !rescueIsMainModel,
                    charsPerSec: rescueDensity.charsPerSec,
                    incompleteReason: '',
                    error: ''
                  };
                  savedSegments[rIdx] = rescueText;
                  stripSegmentWarningsForIndex(rIdx);
                  diagTelemetry.stage1Model = rescueModel;
                  diagTelemetry.stage1KeySlot = rescueSlot;
                  diagTelemetry.stage1FinishReason = rescueVal.effectiveReason || 'STOP';
                  lastModelUsed = rescueModel || lastModelUsed;
                } else if (isVerifiedSparse) {
                  segmentStates[rIdx] = {
                    ...curSt,
                    status: 'ok',
                    text: rescueText,
                    finishReason: 'STOP',
                    modelUsed: rescueModel,
                    keySlot: rescueSlot,
                    attempts: (curSt.attempts || 1) + (rescueRes.attempts || 1),
                    durationSec: Math.round(segItem.durationSec || 0),
                    activeSpeechSec: Math.round(rescueSpeechSec || 0),
                    chars: rescueText.length,
                    rescued: false,
                    verifiedSparse: true,
                    lowDensity: false,
                    charsPerSec: rescueDensity.charsPerSec,
                    incompleteReason: '',
                    error: ''
                  };
                  savedSegments[rIdx] = rescueText;
                  stripSegmentWarningsForIndex(rIdx);
                  diagTelemetry.stage1Model = rescueModel;
                  diagTelemetry.stage1KeySlot = rescueSlot;
                  diagTelemetry.stage1FinishReason = 'STOP';
                  lastModelUsed = rescueModel || lastModelUsed;
                } else if (rescueDiag.noEndPunct || rescueVal.isTruncated || rescueVal.isBlocked || rescueDiag.hasRepeat) {
                  invalidateLastHealthyStage1Pair(findKeyBySlotOrDefault(rescueSlot, rescueRes.keyIndex), rescueModel);
                }
              } catch (rescueErr) {
                if (rescueErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
                  throw rescueErr;
                }
                pushTechnicalError('stage1-rescue', `Parte ${rIdx + 1}/${totalSegs}: ${sanitizeDiagnosticText(rescueErr?.message || String(rescueErr))}`);
              }
            }
          }

          diagTelemetry.stage1SegmentSummary = buildStage1SegmentSummary(segmentStates);
          const hasIncompleteOrFailed = segmentStates.some(s => s.status === 'failed' || s.status === 'truncated');
          const hasAnyUsableSegment = segmentStates.some(s => s.status === 'ok' || (s.status === 'truncated' && s.text.length >= 15));
          const joinMeta = { trimmedChars: 0 };
          const combinedSegText = buildTranscriptFromSegmentStates(segmentStates, joinMeta);
          diagTelemetry.stage1OverlapTrimmedChars = joinMeta.trimmedChars || 0;
          const totalActiveSpeechSec = segmentStates.reduce((acc, st) => acc + (st && st.status !== 'silence' ? (Number(st.activeSpeechSec || 0) || Number(st.durationSec || 0)) : 0), 0);
          if (combinedSegText.length > 0 && totalActiveSpeechSec >= 60 && !stage1SegmentWarnings.some(w => /baixa densidade/i.test(w))) {
            const overallCps = combinedSegText.length / totalActiveSpeechSec;
            if (overallCps < 7.0) {
              stage1SegmentWarnings.push(`⚠️ Etapa 1: baixa densidade global de transcrição (${overallCps.toFixed(1)} chars/s, ${combinedSegText.length} chars em ${Math.round(consultation.durationSeconds || totalActiveSpeechSec)}s) — conferir possível omissão.`);
            }
          }

          if (hasAnyUsableSegment && combinedSegText.length >= 15) {
            const prevRaw = String(consultation.previousRawTranscript || '').trim();
            const newSegHash = computeTranscriptAnchorHash(combinedSegText);
            if (prevRaw && !appendedSegmentHashes.includes(newSegHash)) {
              verbatimTranscript = `${prevRaw}\n\n--- CONTINUAÇÃO DO ATENDIMENTO ---\n${combinedSegText}`;
              includesPreviousRawFlag = true;
              if (newSegHash) appendedSegmentHashes.push(newSegHash);
            } else {
              verbatimTranscript = combinedSegText;
              includesPreviousRawFlag = Boolean(prevRaw);
            }
            verbatimTranscript = normalizeTranscriptSpeakerLabels(verbatimTranscript);
            activeTranscriptionSource = 'gemini-cloud';
            stage1CompleteFlag = !hasIncompleteOrFailed;
            consultation.transcriptionEngine = 'gemini-cloud';
            consultation.whisperModelUsed = '';
            consultation.forceCloudAudioTranscription = false;
            consultation._stage1Complete = stage1CompleteFlag;
            consultation._stage1SegmentStates = segmentStates.map(st => ({ ...st }));
            consultation._stage1CompletedSegments = stage1CompleteFlag ? [] : [...savedSegments];
            consultation._stage1AudioSignature = stage1CompleteFlag ? '' : stage1AudioSignature;
            consultation._appendedSegmentIds = [...appendedSegmentHashes];
            consultation.rawTranscript = fixBrazilianMedicationSpelling(verbatimTranscript);
            await persistConsultationProgress((cur) => {
              cur.transcriptionEngine = 'gemini-cloud';
              cur.whisperModelUsed = '';
              cur.forceCloudAudioTranscription = false;
              cur._stage1Complete = stage1CompleteFlag;
              cur._stage1SegmentStates = consultation._stage1SegmentStates;
              cur._stage1CompletedSegments = consultation._stage1CompletedSegments;
              cur._stage1AudioSignature = consultation._stage1AudioSignature;
              cur._appendedSegmentIds = consultation._appendedSegmentIds;
              cur.rawTranscript = consultation.rawTranscript;
              const resolvedPartsSet = new Set(
                segmentStates
                  .map((st, idx) => (st && (st.rescued || st.verifiedSparse)) ? (idx + 1) : -1)
                  .filter(n => n > 0)
              );
              const existingAlerts = (Array.isArray(cur.auditAlerts) ? cur.auditAlerts : []).filter(a => {
                if (resolvedPartsSet.size === 0) return true;
                const mPart = String(a || '').match(/Parte\s+(\d+)\//i);
                return !(mPart && resolvedPartsSet.has(Number(mPart[1])) && /(?:truncad|falhou|bloqueada|baixa densidade|finishReason|incompleta)/i.test(String(a || '')));
              });
              cur.auditAlerts = [...new Set([...existingAlerts, ...stage1SegmentWarnings])];
            });
          } else {
            await persistSegmentedCheckpoint(false);
            throw new Error('As partes segmentadas do áudio não produziram transcrição clínica suficiente.');
          }
        } catch (segErr) {
          if (segErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
            throw createUserCancelledError();
          }
          console.warn('Etapa 1 segmentada (Gemini) falhou:', segErr);
          const errStr = String(segErr?.message || '');
          pushTechnicalError('stage1-segment', `Parte ${failedSegmentNum || '?'}/${totalSegs}: ${errStr}`);
          if (/503|429|high\s+demand|overloaded|quota|limite|timeout|rede|network/i.test(errStr)) {
            lastGeminiAudioOverloadAt = Date.now();
          }
          if (audioEngineMode === 'auto' && pcSupportsFastWhisper && !consultation.forceCloudAudioTranscription && !triedWhisperThisRun && localAudioBlobs.length > 0) {
            try {
              if (onProgressMilestone) {
                onProgressMilestone(20, '🔄 Modo Auto: Gemini ocupado (503/limite) — alternando para Whisper Local...');
              }
              stage1SegmentWarnings.push('ℹ️ Fallback de transcrição: Gemini → Whisper Local.');
              await runLocalWhisperStage1('🔄 Modo Auto: Gemini ocupado (503/limite) — alternando sozinho para o Whisper Local!');
            } catch (autoWhisperErr) {
              console.warn('Fallback automático p/ Whisper também falhou:', autoWhisperErr);
            }
          }
          if (!verbatimTranscript) {
            if (consultation.previousRawTranscript || consultation.previousEvolutionText) {
              throw new Error('Não foi possível transcrever a continuação agora. A evolução anterior foi preservada — clique em "Atualizar" para tentar novamente.');
            }
            const shortCause = sanitizeDiagnosticText(errStr).replace(/\s+/g, ' ').trim().slice(0, 140);
            throw new Error(`Transcrição interrompida na parte ${failedSegmentNum || '?'}/${totalSegs}${shortCause ? ` (${shortCause})` : ''} — partes já concluídas foram salvas! Clique em "Atualizar" para continuar.`);
          }
        }
      } else {
        await ensureGeminiAudioPartsPrepared();
        if (audioParts.length > 0) {
          if (onProgressMilestone) {
            onProgressMilestone(22, audioParts.length > 1
              ? `🎙️ Etapa 1/2 (Gemini): Juntando e transcrevendo os ${audioParts.length} arquivos de áudio...`
              : '🎙️ Etapa 1/2 (Gemini): Transcrevendo 100% do áudio palavra por palavra...');
          }
          try {
            const stage1Body = {
              contents: [{
                role: 'user',
                parts: [
                  ...audioParts,
                  { text: baseVerbatimPrompt }
                ]
              }],
              generationConfig: {
                temperature: 0.0,
                maxOutputTokens: 65536
              }
            };
            // TODO: Conectar futuramente transporte PCM 16 kHz dedicado para Gemini Transcribe Live 1 / Gemini Transcribe 1
            const estNonSegTokens = estimateRequestTokens(stage1Body, { audioDurationSec: consultation.durationSeconds || 0 });
            diagTelemetry.stage1EstTokens = estNonSegTokens;
            diagTelemetry.stage1Segments = audioParts.length || 1;
            diagTelemetry.stage1AudioBytes = localAudioBlobs.reduce((acc, b) => acc + (b?.size || 0), 0);
            diagTelemetry.stage1MimeType = (localAudioBlobs[0]?.type || 'audio/webm').split(';')[0].trim();
            if (typeof console.debug === 'function') {
              console.debug(`[Stage1 TPM] Monolítico | parts=${audioParts.length} | durationSec=${Math.round(consultation.durationSeconds || 0)} | estTokens≈${estNonSegTokens}`);
            }
            const stage1Res = await callGeminiWithFallbackAndRetry(stage1Body, apiKey, (statusMsg) => {
              if (onProgressMilestone) {
                onProgressMilestone(null, null, statusMsg.replace(/^⚡\s*Estruturando\s*/i, '').replace(/^\(|\)\.\.\.$/g, ''));
              }
            }, { allowLiveFallback: false, preferLiteFirst: true, maxRounds: 2, disableThinking: true, fastTimeoutMs: 140000, overallTimeoutMs: 240000, stageLabel: 'stage1', consultationId: consultation.id, runId: diagTelemetry.runId, fallbackEventsOut: consultFallbackEvents, signal: cancelSignal });
            let stage1Val = validateGeminiResponse(stage1Res.responseJson);
            let stage1Text = stage1Val.text;
            totalTokensUsed += stage1Res.responseJson?.usageMetadata?.totalTokenCount || 0;
            lastModelUsed = stage1Res.modelUsed || lastModelUsed;
            diagTelemetry.stage1Model = stage1Res.modelUsed || diagTelemetry.stage1Model;
            diagTelemetry.stage1KeySlot = stage1Res.keySlot || (stage1Res.keyIndex ? `Chave ${stage1Res.keyIndex}` : diagTelemetry.stage1KeySlot);
            diagTelemetry.stage1FinishReason = stage1Val.effectiveReason || diagTelemetry.stage1FinishReason;
            const monoDur = Math.round(consultation.durationSeconds || 0);
            diagTelemetry.stage1SegmentSummary = `${stage1Val.isTruncated || stage1Val.isBlocked || stage1Val.isAbnormalFinish ? 'truncated=1' : 'ok=1'} | segs: P1:${diagTelemetry.stage1Model || 'n/a'}${diagTelemetry.stage1KeySlot ? (/^Chave\s+(\d+)/i.test(diagTelemetry.stage1KeySlot) ? `/C${diagTelemetry.stage1KeySlot.match(/^Chave\s+(\d+)/i)[1]}` : `/${diagTelemetry.stage1KeySlot}`) : ''}(${monoDur}s,${stage1Text.length}c)${stage1Val.isTruncated || stage1Val.isBlocked || stage1Val.isAbnormalFinish ? '[truncated]' : ''}`;
            if (stage1Res.downgradedFrom) {
              stage1SegmentWarnings.push(`⚠️ Etapa 1: fallback de tier (${stage1Res.downgradedFrom} → ${formatModelName(stage1Res.modelUsed)}).`);
            }
            if (stage1Res.payloadMutated) {
              stage1SegmentWarnings.push(`⚠️ Etapa 1: maxOutputTokens reduzido de ${stage1Res.payloadMutated.maxOutputTokensFrom} para ${stage1Res.payloadMutated.maxOutputTokensTo}.`);
            }

            const expectedMinNonSegChars = (consultation.durationSeconds || 0) >= 45
              ? Math.min(800, Math.round((consultation.durationSeconds || 0) * 3))
              : 0;
            const stage1NeedsRetry = stage1Val.isBlocked
              || stage1Val.isTruncated
              || stage1Val.isAbnormalFinish
              || (expectedMinNonSegChars > 0 && stage1Text.length < expectedMinNonSegChars);
            if (stage1NeedsRetry) {
              try {
                const retryStage1Body = {
                  contents: [{
                    role: 'user',
                    parts: [
                      ...audioParts,
                      { text: `${baseVerbatimPrompt}\n\nATENÇÃO CRÍTICA: A tentativa anterior truncou, encurtou ou falhou na transcrição. Transcreva 100% de TODAS as falas audíveis do primeiro ao último segundo sem resumir nem cortar nada!` }
                    ]
                  }],
                  generationConfig: {
                    temperature: 0.1,
                    maxOutputTokens: 65536
                  }
                };
                const shouldExcludeModel = Boolean(stage1Res.modelUsed && (stage1Val.isTruncated || stage1Val.isBlocked));
                const retryRes = await callGeminiWithFallbackAndRetry(retryStage1Body, apiKey, null, {
                  allowLiveFallback: false,
                  preferLiteFirst: true,
                  maxRounds: 1,
                  disableThinking: true,
                  stickyModel: !shouldExcludeModel ? (stage1Res.modelUsed || undefined) : undefined,
                  excludeModels: shouldExcludeModel ? [stage1Res.modelUsed] : [],
                  fastTimeoutMs: 140000,
                  overallTimeoutMs: 240000,
                  stageLabel: 'stage1',
                  fallbackEventsOut: consultFallbackEvents,
                  signal: cancelSignal
                });
                const retryVal = validateGeminiResponse(retryRes.responseJson);
                totalTokensUsed += retryRes.responseJson?.usageMetadata?.totalTokenCount || 0;
                if (retryVal.text.length > stage1Text.length || (retryVal.isComplete && !stage1Val.isComplete && retryVal.text.length >= 15)) {
                  stage1Text = retryVal.text;
                  stage1Val = retryVal;
                  lastModelUsed = retryRes.modelUsed || lastModelUsed;
                  diagTelemetry.stage1Model = retryRes.modelUsed || diagTelemetry.stage1Model;
                  diagTelemetry.stage1KeySlot = retryRes.keySlot || (retryRes.keyIndex ? `Chave ${retryRes.keyIndex}` : diagTelemetry.stage1KeySlot);
                  diagTelemetry.stage1FinishReason = retryVal.effectiveReason || diagTelemetry.stage1FinishReason;
                  diagTelemetry.stage1SegmentSummary = `${retryVal.isTruncated || retryVal.isBlocked || retryVal.isAbnormalFinish ? 'truncated=1' : 'ok=1'} | segs: P1:${diagTelemetry.stage1Model || 'n/a'}${diagTelemetry.stage1KeySlot ? `(${diagTelemetry.stage1KeySlot})` : ''}${retryVal.isTruncated || retryVal.isBlocked || retryVal.isAbnormalFinish ? '[truncated]' : ''}`;
                }
              } catch (retryNonSegErr) {
                if (retryNonSegErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
                  throw retryNonSegErr;
                }
                const errText = sanitizeDiagnosticText(retryNonSegErr?.message || String(retryNonSegErr));
                pushTechnicalError('stage1-nonseg-retry', errText);
                stage1SegmentWarnings.push(`⚠️ Falha no retry da transcrição completa: ${errText.slice(0, 120)}`);
              }
            }

            const stage1StillIncomplete = stage1Val.isTruncated
              || stage1Val.isBlocked
              || stage1Val.isAbnormalFinish
              || (expectedMinNonSegChars > 0 && stage1Text.length < expectedMinNonSegChars);
            if (stage1StillIncomplete) {
              stage1SegmentWarnings.push(`⚠️ Etapa 1 possivelmente incompleta (${stage1Val.effectiveReason}${expectedMinNonSegChars > 0 && stage1Text.length < expectedMinNonSegChars ? `, ${stage1Text.length} chars` : ''}) — conferir áudio original.`);
            }

            if (stage1Text && stage1Text.length >= 15) {
              stage1Text = normalizeTranscriptSpeakerLabels(stage1Text);
              const prevRaw = String(consultation.previousRawTranscript || '').trim();
              const nonSegHash = computeTranscriptAnchorHash(stage1Text);
              if (prevRaw && !appendedSegmentHashes.includes(nonSegHash)) {
                verbatimTranscript = `${prevRaw}\n\n--- CONTINUAÇÃO DO ATENDIMENTO ---\n${stage1Text}`;
                includesPreviousRawFlag = true;
                if (nonSegHash) appendedSegmentHashes.push(nonSegHash);
              } else {
                verbatimTranscript = stage1Text;
                includesPreviousRawFlag = Boolean(prevRaw);
              }
              verbatimTranscript = normalizeTranscriptSpeakerLabels(verbatimTranscript);
              activeTranscriptionSource = 'gemini-cloud';
              stage1CompleteFlag = !stage1StillIncomplete;
              consultation.transcriptionEngine = 'gemini-cloud';
              consultation.whisperModelUsed = '';
              consultation.forceCloudAudioTranscription = false;
              consultation._stage1Complete = stage1CompleteFlag;
              consultation._appendedSegmentIds = [...appendedSegmentHashes];
              consultation.rawTranscript = fixBrazilianMedicationSpelling(verbatimTranscript);
              await persistConsultationProgress((cur) => {
                cur.transcriptionEngine = 'gemini-cloud';
                cur.whisperModelUsed = '';
                cur.forceCloudAudioTranscription = false;
                cur._stage1Complete = stage1CompleteFlag;
                cur._appendedSegmentIds = consultation._appendedSegmentIds;
                cur.rawTranscript = consultation.rawTranscript;
                if (stage1SegmentWarnings.length > 0) {
                  cur.auditAlerts = [...new Set([...(cur.auditAlerts || []), ...stage1SegmentWarnings])];
                }
              });
            } else if ((consultation.durationSeconds || 0) >= 20) {
              throw new Error('A transcrição do áudio retornou vazia ou incompleta. Clique em "Atualizar" para tentar novamente.');
            }
          } catch (stage1Err) {
            if (stage1Err?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
              throw createUserCancelledError();
            }
            console.warn('Etapa 1 (Gemini) falhou:', stage1Err);
            const errStr = String(stage1Err?.message || '');
            pushTechnicalError('stage1-audio', errStr);
            if (/503|429|high\s+demand|overloaded|quota|limite|timeout|rede|network/i.test(errStr)) {
              lastGeminiAudioOverloadAt = Date.now();
            }

            // MODO AUTOMÁTICO INTELIGENTE: Gemini falhou (503 / limite / sobrecarga) -> alterna para Whisper Local APENAS em PCs com GPU WebGPU forte (evita congelar PCs simples de clínica!)
            if (audioEngineMode === 'auto' && pcSupportsFastWhisper && !consultation.forceCloudAudioTranscription && !triedWhisperThisRun && localAudioBlobs.length > 0) {
              try {
                if (onProgressMilestone) {
                  onProgressMilestone(20, '🔄 Modo Auto: Gemini ocupado (503/limite) — alternando para Whisper Local...');
                }
                stage1SegmentWarnings.push('ℹ️ Fallback de transcrição: Gemini → Whisper Local.');
                await runLocalWhisperStage1('🔄 Modo Auto: Gemini ocupado (503/limite) — alternando sozinho para o Whisper Local!');
              } catch (autoWhisperErr) {
                console.warn('Fallback automático p/ Whisper também falhou:', autoWhisperErr);
              }
            }

            // Atendimento continuado ou gravação comum sem transcrição: preserva dados anteriores e aciona retomada automática
            if (!verbatimTranscript) {
              if (consultation.previousRawTranscript || consultation.previousEvolutionText) {
                throw new Error('Não foi possível transcrever a continuação agora. A evolução anterior foi preservada — tentando retomar automaticamente.');
              }
              throw stage1Err;
            }
          }
        }
      }
    }

    if (!verbatimTranscript && consultation.rawTranscript) {
      verbatimTranscript = consultation.rawTranscript;
    }
    if (verbatimTranscript && verbatimTranscript.trim().length >= 25) {
      verbatimTranscript = normalizeTranscriptSpeakerLabels(verbatimTranscript);
      if (!hasTranscriptSpeakerLabels(verbatimTranscript) && apiKey) {
        try {
          const labeled = await attributeSpeakersToUnlabeledTranscript(
            verbatimTranscript,
            { templateId: consultation.templateId, templateName: tpl.name },
            apiKey,
            onProgressMilestone,
            cancelSignal
          );
          if (labeled && labeled !== verbatimTranscript) {
            verbatimTranscript = labeled;
            consultation.rawTranscript = fixBrazilianMedicationSpelling(verbatimTranscript);
            await persistConsultationProgress((cur) => {
              cur.rawTranscript = consultation.rawTranscript;
            });
          }
        } catch (speakerErr) {
          if (speakerErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
            throw createUserCancelledError();
          }
        }
      } else {
        consultation.rawTranscript = fixBrazilianMedicationSpelling(verbatimTranscript);
      }
    }
    if (!verbatimTranscript && hasAudioAttached) {
      await ensureGeminiAudioPartsPrepared();
    }
    if (consultation.forceCloudAudioTranscription) {
      consultation.forceCloudAudioTranscription = false;
    }

    // =========================================================================
    // ETAPA 2 DE 2 (ESTRUTURAÇÃO CLÍNICA COMPLETA A PARTIR DA TRANSCRIÇÃO INTEGRAL):
    // Com toda a conversa já transcrita palavra por palavra em texto, o modelo lê
    // cada linha do diálogo e converte 100% das queixas, história, exame físico e
    // condutas para a máscara clínica sem omitir absolutamente nada!
    // =========================================================================
    const hasPreTranscribedDialogue = Boolean(verbatimTranscript && verbatimTranscript.length >= 15);
    const consultPatientAge = consultation.patientAge || '';
    const consultPatientSex = (consultation.templateId === 'prenatal')
      ? 'F'
      : (consultation.patientSex || '');
    const promptText = window.buildMedicalEvolutionPrompt(
      tpl,
      consultation.quickNotes,
      consultation.zScoreSummary,
      examFiles.length > 0 || Boolean(preExams) || hasNotesExams || (isPrenatalConsult && Boolean(consultation.previousConsultationText)),
      consultation.previousEvolutionText || '',
      consultation.previousConsultationText || '',
      preExams,
      soapSubtypeHeader,
      hasPreTranscribedDialogue,
      consultPatientAge,
      consultPatientSex,
      consultVdVisitDate,
      activeTranscriptionSource,
      getPosteriorFlagForConsult(consultation),
      consultation.posteriorDateStr || ''
    );

    const parts = [];
    // 1. Instruções clínicas e máscara
    parts.push({ text: promptText });

    // 2. Inclui PDFs / Imagens de Exames (se já não tiverem sido transcritos na hora durante a consulta)
    if (!preExams) {
      if (examFiles.length > 0 && onProgressMilestone) {
        onProgressMilestone(60, '📄 Lendo PDFs / imagens de exames anexados...');
      }
      for (const exam of examFiles) {
        if (exam.blob && exam.blob.size > 0) {
          const mime = exam.mimeType || 'application/pdf';
          if (exam.blob.size > 15 * 1024 * 1024) {
            const fileUri = await uploadLargeFileToGeminiFileAPI(exam.blob, mime, apiKey);
            parts.push({ fileData: { mimeType: mime, fileUri } });
          } else {
            const base64Doc = await blobToBase64(exam.blob);
            parts.push({ inlineData: { mimeType: mime, data: base64Doc } });
          }
        }
      }
    }

    // 3. Por último (máxima atenção do modelo!), entrega a transcrição integral com âncoras de início/meio/fim
    //    (elimina o efeito "lost-in-the-middle" onde a IA lê o começo e pula a metade/final de consultas longas!)
    if (hasPreTranscribedDialogue) {
      let prevReinforcementText = '';
      if (consultation.previousConsultationText && consultation.previousConsultationText.trim()
        && consultation.templateId !== 'telessaude' && consultation.templateId !== 'ditado_tecnico') {
        const parsedPrevReinf = window.parsePreviousConsultationData
          ? window.parsePreviousConsultationData(consultation.previousConsultationText)
          : null;
        if (parsedPrevReinf) {
          if (parsedPrevReinf.hasExplicitHeaderLines && parsedPrevReinf.headerText) {
            prevReinforcementText = [
              parsedPrevReinf.headerText,
              (parsedPrevReinf.promotedFromAvaliacao || []).join('\n')
            ].filter(Boolean).join('\n');
          } else {
            prevReinforcementText = [
              parsedPrevReinf.headerText,
              (parsedPrevReinf.nonObjReferenceText || '').slice(0, 1800)
            ].filter(Boolean).join('\n\n');
          }
        }
      }
      const typedReinforcement = [
        consultation.zScoreSummary ? `DADOS ANTROPOMÉTRICOS / Z-SCORE / CÁLCULO OBSTÉTRICO DIGITADOS PELO MÉDICO (INCLUIR 100% NO TÍTULO/OBJETIVO/SUBJETIVO!):\n${consultation.zScoreSummary}` : '',
        consultation.quickNotes && consultation.quickNotes.trim() ? `ANOTAÇÕES RÁPIDAS DIGITADAS PELO MÉDICO (INCLUIR 100% NA EVOLUÇÃO!):\n${consultation.quickNotes.trim()}` : '',
        prevReinforcementText ? `DADOS PERMANENTES DA EVOLUÇÃO ANTERIOR (MANTER 100% NO CABEÇALHO "#" — COMORBIDADES, MUC, ALERGIAS, TABAGISMO, HISTÓRICO DO PARTO, TRIAGEM NEONATAL E VACINAS):\n${prevReinforcementText}` : ''
      ].filter(Boolean).join('\n\n');
      const anchoredTranscript = formatAnchoredTranscriptForPrompt(verbatimTranscript);
      parts.push({
        text: `=== TRANSCRIÇÃO LITERAL COMPLETA DO ÁUDIO DA CONSULTA DE HOJE ===\n${anchoredTranscript}\n${typedReinforcement ? `\n=== REFORÇO FINAL OBRIGATÓRIO — DADOS DIGITADOS PELO MÉDICO HOJE ===\n${typedReinforcement}\n` : ''}\nLEMBRETE FINAL DE COMPLETUDE E FIDELIDADE CLÍNICA (ZERO OMISSÃO): Leia a consulta do primeiro ao último trecho (INÍCIO, MEIO e FINAL), COMPREENDA o caso como um todo e conecte assuntos espalhados sobre o mesmo tema sem perder NENHUM detalhe clínico. REGRA DE OURO: Na dúvida se uma informação é clinicamente relevante, INCLUA-A no parágrafo temático correto; descarte APENAS ruído puramente social sem relação clínica ou repetição literal. É proibido omitir qualquer queixa principal ou secundária, sintoma negado relevante, cronologia, hábito de vida/alimentação, marco do desenvolvimento, histórico familiar/prenatal, Controle de HGT/PA, exame físico realmente avaliado, dado digitado acima, dose/concentração/posologia exata, exame solicitado, atestado/declaração, encaminhamento, retorno ou orientação do início ao fim da consulta.\nSEPARAÇÃO OBRIGATÓRIA DE HISTÓRICO vs HOJE E BASELINE DINÂMICO DO OBJETIVO: A evolução anterior serve APENAS como histórico permanente do cabeçalho "#" (e, no Pré-Natal, exames pré-natais). É PROIBIDO copiar exames complementares, achados de exame físico ou prescrições antigas da evolução anterior para os blocos de HOJE (exceto quando o médico explicitamente reavaliou/citou na transcrição ou notas de hoje). NO OBJETIVO (template geral presencial): use "BEG, LOC, MUC" como baseline quando não houver indicação explícita de teleconsulta, renovação sem exame, "não examinado" ou "sem exame físico" (nesses casos escreva "Não referido / não examinado"). Substitua cada sigla SOMENTE por achado objetivo afirmativo do exame físico atual ("ao exame", "exame físico", "apresenta-se", "encontra-se", "mucosas"), NUNCA por queixa subjetiva, efeito colateral ou histórico ("quadros de agitação e ansiedade", "associa a", "sonolência com...", "vontade de só dormir"): BEG -> REG/MEG (regular/mau estado geral, queda do estado geral ou prostração ao exame); LOC -> achado objetivo citado (desorientado, confuso, torporoso, comatoso, agitado, letárgico); MUC -> achado objetivo de mucosa (hipocoradas, descoradas, pálidas, secas, desidratadas, ictéricas ou cianóticas — sem deixar "MUC" junto).\nFIDELIDADE LITERAL DE CABEÇALHO, DOSE, SEMIOLOGIA E DIAGNÓSTICO: 1) Deixe "# MUC:", "# Tabagista:" e "# Alergias:" VAZIOS se não houve menção explícita na consulta (proibido preencher "Nega" por encerramento como "Alguma dúvida? Não."). 2) Em dose falada como quantidade + concentração (ex.: "dois comprimidos de 1g"), mantenha apenas a expressão literal ("Dipirona, dois comprimidos de 1g") sem prefixo redundante ("Dipirona 1g (dois comprimidos de 1g)") nem conversão para "(02 comprimidos de 500mg)"; se incomum/alta, mantenha literal e sinalize em "alertas_auditoria". 3) Quando citar "ausculta cardíaca sem alterações" / "AC normal", pode expandir para "AC: BNF, 2T, RR, sem sopros"; não invente outros sistemas não citados (PA, AP, ABD, MMII). 4) Não editorialize a AVALIAÇÃO com qualificadores causais/de controle não ditos (ex.: proibido "(controle glicêmico inadequado por dieta)" diante de exames estáveis), não acrescente "sem melhora / sem resolução completa / sem resolução satisfatória" e mantenha "Dor em membros inferiores" quando referir "dor nas pernas" em vez de inferir "Mialgia".`
      });
    } else if (hasAudioAttached && audioParts.length > 0) {
      parts.push(...audioParts);
    }

    const medicalSystemInstruction = buildStage2MedicalSystemInstruction();

    const requestBody = {
      systemInstruction: medicalSystemInstruction,
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 65536,
        responseMimeType: 'application/json'
      }
    };

    if (onProgressMilestone) {
      onProgressMilestone(
        hasPreTranscribedDialogue ? 66 : 24,
        hasPreTranscribedDialogue
          ? '📋 Etapa 2/2: Organizando 100% da transcrição no modelo clínico...'
          : '🎙️ Transcrevendo e estruturando diálogo completo da consulta...'
      );
    }

    checkCancelled();
    const isFreeDictation = consultation.templateId === 'ditado_tecnico';
    const stage2ThinkingBudget = !isFreeDictation
      ? (verbatimTranscript.length >= 8000 ? 1024 : 512)
      : 0;
    const stage2InputChars = (verbatimTranscript || '').length + (consultation.quickNotes || '').length;
    const stage2StartedAt = Date.now();
    diagTelemetry.activeCooldownsAtStart.stage2 = snapshotActiveCooldowns(getSavedApiKeysList(apiKey), Date.now(), 'text');
    const stage2Res = await callGeminiWithFallbackAndRetry(requestBody, apiKey, (statusMsg) => {
      if (onProgressMilestone) {
        onProgressMilestone(null, null, statusMsg.replace(/^⚡\s*Estruturando\s*/i, '').replace(/^\(|\)\.\.\.$/g, ''));
      }
    }, {
      allowGemmaFallback: hasPreTranscribedDialogue && (Boolean(preExams) || examFiles.length === 0),
      preferFullModel: true,
      lockMainModelsBeforeLite: hasPreTranscribedDialogue,
      stage2InputChars,
      disableThinking: isFreeDictation,
      thinkingBudget: stage2ThinkingBudget || undefined,
      fastTimeoutMs: 65000,
      overallTimeoutMs: 180000,
      stageLabel: 'stage2',
      consultationId: consultation.id,
      runId: diagTelemetry.runId,
      fallbackEventsOut: consultFallbackEvents,
      signal: cancelSignal
    });
    const { responseJson, modelUsed, keyIndex: stage2KeyIndex, keysTotal: stage2KeysTotal, keySlot: stage2KeySlotRaw, downgradedFrom: stage2DowngradedFrom, payloadMutated: stage2PayloadMutated, isGemmaFallback: stage2IsGemma } = stage2Res;
    const stage2Val = validateGeminiResponse(responseJson, { expectJson: true });
    const stage2FinishReason = stage2Val.finishReason;
    diagTelemetry.stage2Model = modelUsed || '';
    diagTelemetry.stage2KeySlot = stage2KeySlotRaw || (stage2KeyIndex ? `Chave ${stage2KeyIndex}` : '');
    diagTelemetry.stage2FinishReason = stage2Val.effectiveReason || stage2FinishReason || 'STOP';
    diagTelemetry.stage2ElapsedMs = Math.max(1, Date.now() - stage2StartedAt);
    const stage2Warnings = [];
    if (stage2DowngradedFrom) {
      stage2Warnings.push(`⚠️ Etapa 2: fallback de tier (${stage2DowngradedFrom} → ${formatModelName(modelUsed)}).`);
    }
    if (stage2PayloadMutated) {
      stage2Warnings.push(`⚠️ Etapa 2: maxOutputTokens reduzido de ${stage2PayloadMutated.maxOutputTokensFrom} para ${stage2PayloadMutated.maxOutputTokensTo}.`);
    }

    if (onProgressMilestone) {
      onProgressMilestone(95, '🏷️ Validando cabeçalho #, exames e CIAP-2 / CID-10...', '');
    }

    const rawText = stage2Val.text;
    totalTokensUsed += responseJson?.usageMetadata?.totalTokenCount || 0;
    let tokensUsed = totalTokensUsed || Math.round((consultation.durationSeconds || 60) * 32 + 1200);
    lastModelUsed = (stage2KeysTotal > 1 && stage2KeyIndex)
      ? `${modelUsed || lastModelUsed} [Chave ${stage2KeyIndex}/${stage2KeysTotal}]`
      : (modelUsed || lastModelUsed);

    let parsed = parseGeminiEvolutionResponse(rawText);
    let finalEvolution = (parsed.evolucao_completa || '').trim();
    const transcriptCandidate = (verbatimTranscript || parsed.transcricao_literal_do_audio || '').trim();

    if (stage2IsGemma && (parsed.truncated || stage2Val.isTruncated || stage2Val.isBlocked || !finalEvolution || finalEvolution.length < 20)) {
      const preservedPrev = String(consultation.evolutionText || consultation.previousEvolutionText || '').trim();
      const gemmaErrMsg = `Fallback Gemma 4 retornou JSON ${parsed.truncated ? 'truncado' : 'inválido/incompleto'} (${stage2Val.effectiveReason}) — evolução anterior preservada.`;
      stage2Warnings.push(`⚠️ ${gemmaErrMsg}`);
      pushTechnicalError('gemma4-stage2-json', gemmaErrMsg);
      if (preservedPrev.length >= 20) {
        finalEvolution = preservedPrev;
      } else {
        throw new Error(gemmaErrMsg);
      }
    }

    // AUTOCORREÇÃO AUTOMÁTICA: Se por qualquer motivo a IA devolveu apenas a transcrição bruta sem o modelo SOAP estruturado
    // (mas sem ser o alerta de áudio sem conteúdo clínico), faz uma passagem rápida de estruturação!
    const isNonClinicalWarning = /Áudio sem conteúdo de consulta médica/i.test(finalEvolution);
    const looksLikeStructuredEvolution = isNonClinicalWarning
      || (finalEvolution.length >= 15 && isFreeDictation)
      || (finalEvolution.length >= 20
        && /(?:SUBJETIVO|OBJETIVO|AVALIAÇÃO|CONDUTA|IDENTIFICAÇÃO E ORIGEM)/i.test(finalEvolution)
        && !/^\[(?:MÉDICO|PACIENTE)\]:/i.test(finalEvolution)
        && !/^\s*\{\s*"(?:transcricao_literal|sintese_clinica|evolucao_completa)"/i.test(finalEvolution));

    if (!looksLikeStructuredEvolution && (transcriptCandidate || finalEvolution || rawText)) {
      const sourceDialogue = transcriptCandidate || finalEvolution || rawText;
      const rescuePrompt = window.buildMedicalEvolutionPrompt(
        tpl,
        consultation.quickNotes,
        consultation.zScoreSummary,
        Boolean(preExams) || hasNotesExams || (isPrenatalConsult && Boolean(consultation.previousConsultationText)),
        consultation.previousEvolutionText || '',
        consultation.previousConsultationText || '',
        preExams,
        soapSubtypeHeader,
        true,
        consultPatientAge,
        consultPatientSex,
        consultVdVisitDate,
        activeTranscriptionSource,
        getPosteriorFlagForConsult(consultation),
        consultation.posteriorDateStr || ''
      );
      const rescueBody = {
        systemInstruction: medicalSystemInstruction,
        contents: [{
          role: 'user',
          parts: [
            { text: `=== TRANSCRIÇÃO DO ATENDIMENTO PARA ESTRUTURAR NO MODELO ===\n${sourceDialogue}` },
            { text: rescuePrompt }
          ]
        }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      };
      try {
        const rescueRes = await callGeminiWithFallbackAndRetry(rescueBody, apiKey, null, { allowGemmaFallback: true, preferFullModel: true, lockMainModelsBeforeLite: true, signal: cancelSignal });
        const rescueVal = validateGeminiResponse(rescueRes.responseJson, { expectJson: true });
        const rescueRaw = rescueVal.text;
        const rescueParsed = parseGeminiEvolutionResponse(rescueRaw);
        if (rescueParsed.evolucao_completa && (!rescueRes.isGemmaFallback || !rescueParsed.truncated)) {
          finalEvolution = rescueParsed.evolucao_completa;
          parsed.truncated = Boolean(rescueParsed.truncated);
          if (!parsed.codigos_cid_ciap && rescueParsed.codigos_cid_ciap) {
            parsed.codigos_cid_ciap = rescueParsed.codigos_cid_ciap;
          }
          if (!parsed.transcricao_literal_do_audio) {
            parsed.transcricao_literal_do_audio = sourceDialogue;
          }
        }
      } catch (rescueErr) {
        if (rescueErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
          throw rescueErr;
        }
        const rescueErrText = sanitizeDiagnosticText(rescueErr?.message || String(rescueErr));
        pushTechnicalError('stage2-rescue', rescueErrText);
        stage2Warnings.push(`⚠️ Falha na autocorreção estrutural da Etapa 2 (${rescueErrText.slice(0, 100)}).`);
      }
    }

    if (!finalEvolution || finalEvolution.trim().length < 20 || /^\s*\{\s*"(?:transcricao_literal|sintese_clinica|evolucao_completa)"/i.test(finalEvolution)) {
      throw new Error('O modelo retornou estrutura clínica vazia ou incompleta na Etapa 2 — tentando novamente...');
    }

    // AUDITORIA AUTOMÁTICA DE COMPLETUDE E COBERTURA DOS 3 TERÇOS (INÍCIO, MEIO E FIM):
    // Mede APENAS o corpo clínico novo (SUBJETIVO + OBJETIVO + AVALIAÇÃO + CONDUTA, descontando cabeçalho "#" antigo e checklists fixos!),
    // verifica se houve truncamento por MAX_TOKENS, verifica proporção mínima proporcional à duração da consulta,
    // e confere doses numéricas + tópicos clínicos (medicações, exames, encaminhamentos, atestados) nos 3 terços da transcrição!
    const isShortFormatTemplate = consultation.templateId === 'telessaude'
      || consultation.templateId === 'ditado_tecnico'
      || (consultation.templateId === 'interconsulta' && soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader));
    const hitMaxTokens = stage2FinishReason === 'MAX_TOKENS' || Boolean(parsed.truncated);
    let expandRecoveredTruncation = false;
    const hasQuickNotesToAudit = (consultation.quickNotes || '').trim().length >= 15;
    const shouldAuditCompleteness = !isNonClinicalWarning && (
      hitMaxTokens
      || (!isShortFormatTemplate && (
        (hasPreTranscribedDialogue && verbatimTranscript.length >= 900)
        || (!hasPreTranscribedDialogue && hitMaxTokens && transcriptCandidate.length >= 200)
        || hasQuickNotesToAudit
      ))
    );
    if (shouldAuditCompleteness) {
      const auditTranscript = verbatimTranscript || transcriptCandidate;
      const auditQuickNotes = consultation.quickNotes || '';
      const isLgbtAudit = consultation.templateId === 'lgbt_primeira' || consultation.templateId === 'lgbt_seguimento';
      const isPueriAudit = consultation.templateId === 'puericultura';
      const subjIdxInEvo = finalEvolution.search(/(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?SUBJETIVO\b/i);
      let newClinicalBody = subjIdxInEvo >= 0 ? finalEvolution.slice(subjIdxInEvo) : finalEvolution;
      // Remove textos fixos de checklist (RASTREAMENTOS / CRITÉRIOS) que inflariam falsamente o tamanho do corpo clínico
      newClinicalBody = newClinicalBody.replace(/RASTREAMENTOS[\s\S]*?(?=\n\s*(?:#+\s*|\*\*?)?(?:SOROLOGIAS|AVALIA[ÇC][ÃA]O|CONDUTA)\b|$)/i, '');
      const clinicalBodyLen = newClinicalBody.trim().length;

      let evoForCoverage = finalEvolution;
      if (isLgbtAudit) {
        evoForCoverage = evoForCoverage
          .replace(/DOCUMENTA[ÇC][ÃA]O\s+E\s+CONSENTIMENTO[\s\S]*?(?=\n\s*HIST[ÓO]RICO\s+CL[ÍI]NICO|\n\s*SUBJETIVO|$)/i, '')
          .replace(/RASTREAMENTOS[\s\S]*?(?=\n\s*(?:SOROLOGIAS|AVALIA[ÇC][ÃA]O|CONDUTA)|$)/i, '')
          .replace(/Crit[ée]rios\s+Cl[íi]nicos\s+Observados:[\s\S]*?(?=\n\s*CONDUTA\b|$)/i, '');
      }

      const cov = evaluateTranscriptCoverage(auditTranscript, evoForCoverage, auditQuickNotes);
      const tooShortForTranscript = clinicalBodyLen < 350 && auditTranscript.length >= 1500;
      const missedNumericFacts = (cov.totalNumeric >= 3 && cov.numericCoverage < 0.75)
        || (cov.secondHalfNumeric >= 3 && cov.secondHalfCoverage < 0.70);
      const missedClinicalTopics = (cov.totalTopics >= 4 && cov.topicCoverage < 0.75)
        || cov.missingTopicsByThird.meio.length >= 3
        || cov.missingTopicsByThird.final.length >= 3;
      const missedFromNotes = cov.missingFromNotesCount >= 2 || (cov.missingDoseFromNotesCount || 0) > 0;

      if (hitMaxTokens || tooShortForTranscript || missedNumericFacts || missedClinicalTopics || missedFromNotes) {
        if (onProgressMilestone) {
          onProgressMilestone(82, '🩺 Auditando pontos clínicos e doses da consulta...');
        }
        const missingSectionsHint = [
          (cov.missingNumericByThird.inicio.length || cov.missingTopicsByThird.inicio.length)
            ? `INÍCIO: ${[...cov.missingTopicsByThird.inicio, ...cov.missingNumericByThird.inicio].slice(0, 10).join(', ')}`
            : '',
          (cov.missingNumericByThird.meio.length || cov.missingTopicsByThird.meio.length)
            ? `MEIO: ${[...cov.missingTopicsByThird.meio, ...cov.missingNumericByThird.meio].slice(0, 10).join(', ')}`
            : '',
          (cov.missingNumericByThird.final.length || cov.missingTopicsByThird.final.length)
            ? `FINAL: ${[...cov.missingTopicsByThird.final, ...cov.missingNumericByThird.final].slice(0, 10).join(', ')}`
            : '',
          missedFromNotes
            ? `NOTAS RÁPIDAS DO MÉDICO: ${[...cov.missingTopicsFromNotes, ...cov.missingNumericFromNotes].slice(0, 12).join(', ')}`
            : ''
        ].filter(Boolean);
        const missingFactsHint = missingSectionsHint.length > 0
          ? `\nATENÇÃO ESPECIAL — Estes itens/doses/exames/condutas da transcrição ou das Notas Rápidas parecem ter ficado de fora do rascunho (inclua apenas o que realmente for fato clínico, dose ou conduta do paciente): ${missingSectionsHint.join(' || ')}.`
          : '';
        const expandParts = [];
        if (auditTranscript.trim()) {
          expandParts.push({ text: `=== TRANSCRIÇÃO LITERAL COMPLETA DO ATENDIMENTO ===\n${formatAnchoredTranscriptForPrompt(auditTranscript)}` });
        }
        if (auditQuickNotes.trim()) {
          expandParts.push({ text: `=== ANOTAÇÕES RÁPIDAS DO MÉDICO HOJE (PRIORIDADE MÁXIMA — INCLUIR 100% DAS DOSES E MEDICAÇÕES!) ===\n${auditQuickNotes.trim()}` });
        }
        if (consultation.zScoreSummary && consultation.zScoreSummary.trim()) {
          expandParts.push({ text: `=== DADOS OBJETIVOS / ANTROPOMETRIA / Z-SCORE ===\n${consultation.zScoreSummary.trim()}` });
        }
        expandParts.push({ text: `=== RASCUNHO ATUAL (FAZER APENAS INSERÇÕES CIRÚRGICAS DO QUE REALMENTE FALTOU, MANTENDO A ESTRUTURA EXATA) ===\n${finalEvolution}` });
        const expandRulesText = isPueriAudit
          ? `REGRAS OBRIGATÓRIAS:\n1) PRESERVAR INTEGRALMENTE o título "## ... ##" e as comorbidades "#" (# Alergias:, # Histórico do parto, # Triagem neonatal:, # Vacinas:, comorbidades) SEM expandir frases nem adicionar parênteses explicativos! Para "# MUC:": atualize SOMENTE se houver troca, suspensão ou ajuste anterior na consulta passada ou relatado hoje.\n2) PRESERVAR INTEGRALMENTE o formato e as siglas oficiais do OBJETIVO ("BEG, MUC...", "Peso:", "Comprimento:", "PC:", "IMC:", "AP:", "AC:", "ABD:", "Extremidades:", "Fontanelas normotensas", "Sem sinais de desidratação") — NUNCA troque por "Aparato Respiratório:", "Aparato Cardiovascular:", "Aparato Osteoarticular:", "Cabeça e Pescoço:", "Hidratação:" ou "Perímetro Cefálico (PC):"!\n3) Insira apenas queixas, negativos pertinentes, hábitos/alimentação, doses/posologias exatas (mg, mcg, ml, gotas, jatos) ou condutas/orientações que tenham ficado realmente de fora.\n4) NUNCA invente Ortolani/Barlow, marcas comerciais inexistentes (ex.: cremes/fórmulas) nem sintomas negados pelo paciente (como febre).`
          : (isLgbtAudit
            ? `REGRAS OBRIGATÓRIAS:\n1) PRESERVAR INTEGRALMENTE a estrutura do modelo LGBTQIAP+ ("## ATENDIMENTO DA PESSOA LGBTQIAP+ ... ##", "IDENTIFICAÇÃO E ORIGEM", "DOCUMENTAÇÃO E CONSENTIMENTO", "HISTÓRICO CLÍNICO E COMORBIDADES", "SUBJETIVO", "TERAPIA HORMONAL", "OBJETIVO (EXAME FÍSICO)", "RASTREAMENTOS", "SOROLOGIAS", "AVALIAÇÃO E CRITÉRIOS", "CONDUTA" e "PLANO"), SEM adicionar linhas duplicadas "# Tabagista:", "# Alergias:" ou "# MUC:".\n2) No OBJETIVO (EXAME FÍSICO), comece com "BEG, LOC, MUC" e inclua apenas medidas realmente aferidas hoje (sem inventar valores e sem deixar "PA: —" solto). Em RASTREAMENTOS, respeite os órgãos presentes e idade (não marque pendente o que não se aplica).\n3) Insira todos os detalhes clínicos, histórico familiar, rede de apoio, saúde mental, doses exatas de medicações, encaminhamentos com datas/nomes ditos e plano de retorno que tenham ficado de fora da transcrição ou notas.\n4) NUNCA invente achados, doses ou sintomas negados.`
            : `REGRAS OBRIGATÓRIAS:\n1) PRESERVAR INTEGRALMENTE o título "## ... ##" e as comorbidades "#" (# MUC:, # Tabagista:, # Alergias:, comorbidades) SEM expandir frases nem adicionar parênteses explicativos! Para "# MUC:": atualize SOMENTE se houver troca, suspensão ou ajuste anterior na consulta passada ou relatado hoje e deixe VAZIO se não foi mencionado (nunca preencha "Nega" por encerramento "Alguma dúvida? Não.").\n2) PRESERVAR INTEGRALMENTE o formato e as siglas oficiais do OBJETIVO ("BEG, LOC, MUC" como baseline presencial ou com substituição limpa por achado objetivo atual do exame físico BEG->REG/MEG, LOC->alteração objetiva ao exame, MUC->mucosa alterada — NUNCA por queixa subjetiva/histórico como "quadros de agitação e ansiedade"; "Não referido / não examinado" apenas se teleconsulta, renovação sem exame ou "sem exame físico"/"não examinado"; "AC: BNF, 2T, RR, sem sopros" quando ausculta cardíaca sem alterações foi citada; "PA:", "FC:", "Peso:", "AU:", "BCF:", "AP:", "AC:", "ABD:", "MMII:") — NUNCA troque por "Aparato Respiratório:", "Aparato Cardiovascular:" ou "Aparato Osteoarticular:" e NUNCA invente outros sistemas não aferidos hoje!\n3) Insira apenas queixas, negativos pertinentes, doses/posologias exatamente como faladas/escritas (ex.: "Dipirona, dois comprimidos de 1g" — NUNCA prefixe dose redundante como "Dipirona 1g (dois comprimidos de 1g)" nem converta em "(02 comprimidos de 500mg)"), exames citados hoje, encaminhamentos ou condutas/orientações que tenham ficado realmente de fora.\n4) NUNCA invente achados físicos não citados, diagnóstico ("Mialgia" se falou "dor nas pernas"), editorialização na AVALIAÇÃO ("controle glicêmico inadequado por dieta"), falha terapêutica ("sem resolução completa" / "sem resolução satisfatória"), exames ou sintomas negados pelo paciente.`);
        expandParts.push({
          text: `REVISÃO CIRÚRGICA DE COMPLETUDE: Compare o rascunho acima com a transcrição completa e as Notas Rápidas do médico.${missingFactsHint}\n${expandRulesText}\nResponda em JSON válido com a chave "evolucao_completa".`
        });
        const expandBody = {
          systemInstruction: medicalSystemInstruction,
          contents: [{
            role: 'user',
            parts: expandParts
          }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 65536,
            responseMimeType: 'application/json'
          }
        };
        try {
          const expandRes = await callGeminiWithFallbackAndRetry(expandBody, apiKey, (statusMsg) => {
            if (onProgressMilestone) {
              onProgressMilestone(null, null, statusMsg.replace(/^⚡\s*Estruturando\s*/i, '').replace(/^\(|\)\.\.\.$/g, ''));
            }
          }, { preferFullModel: true, lockMainModelsBeforeLite: true, stage2InputChars, thinkingBudget: 512, fastTimeoutMs: 65000, overallTimeoutMs: 180000, stageLabel: 'stage2-expand', consultationId: consultation.id, runId: diagTelemetry.runId, fallbackEventsOut: consultFallbackEvents, signal: cancelSignal });
          const expandVal = validateGeminiResponse(expandRes.responseJson, { expectJson: true });
          const expandRaw = expandVal.text;
          const expandParsed = parseGeminiEvolutionResponse(expandRaw);
          if (expandParsed.evolucao_completa && /(?:SUBJETIVO|OBJETIVO|AVALIAÇÃO|CONDUTA|IDENTIFICAÇÃO E ORIGEM)/i.test(expandParsed.evolucao_completa)) {
            let candidateEvo = expandParsed.evolucao_completa;
            // Se o rascunho tinha cabeçalho (## ou # ou IDENTIFICAÇÃO E ORIGEM) antes de SUBJETIVO e a revisão o apagou, restaura deterministicamente
            const prevSubjSplit = finalEvolution.match(/^([\s\S]*?)((?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?SUBJETIVO\b[\s\S]*)$/i);
            const candSubjSplit = candidateEvo.match(/^([\s\S]*?)((?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?SUBJETIVO\b[\s\S]*)$/i);
            if (prevSubjSplit && candSubjSplit) {
              const prevHeader = prevSubjSplit[1].trim();
              const candHeader = candSubjSplit[1].trim();
              const hasHashLines = (s) => /(?:^|\n)\s*#(?![#])\s*\S/.test(s);
              const lostLgbtIdent = isLgbtAudit && /IDENTIFICA[ÇC][ÃA]O\s+E\s+ORIGEM/i.test(prevHeader) && !/IDENTIFICA[ÇC][ÃA]O\s+E\s+ORIGEM/i.test(candHeader);
              if ((hasHashLines(prevHeader) && !hasHashLines(candHeader)) || lostLgbtIdent) {
                candidateEvo = `${prevHeader}\n\n${candSubjSplit[2].trimStart()}`;
              }
            }
            let candEvoForCov = candidateEvo;
            if (isLgbtAudit) {
              candEvoForCov = candEvoForCov
                .replace(/DOCUMENTA[ÇC][ÃA]O\s+E\s+CONSENTIMENTO[\s\S]*?(?=\n\s*HIST[ÓO]RICO\s+CL[ÍI]NICO|\n\s*SUBJETIVO|$)/i, '')
                .replace(/RASTREAMENTOS[\s\S]*?(?=\n\s*(?:SOROLOGIAS|AVALIA[ÇC][ÃA]O|CONDUTA)|$)/i, '')
                .replace(/Crit[ée]rios\s+Cl[íi]nicos\s+Observados:[\s\S]*?(?=\n\s*CONDUTA\b|$)/i, '');
            }
            const expandedCov = evaluateTranscriptCoverage(auditTranscript, candEvoForCov, auditQuickNotes);
            const hasFormattingRegression = /\b(?:Aparato\s+Respirat|Aparato\s+Cardiovasc|Aparato\s+Osteoarticular)\b/i.test(candidateEvo);
            const improvedNotes = expandedCov.missingFromNotesCount < cov.missingFromNotesCount;
            const improvedCoverage = expandedCov.totalMissingCount < cov.totalMissingCount;
            const addedClinicalDetailSafely = candidateEvo.length >= finalEvolution.length + 50
              && expandedCov.totalMissingCount <= cov.totalMissingCount;
            if (!hasFormattingRegression && (improvedNotes || improvedCoverage || addedClinicalDetailSafely || (tooShortForTranscript && candidateEvo.length > finalEvolution.length) || hitMaxTokens)) {
              finalEvolution = candidateEvo;
              if (expandVal.isComplete && !expandParsed.truncated) {
                expandRecoveredTruncation = true;
              }
            }
            totalTokensUsed += expandRes.responseJson?.usageMetadata?.totalTokenCount || 0;
            if (expandRes.modelUsed) {
              lastModelUsed = (expandRes.keysTotal > 1 && expandRes.keyIndex)
                ? `${expandRes.modelUsed} [Chave ${expandRes.keyIndex}/${expandRes.keysTotal}]`
                : expandRes.modelUsed;
              diagTelemetry.stage2Model = expandRes.modelUsed;
              diagTelemetry.stage2KeySlot = expandRes.keySlot || (expandRes.keyIndex ? `Chave ${expandRes.keyIndex}` : diagTelemetry.stage2KeySlot);
              diagTelemetry.stage2FinishReason = expandVal.effectiveReason || diagTelemetry.stage2FinishReason;
              diagTelemetry.stage2ElapsedMs = Math.max(1, Date.now() - stage2StartedAt);
            }
          }
        } catch (expandErr) {
          if (expandErr?.isUserCancelled || cancelSignal?.aborted || cancelledConsultIds.has(consultation.id)) {
            throw expandErr;
          }
          const expandErrText = sanitizeDiagnosticText(expandErr?.message || String(expandErr));
          pushTechnicalError('stage2-expand', expandErrText);
          stage2Warnings.push(`⚠️ Falha na revisão de completude da Etapa 2 (${expandErrText.slice(0, 100)}).`);
        }
      }
    }
    if ((stage2Val.isTruncated || parsed.truncated || stage2Val.isAbnormalFinish) && !expandRecoveredTruncation) {
      stage2Warnings.push(`⚠️ Etapa 2 possivelmente truncada/incompleta (${stage2Val.isTruncated ? 'MAX_TOKENS' : (parsed.truncated ? 'JSON truncado' : stage2Val.effectiveReason)}) — revisar evolução gerada.`);
    }

    // Se não houve exames complementares novos (e não é Pré-Natal com exames anteriores), garante que não fique um bloco "EXAMES COMPLEMENTARES\n-" vazio
    if (examFiles.length === 0 && !preExams && !hasNotesExams && (!isPrenatalConsult || !consultation.previousConsultationText)) {
      finalEvolution = finalEvolution.replace(/\n*EXAMES COMPLEMENTARES\s*\n\s*-\s*(?:Sem novos exames[^\n]*)?\n*/gi, '\n\n');
    }

    const { cleanText, codes } = cleanAndExtractCidFromEvolution(
      finalEvolution,
      Array.isArray(parsed.codigos_cid_ciap) ? parsed.codigos_cid_ciap : [],
      consultation.templateId,
      consultation.previousConsultationText || '',
      soapSubtypeHeader,
      consultPatientAge,
      consultPatientSex,
      transcriptCandidate,
      consultVdVisitDate,
      consultation.quickNotes || '',
      consultation.zScoreSummary || '',
      examFiles.length > 0 || Boolean(preExams),
      preExams,
      getPosteriorFlagForConsult(consultation),
      consultation.posteriorDateStr || '',
      consultation.posteriorTimeStr || ''
    );

    // Filtra alertas falsos gerados pela IA sobre alergia/tabagismo e faz auditoria determinística real sobre o texto final limpo
    const combinedAuditAlerts = (Array.isArray(parsed.alertas_auditoria) ? [...parsed.alertas_auditoria] : [])
      .filter(a => !/alergia|tabag|fumo|fumante/i.test(String(a || '')));

    // Auditoria Determinística de Alergias e Tabagismo para atendimentos clínicos estruturados (exceto Telessaúde e Ditado Livre)
    if (consultation.templateId !== 'telessaude' && consultation.templateId !== 'ditado_tecnico') {
      const dynamicAlerts = getActiveAuditAlertsForEvolution(cleanText, consultation.templateId);
      combinedAuditAlerts.push(...dynamicAlerts);
      const highDoseAlert = detectHighDoseDipironaAlert(transcriptCandidate);
      if (highDoseAlert) {
        combinedAuditAlerts.push(highDoseAlert);
      }
    }
    if (stage1SegmentWarnings.length > 0) {
      combinedAuditAlerts.push(...stage1SegmentWarnings);
    }
    if (stage2Warnings.length > 0) {
      combinedAuditAlerts.push(...stage2Warnings);
    }

    // Se este atendimento for uma CONTINUAÇÃO (retomada da gravação do mesmo paciente),
    // FUSIONA CUMULATIVAMENTE a 1ª parte com a continuação, garantindo que NUNCA apague
    // Subjetivo, Objetivo ou as Condutas já prescritas na 1ª parte!
    let finalMergedEvolution = cleanText;
    if (consultation.previousEvolutionText && consultation.previousEvolutionText.trim().length >= 30) {
      finalMergedEvolution = mergeContinuedEvolutionText(
        consultation.previousEvolutionText,
        cleanText,
        transcriptCandidate,
        consultation.templateId
      );
    }

    const finalRawTranscript = fixBrazilianMedicationSpelling(transcriptCandidate || parsed.transcricao_literal_do_audio || '');
    const totalDurForCps = Math.max(1, Number(consultation.durationSeconds || 0));
    diagTelemetry.stage1Chars = finalRawTranscript.length;
    diagTelemetry.stage1CharsPerSec = finalRawTranscript.length > 0 ? Number((finalRawTranscript.length / totalDurForCps).toFixed(1)) : 0;
    diagTelemetry.stage1Complete = stage1CompleteFlag !== false;
    diagTelemetry.recordedAt = Date.now();
    diagTelemetry.fallbackEvents = consultFallbackEvents.slice(-20);
    return {
      evolutionText: finalMergedEvolution,
      cidCiapCodes: codes,
      rawTranscript: finalRawTranscript,
      stage1Complete: stage1CompleteFlag,
      includesPreviousRaw: includesPreviousRawFlag,
      appendedSegmentIds: [...appendedSegmentHashes],
      stage1SegmentStates: Array.isArray(consultation._stage1SegmentStates) ? consultation._stage1SegmentStates : [],
      stage1CompletedSegments: Array.isArray(consultation._stage1CompletedSegments) ? consultation._stage1CompletedSegments : [],
      stage1AudioSignature: consultation._stage1AudioSignature || '',
      soapParts: {
        subjetivo: extractSectionFromText(finalMergedEvolution, 'subjetivo'),
        objetivo: extractSectionFromText(finalMergedEvolution, 'objetivo'),
        exames: extractSectionFromText(finalMergedEvolution, 'exames'),
        avaliacao: extractSectionFromText(finalMergedEvolution, 'avaliacao'),
        conduta: extractSectionFromText(finalMergedEvolution, 'conduta'),
        plano: extractSectionFromText(finalMergedEvolution, 'plano')
      },
      auditAlerts: [...new Set(combinedAuditAlerts)],
      suggestedSpecialty: parsed.especialidade_sugerida_encaminhamento || '',
      tokensUsed,
      modelUsed: lastModelUsed,
      diagTelemetry
    };
  }

  // Divisão determinística das seções do prontuário para preservação e fusão contínua
  function splitSoapIntoSections(text) {
    const sections = {
      header: '',
      subjetivo: '',
      objetivo: '',
      exames: '',
      avaliacao: '',
      conduta: '',
      plano: ''
    };

    const raw = String(text || '').trim();
    if (!raw) return sections;

    const reSubj = /(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?SUBJETIVO[:*#\s]*(?=[ \t]*(?:\n|$))/i;
    const reObj = /(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?OBJETIVO(?:\s*\(EXAME FÍSICO\))?[:*#\s]*(?=[ \t]*(?:\n|$))/i;
    const reExams = /(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?(?:EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA)[:*#\s]*(?=[ \t]*(?:\n|$))/i;
    const reEval = /(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?AVALIAÇÃO(?:\s+E\s+CRITÉRIOS)?[:*#\s]*(?=[ \t]*(?:\n|$))/i;
    const reCond = /(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?CONDUTA[:*#\s]*(?=[ \t]*(?:\n|$))/i;
    const rePlan = /(?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?PLANO[:*#\s]*(?=[ \t]*(?:\n|$))/i;

    const mSubj = raw.match(reSubj);
    if (mSubj) {
      sections.header = raw.slice(0, mSubj.index).trim();
      let rest = raw.slice(mSubj.index);

      const mObj = rest.match(reObj);
      if (mObj) {
        sections.subjetivo = rest.slice(0, mObj.index).replace(reSubj, '').trim();
        rest = rest.slice(mObj.index);

        const mEval = rest.match(reEval);
        const mExams = rest.match(reExams);

        if (mExams && (!mEval || mExams.index < mEval.index)) {
          sections.objetivo = rest.slice(0, mExams.index).replace(reObj, '').trim();
          rest = rest.slice(mExams.index);

          const mEvalAfter = rest.match(reEval);
          if (mEvalAfter) {
            sections.exames = rest.slice(0, mEvalAfter.index).trim();
            rest = rest.slice(mEvalAfter.index);
          }
        } else if (mEval) {
          sections.objetivo = rest.slice(0, mEval.index).replace(reObj, '').trim();
          rest = rest.slice(mEval.index);
        }

        const mCond = rest.match(reCond);
        if (mCond) {
          sections.avaliacao = rest.slice(0, mCond.index).replace(reEval, '').trim();
          rest = rest.slice(mCond.index);

          const mPlan = rest.match(rePlan);
          if (mPlan) {
            sections.conduta = rest.slice(0, mPlan.index).replace(reCond, '').trim();
            sections.plano = rest.slice(mPlan.index).replace(rePlan, '').trim();
          } else {
            sections.conduta = rest.replace(reCond, '').trim();
          }
        } else {
          sections.avaliacao = rest.replace(reEval, '').trim();
        }
      } else {
        sections.subjetivo = rest.replace(reSubj, '').trim();
      }
    } else {
      sections.header = raw;
    }

    return sections;
  }

  // Fusão cumulativa e inteligente da 1ª parte com a continuação da consulta
  function mergeContinuedEvolutionText(prevEvolution, newEvolution, newTranscript, templateId) {
    if (!prevEvolution || !prevEvolution.trim()) return newEvolution;
    if (!newEvolution || !newEvolution.trim()) return prevEvolution;

    const prevSections = splitSoapIntoSections(prevEvolution);
    const newSections = splitSoapIntoSections(newEvolution);

    if (!prevSections.subjetivo && !prevSections.conduta) {
      return `${prevEvolution}\n\n\n${newEvolution}`;
    }

    // 1. Cabeçalho (# MUC, Alergias, Condições Crônicas):
    // Preserva 100% o cabeçalho já aprovado da 1ª parte
    let mergedHeader = prevSections.header || '';
    if (newSections.header) {
      const existingHeaderHashes = (mergedHeader.match(/^#\s+[^\n]+/gm) || []).filter(l => !(window.isStructuralHashLine && window.isStructuralHashLine(l)));
      const newCondLines = (newSections.header.match(/^#\s+[^\n]+/gm) || []).filter(line => {
        if (window.isStructuralHashLine && window.isStructuralHashLine(line)) return false;
        if (window.isAcuteHeaderCondition && window.isAcuteHeaderCondition(line)) return false;
        const norm = normalizeCompare(line.replace(/^#\s+/i, ''));
        if (!norm) return false;
        return !existingHeaderHashes.some(ex =>
          (window.areMedicalConditionsEquivalent && window.areMedicalConditionsEquivalent(ex, line))
          || normalizeCompare(ex.replace(/^#\s+/i, '')) === norm
        );
      });
      if (newCondLines.length > 0 && mergedHeader) {
        mergedHeader = mergedHeader.replace(/(?=\n*#\s*MUC:|\n*#\s*Tabagista:|\s*$)/i, `\n${newCondLines.join('\n')}`);
      } else if (!mergedHeader) {
        mergedHeader = newSections.header;
      }
    }

    // 2. SUBJETIVO: Preserva integralmente a história clínica da 1ª parte!
    let mergedSubjetivo = prevSections.subjetivo || '';
    if (newSections.subjetivo) {
      const prevNorm = normalizeCompare(mergedSubjetivo);
      const newNorm = normalizeCompare(newSections.subjetivo);
      if (newNorm && !prevNorm.includes(newNorm)) {
        const newSentences = newSections.subjetivo
          .split(/(?<=[.!?])\s+|\n+/)
          .map(s => s.trim())
          .filter(s => s.length > 15 && !prevNorm.includes(normalizeCompare(s)));

        if (newSentences.length > 0) {
          mergedSubjetivo += `\n\n${newSentences.join(' ')}`;
        }
      }
    } else if (!mergedSubjetivo) {
      mergedSubjetivo = newSections.subjetivo || '';
    }

    // 3. OBJETIVO: Preserva integralmente o exame físico da 1ª parte!
    let mergedObjetivo = prevSections.objetivo || '';
    if (newSections.objetivo) {
      const prevNorm = normalizeCompare(mergedObjetivo);
      const newNorm = normalizeCompare(newSections.objetivo);
      if (newNorm && !prevNorm.includes(newNorm)) {
        const newObjLines = newSections.objetivo
          .split('\n')
          .map(l => l.trim())
          .filter(l => l.length > 5 && !prevNorm.includes(normalizeCompare(l)) && !/sem alterações adicionais|exame mantido/i.test(l));
        if (newObjLines.length > 0) {
          mergedObjetivo += `\n${newObjLines.join('\n')}`;
        }
      }
    } else if (!mergedObjetivo) {
      mergedObjetivo = newSections.objetivo || '';
    }

    // 4. EXAMES COMPLEMENTARES
    let mergedExames = prevSections.exames || '';
    if (newSections.exames) {
      const prevNorm = normalizeCompare(mergedExames);
      const newExamLines = newSections.exames
        .split('\n')
        .map(l => l.trim())
        .filter(l => l.length > 5 && !prevNorm.includes(normalizeCompare(l)) && !/^EXAMES COMPLEMENTARES/i.test(l));
      if (newExamLines.length > 0) {
        mergedExames += (mergedExames ? '\n' : 'EXAMES COMPLEMENTARES\n') + newExamLines.join('\n');
      }
    }

    // 5. AVALIAÇÃO: Cada diagnóstico em sua própria linha separada, sem numeração
    let mergedAvaliacao = prevSections.avaliacao || '';
    if (newSections.avaliacao) {
      const prevNorm = normalizeCompare(mergedAvaliacao);
      const newEvalLines = newSections.avaliacao
        .split('\n')
        .map(l => l.trim().replace(/^\s*(?:\d+[\.\)]|-)\s*/, ''))
        .filter(l => l.length > 5 && !prevNorm.includes(normalizeCompare(l)));
      if (newEvalLines.length > 0) {
        mergedAvaliacao += (mergedAvaliacao ? '\n' : '') + newEvalLines.join('\n');
      }
    }

    // 6. CONDUTA: Preserva todas as condutas da 1ª parte e concatena novas da continuação sem numeração
    let mergedConduta = prevSections.conduta || '';
    if (newSections.conduta) {
      const prevItems = (mergedConduta.split('\n') || [])
        .map(item => item.trim().replace(/^\s*(?:\d+[\.\)]|-)\s*/, ''))
        .filter(Boolean);

      const newItems = (newSections.conduta.split('\n') || [])
        .map(item => item.trim().replace(/^\s*(?:\d+[\.\)]|-)\s*/, ''))
        .filter(Boolean);

      if (prevItems.length === 0) {
        mergedConduta = newItems.join('\n');
      } else {
        const prevNorm = normalizeCompare(mergedConduta);
        const trulyNewItems = [];

        newItems.forEach(itemText => {
          const itemNorm = normalizeCompare(itemText);
          if (itemNorm.length >= 8 && !prevNorm.includes(itemNorm)) {
            trulyNewItems.push(itemText);
          }
        });

        if (trulyNewItems.length > 0) {
          mergedConduta = `${prevItems.join('\n')}\n${trulyNewItems.join('\n')}`;
        }
      }
    }

    // 7. PLANO: Ações futuras planejadas para próximas consultas, sem numeração e sem texto genérico
    let mergedPlano = prevSections.plano || '';
    const isPlanBoilerplate = (str) => /seguimento ambulatorial na aps|sem pend[êe]ncias|nenhuma a[çc][ãa]o/i.test(str || '');
    if (isPlanBoilerplate(mergedPlano)) mergedPlano = '';
    if (newSections.plano) {
      const prevNorm = normalizeCompare(mergedPlano);
      const newPlanLines = (newSections.plano.split('\n') || [])
        .map(l => l.trim().replace(/^\s*(?:\d+[\.\)]|-)\s*/, ''))
        .filter(l => l.length > 5 && !prevNorm.includes(normalizeCompare(l)) && !isPlanBoilerplate(l));
      if (newPlanLines.length > 0) {
        mergedPlano += (mergedPlano ? '\n' : '') + newPlanLines.join('\n');
      }
    }
    if (isPlanBoilerplate(mergedPlano)) mergedPlano = '';

    let result = '';
    if (mergedHeader) result += `${mergedHeader}\n\n\n`;
    if (mergedSubjetivo) result += `SUBJETIVO\n${mergedSubjetivo}\n\n\n`;
    if (mergedObjetivo) result += `OBJETIVO\n${mergedObjetivo}\n\n\n`;
    if (mergedExames) result += `${mergedExames}\n\n\n`;
    if (mergedAvaliacao) result += `AVALIAÇÃO\n${mergedAvaliacao}\n\n\n`;
    if (mergedConduta) result += `CONDUTA\n${mergedConduta}`;
    if (mergedPlano) result += `\n\n\nPLANO\n${mergedPlano}`;

    return result.trim();
  }

  function detectHighDoseDipironaAlert(rawTranscript) {
    const norm = String(rawTranscript || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!/\b(?:dipirona|novalgina|metamizol)\b/.test(norm)) return '';
    const wordToNum = {
      meio: 0.5, meia: 0.5,
      um: 1, uma: 1,
      dois: 2, duas: 2,
      tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, dez: 10, doze: 12
    };
    const parseNumToken = (tok) => {
      const t = String(tok || '').trim().replace(',', '.');
      if (wordToNum[t] !== undefined) return wordToNum[t];
      const n = parseFloat(t);
      return isNaN(n) ? NaN : n;
    };
    const drugRe = /\b(?:dipirona|novalgina|metamizol)\b/g;
    let m;
    while ((m = drugRe.exec(norm)) !== null) {
      const startIdx = Math.max(0, m.index - 20);
      const afterSlice = norm.slice(m.index, m.index + 200);
      const nlIdx = afterSlice.indexOf('\n');
      const snippet = norm.slice(startIdx, nlIdx >= 0 ? m.index + nlIdx : m.index + 200);

      let qty = 1;
      let unitG = NaN;
      const qtyUnitMatch = snippet.match(/\b(\d+|um|uma|dois|duas|tres|quatro|cinco|seis)\s*(?:cp|comp|comprimidos?|caps(?:ulas?)?|drageas?)\b(?:\s*(?:de|contendo)?\s*(\d+(?:[.,]\d+)?|um|uma|dois|duas|meio|meia)\s*(g\b|gramas?|mg\b))?/);
      if (qtyUnitMatch) {
        const parsedQty = parseNumToken(qtyUnitMatch[1]);
        if (parsedQty > 0) qty = parsedQty;
        if (qtyUnitMatch[2] && qtyUnitMatch[3]) {
          const val = parseNumToken(qtyUnitMatch[2]);
          if (val > 0) unitG = qtyUnitMatch[3].startsWith('m') ? (val / 1000) : val;
        }
      }
      if (isNaN(unitG)) {
        const directDoseMatch = snippet.match(/\b(\d+(?:[.,]\d+)?|um|uma|dois|duas|tres|meio|meia)\s*(g\b|gramas?|mg\b)/);
        if (directDoseMatch) {
          const val = parseNumToken(directDoseMatch[1]);
          if (val > 0) unitG = directDoseMatch[2].startsWith('m') ? (val / 1000) : val;
        }
      }
      if (isNaN(unitG) || unitG <= 0) continue;

      let intakesPerDay = 0;
      const slashFreq = snippet.match(/\b(\d{1,2})\s*\/\s*\1\s*h?\b/);
      if (slashFreq) {
        const hrs = parseInt(slashFreq[1], 10);
        if (hrs > 0 && hrs <= 24) intakesPerDay = 24 / hrs;
      }
      if (!intakesPerDay) {
        const emFreq = snippet.match(/\b(?:de|a\s+cada)\s+(\d{1,2}|quatro|seis|oito|doze)\s*(?:em\s+\1\s*)?(?:h|horas?)\b/);
        if (emFreq) {
          const hrs = parseNumToken(emFreq[1]);
          if (hrs > 0 && hrs <= 24) intakesPerDay = 24 / hrs;
        }
      }
      if (!intakesPerDay) {
        const perDayFreq = snippet.match(/\b(\d{1,2}|um|uma|dois|duas|tres|quatro|seis)\s*(?:x|vez(?:es)?)\s*(?:ao\s+dia|por\s+dia|\/dia)\b/);
        if (perDayFreq) {
          const cnt = parseNumToken(perDayFreq[1]);
          if (cnt > 0 && cnt <= 24) intakesPerDay = cnt;
        }
      }
      if (!intakesPerDay) continue;

      const totalDailyG = qty * unitG * intakesPerDay;
      if (totalDailyG >= 6 && totalDailyG < 50) {
        return 'Dose relatada de dipirona acima da habitual (conferir)';
      }
    }
    return '';
  }

  // Auditoria Determinística de Alergias e Tabagismo para atendimentos clínicos estruturados (elimina falsos positivos)
  function getActiveAuditAlertsForEvolution(evolutionText, templateId) {
    if (templateId === 'telessaude' || templateId === 'ditado_tecnico') return [];
    const text = String(evolutionText || '');
    if (!text.trim()) return [];
    if (templateId === 'interconsulta' && !/^\s*SUBJETIVO\b/im.test(text)) return [];

    const alerts = [];

    // Auditoria de Alergias
    const alergiasMatch = text.match(/^#\s*Alergias?\s*:\s*(.*)$/im);
    const alergiasUnstructured = /^#\s*(?:Nega\s+alergias|Sem\s+alergias|Alergia\s+a\s+\S+)/im.test(text)
      || /\b(?:Alergias?\s*:\s*\S+|Alergia\s+medicamentosa|Nega\s+alergias)\b/i.test(text);
    const alergiasFilled = (alergiasMatch && alergiasMatch[1].trim().length > 0) || alergiasUnstructured;
    if (!alergiasFilled) {
      alerts.push('⚠️ Campo ALERGIAS ausente/não informado');
    }

    // Auditoria de Tabagismo (Tabagista ativo, Tabagista passiva/passivo, Ex-tabagista, Nega tabagismo, Esposo tabagista)
    // Não exige # Tabagista em Puericultura (lactentes/crianças) nem em Interconsulta
    if (templateId !== 'puericultura' && templateId !== 'interconsulta') {
      const tabagistaMatch = text.match(/^#\s*Tabagist[ao]\s*:\s*(.*)$/im);
      const tabagistaUnstructured = /^#\s*(?:Tabagist[ao]\s+passiv[oa]|Ex-?tabagista|Tabagismo\s*:\s*\S+|Nega\s+tabagismo|Sem\s+tabagismo)/im.test(text)
        || /\b(?:Tabagist[ao]\s*:\s*\S+|Tabagist[ao]\s+passiv[oa]|Ex-?tabagista|Nega\s+tabagismo|Esposo\s+tabagista)\b/i.test(text);
      const tabagistaFilled = (tabagistaMatch && tabagistaMatch[1].trim().length > 0) || tabagistaUnstructured;
      if (!tabagistaFilled) {
        alerts.push('⚠️ Campo TABAGISMO ausente/não informado');
      }
    }

    // Auditoria específica da Puericultura: Z-score (nunca percentil) e coerência das vacinas
    if (templateId === 'puericultura') {
      if (/percentil|\bP\s?(?:3|5|10|15|25|50|75|85|90|95|97)\b(?!\s*[:=]?\s*\d)/i.test(text)) {
        alerts.push('⚠️ Puericultura cita PERCENTIL — o padrão é Z-score (OMS). Revisar antropometria');
      }
      const vacBlock = (text.match(/^#\s*Vacinas?\s*:[^\n]*(?:\n(?!#|\s*$|SUBJETIVO)[^\n]*)*/im) || [''])[0];
      const vacSaysOk = /atualizad|em\s+dia|completas?\b/i.test(vacBlock);
      const textSaysLate = /vacinas?[^.\n]{0,80}(?:atraso|pendente|atrasad)|(?:atraso|pendente|atrasad)[^.\n]{0,80}vacinas?/i.test(text.replace(vacBlock, ''));
      if (vacSaysOk && textSaysLate) {
        alerts.push('⚠️ Vacinas: consta "atualizadas/em dia" mas há menção de atraso/pendência — conferir');
      }
      if (/^\s*-?\s*atualizadas?\s*:\s*pendente/im.test(vacBlock)) {
        alerts.push('⚠️ Vacinas: campo inconsistente ("atualizadas: Pendente") — corrigir manualmente');
      }
    }

    if (/\[(?:marca\/medica[çc][ãa]o|medica[çc][ãa]o\/marca)\s+inaud[íi]vel\]/i.test(text)) {
      alerts.push('⚠️ Há medicação/marca sinalizada como inaudível na transcrição — conferir nome exato antes de salvar no PEC');
    }

    return alerts;
  }

  function mergePipelineAndFieldAuditAlerts(existingAlerts, evolutionText, templateId) {
    const fieldAlerts = getActiveAuditAlertsForEvolution(evolutionText, templateId);
    const pipelinePatterns = /Parte\s+\d+\/\d+|incomplet|truncad|MAX_TOKENS|downgrade|Fallback|silêncio|Whisper|segmenta|JSON|maxOutputTokens|bloqueada|alucinação/i;
    const preservedPipelineAlerts = (Array.isArray(existingAlerts) ? existingAlerts : [])
      .filter(a => pipelinePatterns.test(String(a || '')));
    return [...new Set([...fieldAlerts, ...preservedPipelineAlerts])];
  }

  // Corretor determinístico de ortografia farmacológica oficial do Brasil (DCB / ANVISA / RENAME)
  function fixBrazilianMedicationSpelling(text) {
    if (!text || typeof text !== 'string') return '';
    let out = text
      .replace(/\bSimvastatina\b/g, 'Sinvastatina')
      .replace(/\bsimvastatina\b/g, 'sinvastatina')
      .replace(/\bSIMVASTATINA\b/g, 'SINVASTATINA')
      .replace(/\bAmlodipin([oa])\b/g, 'Anlodipin$1')
      .replace(/\bamlodipin([oa])\b/g, 'anlodipin$1')
      .replace(/\bAMLODIPIN([OA])\b/g, 'ANLODIPIN$1')
      .replace(/\bHydroclorotiazida\b/g, 'Hidroclorotiazida')
      .replace(/\bhydroclorotiazida\b/g, 'hidroclorotiazida')
      .replace(/\bLevothyroxin([ae])\b/g, 'Levotiroxina')
      .replace(/\blevothyroxin([ae])\b/g, 'levotiroxina')
      .replace(/\bAmoxycilin([ae])\b/g, 'Amoxicilina')
      .replace(/\bamoxycilin([ae])\b/g, 'amoxicilina')
      .replace(/\bAzithromicin([ae])\b/g, 'Azitromicina')
      .replace(/\bazithromicin([ae])\b/g, 'azitromicina')
      .replace(/\bOmeprasol\b/g, 'Omeprazol')
      .replace(/\bomeprasol\b/g, 'omeprazol')
      .replace(/\bPantoprasol\b/g, 'Pantoprazol')
      .replace(/\bpantoprasol\b/g, 'pantoprazol')
      .replace(/\bLozartana\b/g, 'Losartana')
      .replace(/\blozartana\b/g, 'losartana')
      .replace(/\bMaltodrexina\b/g, 'Maltodextrina')
      .replace(/\bmaltodrexina\b/g, 'maltodextrina')
      .replace(/\bOptamil\b/g, 'Aptamil')
      .replace(/\boptamil\b/g, 'aptamil')
      .replace(/\bOPTAMIL\b/g, 'APTAMIL')
      .replace(/\bRinossoro\b/g, 'Rinosoro')
      .replace(/\brinossoro\b/g, 'rinosoro')
      .replace(/\bRINOSSORO\b/g, 'RINOSORO')
      .replace(/\brecra\s+alimentar\b/gi, 'recusa alimentar')
      .replace(/\bBeclometazona\b/g, 'Beclometasona')
      .replace(/\bbeclometazona\b/g, 'beclometasona')
      .replace(/\bPredinisolona\b/g, 'Prednisolona')
      .replace(/\bpredinisolona\b/g, 'prednisolona')
      .replace(/\bPredinisona\b/g, 'Prednisona')
      .replace(/\bpredinisona\b/g, 'prednisona')
      .replace(/\bResperidona\b/g, 'Risperidona')
      .replace(/\bresperidona\b/g, 'risperidona')
      .replace(/\bSalbotamol\b/g, 'Salbutamol')
      .replace(/\bsalbotamol\b/g, 'salbutamol')
      .replace(/\bDesloratidina\b/g, 'Desloratadina')
      .replace(/\bdesloratidina\b/g, 'desloratadina')
      .replace(/\bNeutroferro\b/g, 'Neutrofer')
      .replace(/\bneutroferro\b/g, 'neutrofer')
      .replace(/\bMovin\s*Lax\b/gi, 'Muvinlax')
      .replace(/\bProctil\b/g, 'Proctyl')
      .replace(/\bproctil\b/g, 'proctyl')
      .replace(/\bvofmitador\b/gi, 'vomitador')
      .replace(/\bpara\s+la\s+idade\b/gi, 'para a idade')
      .replace(/\banteripor\b/gi, 'anterior')
      .replace(/\blisdexafetamina\b/gi, 'lisdexanfetamina')
      .replace(/\bvenlaflaxina\b/gi, 'venlafaxina')
      .replace(/\bescitalopran\b/gi, 'escitalopram')
      .replace(/\bclonazepan\b/gi, 'clonazepam')
      .replace(/\bgercom\b/gi, 'GERCON')
      .replace(/\bstreptococus\b/gi, 'Streptococcus')
      .replace(/\bgastronterite\b/gi, 'gastroenterite');

    const matchDrugCase = (matched, ptLower) => {
      if (!matched) return ptLower;
      if (matched === matched.toUpperCase() && /[A-ZÀ-Ý]/.test(matched)) return ptLower.toUpperCase();
      if (matched[0] === matched[0].toUpperCase()) return ptLower.charAt(0).toUpperCase() + ptLower.slice(1);
      return ptLower;
    };

    const ENGLISH_TO_PT_DRUGS = [
      [/\bferrous\s+sulfate\b/gi, 'sulfato ferroso'],
      [/\bfolic\s+acid\b/gi, 'ácido fólico'],
      [/\bvalproic\s+acid\b/gi, 'ácido valproico'],
      [/\bacetylsalicylic\s+acid\b/gi, 'ácido acetilsalicílico'],
      [/\blithium\s+carbonate\b/gi, 'carbonato de lítio'],
      [/\bcalcium\s+carbonate\b/gi, 'carbonato de cálcio'],
      [/\bsodium\s+chloride\b/gi, 'cloreto de sódio'],
      [/\bvitamin\s+d3?\b/gi, 'vitamina D'],
      [/\bvitamin\s+b12\b/gi, 'vitamina B12'],
      [/\bvitamin\s+c\b/gi, 'vitamina C'],
      [/\bcholecalciferol\b/gi, 'colecalciferol'],
      [/\blosartan\b/gi, 'losartana'],
      [/\bmetformin\b/gi, 'metformina'],
      [/\bomeprazole\b/gi, 'omeprazol'],
      [/\bpantoprazole\b/gi, 'pantoprazol'],
      [/\besomeprazole\b/gi, 'esomeprazol'],
      [/\bsimvastatin\b/gi, 'sinvastatina'],
      [/\batorvastatin\b/gi, 'atorvastatina'],
      [/\brosuvastatin\b/gi, 'rosuvastatina'],
      [/\bamlodipine\b/gi, 'anlodipino'],
      [/\bnifedipine\b/gi, 'nifedipino'],
      [/\bhydrochlorothiazide\b/gi, 'hidroclorotiazida'],
      [/\bfurosemide\b/gi, 'furosemida'],
      [/\bspironolactone\b/gi, 'espironolactona'],
      [/\bacetaminophen\b/gi, 'paracetamol'],
      [/\bdipyrone\b/gi, 'dipirona'],
      [/\bmetamizole\b/gi, 'dipirona'],
      [/\bibuprofen\b/gi, 'ibuprofeno'],
      [/\bnaproxen\b/gi, 'naproxeno'],
      [/\bdiclofenac\b/gi, 'diclofenaco'],
      [/\bnimesulide\b/gi, 'nimesulida'],
      [/\bcyclobenzaprine\b/gi, 'ciclobenzaprina'],
      [/\bamoxicillin\b/gi, 'amoxicilina'],
      [/\bclavulanate\b/gi, 'clavulanato'],
      [/\bazithromycin\b/gi, 'azitromicina'],
      [/\bcephalexin\b/gi, 'cefalexina'],
      [/\bciprofloxacin\b/gi, 'ciprofloxacino'],
      [/\bnitrofurantoin\b/gi, 'nitrofurantoína'],
      [/\bprednisone\b/gi, 'prednisona'],
      [/\bprednisolone\b/gi, 'prednisolona'],
      [/\bdexamethasone\b/gi, 'dexametasona'],
      [/\bbeclomethasone\b/gi, 'beclometasona'],
      [/\bbudesonide\b/gi, 'budesonida'],
      [/\balbuterol\b/gi, 'salbutamol'],
      [/\bsertraline\b/gi, 'sertralina'],
      [/\bfluoxetine\b/gi, 'fluoxetina'],
      [/\bparoxetine\b/gi, 'paroxetina'],
      [/\bvenlafaxine\b/gi, 'venlafaxina'],
      [/\bduloxetine\b/gi, 'duloxetina'],
      [/\bamitriptyline\b/gi, 'amitriptilina'],
      [/\bnortriptyline\b/gi, 'nortriptilina'],
      [/\btrazodone\b/gi, 'trazodona'],
      [/\bmirtazapine\b/gi, 'mirtazapina'],
      [/\bbupropion\b/gi, 'bupropiona'],
      [/\bquetiapine\b/gi, 'quetiapina'],
      [/\brisperidone\b/gi, 'risperidona'],
      [/\bolanzapine\b/gi, 'olanzapina'],
      [/\bhaloperidol\b/gi, 'haloperidol'],
      [/\bvalproate\b/gi, 'valproato'],
      [/\bcarbamazepine\b/gi, 'carbamazepina'],
      [/\blamotrigine\b/gi, 'lamotrigina'],
      [/\bphenytoin\b/gi, 'fenitoína'],
      [/\bphenobarbital\b/gi, 'fenobarbital'],
      [/\bgabapentin\b/gi, 'gabapentina'],
      [/\bpregabalin\b/gi, 'pregabalina'],
      [/\blithium\b/gi, 'lítio'],
      [/\blevothyroxine\b/gi, 'levotiroxina'],
      [/\balendronate\b/gi, 'alendronato'],
      [/\binsulin\b/gi, 'insulina'],
      [/\bglibenclamide\b/gi, 'glibenclamida'],
      [/\bgliclazide\b/gi, 'gliclazida'],
      [/\bdapagliflozin\b/gi, 'dapagliflozina'],
      [/\bempagliflozin\b/gi, 'empagliflozina'],
      [/\baspirin\b/gi, 'ácido acetilsalicílico'],
      [/\bwarfarin\b/gi, 'varfarina'],
      [/\brivaroxaban\b/gi, 'rivaroxabana'],
      [/\bapixaban\b/gi, 'apixabana'],
      [/\bloratadine\b/gi, 'loratadina'],
      [/\bdesloratadine\b/gi, 'desloratadina'],
      [/\bcetirizine\b/gi, 'cetirizina'],
      [/\bondansetron\b/gi, 'ondansetrona'],
      [/\bmetoclopramide\b/gi, 'metoclopramida'],
      [/\bbromopride\b/gi, 'bromoprida'],
      [/\bdomperidone\b/gi, 'domperidona'],
      [/\bsimethicone\b/gi, 'simeticona'],
      [/\bloperamide\b/gi, 'loperamida'],
      [/\balbendazole\b/gi, 'albendazol'],
      [/\bmebendazole\b/gi, 'mebendazol'],
      [/\bivermectin\b/gi, 'ivermectina'],
      [/\bpermethrin\b/gi, 'permetrina'],
      [/\bfluconazole\b/gi, 'fluconazol'],
      [/\bnystatin\b/gi, 'nistatina'],
      [/\bmiconazole\b/gi, 'miconazol'],
      [/\bclotrimazole\b/gi, 'clotrimazol'],
      [/\bacyclovir\b/gi, 'aciclovir'],
      [/\ballopurinol\b/gi, 'alopurinol'],
      [/\bcolchicine\b/gi, 'colchicina'],
      [/\btamsulosin\b/gi, 'tansulosina'],
      [/\bdoxazosin\b/gi, 'doxazosina'],
      [/\bfinasteride\b/gi, 'finasterida'],
      [/\bsildenafil\b/gi, 'sildenafila'],
      [/\btestosterone\b/gi, 'testosterona'],
      [/\bprogesterone\b/gi, 'progesterona'],
      [/\bcyproterone\b/gi, 'ciproterona'],
      [/\bciprofibrate\b/gi, 'ciprofibrato'],
      [/\bfenofibrate\b/gi, 'fenofibrato'],
      [/\bezetimibe\b/gi, 'ezetimiba'],
      [/\bcodeine\b/gi, 'codeína'],
      [/\bmorphine\b/gi, 'morfina'],
      [/\bscopolamine\b/gi, 'escopolamina'],
      [/\bhyoscine\b/gi, 'escopolamina'],
      [/\bbisacodyl\b/gi, 'bisacodil'],
      [/\bdiosmin\b/gi, 'diosmina'],
      [/\bhesperidin\b/gi, 'hesperidina'],
      [/\blisdexamfetamine\b/gi, 'lisdexanfetamina'],
      [/\bdivalproex\b/gi, 'divalproato de sódio'],
      [/\bmethylphenidate\b/gi, 'metilfenidato'],
      [/\bhydrocortisone\b/gi, 'hidrocortisona'],
      [/\bbetamethasone\b/gi, 'betametasona'],
      [/\bmometasone\b/gi, 'mometasona'],
      [/\bfluticasone\b/gi, 'fluticasona'],
      [/\bmontelukast\b/gi, 'montelucaste'],
      [/\bdesvenlafaxine\b/gi, 'desvenlafaxina'],
      [/\bchlorthalidone\b/gi, 'clortalidona'],
      [/\bindapamide\b/gi, 'indapamida'],
      [/\bmethyldopa\b/gi, 'metildopa'],
      [/\bhydralazine\b/gi, 'hidralazina'],
      [/\bceftriaxone\b/gi, 'ceftriaxona'],
      [/\bpenicillin\b/gi, 'penicilina'],
      [/\bbenzathine\b/gi, 'benzatina'],
      [/\bcyanocobalamin\b/gi, 'cianocobalamina'],
      [/\bmecobalamin\b/gi, 'mecobalamina']
    ];

    for (const [re, ptName] of ENGLISH_TO_PT_DRUGS) {
      out = out.replace(re, (m) => matchDrugCase(m, ptName));
    }
    return out;
  }

  // Ancora a transcrição literal em 3 ou 5 trechos (Início / Primeira Metade / Meio / Segunda Metade / Fim) para evitar "lost-in-the-middle"
  function formatAnchoredTranscriptForPrompt(rawTr) {
    const txt = String(rawTr || '').trim();
    if (txt.length < 2200) return txt;
    const findSplitIndex = (target) => {
      const searchStart = Math.max(0, target - 250);
      const searchEnd = Math.min(txt.length, target + 250);
      const slice = txt.slice(searchStart, searchEnd);
      const nlIdx = slice.indexOf('\n');
      if (nlIdx >= 0) return searchStart + nlIdx + 1;
      const dotIdx = slice.search(/[.!?]\s+/);
      if (dotIdx >= 0) return searchStart + dotIdx + 2;
      return target;
    };
    if (txt.length >= 8000) {
      const cuts = [1, 2, 3, 4].map(k => findSplitIndex(Math.floor((txt.length * k) / 5)));
      if (cuts[0] > 0 && cuts[1] > cuts[0] && cuts[2] > cuts[1] && cuts[3] > cuts[2] && cuts[3] < txt.length) {
        return [
          `[TRECHO 1/5 — INÍCIO DA CONSULTA]\n${txt.slice(0, cuts[0]).trim()}`,
          `[TRECHO 2/5 — PRIMEIRA METADE — LEITURA OBRIGATÓRIA]\n${txt.slice(cuts[0], cuts[1]).trim()}`,
          `[TRECHO 3/5 — MEIO DA CONSULTA — LEITURA OBRIGATÓRIA]\n${txt.slice(cuts[1], cuts[2]).trim()}`,
          `[TRECHO 4/5 — SEGUNDA METADE — LEITURA OBRIGATÓRIA]\n${txt.slice(cuts[2], cuts[3]).trim()}`,
          `[TRECHO 5/5 — PARTE FINAL DA CONSULTA — LEITURA OBRIGATÓRIA]\n${txt.slice(cuts[3]).trim()}`
        ].join('\n\n');
      }
    }
    const cut1 = findSplitIndex(Math.floor(txt.length / 3));
    const cut2 = findSplitIndex(Math.floor((txt.length * 2) / 3));
    if (cut1 <= 0 || cut2 <= cut1 || cut2 >= txt.length) return txt;
    return `[TRECHO 1/3 — INÍCIO DA CONSULTA]\n${txt.slice(0, cut1).trim()}\n\n[TRECHO 2/3 — MEIO DA CONSULTA — LEITURA OBRIGATÓRIA]\n${txt.slice(cut1, cut2).trim()}\n\n[TRECHO 3/3 — PARTE FINAL DA CONSULTA — LEITURA OBRIGATÓRIA]\n${txt.slice(cut2).trim()}`;
  }

  // Auditoria determinística dos 3 terços (Início / Meio / Fim) + Notas Rápidas para doses, exames e condutas-chave
  function evaluateTranscriptCoverage(transcriptStr, evoStr, quickNotesStr = '') {
    const normalizeCoverageStr = (s) => String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/(\d),(\d)/g, '$1.$2')
      .replace(/\s+/g, ' ')
      .trim();

    const trRaw = String(transcriptStr || '').trim();
    const notesRaw = String(quickNotesStr || '').trim();
    const evoNorm = normalizeCoverageStr(evoStr);
    const evoNoSpace = evoNorm.replace(/\s+/g, '');

    const c1 = Math.floor(trRaw.length / 3);
    const c2 = Math.floor((trRaw.length * 2) / 3);
    const thirds = {
      inicio: trRaw.slice(0, c1),
      meio: trRaw.slice(c1, c2),
      final: trRaw.slice(c2)
    };

    const extractNumericFacts = (str) => {
      const norm = normalizeCoverageStr(str)
        .replace(/\b\d+(?:\.\d+)?\s*(?:g\/dl|mg\/dl|ug\/dl|mcg\/dl|ng\/ml|pg\/ml|meq\/l|mmol\/l|uui\/ml|mui\/ml|ui\/ml|u\/l|fl\b|\/mm3|\/ul|milh(?:\.|oes)?\/mm3?|ml\/min(?:\/1\.73\s*m2)?)/gi, ' ');
      const matches = norm.match(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|ui|g)\s*\/\s*(?:ml|gota|dose|jato|puff)\b|\b\d+(?:\.\d+)?\s*(?:mg|mcg|g\b|ml|gotas?|gts?|gotinhas?|jatos?|puffs?|borrifadas?|cp|comp|comprimidos?|caps|capsulas?|ui|saches?|envelopes?|medidas?|colher(?:es)?|aplicacoes?|mmhg|bpm|kg|cm|°c|%|dias?|semanas?|meses|horas?)\b|\b\d{1,2}\s*\/\s*\d{1,2}\s*h\b|\b\d+\s*x\s*(?:ao\s+dia|\/dia|dia)\b|\b\d+\s*vez(?:es)?\s*(?:ao\s+dia|por\s+dia)\b|\b\d{2,3}\s*(?:por|x|\/)\s*\d{2,3}\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/gi) || [];
      return [...new Set(matches.map(m => m.replace(/\s+/g, ' ').trim()))];
    };
    const isDoseFact = (nf) => /\b\d+(?:\.\d+)?\s*(?:mg|mcg|ui|g|ml|gotas?|gts?|gotinhas?|jatos?|puffs?|borrifadas?|cp|comp|comprimidos?|caps|capsulas?)\b|\b\d{1,2}\s*\/\s*\d{1,2}\s*h\b|\b\d+\s*x\s*(?:ao\s+dia|\/dia|dia)\b/i.test(nf || '');

    const UNIT_SYNONYMS = {
      gota: '(?:gotas?|gts?|gotinhas?)',
      gotas: '(?:gotas?|gts?|gotinhas?)',
      gt: '(?:gotas?|gts?|gotinhas?)',
      gts: '(?:gotas?|gts?|gotinhas?)',
      gotinha: '(?:gotas?|gts?|gotinhas?)',
      gotinhas: '(?:gotas?|gts?|gotinhas?)',
      jato: '(?:jatos?|puffs?|borrifadas?)',
      jatos: '(?:jatos?|puffs?|borrifadas?)',
      puff: '(?:jatos?|puffs?|borrifadas?)',
      puffs: '(?:jatos?|puffs?|borrifadas?)',
      borrifada: '(?:jatos?|puffs?|borrifadas?)',
      borrifadas: '(?:jatos?|puffs?|borrifadas?)',
      cp: '(?:cp|comp|comprimidos?)',
      comp: '(?:cp|comp|comprimidos?)',
      comprimido: '(?:cp|comp|comprimidos?)',
      comprimidos: '(?:cp|comp|comprimidos?)',
      caps: '(?:caps|capsulas?)',
      capsula: '(?:caps|capsulas?)',
      capsulas: '(?:caps|capsulas?)',
      sache: '(?:saches?|envelopes?)',
      saches: '(?:saches?|envelopes?)',
      envelope: '(?:saches?|envelopes?)',
      envelopes: '(?:saches?|envelopes?)'
    };
    const SMALL_NUM_WORDS = {
      '1': '(?:1|um|uma)',
      '2': '(?:2|dois|duas)',
      '3': '(?:3|tres)',
      '4': '(?:4|quatro)',
      '5': '(?:5|cinco)',
      '6': '(?:6|seis)'
    };
    const escapeRx = (s) => String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const hasNumericFactInEvo = (fact) => {
      const factNorm = fact.replace(/(\d),(\d)/g, '$1.$2').trim();
      const factNoSpace = factNorm.replace(/\s+/g, '');
      if (evoNorm.includes(factNorm) || evoNoSpace.includes(factNoSpace)) {
        return true;
      }

      // Concentração: ex. "1 mg/ml", "50 mcg/jato"
      const concMatch = factNorm.match(/^(\d+(?:\.\d+)?)\s*(mg|mcg|ui|g)\s*\/\s*(ml|gota|dose|jato|puff)$/i);
      if (concMatch) {
        const numRx = escapeRx(concMatch[1]);
        const rx = new RegExp(`\\b${numRx}\\s*${escapeRx(concMatch[2])}\\s*\\/\\s*${escapeRx(concMatch[3])}\\b`, 'i');
        return rx.test(evoNorm);
      }

      // Frequência: "12/12h", "8/8h", "6/6h", "1x ao dia", "2x/dia", "3 vezes ao dia"
      const intervalMatch = factNorm.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*h$/i);
      if (intervalMatch && intervalMatch[1] === intervalMatch[2]) {
        const h = intervalMatch[1];
        const eqByInterval = {
          '24': '(?:24\\s*\\/\\s*24\\s*h|1\\s*x\\s*(?:ao\\s+dia|\\/dia)|(?:1|uma)\\s+vez\\s+ao\\s+dia)',
          '12': '(?:12\\s*\\/\\s*12\\s*h|de\\s+12\\s+em\\s+12\\s+h(?:oras)?|2\\s*x\\s*(?:ao\\s+dia|\\/dia)|(?:2|duas)\\s+vezes\\s+ao\\s+dia)',
          '8': '(?:8\\s*\\/\\s*8\\s*h|de\\s+8\\s+em\\s+8\\s+h(?:oras)?|3\\s*x\\s*(?:ao\\s+dia|\\/dia)|(?:3|tres)\\s+vezes\\s+ao\\s+dia)',
          '6': '(?:6\\s*\\/\\s*6\\s*h|de\\s+6\\s+em\\s+6\\s+h(?:oras)?|4\\s*x\\s*(?:ao\\s+dia|\\/dia)|(?:4|quatro)\\s+vezes\\s+ao\\s+dia)'
        };
        if (eqByInterval[h]) {
          return new RegExp(`\\b${eqByInterval[h]}\\b`, 'i').test(evoNorm);
        }
        return new RegExp(`\\b${escapeRx(h)}\\s*\\/\\s*${escapeRx(h)}\\s*h\\b`, 'i').test(evoNorm);
      }
      const timesMatch = factNorm.match(/^(\d+)\s*(?:x\s*(?:ao\s+dia|\/dia|dia)|vez(?:es)?\s*(?:ao\s+dia|por\s+dia))$/i);
      if (timesMatch) {
        const n = timesMatch[1];
        const nWord = SMALL_NUM_WORDS[n] || escapeRx(n);
        const eqByTimes = {
          '1': '(?:1\\s*x\\s*(?:ao\\s+dia|\\/dia|dia)|(?:1|uma)\\s+vez\\s+(?:ao\\s+dia|por\\s+dia)|24\\s*\\/\\s*24\\s*h)',
          '2': '(?:2\\s*x\\s*(?:ao\\s+dia|\\/dia|dia)|(?:2|duas)\\s+vezes\\s+(?:ao\\s+dia|por\\s+dia)|12\\s*\\/\\s*12\\s*h|12\\s+em\\s+12\\s+h)',
          '3': '(?:3\\s*x\\s*(?:ao\\s+dia|\\/dia|dia)|(?:3|tres)\\s+vezes\\s+(?:ao\\s+dia|por\\s+dia)|8\\s*\\/\\s*8\\s*h|8\\s+em\\s+8\\s+h)',
          '4': '(?:4\\s*x\\s*(?:ao\\s+dia|\\/dia|dia)|(?:4|quatro)\\s+vezes\\s+(?:ao\\s+dia|por\\s+dia)|6\\s*\\/\\s*6\\s*h|6\\s+em\\s+6\\s+h)'
        };
        if (eqByTimes[n]) {
          return new RegExp(`\\b${eqByTimes[n]}\\b`, 'i').test(evoNorm);
        }
        return new RegExp(`\\b${nWord}\\s*(?:x\\s*(?:ao\\s+dia|\\/dia|dia)|vez(?:es)?\\s*(?:ao\\s+dia|por\\s+dia))\\b`, 'i').test(evoNorm);
      }

      // Dose ou medida com unidade (ex.: "50 mcg", "2 jatos", "1.5 ml", "5 gotas")
      const unitMatch = factNorm.match(/^(\d+(?:\.\d+)?)\s*([a-z°]+)$/i);
      if (unitMatch) {
        const numStr = unitMatch[1];
        const unitStr = unitMatch[2].toLowerCase();
        const numRx = SMALL_NUM_WORDS[numStr] || escapeRx(numStr);
        const unitRx = UNIT_SYNONYMS[unitStr] || escapeRx(unitStr);
        if (new RegExp(`\\b${numRx}\\s*${unitRx}\\b`, 'i').test(evoNorm)) {
          return true;
        }
      }

      // Pressão / razão (ex.: "12 por 8" <-> "120/80")
      const paRatioMatch = factNorm.match(/^(\d{2,3})\s*(?:por|x|\/)\s*(\d{2,3})$/i);
      if (paRatioMatch) {
        const s = paRatioMatch[1];
        const d = paRatioMatch[2];
        const sFull = s.length === 2 ? `${s}0` : s;
        const dFull = d.length === 2 ? `${d}0` : d;
        if (new RegExp(`\\b(?:${escapeRx(s)}|${escapeRx(sFull)})\\s*[\\/x×]\\s*(?:${escapeRx(d)}|${escapeRx(dFull)})\\b`).test(evoNorm)) {
          return true;
        }
      }

      const hrMatch = factNorm.match(/^(\d+)\s*horas?$/i);
      if (hrMatch) {
        const h = hrMatch[1];
        if (new RegExp(`\\b${escapeRx(h)}\\s*\\/\\s*${escapeRx(h)}\\s*h?\\b|\\b${escapeRx(h)}\\s*h\\b`).test(evoNorm)) return true;
      }
      return false;
    };

    const topicRe = /\b(?:endoscopia|eda\b|ultrassom|ultrassonografia|ecografia|tomografia|raio-?x|radiografia|ressonancia|hemograma|glicemia|hba1c|colesterol|trigliceride|tsh|t4l|tgp|tgo|creatinina|ureia|potassio|sodio|ferro|ferritina|urocultura|equ\b|eletrocardiograma|ecg\b|espirometria|mamografia|citopatologico|papanicolau|sorologia|vdrl|hiv|hepatite|colonoscopia|atestado|declaracao|laudo|relatorio|gercon|encaminh[a-z]*|psiquiatr[a-z]*|cardiolog[a-z]*|cirurgia|pediatr[a-z]*|ginecolog[a-z]*|oftalmolog[a-z]*|dermatolog[a-z]*|nutric[a-z]*|fisioterap[a-z]*|psicolog[a-z]*|paracetamol|dipirona|ibuprofeno|amoxicilina|azitromicina|cefalexina|omeprazol|pantoprazol|losartana|enalapril|anlodipino|hidroclorotiazida|metformina|gliclazida|sinvastatina|rosuvastatina|levotiroxina|loratadina|hidrocortisona|ondansetrona|trazodona|donaren|escitalopram|sertralina|fluoxetina|aripiprazol|valproico|venlafaxina|divalproato|valproato|lisdexanfetamina|venvanse|estradiol|ciproterona|testosterona|undecilato|cipionato|hormonizac[a-z]*|thag|tcle|retificac[a-z]*|nome\s+social|pronomes?|mastectomia|bipolar|thb|tdah|tag|autoles[a-z]*|suicid[a-z]*|strepto[a-z]*|doppler|ecocardio[a-z]*|curativo|acamad[oa]|cuidador[a]?|prolactina|lh\b|fsh\b|budesonida|salbutamol|aerolin|clenil|beclometasona|prednisona|prednisolona|risperidona|rinosoro|rinossoro|desloratadina|cetirizina|florax|soro\s+de\s+reidratacao|espironolactona|natifa|sulfato\s+ferroso|metoclopramida|bromoprida|simeticona|buscopan|nimesulida|dexametasona|ceftriaxona|ciprofloxacino|nitrofurantoina|ad-?til|endofer|neutrofer|vitamina\s+d|colecalciferol|vitamina\s+b12|mecobalamina|noripurum|insulina|nph\b|hgt\b|mrpa\b|colirio|lavagem\s+nasal|repelente|hidratante|bepantol|hipoglos|nistatina|atoderm|cetaphil|fisiogel|lipikar|mordedor|fluor|meningococica|penta|vip\b|teacolhe|musculacao|atividade\s+fisica|creche|vacina|aleitamento|formula|aptamil|optamil|nan\b|nestogeno|pregomin|neocate|exame\s+fisico|febre|tosse|dispneia|falta\s+de\s+ar|dor\s+abdominal|dor\s+lombar|lombalgia|cefaleia|dor\s+de\s+cabeca|enxaqueca|tontura|vertigem|vomito|nausea|diarreia|constipacao|pirose|azia|disuria|polaciuria|prurido|coceira|lesao|lesoes|sangramento|edema|inchaco|insonia|ansiedade|depressao|luto|ideacao|queda|trauma|coriza|congestao\s+nasal|chiado|sopro|regurgitacao|gorfada|hipoglicemia|hiperglicemia|visao\s+turva|catarata|lacrimejamento|prolapso|incontinencia)\b/gi;
    const extractClinicalTopics = (str) => {
      const norm = normalizeCoverageStr(str);
      const matches = norm.match(topicRe) || [];
      return [...new Set(matches.map(m => m.trim()))];
    };

    const hasTopicInEvo = (topic) => {
      if (topic.startsWith('encaminh')) return /\bencaminh/.test(evoNorm);
      if (topic === 'eda' || topic === 'endoscopia') return /\b(?:endoscopia|eda)\b/.test(evoNorm);
      if (/^(?:ultrassom|ultrassonografia|ecografia)$/.test(topic)) return /\b(?:ultrassom|ultrassonografia|ecografia|usg?|eco)\b/.test(evoNorm);
      if (/^(?:raio-?x|radiografia)$/.test(topic)) return /\b(?:raio-?x|radiografia|rx)\b/.test(evoNorm);
      if (topic === 'ecg' || topic === 'eletrocardiograma') return /\b(?:eletrocardiograma|ecg)\b/.test(evoNorm);
      if (topic === 'equ') return /\b(?:equ|urina)\b/.test(evoNorm);
      if (topic === 'donaren' || topic === 'trazodona') return /\b(?:donaren|trazodona)\b/.test(evoNorm);
      if (topic === 'clenil' || topic === 'beclometasona') return /\b(?:clenil|beclometasona)\b/.test(evoNorm);
      if (topic === 'aerolin' || topic === 'salbutamol') return /\b(?:aerolin|salbutamol)\b/.test(evoNorm);
      if (topic === 'rinosoro' || topic === 'rinossoro') return /\b(?:rinosoro|rinossoro|cloreto\s+de\s+sodio)\b/.test(evoNorm);
      if (/^(?:falta\s+de\s+ar|dispneia)$/.test(topic)) return /\b(?:falta\s+de\s+ar|dispneia)\b/.test(evoNorm);
      if (/^(?:coceira|prurido)$/.test(topic)) return /\b(?:coceira|prurid|pruriginos)/.test(evoNorm);
      if (/^(?:dor\s+de\s+cabeca|cefaleia)$/.test(topic)) return /\b(?:dor\s+de\s+cabeca|cefaleia)\b/.test(evoNorm);
      if (/^(?:azia|pirose)$/.test(topic)) return /\b(?:azia|pirose)\b/.test(evoNorm);
      if (/^(?:inchaco|edema)$/.test(topic)) return /\b(?:inchac|edema)/.test(evoNorm);
      if (/^(?:gorfada|regurgitacao)$/.test(topic)) return /\b(?:gorfad|regurgitac)/.test(evoNorm);
      if (/^ad-?til$/.test(topic)) return /\b(?:ad-?til|vitamina\s+ad)\b/.test(evoNorm);
      if (/^(?:vitamina\s+d|colecalciferol)$/.test(topic)) return /\b(?:vitamina\s+d|colecalciferol)\b/.test(evoNorm);
      if (/^(?:vitamina\s+b12|mecobalamina)$/.test(topic)) return /\b(?:vitamina\s+b12|b12|mecobalamina|cianocobalamina)\b/.test(evoNorm);
      if (/^(?:declaracao|laudo|atestado)$/.test(topic)) return /\b(?:declarac|laudo|atestado)/.test(evoNorm);
      if (/^(?:musculacao|atividade\s+fisica)$/.test(topic)) return /\b(?:musculac|atividade\s+fisica|exercicio)/.test(evoNorm);
      if (topic === 'visao turva') return /\b(?:visao\s+turva|acuidade\s+visual|turvacao)/.test(evoNorm);
      if (/^(?:formula|aptamil|optamil|nan|nestogeno|pregomin|neocate)$/.test(topic)) return /\b(?:formula|aptamil|optamil|nan|nestogeno|pregomin|neocate)\b/.test(evoNorm);
      if (topic === 'aleitamento') return /\b(?:aleitamento|sme|am\s+complementado|leite\s+materno|formula)\b/.test(evoNorm);
      if (topic === 'vomito') return /\bvomit/.test(evoNorm);
      if (topic === 'nausea') return /\bnause/.test(evoNorm);
      if (topic === 'lesao' || topic === 'lesoes') return /\bles(?:ao|oes)\b/.test(evoNorm);
      if (topic === 'insulina' || topic === 'nph') return /\b(?:insulina|nph)\b/.test(evoNorm);
      if (topic === 'exame fisico') return /\b(?:beg|loc|muc|mvud|bnf|pa:|ac:|ap:|abd:)\b/.test(evoNorm);
      if (/^(?:psiquiatr|cardiolog|pediatr|ginecolog|oftalmolog|dermatolog|nutric|fisioterap|psicolog)/.test(topic)) {
        const stem = topic.slice(0, 7);
        return evoNorm.includes(stem);
      }
      return evoNorm.includes(topic);
    };

    const missingNumericByThird = { inicio: [], meio: [], final: [] };
    const missingTopicsByThird = { inicio: [], meio: [], final: [] };
    const missingNumericFromNotes = [];
    const missingTopicsFromNotes = [];
    const allNumeric = new Set();
    const allTopics = new Set();

    for (const [k, sliceText] of Object.entries(thirds)) {
      for (const nf of extractNumericFacts(sliceText)) {
        allNumeric.add(nf);
        if (!hasNumericFactInEvo(nf) && !missingNumericByThird[k].includes(nf)) {
          missingNumericByThird[k].push(nf);
        }
      }
      for (const tp of extractClinicalTopics(sliceText)) {
        allTopics.add(tp);
        if (!hasTopicInEvo(tp) && !missingTopicsByThird[k].includes(tp)) {
          missingTopicsByThird[k].push(tp);
        }
      }
    }

    if (notesRaw) {
      for (const nf of extractNumericFacts(notesRaw)) {
        if (!hasNumericFactInEvo(nf) && !missingNumericFromNotes.includes(nf)) {
          missingNumericFromNotes.push(nf);
        }
      }
      for (const tp of extractClinicalTopics(notesRaw)) {
        if (!hasTopicInEvo(tp) && !missingTopicsFromNotes.includes(tp)) {
          missingTopicsFromNotes.push(tp);
        }
      }
    }

    const totalNumeric = allNumeric.size;
    const totalTopics = allTopics.size;
    const missingNumericUnique = new Set([...missingNumericByThird.inicio, ...missingNumericByThird.meio, ...missingNumericByThird.final]);
    const missingTopicsUnique = new Set([...missingTopicsByThird.inicio, ...missingTopicsByThird.meio, ...missingTopicsByThird.final]);
    const missingFromNotesCount = missingNumericFromNotes.length + missingTopicsFromNotes.length;
    const missingDoseFromNotesCount = missingNumericFromNotes.filter(isDoseFact).length;

    const secondHalfFacts = extractNumericFacts(trRaw.slice(Math.floor(trRaw.length * 0.48)));
    const secondHalfMissing = secondHalfFacts.filter(f => !hasNumericFactInEvo(f));

    return {
      totalNumeric,
      totalTopics,
      numericCoverage: totalNumeric > 0 ? (totalNumeric - missingNumericUnique.size) / totalNumeric : 1,
      topicCoverage: totalTopics > 0 ? (totalTopics - missingTopicsUnique.size) / totalTopics : 1,
      secondHalfNumeric: secondHalfFacts.length,
      secondHalfCoverage: secondHalfFacts.length > 0 ? (secondHalfFacts.length - secondHalfMissing.length) / secondHalfFacts.length : 1,
      missingNumericByThird,
      missingTopicsByThird,
      missingNumericFromNotes,
      missingTopicsFromNotes,
      missingFromNotesCount,
      missingDoseFromNotesCount,
      totalMissingCount: missingNumericUnique.size + missingTopicsUnique.size + missingFromNotesCount
    };
  }

  // Extrai TODO o texto útil da resposta Gemini (concatenando múltiplas parts e ignorando blocos de pensamento interno)
  function extractGeminiCandidateText(responseJson) {
    const parts = responseJson?.candidates?.[0]?.content?.parts;
    if (!Array.isArray(parts) || parts.length === 0) return '';
    const nonThought = parts
      .filter(p => p && typeof p.text === 'string' && !p.thought)
      .map(p => p.text)
      .join('');
    if (nonThought.trim()) return nonThought.trim();
    return parts
      .filter(p => p && typeof p.text === 'string')
      .map(p => p.text)
      .join('')
      .trim();
  }

  function validateGeminiResponse(responseJson, options = {}) {
    const candidate = responseJson?.candidates?.[0] || null;
    const blockReason = String(responseJson?.promptFeedback?.blockReason || '').trim();
    const finishReason = String(candidate?.finishReason || '').trim();
    const text = extractGeminiCandidateText(responseJson);
    const isTruncated = finishReason === 'MAX_TOKENS';
    const isBlocked = Boolean(blockReason)
      || /^(?:SAFETY|RECITATION|PROHIBITED_CONTENT|BLOCKLIST|SPII|IMAGE_SAFETY)$/i.test(finishReason);
    let contentIntactWithoutFinishReason = false;
    if (!blockReason && !finishReason && text.trim().length > 0) {
      if (options.expectJson) {
        const parsedCheck = parseGeminiEvolutionResponse(text);
        contentIntactWithoutFinishReason = Boolean(
          !parsedCheck.truncated
          && ((parsedCheck.evolucao_completa && parsedCheck.evolucao_completa.trim().length >= 15)
            || (text.trim().startsWith('{') && text.trim().endsWith('}')))
        );
      } else {
        contentIntactWithoutFinishReason = text.trim().length >= (options.minIntactChars || 15);
      }
    }
    const isComplete = !blockReason && (finishReason === 'STOP' || contentIntactWithoutFinishReason);
    const effectiveReason = blockReason || finishReason || (contentIntactWithoutFinishReason ? 'STOP_INFERRED' : 'MISSING');
    const isAbnormalFinish = !isComplete;
    return {
      ok: isComplete && !isBlocked && !isTruncated,
      isComplete,
      isBlocked,
      isTruncated,
      isAbnormalFinish,
      missingFinishReason: !finishReason,
      assumedCompleteWithoutFinishReason: contentIntactWithoutFinishReason,
      blockReason,
      finishReason,
      effectiveReason,
      text
    };
  }

  // Extrator à prova de falhas: NUNCA permite que código JSON bruto ({ "transcricao_literal_do_audio": ... }) apareça na caixa de evolução!
  function parseGeminiEvolutionResponse(rawText) {
    if (!rawText || typeof rawText !== 'string') {
      return { evolucao_completa: '' };
    }
    let cleaned = rawText.replace(/```json\s*/gi, '').replace(/```\s*/gi, '').trim();

    const tryParseJsonObject = (candidate) => {
      if (!candidate) return null;
      try {
        const obj = JSON.parse(candidate);
        return Array.isArray(obj) ? (obj[0] || {}) : obj;
      } catch (_) {
        return null;
      }
    };

    // 1. Tenta parse direto ou recorte de chaves { ... }
    const direct = tryParseJsonObject(cleaned);
    if (direct) return direct;

    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      const sliced = cleaned.slice(firstBrace, lastBrace + 1);
      const parsedSlice = tryParseJsonObject(sliced);
      if (parsedSlice) return parsedSlice;

      // 2. Repara quebras de linha literais dentro de strings JSON
      let inStr = false;
      let escaped = false;
      let repaired = '';
      for (let i = 0; i < sliced.length; i++) {
        const ch = sliced[i];
        if (escaped) {
          repaired += ch;
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          repaired += ch;
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inStr = !inStr;
          repaired += ch;
          continue;
        }
        if (inStr && (ch === '\n' || ch === '\r')) {
          repaired += (ch === '\n' ? '\\n' : '\\r');
          continue;
        }
        repaired += ch;
      }
      const parsedRepaired = tryParseJsonObject(repaired);
      if (parsedRepaired) return parsedRepaired;
    }

    // 3. Remove colchetes/chaves extras no final (ex.: "} ] }")
    const strippedEnd = cleaned.replace(/\}\s*\]\s*\}\s*$/, '}').replace(/\}\s*\]\s*$/, '}');
    const parsedStripped = tryParseJsonObject(strippedEnd);
    if (parsedStripped) return parsedStripped;

    // 4. Extração direta campo a campo ancorada nas chaves conhecidas do schema JSON
    let usedTruncFallback = false;
    const jsonKeyBoundary = '(?:"(?:codigos_cid_ciap|especialidade_sugerida_encaminhamento|alertas_auditoria|sintese_clinica_interna|transcricao_literal_do_audio|evolucao_completa|encontrou_informacao|resumo_do_que_foi_adicionado|itens_nao_encontrados_no_audio)"\\s*:)';
    const decodeCaptured = (raw) => String(raw || '')
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, '')
      .replace(/\\t/g, '\t')
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\');

    const extractField = (key) => {
      // Âncora até a próxima chave JSON conhecida ou fechamento "}" do objeto (não trunca em aspas internas não escapadas!)
      const reAnchored = new RegExp(
        `"${key}"\\s*:\\s*"([\\s\\S]*?)"\\s*(?:,\\s*${jsonKeyBoundary}|\\}\\s*$)`,
        'i'
      );
      const mAnchored = cleaned.match(reAnchored);
      if (mAnchored && typeof mAnchored[1] === 'string') {
        try {
          return JSON.parse(`"${mAnchored[1]}"`);
        } catch (__) {
          return decodeCaptured(mAnchored[1]);
        }
      }

      const re = new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"\\\\])*)"`, 's');
      const m = cleaned.match(re);
      if (m) {
        try {
          return JSON.parse(`"${m[1]}"`);
        } catch (__) {
          return decodeCaptured(m[1]);
        }
      }
      // Fallback caso o campo tenha sido truncado antes da aspa final
      const reTrunc = new RegExp(`"${key}"\\s*:\\s*"([\\s\\S]*)`, 's');
      const mTrunc = cleaned.match(reTrunc);
      if (mTrunc && mTrunc[1]) {
        usedTruncFallback = true;
        return decodeCaptured(mTrunc[1].replace(/"\s*\}\s*$/, ''));
      }
      return '';
    };

    const evo = extractField('evolucao_completa');
    const trans = extractField('transcricao_literal_do_audio');
    const foundBoolMatch = cleaned.match(/"encontrou_informacao"\s*:\s*(true|false)/i);
    if (evo || trans || foundBoolMatch) {
      return {
        transcricao_literal_do_audio: trans,
        evolucao_completa: evo,
        especialidade_sugerida_encaminhamento: extractField('especialidade_sugerida_encaminhamento'),
        encontrou_informacao: foundBoolMatch ? (foundBoolMatch[1].toLowerCase() === 'true') : undefined,
        resumo_do_que_foi_adicionado: extractField('resumo_do_que_foi_adicionado'),
        truncated: usedTruncFallback
      };
    }

    const looksLikeBrokenJson = cleaned.startsWith('{') && !cleaned.endsWith('}');
    return { evolucao_completa: cleaned, truncated: looksLikeBrokenJson };
  }

  // Calculadora determinística da TFG pela equação CKD-EPI (2021) + Classificação KDIGO (G1 a G5)
  // Regra de segurança estrita: SÓ calcula quando Creatinina, Idade (>= 18 anos) e Sexo ('M' ou 'F') são 100% confirmados.
  function calculateCkdEpi2021(scrRaw, ageRaw, sexRaw) {
    const scr = parseFloat(String(scrRaw || '').replace(',', '.'));
    const age = parseInt(String(ageRaw || ''), 10);
    const sex = String(sexRaw || '').trim().toUpperCase();
    if (isNaN(scr) || scr <= 0 || scr >= 35) return null;
    if (isNaN(age) || age < 18 || age > 125) return null;
    if (sex !== 'M' && sex !== 'F') return null;

    const kappa = sex === 'F' ? 0.7 : 0.9;
    const alpha = sex === 'F' ? -0.241 : -0.302;
    const sexFactor = sex === 'F' ? 1.012 : 1.0;
    const ratio = scr / kappa;
    const egfrExact = 142 * Math.pow(Math.min(ratio, 1), alpha) * Math.pow(Math.max(ratio, 1), -1.200) * Math.pow(0.9938, age) * sexFactor;
    const egfr = Math.round(egfrExact);

    let stageCode = 'G1';
    let stageDesc = 'Normal ou elevada';
    if (egfr >= 90) {
      stageCode = 'G1';
      stageDesc = 'Normal ou elevada';
    } else if (egfr >= 60) {
      stageCode = 'G2';
      stageDesc = 'Levemente diminuída';
    } else if (egfr >= 45) {
      stageCode = 'G3a';
      stageDesc = 'Leve a moderadamente diminuída';
    } else if (egfr >= 30) {
      stageCode = 'G3b';
      stageDesc = 'Moderada a gravemente diminuída';
    } else if (egfr >= 15) {
      stageCode = 'G4';
      stageDesc = 'Gravemente diminuída';
    } else {
      stageCode = 'G5';
      stageDesc = 'Falência renal';
    }

    return { egfr, stageCode, stageDesc, age, sex };
  }

  // Limpa e compacta linhas de exames laboratoriais no formato padrão limpo da APS (sem unidades prolixas e sem índices redundantes)
  // Também executa os cálculos determinísticos de TFG (CKD-EPI 2021), IST % (calculado) e padronização de SOF.
  function formatCleanCompactLabLine(rawLine, manualAge = '', manualSex = '', calcCollector = null) {
    if (!rawLine || typeof rawLine !== 'string') return '';
    let l = rawLine.trim();
    if (!l.startsWith('- LABS')) return l;

    // Extrai eventual idade e sexo que o modelo tenha lido diretamente do cabeçalho do PDF dentro da tag CKD-EPI
    let pdfAge = '';
    let pdfSex = '';
    const pdfMetaMatch = l.match(/CKD-EPI[^)]*?\b([1-9][0-9]{1,2})\s*(?:a|anos)\b[^)]*?\b(M|F|Masculino|Feminino)\b/i)
      || l.match(/\b([1-9][0-9]{1,2})\s*(?:a|anos)\s*,\s*(M|F|Masculino|Feminino)\b/i);
    if (pdfMetaMatch) {
      pdfAge = pdfMetaMatch[1];
      const sRaw = pdfMetaMatch[2].toUpperCase();
      pdfSex = sRaw.startsWith('F') ? 'F' : (sRaw.startsWith('M') ? 'M' : '');
    }

    // Remove unidades de medida desnecessárias no prontuário médico (preservando % para HbA1c e IST!)
    l = l.replace(/\s*(?:milh\.\/mm³|milhões\/mm³|mL\/min\/1[.,]73\s*m²|mL\/min|g\/dL|mg\/dL|µg\/dL|ug\/dL|pg|fL|U\/L|u\/L|µUI\/mL|uUI\/mL|ng\/mL|mEq\/L|segundos|seg|\/mm³|\/µL|\/uL)\b/gi, '');

    // Remove redundâncias laboratoriais
    l = l.replace(/Glicemia estimada média\s*:\s*[^|)]+/gi, '');
    l = l.replace(/Colesterol Não-HDL\s*:\s*[^|)]+/gi, '');
    l = l.replace(/Relação Colesterol Total\/HDL\s*:\s*[^|)]+/gi, '');
    if (/\bHb\b/i.test(l) && /\bLeuco(?:citos|c[íi]tos)?\b/i.test(l) && /\bPlaq(?:uetas)?\b/i.test(l)) {
      l = l
        .replace(/\s*\|\s*(?:Eritr[óo]citos|HCM|CHCM|RDW|VPM|Segmentados|Neutr[óo]filos|Eosin[óo]filos|Bas[óo]filos|Linf[óo]citos|Mon[óo]citos)\s+[^|]+/gi, '')
        .replace(/(-\s*LABS[^:\n]*:\s*)(?:Eritr[óo]citos|HCM|CHCM|RDW|VPM|Segmentados|Neutr[óo]filos|Eosin[óo]filos|Bas[óo]filos|Linf[óo]citos|Mon[óo]citos)\s+[^|]+\|\s*/gi, '$1')
        .replace(/\s*\|\s*/g, ' | ');
    }
    l = l.replace(/Atividade de protrombina\s*:\s*[^|)]+\s*\|\s*RNI/gi, 'TAP RNI');
    l = l.replace(/Proteína C Reativa Quantitativa/gi, 'PCR');
    l = l.replace(/Proteína C Reativa/gi, 'PCR');
    l = l.replace(/Pesquisa Quantitativa\s*:\s*/gi, '');
    l = l.replace(/TIBC\s*\(Capacidade[^)]+\)/gi, 'TIBC');
    l = l.replace(/Capacidade Total de Liga[çc][ãa]o do Ferro(?:\s*\(TIBC\)|\s*\(CTLF\))?/gi, 'TIBC');
    l = l.replace(/Capacidade Latente de Liga[çc][ãa]o do Ferro(?:\s*\(CLLF\))?/gi, 'CLLF');
    l = l.replace(/[ÍI]ndice de Satura[çc][ãa]o d[ae] Transferrina(?:\s*\(IST\))?/gi, 'IST');
    l = l.replace(/Satura[çc][ãa]o d[ae] Transferrina(?:\s*\(IST\))?/gi, 'IST');
    l = l.replace(/TGO \(AST\)/gi, 'TGO');
    l = l.replace(/TGP \(ALT\)/gi, 'TGP');
    l = l.replace(/Hemoglobina Glicada \(HbA1c\)/gi, 'HbA1c');
    l = l.replace(/Hemoglobina Glicada/gi, 'HbA1c');
    l = l.replace(/Colesterol Total/gi, 'CT');
    l = l.replace(/Colesterol HDL/gi, 'HDL');
    l = l.replace(/Colesterol LDL/gi, 'LDL');
    l = l.replace(/Triglicerídeos/gi, 'TAG');
    l = l.replace(/Glicose/gi, 'GJ');
    l = l.replace(/Creatinina/gi, 'Creat');
    l = l.replace(/Uréia/gi, 'Ureia');
    l = l.replace(/Fosfatase Alcalina/gi, 'FA');
    l = l.replace(/Ferro Sérico/gi, 'Ferro');
    l = l.replace(/T4 Livre/gi, 'T4L');
    l = l.replace(/Vitamina B12/gi, 'B12');
    l = l.replace(/Potássio/gi, 'K');
    l = l.replace(/Sódio/gi, 'Na');
    l = l.replace(/Parasitológico de Fezes\s*:\s*Negativo/gi, 'EPF negativo');

    // Padronização estrita de Sangue Oculto nas Fezes com a sigla SOF
    l = l.replace(/(?:Pesquisa\s+de\s+)?Sangue\s+Oculto(?:\s+nas\s+Fezes)?\s*(?:\([^)]*\))?\s*:?\s*(Negativ[oa]|Ausente|N[ãa]o\s+reagente)/gi, 'SOF negativo');
    l = l.replace(/(?:Pesquisa\s+de\s+)?Sangue\s+Oculto(?:\s+nas\s+Fezes)?\s*(?:\([^)]*\))?\s*:?\s*(Positiv[oa]|Presente|Reagente)/gi, 'SOF positivo');
    l = l.replace(/\b(?:PSOF|SOF)\s*:?\s*(Negativ[oa]|Ausente|N[ãa]o\s+reagente)\b/gi, 'SOF negativo');
    l = l.replace(/\b(?:PSOF|SOF)\s*:?\s*(Positiv[oa]|Presente|Reagente)\b/gi, 'SOF positivo');
    l = l.replace(/Leucócitos Fecais\s*:\s*Negativa?/gi, 'Leucócitos fecais negativos');

    // Descompacta Hemograma prolixo com parênteses
    l = l.replace(/Hemograma\s*\(([^)]+)\)/gi, (_, inner) => {
      const parts = inner.split('|').map(s => s.trim());
      const extracted = [];
      for (const p of parts) {
        const hbMatch = p.match(/^Hemoglobina:\s*([0-9,.]+)/i);
        if (hbMatch) { extracted.push(`Hb ${hbMatch[1]}`); continue; }
        const htMatch = p.match(/^Hematócrito:\s*([0-9,.]+)/i);
        if (htMatch) { extracted.push(`Ht ${htMatch[1]}`); continue; }
        const vcmMatch = p.match(/^VCM:\s*([0-9,.]+)/i);
        if (vcmMatch) { extracted.push(`VCM ${vcmMatch[1]}`); continue; }
        const leucoMatch = p.match(/^Leucócitos:\s*([0-9,.]+)/i);
        if (leucoMatch) { extracted.push(`Leuco ${leucoMatch[1]}`); continue; }
        const plaqMatch = p.match(/^Plaquetas:\s*([0-9,.]+)/i);
        if (plaqMatch) { extracted.push(`Plaq ${plaqMatch[1]}`); continue; }
      }
      return extracted.length > 0 ? extracted.join(' | ') : inner;
    });

    // Descompacta Bilirrubinas prolixas
    l = l.replace(/Bilirrubinas\s*\(\s*Total:\s*([0-9,.]+)\s*\|\s*Direta:\s*([0-9,.]+)\s*\|\s*Indireta:\s*([0-9,.]+)\s*\)/gi, 'BT $1 (BD $2 / BI $3)');

    // Descompacta EQU prolixo (com ou sem parênteses, quando normal)
    l = l.replace(/EQU\s*\([^)]*Elementos anormais negativos[^)]*\)/gi, 'EQU sem alterações');
    l = l.replace(/\bEQU\b(?:\s*:)?\s*(?:[^|\n]*?Elementos\s+anormais\s+negativos[^|\n]*?Cilindros\s+ausentes[^|\n]*)/gi, (m) => (
      /\b(?:positiv|reagente|presente|aumentad|leucocit[úu]ria|hemat[úu]ria)\b/i.test(m) ? m : 'EQU sem alterações'
    ));

    // Limpa dois-pontos desnecessários entre sigla e valor
    l = l.replace(/\b(Hb|Ht|VCM|Leuco|Plaq|GJ|HbA1c|CT|HDL|LDL|TAG|Creat|Ureia|TGO|TGP|GGT|FA|PCR|Ferro|Ferritina|Transferrina|TIBC|CTLF|CLLF|IST|TSH|T4L|B12|Na|K)\s*:\s*([0-9,.]+)/g, '$1 $2');
    l = l.replace(/\b(TAP|KPTT)\s*:\s*/gi, '$1 ');

    // 1) CÁLCULO AUTOMÁTICO DO PERFIL DO FERRO -> IST % (calculado)
    const ferroMatch = l.match(/\bFerro\s+([0-9]+(?:[.,][0-9]+)?)/i);
    const tibcMatch = l.match(/\b(?:TIBC|CTLF|CLF)\s+([0-9]+(?:[.,][0-9]+)?)/i);
    const cllfMatch = l.match(/\b(?:CLLF|UIBC)\s+([0-9]+(?:[.,][0-9]+)?)/i);
    const transfMatch = l.match(/\bTransferrina\s+([0-9]+(?:[.,][0-9]+)?)/i);

    if (ferroMatch) {
      const ferroVal = parseFloat(ferroMatch[1].replace(',', '.'));
      let tibcVal = NaN;
      if (tibcMatch) {
        tibcVal = parseFloat(tibcMatch[1].replace(',', '.'));
      } else if (cllfMatch) {
        const cllfVal = parseFloat(cllfMatch[1].replace(',', '.'));
        if (!isNaN(cllfVal) && cllfVal > 0) tibcVal = ferroVal + cllfVal;
      } else if (transfMatch) {
        const transfVal = parseFloat(transfMatch[1].replace(',', '.'));
        if (!isNaN(transfVal) && transfVal > 0) tibcVal = transfVal * 1.25;
      }

      if (!isNaN(ferroVal) && ferroVal > 0 && !isNaN(tibcVal) && tibcVal > 0) {
        const istNum = (ferroVal / tibcVal) * 100;
        const istRounded = Math.round(istNum * 10) / 10;
        const istFormatted = Number.isInteger(istRounded)
          ? `${istRounded}%`
          : `${istRounded.toFixed(1).replace('.', ',')}%`;
        const istTargetTag = `IST ${istFormatted} (calculado)`;

        if (/\bIST\s+[0-9.,]+\s*%?(?:\s*\(calculado\))?/i.test(l)) {
          l = l.replace(/\bIST\s+[0-9.,]+\s*%?(?:\s*\(calculado\))?/gi, istTargetTag);
        } else {
          // Insere logo após o último marcador do perfil de ferro (TIBC, CTLF, CLLF, Transferrina, Ferritina ou Ferro)
          const ironAnchorRe = /(\b(?:TIBC|CTLF|CLLF|Transferrina|Ferritina|Ferro)\s+[0-9]+(?:[.,][0-9]+)?)(?!.*\b(?:TIBC|CTLF|CLLF|Transferrina|Ferritina|Ferro)\s+[0-9])/i;
          if (ironAnchorRe.test(l)) {
            l = l.replace(ironAnchorRe, `$1 | ${istTargetTag}`);
          } else {
            l += ` | ${istTargetTag}`;
          }
        }

        if (Array.isArray(calcCollector)) {
          calcCollector.push({ type: 'ist', istFormatted });
        }
      } else if (/\bIST\s+([0-9]+(?:[.,][0-9]+)?)\s*%?\s*\(calculado\)/i.test(l)) {
        const mIst = l.match(/\bIST\s+([0-9]+(?:[.,][0-9]+)?)\s*%?\s*\(calculado\)/i);
        const istFormatted = `${mIst[1].replace('.', ',')}%`;
        l = l.replace(/\bIST\s+[0-9.,]+\s*%?\s*\(calculado\)/gi, `IST ${istFormatted} (calculado)`);
        if (Array.isArray(calcCollector)) {
          calcCollector.push({ type: 'ist', istFormatted });
        }
      }
    }

    // 2) CÁLCULO AUTOMÁTICO DA TFG (CKD-EPI 2021) + CLASSIFICAÇÃO KDIGO (SOMENTE SE IDADE E SEXO CONFIRMADOS)
    const creatMatch = l.match(/\bCreat\s+([0-9]+(?:[.,][0-9]+)?)/i);
    if (creatMatch) {
      const scrStr = creatMatch[1].replace('.', ',');
      const effectiveAge = manualAge || pdfAge;
      const effectiveSex = manualSex || pdfSex;
      const ckd = calculateCkdEpi2021(scrStr, effectiveAge, effectiveSex);

      // Remove qualquer segmento TFG prévio junto à Creatinina (inclusive "- tfg 139" duplicado) para substituir pelo valor determinístico exato (ou omitir se incerto)
      l = l.replace(/\bCreat\s+[0-9]+(?:[.,][0-9]+)?(?:\s*\|\s*TFG\s*[^|]+|\s*\(\s*TFG\s*[^)]+\))?(?:\s*[-–]\s*tfg\s*[0-9.,]+)?/gi, `Creat ${scrStr}`);
      l = l.replace(/\s*[-–]\s*tfg\s*[0-9.,]+/gi, '');
      l = l.replace(/\|\s*TFG\s+[0-9.,]+(?:\s*\(CKD-EPI[^)]*\))?\s*(?=\||$)/gi, '');

      if (ckd) {
        l = l.replace(new RegExp(`\\bCreat\\s+${scrStr.replace(',', '[.,]')}`, 'i'), `Creat ${scrStr} | TFG ${ckd.egfr} (CKD-EPI ${ckd.stageCode})`);
        if (Array.isArray(calcCollector)) {
          calcCollector.push({
            type: 'ckdepi',
            scr: scrStr,
            egfr: ckd.egfr,
            stageCode: ckd.stageCode,
            stageDesc: ckd.stageDesc,
            age: ckd.age,
            sex: ckd.sex
          });
        }
      } else if (Array.isArray(calcCollector)) {
        calcCollector.push({
          type: 'ckdepi_missing',
          scr: scrStr,
          missingAge: !effectiveAge || parseInt(effectiveAge, 10) < 18,
          missingSex: !effectiveSex
        });
      }
    }

    // Limpa separadores duplicados ou vazios e padroniza espaços ao redor de "|"
    l = l.replace(/\s*\|\s*/g, ' | ')
         .replace(/(?:\s*\|\s*){2,}/g, ' | ')
         .replace(/\s*\|\s*$/g, '')
         .replace(/:\s*\|\s*/g, ': ')
         .replace(/\s+/g, ' ')
         .trim();

    return l;
  }

  // Formata todas as linhas de exames (unificando eventual linha separada de SOF dentro de - LABS e coletando cálculos)
  function formatAllExamLinesWithCalculations(examBlockText, manualAge = '', manualSex = '') {
    if (!examBlockText || typeof examBlockText !== 'string') {
      return { formattedText: '', calculations: [] };
    }
    const rawLines = examBlockText.split('\n');
    const pendingSofItems = [];
    const keptLines = [];

    for (const rawL of rawLines) {
      const t = rawL.trim();
      // Se o modelo colocou Sangue Oculto nas Fezes (SOF) em uma linha separada, captura para juntar na linha - LABS
      const standaloneSofMatch = t.match(/^-\s*(?:(?:Pesquisa\s+de\s+)?Sangue\s+Oculto(?:\s+nas\s+Fezes)?|PSOF|SOF)(?:\s*\([^)]*\))?\s*:?\s*(Negativ[oa]|Positiv[oa]|Ausente|Presente|N[ãa]o\s+reagente|Reagente)\b/i);
      if (standaloneSofMatch) {
        const isPos = /positiv|presente|^(?!n[ãa]o\s+)reagente/i.test(standaloneSofMatch[1]);
        pendingSofItems.push(isPos ? 'SOF positivo' : 'SOF negativo');
        continue;
      }
      keptLines.push(rawL);
    }

    if (pendingSofItems.length > 0) {
      const labsIdx = keptLines.findIndex(l => l.trim().startsWith('- LABS'));
      const sofSuffix = pendingSofItems.join(' | ');
      if (labsIdx >= 0) {
        if (!/\bSOF\s+(?:negativo|positivo)/i.test(keptLines[labsIdx])) {
          keptLines[labsIdx] = `${keptLines[labsIdx].trim()} | ${sofSuffix}`;
        }
      } else {
        keptLines.unshift(`- LABS: ${sofSuffix}`);
      }
    }

    const calculations = [];
    const formattedLines = keptLines.map(line => {
      if (line.trim().startsWith('- LABS')) {
        return formatCleanCompactLabLine(line, manualAge, manualSex, calculations);
      }
      return line;
    });

    return {
      formattedText: formattedLines.join('\n'),
      calculations
    };
  }

  // Extrai timestamp numérico (ms) de uma data DD/MM/AAAA ou DD/MM/AA presente em uma linha de exame/vacina/sorologia para ordenação cronológica crescente
  function parseExamDateToTimestamp(lineStr) {
    const m = String(lineStr || '').match(/\b(\d{2})\/(\d{2})\/(\d{2,4})\b/);
    if (!m) return Number.MAX_SAFE_INTEGER;
    const day = parseInt(m[1], 10);
    const month = parseInt(m[2], 10);
    let year = parseInt(m[3], 10);
    if (year < 100) {
      year += year > 50 ? 1900 : 2000;
    }
    const dt = new Date(year, month - 1, day, 12, 0, 0);
    return isNaN(dt.getTime()) ? Number.MAX_SAFE_INTEGER : dt.getTime();
  }

  // Consolida, desduplica e ordena "# VACINAS:" no Pré-Natal:
  // - Nunca mantém "- DTPA: Pendente" se já houver "- DTPA: DD/MM/AAAA"
  // - Unifica sinônimos (DT / ANTITETANICA, VSR / VVSR, COVID / COVID19, Hepatite B, Influenza, DTPA)
  function normalizeAndDeduplicatePrenatalVaccines(headerText) {
    if (!headerText || !/^#\s*VACINAS\s*:/im.test(headerText)) return headerText;

    const lines = headerText.split('\n');
    const collectedVaccineLines = [];
    let firstVacHeaderIdx = -1;
    const indicesToRemove = new Set();

    let inVacBlock = false;
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i].trim();
      if (/^#\s*VACINAS\s*:/i.test(trimmed)) {
        if (firstVacHeaderIdx === -1) {
          firstVacHeaderIdx = i;
        } else {
          indicesToRemove.add(i);
        }
        inVacBlock = true;
        const afterColon = trimmed.replace(/^#\s*VACINAS\s*:\s*/i, '').trim();
        if (afterColon) {
          collectedVaccineLines.push(afterColon.startsWith('-') ? afterColon : `- ${afterColon}`);
        }
        continue;
      }
      if (inVacBlock) {
        if (trimmed.startsWith('-')) {
          collectedVaccineLines.push(trimmed);
          indicesToRemove.add(i);
        } else if (!trimmed) {
          indicesToRemove.add(i);
        } else {
          inVacBlock = false;
        }
      }
    }

    if (firstVacHeaderIdx === -1 || collectedVaccineLines.length === 0) return headerText;

    const canonicalOrder = ['DT', 'DTPA', 'VSR', 'HEPATITE_B', 'INFLUENZA', 'COVID'];
    const canonicalLabels = {
      DT: 'DT',
      DTPA: 'DTPA',
      VSR: 'VSR',
      HEPATITE_B: 'Hepatite B',
      INFLUENZA: 'Influenza',
      COVID: 'COVID'
    };
    const vaccineBuckets = new Map();

    const classifyVaccine = (rawName) => {
      const clean = rawName.replace(/^-\s*/, '').trim();
      if (/^DTPa\b/i.test(clean)) return { key: 'DTPA', label: 'DTPA' };
      if (/^(?:DT\b|Dupla\s+Adulto|Antitet[âa]nica|T[ée]tano)/i.test(clean)) return { key: 'DT', label: 'DT' };
      if (/^V+SR\b/i.test(clean)) return { key: 'VSR', label: 'VSR' };
      if (/^Hep(?:atite)?\s*B\b/i.test(clean)) return { key: 'HEPATITE_B', label: 'Hepatite B' };
      if (/^(?:Influenza|Gripe)\b/i.test(clean)) return { key: 'INFLUENZA', label: 'Influenza' };
      if (/^COVID(?:-?19)?\b/i.test(clean)) return { key: 'COVID', label: 'COVID' };
      return { key: clean.toUpperCase(), label: clean };
    };

    for (const rawLine of collectedVaccineLines) {
      const m = rawLine.match(/^-\s*([^:()]+?)(?:\s*:\s*|\s+\(([^)]+)\)\s*$)(.*)$/);
      let vName = '';
      let vStatus = '';
      if (m) {
        vName = m[1].trim();
        vStatus = (m[2] || m[3] || '').trim();
      } else {
        vName = rawLine.replace(/^-\s*/, '').trim();
        vStatus = '';
      }
      if (!vName) continue;
      const { key, label } = classifyVaccine(vName);
      if (!vaccineBuckets.has(key)) {
        vaccineBuckets.set(key, { label: canonicalLabels[key] || label, dates: [], nonPendingNotes: [], sawPending: false });
      }
      const bucket = vaccineBuckets.get(key);
      const datesInLine = vStatus.match(/\b\d{2}\/\d{2}\/\d{2,4}\b/g) || [];
      if (datesInLine.length > 0) {
        for (const d of datesInLine) {
          if (!bucket.dates.includes(d)) bucket.dates.push(d);
        }
      } else if (/^(?:pendente|aguardando|n[ãa]o\s+realizada|em\s+falta|-|)$/i.test(vStatus)) {
        bucket.sawPending = true;
      } else if (vStatus) {
        if (!bucket.nonPendingNotes.some(n => n.toLowerCase() === vStatus.toLowerCase())) {
          bucket.nonPendingNotes.push(vStatus);
        }
      }
    }

    const orderedKeys = [
      ...canonicalOrder.filter(k => vaccineBuckets.has(k)),
      ...Array.from(vaccineBuckets.keys()).filter(k => !canonicalOrder.includes(k))
    ];

    const finalVacLines = ['# VACINAS:'];
    for (const k of orderedKeys) {
      const b = vaccineBuckets.get(k);
      if (b.dates.length > 0) {
        b.dates.sort((d1, d2) => parseExamDateToTimestamp(d1) - parseExamDateToTimestamp(d2));
        finalVacLines.push(`- ${b.label}: ${b.dates.join(', ')}`);
      } else if (b.nonPendingNotes.length > 0) {
        finalVacLines.push(`- ${b.label}: ${b.nonPendingNotes.join(', ')}`);
      } else {
        finalVacLines.push(`- ${b.label}: Pendente`);
      }
    }

    const rebuiltHeaderLines = [];
    for (let i = 0; i < lines.length; i++) {
      if (i === firstVacHeaderIdx) {
        rebuiltHeaderLines.push(finalVacLines.join('\n'));
      } else if (!indicesToRemove.has(i)) {
        rebuiltHeaderLines.push(lines[i]);
      }
    }
    return rebuiltHeaderLines.join('\n');
  }

  // Ordena cronologicamente e desduplica as linhas de "# SOROLOGIAS:" no Pré-Natal
  function normalizeAndSortPrenatalSorologias(headerText) {
    if (!headerText || !/^#\s*SOROLOGIAS\s*:/im.test(headerText)) return headerText;
    return headerText.replace(/(^#\s*SOROLOGIAS\s*:\s*\n)((?:\s*-[^\n]+\n?)+)/gim, (_, title, block) => {
      const rawLines = block.split('\n').map(l => l.trim()).filter(Boolean);
      const uniqueByNorm = [];
      const seenNorms = new Set();
      for (const l of rawLines) {
        const norm = l.toLowerCase().replace(/\s+/g, ' ');
        if (!seenNorms.has(norm)) {
          seenNorms.add(norm);
          uniqueByNorm.push(l);
        }
      }
      uniqueByNorm.sort((a, b) => parseExamDateToTimestamp(a) - parseExamDateToTimestamp(b));
      return `${title}${uniqueByNorm.join('\n')}\n`;
    });
  }

  // Extrai e padroniza deterministicamente Tabagismo (Ativo, Ex-tabagista, Tabagista passivo, Nega) e Alergias
  // a partir de linhas "#" desestruturadas, do SUBJETIVO, da transcrição literal do áudio e da evolução anterior
  function normalizeAndExtractSmokingAndAllergies(text, rawTranscript = '', previousConsultationText = '', templateId = '', patientSex = '') {
    if (!text || !/(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i.test(text)) return text;
    const subjSplit = text.match(/^([\s\S]*?)((?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b[\s\S]*)$/i);
    if (!subjSplit) return text;

    let headerPart = subjSplit[1];
    const restPart = subjSplit[2];
    const isLgbtTpl = templateId === 'lgbt_primeira'
      || templateId === 'lgbt_seguimento'
      || /ATENDIMENTO\s+DA\s+PESSOA\s+(?:LGBTQIAP\+|TRANS)/i.test(text);
    const skipSmokingHash = isLgbtTpl || templateId === 'puericultura' || templateId === 'interconsulta';
    const combinedEvidence = `${restPart}\n${rawTranscript || ''}\n${previousConsultationText || ''}`;

    if (isLgbtTpl) {
      const exSmokerLgbt = combinedEvidence.match(/\b(?:ex-?tabagista|ex-?fumante|parou\s+de\s+fumar(?:\s+h[áa]\s+[^.,;\n)]+)?|cessou\s+(?:o\s+)?tabagismo(?:\s+h[áa]\s+[^.,;\n)]+)?)\b/i);
      const passiveLgbt = combinedEvidence.match(/\b(?:tabagist[ao]\s+passiv[oa]|fumante\s+passiv[oa])\b/i);
      const deniesSmkLgbt = combinedEvidence.match(/\b(?:nega\s+tabagismo|n[ãa]o\s+fuma|nunca\s+fumou|sem\s+tabagismo|tabagismo\s*:\s*nega)\b/i);
      const activeSmkLgbt = combinedEvidence.match(/\b(?:tabagista\s+ativ[oa]|fuma\s+(?:cerca\s+de\s+)?\d+\s*(?:cigarros|ma[çc]os|carteiras))\b/i);
      if (/^Tabagismo\s*:\s*$/im.test(headerPart)) {
        const val = exSmokerLgbt ? 'Ex-tabagista' : (passiveLgbt ? 'Tabagista passivo(a)' : ((activeSmkLgbt && !deniesSmkLgbt) ? 'Sim' : (deniesSmkLgbt ? 'Nega' : '')));
        if (val) headerPart = headerPart.replace(/^Tabagismo\s*:\s*$/im, `Tabagismo: ${val}`);
      }
      if (/^Tabagismo\s*:/im.test(headerPart)) {
        headerPart = headerPart.replace(/^#\s*(?:Tabagist[ao]\b[^\n]*|Ex-?tabagista[^\n]*|Nega\s+tabagismo[^\n]*)\n?/gim, '');
      }
      const posAlergLgbt = combinedEvidence.match(/\b(?:alergia\s+(?:medicamentosa\s+)?a|al[ée]rgic[oa]\s+a)\s+([A-Za-zÀ-ÿ0-9\s,/-]{3,45}?)(?:\.|;|\n|,?\s+nega\b|$)/i);
      const deniesAlergLgbt = combinedEvidence.match(/\b(?:nega\s+alergia[s]?(?:\s+medicamentosas|\s+conhecidas)?|sem\s+alergia[s]?(?:\s+conhecidas)?|alergias?\s*:\s*nega)\b/i);
      if (/^Alergias?\s*:\s*$/im.test(headerPart)) {
        const val = (posAlergLgbt && !/^(?:nega|nenhuma|n[ãa]o)\b/i.test(posAlergLgbt[1].trim())) ? posAlergLgbt[1].trim() : (deniesAlergLgbt ? 'Nega' : '');
        if (val) headerPart = headerPart.replace(/^Alergias?\s*:\s*$/im, `Alergias: ${val}`);
      }
      if (/^Alergias?\s*:/im.test(headerPart)) {
        headerPart = headerPart.replace(/^#\s*(?:Alergias?\b[^\n]*|Nega\s+alergias[^\n]*)\n?/gim, '');
      }
      if (/^Medica[çc][õo]es\s+em\s+uso\s*:/im.test(headerPart)) {
        headerPart = headerPart.replace(/^#\s*MUC\s*:[^\n]*\n?/gim, '');
      }
      return headerPart.trim() ? `${headerPart.trimEnd()}\n\n${restPart.trimStart()}` : restPart;
    }

    // 1. Converte linhas "#" desestruturadas de tabagismo (ex: "# Tabagista passiva\n- Esposo tabagista", "# Ex-tabagista", "# Nega tabagismo")
    // para o formato oficial "# Tabagista: <valor>" sem perder sub-linhas como "- Esposo tabagista"
    let extractedTabagismoFromHeader = '';
    headerPart = headerPart.replace(/^#\s*Tabagist([ao])\s+passiv([oa])\s*\n\s*-\s*([^\n]+)$/gim, (_, g1, g2, extra) => {
      const val = `Tabagista passiv${g2} (${extra.trim()})`;
      extractedTabagismoFromHeader = val;
      return `# Tabagista: ${val}`;
    });
    headerPart = headerPart.replace(/^#\s*Tabagist([ao])\s+passiv([oa])(?:\s*[:\-–]\s*([^\n]+))?\s*$/gim, (_, g1, g2, extra) => {
      const val = extra ? `Tabagista passiv${g2} (${extra.trim()})` : `Tabagista passiv${g2}`;
      extractedTabagismoFromHeader = val;
      return `# Tabagista: ${val}`;
    });
    // Se a IA escreveu "# Tabagista: Ex-tabagista..." ou "# Tabagismo: Ex-tabagista...", converte para "# Ex-tabagista..." (nunca ao lado de Tabagista/Tabagismo!)
    headerPart = headerPart.replace(/^#\s*Tabagis(?:ta|to|mo)\s*:\s*(Ex-?tabagista[^\n]*)$/gim, (_, val) => {
      const cleanedVal = val.replace(/^Ex-?tabagista\s*:\s*/i, 'Ex-tabagista ').trim();
      extractedTabagismoFromHeader = cleanedVal;
      return `# ${cleanedVal}`;
    });
    headerPart = headerPart.replace(/^#\s*(Ex-?tabagista[^\n]*)$/gim, (_, val) => {
      const cleanedVal = val.replace(/^Ex-?tabagista\s*:\s*/i, 'Ex-tabagista ').trim();
      extractedTabagismoFromHeader = cleanedVal;
      return `# ${cleanedVal}`;
    });
    headerPart = headerPart.replace(/^#\s*Tabagismo\s*:\s*(.+)$/gim, (_, val) => {
      const v = val.trim();
      if (/^ex-?tabagista/i.test(v)) return `# ${v.replace(/^ex-?tabagista/i, 'Ex-tabagista')}`;
      return `# Tabagista: ${v}`;
    });
    headerPart = headerPart.replace(/^#\s*Nega\s+tabagismo(?:\s*(?:\/|e)\s*etilismo)?\s*$/gim, (full) => {
      extractedTabagismoFromHeader = 'Nega';
      if (/etilismo/i.test(full) && !/#\s*(?:Nega\s+etilismo|Etilismo)/i.test(headerPart)) {
        return `# Nega etilismo\n# Tabagista: Nega`;
      }
      return `# Tabagista: Nega`;
    });

    // Colapsa "# Ex-tabagista\n- Ex-tabagista (cessou há 17 anos)" ou "- cessou há..." em uma única linha limpa
    headerPart = headerPart.replace(/^#\s*Ex-?tabagista\s*\n\s*-\s*(?:Ex-?tabagista\s*[:\-–]?\s*)?([^\n]+)$/gim, (_, detail) => {
      const cleanDetail = detail.trim().replace(/^\(|\)$/g, '').trim();
      return cleanDetail ? `# Ex-tabagista (${cleanDetail})` : '# Ex-tabagista';
    });

    // Se já existe "# Ex-tabagista", remove QUALQUER outra linha "# Tabagista:" / "# Tabagismo:" e desduplica "# Ex-tabagista" repetido!
    if (/^#\s*Ex-?tabagista\b/im.test(headerPart)) {
      headerPart = headerPart.replace(/^#\s*Tabagis(?:ta|to|mo)\s*:.*\n?/gim, '');
      let keptEx = false;
      headerPart = headerPart.replace(/^#\s*Ex-?tabagista[^\n]*\n?/gim, (full) => {
        if (!keptEx) {
          keptEx = true;
          return full;
        }
        return '';
      });
    }

    // Se havia tanto uma linha "# Tabagista:" vazia quanto uma preenchida, remove duplicadas
    const tabMatches = headerPart.match(/^#\s*Tabagis(?:ta|to|mo)\s*:.*$/gim) || [];
    if (tabMatches.length > 1) {
      let keptFilled = false;
      headerPart = headerPart.replace(/^#\s*Tabagis(?:ta|to|mo)\s*:\s*(.*)\n?/gim, (full, val) => {
        if (val && val.trim()) {
          if (!keptFilled) {
            keptFilled = true;
            return full;
          }
          return '';
        }
        return '';
      });
    }

    // Se "# Tabagista: Tabagista passiva" tem logo abaixo "- Esposo tabagista", incorpora ou preserva
    headerPart = headerPart.replace(/^(#\s*Tabagist[ao]\s*:\s*Tabagist[ao]\s+passiv[oa])\s*\n\s*-\s*([^\n]+)$/gim, '$1 ($2)');

    // 2. Converte linhas "#" desestruturadas de alergias (ex: "# Nega alergias", "# Sem alergias medicamentosas")
    headerPart = headerPart.replace(/^#\s*(?:Nega\s+alergias?(?:\s+medicamentosas)?|Sem\s+alergias?(?:\s+conhecidas)?)\s*$/gim, '# Alergias: Nega');
    const alergMatches = headerPart.match(/^#\s*Alergias?\s*:.*$/gim) || [];
    if (alergMatches.length > 1) {
      let keptFilled = false;
      headerPart = headerPart.replace(/^#\s*Alergias?\s*:\s*(.*)\n?/gim, (full, val) => {
        if (val && val.trim()) {
          if (!keptFilled) {
            keptFilled = true;
            return full;
          }
          return '';
        }
        return '';
      });
    }

    // 3. Inspeção determinística do SUBJETIVO + Transcrição Literal + Evolução Anterior para preencher ou corrigir Tabagismo (ex: Ex-tabagista!) e Alergias
    if (!skipSmokingHash) {
      const exSmokerMatch = combinedEvidence.match(/\b(?:ex-?tabagista|ex-?fumante|parou\s+de\s+fumar(?:\s+h[áa]\s+[^.,;\n)]+)?|cessou\s+(?:o\s+)?tabagismo(?:\s+h[áa]\s+[^.,;\n)]+)?|abst[êe]mi[oa]\s+do\s+tabaco(?:\s+h[áa]\s+[^.,;\n)]+)?|fumou\s+por\s+[^.,;\n]+\s+e\s+parou(?:\s+h[áa]\s+[^.,;\n)]+)?)\b/i);
      const passiveSmokerMatch = combinedEvidence.match(/\b(?:tabagist[ao]\s+passiv[oa]|fumante\s+passiv[oa]|espos[oa]\s+tabagista|esposo\s+fuma|marido\s+fuma)\b/i);
      const deniesSmokingMatch = combinedEvidence.match(/\b(?:nega\s+tabagismo|n[ãa]o\s+fuma|nunca\s+fumou|sem\s+tabagismo|tabagist[ao]\s*:\s*nega)\b/i);
      const activeSmokerMatch = combinedEvidence.match(/\b(?:tabagista\s+ativ[oa]|fuma\s+(?:cerca\s+de\s+)?\d+\s*(?:cigarros|ma[çc]os|carteiras)|h[áa]bito\s+de\s+fumar|tabagista\s+h[áa]\s+\d+)\b/i);

      const currentTabMatch = headerPart.match(/^#\s*Tabagist[ao]\s*:\s*(.*)$/im);
      const currentTabVal = currentTabMatch ? currentTabMatch[1].trim() : '';

      // Se o paciente é EX-TABAGISTA (parou de fumar), usa linha própria "# Ex-tabagista..." e NUNCA coloca dentro de "# Tabagista:" / "# Tabagismo:"!
      const hasExTabagistaHeader = /^#\s*Ex-?tabagista\b/im.test(headerPart);
      if (exSmokerMatch && !hasExTabagistaHeader && (!currentTabVal || /^(?:sim|ativ[oa]|tabagista|nega)$/i.test(currentTabVal))) {
        const rawEx = exSmokerMatch[0].trim();
        const formattedEx = /^ex-?tabagista/i.test(rawEx)
          ? rawEx.replace(/^ex-?tabagista/i, 'Ex-tabagista')
          : `Ex-tabagista (${rawEx})`;
        if (currentTabMatch) {
          headerPart = headerPart.replace(/^#\s*Tabagis(?:ta|to|mo)\s*:\s*.*$/im, `# ${formattedEx}`);
        } else {
          headerPart = `${headerPart.trimEnd()}\n# ${formattedEx}\n`;
        }
        headerPart = headerPart.replace(/^#\s*Tabagis(?:ta|to|mo)\s*:.*\n?/gim, '');
      } else if (!currentTabVal && !hasExTabagistaHeader) {
        let inferredTab = '';
        if (extractedTabagismoFromHeader) {
          inferredTab = extractedTabagismoFromHeader;
        } else if (passiveSmokerMatch) {
          inferredTab = patientSex === 'M' ? 'Tabagista passivo' : (patientSex === 'F' ? 'Tabagista passiva' : 'Tabagista passivo(a)');
        } else if (activeSmokerMatch && !deniesSmokingMatch) {
          inferredTab = 'Sim';
        } else if (deniesSmokingMatch) {
          inferredTab = 'Nega';
        }
        if (inferredTab) {
          if (currentTabMatch) {
            headerPart = headerPart.replace(/^#\s*Tabagist[ao]\s*:\s*$/im, `# Tabagista: ${inferredTab}`);
          } else {
            headerPart = `${headerPart.trimEnd()}\n# Tabagista: ${inferredTab}\n`;
          }
        }
      }
    }

    // 4. Verifica se "# Alergias:" está em branco e preenche se constar no Subjetivo, Áudio ou Evolução Anterior
    const currentAlergMatch = headerPart.match(/^#\s*Alergias?\s*:\s*(.*)$/im);
    const currentAlergVal = currentAlergMatch ? currentAlergMatch[1].trim() : '';
    if (!currentAlergVal) {
      const posAlergMatch = combinedEvidence.match(/\b(?:alergia\s+(?:medicamentosa\s+)?a|al[ée]rgic[oa]\s+a)\s+([A-Za-zÀ-ÿ0-9\s,/-]{3,45}?)(?:\.|;|\n|,?\s+nega\b|$)/i);
      const deniesAlergMatch = combinedEvidence.match(/\b(?:nega\s+alergia[s]?(?:\s+medicamentosas|\s+conhecidas)?|sem\s+alergia[s]?(?:\s+conhecidas)?|n[ãa]o\s+tem\s+alergia[s]?|alergias?\s*:\s*nega)\b/i);
      let inferredAlerg = '';
      if (posAlergMatch && !/^(?:nega|nenhuma|n[ãa]o)\b/i.test(posAlergMatch[1].trim())) {
        inferredAlerg = posAlergMatch[1].trim();
      } else if (deniesAlergMatch) {
        inferredAlerg = 'Nega';
      }
      if (inferredAlerg) {
        if (currentAlergMatch) {
          headerPart = headerPart.replace(/^#\s*Alergias?\s*:\s*$/im, `# Alergias: ${inferredAlerg}`);
        } else {
          headerPart = `${headerPart.trimEnd()}\n# Alergias: ${inferredAlerg}\n`;
        }
      }
    }

    if (headerPart.trim() && !restPart.startsWith('\n')) {
      return `${headerPart.trimEnd()}\n\n${restPart.trimStart()}`;
    }
    return `${headerPart}${restPart}`;
  }

  // Garante deterministicamente via código que NENHUMA condição de saúde anterior ("#"), NENHUMA sub-linha ("- "),
  // NENHUMA informação de Ecografia na IG, NENHUM exame anterior e NENHUMA formatação de Vacinas/Sorologias/Paridade sejam perdidos!
  function enforcePreviousHeaderAndExams(evolutionText, previousConsultationText, templateId, soapSubtypeHeader, patientAge = '', patientSex = '', rawTranscript = '', vdVisitDate = '', quickNotes = '', zScoreSummary = '', hasAttachedExams = false, preTranscribedExamsText = '', isPosteriorFlag = false, posteriorDateStrExplicit = '', posteriorTimeStrExplicit = '') {
    let text = String(evolutionText || '');
    if (!text || /Áudio sem conteúdo de consulta médica/i.test(text)) return text;

    // 0. Detecta se o médico declarou "registro posterior de atendimento" (no botão, no áudio ou nas Anotações Rápidas)
    // Nunca aciona por datas de outros atendimentos/consultas citados pelo paciente ("estive no posto 26/11", "nutri dia 14/12")!
    const modelAlreadyMarkedPosterior = /REGISTRO\s+POSTERIOR/i.test(text.slice(0, 300));
    // Considera SOMENTE falas do médico (descarta linhas do paciente/acompanhante) + Anotações Rápidas
    const doctorOnlyTranscript = String(rawTranscript || '')
      .split('\n')
      .filter(l => !/^\s*\[(?:PACIENTE|ACOMPANHANTE)\]/i.test(l))
      .join('\n');
    const combinedPosteriorSourceRaw = `${doctorOnlyTranscript}\n${quickNotes || ''}`;
    const combinedPosteriorNorm = combinedPosteriorSourceRaw
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

    // BLINDAGEM: só aciona pelo pedido LITERAL do médico ("registro posterior", "registro tardio/retroativo", "evolução posterior/retroativa").
    // Frases vagas ("atendimento posterior", "consulta foi dia 12", "atendi ontem") NÃO acionam mais.
    const spokenPosteriorMatch = /\b(?:registro[\s,]+(?:(?:de|do)\s+atendimento\s+|(?:de|da)\s+consulta\s+)?(?:posterior|tardio|retroativo)|evolucao\s+(?:posterior|tardia|retroativa))\b/i.test(combinedPosteriorNorm);

    let extractedSpokenDate = '';
    const numericPosteriorDateMatch = combinedPosteriorNorm.match(/(?:registro(?:\s+de|\s+do)?\s+(?:atendimento\s+)?posterior(?:\s+(?:d[eo]\s+(?:atendimento|consulta)))?|evolucao\s+(?:posterior|tardia|retroativa)|registro\s+(?:tardio|retroativo)|(?:este|esse)\s+atendimento\s+(?:foi\s+)?(?:realizad[oa]\s+)?|(?:esta|essa)\s+consulta\s+(?:foi\s+)?(?:realizada\s+)?|(?:atendi\s+(?:esse|este|essa|esta|o|a)\s+paciente|realizei\s+(?:esse|este)\s+atendimento)\s*)\s*(?:d[eo]\s+dia|em|no\s+dia|na\s+data\s+de|de|do)?\s*(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i);
    if (numericPosteriorDateMatch && numericPosteriorDateMatch[1]) {
      extractedSpokenDate = numericPosteriorDateMatch[1].trim();
    } else {
      const PT_MONTHS = {
        janeiro: '01', fevereiro: '02', marco: '03', abril: '04', maio: '05', junho: '06',
        julho: '07', agosto: '08', setembro: '09', outubro: '10', novembro: '11', dezembro: '12'
      };
      const spokenMonthMatch = combinedPosteriorNorm.match(/(?:registro(?:\s+de|\s+do)?\s+(?:atendimento\s+)?posterior(?:\s+(?:d[eo]\s+(?:atendimento|consulta)))?|evolucao\s+(?:posterior|tardia|retroativa)|(?:este|esse)\s+atendimento(?:\s+(?:foi\s+)?realizad[oa])?|(?:esta|essa)\s+consulta(?:\s+(?:foi\s+)?realizada)?|(?:atendi\s+(?:esse|este|essa|esta|o|a)\s+paciente|realizei\s+(?:esse|este)\s+atendimento))\b[^\n.]{0,45}?\b(?:dia\s+)?(\d{1,2})\s+de\s+(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)(?:\s+de\s+(\d{4}))?/i);
      if (spokenMonthMatch) {
        const dPad = spokenMonthMatch[1].padStart(2, '0');
        const mPad = PT_MONTHS[spokenMonthMatch[2].toLowerCase()] || '';
        const yPart = spokenMonthMatch[3] ? `/${spokenMonthMatch[3]}` : '';
        if (mPad) extractedSpokenDate = `${dPad}/${mPad}${yPart}`;
      }
    }

    const posteriorExplicitOn = isPosteriorFlag === true;
    const posteriorExplicitOff = isPosteriorFlag === 'off';
    const isPosteriorRecord = (templateId === 'visita_domiciliar')
      ? Boolean(posteriorExplicitOn || modelAlreadyMarkedPosterior || spokenPosteriorMatch)
      : Boolean(posteriorExplicitOn || (!posteriorExplicitOff && spokenPosteriorMatch));
    const posteriorDateStr = String(posteriorDateStrExplicit || '').trim() || (spokenPosteriorMatch ? extractedSpokenDate : '') || '';
    let extractedSpokenTime = '';
    if (spokenPosteriorMatch) {
      const spokenTimeMatch = combinedPosteriorNorm.match(/\b(?:registro(?:\s+de|\s+do)?\s+(?:atendimento\s+)?posterior|atendi[^\n.]{0,30}|realizado[^\n.]{0,20})[^\n.]{0,40}?\bas\s*(\d{1,2})\s*(?::|h)\s*(\d{2})?\b/i);
      if (spokenTimeMatch) {
        extractedSpokenTime = `${spokenTimeMatch[1].padStart(2, '0')}:${(spokenTimeMatch[2] || '00').padStart(2, '0')}`;
      }
    }
    const posteriorTimeStr = String(posteriorTimeStrExplicit || '').trim() || extractedSpokenTime || '';

    const applyPosteriorHeaderIfNeeded = (txt) => {
      if (templateId === 'visita_domiciliar') {
        // VD já nasce com "- REGISTRO POSTERIOR" no modelo; só normaliza quando aplicável
        return isPosteriorRecord ? applyPosteriorHeaderToEvolution(txt, true, posteriorDateStr, posteriorTimeStr) : txt;
      }
      // Demais modelos: remove qualquer tag inventada pela IA e só recoloca se o médico pediu
      return applyPosteriorHeaderToEvolution(txt, isPosteriorRecord, posteriorDateStr, posteriorTimeStr);
    };

    // No modo Ditado Livre (Termos Técnicos), preserva o texto médico livre sem impor cabeçalho SOAP e respeita Registro Posterior
    if (templateId === 'ditado_tecnico') {
      text = text.replace(/^\s*##\s*(?:MODELO\s+SOAP|DEMANDA\s+ESPONT[ÂA]NEA|CONSULTA\s+GERAL)\s*##\s*\n*/i, '');
      return applyPosteriorHeaderIfNeeded(text.trim());
    }

    // 1. Garante o cabeçalho da modalidade na Consulta Geral (SOAP):
    // ## CONSULTA AGENDADA - 0800 ## | ## RETORNO MÉDICO ## | ## DEMANDA ESPONTÂNEA ## | Sem ##
    if (templateId === 'geral') {
      if (soapSubtypeHeader) {
        if (/^\s*##\s*[^\n#]+##\s*\n*/i.test(text)) {
          text = text.replace(/^\s*##\s*[^\n#]+##\s*\n*/i, soapSubtypeHeader + '\n\n');
        } else {
          text = `${soapSubtypeHeader}\n\n${text.trimStart()}`;
        }
      } else if (soapSubtypeHeader === '') {
        // Se escolheu "Sem título ## (Nenhum)", remove QUALQUER cabeçalho "## ... ##" inventado no topo (como "## MODELO SOAP ##", "## CONSULTA DE SEGUIMENTO ##", etc.)
        text = text.replace(/^\s*##\s*[^\n#]+##\s*\n*/i, '');
      }
    }

    // 1.05 Se for VISITA DOMICILIAR (VD):
    // - Nunca assume a data da transcrição como data da VD a menos que `vdVisitDate` tenha sido preenchida ou falada no áudio/notas!
    // - Limpa "(Vínculo: )" vazio no cabeçalho da VD.
    if (templateId === 'visita_domiciliar' || /##\s*VISITA DOMICILIAR/i.test(text)) {
      if (vdVisitDate) {
        const vdHeaderWithDate = `## VISITA DOMICILIAR - DATA: ${vdVisitDate} ##`;
        if (/^\s*##\s*VISITA DOMICILIAR[^\n#]*##/im.test(text)) {
          text = text.replace(/^\s*##\s*VISITA DOMICILIAR[^\n#]*##/im, vdHeaderWithDate);
        } else {
          text = `${vdHeaderWithDate}\n\n${text.trimStart()}`;
        }
      } else {
        // Verifica se a IA inventou a data de hoje no título sem ter sido informada
        const headerDateMatch = text.match(/^\s*##\s*VISITA DOMICILIAR\s*-\s*DATA:\s*(\d{2}\/\d{2}\/\d{2,4}|\[[^\]]*\]|)\s*##/im);
        if (headerDateMatch) {
          const citedDate = (headerDateMatch[1] || '').trim();
          const combinedInputSource = `${rawTranscript || ''}\n${quickNotes || ''}`;
          const wasDateExplicitlyMentioned = citedDate
            && !citedDate.startsWith('[')
            && combinedInputSource.includes(citedDate);
          if (!wasDateExplicitlyMentioned) {
            text = text.replace(/^\s*##\s*VISITA DOMICILIAR[^\n#]*##/im, '## VISITA DOMICILIAR - REGISTRO POSTERIOR ##');
          }
        } else if (!/^\s*##\s*VISITA DOMICILIAR/im.test(text)) {
          text = `## VISITA DOMICILIAR - REGISTRO POSTERIOR ##\n\n${text.trimStart()}`;
        }
      }
      // Remove "(Vínculo: )" vazio ou "(Vínculo: não informado)"
      text = text.replace(/\s*\(\s*V[íi]nculo\s*:\s*(?:n[ãa]o\s+informado|n[ãa]o\s+especificado|-|)\s*\)/gi, '');

      // Remove do cabeçalho "#" as linhas "# Equipe presente na VD:" e "# Familiar / Cuidador(a) presente na visita:"
      // e, se tiverem conteúdo preenchido, move para o início do SUBJETIVO!
      const vdHeaderPresenceNotes = [];
      text = text.replace(/^#\s*(?:Equipe\s+presente\s+na\s+VD|Familiar\s*\/\s*Cuidador(?:\(a\))?\s+presente\s+na\s+visita)\s*:\s*([^\n]*)\n?/gim, (_, val) => {
        const cleaned = (val || '')
          .replace(/Enfermeir[oa](?:\(a\))?\s*:\s*(?=\||$)/gi, '')
          .replace(/ACS\s*:\s*$/gi, '')
          .replace(/^\s*\|\s*|\s*\|\s*$/g, '')
          .trim();
        if (cleaned && !/^(?:n[ãa]o\s+informad[oa]|-|nenhum)$/i.test(cleaned)) {
          vdHeaderPresenceNotes.push(cleaned);
        }
        return '';
      });
      if (vdHeaderPresenceNotes.length > 0 && /\n\s*SUBJETIVO\b/i.test(text)) {
        const presenceSentence = `Presença na visita: ${vdHeaderPresenceNotes.join(' | ')}.`;
        text = text.replace(/(\n\s*SUBJETIVO\s*\n+)/i, `$1${presenceSentence}\n`);
      }
      // Remove linhas vazias ou placeholders dentro de >> PENDÊNCIAS; se não sobrar nenhuma pendência real, omite o bloco
      const vdPendMatch = text.match(/(\n*>>\s*PEND[ÊE]NCIAS[^\n]*\n)([\s\S]*)$/i);
      if (vdPendMatch) {
        const keptPendLines = (vdPendMatch[2] || '')
          .split('\n')
          .map(l => l.trim())
          .filter(l => {
            if (!l || l === '-') return false;
            const colonIdx = l.indexOf(':');
            if (colonIdx >= 0) {
              const afterColon = l.slice(colonIdx + 1).trim();
              if (!afterColon || /^(?:-|nenhum[ao]?|n[ãa]o\s+h[áa]|sem\s+pend[êe]ncias?|n\/a)\.?$/i.test(afterColon)) {
                return false;
              }
            }
            return !/^(?:nenhum[ao]?\s+pend[êe]ncia|sem\s+pend[êe]ncias?|n[ãa]o\s+h[áa]\s+pend[êe]ncias?)\.?$/i.test(l);
          });
        if (keptPendLines.length > 0) {
          text = text.replace(vdPendMatch[0], `\n\n>> PENDÊNCIAS PARA REALIZAR NO POSTO (UBS) PÓS-VISITA:\n${keptPendLines.join('\n')}`);
        } else {
          text = text.slice(0, vdPendMatch.index).trimEnd();
        }
      }
    }

    // 1.1 Se for DISCUSSÃO COM TELESSAÚDE, garante que mantenha EXCLUSIVAMENTE a CONDUTA:
    if (templateId === 'telessaude' || /DISCUSSÃO COM TELESSAÚDE/i.test(text)) {
      const condutaMatch = text.match(/(?:^|\n)(?:\d+\.\s*)?CONDUTA\s*([\s\S]*)$/i);
      let condBody = condutaMatch
        ? condutaMatch[1].trim()
        : text.replace(/^\s*##\s*DISCUSS[ÃA]O\s+COM\s+TELESSA[ÚU]DE[^\n#]*##\s*\n*/im, '').replace(/^\s*#[^\n]*\n?/gm, '').trim();
      condBody = condBody
        .replace(/^(?:Oriento\s+condutas\s+n[ãa]o\s+farmacol[óo]gicas\s+e\s+medidas\s+de\s+suporte|Prescrevo\s+medica[çc][õo]es\s+alinhadas|Encaminho\s+conforme\s+pactua[çc][ãa]o\s+com\s+a\s+teleconsultoria)\s*:\s*$/gim, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      text = `## DISCUSSÃO COM TELESSAÚDE (TELECONSULTORIA) ##\n\nCONDUTA\n${condBody}`;
      return applyPosteriorHeaderIfNeeded(text);
    }

    // 1.2 Se for INTERCONSULTA COM A ENFERMAGEM (VERSÃO RESUMIDA), remove qualquer cabeçalho "#", MUC, Alergias e subdivisões SOAP:
    if (templateId === 'interconsulta' && soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader)) {
      text = text
        .replace(/^\s*##\s*INTERCONSULTA[^\n#]*##\s*\n*/im, '')
        .replace(/^\s*#[^\n]*\n?/gm, '')
        .replace(/^\s*(?:\d+\.\s*)?(?:SUBJETIVO|OBJETIVO(?:\s*\(EXAME FÍSICO\))?|EXAMES COMPLEMENTARES|AVALIAÇÃO|CONDUTA|PLANO)\s*:?\s*$/gim, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      return applyPosteriorHeaderIfNeeded(`## INTERCONSULTA COM A ENFERMAGEM ##\n\n${text}`);
    }

    // 1.3 Se for modelo LGBTQIAP+ (1ª Consulta ou Seguimento), remove qualquer numeração ("1.", "2.", ..., "10.") dos títulos de seção,
    // mesmo que a IA tenha herdado numeração de uma evolução anterior antiga
    if (templateId === 'lgbt_primeira' || templateId === 'lgbt_seguimento' || /ATENDIMENTO\s+DA\s+PESSOA\s+(?:LGBTQIAP\+|TRANS)/i.test(text)) {
      text = stripLgbtSectionNumbers(text);
    }

    // 2. Padroniza a paridade obstétrica para o formato compacto "# G01PV0PC0A0" (sem espaços entre G, PV, PC, A)
    text = text.replace(/^#\s*G\s*0*(\d+)\s*P?\s*V?\s*0*(\d+)\s*P?\s*C\s*0*(\d+)\s*A\s*0*(\d+)\b/gim, (_, g, pv, pc, a) => {
      const gPad = String(parseInt(g, 10)).padStart(2, '0');
      return `# G${gPad}PV${parseInt(pv, 10)}PC${parseInt(pc, 10)}A${parseInt(a, 10)}`;
    });
    // Caso a IA tenha escrito "# G1 P0 V0 PC0 A0" (com P e V separados)
    text = text.replace(/^#\s*G\s*0*(\d+)\s+P\s*0*(\d+)\s+V\s*0*(\d+)\s+PC\s*0*(\d+)\s+A\s*0*(\d+)\b/gim, (_, g, p, v, pc, a) => {
      const gPad = String(parseInt(g, 10)).padStart(2, '0');
      const pvVal = Math.max(parseInt(p, 10) || 0, parseInt(v, 10) || 0);
      return `# G${gPad}PV${pvVal}PC${parseInt(pc, 10)}A${parseInt(a, 10)}`;
    });

    // 3. Padroniza "# IG POR ECO COM X SEM E Y DIAS EM DD/MM/AAAA: 33 sem e 0 dias..." e remove rascunho vazio "# IG POR ECO COM SEM EM"
    text = text.replace(/^#\s*IG\s+(?:POR\s+ECO\s+COM\s+SEM(?:\s+E\s+DIAS)?\s+EM\s*)$/gim, '').replace(/\n{3,}/g, '\n\n');
    text = text.replace(/^#\s*IG\s+(?:(\d+\+\d+)\s+)?(POR\s+ECO\s+COM\s+[^\n:]+?)(?:\s*(?::|->)\s*(\d+)\s*sem(?:anas?)?(?:\s*e\s*(\d+)\s*d(?:ias?)?)?[^\n]*)?$/gim, (full, igPrefix, porEcoPart, wAfter, dAfter) => {
      if (igPrefix) {
        return `# IG ${igPrefix} ${porEcoPart.trim()}`;
      }
      if (wAfter !== undefined) {
        const dNum = dAfter !== undefined ? parseInt(dAfter, 10) : 0;
        return `# IG ${parseInt(wAfter, 10)}+${dNum} ${porEcoPart.trim()}`;
      }
      return full;
    });

    // 4. Desagrupa "# VACINAS: DT: 15/10/2026 | DTPA: Pendente | ..." em linhas individuais "- Vacina: status"
    text = text.replace(/^#\s*VACINAS:[ \t]*([^\n]+)$/gim, (full, inlineContent) => {
      const trimmed = inlineContent.trim();
      if (!trimmed) return '# VACINAS:';
      if (trimmed.includes('|')) {
        const items = trimmed.split('|').map(s => s.trim()).filter(Boolean);
        return '# VACINAS:\n' + items.map(it => (it.startsWith('-') ? it : `- ${it}`)).join('\n');
      }
      // Se separou várias vacinas por vírgula na mesma linha (ex.: "Hep B, DT, Influenza, COVID, VSR (01/10/26), DTPA (04/08/26)")
      if (/,/.test(trimmed) && /(?:DT|DTPA|VSR|Hep|Influenza|COVID)/i.test(trimmed)) {
        const items = trimmed.split(/\s*,\s*/).map(s => s.trim()).filter(Boolean);
        if (items.length >= 2) {
          return '# VACINAS:\n' + items.map(it => (it.startsWith('-') ? it : `- ${it}`)).join('\n');
        }
      }
      return `# VACINAS:\n- ${trimmed.replace(/^-\s*/, '')}`;
    });

    // 5. Desagrupa "# SOROLOGIAS: 29/08/2026: TR HIV NR | ... | 27/10/2026: HTLV..." em uma linha "- DD/MM/AAAA: ..." por data
    text = text.replace(/^#\s*SOROLOGIAS:[ \t]*([^\n]+)$/gim, (full, inlineContent) => {
      const trimmed = inlineContent.trim();
      if (!trimmed) return '# SOROLOGIAS:';
      // Quebra sempre que houver "| DD/MM/AAAA:" (nova data de sorologia na mesma linha)
      const splitByDate = trimmed.replace(/\s*\|\s*(?=\d{2}\/\d{2}\/\d{2,4}\s*:)/g, '\n');
      const dateLines = splitByDate.split('\n').map(s => s.trim()).filter(Boolean);
      return '# SOROLOGIAS:\n' + dateLines.map(dl => (dl.startsWith('-') ? dl : `- ${dl.replace(/^-\s*/, '')}`)).join('\n');
    });

    // 5.5 Garantia determinística do cabeçalho na Puericultura (nunca começar direto em SUBJETIVO sem título "##" nem bloco "#" e nunca deixar "[IDADE EM MESES E DIAS]" literal)
    if (templateId === 'puericultura' && /(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i.test(text)) {
      let pueriHeaderAge = '';
      let pueriIcSuffix = '';
      if (zScoreSummary) {
        const zAgeMatch = zScoreSummary.match(/^Idade da crian[çc]a:\s*([^\n(]+)/im);
        const zIcMatch = zScoreSummary.match(/Idade Corrigida(?:\s+OMS)?(?:\s*\([^)]*\))?\s*:\s*([^|\n—]+)/im);
        if (zAgeMatch) pueriHeaderAge = zAgeMatch[1].trim();
        if (zIcMatch) pueriIcSuffix = ` - IDADE CORRIGIDA: ${zIcMatch[1].trim()}`;
      }
      if (!pueriHeaderAge && patientAge) {
        pueriHeaderAge = String(patientAge).trim();
      }
      if (!pueriHeaderAge) {
        const objAgeMatch = text.match(/(?:^|\n)Idade(?:\s+cronol[óo]gica)?\s*:\s*([^\n.;]+)/im)
          || `${rawTranscript || ''}\n${quickNotes || ''}`.match(/\b(?:tem|com|idade(?:\s+de)?)\s+(\d{1,2}\s*(?:mes(?:es)?(?:\s+e\s+\d{1,2}\s*d(?:ias?)?)?|anos?(?:\s+e\s+\d{1,2}\s*mes(?:es)?)?|dias?))\b/i);
        if (objAgeMatch) pueriHeaderAge = objAgeMatch[1].trim();
      }
      const expectedPueriTitle = pueriHeaderAge
        ? `## CONSULTA DE PUERICULTURA - ${pueriHeaderAge.toUpperCase()}${pueriIcSuffix.toUpperCase()} ##`
        : '## CONSULTA DE PUERICULTURA ##';

      if (!/^\s*##\s*CONSULTA DE PUERICULTURA\b[^\n]*##/im.test(text) || /\[[^\]]*IDADE[^\]]*\]/i.test(text.slice(0, 160))) {
        if (/^\s*##\s*[^\n#]+##/i.test(text)) {
          text = text.replace(/^\s*##\s*[^\n#]+##/i, expectedPueriTitle);
        } else {
          text = `${expectedPueriTitle}\n\n${text.trimStart()}`;
        }
      }

      const pueriSubjSplit = text.match(/^([\s\S]*?)((?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b[\s\S]*)$/i);
      if (pueriSubjSplit) {
        let hdrBeforeSubj = pueriSubjSplit[1];
        const missingPueriFields = [];
        if (!/^#\s*MUC\s*:/im.test(hdrBeforeSubj)) missingPueriFields.push('# MUC:');
        if (!/^#\s*Alergias?\s*:/im.test(hdrBeforeSubj)) missingPueriFields.push('# Alergias:');
        if (!/^#\s*Vacinas?\s*:/im.test(hdrBeforeSubj)) missingPueriFields.push('# Vacinas:');
        if (missingPueriFields.length > 0) {
          hdrBeforeSubj = `${hdrBeforeSubj.trimEnd()}\n${missingPueriFields.join('\n')}`;
          text = `${hdrBeforeSubj.trimEnd()}\n\n${pueriSubjSplit[2].trimStart()}`;
        }
      }
    }

    // 5.6 Garantia determinística dos campos "#" estruturais nos demais modelos com cabeçalho "#"
    const ensureHeaderFieldBeforeSubj = (fieldRe, lineToAdd) => {
      const mSubj = text.match(/^([\s\S]*?)((?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b[\s\S]*)$/i);
      if (!mSubj) return;
      if (!fieldRe.test(mSubj[1])) {
        text = `${mSubj[1].trimEnd()}\n${lineToAdd}\n\n${mSubj[2].trimStart()}`;
      }
    };
    if (templateId === 'geral' || templateId === 'visita_domiciliar' || (templateId === 'interconsulta' && (!soapSubtypeHeader || !/resumid/i.test(soapSubtypeHeader)))) {
      ensureHeaderFieldBeforeSubj(/^#\s*MUC\s*:/im, '# MUC:');
      if (templateId !== 'interconsulta') {
        ensureHeaderFieldBeforeSubj(/^#\s*(?:Tabagist[ao]|Ex-?tabagista|Nega\s+tabagismo)\b/im, '# Tabagista:');
      }
      ensureHeaderFieldBeforeSubj(/^#\s*(?:Alergias?|Nega\s+alergias)\b/im, '# Alergias:');
    } else if (templateId === 'prenatal') {
      ensureHeaderFieldBeforeSubj(/^#\s*MUC\s*:/im, '# MUC:');
      ensureHeaderFieldBeforeSubj(/^#\s*(?:Tabagist[ao]|Ex-?tabagista|Nega\s+tabagismo)\b/im, '# Tabagista:');
      ensureHeaderFieldBeforeSubj(/^#\s*(?:Alergias?|Nega\s+alergias)\b/im, '# Alergias:');
    }

    // 6. Se houver Evolução Anterior colada, garante que NENHUMA "#" anterior, NENHUMA patologia crônica/importante da AVALIAÇÃO anterior,
    // NENHUMA sub-linha "- " e NENHUM exame anterior (no Pré-Natal) tenham sido omitidos
    const parsedPrev = (previousConsultationText && window.parsePreviousConsultationData)
      ? window.parsePreviousConsultationData(previousConsultationText)
      : null;
    const prevNonStructuralHashes = [];
    if (parsedPrev) {
      for (const line of [...(parsedPrev.headerLines || []), ...(parsedPrev.promotedFromAvaliacao || [])]) {
        const t = String(line || '').trim();
        if (!t.startsWith('#') || t === '#') continue;
        if (window.isStructuralHashLine && window.isStructuralHashLine(t)) continue;
        if (window.isAcuteHeaderCondition && window.isAcuteHeaderCondition(t)) continue;
        prevNonStructuralHashes.push(t);
      }
    }

    if (parsedPrev) {
      // 6a. Garante que se a evolução anterior tinha "# IG ... POR ECO COM ... EM DD/MM/AAAA" e a IA omitiu a parte da ECO, ela seja restaurada
      if (parsedPrev.updatedIgLine) {
        if (/^#\s*IG\b[^\n]*$/im.test(text)) {
          text = text.replace(/^#\s*IG\b[^\n]*$/im, (currentIgLine) => {
            if (!/POR\s+ECO/i.test(currentIgLine) && /POR\s+ECO/i.test(parsedPrev.updatedIgLine)) {
              return parsedPrev.updatedIgLine;
            }
            return currentIgLine;
          });
        }
      }

      // 6b. Verifica todas as condições "#" e sub-linhas ("- " ou ">> ") do cabeçalho anterior + patologias crônicas/importantes promovidas da AVALIAÇÃO anterior
      const subjSplit = text.match(/^([\s\S]*?)((?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b[\s\S]*)$/i);
      if (subjSplit) {
        let headerPart = subjSplit[1];
        const restPart = subjSplit[2];

        const normalizeCompare = (s) => s
          .toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, '');

        // Agrupa o cabeçalho anterior + patologias crônicas promovidas da AVALIAÇÃO anterior em blocos
        // (nunca re-injeta queixas agudas antigas que estavam com "#" na evolução anterior)
        const prevSourceLines = [
          ...(parsedPrev.headerLines || []),
          ...(parsedPrev.promotedFromAvaliacao || [])
        ];
        const prevBlocks = [];
        let skipPrevAcuteSubs = false;
        for (const line of prevSourceLines) {
          const t = line.trim();
          if (!t || t === '#') {
            skipPrevAcuteSubs = false;
            continue;
          }
          if (t.startsWith('#')) {
            if (window.isAcuteHeaderCondition && window.isAcuteHeaderCondition(t)) {
              skipPrevAcuteSubs = true;
              continue;
            }
            skipPrevAcuteSubs = false;
            prevBlocks.push({ main: t, subs: [] });
          } else if ((t.startsWith('-') || t.startsWith('>')) && !skipPrevAcuteSubs && prevBlocks.length > 0) {
            const formattedSub = t.startsWith('>>') ? t : t.replace(/^>\s*/, '- ');
            prevBlocks[prevBlocks.length - 1].subs.push(formattedSub);
          }
        }

        // Normaliza prefixo "# Hipótese:" (a filtragem completa de queixas agudas roda sempre na etapa 6c)
        headerPart = headerPart.replace(/^#\s*Hip[óo]tese\s*:\s*/gim, '# ');

        for (const block of prevBlocks) {
          const mainUpper = block.main.toUpperCase();
          // Campos estruturais fixos dos modelos (G/P, IG, TS, TOXO, SOROLOGIAS, VACINAS, MUC, TABAGISTA, ALERGIAS, ODONTO, HISTÓRICO DO PARTO, TRIAGEM NEONATAL, EQUIPE VD, FAMILIAR VD)
          const isStructuralKey = window.isStructuralHashLine
            ? window.isStructuralHashLine(block.main)
            : /^#\s*(?:G\d|G\s+PV|IG\b|TS\b|TOXO\b|SOROLOGIAS\b|VACINAS\b|MUC\b|TABAGIS|ALERGIA|CONSULTA\s+ODONTO|DUM\b|HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+DO\s+(?:PARTO|NASCIMENTO)|ANTECEDENTES\s+PERINATAIS|TRIAGEM\s+NEONATAL|EQUIPE\s+PRESENTE|FAMILIAR\s*\/\s*CUIDADOR|$)/i.test(mainUpper);

          if (isStructuralKey) {
            // 1) Se um campo estrutural de linha única (ex.: # Tabagista: nega, # Alergias: dipirona, # TS: O positivo) ficou em branco na evolução nova, restaura o valor anterior!
            const kvMatch = block.main.match(/^#\s*(TS|TABAGISTA|ALERGIAS?|CONSULTA\s+ODONTOLOGIA)\s*:\s*(.+)$/i);
            if (kvMatch && kvMatch[2].trim()) {
              const keyName = kvMatch[1].trim();
              const prevValTrim = kvMatch[2].trim();
              const emptyKeyRe = new RegExp(`^#[ \\t]*${keyName.replace(/\s+/g, '\\s+')}[ \\t]*:[ \\t]*$`, 'im');
              if (emptyKeyRe.test(headerPart)) {
                headerPart = headerPart.replace(emptyKeyRe, block.main);
              } else if (/^Alergias?$/i.test(keyName) && !/^(?:nega|sem|nenhuma?)\b/i.test(prevValTrim)) {
                const normTodayAlg = `${rawTranscript || ''}\n${quickNotes || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                const deniesAllergyToday = /\b(?:nega\s+alergias?|sem\s+alergias?|nao\s+tem\s+alergias?)\b/i.test(normTodayAlg);
                if (!deniesAllergyToday && /^#\s*Alergias?\s*:\s*(?:Nega|Sem\s+alergias?|Nenhuma?)\.?\s*$/im.test(headerPart)) {
                  headerPart = headerPart.replace(/^#\s*Alergias?\s*:\s*(?:Nega|Sem\s+alergias?|Nenhuma?)\.?\s*$/im, block.main);
                }
              }
            }
            const vacInlineMatch = block.main.match(/^#\s*Vacinas?\s*:\s*(\S.*)$/i);
            if (vacInlineMatch && vacInlineMatch[1].trim()) {
              const emptyVacRe = /^#\s*Vacinas?\s*:\s*(?=\n(?:#|\s*$)|$)/im;
              if (emptyVacRe.test(headerPart)) {
                headerPart = headerPart.replace(emptyVacRe, `# Vacinas:\n- ${vacInlineMatch[1].trim()}`);
              }
            }

            // 2) Se na evolução anterior havia a paridade preenchida (ex.: "# G01PV0PC0A0") e na nova ficou o esqueleto em branco "# G PV PC A", substitui pela paridade real da paciente!
            if (/^#\s*G\d/i.test(mainUpper) && /^#\s*G\s+PV\s+PC\s+A\s*$/im.test(headerPart)) {
              headerPart = headerPart.replace(/^#\s*G\s+PV\s+PC\s+A\s*$/im, block.main);
            }

            // 3) Se o campo estrutural tem sub-linhas na evolução anterior (ex.: "# G01PV0PC0A0" -> "- Gestação atual não planejada", ou "# Histórico do parto" -> "- Idade por capurro..." e "- Comprimento: ... | PC: ... | PN: ..."), garante que todas as sub-linhas preenchidas sejam mantidas na ordem original!
            if (block.subs.length > 0 && /^#\s*(?:G\d|HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO\b|NASCIMENTO\b|TRIAGEM\s+NEONATAL|VACINAS|SOROLOGIAS)/i.test(mainUpper)) {
              const keyPrefixMatch = block.main.match(/^#\s*(G\d\S*|HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO\b|NASCIMENTO\b|TRIAGEM\s+NEONATAL|VACINAS|SOROLOGIAS)/i);
              if (keyPrefixMatch) {
                const isBirthFamily = /^#\s*(?:HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO\b|NASCIMENTO\b)/i.test(mainUpper);
                const isScreeningFamily = /^#\s*TRIAGEM\s+NEONATAL\b/i.test(mainUpper);
                const histBlockInHeader = (headerPart.match(/(#\s*(?:HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO\b|NASCIMENTO\b)[^\n]*(?:\n(?![#\n])[^\n]*)*)/i) || ['', ''])[1];
                const histHasIntercurrence = /intercorr[êe]ncia(?:s)?(?:\s+neonata(?:l|is))?\s*:\s*(?!nenhuma\b|nega\b|sem\b)\S|\b(?:hipoglicemia|icter[íi]cia|fototerapia|uti\s+neonatal|reanima[çc][ãa]o|parto\s+induzido|hipertens[ãa]o\s+gestacional|diabetes\s+gestacional|sofrimento\s+fetal)\b/i.test(histBlockInHeader);
                const missingSubs = block.subs.filter(sub => {
                  const subNorm = normalizeCompare(sub);
                  if (!subNorm || normalizeCompare(headerPart).includes(subNorm)) return false;
                  if (/^-\s*Idade\s+por\s+capurro\s*:/i.test(sub) && /(?:capurro|idade\s+gestacional)[^.\n]*\d{2}\s*sem/i.test(histBlockInHeader)) return false;
                  if (/^-\s*APGAR\s*:/i.test(sub) && /\bapgar\b[^.\n]*\d/i.test(histBlockInHeader)) return false;
                  if (/^(?:-|>>?)\s*(?:Intercorr[êe]ncias?(?:\s+neonata(?:l|is))?\s*:\s*(?:Nenhuma|Sem\s+intercorr[êe]ncias|Nega)|(?:Nega|Sem)\s+intercorr[êe]ncias?(?:\s+neonata(?:l|is))?)\.?\s*$/i.test(sub) && histHasIntercurrence) return false;
                  return true;
                });
                const remainingMissingSubs = [];
                for (const sub of missingSubs) {
                  const emptyBirthMeasuresRe = /^-\s*Comprimento\s*:\s*(?:cm)?\s*\|\s*PC\s*:\s*(?:cm)?\s*\|\s*PN\s*:\s*(?:g)?(?:\s*\|\s*TS\s*:\s*)?(?:\s*\|\s*CD\s*:\s*)?\s*$/im;
                  const emptyCapurroRe = /^-\s*Idade\s+por\s+capurro\s*:\s*$/im;
                  const emptyApgarRe = /^-\s*APGAR\s*:\s*$/im;
                  if (/\b(?:comprimento|pn\s*:|pc\s*:|peso\s+ao\s+nascer)\b/i.test(sub) && /\d/.test(sub) && emptyBirthMeasuresRe.test(headerPart)) {
                    headerPart = headerPart.replace(emptyBirthMeasuresRe, sub);
                  } else if (/^-\s*Idade\s+por\s+capurro\s*:\s*\S+/i.test(sub) && emptyCapurroRe.test(headerPart)) {
                    headerPart = headerPart.replace(emptyCapurroRe, sub);
                  } else if (/^-\s*APGAR\s*:\s*\S+/i.test(sub) && emptyApgarRe.test(headerPart)) {
                    headerPart = headerPart.replace(emptyApgarRe, sub);
                  } else {
                    remainingMissingSubs.push(sub);
                  }
                }
                if (remainingMissingSubs.length > 0) {
                  const anchorBase = keyPrefixMatch[1].replace(/:\s*$/, '').trim();
                  const anchorRe = new RegExp(`^(#\\s*${anchorBase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:?[^\\n]*)$`, 'im');
                  const broadBirthAnchorRe = /^(#\s*(?:Hist[óo]rico\s+(?:do\s+parto|perinatal|neonatal)|Dados\s+(?:do\s+(?:parto|nascimento)|perinatais)|Antecedentes\s+(?:perinatais|do\s+parto)|Parto\b|Nascimento\b)[^\n]*)$/im;
                  const broadTriAnchorRe = /^(#\s*Triagem\s+neonatal\b[^\n]*)$/im;
                  if (anchorRe.test(headerPart)) {
                    headerPart = headerPart.replace(anchorRe, `$1\n${remainingMissingSubs.join('\n')}`);
                  } else if (isBirthFamily && broadBirthAnchorRe.test(headerPart)) {
                    headerPart = headerPart.replace(broadBirthAnchorRe, `$1\n${remainingMissingSubs.join('\n')}`);
                  } else if (isScreeningFamily && broadTriAnchorRe.test(headerPart)) {
                    headerPart = headerPart.replace(broadTriAnchorRe, `$1\n${remainingMissingSubs.join('\n')}`);
                  } else if (isBirthFamily && /^#\s*Triagem\s+neonatal\b/im.test(headerPart)) {
                    headerPart = headerPart.replace(/^(#\s*Triagem\s+neonatal\b)/im, `${block.main}\n${remainingMissingSubs.join('\n')}\n$1`);
                  } else if (isBirthFamily && /^#\s*Alergias?\s*:[^\n]*$/im.test(headerPart)) {
                    headerPart = headerPart.replace(/^(#\s*Alergias?\s*:[^\n]*)$/im, `$1\n${block.main}\n${remainingMissingSubs.join('\n')}`);
                  } else if (isScreeningFamily && /^(#\s*(?:Vacinas?|VACINAS)\s*:)/im.test(headerPart)) {
                    headerPart = headerPart.replace(/^(#\s*(?:Vacinas?|VACINAS)\s*:)/im, `${block.main}\n${remainingMissingSubs.join('\n')}\n$1`);
                  } else if (!isBirthFamily && !isScreeningFamily && /^#\s*MUC:/im.test(headerPart)) {
                    headerPart = headerPart.replace(/^(#\s*MUC:)/im, `${block.main}\n${remainingMissingSubs.join('\n')}\n$1`);
                  } else {
                    headerPart = `${headerPart.trimEnd()}\n${block.main}\n${remainingMissingSubs.join('\n')}\n`;
                  }
                }
              }
            }
            continue;
          }

          // É uma condição clínica/cirúrgica/hábito/diagnóstico crônico (ex.: "# Hipertensão arterial sistêmica", "# DM2", "# Hipotireoidismo", "# TAB", "# IC", "# FA", etc.)
          // Compara ESTRITAMENTE com as linhas "#" não-estruturais do cabeçalho (jamais usa substring no header inteiro, evitando que "# TAB" colida com "# Tabagista" ou "# IC" com "Medicações"!)
          const mainNorm = normalizeCompare(block.main);
          const existingConditionHashes = headerPart
            .split('\n')
            .map(l => l.trim())
            .filter(l => l.startsWith('#') && !l.startsWith('##') && !(window.isStructuralHashLine && window.isStructuralHashLine(l)));
          const matchedExistingLine = existingConditionHashes.find(existingLine =>
            (window.areMedicalConditionsEquivalent && window.areMedicalConditionsEquivalent(existingLine, block.main))
            || normalizeCompare(existingLine) === mainNorm
          );

          if (mainNorm && !matchedExistingLine) {
            const fullBlockText = [block.main, ...block.subs].join('\n');
            // Insere no local exato conforme o modelo (Pré-Natal, LGBTQIAP+, Puericultura, Visita Domiciliar, Interconsulta ou SOAP Geral)
            if (/^Medica[çc][õo]es em uso:/im.test(headerPart)) {
              // Modelos LGBTQIAP+ (1ª Consulta e Seguimento): insere antes de "Medicações em uso:" mantendo a ordem cronológica
              headerPart = headerPart.replace(/^(Medica[çc][õo]es em uso:)/im, `${fullBlockText}\n$1`);
            } else if (/^#\s*TS:/im.test(headerPart)) {
              // Modelo Pré-Natal
              headerPart = headerPart.replace(/^(#\s*TS:)/im, `${fullBlockText}\n$1`);
            } else if (/^#\s*MUC:/im.test(headerPart)) {
              // Modelos Geral (SOAP), Puericultura, Visita Domiciliar e Interconsulta
              headerPart = headerPart.replace(/^(#\s*MUC:)/im, `${fullBlockText}\n$1`);
            } else {
              headerPart = `${headerPart.trimEnd()}\n${fullBlockText}\n`;
            }
          } else if (block.subs.length > 0 && matchedExistingLine) {
            // A condição "#" existe, mas verifica se alguma sub-linha ("- " ou ">> ") abaixo dela foi omitida.
            // NÃO re-injeta sub-linhas cirúrgicas obsoletas ("- Plano CX...", "- Aguardando cirurgia...") se o cabeçalho já registrou Pós-operatório / cirurgia realizada!
            const headerHasPostOp = /\b(?:p[óo]s-?operat[óo]rio|PO\s+de|realizou\s+cirurgia|operad[oa]|herniorrafia|colecistectomia|histerectomia)\b/i.test(headerPart);
            const missingCondSubs = block.subs.filter(sub => {
              const subNorm = normalizeCompare(sub);
              if (!subNorm || normalizeCompare(headerPart).includes(subNorm)) return false;
              if (headerHasPostOp && /\b(?:plano\s+(?:cx|cir[úu]rgico)|aguardando\s+(?:cx|cirurgia)|em\s+fila\s+para\s+cirurgia)\b/i.test(sub)) {
                return false;
              }
              return true;
            });
            if (missingCondSubs.length > 0) {
              const escapedMain = matchedExistingLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const reMain = new RegExp(`^(${escapedMain}[^\\n]*)$`, 'im');
              if (reMain.test(headerPart)) {
                headerPart = headerPart.replace(reMain, `$1\n${missingCondSubs.join('\n')}`);
              }
            }
          }
        }

        // Remove sub-linha cirúrgica obsoleta ("- Plano CX...") caso o mesmo bloco já tenha "- Pós-operatório..."
        if (/\b(?:p[óo]s-?operat[óo]rio|PO\s+de)\b/i.test(headerPart)) {
          headerPart = headerPart.replace(/^-\s*(?:Plano\s+(?:CX|cir[úu]rgico)|Aguardando\s+(?:CX|cirurgia))[^\n]*\n?/gim, '');
        }

        // Se já houver condições "#" reais preenchidas, remove linhas "#" vazias soltas ("# ") que sobraram do esqueleto
        if (/^#\s+\S+/m.test(headerPart)) {
          headerPart = headerPart.replace(/^#\s*$\n?/gm, '');
        }

        text = (headerPart.trim() && !restPart.startsWith('\n'))
          ? `${headerPart.trimEnd()}\n\n${restPart.trimStart()}`
          : `${headerPart}${restPart}`;
      }
    }

    // 6c. Consolidação determinística do cabeçalho "#" (SEMPRE executada — mesmo sem evolução anterior!):
    // - Remove condições agudas/pontuais que a IA tenha colocado por engano nas "#" (preservando sempre as crônicas!)
    // - Promove condições crônicas confirmadas da AVALIAÇÃO de hoje que ainda não estejam nas "#"
    // - Remove sub-linhas soltas de medicamentos com traço ("- Omeprazol 20mg (1-0-0)") abaixo de diagnósticos "#"
    // - Consolida e desduplica "# VACINAS:" e ordena cronologicamente "# SOROLOGIAS:"
    const headerSubjSplit = text.match(/^([\s\S]*?)((?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b[\s\S]*)$/i);
    if (headerSubjSplit) {
      let cleanHeader = headerSubjSplit[1];
      const restBody = headerSubjSplit[2];

      const normalizeHeaderCond = (s) => String(s || '')
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');

      const hLines = cleanHeader.split('\n');
      const filteredHLines = [];
      const rescuedMeds = [];
      const seenConditionHashes = [];
      const headerHasEtilismoLine = /^(?:#\s*)?Etilismo\s*:\s*\S+/im.test(cleanHeader);
      let currentHSection = '';
      let skippingDuplicateCondition = false;
      let skippingAcuteCondition = false;
      let skippingSoapLeakInHeader = false;
      for (let hIdx = 0; hIdx < hLines.length; hIdx++) {
        const hl = hLines[hIdx];
        const tr = hl.trim();
        if (tr.startsWith('#')) {
          // Preserva o título principal "## ... ##" no topo do documento, mas remove títulos vazados dentro da lista de comorbidades (ex.: "# ATENDIMENTO DA PESSOA TRANS (CONSULTA MÉDICA) ##")
          const isTopDocumentTitle = hIdx === 0 && /^##\s*[^\n#]+##\s*$/.test(tr);
          if (!isTopDocumentTitle && (/^#\s+[^#].*##\s*$/.test(tr) || /^#\s*(?:ATENDIMENTO\s+DA\s+PESSOA|CONSULTA\s+(?:GERAL|M[ÉE]DICA|DE\s+PR[ÉE]-NATAL|DE\s+PUERICULTURA|AGENDADA)|DEMANDA\s+ESPONT[ÂA]NEA|RETORNO\s+M[ÉE]DICO|VISITA\s+DOMICILIAR|INTERCONSULTA|DISCUSS[ÃA]O\s+COM\s+TELESSA[ÚU]DE)\b/i.test(tr))) {
            skippingDuplicateCondition = false;
            skippingAcuteCondition = false;
            skippingSoapLeakInHeader = false;
            continue;
          }
          // Bloqueia vazamento de cabeçalhos SOAP (#S, #O, #A, #P, #CD, #SUBJETIVO, #OBJETIVO, #AVALIAÇÃO, #CONDUTA, #PLANO) no cabeçalho "#"
          if (/^#\s*(?:S|O|A|P|CD|SUBJETIVO|OBJETIVO|AVALIA[ÇC][ÃA]O|CONDUTA|PLANO|ANAMNESE|EXAME\s+F[ÍI]SICO)(?:\s*[:\-].*|\s*)$/i.test(tr)) {
            skippingDuplicateCondition = false;
            skippingAcuteCondition = false;
            skippingSoapLeakInHeader = true;
            continue;
          }
          currentHSection = tr.toUpperCase();
          skippingDuplicateCondition = false;
          skippingAcuteCondition = false;
          skippingSoapLeakInHeader = false;
          const isStructuralHdr = /^##/.test(tr) || (window.isStructuralHashLine
            ? window.isStructuralHashLine(tr)
            : /^#\s*(?:G\d|G\s+PV|IG\b|TS\b|TOXO\b|SOROLOGIAS\b|VACINAS\b|MUC\b|TABAGIS|EX-?TABAGIS|ALERGIA|CONSULTA\s+ODONTO|DUM\b|HIST[ÓO]RICO\s+DO\s+PARTO|TRIAGEM\s+NEONATAL|EQUIPE\s+PRESENTE|FAMILIAR\s*\/\s*CUIDADOR|$)/i.test(currentHSection));
          let cleanConditionLine = hl;
          if (!isStructuralHdr) {
            // Remove qualificadores transitórios soltos em "#" (ex.: "em abandono terapêutico", "sem tratamento", "controle irregular")
            cleanConditionLine = hl
              .replace(/(?:\s*(?:,|—|-|\()|\s+)(?:em\s+(?:abandono\s+terap[êe]utico|uso\s+irregular|acompanhamento\s+irregular)|sem\s+tratamento|com\s+m[áa]\s+ades[ãa]o|controle\s+(?:irregular|inadequado)|descompensad[oa]s?|compensad[oa]s?)\)?\s*$/i, '')
              .replace(/^(#\s*(?:Previamente\s+h[íi]gid[oa]|Nega\s+comorbidades))\s*\([^)]*\)\s*$/i, '$1')
              .trimEnd();
            const cleanCondTrim = cleanConditionLine.trim();
            // Nunca permite condições agudas/queixas pontuais nem textos narrativos no cabeçalho "#"
            if ((window.isAcuteHeaderCondition && window.isAcuteHeaderCondition(cleanCondTrim))
              || (window.isInvalidHeaderHashLine && window.isInvalidHeaderHashLine(cleanCondTrim))) {
              const inPrevVerbatim = prevNonStructuralHashes.some(p => normalizeHeaderCond(p) === normalizeHeaderCond(cleanCondTrim));
              if (!inPrevVerbatim || cleanCondTrim.length > 95) {
                skippingAcuteCondition = true;
                continue;
              }
            }
            // Se havia Evolução Anterior com lista "#" definida, não promove diagnósticos novos da consulta de hoje para as "#" sem lastro de antecedente prévio
            const hasDefinedPrevHashList = prevNonStructuralHashes.length > 0
              || /#\s*Nega\s+comorbidades/i.test(previousConsultationText || '');
            if (hasDefinedPrevHashList && !/^#\s*Nega\s+comorbidades/i.test(cleanCondTrim)) {
              const inPrev = prevNonStructuralHashes.some(p =>
                window.areMedicalConditionsEquivalent
                  ? window.areMedicalConditionsEquivalent(p, cleanCondTrim)
                  : normalizeHeaderCond(p) === normalizeHeaderCond(cleanCondTrim)
              );
              const isKnownChronicOrOngoing = (window.isChronicOrImportantCondition && window.isChronicOrImportantCondition(cleanCondTrim))
                || /\b(?:conhecid[oa]|pr[ée]vi[oa]|cr[ôo]nic[oa]|antecedente|hist[óo]rico\s+de)\b/i.test(cleanCondTrim);
              const rawCondName = cleanCondTrim.replace(/^#\s*/, '').trim();
              const escCond = rawCondName.slice(0, 18).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
              const inQuickNotesHash = Boolean(quickNotes && new RegExp(`(?:^|\\n)\\s*#\\s*${escCond}`, 'i').test(quickNotes));
              const antecedentEvidence = `${rawTranscript || ''}\n${quickNotes || ''}`
                .toLowerCase()
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
              const condKeywords = rawCondName
                .toLowerCase()
                .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                .split(/\s+/)
                .filter(w => w.length >= 4 && !/^(?:tipo|grau|leve|moderado|grave|estagio|cronica|cronico)$/.test(w));
              const hasExplicitAntecedent = condKeywords.some(kw => new RegExp(`\\b(?:antecedente(?:s)?\\s+de|historico\\s+previo\\s+de|portador(?:a)?\\s+de|diagnostico\\s+previo\\s+de|ja\\s+tinha|faz\\s+acompanhamento\\s+para)\\b[^.\\n]{0,45}\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(antecedentEvidence));
              if (!inPrev && !isKnownChronicOrOngoing && !inQuickNotesHash && !hasExplicitAntecedent) {
                skippingAcuteCondition = true;
                continue;
              }
            }
            if (window.areMedicalConditionsEquivalent) {
              const isDupCond = seenConditionHashes.some(prevH => window.areMedicalConditionsEquivalent(prevH, cleanCondTrim));
              if (isDupCond) {
                skippingDuplicateCondition = true;
                continue;
              }
            }
            seenConditionHashes.push(cleanCondTrim);
          }
          // Limpa parênteses narrativos longos em "# Alergias: Nega (...)"
          if (/^#\s*Alergias\s*:/i.test(tr) && tr.length > 45 && /^#\s*Alergias\s*:\s*Nega\b/i.test(tr)) {
            cleanConditionLine = '# Alergias: Nega';
          }
          // Limpa frases de adesão que não são nomes de medicações dentro de "# MUC:"
          if (/^#\s*MUC\s*:/i.test(tr)) {
            const cleanedMucLine = hl
              .replace(/(#\s*MUC\s*:\s*)(?:(?:Boa\s+|M[áa]\s+|Baixa\s+)?Ades[ãa]o\s+(?:regular|irregular|adequada|parcial|boa)\s+(?:ao\s+tratamento|medicamentosa|aos\s+medicamentos)?\s*[,;.\-–]\s*)/i, '$1')
              .replace(/,\s*(?:(?:boa\s+|m[áa]\s+|baixa\s+)?ades[ãa]o\s+(?:regular|irregular|adequada|parcial|boa)\s+(?:ao\s+tratamento|medicamentosa|aos\s+medicamentos)?)(?=\s*[,;.]|$)/gi, '');
            filteredHLines.push(cleanedMucLine);
            continue;
          }
          filteredHLines.push(cleanConditionLine);
          continue;
        }
        if ((skippingDuplicateCondition || skippingAcuteCondition || skippingSoapLeakInHeader) && (tr.startsWith('-') || tr.startsWith('>'))) {
          continue;
        }
        skippingDuplicateCondition = false;
        skippingAcuteCondition = false;
        skippingSoapLeakInHeader = false;
        // Remove sub-linha deslocada de etilismo (ex.: "- consome cerveja...") abaixo de condição não relacionada quando já existe linha "Etilismo:"
        if (tr.startsWith('-') && headerHasEtilismoLine && !/^#\s*(?:ETILISM|[ÁA]LCOOL|USO\s+DE\s+SUBST|DEPEND[ÊE]NCIA|H[ÁA]BITOS)/i.test(currentHSection)) {
          if (/^-\s*(?:(?:eventualmente\s+)?consome\s+(?:cerveja|vinho|[áa]lcool|destilado|bebida\s+alco[óo]lica)|etilismo\b)/i.test(tr)) {
            continue;
          }
        }
        if (tr.startsWith('-') && !/^#\s*(?:VACINAS|SOROLOGIAS|HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO\b|NASCIMENTO\b|TRIAGEM\s+NEONATAL)/i.test(currentHSection)) {
          const isLooseMedicationSubline = /^-\s*[A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+){0,2}\s+\d+(?:[.,]\d+)?\s*(?:mg|mcg|g|ui|ml|%)\b/i.test(tr)
            || /\b\([0-9]+\s*-\s*[0-9]+\s*-\s*[0-9]+\)/.test(tr);
          if (isLooseMedicationSubline) {
            rescuedMeds.push(tr.replace(/^-\s*/, '').trim());
            continue;
          }
        }
        filteredHLines.push(hl);
      }
      cleanHeader = filteredHLines.join('\n');
      if (rescuedMeds.length > 0 && /^#\s*MUC\s*:/im.test(cleanHeader)) {
        cleanHeader = cleanHeader.replace(/^(#\s*MUC\s*:\s*)(.*)$/im, (full, prefix, mucVal) => {
          let updatedMuc = mucVal.trim();
          for (const med of rescuedMeds) {
            const medFirstWord = med.split(/\s+/)[0].toLowerCase();
            if (medFirstWord && !updatedMuc.toLowerCase().includes(medFirstWord)) {
              updatedMuc = updatedMuc ? `${updatedMuc}, ${med}` : med;
            }
          }
          return `${prefix}${updatedMuc}`;
        });
      }

      // Reconciliação determinística de "# MUC:" e "Medicações em uso:" com trocas/suspensões/inícios contínuos
      // da CONDUTA ANTERIOR e com trocas prévias confirmadas no áudio/notas de hoje!
      if (window.extractMucModificationDirectives && window.applyMucDirectivesToMucString) {
        const spokenMucDir = window.extractMucModificationDirectives(`${rawTranscript || ''}\n${quickNotes || ''}`, { requirePastOrCurrentContext: true });
        const prevMucDir = (parsedPrev && parsedPrev.prevMucDirectives)
          ? parsedPrev.prevMucDirectives
          : { replacements: [], suspensions: [], adjustments: [], continuousAdditions: [], hasChanges: false };
        const combinedMucDirectives = {
          replacements: [...(prevMucDir.replacements || []), ...(spokenMucDir.replacements || [])],
          suspensions: [...(prevMucDir.suspensions || []), ...(spokenMucDir.suspensions || [])],
          continuousAdditions: [...(prevMucDir.continuousAdditions || [])],
          hasChanges: Boolean(prevMucDir.replacements?.length || prevMucDir.suspensions?.length || prevMucDir.continuousAdditions?.length || spokenMucDir.replacements?.length || spokenMucDir.suspensions?.length)
        };

        // Se # MUC: ficou em branco mas havia # MUC anterior preenchido (e paciente não negou medicações hoje), restaura base já atualizada
        const prevMucHeaderLine = (parsedPrev && Array.isArray(parsedPrev.headerLines))
          ? parsedPrev.headerLines.find(l => /^#\s*MUC\s*:/i.test(l) || /^Medica[çc][õo]es\s+em\s+uso\s*:/i.test(l))
          : '';
        if (prevMucHeaderLine) {
          const prevMucValOnly = prevMucHeaderLine.replace(/^(?:#\s*MUC\s*:|Medica[çc][õo]es\s+em\s+uso\s*:)\s*/i, '').trim();
          const normMucEvidence = `${rawTranscript || ''}\n${quickNotes || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const deniesAllMucNow = /\b(?:nao\s+(?:toma|tomo|usa|uso|faz\s+uso\s+de)\s+(?:nenhum(?:a)?\s+)?(?:remedio|medicacao|medicamento)(?:\s+(?:continu|de\s+uso\s+continuo))?|nega\s+(?:muc|uso\s+de\s+medicac))/i.test(normMucEvidence);
            if (prevMucValOnly && !/^(?:nega|nenhuma?|sem\s+medica[çc][õo]es|n[ãa]o\s+usa)\b/i.test(prevMucValOnly) && !deniesAllMucNow) {
            if (/^#[ \t]*MUC[ \t]*:[ \t]*(?:(?:Nega|Nenhuma?|Sem\s+medica[çc][õo]es)\.?[ \t]*)?$/im.test(cleanHeader)) {
              cleanHeader = cleanHeader.replace(/^#[ \t]*MUC[ \t]*:[ \t]*(?:(?:Nega|Nenhuma?|Sem\s+medica[çc][õo]es)\.?[ \t]*)?$/im, `# MUC: ${prevMucValOnly}`);
            } else if (/^Medica[çc][õo]es\s+em\s+uso[ \t]*:[ \t]*(?:(?:Nega|Nenhuma?|Sem\s+medica[çc][õo]es)\.?[ \t]*)?$/im.test(cleanHeader)) {
              cleanHeader = cleanHeader.replace(/^Medica[çc][õo]es\s+em\s+uso[ \t]*:[ \t]*(?:(?:Nega|Nenhuma?|Sem\s+medica[çc][õo]es)\.?[ \t]*)?$/im, `Medicações em uso: ${prevMucValOnly}`);
            }
          }
        }

        if (combinedMucDirectives.hasChanges) {
          cleanHeader = cleanHeader.replace(/^(#\s*MUC\s*:\s*|Medica[çc][õo]es\s+em\s+uso\s*:\s*)(.*)$/im, (_, prefix, curVal) => {
            const reconciled = window.applyMucDirectivesToMucString(curVal, combinedMucDirectives);
            return reconciled ? `${prefix.replace(/\s*$/, ' ')}${reconciled}` : prefix.trimEnd();
          });
        }
      }

      // Remove promoção automática de diagnósticos da consulta ATUAL para as "#" (evita poluir com hipovitaminoses e problemas novos do dia)
      const usesHashHeaderTemplate = templateId !== 'telessaude'
        && templateId !== 'ditado_tecnico'
        && !(templateId === 'interconsulta' && soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader));
      if (usesHashHeaderTemplate) {
        // Garante "# Nega comorbidades" e "# MUC: Nega" quando explicitamente ditos na consulta e nenhuma doença crônica foi listada
        const combinedNormEvidence = `${rawTranscript || ''}\n${quickNotes || ''}`
          .toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const hasAnyChronicHashNow = cleanHeader.split('\n').some(l => {
          const t = l.trim();
          return t.startsWith('#') && !t.startsWith('##') && !(window.isStructuralHashLine && window.isStructuralHashLine(t));
        });
        if (!hasAnyChronicHashNow && /\b(?:nao\s+tem\s+(?:nenhum(?:a)?\s+)?(?:problema\s+de\s+saude|doenca(?:\s+cronica|\s+previa)?|comorbidade)|sem\s+(?:problemas?\s+de\s+saude|doencas?\s+(?:cronicas?|previas?)|comorbidades)|nega\s+(?:comorbidades|doencas(?:\s+cronicas|\s+previas)?|problemas?\s+de\s+saude)|previamente\s+higid[oa]|crianca\s+(?:e\s+)?saudavel|paciente\s+(?:e\s+)?saudavel|saudavel,?\s+sem\s+doencas?)\b/i.test(combinedNormEvidence)) {
          if (/^#\s*MUC:/im.test(cleanHeader)) {
            cleanHeader = cleanHeader.replace(/^(#\s*MUC:)/im, '# Nega comorbidades\n$1');
          } else if (/^#\s*TS:/im.test(cleanHeader)) {
            cleanHeader = cleanHeader.replace(/^(#\s*TS:)/im, '# Nega comorbidades\n$1');
          } else if (/^#\s*Tabagis/im.test(cleanHeader)) {
            cleanHeader = cleanHeader.replace(/^(#\s*Tabagis)/im, '# Nega comorbidades\n$1');
          } else {
            cleanHeader = `${cleanHeader.trimEnd()}\n# Nega comorbidades\n`;
          }
        }
        if (/^#\s*MUC\s*:\s*$/im.test(cleanHeader) && /\b(?:nao\s+(?:toma|usa|faz\s+uso\s+de)\s+(?:nenhum(?:a)?\s+)?(?:remedio|medicacao|medicamento)(?:\s+(?:continu|de\s+uso\s+continuo|todo\s+dia|diari))?|nega\s+(?:muc|uso\s+de\s+medicac(?:oes|ao)\s+continu|medicacao\s+de\s+uso\s+continuo)|sem\s+medicac(?:oes|ao)\s+de\s+uso\s+continuo)\b/i.test(combinedNormEvidence)) {
          cleanHeader = cleanHeader.replace(/^#\s*MUC\s*:\s*$/im, '# MUC: Nega');
        }

        // Guarda determinística anti-"Nega" alucinado em # MUC / # Tabagista / # Alergias:
        // se não houver menção explícita na consulta de hoje nem na evolução anterior (ex.: apenas "Alguma dúvida? Não."), mantém o campo vazio!
        if (combinedNormEvidence.trim().length >= 20) {
          const prevNormForHashGuard = String(previousConsultationText || '')
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const allHeaderMentionEvidence = `${combinedNormEvidence}\n${prevNormForHashGuard}`;
          const hasExplicitMucContext = /\b(?:muc\b|uso\s+continuo|medicac(?:ao|oes)\s+(?:de\s+uso\s+)?continu|remedi(?:o|os)\s+(?:de\s+uso\s+)?continu|sem\s+medicac(?:oes|ao)|nega\s+(?:muc|uso\s+de\s+medicac)|(?:nao|nem)\s+(?:toma|tomo|usa|uso|faz\s+uso)\s+(?:de\s+)?(?:nenhum(?:a)?\s+)?(?:remedio|medicacao|medicamento)|(?:toma|tomo|usa|uso)\s+(?:algum|alguma)\s+(?:remedio|medicacao|medicamento))\b/i.test(allHeaderMentionEvidence);
          if (!hasExplicitMucContext) {
            cleanHeader = cleanHeader.replace(/^(#\s*MUC\s*:)[ \t]*(?:Nega|Nenhuma?|Sem\s+medica[çc][õo]es|N[ãa]o\s+usa)\.?[ \t]*$/gim, '$1');
          }
          if (!/\b(?:tabag|fuma|fumo|cigarro|nicotina)\b/i.test(allHeaderMentionEvidence)) {
            cleanHeader = cleanHeader.replace(/^(#\s*Tabagist[ao]\s*:)[ \t]*(?:Nega|N[ãa]o)\.?[ \t]*$/gim, '$1');
            cleanHeader = cleanHeader.replace(/^#\s*Nega\s+tabagismo\.?[ \t]*\n?/gim, '');
          }
          if (!/\balerg/i.test(allHeaderMentionEvidence)) {
            cleanHeader = cleanHeader.replace(/^(#\s*Alergias?\s*:)[ \t]*(?:Nega|Nenhuma?|Sem\s+alergias?)\.?[ \t]*$/gim, '$1');
            cleanHeader = cleanHeader.replace(/^#\s*Nega\s+alergias?\.?[ \t]*\n?/gim, '');
          }
        }

        // Remove linha "#" vazia do esqueleto caso exista alguma condição crônica real (ou # Nega comorbidades) preenchida
        if (cleanHeader.split('\n').some(l => /^#\s+[^#\s]/.test(l.trim()))) {
          cleanHeader = cleanHeader.replace(/^#\s*$\n?/gm, '');
        }
      }

      // Nos modelos LGBTQIAP+, nunca duplica "Tabagismo:"/"Alergias:"/"Medicações em uso:" como "# Tabagista:"/"# Alergias:"/"# MUC:"
      if (templateId === 'lgbt_primeira' || templateId === 'lgbt_seguimento' || /ATENDIMENTO\s+DA\s+PESSOA\s+(?:LGBTQIAP\+|TRANS)/i.test(text)) {
        if (/^Tabagismo\s*:/im.test(cleanHeader)) {
          const hashTabMatch = cleanHeader.match(/^#\s*Tabagist[ao]\s*:\s*([^\n]*)$/im);
          if (hashTabMatch && hashTabMatch[1].trim() && /^Tabagismo\s*:\s*$/im.test(cleanHeader)) {
            cleanHeader = cleanHeader.replace(/^Tabagismo\s*:\s*$/im, `Tabagismo: ${hashTabMatch[1].trim()}`);
          }
          cleanHeader = cleanHeader.replace(/^#\s*(?:Tabagist[ao]\b[^\n]*|Ex-?tabagista[^\n]*|Nega\s+tabagismo[^\n]*)\n?/gim, '');
        }
        if (/^Alergias?\s*:/im.test(cleanHeader)) {
          const hashAlgMatch = cleanHeader.match(/^#\s*Alergias?\s*:\s*([^\n]*)$/im);
          if (hashAlgMatch && hashAlgMatch[1].trim() && /^Alergias?\s*:\s*$/im.test(cleanHeader)) {
            cleanHeader = cleanHeader.replace(/^Alergias?\s*:\s*$/im, `Alergias: ${hashAlgMatch[1].trim()}`);
          }
          cleanHeader = cleanHeader.replace(/^#\s*(?:Alergias?\b[^\n]*|Nega\s+alergias[^\n]*)\n?/gim, '');
        }
        if (/^Medica[çc][õo]es\s+em\s+uso\s*:/im.test(cleanHeader)) {
          const hashMucMatch = cleanHeader.match(/^#\s*MUC\s*:\s*([^\n]*)$/im);
          if (hashMucMatch && hashMucMatch[1].trim() && /^Medica[çc][õo]es\s+em\s+uso\s*:\s*$/im.test(cleanHeader)) {
            cleanHeader = cleanHeader.replace(/^Medica[çc][õo]es\s+em\s+uso\s*:\s*$/im, `Medicações em uso:\n${hashMucMatch[1].trim()}`);
          }
          cleanHeader = cleanHeader.replace(/^#\s*MUC\s*:[^\n]*\n?/gim, '');
        }
      }

      if (templateId === 'prenatal' || /CONSULTA DE PRÉ-NATAL/i.test(text)) {
        cleanHeader = normalizeAndDeduplicatePrenatalVaccines(cleanHeader);
        cleanHeader = normalizeAndSortPrenatalSorologias(cleanHeader);
      } else if (templateId === 'puericultura' || /CONSULTA DE PUERICULTURA/i.test(text)) {
        // Na Puericultura, NUNCA roda o normalizador de vacinas do Pré-Natal (que criava "- atualizado: Pendente"!)
        cleanHeader = cleanHeader.replace(/^\s*-\s*atualizad[oa]s?\s*:\s*pendente\s*\n?/gim, '');

        // Normaliza determinísticamente # Histórico do parto, # Triagem neonatal: e # Vacinas:
        // (remove texto corrido duplicado no título da #, evita "- Intercorrências: Nenhuma" contraditório e mantém sub-linhas >> limpas)
        const normalizePuericulturaHeaderBlocks = (hdr) => {
          const lines = String(hdr || '').split('\n');
          const out = [];
          const leakedScreeningItems = [];
          let hasProcessedTriBlock = false;
          const normKey = (s) => String(s || '')
            .toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]/g, '');

          let i = 0;
          while (i < lines.length) {
            const line = lines[i];
            const trimLine = line.trim();

            // Normaliza caixa de "# VACINAS:" -> "# Vacinas:"
            if (/^#\s*VACINAS\s*:/i.test(trimLine)) {
              out.push(line.replace(/^#\s*VACINAS\s*:/i, '# Vacinas:'));
              i++;
              continue;
            }

            // Bloco # Histórico do parto
            const histMatch = trimLine.match(/^#\s*(Hist[óo]rico\s+(?:do\s+parto|perinatal|neonatal)|Dados\s+(?:do\s+(?:parto|nascimento)|perinatais)|Antecedentes\s+(?:perinatais|do\s+parto)|Parto|Nascimento)(?:\s*:\s*(.*))?$/i);
            if (histMatch) {
              const inlineText = (histMatch[2] || '').trim();
              const subLines = [];
              i++;
              while (i < lines.length && /^\s*(?:-|>>?)\s*/.test(lines[i])) {
                const subTr = lines[i].trim();
                if (subTr) {
                  subLines.push(subTr.startsWith('-') ? subTr : `- ${subTr.replace(/^>>?\s*/, '')}`);
                }
                i++;
              }

              const combinedRaw = [...subLines];
              if (inlineText) {
                const clauses = inlineText
                  .split(/(?<=\S)\.\s+|;\s+/)
                  .map(c => c.replace(/\.\s*$/, '').trim())
                  .filter(Boolean);
                for (const cl of clauses) {
                  if (/^(?:idade\s+gestacional|capurro)\b/i.test(cl)) {
                    const igVal = cl.replace(/^(?:idade\s+gestacional(?:\s+por\s+capurro)?|idade\s+por\s+capurro|capurro)\s*:?\s*/i, '').trim();
                    if (igVal) combinedRaw.push(`- Idade por capurro: ${igVal}`);
                  } else if (/^APGAR\b/i.test(cl)) {
                    const apVal = cl.replace(/^APGAR\s*:?\s*/i, '').trim();
                    if (apVal) combinedRaw.push(`- APGAR: ${apVal}`);
                  } else if (/^Intercorr[êe]ncia(?:s)?(?:\s+neonata(?:l|is))?\s*:/i.test(cl)) {
                    const intVal = cl.replace(/^Intercorr[êe]ncia(?:s)?(?:\s+neonata(?:l|is))?\s*:\s*/i, '').trim();
                    if (intVal) combinedRaw.push(`- Intercorrências: ${intVal}`);
                  } else {
                    combinedRaw.push(`- ${cl}`);
                  }
                }
              }

              const hasRealIntercurrence = combinedRaw.some(sl =>
                /^-\s*Intercorr[êe]ncias?\s*:\s*(?!nenhuma\b|sem\s+intercorr[êe]ncias\b|nega\b)\S/i.test(sl)
                || /\b(?:hipoglicemia|icter[íi]cia|fototerapia|uti\s+neonatal|reanima[çc][ãa]o|parto\s+induzido|hipertens[ãa]o|diabetes|sofrimento\s+fetal)\b/i.test(sl)
              );

              let capurroLine = '';
              let birthMeasuresLine = '';
              let apgarLine = '';
              const otherBirthLines = [];
              const seenBirthKeys = new Set();

              for (const rawSl of combinedRaw) {
                // Move sub-linhas de triagem neonatal que vazaram para dentro de # Histórico do parto (ex.: "- Teste do pezinho com resultado normal")
                const cleanSub = rawSl.replace(/^-\s*/, '').trim();
                if (/^(?:Teste\s+d[ao]\s+(?:pezinho|olhinho|orelhinha|cora[çc][ãa]ozinho|linguinha)|(?:Orelhinha|Olhinho|Cora[çc][ãa]ozinho|Pezinho|Linguinha)(?:\s*:|\s+(?:normal|alterad|presente|passou|reteste|realizado|pendente)))/i.test(cleanSub)) {
                  const testKV = cleanSub.match(/^(?:Teste\s+d[ao]\s+)?(Orelhinha|Olhinho|Cora[çc][ãa]ozinho|Pezinho|Linguinha)\s*(?::|com\s+resultado)?\s*(.*)$/i);
                  if (testKV) {
                    const tVal = (testKV[2] || '').replace(/\.\s*$/, '').trim() || 'normal';
                    leakedScreeningItems.push({ label: testKV[1], val: tVal });
                  }
                  continue;
                }

                // Normaliza "- Nega intercorrências neonatais" -> "- Intercorrências: Nenhuma"
                let sl = rawSl;
                if (/^-\s*(?:Nega|Sem)\s+intercorr[êe]ncias?(?:\s+neonata(?:l|is))?\.?\s*$/i.test(sl)) {
                  sl = '- Intercorrências: Nenhuma';
                }

                if (hasRealIntercurrence && /^-\s*Intercorr[êe]ncias?\s*:\s*(?:nenhuma|sem\s+intercorr[êe]ncias|nega)\.?\s*$/i.test(sl)) {
                  continue;
                }
                if (/^-\s*(?:Idade(?:\s+gestacional)?\s+(?:por\s+)?capurro|IG(?:\s+ao\s+nascer|\s+por\s+capurro)?|Capurro)\s*:/i.test(sl)) {
                  const capVal = sl.replace(/^-\s*(?:Idade(?:\s+gestacional)?\s+(?:por\s+)?capurro|IG(?:\s+ao\s+nascer|\s+por\s+capurro)?|Capurro)\s*:\s*/i, '').trim();
                  const normCapLine = capVal ? `- Idade por capurro: ${capVal}` : '- Idade por capurro:';
                  const hasVal = Boolean(capVal);
                  if (!capurroLine || (hasVal && (!/^-\s*Idade\s+por\s+capurro\s*:\s*\S+/i.test(capurroLine) || normCapLine.length > capurroLine.length))) {
                    capurroLine = normCapLine;
                  }
                  continue;
                }
                if (/^-\s*(?:Comprimento|PN|PC|Peso\s+ao\s+nascer)\b/i.test(sl)) {
                  const hasNums = /\d/.test(sl);
                  if (!birthMeasuresLine || (hasNums && (!/\d/.test(birthMeasuresLine) || sl.length > birthMeasuresLine.length))) {
                    birthMeasuresLine = sl;
                  }
                  continue;
                }
                if (/^-\s*APGAR\s*:/i.test(sl)) {
                  const hasVal = /^-\s*APGAR\s*:\s*\S+/i.test(sl);
                  if (!apgarLine || (hasVal && !/^-\s*APGAR\s*:\s*\S+/i.test(apgarLine))) {
                    apgarLine = sl;
                  }
                  continue;
                }
                const k = normKey(sl);
                if (k && !seenBirthKeys.has(k)) {
                  seenBirthKeys.add(k);
                  otherBirthLines.push(sl);
                }
              }

              out.push('# Histórico do parto');
              if (capurroLine) out.push(capurroLine);
              if (birthMeasuresLine && /\d/.test(birthMeasuresLine)) out.push(birthMeasuresLine);
              if (apgarLine) out.push(apgarLine);
              for (const ob of otherBirthLines) out.push(ob);
              continue;
            }

            // Bloco # Triagem neonatal:
            const triMatch = trimLine.match(/^#\s*Triagem\s+neonatal(?:\s*:\s*(.*))?$/i);
            if (triMatch) {
              hasProcessedTriBlock = true;
              const inlineTri = (triMatch[1] || '').trim();
              const triMap = new Map();
              const canonicalLabels = {
                orelhinha: 'Orelhinha',
                olhinho: 'Olhinho',
                coracaozinho: 'Coraçãozinho',
                pezinho: 'Pezinho',
                linguinha: 'Linguinha'
              };
              const setTriTest = (rawLabel, rawVal) => {
                const k = normKey(rawLabel);
                if (!k) return;
                const displayLabel = canonicalLabels[k] || rawLabel.trim();
                const val = String(rawVal || '').replace(/\.\s*$/, '').trim();
                const existing = triMap.get(k);
                if (!existing || (val && (!existing.val || (existing.val.toLowerCase() === 'normal' && val.length > existing.val.length)))) {
                  triMap.set(k, { label: displayLabel, val });
                }
              };

              i++;
              while (i < lines.length && /^\s*(?:>>?|-)\s*/.test(lines[i])) {
                const subTr = lines[i].trim().replace(/^(?:>>?|-)\s*/, '').trim();
                const kv = subTr.match(/^([^:]+?)\s*:\s*(.*)$/);
                if (kv) {
                  setTriTest(kv[1], kv[2]);
                } else if (subTr) {
                  setTriTest(subTr, '');
                }
                i++;
              }

              for (const leaked of leakedScreeningItems) {
                setTriTest(leaked.label, leaked.val);
              }
              leakedScreeningItems.length = 0;

              if (inlineTri) {
                if (/\b(?:orelhinha|olhinho|cora[çc][ãa]ozinho|pezinho|linguinha)\b/i.test(inlineTri)
                  && /\bnorma(?:l|is)\b/i.test(inlineTri)
                  && !/\b(?:alterad|anormal|suspeit|reteste|encaminh)\b/i.test(inlineTri)) {
                  const testChecks = [
                    ['orelhinha', /\borelhinha\b/i],
                    ['olhinho', /\bolhinho\b/i],
                    ['coracaozinho', /\bcora[çc][ãa]ozinho\b/i],
                    ['pezinho', /\bpezinho\b/i],
                    ['linguinha', /\blinguinha\b/i]
                  ];
                  for (const [k, re] of testChecks) {
                    if (re.test(inlineTri) && !triMap.has(k)) {
                      setTriTest(k, 'normal');
                    }
                  }
                }
              }

              out.push('# Triagem neonatal:');
              const canonicalOrder = ['orelhinha', 'olhinho', 'coracaozinho', 'pezinho', 'linguinha'];
              for (const k of canonicalOrder) {
                if (triMap.has(k)) {
                  const item = triMap.get(k);
                  out.push(item.val ? `>> ${item.label}: ${item.val}` : `>> ${item.label}:`);
                }
              }
              for (const [k, item] of triMap.entries()) {
                if (!canonicalOrder.includes(k)) {
                  out.push(item.val ? `>> ${item.label}: ${item.val}` : `>> ${item.label}:`);
                }
              }
              continue;
            }

            out.push(line);
            i++;
          }

          if (!hasProcessedTriBlock && leakedScreeningItems.length > 0) {
            const triLinesToAdd = ['# Triagem neonatal:'];
            const seenTri = new Set();
            for (const item of leakedScreeningItems) {
              const k = normKey(item.label);
              if (!seenTri.has(k)) {
                seenTri.add(k);
                triLinesToAdd.push(`>> ${item.label.charAt(0).toUpperCase()}${item.label.slice(1).toLowerCase()}: ${item.val}`);
              }
            }
            const vacIdx = out.findIndex(l => /^#\s*Vacinas\s*:/i.test(l.trim()));
            if (vacIdx >= 0) {
              out.splice(vacIdx, 0, ...triLinesToAdd);
            } else {
              out.push(...triLinesToAdd);
            }
          }

          return out.join('\n');
        };

        cleanHeader = normalizePuericulturaHeaderBlocks(cleanHeader);
      }
      text = (cleanHeader.trim() && !restBody.startsWith('\n'))
        ? `${cleanHeader.trimEnd()}\n\n${restBody.trimStart()}`
        : `${cleanHeader}${restBody}`;
    }

    // Na PUERICULTURA: padroniza título por extenso em meses e dias (NUNCA "(IC: 6,8 MESES)"),
    // remove repetições "[Z-Score OMS pela Idade Corrigida...]" e evita duplicação de altura/comprimento no OBJETIVO!
    if (templateId === 'puericultura' || /CONSULTA DE PUERICULTURA/i.test(text)) {
      if (zScoreSummary) {
        const ageLabelMatch = zScoreSummary.match(/^Idade da crian[çc]a:\s*([^\n(]+)/im);
        const icMatch = zScoreSummary.match(/Idade Corrigida(?:\s+OMS)?(?:\s*\([^)]*\))?\s*:\s*([^|\n—]+)/im);
        const headerAgeText = ageLabelMatch ? ageLabelMatch[1].trim() : (patientAge ? String(patientAge).trim() : '');
        const icCleanText = icMatch ? icMatch[1].trim() : '';
        if (headerAgeText && /^\s*##\s*CONSULTA DE PUERICULTURA\b[^\n]*##/im.test(text)) {
          const icSuffix = icCleanText ? ` - IDADE CORRIGIDA: ${icCleanText}` : '';
          text = text.replace(
            /^\s*##\s*CONSULTA DE PUERICULTURA\b[^\n]*##/im,
            `## CONSULTA DE PUERICULTURA - ${headerAgeText.toUpperCase()}${icSuffix.toUpperCase()} ##`
          );
        }
      } else {
        // Fallback determinístico caso zScoreSummary não tenha sido preenchido: converte "(IC: 6,8 MESES)" ou "IC: 6,8 meses" para meses e dias
        text = text.replace(
          /^(\s*##\s*CONSULTA DE PUERICULTURA[^\n#]*?)\s*(?:\(|-\s*)(?:IC|IDADE\s+CORRIGIDA)\s*:\s*(\d+(?:[.,]\d+)?)\s*MES(?:ES)?\s*\)?\s*(##\s*)$/im,
          (m, prefix, decMonthsStr, suffix) => {
            const decM = parseFloat(decMonthsStr.replace(',', '.'));
            const icFmt = (window.ZScoreCalculator && window.ZScoreCalculator.formatAgeDaysPT && !isNaN(decM))
              ? window.ZScoreCalculator.formatAgeDaysPT(Math.round(decM * 30))
              : `${decMonthsStr} MESES`;
            return `${prefix.replace(/\s+-\s*$/, '').trimEnd()} - IDADE CORRIGIDA: ${icFmt.toUpperCase()} ${suffix}`;
          }
        );
      }

      if (/(?:^|\n)OBJETIVO\b/i.test(text)) {
        const objMatch = text.match(/((?:^|\n)OBJETIVO\s*\n[^\n]*\n)([\s\S]*?)(\n\s*(?:EXAMES|AVALIAÇÃO|CONDUTA)\b|$)/i);
        if (objMatch) {
          const classifyObjFamily = (lineStr) => {
            const tr = String(lineStr || '').trim();
            if (/^(?:Idade(?:\s+(?:Cronol[óo]gica|Corrigida))?)\s*:/i.test(tr) || /^(?:Idade\s+Cronol[óo]gica|Idade\s+Corrigida)\b/i.test(tr)) return 'age';
            if (/^Peso(?:\s*\([^)]*\))?\s*:/i.test(tr)) return 'weight';
            if (/^(?:Altura|Estatura|Comprimento)(?:\/(?:Altura|Estatura|Comprimento))?(?:\s*\([^)]*\))?\s*:/i.test(tr)) return 'height';
            if (/^(?:PC|Per[íi]metro\s+cef[áa]lico)(?:\s*\([^)]*\))?\s*:/i.test(tr)) return 'hc';
            if (/^IMC(?:\s*\([^)]*\))?\s*:/i.test(tr)) return 'bmi';
            return null;
          };

          // Limpa repetição "[ Z-Score OMS pela Idade Corrigida ... ]" e parênteses sobre rascunho em linhas do OBJETIVO
          let cleanedObjLines = (objMatch[2] || '').split('\n').map(l => l
            .replace(/\s*\[\s*Z-?Score\s+OMS\s+pela\s+Idade\s+Corrigida[^\]]*\]/gi, '')
            .replace(/\s*\((?:registrado\s+anteriormente|no\s+rascunho|na\s+consulta\s+anterior)[^)]*\)/gi, '')
            .replace(/\s{2,}/g, ' ')
            .trimEnd()
          ).filter(l => l.trim() !== '');

          const deterministicFamilies = new Map();
          if (zScoreSummary) {
            const anthroLines = zScoreSummary
              .split('\n')
              .map(l => l.trim())
              .filter(l => /^(?:Idade\s+cronol[óo]gica|Peso|Comprimento|Estatura|Altura\/Comprimento|PC|IMC)\b/i.test(l));
            for (const al of anthroLines) {
              const fam = classifyObjFamily(al);
              if (fam) deterministicFamilies.set(fam, al);
            }
          }

          // Substitui linhas da mesma família pelos valores determinísticos (e evita duplicação Altura vs Estatura/Comprimento!)
          const todayPueriEvidence = `${rawTranscript || ''}\n${quickNotes || ''}`.replace(/,/g, '.');
          const hasFamilyDigitsInEvidence = (lnStr) => {
            const head = String(lnStr || '').replace(/—[\s\S]*$/, '').replace(/,/g, '.');
            const nums = head.match(/\b\d+(?:\.\d+)?\b/g) || [];
            return nums.length > 0 && nums.some(n => todayPueriEvidence.includes(n));
          };
          const anthroByFam = new Map();
          const otherObjLines = [];
          for (const line of cleanedObjLines) {
            const fam = classifyObjFamily(line);
            if (fam) {
              if (!anthroByFam.has(fam)) {
                anthroByFam.set(fam, deterministicFamilies.has(fam) ? deterministicFamilies.get(fam) : line);
              } else if (!deterministicFamilies.has(fam) && !hasFamilyDigitsInEvidence(anthroByFam.get(fam)) && hasFamilyDigitsInEvidence(line)) {
                anthroByFam.set(fam, line);
              }
            } else {
              otherObjLines.push(line);
            }
          }
          for (const [fam, val] of deterministicFamilies.entries()) {
            if (!anthroByFam.has(fam)) anthroByFam.set(fam, val);
          }
          const canonicalAnthroOrder = ['age', 'weight', 'height', 'hc', 'bmi'];
          const orderedAnthroLines = [];
          for (const fam of canonicalAnthroOrder) {
            if (anthroByFam.has(fam)) orderedAnthroLines.push(anthroByFam.get(fam));
          }
          const finalObjBody = [...orderedAnthroLines, ...otherObjLines].join('\n');
          text = text.replace(objMatch[0], `${objMatch[1]}${finalObjBody}${objMatch[3]}`);
        }
      }
    }

    text = normalizeAndExtractSmokingAndAllergies(text, rawTranscript, previousConsultationText, templateId, patientSex);

    // 7. Separa rigorosamente EXAMES COMPLEMENTARES (- LABS) de ULTRASSONOGRAFIA (- US):
    // - No PRÉ-NATAL: mantém cumulativamente os exames anteriores da evolução antiga + inclui os novos, desduplica mesma data e ordena por data crescente (DD/MM/AAAA).
    // - No SOAP GERAL e demais consultas: NUNCA copia os exames da evolução antiga (inclusive remove caso a IA tenha copiado algum exame antigo!).
    const isPrenatal = (templateId === 'prenatal') || /CONSULTA DE PRÉ-NATAL/i.test(text);
    const hasPrevLabs = isPrenatal && parsedPrev && parsedPrev.labLines && parsedPrev.labLines.length > 0;
    const hasPrevUsg = isPrenatal && parsedPrev && parsedPrev.usgLines && parsedPrev.usgLines.length > 0;

    // Ancora os blocos de exames antes de "RASTREAMENTOS" (apenas se exames vierem antes) ou antes de "AVALIAÇÃO"
    const rastIdxForExams = text.search(/\n\s*(?:\d+\.\s*)?RASTREAMENTOS\b/i);
    const examHdrIdxForBoundary = text.search(/\n\s*(?:EXAMES\s+COMPLEMENTARES|ULTRASSONOGRAFIAS?)\b/i);
    const useAvalOnlyBoundary = rastIdxForExams >= 0 && (examHdrIdxForBoundary < 0 || examHdrIdxForBoundary > rastIdxForExams);
    const afterExamsBoundaryRegex = useAvalOnlyBoundary
      ? /\n([ \t]*(?:\d+\.\s*)?AVALIA[ÇC][ÃA]O(?:\s+E\s+CRIT[ÉE]RIOS)?[ \t]*(?:\n|$))/i
      : /\n([ \t]*(?:(?:\d+\.\s*)?RASTREAMENTOS[^\n]*|(?:\d+\.\s*)?AVALIA[ÇC][ÃA]O(?:\s+E\s+CRIT[ÉE]RIOS)?[ \t]*)(?:\n|$))/i;
    if (afterExamsBoundaryRegex.test(text)) {
      const boundaryMatch = text.match(afterExamsBoundaryRegex);
      let preEval = text.slice(0, boundaryMatch.index);
      let evalAndAfter = text.slice(boundaryMatch.index);

      // Extrai blocos EXAMES COMPLEMENTARES e/ou ULTRASSONOGRAFIA(S) atuais no final de preEval
      const examSectionRegex = /\n*(?:EXAMES\s+COMPLEMENTARES|ULTRASSONOGRAFIAS?(?:\s*\/\s*IMAGEM)?|EXAMES\s+DE\s+IMAGEM|EXAMES\s+LABORATORIAIS)\s*\n([\s\S]*?)$/i;
      const examMatch = preEval.match(examSectionRegex);

      if (examMatch || hasPrevLabs || hasPrevUsg) {
        const bodyBeforeExams = examMatch ? preEval.slice(0, examMatch.index) : preEval;
        const rawExamArea = examMatch ? preEval.slice(examMatch.index) : '';

        const currentLabLines = [];
        const currentUsgLines = [];
        const standaloneSofs = [];
        let inUsgSubblock = false;

        for (const rawL of rawExamArea.split('\n')) {
          const t = rawL.trim();
          if (!t || t === '-' || /^-\s*(?:Sem novos exames|Nenhum exame|Não realizado)/i.test(t)) continue;
          // Filtra qualquer subtítulo espúrio ou replicado ("ULTRASSONOGRAFIAS / IMAGEM", "ULTRASSONOGRAFIA", "- LABORATORIAIS:", "EXAMES DE IMAGEM")
          if (/^(?:-?\s*)?(?:ULTRASSONOGRAFIAS?(?:\s*\/\s*IMAGEM)?|ECOGRAFIAS?|EXAMES\s+DE\s+IMAGEM|IMAGEM)\s*:?\s*$/i.test(t)) {
            inUsgSubblock = true;
            continue;
          }
          if (/^(?:-?\s*)?(?:EXAMES\s+COMPLEMENTARES|EXAMES\s+LABORATORIAIS|LABORATORIAIS)\s*:?\s*$/i.test(t)) {
            inUsgSubblock = false;
            continue;
          }
          const sofLineMatch = t.match(/^-\s*(?:(?:Pesquisa\s+de\s+)?Sangue\s+Oculto(?:\s+nas\s+Fezes)?|PSOF|SOF)(?:\s*\([^)]*\))?\s*:?\s*(Negativ[oa]|Positiv[oa]|Ausente|Presente|N[ãa]o\s+reagente|Reagente)\b/i);
          if (sofLineMatch) {
            const isPos = /positiv|presente|^(?!n[ãa]o\s+)reagente/i.test(sofLineMatch[1]);
            standaloneSofs.push(isPos ? 'SOF positivo' : 'SOF negativo');
            continue;
          }
          const isUsgStart = /^(?:[-•*]\s*(?:US\b|USG\b|ECO\b|ECOGRAFIA|ULTRASSOM|ULTRASSONOGRAFIA|\d|\w+\s+\d{1,2}\/\d{1,2})|\d+[\.\)]\s*(?:US|USG|ECO|MORFO|TV|OBST|DOPPLER|ECOCARDIO|TC|RX|RM|[A-ZÀ-Ý])|(?:US|USG|ECO|MORFO|TV\s+OBST|OBST[ÉE]TRIC|DOPPLER|ECOCARDIO|TC|RX|RM)\b[^:\n]*:)/i.test(t);
          const isUsgLine = isUsgStart
            || /^-\s*(?:US\b|USG\b|ECO\b|ECOGRAFIA|ULTRASSOM|ULTRASSONOGRAFIA)/i.test(t)
            || /\b(?:DMSG|CCN|saco gestacional|feto único|placenta|líquido amniótico|biometria fetal|peso fetal estimado|morfologia fetal)\b/i.test(t);
          const isLabLine = /^-\s*LABS\b/i.test(t);

          if (isLabLine) {
            inUsgSubblock = false;
            currentLabLines.push(t);
          } else if (inUsgSubblock) {
            if (currentUsgLines.length > 0 && !/^(?:[-•*]|\d+[\.\)])\s*/.test(t) && !/^(?:US|USG|ECO|MORFO|TV\s+OBST|OBST[ÉE]TRIC|DOPPLER|ECOCARDIO|TC|RX|RM)\b/i.test(t)) {
              currentUsgLines[currentUsgLines.length - 1] += ` ${t}`;
            } else {
              currentUsgLines.push(t.startsWith('-') ? t : `- ${t}`);
            }
          } else if (isUsgLine) {
            currentUsgLines.push(t.startsWith('-') ? t : `- ${t}`);
          } else {
            currentLabLines.push(t);
          }
        }

        if (standaloneSofs.length > 0) {
          const sofJoined = standaloneSofs.join(' | ');
          const targetLabIdx = currentLabLines.findIndex(l => l.startsWith('- LABS'));
          if (targetLabIdx >= 0) {
            if (!/\bSOF\s+(?:negativo|positivo)/i.test(currentLabLines[targetLabIdx])) {
              currentLabLines[targetLabIdx] = `${currentLabLines[targetLabIdx]} | ${sofJoined}`;
            }
          } else {
            currentLabLines.unshift(`- LABS: ${sofJoined}`);
          }
        }

        const normLineKey = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();
        const extractExamDate = (s) => {
          const m = String(s || '').match(/\b(\d{2}\/\d{2}\/\d{2,4})\b/);
          return m ? m[1] : '';
        };
        const prevOldLabKeys = (!isPrenatal && parsedPrev && parsedPrev.labLines)
          ? parsedPrev.labLines.map(l => normLineKey(l))
          : [];
        const prevOldLabDates = (!isPrenatal && parsedPrev && parsedPrev.labLines)
          ? parsedPrev.labLines.map(extractExamDate).filter(Boolean)
          : [];
        const prevOldUsgKeys = (!isPrenatal && parsedPrev && parsedPrev.usgLines)
          ? parsedPrev.usgLines.map(l => normLineKey(l))
          : [];
        const prevOldUsgDates = (!isPrenatal && parsedPrev && parsedPrev.usgLines)
          ? parsedPrev.usgLines.map(extractExamDate).filter(Boolean)
          : [];

        // GUARDA DETERMINÍSTICA ANTI-INVENÇÃO DE EXAMES COMPLEMENTARES:
        // Quando NÃO há PDF/foto de exame anexado nem pré-transcrito, verifica se cada linha de exame gerada pela IA
        // realmente possui lastro na transcrição de hoje ou nas Notas Rápidas (bloqueando 100% exames inventados ou copiados de exemplos!).
        const todayExamEvidenceRaw = [preTranscribedExamsText || '', quickNotes || '', rawTranscript || ''].filter(Boolean).join('\n');
        const hasTodayExamSourceToAudit = !hasAttachedExams && todayExamEvidenceRaw.trim().length >= 30;
        const normExamEvidence = todayExamEvidenceRaw
          .toLowerCase()
          .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const normExamEvidenceCompact = normExamEvidence.replace(/(\d)\.(\d{3})\b/g, '$1$2').replace(/,/g, '.');

        const isExamLineSupportedByTodayEvidence = (examLine) => {
          if (!hasTodayExamSourceToAudit) return true;
          const lineStr = String(examLine || '');
          const lineNorm = lineStr.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

          // Bloqueia assinaturas conhecidas de exemplos fictícios caso algum modelo antigo alucine
          const isKnownPromptFingerprint =
            (/hb\s*14[.,]2\b/.test(lineNorm) && /leuco\s*6\.?800\b/.test(lineNorm)) ||
            (/hb\s*14[.,]1\b/.test(lineNorm) && /vcm\s*89[.,]3\b/.test(lineNorm)) ||
            (/ferritina\s*267[.,]6\b/.test(lineNorm) && /transferrina\s*223[.,]1\b/.test(lineNorm));
          if (isKnownPromptFingerprint && !normExamEvidenceCompact.includes('267.6') && !normExamEvidenceCompact.includes('6800') && !normExamEvidenceCompact.includes('89.3')) {
            return false;
          }

          // Extrai números reais do exame (ignorando datas DD/MM/AAAA e anos 20xx)
          const withoutDates = lineNorm.replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ').replace(/\b(?:19|20)\d{2}\b/g, ' ');
          const nums = (withoutDates.match(/\b\d+(?:[.,]\d+)?\b/g) || [])
            .map(n => n.replace(/(\d)\.(\d{3})\b/g, '$1$2').replace(/,/g, '.'))
            .filter(n => n.length >= 2 || /\./.test(n));

          const hasAnyNumberMatch = nums.some(n => {
            const intPart = n.split('.')[0];
            return normExamEvidenceCompact.includes(n) || (intPart.length >= 2 && new RegExp(`\\b${intPart.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(normExamEvidenceCompact));
          });

          if (/^-\s*labs\b/i.test(lineNorm)) {
            if (nums.length > 0) {
              return hasAnyNumberMatch;
            }
            // Lab puramente qualitativo (ex.: EQU sem alterações, SOF negativo, TR HIV NR): exige menção do exame no áudio/notas!
            const qualExamTerms = ['equ', 'urina', 'urocultura', 'epf', 'parasitologico', 'fezes', 'sof', 'sangue oculto', 'hiv', 'sifilis', 'vdrl', 'hepatite', 'hbsag', 'anti-hcv', 'toxoplasmose', 'toxo', 'beta', 'gravidez', 'hemograma', 'glicemia', 'creatinina', 'colesterol', 'tsh', 'ferritina', 'psa', 'preventivo', 'citopatologico', 'papanicolau', 'biopsia'];
            return qualExamTerms.some(term => lineNorm.includes(term) && normExamEvidence.includes(term));
          }

          // Exame de imagem / método gráfico (- USG, - TC, - RX, - RM, - ECG, - ECOCARDIO, etc.)
          const modalityGroups = [
            { lineRe: /\b(?:usg|us\b|ultrassom|ultrassonografia|eco(?:grafia)?)\b/, evRe: /\b(?:usg|us\b|ultrassom|ultrassonografia|ecografia|eco\b)\b/ },
            { lineRe: /\b(?:tc\b|tomografia)\b/, evRe: /\b(?:tc\b|tomografia|tomo\b)\b/ },
            { lineRe: /\b(?:rx\b|raio-?x|radiografia)\b/, evRe: /\b(?:rx\b|raio-?x|radiografia|chapa)\b/ },
            { lineRe: /\b(?:rm\b|ressonancia)\b/, evRe: /\b(?:rm\b|ressonancia)\b/ },
            { lineRe: /\b(?:ecg\b|eletrocardiograma)\b/, evRe: /\b(?:ecg\b|eletro(?:cardiograma)?)\b/ },
            { lineRe: /\b(?:ecocardio)\b/, evRe: /\b(?:ecocardio|eco\s+do\s+coracao|fracao\s+de\s+ejecao)\b/ },
            { lineRe: /\b(?:mamografia)\b/, evRe: /\b(?:mamografia|mamo\b)\b/ },
            { lineRe: /\b(?:endoscopia|eda\b)\b/, evRe: /\b(?:endoscopia|eda\b)\b/ },
            { lineRe: /\b(?:colonoscopia)\b/, evRe: /\b(?:colonoscopia|colono\b)\b/ },
            { lineRe: /\b(?:espirometria)\b/, evRe: /\b(?:espirometria|prova\s+de\s+funcao\s+pulmonar)\b/ },
            { lineRe: /\b(?:densitometria)\b/, evRe: /\b(?:densitometria)\b/ },
            { lineRe: /\b(?:holter|mapa\b|teste\s+ergometrico|cintilografia|cateterismo)\b/, evRe: /\b(?:holter|mapa\b|ergometrico|esteira|cintilografia|cateterismo)\b/ }
          ];
          const matchedModality = modalityGroups.find(g => g.lineRe.test(lineNorm));
          if (matchedModality) {
            return matchedModality.evRe.test(normExamEvidence) || hasAnyNumberMatch;
          }
          return hasAnyNumberMatch;
        };

        // Mescla e desduplica exames laboratoriais por data (garantindo que a mesma data NUNCA fique duplicada!)
        const rawCandidateLabs = [];
        if (hasPrevLabs) {
          for (const pl of parsedPrev.labLines) {
            rawCandidateLabs.push(pl.trim());
          }
        }
        for (const cl of currentLabLines) {
          const clDate = extractExamDate(cl);
          const dateInTodayEvidence = clDate && (todayExamEvidenceRaw.includes(clDate) || todayExamEvidenceRaw.includes(clDate.slice(0, 5)));
          if (!isPrenatal && (prevOldLabKeys.includes(normLineKey(cl)) || (clDate && prevOldLabDates.includes(clDate) && !dateInTodayEvidence))) {
            continue; // Bloqueia cópia exata ou reescrita de exame antigo pela data no SOAP quando a data não consta na consulta de hoje
          }
          if (!isExamLineSupportedByTodayEvidence(cl)) {
            console.warn('[Anti-Alucinação Exames] Removida linha laboratorial sem lastro na consulta de hoje:', cl);
            continue;
          }
          rawCandidateLabs.push(cl.trim());
        }

        const cleanedFinalLabs = [];
        // Se idade ou sexo não foram digitados nos campos manuais, tenta inferir de forma 100% inequívoca a partir do próprio texto da evolução (ex.: "Paciente de 81 anos" + "próstata"/"PSA" -> M; "gestante"/"útero" -> F)
        let effectiveLabAge = patientAge;
        let effectiveLabSex = patientSex;
        if (!effectiveLabAge) {
          const ageInText = text.match(/\bPaciente(?:\s+(?:masculino|feminino|do\s+sexo\s+\w+))?\s+de\s+(\d{2,3})\s+anos\b/i);
          if (ageInText) effectiveLabAge = ageInText[1];
        }
        if (!effectiveLabSex) {
          if (/\b(?:pr[óo]stata|prost[áa]tica|hiperplasia\s+prost[áa]tica|hpb\b|psa\b|ves[íi]culas?\s+seminais|disfun[çc][ãa]o\s+er[ée]til|escroto|test[íi]culo|sexo\s+masculino)\b/i.test(text)) {
            effectiveLabSex = 'M';
          } else if (/\b(?:gestante|pr[ée]-?natal|[úu]tero|ov[áa]rios?|colposcopia|papanicolau|preventivo\s+do\s+colo|mamografia|sexo\s+feminino)\b/i.test(text)) {
            effectiveLabSex = 'F';
          }
        }
        for (const rawLab of rawCandidateLabs) {
          const formattedLab = formatCleanCompactLabLine(rawLab, effectiveLabAge, effectiveLabSex);
          if (!formattedLab) continue;
          const dateStr = extractExamDate(formattedLab);
          const normCur = normLineKey(formattedLab);
          if (cleanedFinalLabs.some(ex => normLineKey(ex) === normCur)) {
            continue;
          }
          if (dateStr && /^-\s*LABS\b/i.test(formattedLab)) {
            const sameDateIdx = cleanedFinalLabs.findIndex(ex => /^-\s*LABS\b/i.test(ex) && extractExamDate(ex) === dateStr);
            if (sameDateIdx >= 0) {
              // Se já existe um - LABS da mesma data, mantém a versão com mais marcadores ou mais completa sem duplicar a linha!
              const existingPipes = cleanedFinalLabs[sameDateIdx].split('|').length;
              const newPipes = formattedLab.split('|').length;
              if (newPipes > existingPipes || (newPipes === existingPipes && formattedLab.length > cleanedFinalLabs[sameDateIdx].length)) {
                cleanedFinalLabs[sameDateIdx] = formattedLab;
              }
              continue;
            }
          }
          cleanedFinalLabs.push(formattedLab);
        }

        // Ordena - LABS em ordem cronológica crescente (do mais antigo para o mais recente)
        cleanedFinalLabs.sort((a, b) => parseExamDateToTimestamp(a) - parseExamDateToTimestamp(b));

        // Mescla, desduplica e ordena ultrassonografias em ordem cronológica crescente
        const finalUsgs = [];
        const normUsgCompare = (u) => String(u || '')
          .replace(/^(?:[-•*]\s*)?(?:\d+[\.\)]\s*)?/, '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();
        const addOrMergeUsgLine = (uLine) => {
          let cleanU = uLine.trim()
            .replace(/^-\s*(\d{2}\/\d{2}\/\d{2,4})\s*:/, '- US ($1):')
            .replace(/^(?:[-•*]\s*)?(?:\d+[\.\)]\s*)/, '- ');
          if (!cleanU.startsWith('-')) cleanU = `- ${cleanU}`;
          if (!cleanU || cleanU === '-') return;
          const dateStr = extractExamDate(cleanU);
          const normU = normUsgCompare(cleanU);
          if (finalUsgs.some(ex => normUsgCompare(ex) === normU)) return;
          if (dateStr) {
            const sameDateIdx = finalUsgs.findIndex(ex => extractExamDate(ex) === dateStr);
            if (sameDateIdx >= 0) {
              if (cleanU.length > finalUsgs[sameDateIdx].length) {
                finalUsgs[sameDateIdx] = cleanU;
              }
              return;
            }
          }
          finalUsgs.push(cleanU);
        };

        if (hasPrevUsg) {
          for (const pu of parsedPrev.usgLines) {
            addOrMergeUsgLine(pu);
          }
        }
        for (const cu of currentUsgLines) {
          const dateStr = extractExamDate(cu);
          if (!isPrenatal && (prevOldUsgKeys.includes(normLineKey(cu)) || (dateStr && prevOldUsgDates.includes(dateStr)))) {
            continue; // Bloqueia cópia de USG antigo no SOAP!
          }
          if (!isExamLineSupportedByTodayEvidence(cu)) {
            console.warn('[Anti-Alucinação Exames] Removido exame de imagem sem lastro na consulta de hoje:', cu);
            continue;
          }
          addOrMergeUsgLine(cu);
        }

        finalUsgs.sort((a, b) => parseExamDateToTimestamp(a) - parseExamDateToTimestamp(b));

        // Sincroniza o valor exato da TFG CKD-EPI calculada em EXAMES COMPLEMENTARES com a AVALIAÇÃO (evita "TFG 20" nos exames e "TFG 19" na Avaliação!)
        for (const labLine of cleanedFinalLabs) {
          const tfgMatch = labLine.match(/\bTFG\s+(\d+)\s*\(CKD-EPI\s+(G[1-5][ab]?)\)/i);
          if (tfgMatch) {
            const exactEgfr = parseInt(tfgMatch[1], 10);
            evalAndAfter = evalAndAfter.replace(/\b(TFG\s*(?:de\s*|:\s*|~\s*|aproximada\s+de\s*)?)(\d+)\b/gi, (full, prefix, numStr) => {
              const citedNum = parseInt(numStr, 10);
              if (!isNaN(citedNum) && Math.abs(citedNum - exactEgfr) <= 5) {
                return `${prefix}${exactEgfr}`;
              }
              return full;
            });
          }
        }

        const rebuiltSections = [];
        if (!isPrenatal) {
          // No SOAP Geral e demais consultas fora do Pré-Natal:
          // Unifica todos os exames complementares sob o título "EXAMES COMPLEMENTARES" (sem criar "ULTRASSONOGRAFIA" para abrigar TC, RX ou Ecocardio!)
          const allExams = [...cleanedFinalLabs, ...finalUsgs];
          if (allExams.length > 0) {
            rebuiltSections.push(`EXAMES COMPLEMENTARES\n${allExams.join('\n')}`);
          }
        } else {
          // No Pré-Natal: separa EXAMES COMPLEMENTARES (- LABS) e ULTRASSONOGRAFIA (- US obstétrica/morfológica)
          if (cleanedFinalLabs.length > 0) {
            rebuiltSections.push(`EXAMES COMPLEMENTARES\n${cleanedFinalLabs.join('\n')}`);
          }
          if (finalUsgs.length > 0) {
            rebuiltSections.push(`ULTRASSONOGRAFIA\n${finalUsgs.join('\n')}`);
          }
        }

        if (rebuiltSections.length > 0) {
          text = `${bodyBeforeExams.trimEnd()}\n\n${rebuiltSections.join('\n\n')}${evalAndAfter}`;
        } else {
          text = `${bodyBeforeExams.trimEnd()}${evalAndAfter}`;
        }
      }
    }

    // Salvaguarda clínica determinística nos modelos LGBTQIAP+ (checkboxes, expectativas, rastreamentos por órgãos/idade e desejo reprodutivo)
    if (templateId === 'lgbt_primeira' || templateId === 'lgbt_seguimento' || /ATENDIMENTO\s+DA\s+PESSOA\s+(?:LGBTQIAP\+|TRANS)/i.test(text)) {
      text = text.replace(/\(\s*x\s*\)/g, '(X)');
      const genderLineMatch = text.match(/^Identidade\s+de\s+G[êe]nero\s*:\s*([^\n]+)$/im);
      const thagStatusMatch = text.match(/^Status\s+de\s+Uso\s*:\s*([^\n]+)$/im);
      const genderLine = genderLineMatch ? genderLineMatch[1] : '';
      const thagStatusLine = thagStatusMatch ? thagStatusMatch[1] : '';
      const isTransWoman = /\(\s*X\s*\)\s*(?:Mulher\s+trans|Travesti)/i.test(genderLine) && !/\(\s*X\s*\)\s*Homem\s+trans/i.test(genderLine);
      const isTransMan = /\(\s*X\s*\)\s*Homem\s+trans/i.test(genderLine);
      const isThagNaive = /\(\s*X\s*\)\s*Virgem\s+de\s+tratamento/i.test(thagStatusLine);
      const ageNum = parseInt(String(patientAge || '').replace(/\D+/g, ''), 10);
      const textWithoutRastreamentos = text.replace(/RASTREAMENTOS[\s\S]*?(?=\n\s*(?:SOROLOGIAS|AVALIA[ÇC][ÃA]O|CONDUTA)|$)/i, '');
      const youngEvidenceText = `${textWithoutRastreamentos}\n${rawTranscript || ''}\n${quickNotes || ''}`;
      const ageInTextMatch = youngEvidenceText.match(/\b(?:paciente\s+(?:de|com)|idade\s*(?:de|:)|tem|atualmente\s+com)\s*(\d{1,2})\s*anos?\b/i);
      const inferredAge = !isNaN(ageNum) && ageNum > 0
        ? ageNum
        : (ageInTextMatch ? parseInt(ageInTextMatch[1], 10) : NaN);
      const isClearlyYoung = (!isNaN(inferredAge) && inferredAge < 45)
        || /\b(?:ensino\s+m[ée]dio|adolescente|menor\s+de\s+idade)\b/i.test(youngEvidenceText);
      const evidenceNormLgbt = `${rawTranscript || ''}\n${quickNotes || ''}`.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

      // Expectativas coerentes com a identidade de gênero
      if (isTransMan && !/\b(?:desenvolvimento\s+mam[áa]rio|crescer\s+(?:a\s+)?mama|quer(?:er)?\s+seios|ter\s+mamas)\b/i.test(evidenceNormLgbt)) {
        text = text.replace(/(\(\s*X\s*\)\s*Desenvolvimento\s+mam[áa]rio)/gi, '( ) Desenvolvimento mamário');
      } else if (isTransWoman) {
        if (!/\b(?:pelos|barba)\b/i.test(evidenceNormLgbt)) {
          text = text.replace(/(\(\s*X\s*\)\s*Pelos\/Barba)/gi, '( ) Pelos/Barba');
        }
        if (!/\bamenorreia\b/i.test(evidenceNormLgbt)) {
          text = text.replace(/(\(\s*X\s*\)\s*Amenorreia)/gi, '( ) Amenorreia');
        }
      }

      if (isTransWoman) {
        text = text.replace(
          /(Citopatol[óo]gico\s*\(Colo\s+Uterino\)[\s\S]*?)(?=Mamografia\s*\/\s*USG\s+Mamas)/i,
          (sec) => sec.replace(/\(\s*X\s*\)\s*Pendente\b[^\n]*/i, '( ) Pendente — Não se aplica (sem colo uterino)')
        );
        if (isThagNaive || isClearlyYoung) {
          text = text.replace(
            /(Mamografia\s*\/\s*USG\s+Mamas[\s\S]*?)(?=Avalia[çc][ãa]o\s+de\s+Pr[óo]stata)/i,
            (sec) => sec.replace(/\(\s*X\s*\)\s*Pendente\s*:?[^\n]*/i, '( ) Pendente — Não indicado no momento')
          );
        }
        if (isClearlyYoung) {
          text = text.replace(
            /(Avalia[çc][ãa]o\s+de\s+Pr[óo]stata[\s\S]*?)(?=Desejo\s+Reprodutivo)/i,
            (sec) => sec.replace(/\(\s*X\s*\)\s*Pendente\b[^\n]*/i, '( ) Pendente — Não indicado no momento (idade)')
          );
        }
      } else if (isTransMan) {
        text = text.replace(
          /(Avalia[çc][ãa]o\s+de\s+Pr[óo]stata[\s\S]*?)(?=Desejo\s+Reprodutivo)/i,
          (sec) => sec.replace(/\(\s*X\s*\)\s*Pendente\b[^\n]*/i, '( ) Pendente — Não se aplica')
        );
      }

      // Nunca deixa "(X) Pendente: Não indicado..." ou "(X) Pendente — Não se aplica" marcado com X
      text = text.replace(
        /(RASTREAMENTOS[\s\S]*?)(?=\n\s*(?:SOROLOGIAS|EXAMES\s+COMPLEMENTARES|AVALIA[ÇC][ÃA]O|CONDUTA)|$)/i,
        (rastSec) => rastSec.replace(/\(\s*X\s*\)\s*(Pendente[^\n]*(?:N[ãa]o\s+(?:se\s+aplica|indicad[oa])))/gi, '( ) $1')
      );

      // Contracepção atual vs Desejo Reprodutivo
      const contraMatch = text.match(/^Contracep[çc][ãa]o\s+atual\s*:\s*([^\n]+)$/im);
      if (contraMatch) {
        const contraVal = contraMatch[1];
        if (/\b(?:evitar\s+gesta|gesta[çc][ãa]o\s+indesejada|prevenir\s+gesta)\b/i.test(contraVal)
          && !/\bdesej[ao]\s+(?:engravidar|gestar|gesta[çc][ãa]o|ter\s+filh)/i.test(evidenceNormLgbt)) {
          text = text.replace(
            /^(Desejo\s+Reprodutivo\s*\/\s*Gesta[çc][ãa]o\s*:\s*)\(\s*X\s*\)\s*Sim\s*\(\s*\)\s*N[ãa]o/im,
            '$1( ) Sim  (X) Não'
          );
        }
        if (/^Orientad[oa]\s+sobre\s+m[ée]todo\s+contraceptivo/i.test(contraVal.trim())) {
          text = text.replace(/^(Contracep[çc][ãa]o\s+atual\s*:\s*)[^\n]+$/im, '$1Sem método contraceptivo em uso no momento');
        }
      }
    }

    text = applyPosteriorHeaderIfNeeded(text);
    return text;
  }

  // Sanitizador que remove julgamentos de IA em 3ª pessoa do SUBJETIVO e limpa contaminações com conduta médica
  function sanitizeSubjectiveAndConductPerspectives(text) {
    if (!text || typeof text !== 'string') return '';

    // Regex para identificar início e fim do bloco SUBJETIVO
    const subjMatch = text.match(/(^|\n)((\d+\.\s*)?SUBJETIVO[^\n]*\n)([\s\S]*?)(\n(\d+\.\s*)?(?:5\.|6\.|TERAPIA|OBJETIVO|EXAMES|AVALIAÇÃO)\b)/i);
    if (!subjMatch) return text;

    const beforeSubj = text.slice(0, subjMatch.index + subjMatch[1].length + subjMatch[2].length);
    let subjContent = subjMatch[4];
    const afterSubj = text.slice(subjMatch.index + subjMatch[1].length + subjMatch[2].length + subjContent.length);

    // 1. Remove julgamentos narrativos de IA e frases em 3ª pessoa sobre o médico
    subjContent = subjContent
      .replace(/,?\s*contradizendo\s+relato\s+anterior\s+de\s+abstin[êe]ncia\s+total/gi, '')
      .replace(/Paciente\s+nega\s+ser\s+doador\s+de\s+[óo]rg[ãa]os,?\s*(?:mas\s*)?(?:ap[óo]s\s+esclarecimento\s+m[ée]dico,?\s*)?manifestou\s+interesse\s+em\s+ser\s+doador[^.\n]*/gi, 'Manifesta interesse em ser doador de órgãos.')
      .replace(/ap[óo]s\s+esclarecimento\s+m[ée]dico,?\s*/gi, '')
      .replace(/,?\s*(?:sendo\s+|foi\s+)?orientad[oa]s?\s+(?:sobre\b|a\s+(?:evitar|manter|procurar|retornar|realizar|suspender|iniciar)\b|quanto\s+a(?:os?\s+riscos?|o\s+uso|o\s+manejo|[àa]\s+import[âa]ncia)\b)[^.\n]*/gi, (m) => (
        /\b(?:pel[oa]\s+(?:psiquiatra|psic[óo]log|cardiolog|obstetra|pediatra|cirurgi|oftalmo|enferm|neurolog|especialista|hospital|upa|emerg[êe]ncia)|na\s+(?:emerg[êe]ncia|upa|maternidade|ubs|consulta\s+anterior|psiquiatria)|em\s+consulta\s+(?:anterior|pr[ée]via)|anteriormente|previamente)\b/i.test(m)
          ? m
          : ''
      ));

    // 2. Evita frases em 3ª pessoa sobre o médico dentro do SUBJETIVO sem apagar informações clínicas reais
    subjContent = subjContent.replace(
      /\b(?:O\s+)?M[ée]dico\s+(?:refor[çc]ou|orientou|explicou|solicitou|prescreveu|enfatizou|reiterou|esclareceu)\s+/gi,
      ''
    );

    // 3. Limpa espaços e quebras repetidas
    subjContent = subjContent
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/\n\s*\n\s*\n+/g, '\n\n')
      .trim();

    return beforeSubj + subjContent + '\n' + afterSubj;
  }

  function cleanAndExtractCidFromEvolution(evolutionText, existingCodes, templateId, previousConsultationText = '', soapSubtypeHeader = '', patientAge = '', patientSex = '', rawTranscript = '', vdVisitDate = '', quickNotes = '', zScoreSummary = '', hasAttachedExams = false, preTranscribedExamsText = '', isPosteriorFlag = false, posteriorDateStr = '', posteriorTimeStr = '') {
    let text = fixBrazilianMedicationSpelling(evolutionText || '');

    // 1. Limpeza de linguagem informal / gírias no Subjetivo para adequação à semiologia médica formal
    text = text
      .replace(/\b(?:tipo\s+["']?pruft["']?|pruft)\b/gi, 'explosiva de consistência pastosa')
      .replace(/\bdor de barriga\b/gi, 'dor abdominal')
      .replace(/["']?desandou["']?(?:\s+novamente)?/gi, 'apresentou novo episódio diarreico')
      .replace(/\bfedorenta\b/gi, 'de odor fétido')
      .replace(/\bfezes brancas\b/gi, 'fezes esbranquiçadas (hipocolia fecal)')
      .replace(/ardor semelhante a azia\/refluxo/gi, 'epigastralgia em queimação e pirose')
      .replace(/dor no meio do estômago/gi, 'dor em região epigástrica')
      .replace(/\bsinais\s+(?:inflamat[óo]rios\s+)?log[íi]sticos\b/gi, 'sinais flogísticos')
      .replace(/\bStatus\s+p[óo]s-?operat[óo]rio\b/gi, 'Pós-operatório')
      .replace(/\bacompanhad[oa]\s+(?:por|pelo|pela|de)\s+(?:um(?:a)?\s+)?acompanhante\b/gi, 'com acompanhante')
      .replace(/\bTermo\s+de\s+Consentimento\s+Livre\s+e\s+Escl[ae]r(?:ec)?ido\b/gi, 'Termo de Consentimento Livre e Esclarecido')
      .replace(/^(\s*Nome\s+Social\s*:\s*)Ainda\s+definiu\b/gim, '$1Ainda não definido')
      .replace(/\\(?=(?:Nome\s+(?:Social|de\s+Registro)|UBS\s+de\s+Origem|Profiss[ãa]o|Pronomes|Identidade\s+de\s+G[êe]nero|Tempo\s+de\s+identifica[çc][ãa]o|Orienta[çc][ãa]o\s+sexual|Medica[çc][õo]es\s+em\s+uso|Tabagismo|Etilismo|Alergias|Status\s+de\s+Uso|Horm[ôo]nio|Tempo\s+total|Origem\s+do\s+uso|SUBJETIVO|OBJETIVO|EXAMES\s+COMPLEMENTARES|ULTRASSONOGRAFIA|RASTREAMENTOS|SOROLOGIAS|AVALIA[ÇC][ÃA]O|CONDUTA|PLANO|>>\s*PEND[ÊE]NCIAS|#|-\s*LABS|-\s*US|PA:|FC:|FR:|Tax:|SpO2:|Peso:|Altura:|IMC:|AU:|BCF:|AP:|AC:|ABD:|MMII:))/gi, '\n')
      .replace(/\[(?:Descrever\s+[^\]]+|do\s+familiar\s+se\s+citado[^\]]+|Apenas\s+se\s+o\s+m[ée]dico\s+citou[^\]]+|Texto\s+corrido\s+direto[^\]]+|IDADE\s+EM\s+MESES\s+E\s+DIAS)\]\s*/gi, '');

    // No modo Ditado Livre (Termos Técnicos) ou Interconsulta Resumida, preserva o texto corrido sem forçar divisões SOAP
    if (templateId === 'ditado_tecnico' || (templateId === 'interconsulta' && soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader))) {
      const freeCodes = Array.isArray(existingCodes) ? [...existingCodes] : [];
      text = text.replace(/\s*\((?:CID(?:-1[01])?|CIAP(?:-2)?)[^)]*\)/gi, '').trim();
      text = enforcePreviousHeaderAndExams(text, previousConsultationText, templateId, soapSubtypeHeader, patientAge, patientSex, rawTranscript, vdVisitDate, quickNotes, zScoreSummary, hasAttachedExams, preTranscribedExamsText, isPosteriorFlag, posteriorDateStr, posteriorTimeStr);
      return { cleanText: text, codes: freeCodes };
    }

    // 1.1 Limpeza estrita de contaminação do SUBJETIVO com condutas médicas ou frases de IA em 3ª pessoa
    text = sanitizeSubjectiveAndConductPerspectives(text);
    // Remove nomes/apelidos redundantes entre parênteses logo após "Paciente" (ex.: "Paciente (Dona Maria) comparece")
    text = text.replace(/\b(Paciente)\s*\(\s*(?:(?:Dona|Seu|Sr\.?|Sra\.?)\s+[A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+){0,3})\s*\)\s*/g, '$1 ');
    // Remove traço inicial indevido em linhas de controle domiciliar ("- Controle de HGT:" -> "Controle de HGT:")
    text = text.replace(/^[-•*]\s*(Controle\s+de\s+(?:HGT|PA)\s*:)/gim, '$1');

    // 1.2 Garante padronização dos títulos de seções em formatos diversos/antigos para o padrão oficial UBS (SOAP)
    text = text
      .replace(/^[ \t]*(?:#{1,4}[ \t]*|\*{1,2}[ \t]*)?(?:\d+[\.\-\)][ \t]*)?(SUBJETIVO|OBJETIVO(?:\s*\(EXAME\s+F[ÍI]SICO\))?|EXAMES\s+COMPLEMENTARES|ULTRASSONOGRAFIA|RASTREAMENTOS|AVALIA[ÇC][ÃA]O(?:\s+E\s+CRIT[ÉE]RIOS)?|CONDUTA|PLANO)[ \t]*:?[ \t]*(?:\*{1,2}|#{1,4})?[ \t]*:?[ \t]*$/gim, (_, hdr) => hdr.trim().toUpperCase())
      .replace(/^(?:\d+[\.\-\)]\s*)?S\s*[:\-]\s*/gim, 'SUBJETIVO\n')
      .replace(/^(?:\d+[\.\-\)]\s*)?ANAMNESE\s*[:\-]?\s*$/gim, 'SUBJETIVO')
      .replace(/^(?:\d+[\.\-\)]\s*)?O\s*[:\-]\s*/gim, 'OBJETIVO\n')
      .replace(/^(?:\d+[\.\-\)]\s*)?EXAME\s+F[ÍI]SICO\s*[:\-]?\s*$/gim, 'OBJETIVO')
      .replace(/^(?:\d+[\.\-\)]\s*)?A\s*[:\-]\s*/gim, 'AVALIAÇÃO\n')
      .replace(/^(?:\d+[\.\-\)]\s*)?HIP[ÓO]TESE(?:S)?(?:\s+DIAGN[ÓO]STICA[S]?)?\s*[:\-]?\s*$/gim, 'AVALIAÇÃO')
      .replace(/^(?:\d+[\.\-\)]\s*)?AVALIA[ÇC][ÃA]O\s*:\s*$/gim, 'AVALIAÇÃO')
      .replace(/^(?:\d+[\.\-\)]\s*)?(?:P|CD)\s*[:\-]\s*/gim, 'CONDUTA\n')
      .replace(/^(?:\d+[\.\-\)]\s*)?CONDUTA\s*:\s*$/gim, 'CONDUTA')
      .replace(/^(?:\d+[\.\-\)]\s*)?PLANO\s+TERAP[ÊE]UTICO\s*[:\-]?\s*$/gim, (m, offset) => (
        /^[ \t]*(?:\d+[\.\-\)]\s*)?CONDUTA\b/im.test(text.slice(0, offset)) ? 'PLANO' : 'CONDUTA'
      ))
      .replace(/^(?:\d+[\.\-\)]\s*)?(?:PLANO(?:\s+(?:FUTURO|DE\s+SEGUIMENTO|DE\s+CUIDADOS|PARA\s+A?\s*PR[ÓO]XIMA\s+CONSULTA))?|PLANEJAMENTO)\s*:\s*$/gim, 'PLANO')
      .replace(/^(?:\d+[\.\-\)]\s*)?(?:PLANO\s+(?:FUTURO|DE\s+SEGUIMENTO|DE\s+CUIDADOS|PARA\s+A?\s*PR[ÓO]XIMA\s+CONSULTA)|PLANEJAMENTO)\s*$/gim, 'PLANO')
      .replace(/^[ \t]*(?:\d+[\.\-\)]\s*)?Plano[ \t]*$/gm, 'PLANO');

    // 1.3 Se for Consulta Geral (SOAP) e faltar os campos # Alergias: ou # Tabagista: no cabeçalho, garante sua estrutura
    if (templateId === 'geral' && /(?:^|\n)\s*SUBJETIVO\b/i.test(text)) {
      if (!/#\s*(?:Tabagist[ao]|Ex-?tabagista|Nega\s+tabagismo)\b/i.test(text)) {
        text = text.replace(/(?:^|\n)(\s*(?:\d+[\.\-\)]\s*)?SUBJETIVO\b)/i, (_, sub) => `\n# Tabagista:\n${sub.trimStart()}`).replace(/^\n+/, '');
      }
      if (!/#\s*(?:Alergias?|Nega\s+alergias)\b/i.test(text)) {
        text = text.replace(/(?:^|\n)(\s*(?:\d+[\.\-\)]\s*)?SUBJETIVO\b)/i, (_, sub) => `\n# Alergias:\n${sub.trimStart()}`).replace(/^\n+/, '');
      }
    }

    // 2. Remove frases metalinguísticas inaceitáveis no Objetivo e aplica baseline/reconciliação determinística no bloco OBJETIVO
    text = text.replace(/OBJETIVO\s*\n\s*(?:Exame\s+f[íi]sico\s+n[ãa]o\s+detalhado[^\n]*|Exame\s+f[íi]sico\s+n[ãa]o\s+mencionado[^\n]*|N[ãa]o\s+detalhado\s+na\s+transcri[çc][ãa]o[^\n]*)\n*/gi, 'OBJETIVO\n');

    // 2.1 Normalização determinística do bloco OBJETIVO: mantém siglas padronizadas fixas e bloqueia
    // rigorosamente sinais vitais numéricos e sistemas do exame físico inventados que NÃO constam no áudio/notas de hoje!
    const objSectionMatch = text.match(/(^|\n)(OBJETIVO(?:\s*\(EXAME\s+F[ÍI]SICO\))?\s*\n)([\s\S]*?)(\n\s*(?:EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA|RASTREAMENTOS|AVALIAÇÃO|CONDUTA|PLANO)\b|$)/i);
    if (objSectionMatch) {
      const objHeader = `${objSectionMatch[1] || ''}${objSectionMatch[2]}`;
      let objBody = (objSectionMatch[3] || '').replace(
        /([.;|])\s+(?=(?:AP|AC|ABD|MMII|SN|Pele|Extremidades|Ectoscopia(?:\s+ocular)?|Otoscopia|Oroscopia|Olhos?|Cavidade\s+oral|Tireoide|Pesco[çc]o|Linfonodos|Mamas?|Genit[áa]lia|Osteomuscular|Marcos\s+do\s+desenvolvimento|Fontanelas?)\s*:|(?:Fontanelas?\s+normotensas|Sem\s+sinais\s+de\s+desidrata[çc][ãa]o)\b)/gi,
        '$1\n'
      );
      const objTail = objSectionMatch[4] || '';
      const isPueri = templateId === 'puericultura' || /CONSULTA DE PUERICULTURA/i.test(text);
      const isPrenatal = templateId === 'prenatal' || /CONSULTA DE PRÉ-NATAL/i.test(text);
      const isLgbt = templateId === 'lgbt_primeira' || templateId === 'lgbt_seguimento';
      const todayExamEvidence = `${rawTranscript || ''}\n${quickNotes || ''}\n${zScoreSummary || ''}\n${preTranscribedExamsText || ''}`;
      const hasUnparsedExamAttachment = Boolean(hasAttachedExams && !(preTranscribedExamsText && String(preTranscribedExamsText).trim()));
      const hasEvidenceToAudit = todayExamEvidence.trim().length >= 30;
      const normObjEvidence = todayExamEvidence
        .toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/,/g, '.');
      const isExplicitlyUnexaminedConsult = /\b(?:teleconsulta|teleatendimento|telemedicina|atendimento\s+(?:remoto|online|por\s+telefone|por\s+video)|renovacao\s+de\s+receita\s+sem\s+exame|sem\s+exame\s+fisico|nao\s+(?:foi\s+)?examinad[oa]|exame\s+fisico\s+nao\s+(?:realizado|efetuado|feito)|paciente\s+ausente)\b/i.test(normObjEvidence);
      const hasAnyPhysicalExamEvidence = /\b(?:exame\s+f[íi]sico|ectoscopia|beg\b|reg\b|meg\b|bom\s+estado|estado\s+geral|corad|hidratad|mucosas?|anict[ée]ric|acian[óo]tic|afebril|eupneic|lote\b|orientad|press[ãa]o\s+arterial|\bpa\b|\bfc\b|\bfr\b|\btax\b|temperatura|spo2|satur|hgt\b|glicemia\s+capilar|peso\b|altura\b|estatura\b|comprimento\b|imc\b|z-?score|per[íi]metro\s+cef[áa]lico|\bpc\s*:|auscult|pulm[ãa]o|pulmonar|cora[çc][ãa]o|card[íi]ac|abd[ôo]m|barriga|otoscopia|ouvido|oroscopia|garganta|orofaringe|examinar|vou\s+(?:te\s+)?examinar|maca\b|edema|panturrilha|fontanela|\bau\b|\bbcf\b|toque\b|especular)\b/i.test(normObjEvidence);

      // Verifica se os números de um sinal vital/medida (PA, FC, FR, Tax, SpO2, HGT, Peso, Altura, IMC, Circunferência, AU, BCF)
      // realmente existem no áudio/notas/Z-score de hoje (aceitando fala brasileira ex.: "12 por 8" <-> "120/80" e números por extenso de 0 a 199!)
      const SPOKEN_PT_UNITS = {
        0: ['zero'], 1: ['um', 'uma'], 2: ['dois', 'duas'], 3: ['tres'], 4: ['quatro'],
        5: ['cinco'], 6: ['seis'], 7: ['sete'], 8: ['oito'], 9: ['nove'], 10: ['dez'],
        11: ['onze'], 12: ['doze'], 13: ['treze'], 14: ['catorze', 'quatorze'], 15: ['quinze'],
        16: ['dezesseis'], 17: ['dezessete'], 18: ['dezoito'], 19: ['dezenove']
      };
      const SPOKEN_PT_TENS = {
        20: 'vinte', 30: 'trinta', 40: 'quarenta', 50: 'cinquenta',
        60: 'sessenta', 70: 'setenta', 80: 'oitenta', 90: 'noventa'
      };
      const getSpokenPtWords = (numVal) => {
        if (isNaN(numVal) || numVal < 0 || numVal >= 200) return [];
        if (numVal < 20) return SPOKEN_PT_UNITS[numVal] || [];
        if (numVal === 100) return ['cem'];
        if (numVal > 100) {
          const rest = numVal - 100;
          return getSpokenPtWords(rest).map(w => `cento e ${w}`);
        }
        const ten = Math.floor(numVal / 10) * 10;
        const unit = numVal % 10;
        const tenWord = SPOKEN_PT_TENS[ten];
        if (!tenWord) return [];
        if (unit === 0) return [tenWord];
        return (SPOKEN_PT_UNITS[unit] || []).map(u => `${tenWord} e ${u}`);
      };
      const hasSpokenNumberMatch = (numStr, labelHint = '') => {
        const cleanStr = String(numStr || '').trim();
        if (!cleanStr) return false;
        if (normObjEvidence.includes(cleanStr)) return true;
        const [intRaw, decRaw] = cleanStr.split('.');
        const intPart = parseInt(intRaw, 10);
        const floatVal = parseFloat(cleanStr);
        if (isNaN(intPart)) return false;
        if (intPart >= 10 && new RegExp(`\\b${intPart}\\b`).test(normObjEvidence)) return true;
        const words = getSpokenPtWords(intPart);
        if (words.some(w => new RegExp(`\\b${w}\\b`).test(normObjEvidence))) return true;
        // Pesos infantis < 25 kg falados em gramas ("7800g", "8920 g") ou "7 quilos e 800"
        if (!isNaN(floatVal) && floatVal > 0 && floatVal < 25 && /\b(?:peso|kg|quilo)/i.test(labelHint)) {
          const gramsVal = Math.round(floatVal * 1000);
          if (new RegExp(`\\b${gramsVal}\\b`).test(normObjEvidence)) return true;
          if (new RegExp(`\\b${intPart}\\s*(?:kg|quilos?)(?:\\s*e\\s*\\d+)?`).test(normObjEvidence)) return true;
        }
        // Conversão m <-> cm (ex.: 1.65 m <-> 165 cm)
        if (!isNaN(floatVal) && /\b(?:altura|estatura|comprimento|cm|m)\b/i.test(labelHint)) {
          if (floatVal >= 1.0 && floatVal <= 2.3) {
            const cmVal = Math.round(floatVal * 100);
            if (new RegExp(`\\b${cmVal}\\b`).test(normObjEvidence)) return true;
          } else if (floatVal >= 40 && floatVal <= 230) {
            const mVal = (floatVal / 100).toFixed(2);
            if (normObjEvidence.includes(mVal)) return true;
            const mInt = Math.floor(floatVal / 100);
            const mDec = Math.round(floatVal % 100);
            if (mInt >= 1 && new RegExp(`\\b${mInt}\\s*(?:m|metro[s]?)\\s*(?:e\\s*)?${String(mDec).padStart(2, '0')}\\b`).test(normObjEvidence)) return true;
          }
        }
        // Aceita frações faladas com ",5" -> "e meio" / "e meia" (ex.: 7.5 -> "7 e meio" ou "sete e meio")
        if (decRaw && /^50*$/.test(decRaw)) {
          if (new RegExp(`\\b${intPart}\\s+e\\s+mei[oa]\\b`).test(normObjEvidence)) return true;
          if (words.some(w => new RegExp(`\\b${w}\\s+e\\s+mei[oa]\\b`).test(normObjEvidence))) return true;
        }
        return false;
      };
      const hasVitalNumberInEvidence = (vitalChunk) => {
        const primaryChunk = String(vitalChunk || '')
          .replace(/—[\s\S]*$/, '')
          .replace(/\([^)]*\)/g, ' ')
          .replace(/\[[^\]]*\]/g, ' ')
          .replace(/,/g, '.');
        // PA: ex. 120/80 ou 120x80 -> aceita 120, 80, ou fala reduzida 12 & 8 (ou palavras por extenso!)
        const paMatch = primaryChunk.match(/\b(\d{2,3})\s*[\/x×]\s*(\d{2,3})\b/i);
        if (paMatch) {
          const sys = parseInt(paMatch[1], 10);
          const dia = parseInt(paMatch[2], 10);
          const sysShort = sys >= 50 && sys % 10 === 0 ? sys / 10 : Math.floor(sys / 10);
          const diaShort = dia >= 30 && dia % 10 === 0 ? dia / 10 : Math.floor(dia / 10);
          const matchNumOrWord = (fullN, shortN) => {
            if (new RegExp(`\\b${fullN}\\b`).test(normObjEvidence)) return true;
            if (shortN >= 5 && shortN <= 25 && new RegExp(`\\b${shortN}\\b`).test(normObjEvidence)) return true;
            const words = [...getSpokenPtWords(fullN), ...getSpokenPtWords(shortN)];
            return words.some(w => new RegExp(`\\b${w}\\b`).test(normObjEvidence));
          };
          return matchNumOrWord(sys, sysShort) && matchNumOrWord(dia, diaShort);
        }
        const nums = primaryChunk.match(/\b\d+(?:\.\d+)?\b/g) || [];
        if (nums.length === 0) return true;
        return nums.some(n => hasSpokenNumberMatch(n, primaryChunk));
      };

      const isVitalLabelRe = /^(PA|FC|FR|Tax|SpO2|HGT|Peso(?:\s+referid[oa])?|Altura(?:\/Comprimento)?|Estatura(?:\/Comprimento)?|Comprimento|IMC(?:\s*\([^)]*\))?|PC(?:\s*\([^)]*\))?|Per[íi]metro\s+cef[áa]lico(?:\s*\([^)]*\))?|Circunfer[êe]ncia(?:\s+[A-Za-zÀ-ÿ]+)?|AU|BCF)\s*:/i;
      const isUnexaminedPlaceholder = (str) => {
        const s = String(str || '').trim();
        if (!s) return false;
        if (/N[ãa]o\s+realizado\s+teste\s+do\s+(?:olho\s+vermelho|cora[çc][ãa]ozinho)/i.test(s)) return false;
        return /\b(?:n[ãa]o\s+(?:aferid[oa]s?|examinad[oa]s?|avaliad[oa]s?|documentad[oa]s?|mencionad[oa]s?|informad[oa]s?|descrit[oa]s?|coletad[oa]s?|citad[oa]s?|evolu[íi]d[oa]s?|realizad[oa]s?|consta|verificad[oa]s?|mensurad[oa]s?|relatad[oa]s?)|sem\s+(?:registro|dados|informa[çc][ãa]o|descri[çc][ãa]o|aferi[çc][ãa]o)|na\s+transcri[çc][ãa]o|no\s+[áa]udio)\b/i.test(s);
      };
      const isGenericNormalExamLine = (lnStr) => {
        const body = String(lnStr || '').replace(/^[^:\n]{2,40}:\s*/, '').trim();
        if (!body) return false;
        const hasPositiveOrAbnormalFinding = /\b(?:les[ãa]o|les[õo]es|eritema|hiperemi|p[áa]pul|placa|ves[íi]cul|bolha|crosta|prurigin|coceir|urtic[áa]ri|exantema|pet[ée]qui|edem|cacifo|sibilo|ronco|estertor|crepit|diminu[íi]d|abol|sopro|taqui|bradi|arritm|dor\b|doloros|defesa|descompress|blumberg|murphy|giordano|visceromegalia\s+presente|hepatomegalia|esplenomegalia|massa|n[óo]dulo|exsudato|secre[çc][ãa]o|abaulament|perfura|cer[úu]men|hipertrofi|linfonodomegalia|icter[íi]ci|cianose|desidrat|hipocorad|prostrad|febril|broto\s+mam[áa]rio|ginecomastia|varizes|[úu]lcera|ferida|hematoma|equimose|deformidade|limita[çc][ãa]o|crepita[çc][ãa]o|positiv|alterad|presente|discret|moderad|intens|difus|localizad)\b/i.test(body);
        if (hasPositiveOrAbnormalFinding) return false;
        return /\b(?:sem\s+altera|normal|preservad|aus[êe]ncia\s+de|sem\s+ru[íi]dos|mvud|rcr|bnf|sem\s+sopros|plano,?\s*fl[áa]cido,?\s*indolor|sem\s+visceromegalias|sem\s+edema|panturrilhas?\s+livres|transl[úu]cid|sem\s+abaulament|sem\s+exsudato|sem\s+hiperemia|sem\s+sinais\s+de)\b/i.test(body);
      };

      const rescuedExamsFromObj = [];
      const normalizedObjLines = objBody.split('\n').map(l => {
        let ln = l.trim().replace(/^[-•*]\s*/, '');
        if (!ln) return '';
        // Resgata linhas de exames (ex.: "LABS 03/12/2026: ...") que a IA tenha jogado por engano no OBJETIVO
        if (/^LABS\b(?:\s+\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)?\s*:/i.test(ln) || /^(?:US|USG|ECOGRAFIA|ULTRASSONOGRAFIA|TC|TOMOGRAFIA|RX|RAIO-?X|RM|RESSON[ÂA]NCIA|ECG|ECOCARDIO|EDA)\b[^:\n]*:/i.test(ln)) {
          rescuedExamsFromObj.push(`- ${ln}`);
          return '';
        }
        // Remove incondicionalmente status administrativo/regulatório jogado por engano no OBJETIVO (ex.: "GERCON: ...")
        if (/^(?:GERCON|SISREG|Regula[çc][ãa]o|Encaminhamentos?|Agendamentos?|Fila(?:\s+de\s+espera)?|Consultas?\s+(?:agendadas?|autorizadas?|em\s+fila)|Status\s+regulat[óo]rio)\s*:/i.test(ln)) {
          return '';
        }
        // Remove incondicionalmente frases meta-placeholder ("PA: Não aferida", "AP: Não examinado / Não documentado na transcrição", etc.)
        if (isUnexaminedPlaceholder(ln)) {
          return '';
        }
        // Padroniza ectoscopia normal expandida por extenso para "BEG, LOC, MUC" (no 'geral', a reconciliação por componente abaixo decide BEG/REG/MEG, LOC e MUC ou "Não referido / não examinado" em teleconsulta)
        const hasAbnormalEctoscopy = /\b(?:REG|MEG|regular|mau\s+estado|hipocorad|descorad|p[áa]lid|desidratad|desorientad|confus|sonolent|prostrad|acamad|restrit[oa]\s+ao\s+leito|ict[ée]ric|cian[óo]tic|febril|dispneic|taquipneic|choros|ansios|agitad|irritad|emagrecid|desnutrid|caqu[ée]tic|torporos|let[áa]rgic|hipoativ|ast[êe]nic|sudoreic|gemente|secas|ressecad|f[áa]cies\s+de\s+dor)\b/i.test(ln);
        if (!isPueri && !hasAbnormalEctoscopy && !/\d/.test(ln) && /^(?:Bom\s+estado\s+geral|BEG\s*,\s*LOC\s*,\s*(?:MUC\b|corad|hidratad|mucosas))$/i.test(ln)) {
          if (templateId === 'geral' ? isExplicitlyUnexaminedConsult : (hasEvidenceToAudit && !hasAnyPhysicalExamEvidence)) {
            return '';
          }
          ln = 'BEG, LOC, MUC';
        }
        // Padroniza rótulos por extenso para as siglas fixas
        ln = ln
          .replace(/^(?:Ausculta\s+pulmonar|(?:Aparelho|Aparato|Sistema)\s+respirat[óo]rio)\s*:\s*/i, 'AP: ')
          .replace(/^(?:Ausculta\s+card[íi]aca|(?:Aparelho|Aparato|Sistema)\s+cardiovascular)\s*:\s*/i, 'AC: ')
          .replace(/^Per[íi]metro\s+cef[áa]lico(?:\s*\(PC\))?\s*:\s*/i, 'PC: ')
          .replace(/^Hidrata[çc][ãa]o\s*:\s*(?=Sem\s+sinais\s+de\s+desidrata)/i, '')
          .replace(/^Cabe[çc]a\s+e\s+Pesco[çc]o\s*:\s*(?=Fontanelas?)/i, '')
          .replace(/^Pele\s+e\s+Anexos\s*:\s*/i, 'Pele: ')
          .replace(/^Abd[ôo]men?\s*:\s*/i, 'ABD: ')
          .replace(/^Membros\s+inferiores\s*:\s*/i, 'MMII: ')
          .replace(/^Sistema\s+nervoso\s*:\s*/i, 'SN: ')
          .replace(/^Press[ãa]o\s+arterial\s*:\s*/i, 'PA: ')
          .replace(/^Glicemia\s+capilar\s*:\s*/i, 'HGT: ')
          .replace(/^Frequ[êe]ncia\s+card[íi]aca\s*:\s*/i, 'FC: ')
          .replace(/^Frequ[êe]ncia\s+respirat[óo]ria\s*:\s*/i, 'FR: ')
          .replace(/^Temperatura(?:\s+axilar)?\s*:\s*/i, 'Tax: ')
          .replace(/^Satura[çc][ãa]o(?:\s+de\s+O2)?\s*:\s*/i, 'SpO2: ');

        // Se a linha junta vários sinais vitais separados por "|" (ex.: "PA: 120/80 mmHg | FC: 74 bpm | Peso: 78 kg"),
        // audita CADA sinal vital individualmente, remove placeholders ("PA: Não aferida") e valores numéricos inventados!
        if (isVitalLabelRe.test(ln)) {
          const chunks = ln.split(/\s*\|\s*/);
          const keptChunks = [];
          for (const ch of chunks) {
            const cTrim = ch.trim();
            if (!cTrim || isUnexaminedPlaceholder(cTrim)) continue;
            const hasDigits = /\d/.test(cTrim);
            if (!hasDigits) {
              const valAfterColon = cTrim.replace(/^[^:]+:\s*/, '').trim();
              if (/^(?:mmhg|bpm|ipm|irpm|kg|g|cm|m|%|°c|mm|—|-+|–+|\.{2,}|\[[^\]]*\])?$/i.test(valAfterColon)) {
                continue;
              }
              keptChunks.push(cTrim);
              continue;
            }
            if (!hasEvidenceToAudit || hasUnparsedExamAttachment) {
              keptChunks.push(cTrim);
              continue;
            }
            // PC (Perímetro cefálico) exige menção explícita de PC/cabeça/perímetro cefálico + número no áudio/notas/Z-score
            const isPcLine = /^(?:PC|Per[íi]metro\s+cef[áa]lico)(?:\s*\([^)]*\))?\s*:/i.test(cTrim);
            const hasPcKeywordInEvidence = /\b(?:pc|perimetro\s+cefalico|perimetro\s+craniano|circunferencia\s+cefalica|cabeca|cabecinha)\b/i.test(normObjEvidence);
            if (isPcLine && !hasPcKeywordInEvidence) {
              console.warn('[Anti-Alucinação Objetivo] Removido PC sem menção no áudio/notas:', cTrim);
              continue;
            }
            // IMC pode ser calculado pela IA quando Peso e Altura foram citados — permite se Peso+Altura existirem ou o número existir
            const isImcComputed = /^IMC\s*:/i.test(cTrim) && /\bpeso\b|\bkg\b|\bquilo/i.test(normObjEvidence) && /\baltura\b|\bestatura\b|\bcomprimento\b|\b1[.,]\d{2}\b|\b\d{3}\s*cm\b|\b\d{2}[.,]\d\s*cm\b/i.test(normObjEvidence);
            if (isImcComputed || hasVitalNumberInEvidence(cTrim)) {
              keptChunks.push(cTrim);
            } else {
              console.warn('[Anti-Alucinação Objetivo] Removido sinal vital inventado sem lastro no áudio/notas:', cTrim);
              // Sinais vitais não aferidos hoje (incluindo AU/BCF ou PA) são omitidos em vez de deixarem "—".
            }
          }
          ln = keptChunks.join(' | ');
        }
        return ln;
      }).filter(ln => {
        if (!ln || isUnexaminedPlaceholder(ln)) return false;
        if (!hasEvidenceToAudit) return true;
        // Nunca remove achados positivos/alterados do exame físico! Só audita linhas genéricas normais ("boilerplate") sem lastro na consulta
        // Na Puericultura, também bloqueia manobras extras inventadas como Ortolani/Barlow normais quando não citadas
        if (isPueri && /\b(?:ortolani|barlow)\b/i.test(ln) && /\b(?:negativ|normal|ausente|sem\s+altera|est[áa]vei)/i.test(ln) && !/\b(?:positiv|alterad|estalido|click|lux[aá]vel|sublux[aá]vel|assimetr)\b/i.test(ln)) {
          if (!/\b(?:ortolani|barlow|quadril|anca|displasia|coxofemoral|perninha|coxa|manobras?\s+(?:de\s+)?(?:ortolani|barlow|do\s+quadril))\b/i.test(todayExamEvidence)) {
            return false;
          }
        }
        if (!isGenericNormalExamLine(ln)) return true;
        // Remove sistemas extras que a IA costuma inventar como "normais" quando NÃO foram citados no áudio nem nas notas
        if (/^SN\s*:/i.test(ln) && !/\b(?:men[íi]ng|rigidez|nuca|neurol[óo]g|reflexo|pupila|for[çc]a\s+muscular|marcha|glasgow|sensibilidade|parestesia|kernig|brudzinski)\b/i.test(todayExamEvidence)) {
          return false;
        }
        if (/^Pele\s*:/i.test(ln) && !/\b(?:pele|exantema|mancha|les[ãa]o|les[õo]es|pet[ée]quia|eritema|prurido|coceira|co[çc]ando|bolinha|caro[çc]o|vermelh|alergia|picada|brotoeja|pereba|costas|dorso|pesco[çc]o|perna|bra[çc]o|cut[âa]ne|dermat|descama|ferida|cicatriz|n[óo]dulo|p[áa]pula|ves[íi]cula|bolha|urtic[áa]ria|pomada|hidrocortisona|placa)\b/i.test(todayExamEvidence)) {
          return false;
        }
        if (/^Oroscopia\s*:/i.test(ln) && !/\b(?:garganta|oroscopia|orofaringe|am[íi]gdala|faringe|boca|abre\s+a\s+boca|olhar\s+a\s+garganta|vermelh|hiperemi|l[íi]ngua|abaixador|esp[áa]tula|exsudato|placa)\b/i.test(todayExamEvidence)) return false;
        if (/^Otoscopia\s*:/i.test(ln) && !/\b(?:ouvido|ouvidinho|olhar\s+o\s+ouvido|otoscopia|otosc[óo]pio|orelha|t[íi]mpano|membrana\s+timp[âa]nica|conduto|cer[úu]men|cerume|otalgia)\b/i.test(todayExamEvidence)) return false;
        if (/^(?:Olhos?|Exame\s+ocular|Ectoscopia\s+ocular|Oftalmoscopia)\s*:/i.test(ln) && !/\b(?:olho|olhos|ocular|vis[ãa]o|enxerg|acuidade|vista|c[óo]rnea|pupila|conjuntiva|catarata|arco\s+senil|oftalmo|l[áa]grima|lacrimej|col[íi]rio)\b/i.test(todayExamEvidence)) return false;
        if (/^(?:Tireoide|Pesco[çc]o|Cabe[çc]a\s+e\s+pesco[çc]o|Linfonodos)\s*:/i.test(ln) && !/\b(?:tireoide|pesco[çc]o|cervical|linfonodo|g[âa]nglio|n[óo]dulo|b[óo]cio|palpa[çc][ãa]o)\b/i.test(todayExamEvidence)) return false;
        if (/^Mamas?\s*:/i.test(ln) && !/\b(?:mama|mamas|seio|broto\s+mam[áa]rio|n[óo]dulo|mamilo|descarga\s+papilar|axila|ginecomastia)\b/i.test(todayExamEvidence)) return false;
        if (/^(?:Genit[áa]lia|Exame\s+ginecol[óo]gico|Toque\s+(?:retal|vaginal)|Especular)\s*:/i.test(ln) && !/\b(?:genit|vagina|vulva|colo|especul|toque|pr[óo]stata|p[êe]nis|test[íi]culo|escroto|corrimento|les[ãa]o\s+genital|preventivo|coleta)\b/i.test(todayExamEvidence)) return false;
        // Em SOAP Geral, VD, Interconsulta e LGBTQIAP+ (e Pré-Natal exceto ABD padrão), bloqueia segmentos físicos genéricos normais não examinados,
        // mas preserva AC/AP/ABD/MMII se houve registro explícito de exame físico geral realizado hoje!
        const hasGeneralPhysicalExamPhrase = /\b(?:exame\s+f[íi]sico(?:\s+(?:geral|normal|sem\s+altera[çc][õo]es|inocente|completo))?|vou\s+(?:te\s+)?examinar|vamos\s+examinar|deitar\s+na\s+maca|tudo\s+normal\s+no\s+exame|pulm[ãa]o\s+limpo|cora[çc][ãa]o\s+(?:bom|normal)|barriga\s+mole)\b/i.test(normObjEvidence);
        if (!isPueri) {
          if (/^AC\s*:/i.test(ln) && !hasGeneralPhysicalExamPhrase && !/\b(?:cora[çc][ãa]o|card[íi]ac|ausculta|sopro|ritmo|bulha|rcr|bnf|2t|ac\b|batimento|escutar|ouvir|cora[çc][ãa]ozinho|peitinho|pulso)\b/i.test(todayExamEvidence)) return false;
          if (/^AP\s*:/i.test(ln) && !hasGeneralPhysicalExamPhrase && !/\b(?:pulm[ãa]o|pulmonar|ausculta|respir|murm[úu]rio|sibilo|ronco|estertor|mv\+|mvud|sra|ap\b|tosse|falta\s+de\s+ar|dispneia|peito|respira|puxa\s+o\s+ar|solta\s+o\s+ar|chiado|catarro|peitinho|escutar)\b/i.test(todayExamEvidence)) return false;
          if (!isPrenatal && /^ABD\s*:/i.test(ln) && !hasGeneralPhysicalExamPhrase && !/\b(?:abd[ôo]m|barriga|palpa[çc][ãa]o|epig[áa]str|fossa\s+il[íi]aca|hipoc[ôo]ndrio|rha|visceromegal|blumberg|murphy|giordano|abd\b|deita|maca)\b/i.test(todayExamEvidence)) return false;
          if (/^MMII\s*:/i.test(ln) && !hasGeneralPhysicalExamPhrase && !/\b(?:mmii|membro[s]?\s+inferior|perna|tornozelo|p[ée]s?|edema|incha[çc]o|panturrilha|pulso[s]?\s+pedios|homans|cacifo)\b/i.test(todayExamEvidence)) return false;
          if (/^(?:Osteomuscular|Aparelho\s+locomotor|Articula[çc][õo]es|Coluna)\s*:/i.test(ln) && !/\b(?:joelho|ombro|punho|m[ãa]o|tornozelo|p[ée]|quadril|coluna|lombar|cervical|articula|mobilidade|for[çc]a|marcha|lasegue|phalen|tinel|edema|crepit|dor\s+a\s+palpa)\b/i.test(todayExamEvidence)) return false;
        }
        return true;
      });

      const reconcileGeralEctoscopyInObjLines = (linesArr) => {
        const cleanEvRaw = String(todayExamEvidence || '').replace(/^#\s*MUC\s*:[^\n]*/gim, ' ');
        const normStr = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const cleanEvNorm = normStr(cleanEvRaw);

        const isSystemLabelLine = (line) => /^(?:PA|FC|FR|Tax|SpO2|HGT|Peso(?:\s+referid[oa])?|Altura(?:\/Comprimento)?|Estatura(?:\/Comprimento)?|Comprimento|IMC(?:\s*\([^)]*\))?|PC(?:\s*\([^)]*\))?|Per[íi]metro\s+cef[áa]lico(?:\s*\([^)]*\))?|Circunfer[êe]ncia(?:\s+[A-Za-zÀ-ÿ]+)?|AU|BCF|AP|AC|ABD|MMII|SN|Pele|Extremidades|Ectoscopia(?:\s+ocular)?|Otoscopia|Oroscopia|Olhos?|Exame\s+(?:ocular|ginecol[óo]gico)|Oftalmoscopia|Cavidade\s+oral|Tireoide|Pesco[çc]o|Cabe[çc]a\s+e\s+pesco[çc]o|Linfonodos|Mamas?|Genit[áa]lia|Toque\s+(?:retal|vaginal)|Especular|Osteomuscular|Aparelho\s+locomotor|Articula[çc][õo]es|Coluna)\s*:/i.test(String(line || '').trim());

        const ectoLines = linesArr.filter(l => !isSystemLabelLine(l));
        const sysLines = linesArr.filter(l => isSystemLabelLine(l));

        if (isExplicitlyUnexaminedConsult) {
          const nonBaselineEcto = ectoLines.filter(l => !/^(?:BEG|LOC|MUC|Bom\s+estado\s+geral|L[úu]cid[oa]\s+e\s+orientad[oa]|Mucosas?\s+[úu]midas\s+e\s+coradas|[,;\s])+$/i.test(l.trim()));
          const kept = [...nonBaselineEcto, ...sysLines].filter(Boolean);
          return kept.length > 0 ? kept : ['Não referido / não examinado'];
        }

        const isSubjectiveOrHistoricalClause = (txt) => /\b(?:quadros?\s+de|episodios?\s+de|crises?\s+de|relata|relatou|refere|referiu|queixa(?:-?se)?|historic[oa]|antecedente|associa(?:ndo)?(?:\s+\w+){0,4}\s+a|em\s+casa|a\s+noite|fica\s+(?:muito\s+)?(?:agitad|confus|sonolent|prostrad)|ficou\s+(?:agitad|confus|sonolent|prostrad)|sonolencia\s+com|causou\s+sonolencia|efeito\s+colateral|sinto|sente|sentindo|vontade\s+de\s+(?:so\s+)?dormir|ansiedade|estresse|nervosismo)\b/i.test(txt || '');
        const hasObjectiveExamMarker = (txt) => /\b(?:ao\s+exame(?:\s+fisico)?|exame\s+fisico|ectoscopia|apresenta-?se|encontra-?se|paciente\s+(?:esta|chega|chegou)|no\s+momento|neste\s+momento|nota-?se|observo|observa-?se|mucosas?|estado\s+geral|glasgow|\breg\b|\bmeg\b)\b/i.test(txt || '');

        const findAffirmativeMatch = (normText, rawText, regex, opts = {}) => {
          if (!normText) return '';
          const requireObjectiveContext = Boolean(opts.requireObjectiveContext);
          const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
          const re = new RegExp(regex.source, flags);
          let m;
          while ((m = re.exec(normText)) !== null) {
            const rawBefore = normText.slice(Math.max(0, m.index - 85), m.index);
            let clause = rawBefore.split(/[.!?\n;\/]|(?:\b(?:mas|porem|entretanto|contudo)\b)/).pop() || '';
            if (clause.includes(',')) {
              const afterComma = clause.split(',').pop() || '';
              const beforeLastComma = clause.slice(0, clause.lastIndexOf(','));
              // Se após a vírgula inicia novo sujeito/verbo ou o trecho pré-vírgula já fechou outra negação (ex.: "sem febre, paciente desorientado"), não propaga negação
              if (/\b(?:paciente|crianca|ao\s+exame|nota-?se|apresenta|esta|encontra|fica|mucosas?|estado)\b/i.test(afterComma)
                || !/\b(?:nega|negou|negando|sem|ausencia\s+de|nao)\b/i.test(beforeLastComma)
                || /\b(?:febre|tosse|dor|queixas?|dispneia|vomito|diarreia)\b/i.test(beforeLastComma)) {
                clause = afterComma;
              }
            }
            if (/\b(?:nega|negou|negando|negativ[oa]|sem\b|ausencia\s+de|nao\s+(?:esta|apresenta|apresentou|tem|teve|refere|referiu|ha|mostra|parece|possui)|livre\s+de)\b/i.test(clause)) {
              continue;
            }
            if (requireObjectiveContext) {
              const afterMatch = normText.slice(m.index + m[0].length, m.index + m[0].length + 45).split(/[.!?\n;]/)[0] || '';
              const fullSentenceBefore = normText.slice(Math.max(0, m.index - 110), m.index).split(/[.!?\n;]/).pop() || '';
              const windowFull = `${fullSentenceBefore} ${m[0]} ${afterMatch}`;
              const lastSubjIdx = Math.max(
                fullSentenceBefore.search(/\b(?:quadros?\s+de|episodios?\s+de|crises?\s+de|relata|relatou|refere|referiu|queixa(?:-?se)?|historic[oa]|antecedente|associa(?:ndo)?(?:\s+\w+){0,4}\s+a|efeito\s+colateral|sonolencia\s+com|vontade\s+de)\b/i),
                fullSentenceBefore.search(/\bfic(?:a|ou)\s+(?:muito\s+)?(?:agitad|confus|sonolent|prostrad)\b/i)
              );
              const lastObjIdx = fullSentenceBefore.search(/\b(?:ao\s+exame(?:\s+fisico)?|exame\s+fisico|ectoscopia|apresenta-?se|encontra-?se)\b/i);
              if (lastSubjIdx >= 0 && lastObjIdx < lastSubjIdx) {
                continue;
              }
              if (isSubjectiveOrHistoricalClause(`${clause} ${m[0]} ${afterMatch}`) && lastObjIdx < 0) {
                continue;
              }
              if (!hasObjectiveExamMarker(windowFull)) {
                continue;
              }
            }
            if (rawText && normText.length === rawText.length) {
              return rawText.slice(m.index, m.index + m[0].length).trim();
            }
            return m[0].trim();
          }
          return '';
        };

        const objOnlyRaw = ectoLines.join('\n');
        const objOnlyNorm = normStr(objOnlyRaw);

        const megRe = /\b(?:meg\b|mau\s+estado\s+geral|pessimo\s+estado\s+geral|toxemiad[oa]|aspecto\s+toxemiad[oa]|estado\s+geral\s+(?:grave|comprometido|ruim|mau))\b/gi;
        const regRe = /\b(?:reg\b|regular\s+estado\s+geral|estado\s+geral\s+regular|queda\s+do\s+estado\s+geral|prostrad[oa]s?|prostracao)\b/gi;
        const locObjRe = /\b(?:desorientad[oa]s?(?:\s+(?:no|em)\s+(?:tempo|espaco)(?:\s+e\s+(?:no|em\s+)?(?:tempo|espaco))?)?|agitad[oa]s?\s+e\s+confus[oa]s?|confus[oa]s?(?:\s+mentalmente)?|confusao\s+mental|torporos[oa]s?|torpor\b|comatos[oa]s?|coma\b|agitad[oa]s?(?:\s+psicomotor)?|agitacao\s+psicomotora|letargic[oa]s?|letargia\b|sonolent[oa]\s+(?:ao\s+exame|na\s+consulta|durante\s+o\s+exame)|rebaixamento\s+(?:do\s+nivel\s+de\s+)?consciencia|glasgow\s*(?:<|menor\s+que|de|=)?\s*(?:[3-9]|1[0-4])\b|alteracao\s+(?:de|no)\s+(?:glasgow|nivel\s+de\s+consciencia|coerencia)|discurso\s+incoerente)\b/gi;
        const locInObjRe = /\b(?:desorientad[oa]s?(?:\s+(?:no|em)\s+(?:tempo|espaco)(?:\s+e\s+(?:no|em\s+)?(?:tempo|espaco))?)?|agitad[oa]s?\s+e\s+confus[oa]s?|confus[oa]s?(?:\s+mentalmente)?|confusao\s+mental|torporos[oa]s?|torpor\b|comatos[oa]s?|coma\b|agitad[oa]s?(?:\s+psicomotor)?|agitacao\s+psicomotora|letargic[oa]s?|letargia\b|sonolent[oa]s?|rebaixamento\s+(?:do\s+nivel\s+de\s+)?consciencia|glasgow\s*(?:<|menor\s+que|de|=)?\s*(?:[3-9]|1[0-4])\b|alteracao\s+(?:de|no)\s+(?:glasgow|nivel\s+de\s+consciencia|coerencia)|discurso\s+incoerente)\b/gi;
        const mucRe = /\b(?:(?:mucosas?\s+)?(?:hipocorad[oa]s?|descorad[oa]s?|palid[oa]s?|secas?|ressecad[oa]s?|desidratad[oa]s?|icteric[oa]s?|cianotic[oa]s?)(?:\s*\d\s*\+\s*\/\s*4\s*\+|\s*\+\/\s*4\+)?|palidez(?:\s+cutaneo-?mucosa)?|desidratacao|ictericia|cianose)\b/gi;

        const evMegMatch = findAffirmativeMatch(cleanEvNorm, cleanEvRaw, megRe, { requireObjectiveContext: true });
        const evRegMatch = findAffirmativeMatch(cleanEvNorm, cleanEvRaw, regRe, { requireObjectiveContext: true });
        const objMegMatch = findAffirmativeMatch(objOnlyNorm, objOnlyRaw, megRe);
        const objRegMatch = findAffirmativeMatch(objOnlyNorm, objOnlyRaw, regRe);
        const isSubjectiveOnlyStem = (stemRe) => {
          const m = cleanEvNorm.match(stemRe);
          if (!m) return false;
          return isSubjectiveOrHistoricalClause(cleanEvNorm.slice(Math.max(0, m.index - 85), m.index + m[0].length + 40));
        };
        const hasMeg = Boolean(evMegMatch || (objMegMatch && (!hasEvidenceToAudit || !isSubjectiveOnlyStem(/\b(?:mau\s+estado|toxemiad)/i))));
        const hasReg = !hasMeg && Boolean(evRegMatch || (objRegMatch && (!hasEvidenceToAudit || !isSubjectiveOnlyStem(/\b(?:prostrad|prostrac|queda\s+do\s+estado)/i))));
        const begToken = hasMeg ? 'MEG' : (hasReg ? 'REG' : 'BEG');

        const evLocMatch = findAffirmativeMatch(cleanEvNorm, cleanEvRaw, locObjRe, { requireObjectiveContext: true });
        const objLocMatch = findAffirmativeMatch(objOnlyNorm, objOnlyRaw, locInObjRe);
        const locFinding = evLocMatch || ((objLocMatch && (!hasEvidenceToAudit || !isSubjectiveOrHistoricalClause(cleanEvNorm))) ? objLocMatch : '');

        const evMucMatch = findAffirmativeMatch(cleanEvNorm, cleanEvRaw, mucRe, { requireObjectiveContext: true });
        const objMucMatch = findAffirmativeMatch(objOnlyNorm, objOnlyRaw, mucRe);
        const mucFinding = evMucMatch || ((objMucMatch && (!hasEvidenceToAudit || !isSubjectiveOnlyStem(/\b(?:hipocorad|descorad|palid|palidez|desidrat|icteric|cianot)/i))) ? objMucMatch : '');

        const stripLeadingPatientPrefix = (s) => String(s || '').replace(/^paciente\s+/i, '').trim();
        const locClean = stripLeadingPatientPrefix(locFinding);
        const mucClean = stripLeadingPatientPrefix(mucFinding);

        const extraEctoTokens = [];
        const seenNormTokens = new Set();
        const pushUniqueExtra = (tok) => {
          const cleanTok = String(tok || '').trim();
          if (!cleanTok) return;
          const nt = normStr(cleanTok);
          if (!nt || seenNormTokens.has(nt)) return;
          // Ignora siglas base ou substitutos que serão montados na linha principal de forma limpa
          if (/^(?:beg|reg|meg|loc|muc|bom\s+estado\s+geral|regular\s+estado\s+geral|mau\s+estado\s+geral|lucid[oa]\s+e\s+orientad[oa]|mucosas?\s+umidas\s+e\s+coradas|normocorad[oa]s?|hidratad[oa]s?)$/i.test(nt)) return;
          // Impede que alucinações subjetivas descartadas (ex.: "agitado" / "sonolento") vazem como token extra
          if (!locClean && locInObjRe.test(nt)) {
            locInObjRe.lastIndex = 0;
            return;
          }
          locInObjRe.lastIndex = 0;
          if (!mucClean && mucRe.test(nt)) {
            mucRe.lastIndex = 0;
            return;
          }
          mucRe.lastIndex = 0;
          if (locClean && (nt === normStr(locClean) || normStr(locClean).includes(nt))) return;
          if (mucClean && (nt === normStr(mucClean) || normStr(mucClean).includes(nt))) return;
          if (begToken !== 'BEG' && /^(?:queda\s+do\s+estado\s+geral|estado\s+geral\s+regular)$/i.test(nt)) return;
          seenNormTokens.add(nt);
          extraEctoTokens.push(cleanTok);
        };

        for (const el of ectoLines) {
          const chunks = String(el || '').split(/\s*,\s*/);
          for (const ch of chunks) pushUniqueExtra(ch);
        }

        const primaryParts = [
          begToken,
          locClean || 'LOC',
          mucClean || 'MUC',
          ...extraEctoTokens
        ];
        return [primaryParts.join(', '), ...sysLines];
      };

      const finalObjLines = (templateId === 'geral' && !isPueri)
        ? reconcileGeralEctoscopyInObjLines(normalizedObjLines)
        : normalizedObjLines;
      const rebuiltObjBody = finalObjLines.length > 0 ? finalObjLines.join('\n') : (isPueri ? objBody : 'Não referido / não examinado');
      let objReplacementTail = objTail;
      if (rescuedExamsFromObj.length > 0) {
        if (/EXAMES\s+COMPLEMENTARES/i.test(objTail)) {
          objReplacementTail = `${objTail}\n${rescuedExamsFromObj.join('\n')}`;
        } else {
          objReplacementTail = `\n\nEXAMES COMPLEMENTARES\n${rescuedExamsFromObj.join('\n')}${objTail}`;
        }
      }
      text = text.replace(objSectionMatch[0], `${objHeader}${rebuiltObjBody}${objReplacementTail}`);
    }

    // 3. Resgata qualquer Controle de HGT / Controle de PA domiciliar que tenha ido parar em OBJETIVO ou EXAMES COMPLEMENTARES
    // e move para o final do SUBJETIVO (antes do normalizador de exames para nunca ser alterado/descartado)
    const isHomeHgtLineRe = /^(?:[-•*]\s*)?(?:Controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:HGT|glic[êe]mico|de\s+glicemia(?:\s+capilar)?)|Perfil\s+glic[êe]mico|HGT\s+domiciliar|HGTs|Glicemias?\s+capilar(?:es)?\s+domiciliar(?:es)?|Dextro(?:s)?\s+domiciliar(?:es)?)\s*[:\-]\s*(.+)$/i;
    const isHomePaLineRe = /^(?:[-•*]\s*)?(?:Controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:PA|press[ãa]o(?:\s+arterial)?|press[óo]rico)|MRPA|PA\s+domiciliar|Press[ãa]o(?:\s+arterial)?\s+domiciliar|PAs\s+domiciliar(?:es)?)\s*[:\-]\s*(.+)$/i;
    const isHomeSummaryLineRe = /(?:m[ée]dias?\s+domiciliar(?:es)?|aferi[çc][õo]es?\s+domiciliar(?:es)?|caderneta\s+de|em\s+domic[íi]lio).*\b(?:PA|press[ãa]o|HGT|glicemia|mmHg|mg\/dL)\b|\b(?:PA|press[ãa]o|HGT|glicemia)\b.*(?:m[ée]dias?\s+domiciliar(?:es)?|aferi[çc][õo]es?\s+domiciliar(?:es)?|em\s+domic[íi]lio)/i;

    const appendLineToSubjetivo = (evoText, lineToInsert) => {
      if (!lineToInsert || !/(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i.test(evoText)) return evoText;
      const objBoundary = evoText.match(/(\n\s*(?:\d+\.\s*)?OBJETIVO\b)/i);
      if (objBoundary) {
        const beforeObj = evoText.slice(0, objBoundary.index).trimEnd();
        const fromObj = evoText.slice(objBoundary.index);
        return `${beforeObj}\n${lineToInsert.trim()}${fromObj}`;
      }
      return evoText;
    };

    const formatRescuedControlLine = (rawLine) => {
      const cleaned = rawLine.trim().replace(/^[-•*]\s*/, '');
      const hm = cleaned.match(isHomeHgtLineRe);
      if (hm) return `Controle de HGT: ${hm[1].trim()}`;
      const pm = cleaned.match(isHomePaLineRe);
      if (pm) return `Controle de PA: ${pm[1].trim()}`;
      return cleaned;
    };

    const rescuedFromObjOrExams = [];
    if (/(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i.test(text)) {
      // 3a. Verifica no bloco OBJETIVO
      const objBlockMatch = text.match(/((?:^|\n)OBJETIVO\s*\n)([\s\S]*?)(\n\s*(?:EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA|AVALIAÇÃO|CONDUTA|PLANO)\b|$)/i);
      if (objBlockMatch) {
        const keptObj = [];
        for (const l of (objBlockMatch[2] || '').split('\n')) {
          const tr = l.trim();
          if (tr && (isHomeHgtLineRe.test(tr) || isHomePaLineRe.test(tr) || isHomeSummaryLineRe.test(tr))) {
            rescuedFromObjOrExams.push(formatRescuedControlLine(tr));
          } else {
            keptObj.push(l);
          }
        }
        if (rescuedFromObjOrExams.length > 0) {
          text = text.replace(objBlockMatch[0], `${objBlockMatch[1]}${keptObj.join('\n').trim()}${objBlockMatch[3]}`);
        }
      }

      // 3b. Verifica no bloco EXAMES COMPLEMENTARES (caso a IA tenha jogado Controle de HGT/PA lá)
      const examsBlockMatch = text.match(/(\nEXAMES\s+COMPLEMENTARES\s*\n)([\s\S]*?)(\n\s*(?:ULTRASSONOGRAFIA|AVALIAÇÃO|CONDUTA|PLANO)\b|$)/i);
      if (examsBlockMatch) {
        const keptExams = [];
        let movedAnyExamLine = false;
        for (const l of (examsBlockMatch[2] || '').split('\n')) {
          const tr = l.trim();
          if (tr && (isHomeHgtLineRe.test(tr) || isHomePaLineRe.test(tr))) {
            rescuedFromObjOrExams.push(formatRescuedControlLine(tr));
            movedAnyExamLine = true;
          } else {
            keptExams.push(l);
          }
        }
        if (movedAnyExamLine) {
          const remainingExams = keptExams.join('\n').trim();
          if (remainingExams) {
            text = text.replace(examsBlockMatch[0], `${examsBlockMatch[1]}${remainingExams}${examsBlockMatch[3]}`);
          } else {
            text = text.replace(examsBlockMatch[0], `${examsBlockMatch[3]}`);
          }
        }
      }

      for (const rescuedLine of rescuedFromObjOrExams) {
        if (!text.toLowerCase().includes(rescuedLine.toLowerCase())) {
          text = appendLineToSubjetivo(text, rescuedLine);
        }
      }
    }

    text = enforcePreviousHeaderAndExams(text, previousConsultationText, templateId, soapSubtypeHeader, patientAge, patientSex, rawTranscript, vdVisitDate, quickNotes, zScoreSummary, hasAttachedExams, preTranscribedExamsText, isPosteriorFlag, posteriorDateStr, posteriorTimeStr);

    // 3.1 Garantia determinística de importação do Controle de HGT e Controle de PA descritos nas Anotações Rápidas
    if (quickNotes && quickNotes.trim() && /(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\b/i.test(text)) {
      const extractTypedHomeControls = (notesRaw) => {
        const noteLines = String(notesRaw || '').split(/\r?\n/);
        const hgtItems = [];
        const paItems = [];
        let activeMode = null; // 'hgt' | 'pa' | null
        let activeBuffer = [];

        const flushActive = () => {
          if (!activeMode || activeBuffer.length === 0) {
            activeMode = null;
            activeBuffer = [];
            return;
          }
          const joined = activeBuffer.map(s => s.trim()).filter(Boolean).join(' | ');
          if (joined) {
            if (activeMode === 'hgt') hgtItems.push(joined);
            else if (activeMode === 'pa') paItems.push(joined);
          }
          activeMode = null;
          activeBuffer = [];
        };

        const isUnrelatedNewHeader = (s) => /^(?:[-•*]\s*)?(?:LABS\b|EXAMES\b|US\b|USG\b|TC\b|RX\b|RM\b|ECG\b|ECO\b|OBJETIVO\b|AVALIA[ÇC][ÃA]O\b|CONDUTA\b|PLANO\b|AP\s*:|AC\s*:|ABD\s*:|MMII\s*:|FC\s*:|FR\s*:|SpO2\s*:|Tax\s*:|Peso\s*:|Altura\s*:|IMC\s*:|PC\s*:|AU\s*:|BCF\s*:|#|PA\s*:\s*\d{2,3}\s*[\/x×]\s*\d{2,3}\s*(?:mmhg)?\s*$)/i.test(s);
        const hgtHeaderRe = /^(?:[-•*]\s*)?(?:Controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:HGT|glic[êe]mico|de\s+glicemia(?:\s+capilar)?)|Perfil\s+glic[êe]mico|HGT\s+domiciliar|HGTs|Glicemias?\s+capilar(?:es)?|Dextro(?:s)?)\s*[:\-]?\s*(.*)$/i;
        const paHeaderRe = /^(?:[-•*]\s*)?(?:Controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:PA|press[ãa]o(?:\s+arterial)?|press[óo]rico)|MRPA|PA\s+domiciliar|Press[ãa]o(?:\s+arterial)?\s+domiciliar|PAs)\s*[:\-]?\s*(.*)$/i;

        for (const rawLine of noteLines) {
          const ln = rawLine.trim();
          if (!ln) {
            flushActive();
            continue;
          }

          const hgtExplicit = ln.match(hgtHeaderRe);
          const hgtInlineMulti = !hgtExplicit && ln.match(/^(?:[-•*]\s*)?HGT\s*[:\-]?\s*(.+)$/i);
          const isHgtInlineControl = Boolean(
            hgtInlineMulti && (
              /\b(?:jejum|p[óo]s|pr[ée]|almo[çc]o|caf[ée]|jantar|deitar|madrugada|manh[ãa]|tarde|noite|domiciliar|m[ée]dia)\b/i.test(hgtInlineMulti[1])
              || ((hgtInlineMulti[1].match(/\b\d{2,3}\b/g) || []).length >= 2)
            )
          );

          const paExplicit = ln.match(paHeaderRe);
          const paInlineMulti = !paExplicit && ln.match(/^(?:[-•*]\s*)?PA\s*[:\-]?\s*(.+)$/i);
          const isPaInlineControl = Boolean(
            paInlineMulti && (
              /\b(?:domiciliar|m[ée]dia|mrpa|manh[ãa]|noite|tarde|caderneta)\b/i.test(paInlineMulti[1])
              || ((paInlineMulti[1].match(/\b\d{2,3}\s*[\/x×]\s*\d{2,3}\b/g) || []).length >= 2)
            )
          );

          if (hgtExplicit || isHgtInlineControl) {
            flushActive();
            activeMode = 'hgt';
            const content = (hgtExplicit ? hgtExplicit[1] : hgtInlineMulti[1] || '').trim();
            if (content) activeBuffer.push(content);
            continue;
          }
          if (paExplicit || isPaInlineControl) {
            flushActive();
            activeMode = 'pa';
            const content = (paExplicit ? paExplicit[1] : paInlineMulti[1] || '').trim();
            if (content) activeBuffer.push(content);
            continue;
          }

          if (activeMode) {
            if (isUnrelatedNewHeader(ln)) {
              flushActive();
              continue;
            }
            const looksLikeHgtContinuation = activeMode === 'hgt' && (/\d{2,3}/.test(ln) || /\b(?:jejum|p[óo]s|pr[ée]|almo[çc]o|caf[ée]|jantar|deitar|madrugada|hipo|hiper|sem\s+hipo)/i.test(ln));
            const looksLikePaContinuation = activeMode === 'pa' && (/\d{2,3}\s*[\/x×]\s*\d{2,3}/.test(ln) || /\b(?:manh[ãa]|tarde|noite|m[ée]dia|pico|mmhg)\b/i.test(ln));
            if (looksLikeHgtContinuation || looksLikePaContinuation) {
              activeBuffer.push(ln.replace(/^[-•*]\s*/, ''));
            } else {
              flushActive();
            }
          }
        }
        flushActive();

        return {
          hgt: hgtItems.join(' | ').trim(),
          pa: paItems.join(' | ').trim()
        };
      };

      const typedControls = extractTypedHomeControls(quickNotes);
      const subjBlock = text.match(/(?:^|\n)\s*(?:\d+\.\s*)?SUBJETIVO\s*\n([\s\S]*?)(?=\n\s*(?:\d+\.\s*)?(?:OBJETIVO|EXAMES|ULTRASSONOGRAFIA|AVALIAÇÃO|CONDUTA)\b|$)/i);
      const subjBodyNow = subjBlock ? subjBlock[1] : '';

      const hasValuesRepresented = (sourceVal, targetText) => {
        const nums = Array.from(new Set((sourceVal.match(/\b\d{2,3}\b/g) || [])));
        if (nums.length === 0) return false;
        const foundCount = nums.filter(n => new RegExp(`\\b${n}\\b`).test(targetText)).length;
        return foundCount >= Math.ceil(nums.length * 0.5);
      };

      if (typedControls.hgt) {
        const alreadyHasHgt = /\b(?:controle\s+de\s+hgt|hgt|glicemia[s]?\s+capilar|perfil\s+glic[êe]mico)\b/i.test(subjBodyNow)
          && (hasValuesRepresented(typedControls.hgt, subjBodyNow) || !/\d{2,3}/.test(typedControls.hgt));
        if (!alreadyHasHgt) {
          text = appendLineToSubjetivo(text, `Controle de HGT: ${typedControls.hgt}`);
        }
      }

      if (typedControls.pa) {
        const alreadyHasPa = /\b(?:controle\s+de\s+pa|controle\s+press[óo]rico|mrpa|pa\s+domiciliar|m[ée]dias?\s+domiciliar(?:es)?)\b/i.test(subjBodyNow)
          && (hasValuesRepresented(typedControls.pa, subjBodyNow) || !/\d{2,3}/.test(typedControls.pa));
        if (!alreadyHasPa) {
          text = appendLineToSubjetivo(text, `Controle de PA: ${typedControls.pa}`);
        }
      }
    }

    const extractedCodes = Array.isArray(existingCodes) ? [...existingCodes] : [];

    // Na Puericultura, garante que nunca apareça "# Alimentação:" ou "# Aleitamento:" no cabeçalho "#" inicial
    if (templateId === 'puericultura' || /CONSULTA DE PUERICULTURA/i.test(text)) {
      text = text.replace(/^#\s*(?:Aleitamento\s*\/\s*)?Alimenta[çc][ãa]o:[^\n]*\n?/gim, '');
    }

    // Captura qualquer "(CID-10: ... / CIAP-2: ...)" que esteja na Avaliação para colocar fora da evolução
    const lines = text.split('\n');
    lines.forEach(line => {
      const cidMatch = line.match(/^(?:-\s*)?([^(\n]+?)\s*\(((?:CID|CIAP)[^)]+)\)/i);
      if (cidMatch) {
        const label = `${cidMatch[2].trim()} — ${cidMatch[1].trim()}`;
        if (!extractedCodes.includes(label)) extractedCodes.push(label);
      }
    });

    // Remove os parênteses de CID/CIAP de dentro do texto da evolução
    text = text.replace(/\s*\((?:CID(?:-1[01])?|CIAP(?:-2)?)[^)]*\)/gi, '');

    // Remove traços ("- ") no início das linhas dos blocos AVALIAÇÃO e CONDUTA e evita duplicação de "Oriento sinais de alarme"
    let inAvaliacaoOrConduta = false;
    const allLines = text.split('\n');
    const hasDetailedAlarmLine = allLines.some(l => /Oriento sinais de alarme\s*\(/i.test(l));

    const cleanedLines = [];
    let currentSectionName = '';
    for (let rawLine of allLines) {
      const trimmed = rawLine.trim();
      if (/^(?:\d+\.\s*)?(?:AVALIA[ÇC][ÃA]O|CONDUTA|PLANO)\s*:?\s*$|^>>\s*PEND[ÊE]NCIAS/i.test(trimmed)) {
        inAvaliacaoOrConduta = true;
        currentSectionName = trimmed.toUpperCase();
        if (!/^>>\s*PEND[ÊE]NCIAS/i.test(trimmed)) {
          cleanedLines.push(trimmed.replace(/\s*:\s*$/, '').toUpperCase());
        } else {
          cleanedLines.push(rawLine);
        }
        continue;
      }
      if (/^(?:\d+\.\s*)?(?:SUBJETIVO|OBJETIVO|EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA|RASTREAMENTOS|SOROLOGIAS)/i.test(trimmed)) {
        inAvaliacaoOrConduta = false;
        currentSectionName = '';
      }
      if (inAvaliacaoOrConduta) {
        // Remove numeração ("1. ", "2. ", "1) ", etc.) e traços ("- ") para que fique em linhas limpas
        rawLine = rawLine.replace(/^\s*(?:\d+[\.\)]|-)\s*/, '');

        if (/AVALIA/i.test(currentSectionName)) {
          // Extrai códigos CID-10 / CIAP-2 soltos entre parênteses (ex.: "(E11)", "(H25 / H53.8)", "(I10)") e limpa ponto-e-vírgula final
          rawLine = rawLine.replace(/\s*\(\s*([A-Z]\d{2}(?:\.\d{1,2})?(?:\s*[\/,;]\s*[A-Z]\d{2}(?:\.\d{1,2})?)*)\s*\)/g, (_, codeStr) => {
            const cleanCode = codeStr.trim();
            const diagName = rawLine.replace(/\s*\([^)]*\)/g, '').replace(/\s*;\s*$/, '').trim();
            const label = diagName ? `${cleanCode} — ${diagName}` : cleanCode;
            if (!extractedCodes.some(c => c.includes(cleanCode))) {
              extractedCodes.push(label);
            }
            return '';
          });
          rawLine = rawLine.replace(/\s*;\s*$/, '').replace(/\s{2,}/g, ' ').trim();
        }

        if (/CONDUTA/i.test(currentSectionName)) {
          // Garante que qualquer resquício de narrador de 3ª pessoa ou particípio na conduta vire 1ª pessoa profissional médica
          rawLine = rawLine
            .replace(/^(?:O\s+)?M[ée]dico\s+prescreveu\s+/i, 'Prescrevo ')
            .replace(/^(?:O\s+)?M[ée]dico\s+orientou\s+/i, 'Oriento ')
            .replace(/^(?:O\s+)?M[ée]dico\s+refor[çc]ou\s+(?:orienta[çc][õo]es\s+sobre\s+)?/i, 'Reforço orientações sobre ')
            .replace(/^(?:O\s+)?M[ée]dico\s+solicitou\s+/i, 'Solicito ')
            .replace(/^Realizado\s+encaminhamento\s+/i, 'Encaminho ')
            .replace(/^Parabenizad[oa]\s+((?:a\s+)?(?:m[ãa]e|paciente|gestante|fam[íi]lia)|(?:o\s+)?(?:pai|paciente|familiar|cuidador(?:a)?))\b/i, 'Parabenizo $1')
            .replace(/^Explicado\s+((?:[àa]\s+)?(?:m[ãa]e|paciente|gestante|fam[íi]lia)|(?:ao\s+)?(?:pai|paciente|familiar|cuidador(?:a)?))\b/i, 'Explico $1')
            .replace(/^Orientad[ao]s?\s+manuten[çc][ãa]o\b/i, 'Oriento manutenção')
            .replace(/^Orientad[ao]s?\s+medidas\b/i, 'Oriento medidas')
            .replace(/^Orientad[ao]s?\s+sobre\b/i, 'Oriento sobre')
            .replace(/^Reiterad[ao]\s+(?:a\s+)?import[âa]ncia\b/i, 'Reitero a importância')
            .replace(/^Renovad[ao]\s+receita\b/i, 'Renovo receita')
            .replace(/^Retorno\s+agendado\b/i, 'Agendo retorno')
            .replace(/^Agendad[ao]\s+retorno\b/i, 'Agendo retorno');

          // Garante que qualquer menção a renovação de MUC na Conduta seja escrita por extenso e nunca como #MUC
          rawLine = rawLine
            .replace(/renov(?:o|ada[s]?|ação)?\s+(?:de\s+)?receitas?\s+(?:de\s+uso\s+cont[íi]nuo\s+)?\(?conforme\s+#\s*MUC\)?/gi, 'Renovo medicações de uso contínuo')
            .replace(/renov(?:o|ada[s]?|ação)?\s+(?:de\s+)?(?:receitas?\s+)?#\s*MUC\b/gi, 'Renovo medicações de uso contínuo')
            .replace(/\s*\(#\s*MUC\)/gi, '')
            .replace(/#\s*MUC\b/gi, 'medicações de uso contínuo')
            .replace(/\(conforme\s+medicações\s+de\s+uso\s+contínuo\)/gi, 'de uso contínuo')
            .replace(/\(conforme\s+#\s*MUC\)/gi, 'de uso contínuo');

          // Bloqueia alucinação comum: se a IA escreveu "Renovo medicações de uso contínuo" mas o áudio/notas de hoje NÃO mencionam renovação/receita/uso contínuo, remove a linha
          if (/^Renovo\s+(?:receitas?\s+de\s+)?medica[çc][õo]es\s+de\s+uso\s+cont[íi]nuo\b/i.test(rawLine.trim())) {
            const todayEvidence = `${rawTranscript || ''}\n${quickNotes || ''}`;
            if (todayEvidence.trim().length >= 20 && !/\b(?:renov|receita|receitu[áa]rio|uso\s+cont[íi]nuo|mantenho|manter\s+(?:as?\s+)?medica|mesmos?\s+rem[ée]dio)/i.test(todayEvidence)) {
              continue;
            }
          }

          // Se já descreveu os sinais de alarme específicos, remove a frase genérica duplicada
          if (hasDetailedAlarmLine && /^Oriento sinais de alarme e(?:,\s*)? na presença/i.test(rawLine.trim())) {
            continue;
          }

          // Se a IA gerou múltiplas condutas coladas em texto corrido na mesma linha, quebra em linhas individuais!
          const splitSubActions = rawLine
            .replace(/(?<=[.!?])\s+(?=(?:Prescrevo|Oriento|Solicito|Encaminho|Renovo|Agendo|Explico|Parabenizo|Mantenho|Reforço|Ciente|Familiar)\b)/gi, '\n')
            .split('\n')
            .map(a => a.trim().replace(/^\s*(?:\d+[\.\)]|-)\s*/, ''))
            .filter(Boolean);

          if (splitSubActions.length > 1) {
            splitSubActions.forEach(action => cleanedLines.push(action));
            continue;
          }
        }
      }
      cleanedLines.push(rawLine);
    }

    let spacedText = cleanedLines.join('\n').trim();

    // Remove boilerplate genérico, placeholder de prompt ou clichê da seção PLANO (somente quando "PLANO" está sozinho em sua própria linha)
    spacedText = spacedText
      .replace(/\n+^[ \t]*PLANO[ \t]*\n+[ \t]*(?:\[Apenas se o m[ée]dico citou[^\]]*\]|Seguimento ambulatorial na APS(?: conforme necessidade cl[íi]nica)?\.?|Sem pend[êe]ncias(?: futuras)?\.?|Nenhuma a[çc][ãa]o futura espec[íi]fica\.?)[ \t]*$/gim, '')
      .replace(/\n+[ \t]*PLANO[ \t\n]*$/i, '');

    const cienteLineRe = /^(?:(?:Paciente|Familiar|Respons[áa]vel|Gestante|M[ãa]e|Pai|Cuidador(?:a)?)\s+)?ciente(?:,\s*concordante(?:\s+e\s+sem\s+d[úu]vidas)?|\s+e\s+concordante|\s+das?\s+orienta[çc][õo]es|\s+e\s+sem\s+d[úu]vidas)?\.?$/i;
    const explicitPlanPrefixRe = /^(?:Plano(?:\s+(?:futuro|de\s+seguimento|de\s+cuidados|terap[êe]utico\s+futuro|para\s+a?\s*pr[óo]xima\s+consulta))?|Planejamento(?:\s+futuro)?|Pr[óo]xima\s+consulta|No\s+pr[óo]ximo\s+retorno|A[çc][õo]es?\s+futuras?)\s*[:\-–]\s*/i;
    const stripExplicitPlanPrefix = (lineStr) => {
      const cleaned = String(lineStr || '').trim().replace(explicitPlanPrefixRe, '').trim();
      return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : String(lineStr || '').trim();
    };

    // Se a IA colocou ações da próxima consulta / seguimento futuro dentro de CONDUTA sem criar a seção PLANO, promove-as para PLANO automaticamente.
    // IMPORTANTE: Não usar "/m" com "([\s\S]*?)...$" (senão "$" casa o fim da primeira linha da CONDUTA e ignora o restante!).
    const condutaHdrMatch = spacedText.match(/^[ \t]*(?:\d+\.\s*)?CONDUTA[ \t]*$/im);
    const hasExistingPlanoHdr = /^[ \t]*(?:\d+\.\s*)?PLANO[ \t]*$/im.test(spacedText);

    if (!hasExistingPlanoHdr && condutaHdrMatch) {
      const condStart = condutaHdrMatch.index;
      const condHeader = `${condutaHdrMatch[0]}\n`;
      const condRestRaw = spacedText.slice(condStart + condutaHdrMatch[0].length).replace(/^\n+/, '');
      const pendMatch = condRestRaw.match(/\n+[ \t]*>>\s*PEND[ÊE]NCIAS[\s\S]*$/i);
      const condBody = pendMatch ? condRestRaw.slice(0, pendMatch.index) : condRestRaw;
      const pendSuffix = pendMatch ? condRestRaw.slice(pendMatch.index) : '';
      const condLines = condBody.split('\n');
      const keptCondLines = [];
      const extractedPlanLines = [];
      const isFuturePlanLine = (ln) => {
        const t = ln.trim();
        if (!t) return false;
        if (explicitPlanPrefixRe.test(t)) return true;
        if (/^(?:Agendo|Oriento|Marco)\s+retorno\b/i.test(t)
          && !/\b(?:na\s+pr[óo]xima|para\s+(?:solicitar|pedir|encaminhar|avaliar|reavaliar|checar|verificar|conferir|repetir|coletar|definir|reavalia[çc][ãa]o|avalia[çc][ãa]o|verifica[çc][ãa]o|checagem|ajuste|titula[çc][ãa]o|troca|desmame|resultado|exames))\b/i.test(t)) {
          return false;
        }
        return /\b(?:na\s+pr[óo]xima\s+consulta|em\s+pr[óo]xima\s+consulta|na\s+pr[óo]xima\s+avalia[çc][ãa]o|na\s+pr[óo]xima\s+visita|no\s+pr[óo]ximo\s+atendimento|na\s+consulta\s+seguinte|na\s+consulta\s+subsequente|no\s+pr[óo]ximo\s+retorno|no\s+pr[óo]ximo\s+acompanhamento|para\s+a\s+pr[óo]xima\s+consulta|segunda\s+etapa\s+da\s+triagem|M-CHAT-R\/F|para\s+definir\s+necessidade\s+de\s+(?:investiga|encaminh))\b/i.test(t)
          || /\b(?:no\s+retorno|em\s+retorno|ao\s+retorno|ap[óo]s\s+retorno)\b[^.\n]{0,75}\b(?:solicitar(?:ei)?|solicita[çc][ãa]o|pedir(?:ei)?|encaminhar(?:ei)?|encaminhamento|avaliar(?:ei)?|avalia[çc][ãa]o|reavaliar(?:ei)?|reavalia[çc][ãa]o|considerar(?:ei)?|iniciar(?:ei)?|trocar(?:ei)?|troca|ajustar(?:ei)?|ajuste|titular(?:ei)?|titula[çc][ãa]o|suspender(?:ei)?|suspens[ãa]o|desmame|repetir(?:ei)?|repeti[çc][ãa]o|checar|checagem|verificar|verifica[çc][ãa]o|conferir|definir|decidir|coletar|coleta|dosar|dosagem|revisar|revis[ãa]o|rastreamento|rastreio|exames?|resultados?)\b/i.test(t)
          || /^(?:Planejo|Programo|Fica\s+planejad[oa]|Fica\s+programad[oa]|Aguardar\s+resultado|Ap[óo]s\s+resultado|Com\s+(?:os?\s+)?resultados?|Trazer\s+(?:resultados?|exames?|controle|caderneta|mrpa)|Reavaliar\b|Reavalia[çc][ãa]o\b|Avaliar\s+(?:necessidade|indica[çc][ãa]o|desmame|suspens[ãa]o|introdu[çc][ãa]o|ajuste|troca|encaminhamento|manuten[çc][ãa]o|resultados?|exames?|controle|resposta)\b|Considerar\s+|Checar\s+(?:resultados?|exames?)|Verificar\s+(?:resultados?|exames?)|Conferir\s+(?:resultados?|exames?)|Repetir\s+(?:exames?|coleta|hemograma|tsh|glicemia|hba1c|creatinina|pot[áa]ssio|perfil)|Solicitarei\b|Encaminharei\b|Pedirei\b|Avaliarei\b|Reavaliarei\b|Considerarei\b|Iniciarei\b|Ajustarei\b|Acompanhar\s+(?:evolu[çc][ãa]o|resposta|fila|regula[çc][ãa]o|resultado)|Manter\s+seguimento\s+para)\b/i.test(t)
          || /\b(?:conforme\s+resultados?\s+(?:de|dos)\s+(?:exames?|imagem)|conforme\s+evolu[çc][ãa]o\s+d[oa]|ap[óo]s\s+resultados?\s+(?:de|dos)\s+exames?)\b/i.test(t)
          || /\b(?:se\s+(?:(?:os\s+)?sintomas\s+|(?:a\s+)?(?:queixa|dor|febre|dispneia|tosse)\s+|(?:o\s+)?quadro\s+)?(?:mantiver(?:em)?|persistir(?:em)?|retornar(?:em)?|piorar(?:em)?|continuar(?:em)?|n[ãa]o\s+(?:houver\s+melhora|melhorar(?:em)?))|caso\s+(?:(?:os\s+)?sintomas[^\n]{0,30})?(?:persista(?:m)?|mantenha(?:m)?|retorne(?:m)?|recidive(?:m)?|piore(?:m)?|n[ãa]o\s+melhore(?:m)?)|em\s+caso\s+de\s+(?:persist[êe]ncia|falha|refratariedade|n[ãa]o\s+melhora)|na\s+aus[êe]ncia\s+de\s+melhora)\b[^.\n]{0,100}\b(?:encaminh|solicit|pedir|pedirei|iniciar|iniciarei|trocar|trocarei|associar|associarei|ajust|indica[çc][ãa]o|investiga[çc][ãa]o|avaliar|avaliarei|reavaliar|reavaliarei|considerar|considerarei|exame|eda\b|endoscopia|fisioterapia|cirurgia|especialista|usg\b|tc\b|rm\b|bi[óo]psia)/i.test(t);
      };

      let seenCienteLine = false;
      for (const ln of condLines) {
        const tr = ln.trim();
        if (cienteLineRe.test(tr)) {
          seenCienteLine = true;
          keptCondLines.push(ln);
          continue;
        }
        // Qualquer linha de ação futura (ou linha clínica escrita DEPOIS de "Ciente, concordante e sem dúvidas." que não seja um simples "Retorno em X dias") vai para PLANO!
        if (isFuturePlanLine(ln) || (seenCienteLine && tr.length > 10 && !/^(?:Retorno|Agendo\s+retorno|Oriento\s+retorno|Marco\s+retorno)\b/i.test(tr))) {
          extractedPlanLines.push(stripExplicitPlanPrefix(tr));
        } else {
          keptCondLines.push(ln);
        }
      }
      // Mantém "Ciente, concordante e sem dúvidas." sempre como ÚLTIMA linha da CONDUTA (nunca no meio dela!)
      const cienteIdx = keptCondLines.findIndex(l => cienteLineRe.test(l.trim()));
      if (cienteIdx >= 0 && cienteIdx < keptCondLines.length - 1) {
        const [cienteLine] = keptCondLines.splice(cienteIdx, 1);
        keptCondLines.push(cienteLine);
      }
      if (extractedPlanLines.length > 0 && keptCondLines.some(l => l.trim().length > 0)) {
        spacedText = spacedText.slice(0, condStart)
          + `${condHeader}${keptCondLines.join('\n').trimEnd()}\n\n\nPLANO\n${extractedPlanLines.join('\n')}${pendSuffix}`;
      } else if (cienteIdx >= 0) {
        spacedText = spacedText.slice(0, condStart)
          + `${condHeader}${keptCondLines.join('\n').trimEnd()}${pendSuffix}`;
      }
    } else if (hasExistingPlanoHdr) {
      // Se PLANO já existe: move eventual "Ciente, concordante..." para o fim de CONDUTA e limpa prefixos redundantes "Plano:" dentro de PLANO
      const planHdrMatch = spacedText.match(/^[ \t]*(?:\d+\.\s*)?PLANO[ \t]*$/im);
      if (planHdrMatch) {
        const planStart = planHdrMatch.index;
        const planHeader = `${planHdrMatch[0]}\n`;
        const planRestRaw = spacedText.slice(planStart + planHdrMatch[0].length).replace(/^\n+/, '');
        const pendMatch = planRestRaw.match(/\n+[ \t]*>>\s*PEND[ÊE]NCIAS[\s\S]*$/i);
        const planBody = pendMatch ? planRestRaw.slice(0, pendMatch.index) : planRestRaw;
        const pendSuffix = pendMatch ? planRestRaw.slice(pendMatch.index) : '';
        const movedCienteLines = [];
        const cleanPlanLines = [];
        for (const pl of planBody.split('\n')) {
          const tr = pl.trim();
          if (!tr) continue;
          if (cienteLineRe.test(tr)) {
            movedCienteLines.push(tr);
          } else {
            cleanPlanLines.push(stripExplicitPlanPrefix(tr));
          }
        }
        let beforePlan = spacedText.slice(0, planStart).trimEnd();
        if (movedCienteLines.length > 0 && condutaHdrMatch) {
          beforePlan = `${beforePlan}\n${movedCienteLines.join('\n')}`;
        }
        if (cleanPlanLines.length > 0) {
          spacedText = `${beforePlan}\n\n\n${planHeader.trim().toUpperCase()}\n${cleanPlanLines.join('\n')}${pendSuffix}`;
        } else {
          spacedText = `${beforePlan}${pendSuffix}`;
        }
      }
    }

    // Garante espaçamento visual nítido entre os grandes blocos para colar no PEC / e-SUS.
    // IMPORTANTE: só reconhece o TÍTULO da seção quando ele está SOZINHO e em MAIÚSCULAS no início da linha.
    // (Nunca pode casar palavras comuns dentro de frases, como "avaliação dos marcos" ou "conduta".)
    spacedText = spacedText
      .replace(/\n*^[ \t]*(SUBJETIVO)[ \t]*$/gm, '\n\n\n$1')
      .replace(/\n*^[ \t]*(OBJETIVO(?:[ \t]*\(EXAME FÍSICO\))?)[ \t]*$/gm, '\n\n\n$1')
      .replace(/\n*^[ \t]*(EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA)[ \t]*$/gm, '\n\n\n$1')
      .replace(/\n*^[ \t]*(AVALIAÇÃO)[ \t]*$/gm, '\n\n\n$1')
      .replace(/\n*^[ \t]*(CONDUTA)[ \t]*$/gm, '\n\n\n$1')
      .replace(/\n*^[ \t]*(PLANO)[ \t]*$/gm, '\n\n\n$1')
      .replace(/\n*^[ \t]*(>>\s*PENDÊNCIAS[^\n]*)$/gm, '\n\n\n$1')
      .replace(/^\n+/, '');

    return { cleanText: spacedText, codes: extractedCodes };
  }

    const resolveRequestBodyForKey = async (body, targetKey, callOptions = {}) => {
      const targetKeyHash = getKeyShortHash(targetKey);
      const hasAnyFileUri = Array.isArray(body?.contents) && body.contents.some(c =>
        Array.isArray(c?.parts) && c.parts.some(p => p && p.fileData && p.fileData.fileUri)
      );
      if (!hasAnyFileUri) return body;

      const fileSourcesByUri = callOptions.fileSourcesByUri instanceof Map ? callOptions.fileSourcesByUri : null;
      const resolvedContents = [];
      for (const contentItem of body.contents) {
        if (!contentItem || !Array.isArray(contentItem.parts)) {
          resolvedContents.push(contentItem);
          continue;
        }
        const resolvedParts = [];
        for (const part of contentItem.parts) {
          if (part && part.fileData && part.fileData.fileUri) {
            const origUri = part.fileData.fileUri;
            const source = (fileSourcesByUri && fileSourcesByUri.get(origUri)) || uploadedFileSourceByUri.get(origUri);
            if (!source || source.ownerKeyHash === targetKeyHash) {
              resolvedParts.push(part);
              continue;
            }
            const mime = part.fileData.mimeType || source.mimeType || 'audio/webm';
            const sig = source.signature || computeBlobSignature(source.blob);
            if (source.blob && source.blob.size > 0 && source.blob.size <= 19 * 1024 * 1024 && callOptions.preferInlineOnRebind) {
              const inlineB64 = await blobToBase64(source.blob);
              resolvedParts.push({ inlineData: { mimeType: mime, data: inlineB64 } });
              continue;
            }
            const cacheKey = `${sig}|${targetKeyHash}`;
            const cachedEntry = geminiFileUriCacheBySignatureAndKey.get(cacheKey);
            let reboundUri = (cachedEntry && (Date.now() - cachedEntry.uploadedAt) < 40 * 3600 * 1000)
              ? cachedEntry.fileUri
              : '';
            if (!reboundUri && source.blob && source.blob.size > 0) {
              reboundUri = await uploadLargeFileToGeminiFileAPI(source.blob, mime, targetKey);
            }
            if (!reboundUri) {
              throw new Error('Não foi possível reenviar arquivo grande para a chave alternativa.');
            }
            resolvedParts.push({ fileData: { mimeType: mime, fileUri: reboundUri } });
          } else {
            resolvedParts.push(part);
          }
        }
        resolvedContents.push({ ...contentItem, parts: resolvedParts });
      }
      return { ...body, contents: resolvedContents };
    };

    // TODO: Conectar futuramente transporte PCM 16 kHz dedicado para Gemini Transcribe Live 1 / Gemini Transcribe 1
    async function callGeminiLiveWebSocket(requestBody, apiKey, modelName, onStatusUpdate) {
    const hasEncapsulatedAudio = Array.isArray(requestBody?.contents) && requestBody.contents.some(c =>
      Array.isArray(c?.parts) && c.parts.some(p => {
        const mime = String(p?.inlineData?.mimeType || p?.fileData?.mimeType || '').toLowerCase();
        return mime.startsWith('audio/') && !/^audio\/(?:pcm|l16)/i.test(mime);
      })
    );
    if (hasEncapsulatedAudio) {
      return Promise.reject(new Error('Live WebSocket BidiGenerateContent bloqueado para áudio encapsulado (WebM/WAV/MP4).'));
    }
    return new Promise((resolve, reject) => {
      const cleanModel = String(modelName || '').replace(/^models\//, '').trim();
      const wsUrl = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`;

      let ws;
      try {
        ws = new WebSocket(wsUrl);
      } catch (err) {
        return reject(err);
      }

      let accumulatedText = '';
      let isSetupDone = false;
      let hasFinished = false;
      let receivedTurnComplete = false;

      const timer = setTimeout(() => {
        if (!hasFinished) {
          hasFinished = true;
          try { ws.close(); } catch (_) {}
          // Nunca aceita transcrição cortada/incompleta em caso de timeout
          reject(new Error(`Timeout na comunicação WebSocket Live API com modelo ${cleanModel}`));
        }
      }, 60000);

      ws.onopen = () => {
        if (onStatusUpdate) onStatusUpdate(`⚡ Conectado ao ${formatModelName(cleanModel)} (Live)...`);
        const setupMsg = {
          setup: {
            model: `models/${cleanModel}`,
            generationConfig: {
              responseModalities: ['TEXT']
            },
            ...(requestBody?.systemInstruction ? { systemInstruction: requestBody.systemInstruction } : {})
          }
        };
        try {
          ws.send(JSON.stringify(setupMsg));
        } catch (sendErr) {
          clearTimeout(timer);
          reject(sendErr);
        }
      };

      ws.onmessage = (event) => {
        try {
          const rawData = event.data;
          if (typeof rawData !== 'string') return;
          const msg = JSON.parse(rawData);

          if (msg.error) {
            if (!hasFinished) {
              hasFinished = true;
              clearTimeout(timer);
              try { ws.close(); } catch (_) {}
              reject(new Error(msg.error.message || `Erro Live API (${cleanModel})`));
            }
            return;
          }

          // 1. Confirmação do Setup pelo Google
          if (msg.setupComplete && !isSetupDone) {
            isSetupDone = true;
            if (onStatusUpdate) onStatusUpdate(`🎙️ Processando com ${formatModelName(cleanModel)}...`);

            const userContent = (requestBody.contents || [])[0];
            const parts = userContent?.parts || [];

            // A) Envia chunks de áudio se presentes (fatiados em 24KB para fluxo contínuo e sem estouro de frame no WebSocket)
            for (const p of parts) {
              if (p.inlineData && p.inlineData.data) {
                const rawBase64 = p.inlineData.data;
                const chunkSize = 24576; // 24KB por pedaço
                for (let offset = 0; offset < rawBase64.length; offset += chunkSize) {
                  const slice = rawBase64.slice(offset, offset + chunkSize);
                  ws.send(JSON.stringify({
                    realtimeInput: {
                      mediaChunks: [{
                        mimeType: p.inlineData.mimeType || 'audio/webm',
                        data: slice
                      }]
                    }
                  }));
                }
              }
            }

            // B) Envia instruções / texto / prompt no turno do usuário
            const textParts = parts.filter(p => p.text).map(p => ({ text: p.text }));
            if (textParts.length > 0) {
              ws.send(JSON.stringify({
                clientContent: {
                  turns: [{
                    role: 'user',
                    parts: textParts
                  }],
                  turnComplete: true
                }
              }));
            } else {
              ws.send(JSON.stringify({
                clientContent: {
                  turns: [{
                    role: 'user',
                    parts: [{ text: 'Processe o áudio da consulta na íntegra.' }]
                  }],
                  turnComplete: true
                }
              }));
            }
            return;
          }

          // 2. Fragmentos de texto do modelo retornando
          if (msg.serverContent?.modelTurn?.parts) {
            for (const part of msg.serverContent.modelTurn.parts) {
              if (part.text) {
                accumulatedText += part.text;
              }
            }
          }

          // 3. Fim do turno do modelo
          if (msg.serverContent?.turnComplete) {
            receivedTurnComplete = true;
            if (!hasFinished) {
              hasFinished = true;
              clearTimeout(timer);
              try { ws.close(); } catch (_) {}
              resolve({
                responseJson: {
                  candidates: [{
                    content: {
                      parts: [{ text: accumulatedText.trim() }]
                    }
                  }],
                  usageMetadata: {
                    totalTokenCount: Math.ceil(accumulatedText.length / 3.5)
                  }
                },
                modelUsed: cleanModel
              });
            }
          }
        } catch (msgErr) {
          console.warn('Erro ao processar mensagem do WebSocket Live API:', msgErr);
        }
      };

      ws.onerror = (err) => {
        if (!hasFinished) {
          hasFinished = true;
          clearTimeout(timer);
          try { ws.close(); } catch (_) {}
          reject(new Error(`Falha na conexão Live WebSocket com ${cleanModel}: ${err?.message || 'erro de rede'}`));
        }
      };

      ws.onclose = (ev) => {
        if (!hasFinished) {
          hasFinished = true;
          clearTimeout(timer);
          if (receivedTurnComplete && accumulatedText.trim().length >= 15) {
            resolve({
              responseJson: {
                candidates: [{
                  finishReason: 'STOP',
                  content: {
                    parts: [{ text: accumulatedText.trim() }]
                  }
                }]
              },
              modelUsed: cleanModel
            });
          } else {
            reject(new Error(`WebSocket Live API encerrou sem turnComplete (${ev.code}: ${ev.reason || 'incompleto'})`));
          }
        }
      };
    });
  }

  function classifyGeminiQuotaError(errMsg) {
    const msg = String(errMsg || '');
    const isZeroLimit = /\blimit:\s*0\b/i.test(msg);
    const isPerMinuteQuota = /per\s*minute|PerMinute|requests_per_minute|tokens_per_minute|\bRPM\b|\bTPM\b|retry in \d+(?:\.\d+)?s\b/i.test(msg)
      && !/per\s*day|daily|PerDay|requests_per_day|retry in \d+h/i.test(msg);
    const isDailyQuota = !isZeroLimit && !isPerMinuteQuota
      && (/per\s*day|daily|PerDay|requests_per_day|quota exceeded.*day|retry in \d+h|\blimit:\s*20\b/i.test(msg)
        || (/free_tier_requests/i.test(msg) && !/\blimit:\s*(?:5|10|15|30)\b/i.test(msg)));
    const retrySecMatch = msg.match(/retry in (\d+(?:\.\d+)?)s\b/i);
    const retryAfterSec = retrySecMatch
      ? Math.max(4, Math.min(20, Math.ceil(parseFloat(retrySecMatch[1]))))
      : null;
    return { isZeroLimit, isPerMinuteQuota, isDailyQuota, retryAfterSec };
  }

  function computeAttemptTimeoutMs({ model = '', isLastInPlan = false, hasAudioInBody = false, serializedLength = 0, options = {}, callStageLabel = '', remainingBudgetMs = 65000 }) {
    let baseTimeoutMs = options.fastTimeoutMs || ((hasAudioInBody || serializedLength > 2500000) ? 140000 : 65000);
    const isStage2TextCall = !hasAudioInBody
      && serializedLength <= 2500000
      && (options.preferFullModel || String(callStageLabel || '').startsWith('stage2') || typeof options.fastFailoverTimeoutMs === 'number');
    const isStage1AudioCall = hasAudioInBody
      && (options.preferLiteFirst || String(callStageLabel || '').startsWith('stage1') || typeof options.stage1FailoverTimeoutMs === 'number');
    if (!isLastInPlan && isStage2TextCall) {
      const effectiveStage2Chars = typeof options.stage2InputChars === 'number'
        ? options.stage2InputChars
        : serializedLength;
      const adaptiveStage2Cap = effectiveStage2Chars <= 6000
        ? 14000
        : (effectiveStage2Chars <= 15000 ? 18000 : 24000);
      const fastFailoverCap = typeof options.fastFailoverTimeoutMs === 'number'
        ? options.fastFailoverTimeoutMs
        : adaptiveStage2Cap;
      baseTimeoutMs = Math.min(baseTimeoutMs, fastFailoverCap);
    } else if (!isLastInPlan && isStage1AudioCall) {
      // Para WAVs de ~115s (~3,51 MB / ~4,68 MB base64), dá margem segura de upload em rede lenta de UBS (<60s) sem voltar a 110s
      const defaultStage1Cap = serializedLength > 3500000 ? 55000 : 48000;
      const stage1Cap = typeof options.stage1FailoverTimeoutMs === 'number' ? options.stage1FailoverTimeoutMs : defaultStage1Cap;
      baseTimeoutMs = Math.min(baseTimeoutMs, stage1Cap);
    } else if (!isLastInPlan && !hasAudioInBody && String(model || '').startsWith('gemini-4')) {
      baseTimeoutMs = Math.min(baseTimeoutMs, 45000);
    }
    return Math.min(baseTimeoutMs, Math.max(1000, remainingBudgetMs));
  }

  function buildModelKeyPlan({
    keysToTry = [],
    perKeyModels = [],
    invalidKeyIndices = new Set(),
    preferredModel = 'auto',
    stickyModel = '',
    excludeModels = [],
    excludePairs = [],
    preferredPairs = [],
    onlyPairs = false,
    deprioritizePairs = [],
    quotaMap = {},
    cooldownNow = Date.now(),
    preferLiteFirst = false,
    preferFullModel = false,
    stageLabel = '',
    hasAudioInBody = false,
    lockMainModelsBeforeLite = undefined
  }) {
    const cleanPreferred = String(preferredModel || 'auto').replace(/^models\//, '').trim() || 'auto';
    const cleanSticky = String(stickyModel || '').replace(/^models\//, '').trim();
    const excludeModelsSet = new Set((excludeModels || []).map(m => String(m || '').replace(/^models\//, '').trim()).filter(Boolean));
    const excludedPairList = Array.isArray(excludePairs) ? excludePairs : [];
    const preferredPairList = Array.isArray(preferredPairs) ? preferredPairs : [];
    const deprioritizedList = Array.isArray(deprioritizePairs) ? deprioritizePairs : [];

    const allEligibleModelsSet = new Set();
    for (let kIdx = 0; kIdx < keysToTry.length; kIdx++) {
      if (invalidKeyIndices.has(kIdx)) continue;
      for (const m of (perKeyModels[kIdx] || [])) {
        if (!globalUnavailableModels.has(m)) allEligibleModelsSet.add(m);
      }
    }
    let uniqueModels = Array.from(allEligibleModelsSet);
    const nonExcluded = uniqueModels.filter(m => !excludeModelsSet.has(m));
    if (nonExcluded.length > 0) uniqueModels = nonExcluded;

    const hasAnyFullFlash = uniqueModels.some(m => !isLiteModelName(m));
    const hasAnyHighQuotaLite = uniqueModels.some(isHighQuotaLiteModel);
    const getModelTier = (m) => {
      if (cleanPreferred && cleanPreferred !== 'auto' && m === cleanPreferred) return 0;
      if (preferLiteFirst) {
        if (cleanSticky && m === cleanSticky && (isHighQuotaLiteModel(m) || !hasAnyHighQuotaLite)) return 0;
        if (isHighQuotaLiteModel(m)) return 1;
        if (!isLiteModelName(m)) return 2;
        return 3;
      }
      if (cleanSticky && m === cleanSticky && (!isLiteModelName(m) || !preferFullModel || !hasAnyFullFlash)) return 0;
      if (!isLiteModelName(m)) return 1;
      if (isHighQuotaLiteModel(m)) return 2;
      return 3;
    };
    uniqueModels.sort((a, b) => {
      const ta = getModelTier(a);
      const tb = getModelTier(b);
      if (ta !== tb) return ta - tb;
      return scoreGeminiModelPriority(b) - scoreGeminiModelPriority(a);
    });

    const initialTopTierCategory = uniqueModels.length > 0 ? getModelTierCategory(uniqueModels[0]) : '';
    const callStageLabel = stageLabel || (preferLiteFirst ? 'stage1' : (preferFullModel ? 'stage2' : 'gemini'));
    const payloadScope = (hasAudioInBody || preferLiteFirst || String(callStageLabel).startsWith('stage1')) ? 'audio' : 'text';
    const isStage2Call = !preferLiteFirst && (preferFullModel || String(callStageLabel).startsWith('stage2'));
    const enforceQualityFloor = lockMainModelsBeforeLite === true
      || (lockMainModelsBeforeLite !== false && isStage2Call && !hasAudioInBody && (!cleanPreferred || cleanPreferred === 'auto'));

    const lastHealthyFresh = lastHealthyPair.keyHash
      && lastHealthyPair.model
      && (cooldownNow - lastHealthyPair.updatedAt) < 15 * 60 * 1000;

    const matchesPairList = (kHash, keySlot, model, list) => list.some(d => {
      if (!d || String(d.model || '').replace(/^models\//, '').trim() !== model) return false;
      if (d.keyHash && d.keyHash === kHash) return true;
      if (d.keySlot && d.keySlot === keySlot) return true;
      return false;
    });

    const healthyPlan = [];
    const coolingPlan = [];
    const excludedHealthyFallback = [];
    const excludedCoolingFallback = [];

    for (const model of uniqueModels) {
      const tier = getModelTier(model);
      const modelScore = scoreGeminiModelPriority(model);
      const normM = normalizeModelForQuota(model);
      const modelHealthy = [];
      const modelCooling = [];
      const modelExcludedHealthy = [];
      const modelExcludedCooling = [];

      for (let kIdx = 0; kIdx < keysToTry.length; kIdx++) {
        if (invalidKeyIndices.has(kIdx)) continue;
        const modelsForKey = perKeyModels[kIdx] || [];
        if (!modelsForKey.includes(model)) continue;
        const currentKey = keysToTry[kIdx];
        const kHash = getKeyShortHash(currentKey);
        const keySlot = `Chave ${kIdx + 1}`;
        const keyQuota = quotaMap[kHash] || { totalRequests: 0, byModel: {} };
        const coolInfo = getPairCooldownInfo(currentKey, model, cooldownNow, payloadScope);
        const entry = {
          kIdx,
          currentKey,
          keySlot,
          keyTag: keysToTry.length > 1 ? ` [Chave ${kIdx + 1}/${keysToTry.length}]` : '',
          model,
          tier,
          modelScore,
          isLite: isLiteModelName(model),
          isCooling: Boolean(coolInfo),
          cooldownUntil: coolInfo ? coolInfo.until : 0,
          cooldownAttempts: coolInfo ? (coolInfo.attempts || 0) : 0,
          isDeprioritized: matchesPairList(kHash, keySlot, model, deprioritizedList),
          isLastHealthy: Boolean(lastHealthyFresh && lastHealthyPair.keyHash === kHash && lastHealthyPair.model === model),
          usedOnModelToday: keyQuota.byModel?.[normM]?.requests || 0,
          totalKeyReqToday: keyQuota.totalRequests || 0
        };
        if (excludedPairList.length > 0 && matchesPairList(kHash, keySlot, model, excludedPairList)) {
          if (entry.isCooling) modelExcludedCooling.push(entry);
          else modelExcludedHealthy.push(entry);
          continue;
        }
        if (entry.isCooling) {
          modelCooling.push(entry);
        } else {
          modelHealthy.push(entry);
        }
      }

      const sortKeysForSameModel = (a, b) => {
        if (a.isDeprioritized !== b.isDeprioritized) return a.isDeprioritized ? 1 : -1;
        if (a.isLastHealthy !== b.isLastHealthy) return a.isLastHealthy ? -1 : 1;
        if (a.usedOnModelToday !== b.usedOnModelToday) return a.usedOnModelToday - b.usedOnModelToday;
        if (a.totalKeyReqToday !== b.totalKeyReqToday) return a.totalKeyReqToday - b.totalKeyReqToday;
        return a.kIdx - b.kIdx;
      };
      modelHealthy.sort(sortKeysForSameModel);
      modelCooling.sort((a, b) => {
        if (a.isDeprioritized !== b.isDeprioritized) return a.isDeprioritized ? 1 : -1;
        return (a.cooldownUntil - b.cooldownUntil) || sortKeysForSameModel(a, b);
      });

      healthyPlan.push(...modelHealthy);
      coolingPlan.push(...modelCooling);
      excludedHealthyFallback.push(...modelExcludedHealthy);
      excludedCoolingFallback.push(...modelExcludedCooling);
    }

    if (healthyPlan.length === 0 && coolingPlan.length === 0 && (excludedHealthyFallback.length > 0 || excludedCoolingFallback.length > 0)) {
      healthyPlan.push(...excludedHealthyFallback);
      coolingPlan.push(...excludedCoolingFallback);
    }

    const sortWithDeprioritizedLast = (arr) => {
      const normal = arr.filter(e => !e.isDeprioritized);
      const deprio = arr.filter(e => e.isDeprioritized);
      return [...normal, ...deprio];
    };

    let attemptPlan;
    if (enforceQualityFloor) {
      let mainHealthy = sortWithDeprioritizedLast(healthyPlan.filter(e => !e.isLite));
      const mainCooling = sortWithDeprioritizedLast(coolingPlan.filter(e => !e.isLite));
      const liteHealthy = sortWithDeprioritizedLast(healthyPlan.filter(e => e.isLite));
      const liteCooling = sortWithDeprioritizedLast(coolingPlan.filter(e => e.isLite));

      if (cleanPreferred === 'auto' && lastHealthyStage2Pair.keyHash && lastHealthyStage2Pair.model && !isLiteModelName(lastHealthyStage2Pair.model) && (cooldownNow - lastHealthyStage2Pair.updatedAt) < 30 * 60 * 1000) {
        const idxExact = mainHealthy.findIndex(e => !e.isDeprioritized && getKeyShortHash(e.currentKey) === lastHealthyStage2Pair.keyHash && e.model === lastHealthyStage2Pair.model);
        if (idxExact >= 0) {
          const promotedExact = mainHealthy[idxExact];
          const sameModelPeers = mainHealthy.filter((e, i) => i !== idxExact && e.model === promotedExact.model);
          const otherMain = mainHealthy.filter(e => e.model !== promotedExact.model);
          mainHealthy = [promotedExact, ...sameModelPeers, ...otherMain];
        }
      }
      attemptPlan = [...mainHealthy, ...mainCooling, ...liteHealthy, ...liteCooling];
    } else {
      const orderedHealthy = sortWithDeprioritizedLast(healthyPlan);
      const orderedCooling = sortWithDeprioritizedLast(coolingPlan);
      if (isStage2Call && cleanPreferred === 'auto' && lastHealthyStage2Pair.keyHash && lastHealthyStage2Pair.model && !isLiteModelName(lastHealthyStage2Pair.model) && (cooldownNow - lastHealthyStage2Pair.updatedAt) < 30 * 60 * 1000) {
        const idxExact = orderedHealthy.findIndex(e => !e.isDeprioritized && getKeyShortHash(e.currentKey) === lastHealthyStage2Pair.keyHash && e.model === lastHealthyStage2Pair.model);
        if (idxExact >= 0) {
          const promotedExact = orderedHealthy[idxExact];
          const sameModelPeers = orderedHealthy.filter((e, i) => i !== idxExact && e.model === promotedExact.model);
          const otherHealthy = orderedHealthy.filter(e => e.model !== promotedExact.model);
          orderedHealthy.splice(0, orderedHealthy.length, promotedExact, ...sameModelPeers, ...otherHealthy);
        }
      } else if (payloadScope === 'audio' && cleanPreferred === 'auto' && preferredPairList.length === 0 && isLastHealthyStage1PairFresh(cooldownNow)) {
        const idxStage1 = orderedHealthy.findIndex(e => !e.isDeprioritized && getKeyShortHash(e.currentKey) === lastHealthyStage1Pair.keyHash && e.model === lastHealthyStage1Pair.model);
        if (idxStage1 >= 0) {
          const promotedS1 = orderedHealthy[idxStage1];
          const sameModelPeers = orderedHealthy.filter((e, i) => i !== idxStage1 && e.model === promotedS1.model);
          const otherHealthy = orderedHealthy.filter(e => e.model !== promotedS1.model);
          orderedHealthy.splice(0, orderedHealthy.length, promotedS1, ...sameModelPeers, ...otherHealthy);
        }
      }
      attemptPlan = [...orderedHealthy, ...orderedCooling];
    }

    if (preferredPairList.length > 0 && attemptPlan.length > 0) {
      const matched = [];
      const seenIdx = new Set();
      for (const spec of preferredPairList) {
        if (!spec || !spec.model) continue;
        const specModel = String(spec.model).replace(/^models\//, '').trim();
        for (let idx = 0; idx < attemptPlan.length; idx++) {
          if (seenIdx.has(idx)) continue;
          const e = attemptPlan[idx];
          if (e.model !== specModel) continue;
          const hashOk = !spec.keyHash || getKeyShortHash(e.currentKey) === spec.keyHash;
          const slotOk = !spec.keySlot || e.keySlot === spec.keySlot;
          if (hashOk && slotOk) {
            seenIdx.add(idx);
            matched.push(e);
          }
        }
      }
      if (matched.length > 0) {
        if (onlyPairs) {
          attemptPlan = matched;
        } else {
          const rest = attemptPlan.filter((_, idx) => !seenIdx.has(idx));
          attemptPlan = [...matched, ...rest];
        }
      }
    }

    return {
      attemptPlan,
      uniqueModels,
      initialTopTierCategory,
      callStageLabel,
      payloadScope,
      isStage2Call,
      enforceQualityFloor
    };
  }

  function reorderRemainingPlanForDemotedKeys(planArr, startIdx, demotedSet) {
    if (!Array.isArray(planArr) || !demotedSet || demotedSet.size === 0) return;
    let i = Math.max(0, startIdx || 0);
    while (i < planArr.length) {
      const m = planArr[i].model;
      let j = i + 1;
      while (j < planArr.length && planArr[j].model === m) {
        j++;
      }
      if (j - i > 1) {
        const group = planArr.slice(i, j);
        const normal = group.filter(e => !demotedSet.has(e.kIdx));
        const demoted = group.filter(e => demotedSet.has(e.kIdx));
        if (normal.length > 0 && demoted.length > 0) {
          planArr.splice(i, j - i, ...normal, ...demoted);
        }
      }
      i = j;
    }
  }

  async function callGeminiWithFallbackAndRetry(requestBody, apiKey, onStatusUpdate, options = {}) {
    let lastError = null;
    let allFailedByDailyQuota = false;
    const fileSourcesByUri = options.fileSourcesByUri instanceof Map ? options.fileSourcesByUri : null;
    const fileUriList = [];
    if (Array.isArray(requestBody?.contents)) {
      for (const c of requestBody.contents) {
        if (!Array.isArray(c?.parts)) continue;
        for (const p of c.parts) {
          if (p && p.fileData && p.fileData.fileUri) {
            fileUriList.push(p.fileData.fileUri);
          }
        }
      }
    }
    const hasBoundFileUri = fileUriList.length > 0;
    const canRebindAllFileUris = fileUriList.every(uri => {
      const src = (fileSourcesByUri && fileSourcesByUri.get(uri)) || uploadedFileSourceByUri.get(uri);
      return Boolean(src && src.blob && src.blob.size > 0);
    });
    const hasAudioInBody = Array.isArray(requestBody?.contents) && requestBody.contents.some(c =>
      Array.isArray(c?.parts) && c.parts.some(p =>
        (p && p.fileData && p.fileData.fileUri)
        || (p && p.inlineData && /^audio\//i.test(p.inlineData.mimeType || ''))
      )
    );
    const allSavedKeys = getSavedApiKeysList(apiKey);
    const keysToTry = (hasBoundFileUri && !canRebindAllFileUris && apiKey) ? [apiKey] : allSavedKeys;
    const maxTransientRounds = options.maxRounds || 2;
    const callStartedAt = Date.now();
    const overallDeadlineMs = options.overallTimeoutMs || (hasAudioInBody ? 240000 : 150000); // Teto global maior para áudio (4 min) e 2m30s para texto
    const invalidKeyIndices = new Set();
    const cancelSignal = options.signal || null;
    const baseBackoffMs = typeof options.baseBackoffMs === 'number' ? options.baseBackoffMs : 1500;
    const assertNotCancelled = () => {
      if (cancelSignal && cancelSignal.aborted) {
        throw createUserCancelledError();
      }
    };

    let totalAttemptsMade = 0;
    let initialTopTierCategory = '';
    const consecutiveTimeoutsByKeyIdx = {};
    const demotedKeyIndices = new Set();

    for (let round = 1; round <= maxTransientRounds; round++) {
      assertNotCancelled();
      if (Date.now() - callStartedAt > overallDeadlineMs) {
        throw lastError || new Error('Tempo limite global atingido (servidor do Google demorou demais). Clique em "Atualizar" para tentar novamente.');
      }
      let sawTransientFailure = false;
      allFailedByDailyQuota = false;

      // Descobre os modelos ativos em TODAS as chaves salvas em paralelo e monta plano MODELO-PRIMEIRO / CHAVE-PRIMEIRO:
      // 1) Tier 0: Modelo preferido escolhido manualmente pelo médico ou stickyModel da consulta — tenta em TODAS as chaves antes de trocar de modelo!
      // 2) Tier 1: Modelos Full Flash em TODAS as chaves (Modelo A × Chave 1 -> Chave 2 -> Chave 3... antes de descer para Modelo B)
      // 3) Tier 2: Modelos Flash-Lite APENAS depois que TODAS as chaves falharam/esgotaram nos modelos Full!
      const perKeyModels = await Promise.all(
        keysToTry.map((k, idx) => invalidKeyIndices.has(idx) ? Promise.resolve([]) : getActiveGeminiModels(k, options))
      );
      const preferredModel = (localStorage.getItem('ubs_preferred_model') || 'auto').replace(/^models\//, '');
      const quotaMap = loadTodayPerKeyQuotaMap();
      const cooldownNow = Date.now();
      const plan = buildModelKeyPlan({
        keysToTry,
        perKeyModels,
        invalidKeyIndices,
        preferredModel,
        stickyModel: options.stickyModel || '',
        excludeModels: options.excludeModels || [],
        excludePairs: options.excludePairs || [],
        preferredPairs: options.preferredPairs || [],
        onlyPairs: Boolean(options.onlyPairs),
        deprioritizePairs: options.deprioritizePairs || [],
        quotaMap,
        cooldownNow,
        preferLiteFirst: Boolean(options.preferLiteFirst),
        preferFullModel: Boolean(options.preferFullModel),
        stageLabel: options.stageLabel || '',
        hasAudioInBody,
        lockMainModelsBeforeLite: options.lockMainModelsBeforeLite
      });
      if (!initialTopTierCategory && plan.initialTopTierCategory) {
        initialTopTierCategory = plan.initialTopTierCategory;
      }
      const callStageLabel = plan.callStageLabel;
      const callPayloadScope = plan.payloadScope;
      const isStage2Call = plan.isStage2Call;
      const attemptPlan = plan.attemptPlan;
      if (isStage2Call && demotedKeyIndices.size > 0) {
        reorderRemainingPlanForDemotedKeys(attemptPlan, 0, demotedKeyIndices);
      }

      const findNextPlanSummary = (curIdx) => {
        const nxt = attemptPlan.slice(curIdx + 1).find(p => !invalidKeyIndices.has(p.kIdx) && !globalUnavailableModels.has(p.model));
        return nxt ? { nextModel: nxt.model, nextKeySlot: nxt.keySlot } : { nextModel: '', nextKeySlot: '' };
      };

      for (let pIdx = 0; pIdx < attemptPlan.length; pIdx++) {
        assertNotCancelled();
        if (Date.now() - callStartedAt > overallDeadlineMs) break;
        const planItem = attemptPlan[pIdx];
        const { kIdx, currentKey, keyTag, keySlot, model } = planItem;
        if (invalidKeyIndices.has(kIdx) || globalUnavailableModels.has(model)) continue;

        const nextSummaryForCurPlan = () => findNextPlanSummary(pIdx);

        const isLastInPlan = (pIdx === attemptPlan.length - 1);
        const maxAttempts = isLastInPlan ? 2 : 1;
        const hasToolsInBody = Array.isArray(requestBody?.tools) && requestBody.tools.length > 0;
        let disableThinkingForThisModel = false;
        let disableToolsForThisModel = false;
        let fallbackMaxTokens = null;
        let payloadMutatedInfo = null;

        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          assertNotCancelled();
          totalAttemptsMade++;
          const attemptStartedAt = Date.now();
          try {
            if (onStatusUpdate) {
              onStatusUpdate(attempt > 1 ? `⏳ Tentativa ${attempt} (${formatModelName(model)})${keyTag}...` : `⚡ Estruturando (${formatModelName(model)})${keyTag}...`);
            }

            // Live API via WebSocket só é permitida se explicitamente habilitada e SEM áudio encapsulado (WebM/WAV/MP4)
            const isLiveModel = model.includes('live') || model.includes('native-audio-dialog');
            if (isLiveModel && !hasToolsInBody && options.allowLiveFallback === true && !hasAudioInBody) {
              try {
                const liveResult = await callGeminiLiveWebSocket(requestBody, currentKey, model, onStatusUpdate);
                if (liveResult && liveResult.responseJson) {
                  clearPairCooldown(currentKey, model, { scope: callPayloadScope });
                  rememberWorkingModelForKey(model, currentKey);
                  lastHealthyPair.keyHash = getKeyShortHash(currentKey);
                  lastHealthyPair.model = model;
                  lastHealthyPair.updatedAt = Date.now();
                  recordKeyModelUsage(currentKey, model, liveResult.responseJson?.usageMetadata?.totalTokenCount || 0);
                  updateTokenMonitorUI(model);
                  renderApiKeysQuotaDashboard();
                  return {
                    ...liveResult,
                    keyIndex: kIdx + 1,
                    keysTotal: keysToTry.length,
                    keySlot,
                    attempts: totalAttemptsMade
                  };
                }
              } catch (wsErr) {
                console.warn(`Tentativa Live API via WebSocket com ${model} falhou (${keySlot}), tentando fallback:`, wsErr?.message || wsErr);
              }
            }

            const keyBoundBody = hasBoundFileUri
              ? await resolveRequestBodyForKey(requestBody, currentKey, options)
              : requestBody;

            const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(currentKey)}`;
            const requestedMaxTokens = keyBoundBody.generationConfig?.maxOutputTokens || 65536;
            const maxSupported = fallbackMaxTokens || 65536;
            const bodyForModel = {
              ...keyBoundBody,
              generationConfig: {
                ...(keyBoundBody.generationConfig || {}),
                maxOutputTokens: Math.min(requestedMaxTokens, maxSupported)
              }
            };
            const stripTools = disableToolsForThisModel || shouldStripToolsForModel(model);
            if (stripTools) {
              delete bodyForModel.tools;
            }
            if (!options.disableThinking && !disableThinkingForThisModel && !model.includes('lite') && !model.includes('live') && !model.includes('transcribe') && !model.includes('gemma') && (model.startsWith('gemini-2.5') || model.startsWith('gemini-3') || model.startsWith('gemini-4')) && !bodyForModel.generationConfig.thinkingConfig) {
              const reqThinkingBudget = options.thinkingBudget || 512;
              const effectiveThinkingBudget = (model.startsWith('gemini-4') && !isLastInPlan)
                ? Math.min(reqThinkingBudget, 512)
                : reqThinkingBudget;
              bodyForModel.generationConfig.thinkingConfig = { thinkingBudget: effectiveThinkingBudget };
            }

            const abortCtrl = new AbortController();
            const onExternalAbort = () => abortCtrl.abort();
            if (cancelSignal) {
              if (cancelSignal.aborted) throw createUserCancelledError();
              cancelSignal.addEventListener('abort', onExternalAbort, { once: true });
            }
            const serializedBody = JSON.stringify(bodyForModel);
            const remainingBudgetMs = Math.max(15000, overallDeadlineMs - (Date.now() - callStartedAt));
            const timeoutMs = computeAttemptTimeoutMs({
              model,
              isLastInPlan,
              hasAudioInBody,
              serializedLength: serializedBody.length,
              options,
              callStageLabel,
              remainingBudgetMs
            });
            if (typeof options.onAttemptTimeoutComputed === 'function') {
              try {
                options.onAttemptTimeoutComputed({ model, keySlot, isLastInPlan, timeoutMs });
              } catch (_) {}
            }
            const fetchTimeoutId = setTimeout(() => abortCtrl.abort(), timeoutMs);
            let res;
            try {
              res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: serializedBody,
                signal: abortCtrl.signal
              });
            } finally {
              clearTimeout(fetchTimeoutId);
              if (cancelSignal) cancelSignal.removeEventListener('abort', onExternalAbort);
            }

            if (res.ok) {
              consecutiveTimeoutsByKeyIdx[kIdx] = 0;
              const responseJson = await res.json();
              const rawFinishReason = String(responseJson?.candidates?.[0]?.finishReason || '').toUpperCase();
              const isCleanStop = !rawFinishReason || rawFinishReason === 'STOP';
              clearPairCooldown(currentKey, model, { scope: callPayloadScope, resetOverloadStreak: isCleanStop });
              rememberWorkingModelForKey(model, currentKey);
              const okKeyHash = getKeyShortHash(currentKey);
              lastHealthyPair.keyHash = okKeyHash;
              lastHealthyPair.model = model;
              lastHealthyPair.updatedAt = Date.now();
              if (callPayloadScope === 'audio' && isCleanStop && options.recordHealthyStage1 !== false) {
                recordLastHealthyStage1Pair(currentKey, model, Date.now() - attemptStartedAt);
              }
              if (isStage2Call && isCleanStop && !isLiteModelName(model)) {
                lastHealthyStage2Pair.keyHash = okKeyHash;
                lastHealthyStage2Pair.model = model;
                lastHealthyStage2Pair.updatedAt = Date.now();
                lastHealthyStage2Pair.elapsedMs = Math.max(1, Date.now() - attemptStartedAt);
                persistRoutingState();
              }
              recordKeyModelUsage(currentKey, model, responseJson?.usageMetadata?.totalTokenCount || 0);
              updateTokenMonitorUI(model);
              renderApiKeysQuotaDashboard();
              allFailedByDailyQuota = false;
              const currentTierCat = getModelTierCategory(model);
              const downgradedFrom = (!options.preferLiteFirst && initialTopTierCategory === 'full-flash' && (currentTierCat === 'lite' || currentTierCat === 'high-quota-lite' || currentTierCat === 'gemma'))
                ? initialTopTierCategory
                : '';
              return {
                responseJson,
                modelUsed: model,
                keyIndex: kIdx + 1,
                keysTotal: keysToTry.length,
                keySlot,
                attempts: totalAttemptsMade,
                downgradedFrom,
                payloadMutated: payloadMutatedInfo,
                usedWebGrounding: Boolean(hasToolsInBody && !stripTools)
              };
            }

            consecutiveTimeoutsByKeyIdx[kIdx] = 0;
            const errData = await res.json().catch(() => ({}));
            const errMsg = errData?.error?.message || `HTTP ${res.status}`;

            // Só aciona Live WebSocket se explicitamente permitido e SEM áudio encapsulado
            if ((res.status === 400 || res.status === 404) && !isLiveModel && options.allowLiveFallback === true && !hasAudioInBody && /bidi|websocket|live/i.test(errMsg)) {
              try {
                const liveResult = await callGeminiLiveWebSocket(bodyForModel, currentKey, model, onStatusUpdate);
                if (liveResult && liveResult.responseJson) {
                  clearPairCooldown(currentKey, model, { scope: callPayloadScope });
                  rememberWorkingModelForKey(model, currentKey);
                  lastHealthyPair.keyHash = getKeyShortHash(currentKey);
                  lastHealthyPair.model = model;
                  lastHealthyPair.updatedAt = Date.now();
                  recordKeyModelUsage(currentKey, model, liveResult.responseJson?.usageMetadata?.totalTokenCount || 0);
                  updateTokenMonitorUI(model);
                  renderApiKeysQuotaDashboard();
                  allFailedByDailyQuota = false;
                  return {
                    ...liveResult,
                    keyIndex: kIdx + 1,
                    keysTotal: keysToTry.length,
                    keySlot,
                    attempts: totalAttemptsMade
                  };
                }
              } catch (wsErr) {
                console.warn(`Fallback Live WebSocket falhou (${keySlot}, ${model}):`, wsErr?.message || wsErr);
              }
            }

            if (res.status === 400 && errMsg.toLowerCase().includes('api key')) {
              console.warn(`${keySlot} retornou erro de credencial no Google: ${sanitizeDiagnosticText(errMsg)}`);
              invalidKeyIndices.add(kIdx);
              const hasOtherValidKey = keysToTry.some((_, idx) => !invalidKeyIndices.has(idx));
              if (!hasOtherValidKey) {
                const elDaily = document.getElementById('dailyTokenCounter');
                if (elDaily) {
                  elDaily.textContent = `🔴 Chave API inválida`;
                  elDaily.style.color = '#dc2626';
                }
                throw new Error('Credencial de API inválida. Clique em "Credencial API" no topo para verificar.');
              }
              showToast(`⚠️ ${keySlot} inválida no Google. Alternando automaticamente para outra chave ativa...`);
              break;
            }

            // HTTP 403 de cota/permissão da chave neste modelo -> isola apenas este par (keyId, modelName)
            if (res.status === 403) {
              const isHardKeyModelBlock = /quota|billing|disabled|permission|not\s+enabled|limit:\s*0/i.test(errMsg);
              if (isHardKeyModelBlock) {
                markModelAsDisabledForKey(model, currentKey);
              } else {
                setPairCooldown(currentKey, model, 5 * 60 * 1000, '403', callPayloadScope);
              }
              const nxt = nextSummaryForCurPlan();
              recordFallbackEvent({
                consultationId: options.consultationId || '',
                runId: options.runId || '',
                stage: callStageLabel,
                model,
                keySlot,
                status: 403,
                reason: isHardKeyModelBlock ? '403-disabled' : '403-cooldown',
                nextModel: nxt.nextModel,
                nextKeySlot: nxt.nextKeySlot,
                elapsedMs: Date.now() - attemptStartedAt
              }, options.fallbackEventsOut);
              lastError = new Error(`Permissão/Cota (${res.status}) em ${keySlot}: ${sanitizeDiagnosticText(errMsg)}`);
              sawTransientFailure = true;
              break;
            }

            if (res.status === 400 && !disableThinkingForThisModel && /thinking/i.test(errMsg)) {
              disableThinkingForThisModel = true;
              attempt--;
              continue;
            }

            if (res.status === 400 && hasToolsInBody && !disableToolsForThisModel && /tool|search|grounding|supported/i.test(errMsg)) {
              disableToolsForThisModel = true;
              attempt--;
              continue;
            }

            if (res.status === 400 && !fallbackMaxTokens && /max_output_tokens|maxOutputTokens|token/i.test(errMsg)) {
              if (requestedMaxTokens > 8192) {
                payloadMutatedInfo = { maxOutputTokensFrom: requestedMaxTokens, maxOutputTokensTo: 8192 };
              }
              fallbackMaxTokens = 8192;
              attempt--;
              continue;
            }

            // 404 / "no longer available": erro global do modelo
            if (res.status === 404 || errMsg.toLowerCase().includes('no longer available') || errMsg.toLowerCase().includes('not found')) {
              markModelGloballyUnavailable(model);
              markModelAsDisabledForKey(model, currentKey);
              const nxt404 = nextSummaryForCurPlan();
              recordFallbackEvent({
                consultationId: options.consultationId || '',
                runId: options.runId || '',
                stage: callStageLabel,
                model,
                keySlot,
                status: res.status || 404,
                reason: 'model-unavailable',
                nextModel: nxt404.nextModel,
                nextKeySlot: nxt404.nextKeySlot,
                elapsedMs: Date.now() - attemptStartedAt
              }, options.fallbackEventsOut);
              const suggestedMatch = errMsg.match(/use\s+(?:models\/)?(gemini-[a-z0-9.-]+)/i);
              if (suggestedMatch && suggestedMatch[1]) {
                const suggestedModel = suggestedMatch[1].replace(/\.$/, '').trim();
                if (suggestedModel && !globalUnavailableModels.has(suggestedModel) && !attemptPlan.some(p => p.kIdx === kIdx && p.model === suggestedModel)) {
                  attemptPlan.splice(pIdx + 1, 0, {
                    ...planItem,
                    model: suggestedModel,
                    modelScore: scoreGeminiModelPriority(suggestedModel),
                    tier: suggestedModel.includes('lite') ? 2 : 1
                  });
                  rememberWorkingModelForKey(suggestedModel, currentKey);
                }
              }
              lastError = new Error(errMsg);
              break;
            }

            if (res.status === 429 || res.status === 503) {
              if (res.status === 429 && hasToolsInBody && !disableToolsForThisModel) {
                recordFallbackEvent({
                  consultationId: options.consultationId || '',
                  runId: options.runId || '',
                  stage: callStageLabel,
                  model,
                  keySlot,
                  status: 429,
                  reason: '429-tools-strip',
                  nextModel: model,
                  nextKeySlot: keySlot,
                  elapsedMs: Date.now() - attemptStartedAt
                }, options.fallbackEventsOut);
                disableToolsForThisModel = true;
                if (onStatusUpdate) {
                  onStatusUpdate(`⚡ Busca Web sem cota gratuita em ${formatModelName(model)} — consultando no modo direto...`);
                }
                attempt--;
                continue;
              }

              const elDaily = document.getElementById('dailyTokenCounter');
              const { isZeroLimit, isPerMinuteQuota, isDailyQuota, retryAfterSec } = classifyGeminiQuotaError(errMsg);
              const nxtSummary = nextSummaryForCurPlan();

              if (isZeroLimit) {
                markModelAsDisabledForKey(model, currentKey);
                recordFallbackEvent({
                  consultationId: options.consultationId || '',
                  runId: options.runId || '',
                  stage: callStageLabel,
                  model,
                  keySlot,
                  status: res.status,
                  reason: '429-zero-limit',
                  nextModel: nxtSummary.nextModel,
                  nextKeySlot: nxtSummary.nextKeySlot,
                  elapsedMs: Date.now() - attemptStartedAt
                }, options.fallbackEventsOut);
                lastError = new Error(`Limite (${res.status}): ${errMsg}`);
                break;
              }

              // Cota diária esgotada APENAS neste par (keyId, modelName) -> NÃO bloqueia outras chaves!
              if (isDailyQuota) {
                markModelExhaustedForToday(model, currentKey);
                updateTokenMonitorUI();
                renderApiKeysQuotaDashboard();
                allFailedByDailyQuota = true;
                recordFallbackEvent({
                  consultationId: options.consultationId || '',
                  runId: options.runId || '',
                  stage: callStageLabel,
                  model,
                  keySlot,
                  status: res.status,
                  reason: '429-daily-quota',
                  nextModel: nxtSummary.nextModel,
                  nextKeySlot: nxtSummary.nextKeySlot,
                  elapsedMs: Date.now() - attemptStartedAt
                }, options.fallbackEventsOut);
                const nextPlan = attemptPlan.slice(pIdx + 1).find(p => !invalidKeyIndices.has(p.kIdx) && !globalUnavailableModels.has(p.model));
                const nextLabel = nextPlan ? `${formatModelName(nextPlan.model)}${nextPlan.keyTag}` : '';
                if (elDaily && nextLabel) {
                  elDaily.textContent = `🔄 ${formatModelName(model)}${keyTag} esgotado (429). Alternando para ${nextLabel}...`;
                  elDaily.style.color = '#2563eb';
                }
                if (onStatusUpdate && nextLabel) {
                  onStatusUpdate(`⚠️ Cota diária do ${formatModelName(model)}${keyTag} esgotada (429). Alternando para ${nextLabel}...`);
                }
                if (nextLabel) {
                  showToast(`🔄 ${formatModelName(model)}${keyTag} atingiu cota diária — alternando para ${nextLabel}.`);
                }
                lastError = new Error(`Limite (${res.status}): ${errMsg}`);
                break;
              }

              allFailedByDailyQuota = false;
              sawTransientFailure = true;
              const prevPairAttempts = planItem.cooldownAttempts || 0;
              const coolMs = res.status === 503
                ? computeEscalatedOverloadCooldownMs(currentKey, model, callPayloadScope)
                : computeBackoffWithJitterMs(prevPairAttempts, Math.max(baseBackoffMs, 10000), retryAfterSec);
              setPairCooldown(currentKey, model, coolMs, res.status === 503 ? '503' : 'rpm', callPayloadScope);
              recordFallbackEvent({
                consultationId: options.consultationId || '',
                runId: options.runId || '',
                stage: callStageLabel,
                model,
                keySlot,
                status: res.status,
                reason: res.status === 503 ? '503-unavailable' : '429-rpm-tpm',
                nextModel: nxtSummary.nextModel,
                nextKeySlot: nxtSummary.nextKeySlot,
                elapsedMs: Date.now() - attemptStartedAt
              }, options.fallbackEventsOut);
              if (elDaily) {
                if (res.status === 503) {
                  elDaily.textContent = `🟡 Servidor Google ocupado (alternando)...`;
                  elDaily.style.color = '#d97706';
                } else {
                  elDaily.textContent = `🟡 Limite por minuto${keyTag} (alternando)...`;
                  elDaily.style.color = '#d97706';
                }
              }
              lastError = new Error(`Limite (${res.status}): ${errMsg}`);
              if (attempt < maxAttempts && isLastInPlan) {
                const waitMs = computeBackoffWithJitterMs(attempt - 1, res.status === 503 ? baseBackoffMs : Math.max(baseBackoffMs, 3000), retryAfterSec);
                const waitSec = Math.max(1, Math.round(waitMs / 1000));
                if (onStatusUpdate) onStatusUpdate(`⏳ Aguardando servidor (${waitSec}s)...`);
                await sleepWithSignal(waitMs, cancelSignal);
                continue;
              }
              break;
            }

            allFailedByDailyQuota = false;
            lastError = new Error(errMsg);
            break;
          } catch (networkErr) {
            if (networkErr?.isUserCancelled || (cancelSignal && cancelSignal.aborted)) {
              throw createUserCancelledError();
            }
            if (networkErr && networkErr.name === 'AbortError') {
              sawTransientFailure = true;
              consecutiveTimeoutsByKeyIdx[kIdx] = (consecutiveTimeoutsByKeyIdx[kIdx] || 0) + 1;
              if (isStage2Call && keysToTry.length > 1 && consecutiveTimeoutsByKeyIdx[kIdx] >= 2 && !demotedKeyIndices.has(kIdx)) {
                demotedKeyIndices.add(kIdx);
                reorderRemainingPlanForDemotedKeys(attemptPlan, pIdx + 1, demotedKeyIndices);
              }
              const nxtTo = nextSummaryForCurPlan();
              recordFallbackEvent({
                consultationId: options.consultationId || '',
                runId: options.runId || '',
                stage: callStageLabel,
                model,
                keySlot,
                status: 'timeout',
                reason: 'abort-timeout',
                nextModel: nxtTo.nextModel,
                nextKeySlot: nxtTo.nextKeySlot,
                elapsedMs: Date.now() - attemptStartedAt
              }, options.fallbackEventsOut);
              const timeoutCoolMs = computeEscalatedOverloadCooldownMs(currentKey, model, callPayloadScope);
              setPairCooldown(currentKey, model, timeoutCoolMs, 'timeout', callPayloadScope);
              lastError = new Error(`Tempo limite excedido em ${formatModelName(model)}${keyTag}, alternando automaticamente...`);
              if (onStatusUpdate) onStatusUpdate(`⚡ Alternando (${formatModelName(model)}${keyTag} demorou)...`);
              break;
            }
            lastError = networkErr;
            if (networkErr.message && networkErr.message.includes('Credencial de API')) {
              throw networkErr;
            }
            sawTransientFailure = true;
            const nxtNet = nextSummaryForCurPlan();
            recordFallbackEvent({
              consultationId: options.consultationId || '',
              runId: options.runId || '',
              stage: callStageLabel,
              model,
              keySlot,
              status: 'network',
              reason: 'network-error',
              nextModel: nxtNet.nextModel,
              nextKeySlot: nxtNet.nextKeySlot,
              elapsedMs: Date.now() - attemptStartedAt
            }, options.fallbackEventsOut);
            setPairCooldown(currentKey, model, computeBackoffWithJitterMs(planItem.cooldownAttempts || 0, Math.max(baseBackoffMs, 10000), null), 'network', callPayloadScope);
            if (attempt < maxAttempts) {
              const waitMs = computeBackoffWithJitterMs(attempt - 1, baseBackoffMs, null);
              if (onStatusUpdate) onStatusUpdate(`🌐 Reconectando em ${Math.max(1, Math.round(waitMs / 1000))}s...`);
              await sleepWithSignal(waitMs, cancelSignal);
            }
          }
        }
      }

      assertNotCancelled();
      if (!allFailedByDailyQuota && sawTransientFailure && round < maxTransientRounds) {
        const lastMsg = String(lastError?.message || '');
        const { isPerMinuteQuota: lastWasRpm, retryAfterSec: lastRetrySec } = classifyGeminiQuotaError(lastMsg);
        const roundWaitMs = computeBackoffWithJitterMs(round - 1, lastWasRpm ? Math.max(baseBackoffMs, 4000) : baseBackoffMs, lastRetrySec);
        const roundWaitSec = Math.max(1, Math.round(roundWaitMs / 1000));
        if (onStatusUpdate) {
          onStatusUpdate(lastWasRpm
            ? `⏳ Limite por minuto (RPM). Nova tentativa automática (${round + 1}/${maxTransientRounds}) em ${roundWaitSec}s...`
            : `⏳ Servidor Google instável (503). Nova tentativa automática (${round + 1}/${maxTransientRounds}) em ${roundWaitSec}s...`);
        }
        await sleepWithSignal(roundWaitMs, cancelSignal);
        continue;
      }
      break;
    }

    assertNotCancelled();
    // FALLBACK DE EMERGÊNCIA (se todos os modelos REST Flash falharem por 503 ou cota):
    // 1) Live API só é permitida se explicitamente habilitada e NÃO houver áudio encapsulado (WebM/WAV/MP4)
    if (options.allowLiveFallback === true && !hasAudioInBody) {
      for (let kIdx = 0; kIdx < keysToTry.length; kIdx++) {
        if (invalidKeyIndices.has(kIdx)) continue;
        const currentKey = keysToTry[kIdx];
        const kHash = getKeyShortHash(currentKey);
        const liveCandidates = ((cachedEmergencyLiveModelsByKey[kHash] && cachedEmergencyLiveModelsByKey[kHash].length > 0)
          ? cachedEmergencyLiveModelsByKey[kHash]
          : ['gemini-3.5-transcribe-live', 'gemini-3-flash-live']).slice(0, 2);
        for (const liveModel of liveCandidates) {
          try {
            if (onStatusUpdate) onStatusUpdate(`🎙️ Fallback Live API (${formatModelName(liveModel)})...`);
            const liveRes = await callGeminiLiveWebSocket(requestBody, currentKey, liveModel, onStatusUpdate);
            if (liveRes && liveRes.responseJson) {
              recordKeyModelUsage(currentKey, liveModel, liveRes.responseJson?.usageMetadata?.totalTokenCount || 0);
              updateTokenMonitorUI(liveModel);
              renderApiKeysQuotaDashboard();
              return {
                ...liveRes,
                keyIndex: kIdx + 1,
                keysTotal: keysToTry.length,
                keySlot: `Chave ${kIdx + 1}`,
                attempts: totalAttemptsMade + 1
              };
            }
          } catch (liveErr) {
            pushTechnicalError('live-fallback', `Chave ${kIdx + 1} (${liveModel}): ${liveErr?.message || liveErr}`);
          }
        }
      }
    }

    // 2) Para estruturação de texto (Etapa 2 já com transcrição pronta), tenta Gemma 4 (14.4K/dia) com proteção de TPM (~12K tokens / 60s), timeout e rotação multi-chave
    if (options.allowGemmaFallback) {
      const sysInstr = requestBody?.systemInstruction?.parts?.map(p => p.text || '').join('\n').trim() || '';
      const expectsJson = requestBody?.generationConfig?.responseMimeType === 'application/json';
      const jsonInstruction = expectsJson
        ? '\n\nRESPONDA ESTRITAMENTE EM JSON VÁLIDO PURO { ... } (sem texto introdutório antes das chaves e sem blocos markdown ```json).'
        : '';
      const gemmaContents = Array.isArray(requestBody.contents)
        ? requestBody.contents.map((c, idx) => {
            if (idx === 0 && c?.role === 'user' && Array.isArray(c.parts)) {
              const firstText = sysInstr ? `${sysInstr}\n\n${c.parts[0]?.text || ''}` : (c.parts[0]?.text || '');
              const patchedFirst = { ...c.parts[0], text: firstText };
              if (jsonInstruction) {
                const lastPartIdx = c.parts.length - 1;
                const outParts = [patchedFirst, ...c.parts.slice(1)];
                if (typeof outParts[lastPartIdx]?.text === 'string') {
                  outParts[lastPartIdx] = { ...outParts[lastPartIdx], text: `${outParts[lastPartIdx].text}${jsonInstruction}` };
                } else {
                  outParts.push({ text: jsonInstruction.trim() });
                }
                return { ...c, parts: outParts };
              }
              return { ...c, parts: [patchedFirst, ...c.parts.slice(1)] };
            }
            return c;
          })
        : [];
      const gemmaBody = {
        contents: gemmaContents,
        generationConfig: {
          temperature: requestBody.generationConfig?.temperature ?? 0.1,
          maxOutputTokens: Math.min(requestBody.generationConfig?.maxOutputTokens || 8192, 8192)
        }
      };
      const estimatedGemmaTokens = estimateRequestTokens(gemmaBody);
      if (estimatedGemmaTokens > 12000) {
        const tpmWarn = `Gemma 4 pulado: payload estimado em ~${estimatedGemmaTokens} tokens ultrapassa trava segura de 12.000 tokens (limite 16K TPM).`;
        console.warn(tpmWarn);
        pushTechnicalError('gemma4-tpm-guard', tpmWarn);
        if (onStatusUpdate) onStatusUpdate(`⚠️ ${tpmWarn}`);
        lastError = lastError || new Error(tpmWarn);
      } else {
        const allGemmaSet = new Set(['gemma-4-31b-it', 'gemma-4-26b-it']);
        for (let kIdx = 0; kIdx < keysToTry.length; kIdx++) {
          if (invalidKeyIndices.has(kIdx)) continue;
          const kHash = getKeyShortHash(keysToTry[kIdx]);
          const discovered = cachedEmergencyGemmaModelsByKey[kHash];
          if (Array.isArray(discovered) && discovered.length > 0) {
            discovered.forEach(m => allGemmaSet.add(m));
          }
        }
        const gemmaCandidates = Array.from(allGemmaSet).filter(m => !globalUnavailableModels.has(m));
        for (const gemmaModel of gemmaCandidates) {
          for (let kIdx = 0; kIdx < keysToTry.length; kIdx++) {
            assertNotCancelled();
            if (Date.now() - callStartedAt > overallDeadlineMs) break;
            if (invalidKeyIndices.has(kIdx)) continue;
            const currentKey = keysToTry[kIdx];
            const kHash = getKeyShortHash(currentKey);
            const keySlot = `Chave ${kIdx + 1}`;
            const disabledForKey = getDisabledModelsForKey(currentKey);
            const exhaustedForKey = getExhaustedModelsForToday(currentKey);
            if (disabledForKey.includes(gemmaModel) || exhaustedForKey.includes(gemmaModel)) continue;
            if (getPairCooldownInfo(currentKey, gemmaModel, Date.now(), 'text')) continue;
            const msSinceLastGemma = Date.now() - (lastGemmaCallAtByKey[kHash] || 0);
            if (lastGemmaCallAtByKey[kHash] && msSinceLastGemma < 60000) {
              const waitRemSec = Math.ceil((60000 - msSinceLastGemma) / 1000);
              const rateWarn = `Gemma 4 pulado na ${keySlot}: chamada recente há menos de 60s (aguardar ${waitRemSec}s para proteger 16K TPM).`;
              console.warn(rateWarn);
              pushTechnicalError('gemma4-interval-guard', rateWarn);
              if (onStatusUpdate) onStatusUpdate(`⚠️ ${rateWarn}`);
              lastError = lastError || new Error(rateWarn);
              continue;
            }

            const gemmaAbortCtrl = new AbortController();
            const onExternalGemmaAbort = () => gemmaAbortCtrl.abort();
            if (cancelSignal) {
              if (cancelSignal.aborted) throw createUserCancelledError();
              cancelSignal.addEventListener('abort', onExternalGemmaAbort, { once: true });
            }
            const remainingBudgetMs = Math.max(10000, overallDeadlineMs - (Date.now() - callStartedAt));
            const gemmaTimeoutMs = Math.min(options.gemmaTimeoutMs || 90000, remainingBudgetMs);
            const gemmaTimeoutId = setTimeout(() => gemmaAbortCtrl.abort(), gemmaTimeoutMs);
            try {
              if (onStatusUpdate) onStatusUpdate(`⚡ Fallback de emergência (${formatModelName(gemmaModel)} • ${keySlot})...`);
              lastGemmaCallAtByKey[kHash] = Date.now();
              const url = `https://generativelanguage.googleapis.com/v1beta/models/${gemmaModel}:generateContent?key=${encodeURIComponent(currentKey)}`;
              const res = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(gemmaBody),
                signal: gemmaAbortCtrl.signal
              });
              if (res.ok) {
                const responseJson = await res.json();
                clearPairCooldown(currentKey, gemmaModel, { scope: 'text' });
                recordKeyModelUsage(currentKey, gemmaModel, responseJson?.usageMetadata?.totalTokenCount || 0);
                updateTokenMonitorUI(gemmaModel);
                renderApiKeysQuotaDashboard();
                return {
                  responseJson,
                  modelUsed: gemmaModel,
                  keyIndex: kIdx + 1,
                  keysTotal: keysToTry.length,
                  keySlot,
                  attempts: totalAttemptsMade + 1,
                  isGemmaFallback: true,
                  downgradedFrom: initialTopTierCategory || 'full-flash',
                  usedWebGrounding: false
                };
              }
              const gErrData = await res.json().catch(() => ({}));
              const gErrMsg = gErrData?.error?.message || `HTTP ${res.status}`;
              if (res.status === 404 || /no longer available|not found/i.test(gErrMsg)) {
                markModelGloballyUnavailable(gemmaModel);
                markModelAsDisabledForKey(gemmaModel, currentKey);
                lastError = new Error(gErrMsg);
                break;
              }
              if (res.status === 403) {
                markModelAsDisabledForKey(gemmaModel, currentKey);
              } else if (res.status === 429) {
                const qInfo = classifyGeminiQuotaError(gErrMsg);
                if (qInfo.isZeroLimit) markModelAsDisabledForKey(gemmaModel, currentKey);
                else if (qInfo.isDailyQuota) markModelExhaustedForToday(gemmaModel, currentKey);
                else setPairCooldown(currentKey, gemmaModel, computeBackoffWithJitterMs(0, 15000, qInfo.retryAfterSec), 'rpm', 'text');
              } else if (res.status === 503) {
                setPairCooldown(currentKey, gemmaModel, computeBackoffWithJitterMs(0, 15000, null), '503', 'text');
              }
              lastError = new Error(`Gemma 4 (${keySlot}): ${gErrMsg}`);
            } catch (gErr) {
              if (gErr?.isUserCancelled || cancelSignal?.aborted) {
                throw createUserCancelledError();
              }
              setPairCooldown(currentKey, gemmaModel, computeBackoffWithJitterMs(0, 15000, null), gErr?.name === 'AbortError' ? 'timeout' : 'network', 'text');
              lastError = new Error(`Gemma 4 (${keySlot}): ${gErr?.name === 'AbortError' ? 'tempo limite excedido' : (gErr?.message || 'erro de rede')}`);
              pushTechnicalError('gemma4-fallback', `${keySlot} (${gemmaModel}): ${lastError.message}`);
            } finally {
              clearTimeout(gemmaTimeoutId);
              if (cancelSignal) cancelSignal.removeEventListener('abort', onExternalGemmaAbort);
            }
          }
        }
      }
    }

    if (allFailedByDailyQuota) {
      const elDaily = document.getElementById('dailyTokenCounter');
      if (elDaily) {
        elDaily.textContent = `🔴 Cota diária atingida (adicione outra chave em Credencial Ativa)`;
        elDaily.style.color = '#dc2626';
      }
    }

    throw lastError || new Error('Falha de conexão. Os arquivos permanecem salvos no disco para reprocessar.');
  }

  async function uploadLargeFileToGeminiFileAPI(blob, mimeType, apiKey) {
    const sig = computeBlobSignature(blob);
    const keyHash = getKeyShortHash(apiKey);
    const cacheKey = `${sig}|${keyHash}`;
    const cached = geminiFileUriCacheBySignatureAndKey.get(cacheKey);
    if (cached && cached.fileUri && (Date.now() - cached.uploadedAt) < 40 * 3600 * 1000) {
      uploadedFileSourceByUri.set(cached.fileUri, { blob, mimeType, signature: sig, ownerKeyHash: keyHash });
      return cached.fileUri;
    }

    const abortCtrl = new AbortController();
    const timeoutId = setTimeout(() => abortCtrl.abort(), 120000);
    try {
      const startUrl = `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`;
      const startRes = await fetch(startUrl, {
        method: 'POST',
        headers: {
          'X-Goog-Upload-Protocol': 'resumable',
          'X-Goog-Upload-Command': 'start',
          'X-Goog-Upload-Header-Content-Length': String(blob.size),
          'X-Goog-Upload-Header-Content-Type': mimeType,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ file: { display_name: 'ubs_file_' + Date.now() } }),
        signal: abortCtrl.signal
      });
      if (!startRes.ok) {
        throw new Error(`Falha ao iniciar upload de arquivo grande (HTTP ${startRes.status}).`);
      }
      const uploadUrl = startRes.headers.get('X-Goog-Upload-URL');
      if (!uploadUrl) throw new Error('Falha ao iniciar upload de arquivo grande.');

      const uploadRes = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          'Content-Length': String(blob.size),
          'X-Goog-Upload-Offset': '0',
          'X-Goog-Upload-Command': 'upload, finalize'
        },
        body: blob,
        signal: abortCtrl.signal
      });
      if (!uploadRes.ok) {
        throw new Error(`Falha ao concluir upload de arquivo grande (HTTP ${uploadRes.status}).`);
      }
      const fileInfo = await uploadRes.json();
      const fileUri = fileInfo?.file?.uri;
      if (fileUri) {
        geminiFileUriCacheBySignatureAndKey.set(cacheKey, { fileUri, mimeType, uploadedAt: Date.now() });
        uploadedFileSourceByUri.set(fileUri, { blob, mimeType, signature: sig, ownerKeyHash: keyHash });
      }
      return fileUri;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  const TELESSAUDE_SLUG_MAP = {
    'oftalmologia pediátrica': 'protocolo-de-oftalmologia-pediatrica',
    'oftalmologia pediatrica': 'protocolo-de-oftalmologia-pediatrica',
    'oftalmo pediátrica': 'protocolo-de-oftalmologia-pediatrica',
    'oftalmo pediatrica': 'protocolo-de-oftalmologia-pediatrica',
    'oftalmo infantil': 'protocolo-de-oftalmologia-pediatrica',
    'oftalmologia infantil': 'protocolo-de-oftalmologia-pediatrica',
    'endocrinologia pediátrica': 'protocolo-de-endocrinologia-pediatrica-ses',
    'endocrinologia pediatrica': 'protocolo-de-endocrinologia-pediatrica-ses',
    'urologia pediátrica': 'protocolo-de-encaminhamento-urologia-pediatrica',
    'urologia pediatrica': 'protocolo-de-encaminhamento-urologia-pediatrica',
    'neurologia pediátrica': 'protocolo-de-neurologia-pediatrica',
    'neurologia pediatrica': 'protocolo-de-neurologia-pediatrica',
    'neuropediatria': 'protocolo-de-neurologia-pediatrica',
    'hematologia pediátrica': 'protocolo-de-hematologia-pediatrica',
    'hematologia pediatrica': 'protocolo-de-hematologia-pediatrica',
    'saúde mental infantil': 'protocolo-de-saude-mental-infantil',
    'cardiologia': 'protocolo-de-cardiologia',
    'pneumologia': 'protocolo-de-pneumologia-adulto',
    'pna': 'protocolo-de-obstetricia',
    'pré-natal': 'protocolo-de-obstetricia',
    'prenatal': 'protocolo-de-obstetricia',
    'obstetrícia': 'protocolo-de-obstetricia',
    'endocrinologia': 'protocolo-de-endocrinologia-adulto-ses',
    'ortopedia': 'protocolo-de-ortopedia-adulto-ses',
    'pediatria': 'protocolo-de-neurologia-pediatrica',
    'neurologia': 'protocolo-de-neurologia-adulto-ses',
    'ginecologia': 'protocolo-de-ginecologia-adulto',
    'mastologia': 'protocolo-de-mastologia',
    'oftalmologia': 'protocolo-de-oftalmologia-adulto',
    'otorrinolaringologia': 'protocolo-de-otorrinolaringologia-adulto',
    'otorrino': 'protocolo-de-otorrinolaringologia-adulto',
    'cirurgia geral': 'protocolo-de-cirurgia-geral',
    'urologia': 'protocolo-de-urologia-adulto',
    'gastroenterologia': 'protocolo-de-gastroenterologia',
    'gastro': 'protocolo-de-gastroenterologia',
    'reumatologia': 'protocolo-de-reumatologia-ses',
    'nefrologia': 'protocolo-de-nefrologia-adulto',
    'vascular': 'protocolo-de-cirurgia-vascular',
    'angiologia': 'protocolo-de-cirurgia-vascular',
    'psiquiatria': 'protocolo-de-psiquiatria-adulto',
    'saúde mental': 'protocolo-de-psiquiatria-adulto',
    'dermatologia': 'protocolo-de-dermatologia',
    'dermato': 'protocolo-de-dermatologia',
    'fonoaudiologia': 'protocolo-de-reabilitacao-auditiva-adulto',
    'reabilitação': 'protocolo-de-reabilitacao-fisica',
    'proctologia': 'protocolo-de-proctologia-adulto',
    'hematologia': 'protocolo-de-hematologia-adulto',
    'infectologia': 'protocolo-de-infectologia',
    'dor': 'protocolo-de-tratamento-da-dor',
    'plástica': 'protocolo-de-cirurgia-plastica'
  };

  function getTelessaudeSlug(especialidade) {
    const norm = String(especialidade || '').toLowerCase();
    for (const [key, slug] of Object.entries(TELESSAUDE_SLUG_MAP)) {
      if (norm.includes(key)) return slug;
    }
    return null;
  }

  const telessaudeMemoryCache = window.__telessaudeCache = window.__telessaudeCache || {};

  async function fetchTelessaudeProtocol(slug) {
    if (!slug) return null;
    if (telessaudeMemoryCache[slug]) return telessaudeMemoryCache[slug];

    try {
      const cached = sessionStorage.getItem('telessaude_' + slug);
      if (cached) {
        const parsed = JSON.parse(cached);
        telessaudeMemoryCache[slug] = parsed;
        return parsed;
      }
    } catch (e) {}

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`https://api-site.telessauders.ufrgs.br/protocolo/${slug}/`, {
        signal: controller.signal
      });
      clearTimeout(timeoutId);
      if (!res.ok) return null;
      const data = await res.json();
      const result = {
        nome: data.nome,
        especialidade: data.especialidade,
        conteudo_extraido: data.conteudo_extraido || ''
      };
      telessaudeMemoryCache[slug] = result;
      try {
        sessionStorage.setItem('telessaude_' + slug, JSON.stringify(result));
      } catch (e) {}
      return result;
    } catch (err) {
      console.warn('Não foi possível conectar ao TelessaúdeRS em tempo real, usando base interna:', err);
      return null;
    }
  }

  function extractRelevantProtocolSection(fullProtocolText, caseEvidenceText, directCondition = '') {
    if (!fullProtocolText || fullProtocolText.length < 5000) return fullProtocolText;
    const normCase = String(caseEvidenceText || '').toLowerCase();
    const normDirect = String(directCondition || '').toLowerCase().trim();

    // Divide pelos blocos "Protocolo X –"
    const chunks = fullProtocolText.split(/(?=\bProtocolo\s+\d+\s*[-–])/i);
    if (chunks.length <= 1) {
      return fullProtocolText.slice(0, 50000);
    }

    const matchingChunks = [];
    const directWords = normDirect.match(/[a-záàâãéèêíïóôõöúçñ]{3,}/gi) || [];

    for (const chunk of chunks) {
      if (!chunk.trim()) continue;
      const firstLines = chunk.slice(0, 400).toLowerCase();
      const titleWords = firstLines.match(/[a-záàâãéèêíïóôõöúçñ]{3,}/gi) || [];
      const relevantWords = titleWords.filter(w => !['protocolo', 'adulto', 'pediatrico', 'condicoes', 'clinicas', 'necessidade', 'encaminhamento', 'servico', 'urgencia'].includes(w));

      let score = 0;

      // 1. Super bônus para condição/motivo específico digitado pelo médico
      for (const dw of directWords) {
        if (['investigacao', 'suspeita', 'quadro', 'caso', 'para', 'com'].includes(dw)) continue;
        if (firstLines.includes(dw)) {
          score += 30; // Prioridade máxima absoluta na busca direta!
        }
      }

      // 2. Pontuação adicional com base nos dados clínicos gerais da consulta
      for (const w of relevantWords) {
        if (normCase.includes(w)) {
          score += 2;
        }
      }

      if (score > 0 && /conte[úu]do\s+descritivo\s+m[íi]nimo/i.test(chunk)) {
        score += 5;
      }

      if (score > 0) {
        matchingChunks.push({ chunk, score });
      }
    }

    if (matchingChunks.length > 0) {
      matchingChunks.sort((a, b) => b.score - a.score);
      const topTexts = matchingChunks.slice(0, 2).map(m => m.chunk.trim());
      return topTexts.join('\n\n---\n\n');
    }

    return fullProtocolText.slice(0, 50000);
  }

  function cleanReferralOutputText(rawText) {
    return String(rawText || '')
      .replace(/^```[a-z]*\n?/gim, '')
      .replace(/```$/gim, '')
      .replace(/\*+/g, '')
      .replace(/^[ \t]*(?:EXAME\s+F[ÍI]SICO\s+(?:DIRECIONADO|FOCADO)|MOTIVO\s+DO\s+ENCAMINHAMENTO(?:\s+E\s+HIST[ÓO]RIA\s+CL[ÍI]NICA)?)\s*:\s*\n?/gim, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  async function generateLiveReferralDuringConsultation() {
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      openApiKeyModal();
      return;
    }
    const specialtySelect = document.getElementById('liveReferralSpecialtySelect');
    const customSpecialty = document.getElementById('liveReferralCustomSpecialty');
    const conditionInput = document.getElementById('liveReferralConditionInput');
    const extraDataInput = document.getElementById('liveReferralExtraDataInput');
    const editor = document.getElementById('liveReferralResultEditor');
    const btn = document.getElementById('btnGenerateLiveReferralNow');

    const especialidade = (customSpecialty?.value.trim()) || (specialtySelect?.value.trim()) || 'Especialidade Médica';
    const motivoEncaminhamento = (conditionInput?.value.trim()) || '';
    const dadosExtrasRegulacao = (extraDataInput?.value.trim()) || '';
    const quickNotes = (document.getElementById('quickNotesInput')?.value || '').trim();
    const prevConsult = (document.getElementById('previousConsultationInput')?.value || '').trim();
    const preExams = (document.getElementById('liveExamTranscriptionEditor')?.value || state.preTranscribedExamsText || '').trim();
    const draftTyped = (editor?.value || '').trim();

    if (btn) {
      btn.disabled = true;
      btn.textContent = `⏳ Gerando encaminhamento (${especialidade}) sem parar gravação...`;
    }

    try {
      let liveAudioPart = null;
      let liveWhisperTranscript = '';
      if (state.isRecording && state.recordingConsultationId && state.mediaRecorder) {
        try {
          if (state.mediaRecorder.state === 'recording') {
            state.mediaRecorder.requestData();
            await sleep(350);
          }
          if (state.lastChunkSavePromise) {
            await state.lastChunkSavePromise;
          }
          const partialBlob = await window.ScribeDB.assembleAudioBlob(state.recordingConsultationId);
          if (partialBlob && partialBlob.size > 0) {
            // Se o modo for 'whisper', OU 'auto' com áudio grande (>15MB) / Gemini instável, transcreve o áudio parcial localmente
            const liveMode = getAudioEngineMode();
            const useWhisperLive = (liveMode === 'whisper')
              || (liveMode === 'auto' && (partialBlob.size > 15 * 1024 * 1024 || (Date.now() - lastGeminiAudioOverloadAt) < 10 * 60 * 1000));
            if (useWhisperLive) {
              try {
                const wRes = await transcribeAudioBlobsWithLocalWhisper([partialBlob], (pct, stageMsg) => {
                  if (btn && stageMsg) btn.textContent = `⏳ ${stageMsg}`;
                });
                if (wRes && wRes.transcript && wRes.transcript.length >= 10) {
                  liveWhisperTranscript = fixBrazilianMedicationSpelling(wRes.transcript);
                }
              } catch (wLiveErr) {
                console.warn('Whisper Local no encaminhamento ao vivo falhou, usando fallback Gemini:', wLiveErr);
              }
            }
            if (!liveWhisperTranscript && partialBlob.size <= 15 * 1024 * 1024) {
              const cleanMime = normalizeAudioMimeType(partialBlob, '');
              const b64 = await blobToBase64(partialBlob);
              liveAudioPart = { inlineData: { mimeType: cleanMime, data: b64 } };
            }
          }
        } catch (_) {}
      }

      const slug = getTelessaudeSlug(especialidade);
      let telessaudeProtocol = null;
      if (slug) {
        try {
          telessaudeProtocol = await fetchTelessaudeProtocol(slug);
        } catch (_) {}
      }

      const combinedContextText = [
        prevConsult ? `=== EVOLUÇÃO ANTERIOR DO PACIENTE ===\n${prevConsult}` : '',
        quickNotes ? `=== ANOTAÇÕES RÁPIDAS DE HOJE ===\n${quickNotes}` : '',
        draftTyped ? `=== RASCUNHO DIGITADO PELO MÉDICO NO ENCAMINHAMENTO ===\n${draftTyped}` : ''
      ].filter(Boolean).join('\n\n') || 'Consulta em andamento (utilize o áudio/transcrição gravados até o momento, motivo e dados adicionais informados).';

      const caseEvidence = `${especialidade}\n${motivoEncaminhamento}\n${dadosExtrasRegulacao}\n${combinedContextText}\n${liveWhisperTranscript}`;
      const targetedProtocol = extractRelevantProtocolSection(telessaudeProtocol?.conteudo_extraido || '', caseEvidence, motivoEncaminhamento);

      const prompt = window.buildReferralPrompt({
        templateId: state.selectedTemplateId,
        templateName: state.templates[state.selectedTemplateId]?.name || 'Consulta APS',
        evolucaoTexto: combinedContextText,
        rawTranscript: liveWhisperTranscript,
        preTranscribedExamsText: preExams,
        especialidade,
        motivoEncaminhamento,
        dadosExtrasRegulacao,
        quickNotes,
        telessaudeProtocolText: targetedProtocol
      });

      const userParts = [];
      if (liveAudioPart && !liveWhisperTranscript) userParts.push(liveAudioPart);
      userParts.push({ text: prompt });

      const requestBody = {
        contents: [{ role: 'user', parts: userParts }],
        generationConfig: { temperature: 0.15, maxOutputTokens: 8192 }
      };

      const onLiveRefStatus = (msg) => {
        if (btn) btn.textContent = `⏳ ${msg}`;
      };

      let responseJson;
      try {
        ({ responseJson } = await callGeminiWithFallbackAndRetry(requestBody, apiKey, onLiveRefStatus, {
          maxRounds: 1,
          fastTimeoutMs: 45000,
          disableThinking: true,
          allowGemmaFallback: Boolean(liveWhisperTranscript || !liveAudioPart)
        }));
      } catch (audioRefErr) {
        if (liveAudioPart) {
          // Fallback imediato só com texto (Evolução Anterior + Notas + Motivo + Exames) se o WebM ainda em gravação falhar
          const textOnlyBody = {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.15, maxOutputTokens: 8192 }
          };
          ({ responseJson } = await callGeminiWithFallbackAndRetry(textOnlyBody, apiKey, onLiveRefStatus, { maxRounds: 1, fastTimeoutMs: 35000, disableThinking: true, allowGemmaFallback: true }));
        } else {
          throw audioRefErr;
        }
      }
      const refText = cleanReferralOutputText(extractGeminiCandidateText(responseJson));
      if (editor) editor.value = refText;
      addDailyTokenUsage(responseJson?.usageMetadata?.totalTokenCount || 800);
      showToast(`🏛️ Encaminhamento (${especialidade}) gerado durante o atendimento!`);
    } catch (err) {
      alert('Erro ao gerar encaminhamento durante a consulta: ' + err.message);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '⚡ Gerar Encaminhamento Agora (Sem Parar o Atendimento)';
      }
    }
  }

  async function generateStateReferral() {
    if (!state.activeConsultationId) {
      alert('Selecione um atendimento primeiro para gerar o encaminhamento.');
      return;
    }
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      openApiKeyModal();
      return;
    }

    const consult = await window.ScribeDB.getConsultation(state.activeConsultationId);
    if (!consult) return;

    const evolutionTextarea = document.getElementById('mainEvolutionEditor');
    const currentEvolutionText = (evolutionTextarea && evolutionTextarea.value.trim()) || consult.evolutionText;
    if (!currentEvolutionText || currentEvolutionText.length < 60 || currentEvolutionText.includes('A evolução estruturada aparecerá aqui...')) {
      alert('⚠️ A evolução clínica deste paciente ainda não foi finalizada pela IA. Aguarde a conclusão da transcrição (100%) antes de gerar o encaminhamento.');
      return;
    }

    const specialtySelect = document.getElementById('referralSpecialtySelect');
    const customSpecialty = document.getElementById('referralCustomSpecialty');
    const conditionInput = document.getElementById('referralConditionInput');
    const extraDataInput = document.getElementById('referralExtraDataInput');
    const btnGenerate = document.getElementById('btnGenerateReferral');

    // Se o médico preencheu manualmente o campo livre "Ou digite outra especialidade", usa ele;
    // caso contrário, usa estritamente a especialidade selecionada no dropdown!
    const customVal = (customSpecialty && customSpecialty.value.trim()) || '';
    const selectVal = (specialtySelect && specialtySelect.value.trim()) || '';
    const especialidade = customVal || selectVal || 'Especialidade Médica';
    const motivoEncaminhamento = (conditionInput && conditionInput.value.trim()) || '';
    const dadosExtrasRegulacao = extraDataInput ? extraDataInput.value.trim() : '';

    if (btnGenerate) {
      btnGenerate.disabled = true;
      btnGenerate.textContent = `⏳ Consultando Protocolo TelessaúdeRS (${especialidade})...`;
    }

    try {
      const slug = getTelessaudeSlug(especialidade);
      let telessaudeProtocol = null;
      if (slug) {
        try {
          telessaudeProtocol = await fetchTelessaudeProtocol(slug);
        } catch (e) {
          console.warn('Erro ao consultar TelessaúdeRS:', e);
        }
      }

      if (btnGenerate) {
        btnGenerate.textContent = motivoEncaminhamento
          ? `⏳ Buscando protocolo direto de "${motivoEncaminhamento}"...`
          : '⏳ Enquadrando caso no protocolo e checando pendências...';
      }

      const caseEvidence = `${especialidade}\n${motivoEncaminhamento}\n${dadosExtrasRegulacao}\n${currentEvolutionText}\n${consult.quickNotes || ''}`;
      const targetedProtocol = extractRelevantProtocolSection(telessaudeProtocol?.conteudo_extraido || '', caseEvidence, motivoEncaminhamento);

      const prompt = window.buildReferralPrompt({
        templateId: consult.templateId,
        templateName: consult.templateName,
        evolucaoTexto: currentEvolutionText,
        rawTranscript: consult.rawTranscript || '',
        preTranscribedExamsText: consult.preTranscribedExamsText || '',
        especialidade,
        motivoEncaminhamento,
        dadosExtrasRegulacao,
        quickNotes: consult.quickNotes,
        telessaudeProtocolText: targetedProtocol
      });

      const requestBody = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.15, maxOutputTokens: 65536 }
      };

      const { responseJson } = await callGeminiWithFallbackAndRetry(requestBody, apiKey);
      const rawRefText = extractGeminiCandidateText(responseJson);
      const refText = cleanReferralOutputText(rawRefText);
      const tokens = responseJson?.usageMetadata?.totalTokenCount || 800;

      if (!Array.isArray(consult.referrals)) {
        consult.referrals = [];
        if (consult.referralText) {
          consult.referrals.push({
            id: 'ref_legacy',
            specialty: consult.referralSpecialty || 'Especialidade',
            text: consult.referralText,
            createdAt: consult.updatedAt || Date.now()
          });
        }
      }

      // Extrai o enquadramento de condição do protocolo se existir no texto gerado
      const condMatch = refText.match(/•\s*Condição(?:\s*Clínica)?:\s*([^\n\r]+)/i);
      const protocolCondition = condMatch ? condMatch[1].trim() : '';

      const newRefItem = {
        id: 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        specialty: especialidade,
        protocolCondition,
        text: refText,
        createdAt: Date.now()
      };

      consult.referrals.push(newRefItem);
      consult.referralText = refText;
      consult.referralSpecialty = especialidade;
      await window.ScribeDB.saveConsultation(consult);
      addDailyTokenUsage(tokens);

      // Limpa campo customizado para facilitar gerar a próxima especialidade sem travar!
      if (customSpecialty) customSpecialty.value = '';

      state.activeReferralId = newRefItem.id;
      renderSavedReferralsForConsultation(consult);
      openSpecificReferralInEditor(consult, newRefItem.id);
      await refreshQueueSidebar();
      showToast(`🏛️ Encaminhamento #${consult.referrals.length} (${especialidade}) salvo com protocolo TelessaúdeRS!`);
    } catch (err) {
      alert('Erro ao gerar encaminhamento: ' + err.message);
    } finally {
      if (btnGenerate) {
        btnGenerate.disabled = false;
        btnGenerate.textContent = '🏛️ Gerar Encaminhamento conforme Protocolo TelessaúdeRS (Regulação Estadual)';
      }
    }
  }

  async function improveCurrentReferral() {
    if (!state.activeConsultationId) return;
    const apiKey = getSavedApiKey();
    if (!apiKey) {
      openApiKeyModal();
      return;
    }
    const editor = document.getElementById('referralResultEditor');
    const currentRefText = (editor && editor.value.trim()) || '';
    if (!currentRefText) {
      alert('Gere ou selecione um encaminhamento primeiro para poder melhorá-lo.');
      return;
    }
    const consult = await window.ScribeDB.getConsultation(state.activeConsultationId);
    if (!consult) return;

    const btn = document.getElementById('btnImproveReferral');
    const instrInput = document.getElementById('referralImproveInstruction');
    const improvementInstruction = (instrInput && instrInput.value.trim()) || '';
    const evolutionTextarea = document.getElementById('mainEvolutionEditor');
    const currentEvolutionText = (evolutionTextarea && evolutionTextarea.value.trim()) || consult.evolutionText || '';
    const extraDataInput = document.getElementById('referralExtraDataInput');
    const dadosExtrasRegulacao = extraDataInput ? extraDataInput.value.trim() : '';

    let activeSpec = consult.referralSpecialty || 'Especialidade Médica';
    if (Array.isArray(consult.referrals) && state.activeReferralId) {
      const found = consult.referrals.find(r => r.id === state.activeReferralId);
      if (found && found.specialty) activeSpec = found.specialty;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Melhorando...';
    }

    try {
      const prompt = window.buildImproveReferralPrompt({
        currentReferralText: currentRefText,
        evolucaoTexto: currentEvolutionText,
        rawTranscript: consult.rawTranscript || '',
        preTranscribedExamsText: consult.preTranscribedExamsText || '',
        quickNotes: consult.quickNotes || '',
        dadosExtrasRegulacao,
        especialidade: activeSpec,
        improvementInstruction
      });
      const requestBody = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.15, maxOutputTokens: 65536 }
      };
      const { responseJson } = await callGeminiWithFallbackAndRetry(requestBody, apiKey);
      const improvedText = cleanReferralOutputText(extractGeminiCandidateText(responseJson));

      if (!improvedText || improvedText.length < 40) {
        throw new Error('A IA retornou uma resposta vazia ou muito curta.');
      }

      if (editor) editor.value = improvedText;
      if (instrInput) instrInput.value = '';
      if (Array.isArray(consult.referrals) && state.activeReferralId) {
        const idx = consult.referrals.findIndex(r => r.id === state.activeReferralId);
        if (idx >= 0) {
          consult.referrals[idx].text = improvedText;
        }
      }
      consult.referralText = improvedText;
      await window.ScribeDB.saveConsultation(consult);
      addDailyTokenUsage(responseJson?.usageMetadata?.totalTokenCount || 800);
      renderSavedReferralsForConsultation(consult);
      showToast('✨ Encaminhamento melhorado e enriquecido com sucesso!');
    } catch (err) {
      alert('Erro ao melhorar encaminhamento: ' + err.message);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = '✨ Melhorar Encaminhamento';
      }
    }
  }

  function toggleReferralDrawer(forceOpen) {
    const body = document.getElementById('referralDrawerBody');
    const btn = document.getElementById('referralDrawerToggleBtn');
    if (!body) return;
    const isHidden = body.style.display === 'none';
    const shouldOpen = typeof forceOpen === 'boolean' ? forceOpen : isHidden;
    body.style.display = shouldOpen ? 'block' : 'none';
    if (btn) {
      btn.textContent = shouldOpen ? '▲ Minimizar' : '▼ Abrir Encaminhamentos';
    }
  }

  function renderSavedReferralsForConsultation(consult) {
    const listWrap = document.getElementById('savedReferralsListContainer');
    const listEl = document.getElementById('savedReferralsList');
    const countBadge = document.getElementById('savedReferralsCountBadge');
    const outBox = document.getElementById('referralOutputContainer');

    let refs = Array.isArray(consult?.referrals) ? consult.referrals : [];
    if (refs.length === 0 && consult?.referralText) {
      refs = [{
        id: 'ref_legacy',
        specialty: consult.referralSpecialty || 'Especialidade',
        priority: 'Prioritário',
        text: consult.referralText,
        createdAt: consult.updatedAt || Date.now()
      }];
    }

    if (countBadge) {
      countBadge.textContent = `${refs.length} salvo(s)`;
    }

    if (!listWrap || !listEl) return;

    if (refs.length === 0) {
      listWrap.style.display = 'none';
      listEl.innerHTML = '';
      if (outBox) outBox.style.display = 'none';
      return;
    }

    listWrap.style.display = 'block';
    listEl.innerHTML = '';

    refs.forEach((refItem, idx) => {
      const row = document.createElement('div');
      row.className = `saved-ref-item ${state.activeReferralId === refItem.id ? 'active' : ''}`;
      row.innerHTML = `
        <div style="font-weight: 600; font-size: 13px; color: var(--text-main);">
          ${idx + 1}. ${escapeHtml(refItem.specialty)}
          ${refItem.protocolCondition ? `<span style="font-size: 11.5px; font-weight: 500; color: var(--accent); margin-left: 6px;">[${escapeHtml(refItem.protocolCondition)}]</span>` : ''}
        </div>
        <div style="display: flex; gap: 6px; align-items: center;">
          <button type="button" class="btn btn-secondary btn-sm btn-ref-open">
            ${state.activeReferralId === refItem.id ? 'Aberto' : 'Abrir'}
          </button>
          <button type="button" class="btn btn-primary btn-sm btn-ref-copy">
            Copiar
          </button>
          <button type="button" class="btn btn-danger-quiet btn-sm btn-ref-del" title="Excluir este encaminhamento">
            Excluir
          </button>
        </div>
      `;

      row.querySelector('.btn-ref-open').addEventListener('click', () => {
        if (state.activeReferralId === refItem.id) {
          state.activeReferralId = null;
          if (outBox) outBox.style.display = 'none';
          renderSavedReferralsForConsultation(consult);
        } else {
          openSpecificReferralInEditor(consult, refItem.id);
        }
      });

      row.querySelector('.btn-ref-copy').addEventListener('click', (ev) => {
        copyToClipboard(refItem.text, `🏛️ Encaminhamento #${idx + 1} (${refItem.specialty}) copiado!`, ev.currentTarget);
      });

      row.querySelector('.btn-ref-del').addEventListener('click', async () => {
        if (!confirm(`Excluir o encaminhamento "${idx + 1}. ${refItem.specialty}"?`)) return;
        consult.referrals = refs.filter(r => r.id !== refItem.id);
        if (consult.referrals.length === 0) {
          consult.referralText = '';
          consult.referralSpecialty = '';
        }
        if (state.activeReferralId === refItem.id) {
          state.activeReferralId = null;
          if (outBox) outBox.style.display = 'none';
        }
        await window.ScribeDB.saveConsultation(consult);
        renderSavedReferralsForConsultation(consult);
        await refreshQueueSidebar();
      });

      listEl.appendChild(row);
    });
  }

  function openSpecificReferralInEditor(consult, refId) {
    const refs = Array.isArray(consult?.referrals) ? consult.referrals : [];
    const target = refs.find(r => r.id === refId);
    const outBox = document.getElementById('referralOutputContainer');
    const editor = document.getElementById('referralResultEditor');
    const titleEl = document.getElementById('activeReferralTitleLabel');
    if (!target || !outBox || !editor) return;

    state.activeReferralId = refId;
    const idx = refs.indexOf(target) + 1;
    if (titleEl) {
      titleEl.textContent = `${idx}. Encaminhamento — ${target.specialty}:`;
    }
    editor.value = target.text;
    outBox.style.display = 'block';
    renderSavedReferralsForConsultation(consult);

    editor.oninput = async () => {
      target.text = editor.value;
      await window.ScribeDB.saveConsultation(consult);
    };
  }

  async function checkCrashRecoveryAndLoadHistory() {
    const all = await window.ScribeDB.getAllConsultations();
    let recoveredCount = 0;
    let nextDayAutoQueuedCount = 0;
    const todayStr = new Date().toDateString();

    for (const c of all) {
      if (c.status === 'recording' || c.status === 'uploading') {
        if (c.chunkCount > 0 || c.examFileCount > 0 || (c.quickNotes && c.quickNotes.trim())) {
          c.status = 'queued';
          c.errorMessage = 'Recuperado automaticamente do disco local';
          await window.ScribeDB.saveConsultation(c);
          recoveredCount++;
        } else {
          await window.ScribeDB.deleteConsultation(c.id);
        }
      } else if (c.status === 'error') {
        // Se falhou por limite de um modelo específico (ex: 429 limit: 20 no gemini-3.6-flash ou 404/503),
        // marca o modelo citado como esgotado hoje e coloca de volta na fila imediatamente para transcrever nos outros modelos!
        const errStr = String(c.errorMessage || '');
        const modelMatch = errStr.match(/model:\s*(?:models\/)?(gemini-[a-z0-9.-]+)/i);
        if (modelMatch && modelMatch[1]) {
          markModelExhaustedForToday(modelMatch[1].replace(/[.,;]+$/, ''), getSavedApiKey());
        }
        const lastAttemptDay = new Date(c.updatedAt || c.createdAt).toDateString();
        const isQuotaOrModelError = /429|503|404|quota|limite|no longer available|not found/i.test(errStr);
        if (lastAttemptDay !== todayStr || isQuotaOrModelError) {
          c.status = 'queued';
          c.errorMessage = '';
          c.updatedAt = Date.now();
          await window.ScribeDB.saveConsultation(c);
          nextDayAutoQueuedCount++;
        }
      } else if (c.status === 'done' && c.evolutionText) {
        let needsSave = false;
        // Repara automaticamente qualquer evolução anterior que tenha ficado com JSON bruto ou CID no meio do texto!
        if (c.evolutionText.includes('"evolucao_completa"') || /\((?:CID(?:-1[01])?|CIAP(?:-2)?)\s*:/i.test(c.evolutionText)) {
          if (c.evolutionText.includes('"evolucao_completa"')) {
            const repaired = parseGeminiEvolutionResponse(c.evolutionText);
            if (repaired.evolucao_completa) {
              c.evolutionText = repaired.evolucao_completa;
              if (repaired.transcricao_literal_do_audio && !c.rawTranscript) {
                c.rawTranscript = repaired.transcricao_literal_do_audio;
              }
            }
          }
          const { cleanText, codes } = cleanAndExtractCidFromEvolution(
            c.evolutionText,
            c.cidCiapCodes,
            c.templateId,
            c.previousConsultationText || '',
            c.soapSubtypeHeader || '',
            c.patientAge || '',
            c.patientSex || '',
            c.rawTranscript || '',
            c.vdVisitDate || '',
            c.quickNotes || '',
            c.zScoreSummary || '',
            Boolean(c.examFileCount > 0 || c.preTranscribedExamsText),
            c.preTranscribedExamsText || '',
            getPosteriorFlagForConsult(c),
            c.posteriorDateStr || '',
            c.posteriorTimeStr || ''
          );
          c.evolutionText = cleanText;
          c.cidCiapCodes = codes;
          needsSave = true;
        }
        // Limpa automaticamente evoluções já geradas que tenham ficado com linguagem informal, exames laboratoriais prolixos, cabeçalho duplicado ou TC em ultrassonografia!
        if (
          c.evolutionText.includes('Exame físico não detalhado') ||
          c.evolutionText.includes('pruft') ||
          c.evolutionText.includes('desandou') ||
          c.evolutionText.includes('dor de barriga') ||
          c.evolutionText.includes('# Hipótese:') ||
          /ULTRASSONOGRAFIA\s*\n\s*-\s*TC\b/i.test(c.evolutionText) ||
          /Hemograma\s*\(/i.test(c.evolutionText)
        ) {
          const { cleanText, codes } = cleanAndExtractCidFromEvolution(
            c.evolutionText,
            c.cidCiapCodes,
            c.templateId,
            c.previousConsultationText || '',
            c.soapSubtypeHeader || '',
            c.patientAge || '',
            c.patientSex || '',
            c.rawTranscript || '',
            c.vdVisitDate || '',
            c.quickNotes || '',
            c.zScoreSummary || '',
            Boolean(c.examFileCount > 0 || c.preTranscribedExamsText),
            c.preTranscribedExamsText || '',
            getPosteriorFlagForConsult(c),
            c.posteriorDateStr || '',
            c.posteriorTimeStr || ''
          );
          if (cleanText !== c.evolutionText) {
            c.evolutionText = cleanText;
            c.cidCiapCodes = codes;
            needsSave = true;
          }
        }

        // Se for uma consulta SOAP (não Pré-Natal) que tinha evolução anterior colada e copiou exames antigos por engano, limpa os exames antigos!
        if (c.templateId !== 'prenatal' && c.previousConsultationText && /(?:EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA)/i.test(c.evolutionText)) {
          const cleanedSoap = enforcePreviousHeaderAndExams(
            c.evolutionText,
            c.previousConsultationText,
            c.templateId,
            c.soapSubtypeHeader || '',
            c.patientAge || '',
            c.patientSex || '',
            c.rawTranscript || '',
            c.vdVisitDate || '',
            c.quickNotes || '',
            c.zScoreSummary || '',
            Boolean(c.examFileCount > 0 || c.preTranscribedExamsText),
            c.preTranscribedExamsText || '',
            getPosteriorFlagForConsult(c),
            c.posteriorDateStr || '',
            c.posteriorTimeStr || ''
          );
          if (cleanedSoap !== c.evolutionText) {
            c.evolutionText = cleanedSoap;
            needsSave = true;
          }
        }

        // Repara evoluções salvas em que uma palavra comum (avaliação, conduta, plano...) no MEIO de uma frase
        // foi confundida com título de seção e separada por linhas em branco (bug de espaçamento).
        if (c.evolutionText) {
          const healedText = c.evolutionText.replace(
            /([^\n.!?:;>])[ \t]*\n{2,}[ \t]*(avaliação|conduta|plano|objetivo|subjetivo)\b/g,
            '$1 $2'
          );
          if (healedText !== c.evolutionText) {
            c.evolutionText = healedText;
            needsSave = true;
          }
        }

        // Repara evoluções já salvas que tinham subtítulos espúrios no Pré-Natal, vacinas duplicadas ou falso alerta de Tabagismo (ex: Tabagista passiva / Ex-tabagista)
        if (
          /ULTRASSONOGRAFIAS\s*\/\s*IMAGEM|-\s*LABORATORIAIS\s*:/i.test(c.evolutionText) ||
          /^#\s*(?:Tabagist[ao]\s+passiv[oa]|Ex-?tabagista|Nega\s+tabagismo)/im.test(c.evolutionText) ||
          (Array.isArray(c.auditAlerts) && c.auditAlerts.length > 0)
        ) {
          const { cleanText } = cleanAndExtractCidFromEvolution(
            c.evolutionText,
            c.cidCiapCodes,
            c.templateId,
            c.previousConsultationText || '',
            c.soapSubtypeHeader || '',
            c.patientAge || '',
            c.patientSex || '',
            c.rawTranscript || '',
            c.vdVisitDate || '',
            c.quickNotes || '',
            c.zScoreSummary || '',
            Boolean(c.examFileCount > 0 || c.preTranscribedExamsText),
            c.preTranscribedExamsText || '',
            getPosteriorFlagForConsult(c),
            c.posteriorDateStr || '',
            c.posteriorTimeStr || ''
          );
          if (cleanText !== c.evolutionText) {
            c.evolutionText = cleanText;
            needsSave = true;
          }
          if (Array.isArray(c.auditAlerts) && c.auditAlerts.length > 0) {
            const freshAlerts = mergePipelineAndFieldAuditAlerts(c.auditAlerts, c.evolutionText, c.templateId);
            if (JSON.stringify(c.auditAlerts) !== JSON.stringify(freshAlerts)) {
              c.auditAlerts = freshAlerts;
              needsSave = true;
            }
          }
        }
        if (needsSave) {
          await window.ScribeDB.saveConsultation(c);
        }
      }
    }

    await refreshQueueSidebar();

    // Se o médico tem PIN fixo configurado, sincroniza silenciosamente atendimentos e limites de cotas da nuvem
    if (getSavedSyncPin()) {
      pullConsultationsFromCloud(true).catch(() => {});
    }

    if (recoveredCount > 0 || nextDayAutoQueuedCount > 0) {
      const total = recoveredCount + nextDayAutoQueuedCount;
      showToast(`🔄 ${total} gravação(ões) pendente(s) entrou(aram) na fila automática de envio!`);
      if (getSavedApiKey()) {
        processQueueInBackground();
      }
    } else if ((await window.ScribeDB.getAllConsultations()).some(c => c.status === 'queued') && getSavedApiKey()) {
      processQueueInBackground();
    }
  }

  async function autoRetryTransientErrors() {
    try {
      if (state.queueRunning || !getSavedApiKey()) return;
      const all = await window.ScribeDB.getAllConsultations();
      let count = 0;
      for (const c of all) {
        if (c.status !== 'error') continue;
        const msg = String(c.errorMessage || '');
        if (/Credencial de API inv/i.test(msg)) continue;
        if (!/503|429|demand|limite|limit|quota|timeout|tempo limite|network|fetch|conex|inst[áa]vel|overload|unavailable|transcrever a continua/i.test(msg)) continue;
        const tries = c.autoRetryCount || 0;
        if (tries >= 10) continue;
        // espera cresce a cada tentativa: 2, 4, 6, 8 e no máximo 10 minutos
        if (Date.now() - (c.updatedAt || 0) < 120000 * Math.min(5, tries + 1)) continue;
        c.autoRetryCount = tries + 1;
        c.status = 'queued';
        c.errorMessage = '';
        const hasFreshStage1 = isStage1TranscriptComplete(c);
        const hasPartialCheckpoints = Array.isArray(c._stage1CompletedSegments) && c._stage1CompletedSegments.some(Boolean);
        if (c.chunkCount > 0 && !hasFreshStage1 && !hasPartialCheckpoints) {
          if (c.previousRawTranscript && c.previousRawTranscript.length >= 50) {
            c.previousEvolutionText = '';
          }
          c.rawTranscript = c.previousRawTranscript || '';
        }
        c.updatedAt = Date.now();
        await window.ScribeDB.saveConsultation(c);
        count++;
      }
      if (count > 0) {
        await refreshQueueSidebar();
        showToast(`🔄 Reenviando automaticamente ${count} consulta(s) que falharam por instabilidade do Google...`);
        processQueueInBackground();
      }
    } catch (_) {}
  }

  async function testSavedApiKeysValidity() {
    const out = document.getElementById('apiKeysTestResult');
    if (!out) return;
    const keys = getSavedApiKeysList();
    if (keys.length === 0) {
      out.innerHTML = '⚠️ Nenhuma chave detectada neste navegador. Cole a chave e salve.';
      return;
    }
    out.innerHTML = '⏳ Testando cada chave no Google...';
    const lines = [];
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const masked = `${k.slice(0, 6)}...${k.slice(-4)}`;
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(k)}`);
        if (res.ok) {
          const d = await res.json();
          const rawList = d.models || [];
          const restAudioModels = rawList
            .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
            .map(m => (m.name || '').replace(/^models\//, ''))
            .filter(n => n && (n.includes('flash') || n.includes('hydrogen')) && !/tts|embedding|imagen|banana|image|veo|robotics|computer-use|1\.0|1\.5|2\.0|3\.7|live|native-audio-dialog|omni/i.test(n));
          const liveModels = rawList
            .filter(m => (m.supportedGenerationMethods || []).includes('bidiGenerateContent'))
            .map(m => (m.name || '').replace(/^models\//, ''))
            .filter(n => n && !/tts|translate/i.test(n));
          const gemma4Models = rawList
            .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
            .map(m => (m.name || '').replace(/^models\//, ''))
            .filter(n => n && n.includes('gemma-4'));

          lines.push(`✅ Chave ${i + 1} (${masked}): válida!`);
          lines.push(`   • Áudio + Evolução (Flash/Hydrogen): ${restAudioModels.length ? restAudioModels.join(', ') : 'nenhum encontrado'}`);
          lines.push(`   • Emergência Live (áudio): ${liveModels.length ? liveModels.join(', ') : 'nenhum'}`);
          if (gemma4Models.length) {
            lines.push(`   • Emergência Texto (Etapa 2): ${gemma4Models.join(', ')}`);
          }
        } else {
          const e = await res.json().catch(() => ({}));
          lines.push(`❌ Chave ${i + 1} (${masked}): ${e?.error?.message || 'HTTP ' + res.status}`);
        }
      } catch (err) {
        lines.push(`⚠️ Chave ${i + 1} (${masked}): falha de rede (${err.message})`);
      }
    }
    lines.push(keys.length < 2 ? '⚠️ Só 1 chave detectada neste navegador.' : `ℹ️ ${keys.length} chaves detectadas. Chaves do mesmo projeto/conta Google dividem a mesma cota e o mesmo erro 503.`);
    out.innerHTML = lines.map(l => escapeHtml(l)).join('<br>');
  }

  function getLocalDateKeyForBatch(inputDate) {
    if (inputDate === null || inputDate === undefined || inputDate === '') return '';
    const dt = (inputDate instanceof Date) ? inputDate : new Date(inputDate);
    if (!(dt instanceof Date) || Number.isNaN(dt.getTime())) return '';
    const yyyy = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  function getTodayConsultationsForBatch(consultations, nowDate = new Date(), mode = 'reorganize', savedAudioMap = null) {
    const normalizedMode = (mode === 'retranscribe') ? 'retranscribe' : 'reorganize';
    const targetDateKey = getLocalDateKeyForBatch(nowDate instanceof Date ? nowDate : new Date(nowDate || Date.now()));
    const list = Array.isArray(consultations) ? consultations : [];
    const eligible = [];
    const skipped = [];
    let todayTotal = 0;

    for (const c of list) {
      if (!c || !c.id) continue;
      const itemDateKey = getLocalDateKeyForBatch(c.createdAt || c.updatedAt);
      if (!targetDateKey || itemDateKey !== targetDateKey) continue;
      todayTotal++;

      if (c.status === 'recording' || c.status === 'uploading' || c.status === 'queued') {
        skipped.push({ consultation: c, reason: `status-${c.status}` });
        continue;
      }

      if (normalizedMode === 'reorganize') {
        const hasTranscript = String(c.rawTranscript || '').trim().length >= 15;
        if (hasTranscript) {
          eligible.push(c);
        } else {
          skipped.push({ consultation: c, reason: 'no-transcript' });
        }
      } else {
        const audioInfo = (savedAudioMap && typeof savedAudioMap === 'object') ? savedAudioMap[c.id] : null;
        const hasAudioFromMap = Boolean(audioInfo && ((audioInfo.chunkCount || 0) > 0 || (audioInfo.totalBytes || 0) > 0));
        const hasAudioFallback = (savedAudioMap === null || savedAudioMap === undefined)
          && Boolean(!c.audioDeleted && ((c.chunkCount || 0) > 0 || (c.audioBytes || 0) > 0 || c.hasAudio));
        if (hasAudioFromMap || hasAudioFallback || Boolean(c.remoteFileUri)) {
          eligible.push(c);
        } else {
          skipped.push({ consultation: c, reason: 'no-audio' });
        }
      }
    }

    eligible.sort((a, b) => {
      const ta = Number(a.createdAt || a.updatedAt || 0);
      const tb = Number(b.createdAt || b.updatedAt || 0);
      if (ta !== tb) return ta - tb;
      return String(a.id).localeCompare(String(b.id));
    });

    return {
      dateKey: targetDateKey,
      mode: normalizedMode,
      todayTotal,
      eligible,
      skipped
    };
  }

  const batchReprocessState = {
    running: false,
    cancelRequested: false,
    mode: '',
    total: 0,
    currentIndex: 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    currentConsultId: null,
    currentPatientLabel: '',
    lastSummary: null
  };

  function updateBatchReprocessUI() {
    const btnMain = document.getElementById('btnBatchReprocessToday');
    const btnCancel = document.getElementById('btnCancelBatchReprocessToday');
    if (batchReprocessState.running) {
      const verb = batchReprocessState.mode === 'retranscribe' ? 'Retranscrevendo' : 'Reorganizando';
      const idx = Math.max(1, batchReprocessState.currentIndex || 1);
      const total = Math.max(1, batchReprocessState.total || 1);
      if (btnMain) {
        btnMain.textContent = batchReprocessState.cancelRequested
          ? `${verb} ${idx}/${total} (cancelando...)`
          : `${verb} ${idx}/${total}...`;
        btnMain.disabled = false;
      }
      if (btnCancel) {
        btnCancel.style.display = 'inline-flex';
        btnCancel.disabled = batchReprocessState.cancelRequested;
        btnCancel.textContent = batchReprocessState.cancelRequested ? 'Cancelando...' : 'Cancelar lote';
      }
    } else {
      if (btnMain) {
        btnMain.textContent = 'Reprocessar hoje';
        btnMain.disabled = false;
      }
      if (btnCancel) {
        btnCancel.style.display = 'none';
        btnCancel.disabled = false;
        btnCancel.textContent = 'Cancelar lote';
      }
    }
  }

  function cancelTodayBatchReprocess() {
    if (!batchReprocessState.running) return false;
    batchReprocessState.cancelRequested = true;
    updateBatchReprocessUI();
    showToast('Cancelamento solicitado — interrompendo após a consulta atual.', 'warn');
    return true;
  }

  async function runSingleConsultationInTodayBatch(consultation, mode, apiKey, onItemProgress = null) {
    const normalizedMode = (mode === 'retranscribe') ? 'retranscribe' : 'reorganize';
    const fresh = (await window.ScribeDB.getConsultation(consultation.id)) || { ...consultation };

    const originalSnapshot = {
      status: fresh.status,
      errorMessage: fresh.errorMessage || '',
      rawTranscript: fresh.rawTranscript || '',
      previousEvolutionText: fresh.previousEvolutionText || '',
      forceCloudAudioTranscription: Boolean(fresh.forceCloudAudioTranscription),
      _stage1Complete: fresh._stage1Complete,
      _stage1CompletedSegments: Array.isArray(fresh._stage1CompletedSegments) ? [...fresh._stage1CompletedSegments] : [],
      _stage1SegmentStates: Array.isArray(fresh._stage1SegmentStates) ? fresh._stage1SegmentStates.map(s => ({ ...s })) : [],
      _stage1AudioSignature: fresh._stage1AudioSignature || '',
      _diagTelemetry: fresh._diagTelemetry || null
    };

    const runToken = issueConsultationRunToken(fresh.id);
    let workConsult = null;

    if (normalizedMode === 'reorganize') {
      const savedRaw = String(fresh.rawTranscript || '').trim();
      if (savedRaw.length < 15) {
        throw new Error('Consulta sem transcrição salva para reorganizar.');
      }
      workConsult = {
        ...fresh,
        forceCloudAudioTranscription: false,
        _forceStage2Only: true,
        _stage1Complete: true
      };
      const prevAnchor = computeTranscriptAnchorHash(fresh.previousRawTranscript || '');
      const rawAnchor = computeTranscriptAnchorHash(savedRaw);
      if (fresh.previousRawTranscript && fresh.previousRawTranscript.length >= 50
        && ((prevAnchor && rawAnchor && prevAnchor === rawAnchor) || (prevAnchor && Array.isArray(fresh._appendedSegmentIds) && fresh._appendedSegmentIds.includes(prevAnchor)))) {
        workConsult.previousEvolutionText = '';
      }
    } else {
      const validChunks = await getValidLocalAudioChunks(fresh);
      const hasAudio = validChunks.length > 0 || Boolean(fresh.remoteFileUri);
      if (!hasAudio) {
        throw new Error('Áudio não encontrado no disco local.');
      }
      workConsult = {
        ...fresh,
        forceCloudAudioTranscription: true,
        _forceStage2Only: false,
        _stage1Complete: false,
        _stage1CompletedSegments: [],
        _stage1SegmentStates: [],
        _stage1AudioSignature: '',
        _diagTelemetry: null,
        rawTranscript: fresh.previousRawTranscript || ''
      };
      if (fresh.previousRawTranscript && fresh.previousRawTranscript.length >= 50) {
        workConsult.previousEvolutionText = '';
      }
    }

    try {
      const result = await processSingleConsultationWithGemini(workConsult, apiKey, onItemProgress, null, runToken);
      const nowTs = Date.now();
      const savedItem = await saveConsultationFields(fresh.id, (cur) => {
        const oldEvo = String(cur.evolutionText || '');
        if (oldEvo.trim().length > 0) {
          cur.previousEvolutionBackup = oldEvo;
          cur.previousEvolutionBackupAt = nowTs;
          const prevBackups = Array.isArray(cur.evolutionBackups) ? cur.evolutionBackups : [];
          cur.evolutionBackups = [{ at: nowTs, text: oldEvo }, ...prevBackups].slice(0, 5);
        }
        cur.status = 'done';
        cur.errorMessage = '';
        cur.evolutionText = result.evolutionText;
        cur.cidCiapCodes = result.cidCiapCodes || [];
        cur.soapParts = result.soapParts;
        cur.auditAlerts = result.auditAlerts || [];
        cur.suggestedSpecialty = result.suggestedSpecialty || '';
        cur.tokensUsed = result.tokensUsed || 0;
        cur.modelUsed = result.modelUsed || '';
        if (result.diagTelemetry) {
          cur._diagTelemetry = result.diagTelemetry;
        }
        if (normalizedMode === 'retranscribe') {
          const prevRawKept = String(cur.previousRawTranscript || '');
          const newRaw = String(result.rawTranscript || '');
          const existingAppendedIds = Array.isArray(cur._appendedSegmentIds) ? cur._appendedSegmentIds : [];
          const newAppendedIds = Array.isArray(result.appendedSegmentIds) ? result.appendedSegmentIds : [];
          const mergedAppendedIds = [...new Set([...existingAppendedIds, ...newAppendedIds])];
          const prevAnchor = computeTranscriptAnchorHash(prevRawKept);
          const newAnchor = computeTranscriptAnchorHash(newRaw);
          const alreadyContainsPrev = Boolean(result.includesPreviousRaw)
            || Boolean(prevAnchor && newAnchor && prevAnchor === newAnchor)
            || Boolean(prevAnchor && mergedAppendedIds.includes(prevAnchor));
          cur.rawTranscript = (prevRawKept && !alreadyContainsPrev)
            ? `${prevRawKept}\n\n--- [CONTINUAÇÃO DO ATENDIMENTO] ---\n${newRaw}`
            : newRaw;
          cur._appendedSegmentIds = mergedAppendedIds;
          cur._stage1Complete = result.stage1Complete !== false;
          cur.forceCloudAudioTranscription = false;
          if (Array.isArray(result.stage1SegmentStates)) cur._stage1SegmentStates = result.stage1SegmentStates;
          if (Array.isArray(result.stage1CompletedSegments)) cur._stage1CompletedSegments = result.stage1CompletedSegments;
          if (result.stage1AudioSignature !== undefined) cur._stage1AudioSignature = result.stage1AudioSignature;
        } else {
          cur._stage1Complete = cur._stage1Complete !== false;
        }
        cur.updatedAt = nowTs;
      }, fresh);

      addDailyTokenUsage(result.tokensUsed || 0);
      const finalConsult = savedItem || fresh;
      if (state.activeConsultationId === fresh.id) {
        await renderActiveConsultationView(finalConsult);
      }
      await refreshQueueSidebar();
      return { ok: true, consultation: finalConsult, result };
    } catch (err) {
      if (normalizedMode === 'retranscribe') {
        await saveConsultationFields(fresh.id, (cur) => {
          cur.status = originalSnapshot.status;
          cur.errorMessage = originalSnapshot.errorMessage;
          cur.rawTranscript = originalSnapshot.rawTranscript;
          cur.previousEvolutionText = originalSnapshot.previousEvolutionText;
          cur.forceCloudAudioTranscription = originalSnapshot.forceCloudAudioTranscription;
          cur._stage1Complete = originalSnapshot._stage1Complete;
          cur._stage1CompletedSegments = originalSnapshot._stage1CompletedSegments;
          cur._stage1SegmentStates = originalSnapshot._stage1SegmentStates;
          cur._stage1AudioSignature = originalSnapshot._stage1AudioSignature;
          cur._diagTelemetry = originalSnapshot._diagTelemetry;
        }, fresh).catch(() => {});
      }
      const errMsg = sanitizeDiagnosticText(String(err?.message || err || 'erro desconhecido'));
      pushTechnicalError('batch-reprocess', `${normalizedMode}: ${errMsg.slice(0, 140)}`);
      throw err;
    }
  }

  async function runTodayBatchReprocess(mode = 'reorganize', options = {}) {
    const normalizedMode = (mode === 'retranscribe') ? 'retranscribe' : 'reorganize';
    if (batchReprocessState.running) {
      if (!options.silentUi) showToast('Já existe um reprocessamento em lote em andamento.', 'warn');
      return { alreadyRunning: true };
    }
    if (state.queueRunning) {
      if (!options.silentUi) showToast('Aguarde o processamento em andamento terminar antes de iniciar o lote.', 'warn');
      return { busyQueue: true };
    }

    const apiKey = options.apiKey || getSavedApiKey();
    if (!apiKey) {
      if (!options.silentUi) openApiKeyModal();
      return { abortedNoApiKey: true };
    }

    const all = await window.ScribeDB.getAllConsultations();
    const savedAudioMap = (window.ScribeDB && window.ScribeDB.getSavedAudioSummaryByConsultation)
      ? await window.ScribeDB.getSavedAudioSummaryByConsultation().catch(() => ({}))
      : {};
    const nowRef = options.nowDate || new Date();
    const selection = getTodayConsultationsForBatch(all, nowRef, normalizedMode, savedAudioMap);

    if (selection.eligible.length === 0) {
      const emptyMsg = normalizedMode === 'reorganize'
        ? `Nenhuma consulta de hoje elegível para reorganizar (${selection.skipped.length} puladas).`
        : `Nenhuma consulta de hoje com áudio salvo para retranscrever (${selection.skipped.length} puladas).`;
      if (!options.silentUi) showToast(emptyMsg, 'warn');
      return {
        mode: normalizedMode,
        dateKey: selection.dateKey,
        total: 0,
        updated: 0,
        skipped: selection.skipped.length,
        failed: 0,
        cancelled: false,
        errors: []
      };
    }

    batchReprocessState.running = true;
    batchReprocessState.cancelRequested = false;
    batchReprocessState.mode = normalizedMode;
    batchReprocessState.total = selection.eligible.length;
    batchReprocessState.currentIndex = 0;
    batchReprocessState.updated = 0;
    batchReprocessState.skipped = selection.skipped.length;
    batchReprocessState.failed = 0;
    batchReprocessState.currentConsultId = null;
    batchReprocessState.currentPatientLabel = '';
    updateBatchReprocessUI();

    const errors = [];
    let cancelled = false;

    try {
      for (let i = 0; i < selection.eligible.length; i++) {
        if (batchReprocessState.cancelRequested) {
          cancelled = true;
          break;
        }
        const item = selection.eligible[i];
        batchReprocessState.currentIndex = i + 1;
        batchReprocessState.currentConsultId = item.id;
        batchReprocessState.currentPatientLabel = item.patientLabel || `Atendimento ${i + 1}`;
        updateBatchReprocessUI();

        let itemOk = false;
        try {
          await runSingleConsultationInTodayBatch(item, normalizedMode, apiKey, options.onProgress || null);
          batchReprocessState.updated++;
          itemOk = true;
        } catch (err) {
          batchReprocessState.failed++;
          errors.push({
            id: item.id,
            message: sanitizeDiagnosticText(String(err?.message || err || 'erro'))
          });
        }

        if (typeof options.onItemDone === 'function') {
          await options.onItemDone({
            index: i,
            consultation: item,
            ok: itemOk,
            state: { ...batchReprocessState }
          });
        }

        if (batchReprocessState.cancelRequested) {
          cancelled = true;
          break;
        }
      }
    } finally {
      const summary = {
        mode: normalizedMode,
        dateKey: selection.dateKey,
        total: selection.eligible.length,
        updated: batchReprocessState.updated,
        skipped: batchReprocessState.skipped,
        failed: batchReprocessState.failed,
        cancelled,
        errors
      };
      batchReprocessState.lastSummary = summary;
      batchReprocessState.running = false;
      batchReprocessState.cancelRequested = false;
      batchReprocessState.currentConsultId = null;
      batchReprocessState.currentPatientLabel = '';
      updateBatchReprocessUI();
      await refreshQueueSidebar().catch(() => {});
      if (!options.silentUi) {
        const cancelNote = cancelled ? ' (cancelado pelo usuário)' : '';
        showToast(
          `Concluído: ${summary.updated} atualizadas, ${summary.skipped} puladas, ${summary.failed} com erro${cancelNote}.`,
          summary.failed > 0 || cancelled ? 'warn' : 'success'
        );
      }
    }

    return batchReprocessState.lastSummary;
  }

  async function openBatchReprocessTodayModal() {
    if (batchReprocessState.running) {
      cancelTodayBatchReprocess();
      return;
    }
    const modal = document.getElementById('batchReprocessTodayModal');
    const summaryEl = document.getElementById('batchReprocessTodaySummary');
    const btnReorg = document.getElementById('btnConfirmBatchReorganize');
    const btnRetrans = document.getElementById('btnConfirmBatchRetranscribe');
    if (!modal) return;

    const all = await window.ScribeDB.getAllConsultations();
    const savedAudioMap = (window.ScribeDB && window.ScribeDB.getSavedAudioSummaryByConsultation)
      ? await window.ScribeDB.getSavedAudioSummaryByConsultation().catch(() => ({}))
      : {};
    const now = new Date();
    const reorgSel = getTodayConsultationsForBatch(all, now, 'reorganize', savedAudioMap);
    const retransSel = getTodayConsultationsForBatch(all, now, 'retranscribe', savedAudioMap);

    if (summaryEl) {
      summaryEl.innerHTML = `<strong>Hoje: ${reorgSel.eligible.length} consulta(s) com transcrição | ${retransSel.eligible.length} com áudio salvo</strong> (total de hoje: ${reorgSel.todayTotal}). Cada consulta tem backup prévio automático da evolução antes de atualizar.`;
    }
    if (btnReorg) btnReorg.disabled = reorgSel.eligible.length === 0;
    if (btnRetrans) btnRetrans.disabled = retransSel.eligible.length === 0;
    modal.style.display = 'flex';
  }

  function closeBatchReprocessTodayModal() {
    const modal = document.getElementById('batchReprocessTodayModal');
    if (modal) modal.style.display = 'none';
  }

  function bindBatchReprocessTodayEvents() {
    document.getElementById('btnBatchReprocessToday')?.addEventListener('click', () => {
      if (batchReprocessState.running) {
        cancelTodayBatchReprocess();
      } else {
        openBatchReprocessTodayModal();
      }
    });
    document.getElementById('btnCancelBatchReprocessToday')?.addEventListener('click', () => {
      cancelTodayBatchReprocess();
    });
    document.getElementById('btnConfirmBatchReorganize')?.addEventListener('click', () => {
      closeBatchReprocessTodayModal();
      runTodayBatchReprocess('reorganize');
    });
    document.getElementById('btnConfirmBatchRetranscribe')?.addEventListener('click', () => {
      closeBatchReprocessTodayModal();
      runTodayBatchReprocess('retranscribe');
    });
    document.getElementById('btnCancelBatchModal')?.addEventListener('click', closeBatchReprocessTodayModal);
    document.getElementById('btnCloseBatchReprocessModal')?.addEventListener('click', closeBatchReprocessTodayModal);
    document.getElementById('batchReprocessTodayModal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'batchReprocessTodayModal') {
        closeBatchReprocessTodayModal();
      }
    });
  }

  if (typeof window !== 'undefined') {
    window.runTodayBatchReprocess = runTodayBatchReprocess;
    window.cancelTodayBatchReprocess = cancelTodayBatchReprocess;
  }

  async function retryAllPendingConsultations() {
    const all = await window.ScribeDB.getAllConsultations();
    let count = 0;
    for (const c of all) {
      if (c.status === 'error') {
        c.status = 'queued';
        c.errorMessage = '';
        const hasFreshStage1 = isStage1TranscriptComplete(c);
        const hasPartialCheckpoints = Array.isArray(c._stage1CompletedSegments) && c._stage1CompletedSegments.some(Boolean);
        if (c.chunkCount > 0 && !hasFreshStage1 && !hasPartialCheckpoints) {
          if (c.previousRawTranscript && c.previousRawTranscript.length >= 50) {
            c.previousEvolutionText = '';
          }
          c.rawTranscript = c.previousRawTranscript || '';
        }
        c.updatedAt = Date.now();
        await window.ScribeDB.saveConsultation(c);
        count++;
      }
    }
    await refreshQueueSidebar();
    if (count > 0) {
      showToast(`🔄 Reenviando ${count} gravação(ões) pendente(s)...`);
      processQueueInBackground();
    }
  }

  // --- Navegação entre as 2 Telas ("Novo Atendimento" e "Meu Histórico") ---
  function switchMainPage(targetPageId) {
    const pageRec = document.getElementById('pageRecord');
    const pageHist = document.getElementById('pageHistory');
    const btnRec = document.getElementById('tabBtnRecord');
    const btnHist = document.getElementById('tabBtnHistory');

    if (targetPageId === 'pageHistory') {
      if (pageRec) pageRec.style.display = 'none';
      if (pageHist) pageHist.style.display = 'block';
      btnRec?.classList.remove('active');
      btnHist?.classList.add('active');
      refreshQueueSidebar();
    } else {
      if (pageRec) pageRec.style.display = 'block';
      if (pageHist) pageHist.style.display = 'none';
      btnRec?.classList.add('active');
      btnHist?.classList.remove('active');
    }
  }

  let activeAudioObjectUrl = null;

  function revokeActiveAudioObjectUrl() {
    if (activeAudioObjectUrl) {
      try { URL.revokeObjectURL(activeAudioObjectUrl); } catch (_) {}
      activeAudioObjectUrl = null;
    }
    const audioPlayer = document.getElementById('savedAudioPlayer');
    if (audioPlayer) {
      try { audioPlayer.pause(); } catch (_) {}
      audioPlayer.removeAttribute('src');
    }
  }

  function closePatientDetailModal() {
    state.activeConsultationId = null;
    revokeActiveAudioObjectUrl();
    const modal = document.getElementById('patientDetailModal');
    if (modal) modal.style.display = 'none';
  }

  async function refreshQueueSidebar() {
    const listContainer = document.getElementById('consultationQueueList');
    if (!listContainer) return;

    const all = await window.ScribeDB.getAllConsultations();
    const savedAudioMap = (window.ScribeDB.getSavedAudioSummaryByConsultation)
      ? await window.ScribeDB.getSavedAudioSummaryByConsultation().catch(() => ({}))
      : {};
    const countBadge = document.getElementById('queueTotalBadge');
    if (countBadge) countBadge.textContent = String(all.length);

    const errorCount = all.filter(c => c.status === 'error').length;
    const btnRetryAll = document.getElementById('btnRetryAllPending');
    if (btnRetryAll) {
      if (errorCount > 0) {
        btnRetryAll.style.display = 'inline-flex';
        btnRetryAll.textContent = `🔄 Enviar Pendentes (${errorCount})`;
      } else {
        btnRetryAll.style.display = 'none';
      }
    }

    const searchQuery = (document.getElementById('historySearchInput')?.value || '').toLowerCase().trim();
    const filterMode = document.getElementById('historyFilterSelect')?.value || 'all';
    const templateFilter = document.getElementById('historyTemplateFilter')?.value || 'all';
    const dateFilter = document.getElementById('historyDateFilter')?.value || ''; // YYYY-MM-DD

    const filtered = all.filter(item => {
      if (filterMode === 'pending_pec' && item.evolvedInPEC) return false;
      if (filterMode === 'done_pec' && !item.evolvedInPEC) return false;
      if (filterMode === 'with_audio' && !savedAudioMap[item.id]) return false;
      if (templateFilter !== 'all' && item.templateId !== templateFilter) return false;
      if (dateFilter) {
        const dt = new Date(item.createdAt);
        const yyyy = dt.getFullYear();
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const dd = String(dt.getDate()).padStart(2, '0');
        if (`${yyyy}-${mm}-${dd}` !== dateFilter) return false;
      }
      if (searchQuery) {
        const dateStr = new Date(item.createdAt).toLocaleDateString('pt-BR');
        const hay = `${item.patientLabel} ${item.templateName} ${dateStr} ${item.evolutionText || ''}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listContainer.innerHTML = `
        <div class="card" style="text-align: center; padding: 36px 20px; color: var(--text-muted);">
          <p style="font-size: 15px; font-weight: 700; margin-bottom: 4px;">Nenhum atendimento encontrado para este filtro.</p>
          <small>As evoluções ficam salvas automaticamente por 30 dias em Meu Histórico.</small>
        </div>
      `;
      return;
    }

    listContainer.innerHTML = '';
    let lastDateHeader = '';

    filtered.forEach(item => {
      const dt = new Date(item.createdAt);
      const rawDateStr = dt.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric'
      });
      const dateHeaderStr = rawDateStr.charAt(0).toUpperCase() + rawDateStr.slice(1);

      if (dateHeaderStr !== lastDateHeader) {
        lastDateHeader = dateHeaderStr;
        const headerEl = document.createElement('div');
        headerEl.className = 'date-group-header';
        headerEl.textContent = dateHeaderStr;
        listContainer.appendChild(headerEl);
      }

      const timeStr = dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

      const isActivelyProcessingThis = (item.status === 'uploading' && state.activeProcessingProgress && state.activeProcessingProgress.consultId === item.id);
      const activePct = isActivelyProcessingThis ? Math.min(100, Math.max(0, Math.round(state.activeProcessingProgress.percent || 5))) : (item.status === 'uploading' ? 8 : 0);
      const activeStage = isActivelyProcessingThis
        ? (state.activeProcessingProgress.stageLabel || getStageDescriptionForPercent(activePct))
        : 'Organizando evolução clínica';

      let snippet = '';
      if (item.status === 'done' && item.evolutionText) {
        const cleanEvo = item.evolutionText
          .replace(/^#.*$/gm, '')
          .replace(/\n+/g, ' · ')
          .trim();
        snippet = cleanEvo.slice(0, 240);
      } else if (item.status === 'uploading') {
        snippet = `${activeStage.replace(/^[^\wÀ-ÿ]+\s*/, '')} (${activePct}% concluído)`;
      } else if (item.status === 'queued') {
        snippet = 'Na fila — aguardando processamento (0%)';
      } else if (item.status === 'error') {
        snippet = 'Pendente de processamento — clique para abrir e atualizar.';
      } else {
        snippet = 'Atendimento em andamento';
      }

      let statusHTML = '';
      if (item.status === 'recording') {
        statusHTML = `<span class="q-status st-rec" id="qstatus_${item.id}">Em andamento</span>`;
      } else if (item.status === 'queued') {
        statusHTML = `<span class="q-status st-queue" id="qstatus_${item.id}">Na fila · 0%</span>`;
      } else if (item.status === 'uploading') {
        statusHTML = `<span class="q-status st-up" id="qstatus_${item.id}">${activePct}% · ${escapeHtml(activeStage.replace(/^[^\wÀ-ÿ]+\s*/, ''))}</span>`;
      } else if (item.status === 'done') {
        statusHTML = `<span class="q-status st-done" id="qstatus_${item.id}">Pronto</span>`;
      } else if (item.status === 'error') {
        statusHTML = `<span class="q-status st-err" id="qstatus_${item.id}">Atualizar</span>`;
      }

      const pecBadge = item.evolvedInPEC
        ? `<span class="q-status st-done">✓ No PEC</span>`
        : `<span class="q-status st-pending-pec">Falta evoluir</span>`;

      const auditBadge = (item.auditAlerts && item.auditAlerts.length > 0)
        ? `<span class="q-status st-err" title="${escapeHtml(item.auditAlerts.join(' • '))}">${item.auditAlerts.length} aviso(s)</span>`
        : '';

      const refCount = (Array.isArray(item.referrals) && item.referrals.length) || (item.referralText ? 1 : 0);
      const refSummary = Array.isArray(item.referrals) && item.referrals.length > 0
        ? item.referrals.map(r => r.specialty).filter(Boolean).join(', ')
        : (item.referralSpecialty || '');
      const refBadge = refCount > 0
        ? `<span class="q-status" style="border-color: var(--accent-border); color: var(--accent); background: var(--accent-soft);" title="Encaminhamento(s): ${escapeHtml(refSummary)}">${refCount === 1 ? escapeHtml(refSummary || 'Encaminhamento') : `${refCount} encaminhamentos`}</span>`
        : '';

      const savedAudioInfo = savedAudioMap[item.id];
      const audioBadge = savedAudioInfo
        ? `<span class="q-status st-audio-saved" title="Gravação salva neste computador (${(savedAudioInfo.totalBytes / (1024 * 1024)).toFixed(1)} MB)">🎙️ Áudio (${(savedAudioInfo.totalBytes / (1024 * 1024)).toFixed(1)} MB)</span>`
        : '';

      const showProgressBar = (item.status === 'uploading' || item.status === 'queued');
      const card = document.createElement('div');
      card.className = 'history-card' + (item.evolvedInPEC ? ' is-evolved' : (item.status === 'done' ? ' is-pending-pec' : ''));
      card.innerHTML = `
        <div class="h-card-left">
          <div class="h-doc-icon">${getClinicalIconSvg(item.templateId)}</div>
          <div class="h-card-body">
            <div class="h-patient-row">
              <span class="h-patient-name">${escapeHtml(item.patientLabel)}</span>
              <span class="h-tpl-tag">${escapeHtml(item.templateName)}</span>
              ${statusHTML}
              ${pecBadge}
              ${audioBadge}
              ${(item.isPosteriorRecord && item.templateId !== 'visita_domiciliar') ? '<span class="q-status st-posterior" title="Registro posterior">Registro posterior</span>' : ''}
              ${auditBadge}
              ${refBadge}
            </div>
            <div class="h-snippet" id="qsnippet_${item.id}">${escapeHtml(snippet)}</div>
            <div id="qbar_wrap_${item.id}" class="q-card-progress-wrap" style="display:${showProgressBar ? 'block' : 'none'};">
              <div id="qbar_fill_${item.id}" class="q-card-progress-fill" style="width:${activePct}%;"></div>
            </div>
          </div>
        </div>
        <div class="h-card-right">
          ${showProgressBar ? `<button type="button" class="btn btn-sm btn-danger-quiet btn-cancel-queue-card" data-cancel-id="${item.id}" title="Cancelar processamento">Cancelar</button>` : ''}
          <span class="h-time">${timeStr}</span>
          <span style="color:var(--text-muted);font-size:15px;">›</span>
        </div>
      `;

      const cancelCardBtn = card.querySelector('.btn-cancel-queue-card');
      if (cancelCardBtn) {
        cancelCardBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          cancelConsultationProcessing(item.id);
        });
      }

      card.addEventListener('click', () => {
        selectConsultationToView(item.id);
      });
      listContainer.appendChild(card);
    });
  }

  async function selectConsultationToView(id) {
    state.activeConsultationId = id;
    const consult = await window.ScribeDB.getConsultation(id);
    await renderActiveConsultationView(consult);
  }

  function updateVdPendenciesConvertButtonVisibility(evolutionText) {
    const btn = document.getElementById('btnConvertVdPendenciesToConduct');
    if (!btn) return;
    const hasPendencies = />>\s*PEND[ÊE]NCIAS[^\n]*\n([\s\S]+)$/i.test(String(evolutionText || ''));
    btn.style.display = hasPendencies ? 'inline-flex' : 'none';
  }

  // Converte um item de pendência administrativa pós-VD (no infinitivo) em frase clínica na 1ª pessoa para a CONDUTA
  function convertSingleVdPendencyLineToConduct(rawLine) {
    let l = String(rawLine || '').trim().replace(/^[-•*]\s*/, '').trim();
    if (!l || /^(?:nenhuma\s+pend[êe]ncia|sem\s+pend[êe]ncias|-)$/i.test(l)) return '';

    l = l
      .replace(/^Emitir\s+e\s+entregar\s+/i, 'Emito e entrego ')
      .replace(/^Emitir\s+/i, 'Emito ')
      .replace(/^Renovar\s+receitas?\s+(?:de\s+uso\s+cont[íi]nuo|#\s*MUC)/i, 'Renovo medicações de uso contínuo')
      .replace(/^Renovar\s+/i, 'Renovo ')
      .replace(/^Lan[çc]ar\s+solicita[çc][ãa]o\s+de\s+/i, 'Solicito ')
      .replace(/^Lan[çc]ar\s+no\s+(?:sistema|PEC|GERCON)\s+/i, 'Registro no sistema ')
      .replace(/^Lan[çc]ar\s+/i, 'Registro ')
      .replace(/^Solicitar\s+/i, 'Solicito ')
      .replace(/^Inserir\s*\/\s*encaminhar\s+/i, 'Encaminho ')
      .replace(/^Inserir\s+encaminhamento\s+/i, 'Encaminho ')
      .replace(/^Encaminhar\s+/i, 'Encaminho ')
      .replace(/^Notificar\s+/i, 'Notifico ')
      .replace(/^Agendar\s+/i, 'Agendo ')
      .replace(/^Alinhar\s*\/\s*Discutir\s+/i, 'Alinho e discuto ')
      .replace(/^Alinhar\s+/i, 'Alinho ')
      .replace(/^Discutir\s+/i, 'Discuto ')
      .replace(/^Verificar\s+/i, 'Verifico ')
      .replace(/^Prescrever\s+/i, 'Prescrevo ')
      .replace(/^Fornecer\s+/i, 'Forneço ')
      .replace(/^Orientar\s+/i, 'Oriento ')
      .replace(/^Entregar\s+/i, 'Entrego ')
      .replace(/^Cadastrar\s+/i, 'Cadastro ')
      .replace(/^Atualizar\s+/i, 'Atualizo ');

    if (!/[.!?;]$/.test(l)) {
      l += '.';
    }
    return l;
  }

  async function convertVdPendenciesToConduct() {
    const editor = document.getElementById('mainEvolutionEditor');
    if (!editor || !editor.value) return;
    const currentText = editor.value;
    const pendMatch = currentText.match(/\n*(>>\s*PEND[ÊE]NCIAS[^\n]*\n([\s\S]*))$/i);
    if (!pendMatch) {
      showToast('ℹ️ Nenhum bloco de pendências da VD encontrado nesta evolução.');
      updateVdPendenciesConvertButtonVisibility(currentText);
      return;
    }

    const beforePendencies = currentText.slice(0, pendMatch.index).trimEnd();
    const rawPendBody = pendMatch[2] || '';
    const convertedLines = rawPendBody
      .split('\n')
      .map(convertSingleVdPendencyLineToConduct)
      .filter(Boolean);

    let updatedEvolution = beforePendencies;
    if (convertedLines.length > 0) {
      // Filtra frases que já tenham equivalente idêntica na CONDUTA para não duplicar
      const existingLower = beforePendencies.toLowerCase();
      const nonDuplicateLines = convertedLines.filter(line => {
        const keySlice = line.toLowerCase().slice(0, Math.min(32, line.length - 1));
        return !existingLower.includes(keySlice);
      });
      const linesToInsert = nonDuplicateLines.length > 0 ? nonDuplicateLines : convertedLines;

      // Insere antes do fechamento "Ciente, concordante e sem dúvidas." (se existir na CONDUTA) ou ao final da CONDUTA
      const closingRe = /(\n\s*Ciente,\s*concordante\s+e\s+sem\s+d[úu]vidas\.?\s*)$/i;
      if (closingRe.test(updatedEvolution)) {
        updatedEvolution = updatedEvolution.replace(closingRe, `\n${linesToInsert.join('\n')}$1`);
      } else {
        updatedEvolution = `${updatedEvolution}\n${linesToInsert.join('\n')}`;
      }
    }

    editor.value = updatedEvolution;
    updateVdPendenciesConvertButtonVisibility(updatedEvolution);

    if (state.activeConsultationId) {
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (c) {
        c.evolutionText = updatedEvolution;
        c.soapParts = {
          subjetivo: extractSectionFromText(updatedEvolution, 'subjetivo'),
          objetivo: extractSectionFromText(updatedEvolution, 'objetivo'),
          exames: extractSectionFromText(updatedEvolution, 'exames'),
          avaliacao: extractSectionFromText(updatedEvolution, 'avaliacao'),
          conduta: extractSectionFromText(updatedEvolution, 'conduta')
        };
        await window.ScribeDB.saveConsultation(c);
        await refreshQueueSidebar();
      }
    }
    showToast('✅ Pendências pós-visita convertidas em CONDUTA realizada e bloco de pendências removido!');
  }

  async function renderActiveConsultationView(consult) {
    const modal = document.getElementById('patientDetailModal');
    if (!consult) {
      if (modal) modal.style.display = 'none';
      return;
    }

    if (modal) modal.style.display = 'flex';
    if (consult.id !== state._lastOpenedModalConsultId) {
      state._lastOpenedModalConsultId = consult.id;
      document.querySelectorAll('.btn-copy-section').forEach(b => b.classList.remove('btn-was-copied'));
      if (typeof copilotState !== 'undefined' && copilotState.modal) {
        copilotState.modal.history = [];
        renderCopilotMessages('modal');
      }
      const finderQueryEl = document.getElementById('missingInfoQueryInput');
      const finderStatusEl = document.getElementById('missingInfoStatusMsg');
      if (finderQueryEl) finderQueryEl.value = '';
      if (finderStatusEl) {
        finderStatusEl.style.display = 'none';
        finderStatusEl.className = 'missing-finder-status';
        finderStatusEl.textContent = '';
      }
    }
    refreshCopilotContextSummaries('modal', consult);

    const dt = new Date(consult.createdAt);
    const fullDateStr = dt.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }) +
      ', ' + dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

    const titleEl = document.getElementById('viewPatientTitle');
    if (titleEl) titleEl.textContent = consult.patientLabel;
    const badgeEl = document.getElementById('viewTemplateBadge');
    if (badgeEl) badgeEl.textContent = consult.templateName;
    const srcBadge = document.getElementById('viewTranscriptionSourceBadge');
    if (srcBadge) {
      if (consult.transcriptionEngine === 'whisper-local') {
        srcBadge.style.display = 'inline-flex';
        srcBadge.textContent = `Motor: ${consult.whisperModelUsed || 'Local'}`;
      } else if (consult.transcriptionEngine === 'gemini-cloud') {
        srcBadge.style.display = 'inline-flex';
        srcBadge.textContent = 'Motor: Nuvem';
      } else {
        srcBadge.style.display = 'none';
      }
    }
    const viewDateEl = document.getElementById('viewDateLabel');
    if (viewDateEl) viewDateEl.textContent = fullDateStr;

    const btnUploadPostVdText = document.getElementById('btnUploadPostVdAudioText');
    if (btnUploadPostVdText) {
      btnUploadPostVdText.textContent = (consult.templateId === 'visita_domiciliar')
        ? '+ Enviar arquivo pós-VD'
        : '+ Enviar arquivo extra';
    }

    const validModalChunks = await getValidLocalAudioChunks(consult);
    const hasRealLocalChunks = validModalChunks.length > 0;
    if (!hasRealLocalChunks && consult.chunkCount > 0) {
      consult.chunkCount = 0;
      consult.audioBytes = 0;
      consult.audioDeleted = true;
      window.ScribeDB.saveConsultation(consult).catch(() => {});
    }

    const btnRetranscribeGemini = document.getElementById('btnRetranscribeWithGemini');
    if (btnRetranscribeGemini) {
      const hasRawAudioSaved = Boolean(hasRealLocalChunks || consult.remoteFileUri);
      btnRetranscribeGemini.style.display = 'inline-flex';
      btnRetranscribeGemini.disabled = !hasRawAudioSaved;
      btnRetranscribeGemini.textContent = 'Retranscrever áudio';
      btnRetranscribeGemini.title = hasRawAudioSaved
        ? 'Ouvir e retranscrever a gravação salva do zero na nuvem'
        : 'Gravação não está salva neste computador (use o arquivo .ubs para transferir com áudio)';
    }

    // Sincroniza a Barra de Troca de Modelo do Histórico
    const modalTplSelect = document.getElementById('modalChangeConsultationTemplate');
    const modalSoapSubtypeWrap = document.getElementById('modalSoapSubtypeWrapper');
    const modalSoapSubtypeSelect = document.getElementById('modalChangeSoapSubtype');
    const modalInterWrap = document.getElementById('modalInterconsultaSubtypeWrapper');
    const modalInterSelect = document.getElementById('modalChangeInterconsultaSubtype');
    if (modalTplSelect) {
      modalTplSelect.value = consult.templateId || 'geral';
      if (modalSoapSubtypeWrap) {
        modalSoapSubtypeWrap.style.display = (consult.templateId === 'geral' || !consult.templateId) ? 'inline-flex' : 'none';
      }
      if (modalSoapSubtypeSelect) {
        modalSoapSubtypeSelect.value = consult.soapSubtypeHeader !== undefined ? consult.soapSubtypeHeader : '## DEMANDA ESPONTÂNEA ##';
      }
      if (modalInterWrap) {
        modalInterWrap.style.display = (consult.templateId === 'interconsulta') ? 'inline-flex' : 'none';
      }
      if (modalInterSelect) {
        modalInterSelect.value = (consult.soapSubtypeHeader && /resumid/i.test(consult.soapSubtypeHeader)) ? 'resumida' : 'completa';
      }
    }

    // Opção "Registro posterior" do atendimento (oculta na VD, que já nasce como registro posterior)
    const modalPostWrap = document.getElementById('modalPosteriorToggleWrap');
    const modalPostChk = document.getElementById('modalChkPosteriorRecord');
    const modalPostDate = document.getElementById('modalPosteriorDateInput');
    const modalPostTime = document.getElementById('modalPosteriorTimeInput');
    if (modalPostWrap && modalPostChk) {
      const isVdConsult = consult.templateId === 'visita_domiciliar';
      modalPostWrap.style.display = isVdConsult ? 'none' : 'inline-flex';
      const isOn = !isVdConsult && (Boolean(consult.isPosteriorRecord)
        || (consult.posteriorRecordMode !== 'off' && evolutionHeaderHasPosterior(consult.evolutionText)));
      modalPostChk.checked = isOn;
      if (modalPostDate) {
        const dm = String(consult.posteriorDateStr || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
        modalPostDate.value = dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : '';
        modalPostDate.style.display = isOn ? 'inline-block' : 'none';
      }
      if (modalPostTime) {
        const tm = String(consult.posteriorTimeStr || '').match(/^(\d{2}):(\d{2})/);
        modalPostTime.value = tm ? `${tm[1]}:${tm[2]}` : '';
        modalPostTime.style.display = isOn ? 'inline-block' : 'none';
      }
    }

    const btnPec = document.getElementById('btnToggleEvolvedPEC');
    if (btnPec) {
      btnPec.classList.toggle('btn-is-evolved', Boolean(consult.evolvedInPEC));
      btnPec.innerHTML = consult.evolvedInPEC
        ? '<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg><span>Evoluído no PEC</span>'
        : 'Marcar evoluído no PEC';
      btnPec.style.background = '';
      btnPec.style.color = '';
    }

    const btnRestoreVer = document.getElementById('btnRestorePrevVersion');
    if (btnRestoreVer) {
      btnRestoreVer.style.display = (Array.isArray(consult.evolutionBackups) && consult.evolutionBackups.length > 0) ? 'inline-flex' : 'none';
    }

    const errBanner = document.getElementById('viewErrorBanner');
    const errTextEl = document.getElementById('viewErrorText');
    if (errBanner) {
      if (consult.status === 'error') {
        errBanner.style.display = 'flex';
        if (errTextEl) errTextEl.textContent = `Registro salvo no disco local. Detalhe: ${consult.errorMessage}`;
      } else {
        errBanner.style.display = 'none';
      }
    }

    // Revalida deterministicamente alertas de auditoria preservando alertas de pipeline (truncamento/falha/downgrade)
    const activeAlerts = mergePipelineAndFieldAuditAlerts(consult.auditAlerts, consult.evolutionText, consult.templateId);
    if (consult.auditAlerts && JSON.stringify(consult.auditAlerts) !== JSON.stringify(activeAlerts)) {
      consult.auditAlerts = activeAlerts;
      saveConsultationFields(consult.id, (cur) => {
        cur.auditAlerts = activeAlerts;
      }, consult).catch(() => {});
    }

    const auditBox = document.getElementById('auditAlertsBox');
    if (activeAlerts && activeAlerts.length > 0) {
      auditBox.style.display = 'block';
      auditBox.innerHTML = `<strong>⚠️ Revisão de Campos Obrigatórios:</strong> ${activeAlerts.map(a => `<span class="audit-tag" style="background:#fee2e2;border:1px solid #ef4444;color:#991b1b;font-weight:700;">${escapeHtml(a)}</span>`).join(' ')}`;
    } else {
      auditBox.style.display = 'none';
    }

    const editor = document.getElementById('mainEvolutionEditor');
    const modalProgressBox = document.getElementById('modalLiveProgressBox');
    const finderBar = document.getElementById('missingInfoFinderBar');
    if (consult.status === 'uploading' || consult.status === 'queued') {
      const isCurrentActive = state.activeProcessingProgress && state.activeProcessingProgress.consultId === consult.id;
      const pct = isCurrentActive ? Math.round(state.activeProcessingProgress.percent || 5) : (consult.status === 'uploading' ? 5 : 0);
      const stage = isCurrentActive ? state.activeProcessingProgress.stageLabel : '⏳ Aguardando na fila para transcrever e organizar...';
      if (modalProgressBox) modalProgressBox.style.display = 'block';
      if (finderBar) finderBar.style.display = 'none';
      if (editor) editor.readOnly = true;
      if (isCurrentActive) {
        updateLiveProcessingUI(state.activeProcessingProgress);
      } else {
        const modalStage = document.getElementById('modalProgressStageText');
        const modalPct = document.getElementById('modalProgressPercentText');
        const modalFill = document.getElementById('modalProgressBarFill');
        if (modalStage) modalStage.textContent = stage;
        if (modalPct) modalPct.textContent = `${pct}%`;
        if (modalFill) modalFill.style.width = `${pct}%`;
        if (editor) {
          editor.value = `⏳ [${pct}% CONCLUÍDO] ${stage}\n\nAguarde alguns instantes — a evolução organizada aparecerá nesta tela automaticamente assim que chegar em 100% (não é necessário clicar em Atualizar).`;
        }
      }
    } else {
      if (modalProgressBox) modalProgressBox.style.display = 'none';
      if (editor) {
        editor.readOnly = false;
        editor.value = consult.evolutionText || '';
      }
      if (finderBar) {
        const hasEvoToComplete = Boolean(consult.status === 'done' || (consult.evolutionText && consult.evolutionText.trim().length >= 20));
        finderBar.style.display = hasEvoToComplete ? 'block' : 'none';
      }
    }
    updateVdPendenciesConvertButtonVisibility(editor ? editor.value : '');

    const modalPrevEl = document.getElementById('modalPrevConsultationEditor');
    const modalPrevSumEl = document.getElementById('modalPrevConsultationSummary');
    const prevSavedStr = String(consult.previousConsultationText || '').trim();
    if (modalPrevEl) {
      modalPrevEl.value = prevSavedStr;
    }
    if (modalPrevSumEl) {
      modalPrevSumEl.textContent = prevSavedStr
        ? `Evolução anterior vinculada (${prevSavedStr.length} caracteres — usada ao Atualizar)`
        : 'Evolução anterior vinculada (nenhuma colada — clique para colar e Atualizar)';
    }

    const rawBox = document.getElementById('rawTranscriptBox');
    const rawTextEl = document.getElementById('rawTranscriptText');
    const rawSummaryEl = document.getElementById('rawTranscriptSummary');
    if (rawBox && rawTextEl) {
      const segmentsPartialText = joinStage1SegmentsText(consult._stage1CompletedSegments);
      const bestRawTranscript = String(
        consult.rawTranscript
        || (consult._preReprocessSnapshot && consult._preReprocessSnapshot.rawTranscript)
        || segmentsPartialText
        || ''
      ).trim();

      if (bestRawTranscript) {
        renderFormattedRawTranscript(rawTextEl, bestRawTranscript);
        if (rawSummaryEl) {
          rawSummaryEl.textContent = formatRawTranscriptSummaryText(consult);
        }
      } else {
        if (rawSummaryEl) rawSummaryEl.textContent = 'Conferir registro literal completo';
        if (consult.status === 'uploading' || consult.status === 'queued') {
          rawTextEl.textContent = 'Transcrição em andamento — o diálogo completo aparecerá aqui assim que a Etapa 1 concluir.';
        } else if (!consult.chunkCount && ((consult.quickNotes && consult.quickNotes.trim()) || (consult.preTranscribedExamsText && consult.preTranscribedExamsText.trim()))) {
          rawTextEl.textContent = 'Atendimento gerado a partir de anotações rápidas / exames anexados (sem áudio gravado).';
        } else {
          rawTextEl.textContent = 'Transcrição literal indisponível neste registro (clique em "Re-transcrever áudio" acima se o áudio ainda estiver salvo).';
        }
      }
    }

    // Limpa completamente os campos de encaminhamento ao abrir qualquer atendimento (evita contaminação entre pacientes)
    const customSpec = document.getElementById('referralCustomSpecialty');
    if (customSpec) customSpec.value = '';

    const conditionInput = document.getElementById('referralConditionInput');
    if (conditionInput) conditionInput.value = '';

    const extraDataInput = document.getElementById('referralExtraDataInput');
    if (extraDataInput) extraDataInput.value = '';

    const refEditor = document.getElementById('referralResultEditor');
    if (refEditor) refEditor.value = '';

    const refOutBox = document.getElementById('referralOutputContainer');
    if (refOutBox) refOutBox.style.display = 'none';

    const specialtySelect = document.getElementById('referralSpecialtySelect');
    if (specialtySelect) {
      if (consult.suggestedSpecialty) {
        const cleanSug = String(consult.suggestedSpecialty).trim().toLowerCase();
        let matched = false;
        for (const opt of specialtySelect.options) {
          const optVal = opt.value.toLowerCase();
          const mainTerm = optVal.split('/')[0].trim();
          if (optVal === cleanSug || optVal.includes(cleanSug) || (mainTerm.length >= 4 && cleanSug.includes(mainTerm))) {
            specialtySelect.value = opt.value;
            matched = true;
            break;
          }
        }
        if (!matched && customSpec) {
          customSpec.value = consult.suggestedSpecialty.trim();
        }
      } else {
        specialtySelect.selectedIndex = 0;
      }
    }

    state.activeReferralId = null;
    renderSavedReferralsForConsultation(consult);
    toggleReferralDrawer(false); // Inicia minimizado para deixar a tela limpa!

    const audioPlayer = document.getElementById('savedAudioPlayer');
    const btnDownloadAudio = document.getElementById('btnDownloadAudio');
    revokeActiveAudioObjectUrl();
    if (audioPlayer) audioPlayer.style.display = 'none';
    if (hasRealLocalChunks && btnDownloadAudio) {
      btnDownloadAudio.style.display = 'inline-flex';
      btnDownloadAudio.textContent = '⬇️ Arquivo';
      btnDownloadAudio.onclick = async () => {
        if (activeAudioObjectUrl) {
          const a = document.createElement('a');
          a.href = activeAudioObjectUrl;
          a.download = `${consult.patientLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.webm`;
          a.click();
          return;
        }
        const blob = await window.ScribeDB.assembleAudioBlob(consult.id, consult.mimeType);
        if (blob) {
          const url = URL.createObjectURL(blob);
          activeAudioObjectUrl = url;
          if (audioPlayer) audioPlayer.src = url;
          const a = document.createElement('a');
          a.href = url;
          a.download = `${consult.patientLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.webm`;
          a.click();
        } else {
          showToast('⚠️ Áudio não encontrado no disco local.');
        }
      };
    } else if (btnDownloadAudio) {
      btnDownloadAudio.style.display = 'none';
      btnDownloadAudio.onclick = null;
    }
  }

  function getCalculatedZScoreText(forcePreview = false) {
    if (state.selectedTemplateId === 'puericultura') {
      const sex = document.getElementById('zSex')?.value || 'M';
      const years = document.getElementById('zYears')?.value;
      const months = document.getElementById('zMonths')?.value;
      const days = document.getElementById('zDays')?.value;
      const birthGA = document.getElementById('zBirthGA')?.value;
      const weight = document.getElementById('zWeight')?.value;
      const height = document.getElementById('zHeight')?.value;
      const hc = document.getElementById('zHC')?.value;
      const includeZ = document.getElementById('chkIncludeZScoreInEvolution')?.checked;
      const feedingType = document.getElementById('pueriFeedingType')?.value || '';
      const formulaDetails = document.getElementById('pueriFormulaDetails')?.value.trim() || '';

      const ageInfo = window.ZScoreCalculator?.computeAgeInfo
        ? window.ZScoreCalculator.computeAgeInfo({ years, months, days, birthGAWeeks: birthGA })
        : null;

      const lines = [];
      if (ageInfo) {
        const gaNote = ageInfo.gaRaw ? ` (IG ao nascer: ${ageInfo.gaRaw} sem)` : '';
        lines.push(`Idade da criança: ${ageInfo.chronologicalLabel}${gaNote}`);
        if (ageInfo.needsCorrection) {
          lines.push(`Idade Corrigida OMS (Prematuro ${ageInfo.gaRaw} sem): ${ageInfo.correctedLabel}`);
        }
      }
      if (feedingType || formulaDetails) {
        lines.push(`Alimentação Infantil (incluir apenas no SUBJETIVO): ${feedingType}${formulaDetails ? ' — Detalhes (fórmula/volume/frequência): ' + formulaDetails : ''}`);
      }

      const hasAnyMeasure = Boolean(weight || height || hc);
      if (ageInfo && hasAnyMeasure && (includeZ || forcePreview)) {
        const calc = window.ZScoreCalculator.calculate({
          sex,
          years,
          months,
          days,
          birthGAWeeks: birthGA,
          weightKg: weight,
          heightCm: height,
          hcCm: hc
        });
        if (calc && calc.summaryText) {
          lines.push(calc.summaryText);
        }
      } else if (hasAnyMeasure) {
        if (weight) lines.push(`Peso: ${weight}`);
        if (height) lines.push(`Altura/Comprimento: ${height} cm`);
        if (hc) lines.push(`PC: ${hc} cm`);
      }
      return lines.join('\n');
    }

    if (state.selectedTemplateId === 'prenatal') {
      const pnCalc = calculatePrenatalGestationalAge();
      const ig = document.getElementById('pnIG')?.value.trim() || (pnCalc ? pnCalc.finalIgShort : '');
      const pa = document.getElementById('pnPA')?.value.trim() || '';
      const weight = document.getElementById('pnWeight')?.value.trim() || '';
      const au = document.getElementById('pnAU')?.value.trim() || '';
      const bcf = document.getElementById('pnBCF')?.value.trim() || '';
      const mf = document.getElementById('pnMF')?.value || '';
      const edema = document.getElementById('pnEdema')?.value || '';

      if (!pnCalc && !ig && !pa && !weight && !au && !bcf) return '';
      const pnLines = ['DADOS OBJETIVOS E CÁLCULO OBSTÉTRICO (PROTOCOLO FEBRASGO / MINISTÉRIO DA SAÚDE) INFORMADOS PELO MÉDICO:'];
      if (pnCalc && pnCalc.evolutionHeaderBlock) {
        pnLines.push(pnCalc.evolutionHeaderBlock);
      } else if (ig) {
        pnLines.push(`- IG atual: ${ig}`);
      }
      if (au) pnLines.push(`- AU: ${au} cm`);
      if (bcf) pnLines.push(`- BCF: ${bcf} bpm`);
      if (mf) pnLines.push(`- MF: ${mf}`);
      if (edema) pnLines.push(`- Edema em membros inferiores: ${edema}`);
      if (weight) pnLines.push(`- Peso: ${weight} kg`);
      if (pa) pnLines.push(`- PA: ${pa} mmHg`);
      return pnLines.join('\n');
    }

    return '';
  }

  // ============================================================================
  // CALCULADORA DE IDADE GESTACIONAL (IG) E DPP — PROTOCOLO FEBRASGO / MS
  // ============================================================================
  function parseLocalNoonDate(isoStr) {
    if (!isoStr || typeof isoStr !== 'string') return null;
    const parts = isoStr.split('-');
    if (parts.length !== 3) return null;
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    if (isNaN(y) || isNaN(m) || isNaN(d)) return null;
    return new Date(y, m - 1, d, 12, 0, 0);
  }

  function formatDateBR(dateObj) {
    if (!dateObj || isNaN(dateObj.getTime())) return '';
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const yyyy = dateObj.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }

  function formatIGWeeksDays(totalDays) {
    const safe = Math.max(0, Math.round(totalDays));
    const w = Math.floor(safe / 7);
    const d = safe % 7;
    return {
      weeks: w,
      days: d,
      w,
      d,
      shortText: `${w}s ${d}d`,
      longText: `${w} sem e ${d} dias`
    };
  }

  function getFebrasgoRedatingRule(usgAtExamDays) {
    // Critérios oficiais FEBRASGO / Ministério da Saúde / ACOG para redatação pela Ecografia:
    if (usgAtExamDays <= 62) {
      return { maxToleranceDays: 5, phaseLabel: '1º Trimestre precoce (até 8s 6d — CCN)' };
    }
    if (usgAtExamDays <= 97) {
      return { maxToleranceDays: 7, phaseLabel: '1º Trimestre (9s 0d a 13s 6d — CCN)' };
    }
    if (usgAtExamDays <= 111) {
      return { maxToleranceDays: 7, phaseLabel: '2º Trimestre inicial (14s 0d a 15s 6d)' };
    }
    if (usgAtExamDays <= 153) {
      return { maxToleranceDays: 10, phaseLabel: '2º Trimestre (16s 0d a 21s 6d)' };
    }
    if (usgAtExamDays <= 195) {
      return { maxToleranceDays: 14, phaseLabel: '2º Trimestre tardio (22s 0d a 27s 6d)' };
    }
    return { maxToleranceDays: 21, phaseLabel: '3º Trimestre (≥ 28s 0d — atenção: baixa precisão p/ redatação; avaliar RCIU)' };
  }

  function calculatePrenatalGestationalAge() {
    const dumStr = document.getElementById('pnDUM')?.value || '';
    const cycleRaw = parseInt(document.getElementById('pnCycleDays')?.value, 10);
    const cycleDays = (!isNaN(cycleRaw) && cycleRaw >= 15 && cycleRaw <= 60) ? cycleRaw : 28;

    const usgDateStr = document.getElementById('pnUsgDate')?.value || '';
    const usgWeeksVal = document.getElementById('pnUsgWeeks')?.value;
    const usgDaysVal = document.getElementById('pnUsgDays')?.value;

    const now = new Date();
    const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);

    // 1. Cálculo pela DUM (com ajuste pela duração do ciclo menstrual — Regra de Naegele modificada / FEBRASGO)
    let dumResult = null;
    const dumDate = parseLocalNoonDate(dumStr);
    if (dumDate && dumDate <= todayNoon) {
      const rawDaysFromDUM = Math.round((todayNoon - dumDate) / 86400000);
      // Ovulação ocorre ~14 dias antes da menstruação seguinte -> deslocamento = (cycleDays - 28) dias
      const cycleAdjustment = cycleDays - 28;
      const adjustedDaysFromDUM = Math.max(0, rawDaysFromDUM - cycleAdjustment);
      const dppAdjustedDate = new Date(dumDate.getTime() + (280 + cycleAdjustment) * 86400000);
      const dppStandard28Date = new Date(dumDate.getTime() + 280 * 86400000);

      dumResult = {
        dumDate,
        dumDateBR: formatDateBR(dumDate),
        cycleDays,
        cycleAdjustment,
        rawDaysFromDUM,
        rawIG: formatIGWeeksDays(rawDaysFromDUM),
        adjustedDaysFromDUM,
        adjustedIG: formatIGWeeksDays(adjustedDaysFromDUM),
        dppAdjustedBR: formatDateBR(dppAdjustedDate),
        dppStandard28BR: formatDateBR(dppStandard28Date)
      };
    }

    // 2. Cálculo pela Ecografia Obstétrica Anterior (USG)
    let usgResult = null;
    const usgDate = parseLocalNoonDate(usgDateStr);
    const hasUsgWeeks = usgWeeksVal !== undefined && usgWeeksVal !== null && String(usgWeeksVal).trim() !== '';
    if (usgDate && hasUsgWeeks && usgDate <= todayNoon) {
      const usgW = Math.max(0, parseInt(usgWeeksVal, 10) || 0);
      const usgD = Math.min(6, Math.max(0, parseInt(usgDaysVal, 10) || 0));
      const usgAtExamDays = (usgW * 7) + usgD;
      const daysElapsedSinceUsg = Math.round((todayNoon - usgDate) / 86400000);
      const totalDaysByUsgToday = usgAtExamDays + daysElapsedSinceUsg;
      const dppUsgDate = new Date(usgDate.getTime() + (280 - usgAtExamDays) * 86400000);

      usgResult = {
        usgDate,
        usgDateBR: formatDateBR(usgDate),
        usgW,
        usgD,
        usgAtExamDays,
        usgAtExamShort: `${usgW}s ${usgD}d`,
        usgAtExamLong: `${usgW} sem e ${usgD} dias`,
        totalDaysByUsgToday,
        currentIG: formatIGWeeksDays(totalDaysByUsgToday),
        dppUsgBR: formatDateBR(dppUsgDate)
      };
    }

    if (!dumResult && !usgResult) return null;

    // 3. Comparação DUM vs Ecografia e Protocolo Oficial de Redatação (FEBRASGO / Ministério da Saúde)
    const previewLines = [];
    const headerLines = [];
    let finalIgShort = '';
    let finalDppBR = '';
    let decisionSummary = '';

    if (dumResult) {
      const cycleNote = dumResult.cycleDays !== 28
        ? ` (Ciclo de ${dumResult.cycleDays}d -> ajuste ovulatório de ${dumResult.cycleAdjustment > 0 ? '+' : ''}${dumResult.cycleAdjustment}d; sem ajuste 28d seria ${dumResult.rawIG.shortText})`
        : ' (Ciclo regular 28 dias)';
      previewLines.push(`📅 Pela DUM (${dumResult.dumDateBR})${cycleNote}: IG Hoje = ${dumResult.adjustedIG.longText} (${dumResult.adjustedIG.w}+${dumResult.adjustedIG.d}) | DPP (DUM) = ${dumResult.dppAdjustedBR}`);
      headerLines.push(`# IG ${dumResult.adjustedIG.w}+${dumResult.adjustedIG.d} POR DUM EM ${dumResult.dumDateBR}${dumResult.cycleDays !== 28 ? ` (CICLO ${dumResult.cycleDays} DIAS)` : ''}`);
    }

    if (usgResult) {
      const usgWPad = String(usgResult.usgW).padStart(2, '0');
      const usgDaysPart = usgResult.usgD > 0 ? ` E ${usgResult.usgD} DIAS` : '';
      previewLines.push(`🖥️ Pela Ecografia (${usgResult.usgDateBR} com ${usgResult.usgAtExamLong}): IG Hoje = ${usgResult.currentIG.longText} (${usgResult.currentIG.w}+${usgResult.currentIG.d}) | DPP (Eco) = ${usgResult.dppUsgBR}`);
      headerLines.push(`# IG ${usgResult.currentIG.w}+${usgResult.currentIG.d} POR ECO COM ${usgWPad} SEM${usgDaysPart} EM ${usgResult.usgDateBR}`);
    }

    if (dumResult && usgResult) {
      const diffDays = Math.abs(dumResult.adjustedDaysFromDUM - usgResult.totalDaysByUsgToday);
      const rule = getFebrasgoRedatingRule(usgResult.usgAtExamDays);
      if (diffDays > rule.maxToleranceDays) {
        finalIgShort = `${usgResult.currentIG.shortText} (por Eco — DPP ${usgResult.dppUsgBR})`;
        finalDppBR = usgResult.dppUsgBR;
        decisionSummary = `✅ CONDUTA FEBRASGO / MS: REDATAR PELA ECOGRAFIA! Discrepância de ${diffDays} dias (> ${rule.maxToleranceDays} dias tolerados no ${rule.phaseLabel}).\n👉 IG Oficial Considerada Hoje: ${usgResult.currentIG.longText} (${usgResult.currentIG.shortText}) | DPP Oficial: ${usgResult.dppUsgBR}`;
        headerLines.push(`# IG CONSIDERADA (CRITÉRIO FEBRASGO/MS): ${usgResult.currentIG.longText} (Redatada pela Eco — discrepância de ${diffDays}d > ${rule.maxToleranceDays}d) | DPP: ${usgResult.dppUsgBR}`);
      } else {
        finalIgShort = `${dumResult.adjustedIG.shortText} (por DUM — DPP ${dumResult.dppAdjustedBR})`;
        finalDppBR = dumResult.dppAdjustedBR;
        decisionSummary = `✅ CONDUTA FEBRASGO / MS: MANTER IG PELA DUM! Discrepância de ${diffDays} dia(s) está dentro do limite de até ${rule.maxToleranceDays} dias para ${rule.phaseLabel}.\n👉 IG Oficial Considerada Hoje: ${dumResult.adjustedIG.longText} (${dumResult.adjustedIG.shortText}) | DPP Oficial: ${dumResult.dppAdjustedBR}`;
        headerLines.push(`# IG CONSIDERADA (CRITÉRIO FEBRASGO/MS): ${dumResult.adjustedIG.longText} (Mantida pela DUM — discrepância de ${diffDays}d <= ${rule.maxToleranceDays}d) | DPP: ${dumResult.dppAdjustedBR}`);
      }
      previewLines.push(decisionSummary);
    } else if (dumResult) {
      finalIgShort = `${dumResult.adjustedIG.shortText} (por DUM — DPP ${dumResult.dppAdjustedBR})`;
      finalDppBR = dumResult.dppAdjustedBR;
      previewLines.push(`👉 IG Considerada Hoje (pela DUM): ${dumResult.adjustedIG.longText} | DPP: ${dumResult.dppAdjustedBR}`);
    } else if (usgResult) {
      finalIgShort = `${usgResult.currentIG.shortText} (por Eco — DPP ${usgResult.dppUsgBR})`;
      finalDppBR = usgResult.dppUsgBR;
      previewLines.push(`👉 IG Considerada Hoje (pela Ecografia): ${usgResult.currentIG.longText} | DPP: ${usgResult.dppUsgBR}`);
    }

    return {
      dumResult,
      usgResult,
      finalIgShort,
      finalDppBR,
      previewText: previewLines.join('\n'),
      evolutionHeaderBlock: [
        'CÁLCULO OBSTÉTRICO DE IDADE GESTACIONAL E DPP (INCLUIR NAS LINHAS "#" DO TOPO DA EVOLUÇÃO DE PRÉ-NATAL):',
        ...headerLines
      ].join('\n')
    };
  }

  function updatePrenatalLivePreview() {
    const previewEl = document.getElementById('pnCalcPreviewResult');
    const igInput = document.getElementById('pnIG');
    const calc = calculatePrenatalGestationalAge();
    if (!calc) {
      if (previewEl) {
        previewEl.textContent = 'Preencha a DUM ou a Ecografia acima para calcular a IG e a DPP.';
      }
      return;
    }
    if (previewEl) {
      previewEl.textContent = calc.previewText;
    }
    if (igInput) {
      igInput.value = calc.finalIgShort;
    }
  }

  function updateZScoreLivePreview() {
    const preview = document.getElementById('zScorePreviewResult');
    if (!preview) return;
    const includeZ = document.getElementById('chkIncludeZScoreInEvolution')?.checked;
    const text = getCalculatedZScoreText(true);
    if (!text) {
      preview.textContent = 'Preencha os dados acima para calcular.';
      return;
    }
    preview.textContent = includeZ
      ? `✅ Z-Score incluído no Objetivo:\n${text}`
      : `${text}`;
  }

  function clearZScoreInputs() {
    ['zYears', 'zMonths', 'zDays', 'zBirthGA', 'zWeight', 'zHeight', 'zHC', 'pueriFeedingType', 'pueriFormulaDetails', 'pnDUM', 'pnUsgDate', 'pnUsgWeeks', 'pnUsgDays', 'pnIG', 'pnPA', 'pnWeight', 'pnAU', 'pnBCF'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    const mfEl = document.getElementById('pnMF');
    if (mfEl) mfEl.value = 'Presente';
    const edemaEl = document.getElementById('pnEdema');
    if (edemaEl) edemaEl.value = 'Ausente';
    const cycleEl = document.getElementById('pnCycleDays');
    if (cycleEl) cycleEl.value = '28';
    const chkZ = document.getElementById('chkIncludeZScoreInEvolution');
    if (chkZ) chkZ.checked = true;
    updateZScoreLivePreview();
    updatePrenatalLivePreview();
    updateQuickNotesExamBadge();
  }

  function getSavedApiKeysList(preferredKey) {
    const mainRaw = String(localStorage.getItem('ubs_gemini_api_key') || sessionStorage.getItem('ubs_gemini_api_key') || '').trim();
    const secondRaw = String(localStorage.getItem('ubs_second_api_key') || sessionStorage.getItem('ubs_second_api_key') || '').trim();
    const extraRaw = String(localStorage.getItem('ubs_extra_api_keys') || sessionStorage.getItem('ubs_extra_api_keys') || '').trim();
    const domMain = document.getElementById('apiKeyInput')?.value?.trim() || '';
    const domSecond = document.getElementById('secondApiKeyInput')?.value?.trim() || '';
    const domExtra = document.getElementById('extraApiKeysInput')?.value?.trim() || '';
    const combined = `${mainRaw}\n${secondRaw}\n${extraRaw}\n${domMain}\n${domSecond}\n${domExtra}`;
    // Aceita chaves padrão AIza... e novas chaves Google AQ.... (que contêm ponto ".")
    const keyMatches = combined.match(/(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z._-]{20,})/g) || [];
    const tokenMatches = combined
      .split(/[\s,;]+/)
      .map(s => s.replace(/^['"]|['"]$/g, '').trim())
      .filter(s => s.length >= 25 && /^[A-Za-z0-9._-]+$/.test(s));
    let allKeys = [...new Set([...keyMatches, ...tokenMatches])];
    if (allKeys.length === 0 && mainRaw) {
      allKeys = [mainRaw];
    }
    if (preferredKey && typeof preferredKey === 'string') {
      const prefMatches = preferredKey.match(/(?:AIza[0-9A-Za-z_-]{20,}|AQ\.[0-9A-Za-z._-]{20,})/g) || [preferredKey.trim()];
      for (const pk of prefMatches.reverse()) {
        if (pk) allKeys = [pk, ...allKeys.filter(k => k !== pk)];
      }
    }
    return allKeys;
  }

  function getSavedApiKey() {
    const list = getSavedApiKeysList();
    return list[0] || '';
  }

  // Integração oficial com o Gerenciador de Senhas do Google Chrome (Credential Management API)
  async function tryRestoreApiKeyFromChromeCredentialManager() {
    if (localStorage.getItem('ubs_gemini_api_key') || sessionStorage.getItem('ubs_gemini_api_key')) return;
    try {
      if (navigator.credentials && navigator.credentials.get && window.PasswordCredential) {
        const cred = await navigator.credentials.get({ password: true, mediation: 'optional' });
        if (cred && cred.password && (cred.password.startsWith('AIza') || cred.password.startsWith('AQ.'))) {
          localStorage.setItem('ubs_gemini_api_key', cred.password);
          updateApiKeyStatusBadge();
          showToast('🔑 Chave Gemini recuperada automaticamente do Gerenciador de Senhas do Chrome!');
        }
      }
    } catch (_) {}
  }

  // ============================================================================
  // SINCRONIZAÇÃO EM NUVEM POR PIN FIXO PESSOAL (AES-256-GCM + NUVEM INSTANTÂNEA)
  // ============================================================================
  function getSavedSyncPin() {
    return (localStorage.getItem('ubs_sync_fixed_pin') || '').trim();
  }

  function setSavedSyncPin(pin) {
    const clean = (pin || '').trim();
    if (clean) {
      safeLocalStorageSet('ubs_sync_fixed_pin', clean);
    } else {
      localStorage.removeItem('ubs_sync_fixed_pin');
    }
  }

  // Gera tópico anônimo determinístico via SHA-256 do PIN para ninguém descobrir o endereço na nuvem
  async function getTopicForPin(pin) {
    const enc = new TextEncoder();
    const data = enc.encode('ubs_plantao_secret_salt_2026_' + pin.trim().toLowerCase());
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    return 'ubs_plantao_' + hashHex.slice(0, 24);
  }

  function uint8ArrayToBase64(uint8) {
    let binary = '';
    const len = uint8.byteLength;
    const chunkSize = 8192;
    for (let i = 0; i < len; i += chunkSize) {
      const chunk = uint8.subarray(i, Math.min(i + chunkSize, len));
      binary += String.fromCharCode.apply(null, chunk);
    }
    return btoa(binary);
  }

  function base64ToUint8Array(base64) {
    const binary = atob(base64.replace(/\s+/g, ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  // Criptografa o JSON com AES-256-GCM usando chave derivada de PBKDF2 (50.000 iterações)
  async function encryptWithPin(plainText, pin) {
    const enc = new TextEncoder();
    const pinBytes = enc.encode(pin.trim());
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));

    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      pinBytes,
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const key = await window.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 50000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );

    const ciphertext = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      enc.encode(plainText)
    );

    const combined = new Uint8Array(salt.length + iv.length + ciphertext.byteLength);
    combined.set(salt, 0);
    combined.set(iv, salt.length);
    combined.set(new Uint8Array(ciphertext), salt.length + iv.length);

    return uint8ArrayToBase64(combined);
  }

  // Descriptografa os dados com o PIN
  async function decryptWithPin(base64Cipher, pin) {
    const combined = base64ToUint8Array(base64Cipher);
    if (combined.length < 28) {
      throw new Error('Arquivo de plantão corrompido ou incompleto.');
    }

    const salt = combined.slice(0, 16);
    const iv = combined.slice(16, 28);
    const ciphertext = combined.slice(28);

    const enc = new TextEncoder();
    const pinBytes = enc.encode(pin.trim());

    const keyMaterial = await window.crypto.subtle.importKey(
      'raw',
      pinBytes,
      { name: 'PBKDF2' },
      false,
      ['deriveKey']
    );

    const key = await window.crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations: 50000, hash: 'SHA-256' },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );

    const decrypted = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      key,
      ciphertext
    );

    return new TextDecoder().decode(decrypted);
  }

  // Salva plantão e cotas de API na nuvem com criptografia E2EE (AES-256) dividida em chunks seguros de 3000 chars
  async function pushConsultationsToCloud(silent = false) {
    const pinInput = document.getElementById('syncFixedPinInput');
    let pin = (pinInput?.value || '').trim() || getSavedSyncPin();
    const statusEl = document.getElementById('cloudSyncStatusText');

    if (!pin) {
      if (!silent) {
        if (statusEl) {
          statusEl.innerHTML = '⚠️ <strong>Por favor, defina seu PIN Fixo no campo acima</strong> antes de salvar.';
        }
        pinInput?.focus();
      }
      return;
    }
    setSavedSyncPin(pin);

    if (!silent && statusEl) {
      statusEl.textContent = '🔒 Criptografando atendimentos e limites de API com seu PIN...';
    }

    try {
      const all = await window.ScribeDB.getAllConsultations();
      const recent = all.slice(0, 50);
      const syncItems = [];

      const syncNowMs = Date.now();
      for (const c of recent) {
        const ageMs = syncNowMs - (c.updatedAt || c.createdAt || syncNowMs);
        const keepFullRawForSync = !(c.evolvedInPEC && ageMs > 48 * 3600 * 1000);
        const copy = {
          id: c.id,
          patientLabel: c.patientLabel,
          templateId: c.templateId,
          templateName: c.templateName,
          templateIcon: c.templateIcon,
          soapSubtypeHeader: c.soapSubtypeHeader || '',
          createdAt: c.createdAt,
          updatedAt: c.updatedAt,
          status: c.status === 'uploading' ? 'queued' : c.status,
          durationSeconds: c.durationSeconds,
          mimeType: c.mimeType,
          quickNotes: c.quickNotes || '',
          previousConsultationText: c.previousConsultationText || '',
          preTranscribedExamsText: c.preTranscribedExamsText || '',
          zScoreSummary: c.zScoreSummary || '',
          evolutionText: c.evolutionText || '',
          cidCiapCodes: c.cidCiapCodes || [],
          rawTranscript: keepFullRawForSync ? (c.rawTranscript || '') : '',
          _stage1Complete: Boolean(c._stage1Complete),
          isPosteriorRecord: Boolean(c.isPosteriorRecord),
          posteriorRecordMode: c.posteriorRecordMode || '',
          posteriorDateStr: c.posteriorDateStr || '',
          posteriorTimeStr: c.posteriorTimeStr || '',
          vdVisitDate: c.vdVisitDate || '',
          patientAge: c.patientAge || '',
          patientSex: c.patientSex || '',
          transcriptionEngine: c.transcriptionEngine || '',
          whisperModelUsed: c.whisperModelUsed || '',
          referrals: c.referrals || c.savedReferrals || [],
          savedReferrals: c.referrals || c.savedReferrals || [],
          referralText: c.referralText || '',
          referralSpecialty: c.referralSpecialty || '',
          evolvedInPEC: Boolean(c.evolvedInPEC),
          evolvedAt: c.evolvedAt || null
        };
        syncItems.push(copy);
      }

      // Prepara mapa de cotas e limites do dia para sincronizar entre Posto e Casa
      const currentQuotaMap = loadTodayPerKeyQuotaMap();
      const keysList = getSavedApiKeysList();
      const currentExhaustedMap = {};
      for (const k of keysList) {
        const kh = getKeyShortHash(k);
        currentExhaustedMap[kh] = getExhaustedModelsForToday(k);
      }

      const payloadRaw = JSON.stringify({
        syncVersion: 3,
        syncedAt: Date.now(),
        todayDate: new Date().toISOString().slice(0, 10),
        todayQuotaMap: currentQuotaMap,
        todayExhaustedMap: currentExhaustedMap,
        consultations: syncItems
      });

      // Criptografia AES-256 de ponta a ponta com o PIN fixo do médico
      const encryptedData = await encryptWithPin(payloadRaw, pin);
      const topic = await getTopicForPin(pin);

      // Divide em chunks de no máximo 3000 caracteres para respeitar o limite de 4096 bytes do ntfy.sh
      // Isso garante retenção completa por 12 HORAS sem expirar em 3h e sem erro 413 Payload Too Large!
      const CHUNK_SIZE = 3000;
      const syncBatchId = 'sync_' + Date.now();
      const totalChunks = Math.ceil(encryptedData.length / CHUNK_SIZE) || 1;

      for (let i = 0; i < totalChunks; i++) {
        if (i > 0 && i % 4 === 0) {
          await sleep(220);
        }
        const chunkText = encryptedData.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        const msgBody = JSON.stringify({
          syncBatchId,
          part: i + 1,
          total: totalChunks,
          chunk: chunkText
        });

        const res = await fetch(`https://ntfy.sh/${topic}`, {
          method: 'POST',
          headers: {
            'Title': `Plantao Part ${i + 1}/${totalChunks}`,
            'Priority': 'low',
            'Tags': 'hospital'
          },
          body: msgBody
        });

        if (!res.ok) {
          throw new Error(`Servidor de sincronização retornou status ${res.status} na parte ${i + 1}`);
        }
      }

      const timeStr = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      if (!silent) {
        if (statusEl) {
          statusEl.innerHTML = `✅ <strong>${syncItems.length} atendimento(s) e limites da API salvos na nuvem às ${timeStr}!</strong><br>No outro computador, basta abrir o sistema com seu PIN para sincronizar automaticamente.`;
        }
        showToast(`☁️ Plantão (${syncItems.length} atendimentos + limites API) sincronizado na nuvem!`);
      }
    } catch (err) {
      if (!silent && statusEl) {
        statusEl.textContent = `⚠️ Erro ao salvar na nuvem: ${err.message}. Você também pode usar a Opção 2 (Baixar Arquivo) abaixo.`;
      }
    }
  }

  async function pullConsultationsFromCloud(silent = false) {
    const pinInput = document.getElementById('syncFixedPinInput');
    let pin = (pinInput?.value || '').trim() || getSavedSyncPin();
    const statusEl = document.getElementById('cloudSyncStatusText');

    if (!pin) {
      if (!silent) {
        if (statusEl) {
          statusEl.innerHTML = '⚠️ <strong>Digite seu PIN Fixo no campo acima</strong> (o mesmo que você usou no Posto).';
        }
        pinInput?.focus();
      }
      return;
    }
    setSavedSyncPin(pin);

    if (!silent && statusEl) {
      statusEl.textContent = '⏳ Conectando à nuvem e localizando seu plantão com seu PIN...';
    }

    try {
      const topic = await getTopicForPin(pin);
      const res = await fetch(`https://ntfy.sh/${topic}/json?poll=1`);
      if (!res.ok) {
        throw new Error(`Erro ao conectar à nuvem (${res.status})`);
      }

      const text = await res.text();
      const lines = text.trim().split('\n').filter(Boolean);
      if (lines.length === 0) {
        if (!silent && statusEl) {
          statusEl.textContent = 'ℹ️ Nenhum plantão recente encontrado para este PIN. No computador do posto, clique em "Salvar Plantão no Posto" antes de sair.';
        }
        return;
      }

      // Agrupa mensagens por syncBatchId
      const batches = {};
      for (const line of lines) {
        try {
          const obj = JSON.parse(line);
          if (obj.event === 'message' && obj.message) {
            try {
              const msgData = JSON.parse(obj.message);
              if (msgData.syncBatchId && msgData.chunk && msgData.part && msgData.total) {
                if (!batches[msgData.syncBatchId]) {
                  batches[msgData.syncBatchId] = {
                    total: msgData.total,
                    parts: {}
                  };
                }
                batches[msgData.syncBatchId].parts[msgData.part] = msgData.chunk;
              }
            } catch (_) {
              // Formato antigo legacy (não-chunked)
              if (obj.message.length > 50 && !batches['legacy']) {
                batches['legacy'] = { total: 1, parts: { 1: obj.message } };
              }
            }
          }
        } catch (_) {}
      }

      // Encontra o batch mais recente completo
      const batchIds = Object.keys(batches).sort().reverse();
      let chosenBatch = null;
      for (const bid of batchIds) {
        const b = batches[bid];
        const partsCount = Object.keys(b.parts).length;
        if (partsCount === b.total) {
          chosenBatch = b;
          break;
        }
      }

      if (!chosenBatch) {
        if (!silent && statusEl) {
          statusEl.textContent = 'ℹ️ Nenhum pacote completo de plantão encontrado no servidor. Tente reenviar do Posto.';
        }
        return;
      }

      // Remonta os chunks em ordem
      let fullEncrypted = '';
      for (let p = 1; p <= chosenBatch.total; p++) {
        fullEncrypted += (chosenBatch.parts[p] || '');
      }

      if (!fullEncrypted) {
        throw new Error('Conteúdo vazio recebido do servidor.');
      }

      if (!silent && statusEl) statusEl.textContent = '🔓 Descriptografando atendimentos com seu PIN...';
      let decryptedRaw = '';
      try {
        decryptedRaw = await decryptWithPin(fullEncrypted, pin);
      } catch (decErr) {
        throw new Error('PIN incorreto ou dados corrompidos. Verifique se o PIN digitado é exatamente o mesmo cadastrado no Posto.');
      }

      const parsed = JSON.parse(decryptedRaw);
      const remoteList = Array.isArray(parsed.consultations) ? parsed.consultations : [];

      // 1. Sincroniza e importa Atendimentos
      let importedCount = 0;
      for (const item of remoteList) {
        if (!item || !item.id) continue;
        const local = await window.ScribeDB.getConsultation(item.id);
        if (!local || (item.updatedAt || 0) > (local.updatedAt || 0) || (!local.evolutionText && item.evolutionText)) {
          const merged = {
            ...(local || {}),
            ...item
          };
          if (local && local.chunkCount > 0 && !local.audioDeleted) {
            merged.chunkCount = local.chunkCount;
            merged.audioBytes = local.audioBytes;
            merged.audioDeleted = false;
            merged.isMultiFileExternalAudio = Boolean(local.isMultiFileExternalAudio);
          }
          await window.ScribeDB.saveConsultation(merged);
          importedCount++;
        }
      }

      // 2. Sincroniza e mescla os LIMITES E COTAS DA API USADOS NO POSTO HOJE!
      if (parsed.todayQuotaMap && typeof parsed.todayQuotaMap === 'object') {
        const localQuota = loadTodayPerKeyQuotaMap();
        const mergedQuota = { ...localQuota };
        for (const [kHash, cloudStats] of Object.entries(parsed.todayQuotaMap)) {
          if (!mergedQuota[kHash]) {
            mergedQuota[kHash] = cloudStats;
          } else {
            mergedQuota[kHash].totalRequests = Math.max(mergedQuota[kHash].totalRequests || 0, cloudStats.totalRequests || 0);
            mergedQuota[kHash].totalTokens = Math.max(mergedQuota[kHash].totalTokens || 0, cloudStats.totalTokens || 0);
            mergedQuota[kHash].lastModel = cloudStats.lastModel || mergedQuota[kHash].lastModel;
            mergedQuota[kHash].updatedAt = Math.max(mergedQuota[kHash].updatedAt || 0, cloudStats.updatedAt || 0);
            mergedQuota[kHash].byModel = mergedQuota[kHash].byModel || {};
            if (cloudStats.byModel) {
              for (const [mName, mStats] of Object.entries(cloudStats.byModel)) {
                if (!mergedQuota[kHash].byModel[mName]) {
                  mergedQuota[kHash].byModel[mName] = mStats;
                } else {
                  mergedQuota[kHash].byModel[mName].requests = Math.max(mergedQuota[kHash].byModel[mName].requests || 0, mStats.requests || 0);
                  mergedQuota[kHash].byModel[mName].tokens = Math.max(mergedQuota[kHash].byModel[mName].tokens || 0, mStats.tokens || 0);
                }
              }
            }
          }
        }
        saveTodayPerKeyQuotaMap(mergedQuota);
      }

      // 3. Sincroniza modelos que bateram 429 no Posto
      if (parsed.todayExhaustedMap) {
        const keys = getSavedApiKeysList();
        for (const [kHash, models] of Object.entries(parsed.todayExhaustedMap)) {
          if (Array.isArray(models)) {
            for (const k of keys) {
              if (getKeyShortHash(k) === kHash) {
                for (const m of models) {
                  markModelExhaustedForToday(m, k);
                }
              }
            }
          }
        }
      }

      await refreshQueueSidebar();
      updateStorageStatsUI();
      renderApiKeysQuotaDashboard();
      updateTokenMonitorUI();

      if (!silent) {
        if (statusEl) {
          statusEl.innerHTML = `✅ <strong>${remoteList.length} atendimento(s) e cotas de API sincronizados com sucesso (${importedCount} novos/atualizados)!</strong><br>Disponíveis agora no seu <em>"Meu Histórico"</em> para evoluir no PEC.`;
        }
        showToast(`📥 ${remoteList.length} atendimento(s) e cotas de API puxados da nuvem!`);
        switchMainPage('pageHistory');
      }
      processQueueInBackground();
    } catch (err) {
      if (!silent && statusEl) {
        statusEl.textContent = `⚠️ Falha ao puxar da nuvem: ${err.message}`;
      }
    }
  }

  // Aliases para compatibilidade reversa
  const pushConsultationsToGeminiCloud = pushConsultationsToCloud;
  const pullConsultationsFromGeminiCloud = pullConsultationsFromCloud;

  function base64ToBlob(base64Str, mimeType = 'application/octet-stream') {
    const byteChars = atob(String(base64Str || ''));
    const bytes = new Uint8Array(byteChars.length);
    for (let i = 0; i < byteChars.length; i++) {
      bytes[i] = byteChars.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
  }

  async function exportPlantaoToFile() {
    try {
      const MAX_AUDIO_EMBED_BYTES = 80 * 1024 * 1024;
      const MAX_EXAM_EMBED_BYTES = 15 * 1024 * 1024;
      const all = await window.ScribeDB.getAllConsultations();
      const selectedMap = new Map();
      for (const c of all.slice(0, 60)) {
        if (c && c.id) selectedMap.set(c.id, c);
      }
      for (const c of all) {
        if (c && c.id && (!c.evolvedInPEC || c.status !== 'done')) {
          selectedMap.set(c.id, c);
        }
      }
      const candidates = Array.from(selectedMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));

      const jsonParts = [`{"ubsExportVersion":2,"exportedAt":${Date.now()},"consultations":[`];
      let exportedCount = 0;
      let embeddedAudioCount = 0;
      let embeddedExamCount = 0;
      let skippedLargeAudioCount = 0;
      let pendingWithoutLocalAudioCount = 0;

      for (const c of candidates) {
        const copy = { ...c };
        let embedded = false;
        // Embute gravação e anexos de TODOS os atendimentos que AINDA NÃO foram evoluídos no PEC (!c.evolvedInPEC)
        // OU que ainda não finalizaram a transcrição (status !== 'done'), permitindo clicar em "Atualizar" em outro PC!
        const shouldEmbedMedia = !c.evolvedInPEC || c.status !== 'done';

        if (shouldEmbedMedia) {
          // Consulta sempre direto os chunks no IndexedDB (sem depender de flags possivelmente dessincronizadas)
          const chunkRecords = window.ScribeDB.getAudioChunks ? await window.ScribeDB.getAudioChunks(c.id) : [];
          const validChunks = (chunkRecords || [])
            .filter(ch => ch && ch.blob && ch.blob.size > 0)
            .sort((a, b) => (a.chunkIndex || 0) - (b.chunkIndex || 0));
          const totalBytes = validChunks.reduce((sum, ch) => sum + (ch.blob.size || 0), 0);

          if (validChunks.length > 0) {
            if (totalBytes < MAX_AUDIO_EMBED_BYTES) {
              if (c.isMultiFileExternalAudio) {
                const parts = [];
                for (const ch of validChunks) {
                  parts.push({
                    mimeType: ch.mimeType || ch.blob.type || c.mimeType || 'audio/webm',
                    base64: await blobToBase64(ch.blob)
                  });
                }
                copy.embeddedAudioParts = parts;
              } else {
                const firstMime = validChunks[0].mimeType || validChunks[0].blob.type || c.mimeType || 'audio/webm';
                const assembled = new Blob(validChunks.map(ch => ch.blob), { type: firstMime });
                copy.embeddedAudioBase64 = await blobToBase64(assembled);
                copy.embeddedAudioMimeType = assembled.type || c.mimeType || 'audio/webm';
              }
              copy.chunkCount = validChunks.length;
              copy.audioBytes = totalBytes;
              copy.audioDeleted = false;
              embedded = true;
              embeddedAudioCount++;
            } else {
              skippedLargeAudioCount++;
            }
          } else if (!c.evolvedInPEC && (c.durationSeconds > 0 || c.transcriptionEngine)) {
            pendingWithoutLocalAudioCount++;
          }
        }

        if (shouldEmbedMedia && window.ScribeDB.getExamFilesForConsultation) {
          try {
            const examFiles = await window.ScribeDB.getExamFilesForConsultation(c.id);
            const embeddedExams = [];
            for (const ef of (examFiles || [])) {
              if (ef && ef.blob && ef.blob.size > 0 && ef.blob.size < MAX_EXAM_EMBED_BYTES) {
                embeddedExams.push({
                  name: ef.name || 'Laudo_Exame.pdf',
                  mimeType: ef.mimeType || ef.blob.type || 'application/pdf',
                  base64: await blobToBase64(ef.blob)
                });
              }
            }
            if (embeddedExams.length > 0) {
              copy.embeddedExamFiles = embeddedExams;
              embeddedExamCount += embeddedExams.length;
            }
          } catch (_) {}
        }

        // CRÍTICO: se o áudio NÃO foi embutido no arquivo .ubs, zera chunkCount na cópia para o outro PC
        // nunca achar que há áudio local e apagar rawTranscript ao clicar em "Atualizar"!
        if (!embedded) {
          copy.chunkCount = 0;
          copy.audioBytes = 0;
          copy.audioDeleted = true;
        }
        if (!copy.embeddedExamFiles || copy.embeddedExamFiles.length === 0) {
          copy.examFileCount = 0;
        }
        if (exportedCount > 0) jsonParts.push(',');
        jsonParts.push(JSON.stringify(copy));
        exportedCount++;
      }

      jsonParts.push(']}');
      const blob = new Blob(jsonParts, { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
      const a = document.createElement('a');
      a.href = url;
      a.download = `Plantao_UBS_${dateStr}.ubs.json`;
      a.click();
      setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 5000);
      const examSummary = embeddedExamCount > 0 ? ` | ${embeddedExamCount} anexo(s)` : '';
      const skipNote = skippedLargeAudioCount > 0 ? ` (${skippedLargeAudioCount} áudio(s) >80MB omitido(s))` : '';
      const noLocalAudioNote = pendingWithoutLocalAudioCount > 0 ? ` (${pendingWithoutLocalAudioCount} pendente(s) sem áudio salvo neste PC)` : '';
      showToast(`📤 Arquivo do plantão (${exportedCount} pacientes | ${embeddedAudioCount} gravação(ões)${examSummary}) baixado!${skipNote}${noLocalAudioNote}`);
    } catch (err) {
      alert('Erro ao exportar plantão: ' + err.message);
    }
  }

  async function importPlantaoFromFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed.consultations) ? parsed.consultations : [];
      let count = 0;
      let importedAudioCount = 0;

      for (const rawItem of list) {
        if (!rawItem || !rawItem.id) continue;
        const item = { ...rawItem };
        const embeddedB64 = item.embeddedAudioBase64;
        const embeddedAudioMimeType = item.embeddedAudioMimeType || item.mimeType || 'audio/webm';
        const embeddedAudioParts = Array.isArray(item.embeddedAudioParts) ? item.embeddedAudioParts : null;
        const embeddedExamFiles = Array.isArray(item.embeddedExamFiles) ? item.embeddedExamFiles : null;
        delete item.embeddedAudioBase64;
        delete item.embeddedAudioMimeType;
        delete item.embeddedAudioParts;
        delete item.embeddedExamFiles;

        const hasImportedSingleAudio = Boolean(embeddedB64);
        const hasImportedMultiAudio = Boolean(embeddedAudioParts && embeddedAudioParts.length > 0);
        const hasImportedAudio = hasImportedSingleAudio || hasImportedMultiAudio;
        const hasImportedExams = Boolean(embeddedExamFiles && embeddedExamFiles.length > 0);

        const existingConsult = window.ScribeDB.getConsultation ? await window.ScribeDB.getConsultation(item.id) : null;
        const existingChunks = window.ScribeDB.getAudioChunks ? await window.ScribeDB.getAudioChunks(item.id) : [];
        const validExistingChunks = (existingChunks || []).filter(ch => ch && ch.blob && ch.blob.size > 0);
        const hasLocalAudioAlready = validExistingChunks.length > 0;

        if (!hasImportedAudio) {
          // Se este PC já tem os blocos de áudio locais, preserva-os intactos na restauração!
          if (hasLocalAudioAlready) {
            item.chunkCount = validExistingChunks.length;
            item.audioBytes = validExistingChunks.reduce((s, ch) => s + (ch.blob.size || 0), 0);
            item.audioDeleted = false;
            if (existingConsult && existingConsult.isMultiFileExternalAudio) item.isMultiFileExternalAudio = true;
            if (existingConsult && existingConsult.mimeType && !item.mimeType) item.mimeType = existingConsult.mimeType;
          } else {
            // Garante que registros importados sem áudio embutido não carreguem chunkCount fantasma do outro PC
            item.chunkCount = 0;
            item.audioBytes = 0;
            item.audioDeleted = true;
          }
        } else {
          if (hasLocalAudioAlready && window.ScribeDB.deleteAudioChunksOnly) {
            await window.ScribeDB.deleteAudioChunksOnly(item.id, !hasImportedExams);
          }
          item.chunkCount = 0;
          item.audioBytes = 0;
          item.audioDeleted = false;
          if (hasImportedMultiAudio) {
            item.isMultiFileExternalAudio = true;
          }
        }

        if (hasImportedExams) {
          item.examFileCount = embeddedExamFiles.length;
        }

        await window.ScribeDB.saveConsultation(item);

        if (hasImportedMultiAudio) {
          for (let idx = 0; idx < embeddedAudioParts.length; idx++) {
            const part = embeddedAudioParts[idx];
            if (!part || !part.base64) continue;
            const partMime = part.mimeType || embeddedAudioMimeType;
            const audioBlob = base64ToBlob(part.base64, partMime);
            await window.ScribeDB.saveAudioChunk(item.id, idx, audioBlob, partMime);
          }
          importedAudioCount++;
        } else if (hasImportedSingleAudio) {
          const audioBlob = base64ToBlob(embeddedB64, embeddedAudioMimeType);
          await window.ScribeDB.saveAudioChunk(item.id, 0, audioBlob, embeddedAudioMimeType);
          importedAudioCount++;
        }

        if (hasImportedExams && window.ScribeDB.saveExamFile) {
          const existingExams = window.ScribeDB.getExamFilesForConsultation
            ? await window.ScribeDB.getExamFilesForConsultation(item.id)
            : [];
          for (const ef of embeddedExamFiles) {
            if (!ef || !ef.base64) continue;
            const efMime = ef.mimeType || 'application/pdf';
            const efName = ef.name || 'Laudo_Exame.pdf';
            const examBlob = base64ToBlob(ef.base64, efMime);
            const alreadyExists = existingExams.some(ex => ex && ex.name === efName && ex.size === examBlob.size);
            if (!alreadyExists) {
              await window.ScribeDB.saveExamFile(item.id, { name: efName, mimeType: efMime, blob: examBlob });
            }
          }
        }
        count++;
      }

      await refreshQueueSidebar();
      updateStorageStatsUI();
      const cloudSyncModal = document.getElementById('cloudSyncModal');
      if (cloudSyncModal) cloudSyncModal.style.display = 'none';
      switchMainPage('pageHistory');
      const audioToast = importedAudioCount > 0 ? ` (${importedAudioCount} gravação(ões) pronta(s) para atualizar)` : '';
      showToast(`📂 ${count} atendimento(s)${audioToast} importado(s) para este computador!`);
      processQueueInBackground();
    } catch (err) {
      alert('Arquivo de plantão inválido: ' + err.message);
    }
  }

  function updateApiKeyStatusBadge() {
    const keys = getSavedApiKeysList();
    const btn = document.getElementById('btnOpenApiKeyModal');
    if (!btn) return;
    const keySvg = '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>';
    if (keys.length > 0) {
      btn.innerHTML = keys.length > 1
        ? `${keySvg}<span>${keys.length} chaves</span>`
        : `${keySvg}<span>1 chave</span>`;
      btn.classList.add('key-ok');
    } else {
      btn.innerHTML = `${keySvg}<span>Credenciais</span>`;
      btn.classList.remove('key-ok');
    }
  }

  function renderApiKeysQuotaDashboard() {
    const container = document.getElementById('apiKeysQuotaDashboard');
    if (!container) return;

    const keys = getSavedApiKeysList();
    const quotaMap = loadTodayPerKeyQuotaMap();
    const pref = localStorage.getItem('ubs_preferred_model') || 'auto';

    let activePair = null;
    if (lastHealthyPair.keyHash && lastHealthyPair.model) {
      activePair = { keyHash: lastHealthyPair.keyHash, model: normalizeModelForQuota(lastHealthyPair.model) };
    } else {
      try {
        const storedPair = JSON.parse(localStorage.getItem('ubs_last_active_pair') || 'null');
        if (storedPair && storedPair.keyHash && storedPair.model) {
          activePair = { keyHash: storedPair.keyHash, model: normalizeModelForQuota(storedPair.model) };
        }
      } catch (_) {}
      if (!activePair) {
        let bestUpdated = 0;
        for (const [kh, st] of Object.entries(quotaMap || {})) {
          if (st && st.lastModel && (st.updatedAt || 0) >= bestUpdated) {
            bestUpdated = st.updatedAt || 0;
            activePair = { keyHash: kh, model: normalizeModelForQuota(st.lastModel) };
          }
        }
      }
    }

    if (keys.length === 0) {
      container.innerHTML = `
        <div style="padding:12px; border-radius:8px; background:#fef2f2; border:1px solid #fecaca; color:#991b1b; font-size:0.82rem;">
          ⚠️ <strong>Nenhuma Chave API cadastrada.</strong> Insira sua chave abaixo para visualizar os limites diários (usado vs. disponível) de cada chave e modelo.
        </div>
      `;
      return;
    }

    // Cálculo global somando todas as chaves configuradas
    let globalAllModelsLimit = 0;
    let globalAllModelsUsed = 0;
    let globalAllModelsAvail = 0;
    let globalRequestsTrackedToday = 0;
    let globalTokensTrackedToday = 0;

    const keyCardsHtml = keys.map((apiKey, idx) => {
      const kHash = getKeyShortHash(apiKey);
      const maskedKey = `${apiKey.slice(0, 8)}...${apiKey.slice(-4)}`;
      const keyStats = quotaMap[kHash] || { totalRequests: 0, totalTokens: 0, lastModel: '', byModel: {} };
      const exhaustedList = getExhaustedModelsForToday(apiKey).map(normalizeModelForQuota);
      const disabledList = getDisabledModelsForKey(apiKey).map(normalizeModelForQuota);
      const workingModel = normalizeModelForQuota(localStorage.getItem('ubs_working_model_' + kHash) || '');

      globalRequestsTrackedToday += (keyStats.totalRequests || 0);
      globalTokensTrackedToday += (keyStats.totalTokens || 0);

      let keyTotalLimit = 0;
      let keyTotalUsedEffective = 0;
      let keyTotalAvail = 0;
      let availableModelsCount = 0;

      const rowsHtml = MODEL_QUOTA_CATALOG.map(m => {
        const isDisabled = disabledList.includes(m.id);
        const isExhausted = exhaustedList.includes(m.id);
        const usedReqs = keyStats.byModel?.[m.id]?.requests || 0;
        const limit = m.dailyLimit;

        let avail = 0;
        let effectiveUsed = usedReqs;
        if (!isDisabled) {
          keyTotalLimit += limit;
          if (isExhausted) {
            avail = 0;
            effectiveUsed = Math.max(usedReqs, limit);
          } else {
            avail = Math.max(0, limit - usedReqs);
            if (avail > 0) availableModelsCount += 1;
          }
          keyTotalUsedEffective += Math.min(limit, effectiveUsed);
          keyTotalAvail += avail;
        }

        const isActiveHighlight = Boolean(
          activePair
          && activePair.keyHash === kHash
          && activePair.model === m.id
          && !isDisabled
          && !isExhausted
          && avail > 0
        );

        let statusBadge = '';
        if (isDisabled) {
          statusBadge = `<span style="color:#64748b; font-weight:600;">⚪ Indisponível na conta</span>`;
        } else if (isExhausted || avail === 0) {
          statusBadge = `<span style="color:#dc2626; font-weight:700;">🔴 Esgotado Hoje (0 disp.)</span>`;
        } else if (isActiveHighlight) {
          statusBadge = `<span style="color:#0284c7; font-weight:700;">🟢 Em uso (${avail} disp.)</span>`;
        } else if (usedReqs > 0) {
          statusBadge = `<span style="color:#0284c7; font-weight:600;">🟢 Ativo (${avail} disp.)</span>`;
        } else {
          statusBadge = `<span style="color:#16a34a; font-weight:600;">🟢 100% Disponível</span>`;
        }

        return `
          <tr style="border-bottom:1px solid #e2e8f0; ${isActiveHighlight ? 'background:#eff6ff;' : ''}">
            <td style="padding:5px 6px; font-weight:${isActiveHighlight ? '700' : '500'}; color:#1e293b;">
              ${m.label} ${isActiveHighlight ? '<span style="font-size:0.68rem; background:#dbeafe; color:#1d4ed8; padding:1px 5px; border-radius:4px; margin-left:4px;">Em uso</span>' : ''}
            </td>
            <td style="padding:5px 6px; text-align:center; color:#475569; font-weight:600;">${limit}/dia</td>
            <td style="padding:5px 6px; text-align:center; color:${usedReqs > 0 || isExhausted ? '#0f172a' : '#94a3b8'}; font-weight:700;">
              ${isExhausted && usedReqs === 0 ? `${limit} (429)` : usedReqs}
            </td>
            <td style="padding:5px 6px; text-align:center; font-weight:800; color:${avail > 0 ? '#15803d' : '#dc2626'};">
              ${isDisabled ? '—' : avail}
            </td>
            <td style="padding:5px 6px; text-align:right; font-size:0.74rem;">${statusBadge}</td>
          </tr>
        `;
      }).join('');

      globalAllModelsLimit += keyTotalLimit;
      globalAllModelsUsed += keyTotalUsedEffective;
      globalAllModelsAvail += keyTotalAvail;

      const pctUsed = keyTotalLimit > 0 ? Math.min(100, Math.round((keyTotalUsedEffective / keyTotalLimit) * 100)) : 0;
      const pctAvail = Math.max(0, 100 - pctUsed);
      const barColor = availableModelsCount === 0
        ? '#dc2626'
        : (pctUsed >= 75 ? '#f59e0b' : '#16a34a');

      const keyStatusPill = availableModelsCount === 0
        ? `<span style="background:#fef2f2; color:#dc2626; border:1px solid #fecaca; padding:2px 8px; border-radius:999px; font-size:0.73rem; font-weight:700;">🔴 Limite Diário Atingido</span>`
        : (keyStats.totalRequests > 0 || exhaustedList.length > 0
          ? `<span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:2px 8px; border-radius:999px; font-size:0.73rem; font-weight:700;">🟢 Ativa • ${keyTotalAvail} req. disponíveis</span>`
          : `<span style="background:#f0fdf4; color:#15803d; border:1px solid #bbf7d0; padding:2px 8px; border-radius:999px; font-size:0.73rem; font-weight:700;">🟢 100% Livre (${keyTotalAvail} disp.)</span>`);

      return `
        <div style="background:#ffffff; border:1px solid #cbd5e1; border-radius:8px; padding:10px 12px; margin-bottom:10px; box-shadow:0 1px 2px rgba(0,0,0,0.03);">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:6px;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="font-weight:800; font-size:0.84rem; color:#0f172a;">🔑 Chave #${idx + 1}</span>
              <code style="background:#f1f5f9; color:#334155; padding:2px 6px; border-radius:4px; font-size:0.76rem; border:1px solid #e2e8f0;">${maskedKey}</code>
              ${idx === 0 ? '<span style="font-size:0.68rem; color:#0369a1; background:#e0f2fe; padding:1px 6px; border-radius:4px; font-weight:600;">Principal</span>' : '<span style="font-size:0.68rem; color:#6d28d9; background:#ede9fe; padding:1px 6px; border-radius:4px; font-weight:600;">Reserva Automática</span>'}
            </div>
            <div>${keyStatusPill}</div>
          </div>

          <div style="display:flex; justify-content:space-between; font-size:0.75rem; color:#475569; margin-bottom:4px;">
            <span>Usado nesta chave hoje: <strong>${keyStats.totalRequests || 0} chamadas</strong> (${(keyStats.totalTokens || 0).toLocaleString('pt-BR')} tokens)</span>
            <span>Capacidade restante na chave: <strong style="color:#15803d;">${keyTotalAvail}</strong> de <strong>${keyTotalLimit}</strong> req/dia (${pctAvail}% livre)</span>
          </div>

          <div style="width:100%; height:7px; background:#e2e8f0; border-radius:999px; overflow:hidden; margin-bottom:8px;">
            <div style="width:${pctUsed}%; height:100%; background:${barColor}; transition:width 0.3s ease;"></div>
          </div>

          <div style="overflow-x:auto;">
            <table style="width:100%; border-collapse:collapse; font-size:0.76rem;">
              <thead>
                <tr style="background:#f8fafc; border-bottom:1px solid #cbd5e1; color:#475569;">
                  <th style="padding:4px 6px; text-align:left;">Modelo de Áudio/Texto</th>
                  <th style="padding:4px 6px; text-align:center;">Limite/Dia</th>
                  <th style="padding:4px 6px; text-align:center;">Usado Hoje</th>
                  <th style="padding:4px 6px; text-align:center;">Disponível</th>
                  <th style="padding:4px 6px; text-align:right;">Status Hoje</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }).join('');

    const topSummary = getAggregatedQuotaSummaryForTopbar();
    const activeModelLabel = formatModelName(topSummary.targetModel);

    container.innerHTML = `
      <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(145px, 1fr)); gap:8px; margin-bottom:10px;">
        <div style="background:var(--bg-card); border:1px solid var(--border); border-radius:8px; padding:10px 12px;">
          <div style="font-size:11.5px; color:var(--text-muted); font-weight:500;">Chaves configuradas</div>
          <div class="tabular" style="font-size:16px; font-weight:600; color:var(--text-main); margin-top:2px;">${keys.length} ${keys.length === 1 ? 'chave' : 'chaves'}</div>
          <div style="font-size:11.5px; color:var(--text-muted);">Rotação automática</div>
        </div>
        <div style="background:var(--bg-card); border:1px solid var(--border); border-radius:8px; padding:10px 12px;">
          <div style="font-size:11.5px; color:var(--text-muted); font-weight:500;">Modelo ativo (${activeModelLabel})</div>
          <div class="tabular" style="font-size:16px; font-weight:600; color:var(--success); margin-top:2px;">${topSummary.totalAvail} / ${topSummary.totalLimit}</div>
          <div style="font-size:11.5px; color:var(--text-muted);">Usado hoje: ${topSummary.totalUsed} req.</div>
        </div>
        <div style="background:var(--bg-card); border:1px solid var(--border); border-radius:8px; padding:10px 12px;">
          <div style="font-size:11.5px; color:var(--text-muted); font-weight:500;">Todos os modelos</div>
          <div class="tabular" style="font-size:16px; font-weight:600; color:var(--accent); margin-top:2px;">${globalAllModelsAvail} disponíveis</div>
          <div style="font-size:11.5px; color:var(--text-muted);">De ${globalAllModelsLimit} req/dia</div>
        </div>
        <div style="background:var(--bg-card); border:1px solid var(--border); border-radius:8px; padding:10px 12px;">
          <div style="font-size:11.5px; color:var(--text-muted); font-weight:500;">Consumo hoje</div>
          <div class="tabular" style="font-size:16px; font-weight:600; color:var(--text-main); margin-top:2px;">${state.dailyConsultationsProcessed} atend.</div>
          <div style="font-size:11.5px; color:var(--text-muted);">${globalRequestsTrackedToday} chamadas (${(state.dailyTokensUsed || globalTokensTrackedToday).toLocaleString('pt-BR')} tok)</div>
        </div>
      </div>
      ${keyCardsHtml}
    `;
  }

  async function probeAllKeysLiveQuota() {
    const keys = getSavedApiKeysList();
    if (keys.length === 0) {
      showToast('⚠️ Cadastre e salve pelo menos uma Chave API primeiro.');
      return;
    }

    const btn = document.getElementById('btnProbeKeysQuota');
    const origText = btn ? btn.innerHTML : '';
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = '⏳ Verificando no Google...';
    }

    const modelsToProbe = ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash', 'gemini-2.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];

    const syncDiscoveredModelsToSelect = (modelsList) => {
      const sel = document.getElementById('preferredModelSelect');
      if (!sel || !Array.isArray(modelsList)) return;
      const existingValues = new Set(Array.from(sel.options).map(o => o.value));
      const newOnes = modelsList
        .filter(m => {
          const methods = Array.isArray(m.supportedGenerationMethods) ? m.supportedGenerationMethods : [];
          if (!methods.includes('generateContent')) return false;
          const n = String(m.name || '').replace(/^models\//, '').trim();
          if (!n || existingValues.has(n) || !n.startsWith('gemini-')) return false;
          if (/tts|embedding|imagen|banana|image|veo|robotics|computer-use|live|native-audio-dialog|gemma|1\.0|1\.5|2\.0|3\.7/i.test(n)) return false;
          return true;
        })
        .map(m => String(m.name || '').replace(/^models\//, '').trim());
      for (const modelId of newOnes) {
        const opt = document.createElement('option');
        opt.value = modelId;
        opt.textContent = `🆕 ${formatModelName(modelId)} (Descoberto na API)`;
        sel.appendChild(opt);
        existingValues.add(modelId);
      }
    };

    try {
      for (let kIdx = 0; kIdx < keys.length; kIdx++) {
        const apiKey = keys[kIdx];
        const kHash = getKeyShortHash(apiKey);
        if (btn) {
          btn.innerHTML = `⏳ Testando Chave #${kIdx + 1}/${keys.length}...`;
        }

        // 1. Verifica na listagem de modelos quais existem nessa conta
        let availableSet = null;
        try {
          const listResp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}`);
          if (listResp.ok) {
            const listData = await listResp.json();
            if (Array.isArray(listData.models)) {
              syncDiscoveredModelsToSelect(listData.models);
              availableSet = new Set(
                listData.models
                  .filter(m => !Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.includes('generateContent'))
                  .map(m => normalizeModelForQuota(m.name))
              );
            }
          }
        } catch (_) {}

        // 2. Faz um ping ultraleve (1 token) nos modelos principais para detectar se já bateu 429 fora deste navegador
        for (const modelId of modelsToProbe) {
          if (availableSet && !availableSet.has(modelId) && !(modelId === 'gemini-3-flash' && availableSet.has('gemini-3-flash-preview'))) {
            continue;
          }
          const endpointModel = (modelId === 'gemini-3-flash' && availableSet && availableSet.has('gemini-3-flash-preview') && !availableSet.has('gemini-3-flash'))
            ? 'gemini-3-flash-preview'
            : modelId;

          try {
            const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${endpointModel}:generateContent?key=${encodeURIComponent(apiKey)}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                contents: [{ role: 'user', parts: [{ text: 'ok' }] }],
                generationConfig: { maxOutputTokens: 1 }
              })
            });

            if (resp.ok) {
              // Se respondeu 200 OK, garante que não está marcado como esgotado indevidamente
              const storageKey = getDailyExhaustedModelsKey(apiKey);
              const currentExhausted = getExhaustedModelsForToday(apiKey).filter(
                m => normalizeModelForQuota(m) !== modelId
              );
              safeLocalStorageSet(storageKey, JSON.stringify(currentExhausted));
              recordKeyModelUsage(apiKey, modelId, 2);
            } else if (resp.status === 429) {
              const errJson = await resp.json().catch(() => ({}));
              const errMsg = errJson?.error?.message || '';
              if (/PerDay|daily|quota|exhausted/i.test(errMsg)) {
                markModelExhaustedForToday(modelId, apiKey);
              }
            } else if (resp.status === 404) {
              markModelAsDisabledForKey(modelId, apiKey);
            }
          } catch (_) {}
        }

        delete cachedDiscoveredModelsByKey[kHash];
      }

      updateTokenMonitorUI();
      renderApiKeysQuotaDashboard();
      showToast('✅ Saldo das chaves verificado em tempo real no Google!');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origText || '🔍 Verificar Saldo Real no Google';
      }
    }
  }

  function resetTodayQuotaStats() {
    if (!confirm('Deseja zerar os contadores locais de uso de hoje e limpar bloqueios 429 temporários das chaves?')) return;
    const keys = getSavedApiKeysList();
    for (const k of keys) {
      localStorage.removeItem(getDailyExhaustedModelsKey(k));
      localStorage.removeItem('ubs_disabled_models_' + getKeyShortHash(k));
    }
    localStorage.removeItem(getTodayPerKeyQuotaStorageKey());
    localStorage.removeItem(getTodayKey());
    state.dailyTokensUsed = 0;
    state.dailyConsultationsProcessed = 0;
    updateTokenMonitorUI();
    renderApiKeysQuotaDashboard();
    showToast('🔄 Mostrador de cotas de hoje reiniciado!');
  }

  function openApiKeyModal() {
    const modal = document.getElementById('apiKeyModal');
    const all = getSavedApiKeysList();
    const mainKey = String(localStorage.getItem('ubs_gemini_api_key') || sessionStorage.getItem('ubs_gemini_api_key') || all[0] || '').trim();
    const secondKey = String(localStorage.getItem('ubs_second_api_key') || sessionStorage.getItem('ubs_second_api_key') || all[1] || '').trim();
    const extraKeys = String(localStorage.getItem('ubs_extra_api_keys') || sessionStorage.getItem('ubs_extra_api_keys') || '').trim();
    const isSessionMode = Boolean(
      (sessionStorage.getItem('ubs_gemini_api_key') || sessionStorage.getItem('ubs_second_api_key') || sessionStorage.getItem('ubs_extra_api_keys'))
      && !localStorage.getItem('ubs_gemini_api_key')
      && !localStorage.getItem('ubs_second_api_key')
    );
    document.querySelectorAll('input[name="keyStorageMode"]').forEach(r => {
      r.checked = r.value === (isSessionMode ? 'session' : 'permanent');
    });
    const input = document.getElementById('apiKeyInput');
    const secondInput = document.getElementById('secondApiKeyInput');
    const extraInput = document.getElementById('extraApiKeysInput');
    if (input) input.value = mainKey;
    if (secondInput) secondInput.value = (secondKey && secondKey !== mainKey) ? secondKey : (all[1] || '');
    if (extraInput) {
      const remaining = all.filter(k => k !== mainKey && k !== secondKey);
      extraInput.value = remaining.join('\n') || (extraKeys !== secondKey ? extraKeys : '');
    }
    const sel = document.getElementById('preferredModelSelect');
    if (sel) sel.value = localStorage.getItem('ubs_preferred_model') || 'auto';
    updateWhisperModeUI();
    checkWhisperCapabilitiesUI();
    renderApiKeysQuotaDashboard();
    if (modal) modal.style.display = 'flex';
  }

  function bindUIEvents() {
    document.getElementById('btnStartRec')?.addEventListener('click', startRecording);
    document.getElementById('btnPauseRec')?.addEventListener('click', togglePauseRecording);
    document.getElementById('btnStopRec')?.addEventListener('click', finishRecordingAndQueue);
    document.getElementById('btnCancelRec')?.addEventListener('click', cancelCurrentRecording);
    document.getElementById('btnClearAllSheetTop')?.addEventListener('click', clearAllCurrentSheet);
    document.getElementById('btnClearAllSheetBottom')?.addEventListener('click', clearAllCurrentSheet);
    document.getElementById('patientAgeInput')?.addEventListener('input', refreshLiveExamCalculationsFromInputs);
    document.getElementById('patientAgeInput')?.addEventListener('change', refreshLiveExamCalculationsFromInputs);
    document.getElementById('patientSexSelect')?.addEventListener('change', refreshLiveExamCalculationsFromInputs);
    document.getElementById('btnClearVdDate')?.addEventListener('click', () => {
      const vdDateEl = document.getElementById('vdVisitDateInput');
      if (vdDateEl) vdDateEl.value = '';
    });
    const syncPosteriorToggleToRecording = async () => {
      const { isPosteriorRecord, posteriorDateStr, posteriorTimeStr } = getPosteriorRecordFormState();
      const postDateInput = document.getElementById('posteriorDateInput');
      const postTimeInput = document.getElementById('posteriorTimeInput');
      if (postDateInput) {
        postDateInput.style.display = isPosteriorRecord ? 'inline-block' : 'none';
      }
      if (postTimeInput) {
        postTimeInput.style.display = isPosteriorRecord ? 'inline-block' : 'none';
      }
      if (state.isRecording && state.recordingConsultationId) {
        const existing = await window.ScribeDB.getConsultation(state.recordingConsultationId);
        if (existing) {
          existing.isPosteriorRecord = isPosteriorRecord;
          existing.posteriorDateStr = posteriorDateStr;
          existing.posteriorTimeStr = posteriorTimeStr;
          await window.ScribeDB.saveConsultation(existing);
        }
      }
    };
    document.getElementById('chkPosteriorRecord')?.addEventListener('change', syncPosteriorToggleToRecording);
    document.getElementById('posteriorDateInput')?.addEventListener('change', syncPosteriorToggleToRecording);
    document.getElementById('posteriorTimeInput')?.addEventListener('change', syncPosteriorToggleToRecording);
    document.getElementById('btnStartExternalAudioTranscription')?.addEventListener('click', startStagedExternalAudioTranscription);
    document.getElementById('btnClearExternalAudio')?.addEventListener('click', () => {
      state.pendingAudioFiles = [];
      renderPendingExternalAudioUI();
      showToast('🗑️ Áudio externo removido da folha.');
    });
    document.querySelectorAll('input[name="soapVisitSubtype"]').forEach(radio => {
      radio.addEventListener('change', async () => {
        const chosenHeader = getSelectedSoapSubtypeHeader();
        if (state.isRecording && state.recordingConsultationId) {
          const existing = await window.ScribeDB.getConsultation(state.recordingConsultationId);
          if (existing) {
            existing.soapSubtypeHeader = chosenHeader;
            await window.ScribeDB.saveConsultation(existing);
          }
        }
      });
    });
    document.getElementById('btnChangeTemplateModel')?.addEventListener('click', () => {
      state.templateLocked = false;
      state.selectedTemplateId = 'geral';
      renderTemplateSelector();
    });

    // Navegação entre as 2 Telas ("Novo Atendimento" e "Meu Histórico") e clique em "Prontuário APS" para voltar à primeira página
    document.getElementById('brandHomeBtn')?.addEventListener('click', () => {
      closePatientDetailModal();
      switchMainPage('pageRecord');
      if (!state.isRecording) {
        state.selectedTemplateId = 'geral';
        state.templateLocked = false;
        renderTemplateSelector();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('tabBtnRecord')?.addEventListener('click', () => {
      closePatientDetailModal();
      switchMainPage('pageRecord');
      if (!state.isRecording) {
        state.selectedTemplateId = 'geral';
        state.templateLocked = false;
        renderTemplateSelector();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    document.getElementById('tabBtnHistory')?.addEventListener('click', () => switchMainPage('pageHistory'));

    // Botão [ ✕ ] fixo no cabeçalho da Evolução do Paciente + clique fora do cartão + tecla ESC
    document.getElementById('btnClosePatientModal')?.addEventListener('click', closePatientDetailModal);
    document.getElementById('patientDetailModal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'patientDetailModal') {
        closePatientDetailModal();
      }
    });

    // Atalho discreto de teclado (Alt + R) e Tecla ESC para fechar modais abertos
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const bModal = document.getElementById('bugReportModal');
        if (bModal && bModal.style.display === 'flex') {
          bModal.style.display = 'none';
          return;
        }
        const pModal = document.getElementById('patientDetailModal');
        if (pModal && pModal.style.display === 'flex') {
          closePatientDetailModal();
        }
      }
      if (e.altKey && (e.key === 'r' || e.key === 'R')) {
        e.preventDefault();
        if (state.isRecording) {
          finishRecordingAndQueue();
        } else {
          startRecording();
        }
      }
      if (e.altKey && (e.key === 'p' || e.key === 'P')) {
        if (state.isRecording) {
          e.preventDefault();
          togglePauseRecording();
          showToast(state.isPaused ? '⏸️ Folha em espera (pausado para interrupção)' : '▶️ Atendimento retomado');
        }
      }
    });

    document.getElementById('micSelect')?.addEventListener('change', (e) => {
      state.selectedMicDeviceId = e.target.value;
      safeLocalStorageSet('ubs_selected_mic', state.selectedMicDeviceId);
    });

    // Proteção global contra comportamento padrão do navegador ao arrastar arquivos:
    // No Chrome/Edge/Safari (Windows e Mac), soltar um PDF/arquivo fora ou sobre elementos-filhos
    // da zona de drop faz o navegador navegar e abrir o PDF em uma nova guia!
    // Ouvir dragover/drop em window/document com preventDefault() e capturar os arquivos resolve definitivamente!
    window.addEventListener('dragover', (e) => {
      e.preventDefault();
      e.stopPropagation();
    }, false);

    window.addEventListener('drop', (e) => {
      // Se soltar em qualquer lugar que não foi tratado especificamente, cancela para não abrir nova guia
      e.preventDefault();
      e.stopPropagation();
    }, false);

    const routeDroppedFiles = (filesList) => {
      if (!filesList || filesList.length === 0) return;
      const allFiles = Array.from(filesList);
      const isExam = (f) => {
        const type = (f.type || '').toLowerCase();
        const name = (f.name || '').toLowerCase();
        return type === 'application/pdf' || type.startsWith('image/') || /\.pdf$/i.test(name) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(name);
      };
      const examDocs = allFiles.filter(isExam);
      const audioDocs = allFiles.filter(f => !isExam(f));

      if (examDocs.length > 0) {
        addExamFilesToCurrentSession(examDocs);
      }
      if (audioDocs.length > 0) {
        handleExternalAudioUpload(audioDocs);
      }
    };

    // Anexo Discreto de PDFs / Imagens de Exames (Botão, Drag-and-Drop e Ctrl+V global!)
    document.getElementById('examFilesInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        addExamFilesToCurrentSession(e.target.files);
        e.target.value = '';
      }
    });

    const examDropZone = document.getElementById('examDropZone');
    if (examDropZone) {
      examDropZone.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopPropagation();
        examDropZone.classList.add('drag-active');
      });
      examDropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        examDropZone.classList.add('drag-active');
      });
      examDropZone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        // Só remove se o mouse realmente saiu da caixa de exames
        if (!examDropZone.contains(e.relatedTarget)) {
          examDropZone.classList.remove('drag-active');
        }
      });
      examDropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        examDropZone.classList.remove('drag-active');
        const dt = e.dataTransfer;
        if (dt && dt.files && dt.files.length > 0) {
          routeDroppedFiles(dt.files);
        }
      });
    }

    // Ctrl+V em qualquer lugar da tela para colar print ou PDF de exame discretamente!
    document.addEventListener('paste', (e) => {
      if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
        const files = Array.from(e.clipboardData.files).filter(f =>
          f.type === 'application/pdf' || f.type.startsWith('image/') || /\.pdf$/i.test(f.name)
        );
        if (files.length > 0) {
          e.preventDefault();
          addExamFilesToCurrentSession(files);
        }
      }
    });

    // Upload de Áudio (WhatsApp / iPhone 14 / VD)
    document.getElementById('audioFileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleExternalAudioUpload(e.target.files);
        e.target.value = '';
      }
    });

    // Upload de Áudio Pós-VD / Extra para juntar em uma evolução já existente no Histórico
    document.getElementById('continuationAudioFileInput')?.addEventListener('change', async (e) => {
      const fileList = e.target.files;
      if (!fileList || fileList.length === 0 || !state.activeConsultationId) return;
      const files = Array.from(fileList);
      e.target.value = '';
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c) return;
      if (c.evolutionText && c.evolutionText.trim().length > 20) {
        const prevBackups = Array.isArray(c.evolutionBackups) ? c.evolutionBackups : [];
        c.evolutionBackups = [{ at: Date.now(), text: c.evolutionText }, ...prevBackups].slice(0, 3);
      }
      c.previousEvolutionText = c.evolutionText || c.previousEvolutionText || '';
      c.previousRawTranscript = c.rawTranscript || c.previousRawTranscript || '';
      c.rawTranscript = c.previousRawTranscript || '';
      c._stage1Complete = false;
      c._stage1CompletedSegments = [];
      c._stage1AudioSignature = '';
      await window.ScribeDB.deleteAudioChunksOnly(c.id);
      c.chunkCount = 0;
      c.audioBytes = 0;
      c.audioDeleted = false;
      c.mimeType = normalizeAudioMimeType(files[0], files[0].name);
      c.fileName = files.map(f => f.name).join(' + ');
      c.isMultiFileExternalAudio = files.length > 1;
      c.audioFilesCount = files.length;
      c.status = 'queued';
      c.errorMessage = '';
      c.updatedAt = Date.now();
      await window.ScribeDB.saveConsultation(c);
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const cleanMime = normalizeAudioMimeType(f, f.name);
        await window.ScribeDB.saveAudioChunk(c.id, i, f, cleanMime);
      }
      await refreshQueueSidebar();
      const updated = await window.ScribeDB.getConsultation(c.id);
      await renderActiveConsultationView(updated);
      showToast(`🎙️ Relato pós-VD (${files.length} áudio) enviado! Integrando na evolução de "${c.patientLabel}"...`);
      processQueueInBackground();
    });

    // Botão rápido dentro do campo de VD para gravar o relato pós-VD na UBS e juntar nos áudios da visita
    let vdUbsReportRecorder = null;
    let vdUbsReportStream = null;
    let vdUbsReportChunks = [];
    document.getElementById('btnQuickRecordVdUbsReport')?.addEventListener('click', async () => {
      const btn = document.getElementById('btnQuickRecordVdUbsReport');
      if (vdUbsReportRecorder && vdUbsReportRecorder.state === 'recording') {
        vdUbsReportRecorder.stop();
        return;
      }
      try {
        vdUbsReportStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
        const mime = getSupportedAudioMimeType() || 'audio/webm';
        vdUbsReportChunks = [];
        vdUbsReportRecorder = new MediaRecorder(vdUbsReportStream, { mimeType: mime, audioBitsPerSecond: 32000 });
        vdUbsReportRecorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) vdUbsReportChunks.push(ev.data);
        };
        vdUbsReportRecorder.onstop = () => {
          try { vdUbsReportStream.getTracks().forEach(t => t.stop()); } catch (_) {}
          const blob = new Blob(vdUbsReportChunks, { type: mime });
          if (blob.size > 0) {
            const reportFile = new File([blob], `Relato_UBS_Pos_VD_${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }).replace(':', 'h')}.webm`, { type: mime });
            handleExternalAudioUpload([reportFile]);
          }
          if (btn) {
            btn.textContent = 'Relato pós-VD na UBS';
            btn.style.background = '';
          }
        };
        vdUbsReportRecorder.start(1000);
        if (btn) {
          btn.textContent = 'Finalizar relato pós-VD';
          btn.style.background = 'var(--danger)';
        }
        showToast('Relato pós-VD em andamento — clique novamente no botão para concluir.');
      } catch (err) {
        alert('Não foi possível acessar o microfone: ' + err.message);
      }
    });

    const dropZone = document.getElementById('whatsappDropZone');
    if (dropZone) {
      dropZone.addEventListener('dragenter', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.add('drag-active');
      });
      dropZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        dropZone.classList.add('drag-active');
      });
      dropZone.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!dropZone.contains(e.relatedTarget)) {
          dropZone.classList.remove('drag-active');
        }
      });
      dropZone.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.classList.remove('drag-active');
        const dt = e.dataTransfer;
        if (dt && dt.files && dt.files.length > 0) {
          routeDroppedFiles(dt.files);
        }
      });
    }

    document.getElementById('btnProcessNotesOnly')?.addEventListener('click', handleProcessNotesOrExamsOnly);

    // Transcrição instantânea de exames anexados ou colados nas Anotações Rápidas sem precisar finalizar a gravação
    document.getElementById('btnTranscribeExamsNow')?.addEventListener('click', transcribePendingExamsNow);
    document.getElementById('btnFormatNotesExamNow')?.addEventListener('click', transcribePendingExamsNow);
    document.getElementById('quickNotesInput')?.addEventListener('input', updateQuickNotesExamBadge);
    document.getElementById('quickNotesInput')?.addEventListener('paste', () => {
      setTimeout(updateQuickNotesExamBadge, 20);
    });
    document.getElementById('btnCopyLiveExams')?.addEventListener('click', (ev) => {
      const txt = document.getElementById('liveExamTranscriptionEditor')?.value || '';
      copyToClipboard(txt, '📋 Resultado dos exames copiado!', ev.currentTarget);
    });
    document.getElementById('btnClearLiveExams')?.addEventListener('click', () => {
      const liveBox = document.getElementById('liveExamTranscriptionBox');
      if (liveBox) liveBox.style.display = 'none';
    });
    document.getElementById('liveExamTranscriptionEditor')?.addEventListener('input', (e) => {
      state.preTranscribedExamsText = e.target.value;
    });

    document.getElementById('btnClearPrevEvolution')?.addEventListener('click', () => {
      const prevInput = document.getElementById('previousConsultationInput');
      if (prevInput) prevInput.value = '';
    });

    ['zSex', 'zYears', 'zMonths', 'zDays', 'zBirthGA', 'zWeight', 'zHeight', 'zHC', 'chkIncludeZScoreInEvolution', 'pueriFeedingType', 'pueriFormulaDetails'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updateZScoreLivePreview);
      document.getElementById(id)?.addEventListener('change', updateZScoreLivePreview);
    });

    ['pnDUM', 'pnCycleDays', 'pnUsgDate', 'pnUsgWeeks', 'pnUsgDays'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', updatePrenatalLivePreview);
      document.getElementById(id)?.addEventListener('change', updatePrenatalLivePreview);
    });

    document.getElementById('btnCopyPrenatalCalc')?.addEventListener('click', (ev) => {
      const calc = calculatePrenatalGestationalAge();
      if (!calc) {
        showToast('ℹ️ Preencha a DUM e/ou a Ecografia primeiro para copiar o cálculo.', 'warn');
        return;
      }
      copyToClipboard(calc.previewText, '🤰 Cálculo de IG e DPP copiado!', ev.currentTarget);
    });

    // Busca e Filtros dos Últimos 30 Dias (Nome, Tipo de Atendimento, Data e Status PEC)
    document.getElementById('historySearchInput')?.addEventListener('input', refreshQueueSidebar);
    document.getElementById('historyFilterSelect')?.addEventListener('change', refreshQueueSidebar);
    document.getElementById('historyTemplateFilter')?.addEventListener('change', refreshQueueSidebar);
    document.getElementById('historyDateFilter')?.addEventListener('change', refreshQueueSidebar);
    document.getElementById('btnResetHistoryFilters')?.addEventListener('click', () => {
      const s = document.getElementById('historySearchInput');
      const f = document.getElementById('historyFilterSelect');
      const t = document.getElementById('historyTemplateFilter');
      const d = document.getElementById('historyDateFilter');
      if (s) s.value = '';
      if (f) f.value = 'all';
      if (t) t.value = 'all';
      if (d) d.value = '';
      refreshQueueSidebar();
    });

    // Retomar / Continuar gravando para o mesmo paciente (após já ter parado e transcrito a 1ª parte)
    document.getElementById('btnContinueRecordingPatient')?.addEventListener('click', async () => {
      if (!state.activeConsultationId) return;
      if (state.isRecording) {
        alert('Já existe uma folha de atendimento aberta no momento. Salve ou cancele a atual antes de continuar outra.');
        return;
      }
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c) return;

      // PROTEÇÃO: só permite continuar quando a evolução atual já está pronta; senão o áudio da 1ª parte seria descartado.
      if (c.status !== 'done' || !c.evolutionText || c.evolutionText.trim().length < 60) {
        alert('⚠️ A evolução deste atendimento ainda não terminou de ser gerada (ou deu erro). Para não perder nada do que foi gravado, aguarde chegar a 100% ou clique em "Atualizar" antes de continuar o atendimento.');
        return;
      }

      closePatientDetailModal();
      switchMainPage('pageRecord');

      state.selectedTemplateId = c.templateId || 'geral';
      state.templateLocked = true;
      state.recordingConsultationId = c.id;
      state.isContinuingConsultation = true;

      const patientInput = document.getElementById('patientIdentifier');
      const quickNotesInput = document.getElementById('quickNotesInput');
      const prevConsultInput = document.getElementById('previousConsultationInput');
      if (patientInput) patientInput.value = c.patientLabel || '';
      if (quickNotesInput) quickNotesInput.value = c.quickNotes || '';
      if (prevConsultInput) prevConsultInput.value = c.previousConsultationText || '';

      renderTemplateSelector();
      await startRecording();
      showToast(`➕ Continuando atendimento de: ${c.patientLabel}`);
    });

    // Marcar / Desmarcar como Evoluído no PEC (exclui tudo em 15 dias; o áudio bruto fica disponível por 24h caso precise reprocessar no dia)
    document.getElementById('btnToggleEvolvedPEC')?.addEventListener('click', async () => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (c) {
        c.evolvedInPEC = !c.evolvedInPEC;
        c.evolvedAt = c.evolvedInPEC ? Date.now() : null;
        await window.ScribeDB.saveConsultation(c);
        await renderActiveConsultationView(c);
        await refreshQueueSidebar();
        updateStorageStatsUI();
        showToast(c.evolvedInPEC ? '☑️ Evoluído no PEC (exclusão automática em 15 dias)!' : '📌 Marcado como Pendente de Evoluir no PEC (retido por 30 dias).');
      }
    });

    document.getElementById('mainEvolutionEditor')?.addEventListener('input', async (e) => {
      if (e.target.readOnly) return;
      const val = e.target.value || '';
      if (/^(?:⏳\s*\[\d+%|\[(?:\d+)%\])/.test(val.trim())) return;
      updateVdPendenciesConvertButtonVisibility(val);
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (c) {
        if (c.status === 'uploading' || c.status === 'queued') return;
        c.evolutionText = val;
        await window.ScribeDB.saveConsultation(c);
        flashDiskSaveIndicator('✓ Salvo localmente');
        refreshCopilotContextSummaries('modal', c);
      }
    });

    document.getElementById('btnConvertVdPendenciesToConduct')?.addEventListener('click', convertVdPendenciesToConduct);

    document.getElementById('btnCopyFullEvolution')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const text = document.getElementById('mainEvolutionEditor')?.value || '';
      copyToClipboard(text, '📋 Evolução completa copiada e marcada como Evoluída no PEC!', btn);
      if (state.activeConsultationId) {
        const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
        if (c && !c.evolvedInPEC) {
          c.evolvedInPEC = true;
          c.evolvedAt = Date.now();
          await window.ScribeDB.saveConsultation(c);
          await renderActiveConsultationView(c);
          await refreshQueueSidebar();
          updateStorageStatsUI();
        }
      }
    });

    document.querySelectorAll('.btn-copy-section').forEach(btn => {
      btn.addEventListener('click', async () => {
        const sec = btn.getAttribute('data-sec');
        const fullText = document.getElementById('mainEvolutionEditor')?.value || '';
        const extracted = extractSectionFromText(fullText, sec);
        if (!extracted) {
          showToast(`ℹ️ Nenhum bloco de ${sec.toUpperCase()} presente nesta evolução.`, 'warn');
          return;
        }
        btn.classList.add('btn-was-copied');
        copyToClipboard(extracted, `📋 Bloco ${sec.toUpperCase()} copiado!`, btn);
      });
    });

    // Mudança de modelo diretamente no modal de detalhes do paciente
    document.getElementById('modalChangeConsultationTemplate')?.addEventListener('change', async (e) => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c) return;
      const newTplId = e.target.value;
      const newTpl = state.templates[newTplId] || window.DEFAULT_TEMPLATES[newTplId];
      if (newTpl) {
        c.templateId = newTpl.id;
        c.templateName = newTpl.name;
        c.templateIcon = newTpl.icon;
        const badge = document.getElementById('viewTemplateBadge');
        if (badge) badge.textContent = `${c.templateIcon || '🩺'} ${c.templateName}`;
      }
      const soapWrap = document.getElementById('modalSoapSubtypeWrapper');
      if (soapWrap) {
        soapWrap.style.display = (newTplId === 'geral') ? 'inline-flex' : 'none';
      }
      if (newTplId === 'geral') {
        const soapSelect = document.getElementById('modalChangeSoapSubtype');
        if (soapSelect) c.soapSubtypeHeader = soapSelect.value;
      }
      const interWrap = document.getElementById('modalInterconsultaSubtypeWrapper');
      if (interWrap) {
        interWrap.style.display = (newTplId === 'interconsulta') ? 'inline-flex' : 'none';
      }
      const postWrapTpl = document.getElementById('modalPosteriorToggleWrap');
      if (postWrapTpl) postWrapTpl.style.display = (newTplId === 'visita_domiciliar') ? 'none' : 'inline-flex';
      if (newTplId === 'interconsulta') {
        const interSelect = document.getElementById('modalChangeInterconsultaSubtype');
        if (interSelect) c.soapSubtypeHeader = interSelect.value;
      }
      if (newTplId === 'prenatal') {
        c.patientSex = 'F';
      }
      await window.ScribeDB.saveConsultation(c);
      await refreshQueueSidebar();
      showToast(`📋 Formato alterado para "${newTpl ? newTpl.name : newTplId}". Clique em "Reprocessar no Formato Escolhido" para gerar a nova evolução.`);
    });

    document.getElementById('modalChangeSoapSubtype')?.addEventListener('change', async (e) => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c) return;
      c.soapSubtypeHeader = e.target.value;
      await window.ScribeDB.saveConsultation(c);
      showToast(`Modalidade definida como "${c.soapSubtypeHeader}". Clique em "Reprocessar no Formato Escolhido".`);
    });

    document.getElementById('modalChangeInterconsultaSubtype')?.addEventListener('change', async (e) => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c) return;
      c.soapSubtypeHeader = e.target.value;
      await window.ScribeDB.saveConsultation(c);
      showToast(`Formato definido como "${e.target.value === 'resumida' ? 'Versão Resumida' : 'Versão Completa'}". Clique em "Reprocessar no Formato Escolhido".`);
    });

    // Registro posterior no modal: grava a decisão do médico e aplica/remove a tag + justificativa + horário no título na hora (sem reprocessar)
    const onModalPosteriorChange = async () => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c) return;
      const chk = document.getElementById('modalChkPosteriorRecord');
      const dateEl = document.getElementById('modalPosteriorDateInput');
      const timeEl = document.getElementById('modalPosteriorTimeInput');
      const isOn = Boolean(chk && chk.checked);
      if (dateEl) dateEl.style.display = isOn ? 'inline-block' : 'none';
      if (timeEl) timeEl.style.display = isOn ? 'inline-block' : 'none';
      let dateStr = '';
      const raw = dateEl ? dateEl.value.trim() : '';
      if (isOn && raw) {
        const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        dateStr = m ? `${m[3]}/${m[2]}/${m[1]}` : raw;
      }
      let timeStr = '';
      const rawTime = timeEl ? timeEl.value.trim() : '';
      if (isOn && rawTime) {
        const tm = rawTime.match(/^(\d{1,2}):(\d{2})/);
        timeStr = tm ? `${tm[1].padStart(2, '0')}:${tm[2]}` : rawTime;
      }
      c.isPosteriorRecord = isOn;
      c.posteriorRecordMode = isOn ? 'on' : 'off';
      c.posteriorDateStr = dateStr;
      c.posteriorTimeStr = timeStr;
      const isBusy = c.status === 'uploading' || c.status === 'queued';
      if (!isBusy && c.evolutionText && c.templateId !== 'visita_domiciliar') {
        const updated = applyPosteriorHeaderToEvolution(c.evolutionText, isOn, dateStr, timeStr);
        if (updated !== c.evolutionText) {
          const prevBackups = Array.isArray(c.evolutionBackups) ? c.evolutionBackups : [];
          c.evolutionBackups = [{ at: Date.now(), text: c.evolutionText }, ...prevBackups].slice(0, 3);
          c.evolutionText = updated;
          const editor = document.getElementById('mainEvolutionEditor');
          if (editor && !editor.readOnly) editor.value = updated;
        }
      }
      await window.ScribeDB.saveConsultation(c);
      await refreshQueueSidebar();
      const labelWhen = [dateStr, timeStr ? `às ${timeStr}` : ''].filter(Boolean).join(' ');
      showToast(isOn
        ? `Registro posterior aplicado${labelWhen ? ` (${labelWhen})` : ''}.`
        : 'Registro posterior removido deste atendimento.');
    };
    document.getElementById('modalChkPosteriorRecord')?.addEventListener('change', onModalPosteriorChange);
    document.getElementById('modalPosteriorDateInput')?.addEventListener('change', onModalPosteriorChange);
    document.getElementById('modalPosteriorTimeInput')?.addEventListener('change', onModalPosteriorChange);

    document.getElementById('btnRestorePrevVersion')?.addEventListener('click', async () => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (!c || !Array.isArray(c.evolutionBackups) || c.evolutionBackups.length === 0) return;
      if (!confirm('Restaurar a versão anterior da evolução? A versão atual será guardada e você poderá voltar a ela.')) return;
      const [prev, ...rest] = c.evolutionBackups;
      c.evolutionBackups = [{ at: Date.now(), text: c.evolutionText || '' }, ...rest].filter(b => b.text && b.text.trim()).slice(0, 3);
      c.evolutionText = prev.text;
      c.status = 'done';
      c.errorMessage = '';
      await window.ScribeDB.saveConsultation(c);
      await renderActiveConsultationView(c);
      await refreshQueueSidebar();
      showToast('↩️ Versão anterior da evolução restaurada!');
    });

    const triggerReprocessCurrent = async () => {
      if (!state.activeConsultationId) return;
      const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
      if (c) {
        invalidateConsultationRunToken(c.id);
        if (activeProcessingConsultId === c.id) {
          await cancelConsultationProcessing(c.id, { forReprocess: true });
        }
        const modalPrevEl = document.getElementById('modalPrevConsultationEditor');
        const nextPrevConsultationText = modalPrevEl ? modalPrevEl.value.trim() : c.previousConsultationText;
        const tplSelect = document.getElementById('modalChangeConsultationTemplate');
        const soapSelect = document.getElementById('modalChangeSoapSubtype');
        const interSelect = document.getElementById('modalChangeInterconsultaSubtype');
        let nextTemplateId = c.templateId;
        let nextTemplateName = c.templateName;
        let nextTemplateIcon = c.templateIcon;
        if (tplSelect && tplSelect.value) {
          const chosenTpl = state.templates[tplSelect.value] || window.DEFAULT_TEMPLATES[tplSelect.value];
          if (chosenTpl) {
            nextTemplateId = chosenTpl.id;
            nextTemplateName = chosenTpl.name;
            nextTemplateIcon = chosenTpl.icon;
          }
        }
        let nextSoapSubtypeHeader = c.soapSubtypeHeader;
        if (nextTemplateId === 'geral' && soapSelect) {
          nextSoapSubtypeHeader = soapSelect.value;
        } else if (nextTemplateId === 'interconsulta') {
          nextSoapSubtypeHeader = interSelect ? interSelect.value : 'completa';
        }
        // Verifica no IndexedDB se REALMENTE existem blocos de áudio gravados neste computador!
        const validLocalAudio = await getValidLocalAudioChunks(c);
        const hasRealLocalAudio = validLocalAudio.length > 0;
        const hasAnyAudioSource = Boolean(hasRealLocalAudio || c.remoteFileUri);
        const hasSavedTranscriptOrNotes = Boolean(
          (c.rawTranscript && c.rawTranscript.trim().length >= 15)
          || (c.quickNotes && c.quickNotes.trim().length >= 5)
          || (c.preTranscribedExamsText && c.preTranscribedExamsText.trim().length >= 5)
          || (c.examFileCount > 0)
        );
        if (!hasAnyAudioSource && !hasSavedTranscriptOrNotes) {
          await saveConsultationFields(c.id, (cur) => {
            if (!hasRealLocalAudio && cur.chunkCount > 0) {
              cur.chunkCount = 0;
              cur.audioBytes = 0;
              cur.audioDeleted = true;
            }
            cur.previousConsultationText = nextPrevConsultationText;
            cur.templateId = nextTemplateId;
            cur.templateName = nextTemplateName;
            cur.templateIcon = nextTemplateIcon;
            cur.soapSubtypeHeader = nextSoapSubtypeHeader;
          }, c);
          showToast('⚠️ Este atendimento foi importado sem o áudio original e sem transcrição literal — não é possível reprocessar sem o áudio.');
          return;
        }
        const stage1AlreadyComplete = isStage1TranscriptComplete(c);
        const wasErrorRetryWithCheckpoint = c.status === 'error'
          && ((Array.isArray(c._stage1CompletedSegments) && c._stage1CompletedSegments.some(Boolean))
            || (Array.isArray(c._stage1SegmentStates) && c._stage1SegmentStates.some(s => s && (s.status === 'ok' || s.status === 'silence'))));
        const patched = await saveConsultationFields(c.id, (cur) => {
          if (!hasRealLocalAudio && cur.chunkCount > 0) {
            cur.chunkCount = 0;
            cur.audioBytes = 0;
            cur.audioDeleted = true;
          }
          cur.previousConsultationText = nextPrevConsultationText;
          cur.templateId = nextTemplateId;
          cur.templateName = nextTemplateName;
          cur.templateIcon = nextTemplateIcon;
          cur.soapSubtypeHeader = nextSoapSubtypeHeader;
          if (cur.evolutionText && cur.evolutionText.trim().length > 20) {
            const prevBackups = Array.isArray(cur.evolutionBackups) ? cur.evolutionBackups : [];
            cur.evolutionBackups = [{ at: Date.now(), text: cur.evolutionText }, ...prevBackups].slice(0, 3);
          }
          cur._preReprocessSnapshot = {
            rawTranscript: cur.rawTranscript || '',
            evolutionText: cur.evolutionText || '',
            previousEvolutionText: cur.previousEvolutionText || ''
          };
          cur.status = 'queued';
          cur.errorMessage = '';
          if (stage1AlreadyComplete) {
            cur._stage1Complete = true;
            const prevAnchor = computeTranscriptAnchorHash(cur.previousRawTranscript || '');
            const rawAnchor = computeTranscriptAnchorHash(cur.rawTranscript || '');
            if (cur.previousRawTranscript && cur.previousRawTranscript.length >= 50
              && ((prevAnchor && rawAnchor && prevAnchor === rawAnchor) || (prevAnchor && Array.isArray(cur._appendedSegmentIds) && cur._appendedSegmentIds.includes(prevAnchor)))) {
              cur.previousEvolutionText = '';
            }
          } else if (hasAnyAudioSource) {
            if (cur.previousRawTranscript && cur.previousRawTranscript.length >= 50) {
              cur.previousEvolutionText = '';
            }
            if (!wasErrorRetryWithCheckpoint) {
              cur.rawTranscript = cur.previousRawTranscript || '';
              cur._stage1Complete = false;
              cur._stage1CompletedSegments = [];
              cur._stage1SegmentStates = [];
              cur._stage1AudioSignature = '';
            }
          }
          cur.updatedAt = Date.now();
        }, c);
        const latestC = patched || c;
        await refreshQueueSidebar();
        await renderActiveConsultationView(latestC);
        processQueueInBackground();
        showToast(stage1AlreadyComplete
          ? `🔄 Reorganizando "${latestC.patientLabel}" em ${latestC.templateName || 'Consulta Geral (SOAP)'} pela transcrição já salva...`
          : (hasAnyAudioSource
            ? `🔄 Transcrevendo áudio de "${latestC.patientLabel}" em ${latestC.templateName || 'Consulta Geral (SOAP)'}...`
            : `🔄 Reorganizando "${latestC.patientLabel}" a partir da transcrição salva...`));
      }
    };
    triggerReprocessCurrentRef = triggerReprocessCurrent;

    document.getElementById('btnReprocessWithNewTemplate')?.addEventListener('click', triggerReprocessCurrent);
    document.getElementById('btnReprocessConsultation')?.addEventListener('click', triggerReprocessCurrent);
    document.getElementById('btnApplyPrevAndReprocess')?.addEventListener('click', triggerReprocessCurrent);

    let modalPrevSaveTimer = null;
    document.getElementById('modalPrevConsultationEditor')?.addEventListener('input', (e) => {
      const val = e.target.value || '';
      const trimmedLen = val.trim().length;
      const sumEl = document.getElementById('modalPrevConsultationSummary');
      if (sumEl) {
        sumEl.textContent = trimmedLen > 0
          ? `Evolução anterior vinculada (${trimmedLen} caracteres — usada ao Atualizar)`
          : 'Evolução anterior vinculada (nenhuma colada — clique para colar e Atualizar)';
      }
      const activeId = state.activeConsultationId;
      if (!activeId) return;
      clearTimeout(modalPrevSaveTimer);
      modalPrevSaveTimer = setTimeout(async () => {
        await saveConsultationFields(activeId, (target) => {
          target.previousConsultationText = val.trim();
          target.updatedAt = Date.now();
        });
      }, 350);
    });
    document.getElementById('btnCancelLiveProcessing')?.addEventListener('click', () => {
      cancelConsultationProcessing(activeProcessingConsultId || state.activeProcessingProgress?.consultId || state.activeConsultationId);
    });
    document.getElementById('btnCancelModalProcessing')?.addEventListener('click', () => {
      cancelConsultationProcessing(state.activeConsultationId || activeProcessingConsultId);
    });

    // Retranscreve a gravação bruta do zero na nuvem (reutilizável tanto pelo modal da consulta quanto pelo Gerenciador de Gravações Salvas)
    async function retranscribeConsultationAudioById(consultId, { openModal = false } = {}) {
      if (!consultId) return;
      const c = await window.ScribeDB.getConsultation(consultId);
      if (!c) return;
      invalidateConsultationRunToken(c.id);
      if (activeProcessingConsultId === c.id) {
        await cancelConsultationProcessing(c.id, { forReprocess: true });
      }
      const validLocalChunksBtn = await getValidLocalAudioChunks(c);
      const hasRealLocalAudio = validLocalChunksBtn.length > 0;
      const hasRawAudioSaved = Boolean(hasRealLocalAudio || c.remoteFileUri);
      if (!hasRawAudioSaved) {
        const patchedMissing = await saveConsultationFields(c.id, (cur) => {
          cur.chunkCount = 0;
          cur.audioBytes = 0;
          cur.audioDeleted = true;
          cur.updatedAt = Date.now();
        }, c);
        if (state.activeConsultationId === c.id) {
          await renderActiveConsultationView(patchedMissing || c);
        }
        showToast('⚠️ O áudio original deste atendimento não está salvo neste computador (foi importado sem gravação ou já expirou).');
        return;
      }
      const patched = await saveConsultationFields(c.id, (cur) => {
        if (cur.evolutionText && cur.evolutionText.trim().length > 20) {
          const prevBackups = Array.isArray(cur.evolutionBackups) ? cur.evolutionBackups : [];
          cur.evolutionBackups = [{ at: Date.now(), text: cur.evolutionText }, ...prevBackups].slice(0, 3);
        }
        cur._preReprocessSnapshot = {
          rawTranscript: cur.rawTranscript || '',
          evolutionText: cur.evolutionText || '',
          previousEvolutionText: cur.previousEvolutionText || ''
        };
        cur.forceCloudAudioTranscription = true;
        cur.status = 'queued';
        cur.errorMessage = '';
        cur._stage1Complete = false;
        cur._stage1CompletedSegments = [];
        cur._stage1SegmentStates = [];
        cur._stage1AudioSignature = '';
        cur._diagTelemetry = null;
        if (cur.previousRawTranscript && cur.previousRawTranscript.length >= 50) {
          cur.previousEvolutionText = '';
        }
        cur.rawTranscript = cur.previousRawTranscript || '';
        cur.updatedAt = Date.now();
      }, c);
      const latestC = patched || c;
      if (openModal) {
        state.activeConsultationId = latestC.id;
      }
      await refreshQueueSidebar();
      if (openModal || state.activeConsultationId === latestC.id) {
        await renderActiveConsultationView(latestC);
      }
      processQueueInBackground();
      showToast(`☁️ Retranscrevendo gravação de "${latestC.patientLabel}" do zero na nuvem...`);
    }
    retranscribeConsultationAudioByIdRef = retranscribeConsultationAudioById;

    // Botão 1-clique: "Retranscrever áudio" no modal da consulta
    document.getElementById('btnRetranscribeWithGemini')?.addEventListener('click', () => {
      retranscribeConsultationAudioById(state.activeConsultationId, { openModal: false });
    });

    // Botão rápido da barra superior cicla os 3 modos neste computador: ☁️ Gemini → 🔄 Auto → 🎙️ Whisper
    const describeAudioModeToast = (mode) => {
      const profLabel = formatWhisperProfileLabel(getLocalWhisperProfile());
      const hasStrong = Boolean(whisperCachedCaps && whisperCachedCaps.isStrongGpu);
      if (mode === 'auto') {
        return hasStrong
          ? `🔄 Modo Automático Inteligente ATIVADO: usa Gemini e alterna sozinho p/ ${profLabel} se der 503, cota cheia ou consulta >50 min!`
          : '🔄 Modo Auto ativado (neste PC sem GPU forte ele manterá o ☁️ Gemini na nuvem para não travar o computador!).';
      }
      if (mode === 'whisper') {
        return hasStrong
          ? `🎙️ Sempre Whisper Local (${profLabel}) ATIVADO: economiza ~85% da cota e cai p/ Gemini se falhar.`
          : '⚠️ Whisper Local em PC sem GPU forte — use Whisper Base p/ áudios curtos ou prefira ☁️ Gemini (consultas longas vão p/ Gemini automaticamente)!';
      }
      return '☁️ Somente Gemini (Nuvem) ativado neste computador.';
    };

    document.getElementById('btnToggleWhisperMode')?.addEventListener('click', () => {
      const cur = getAudioEngineMode();
      const nextMode = cur === 'cloud' ? 'auto' : (cur === 'auto' ? 'whisper' : 'cloud');
      setAudioEngineMode(nextMode);
      showToast(describeAudioModeToast(nextMode));
    });

    document.getElementById('audioEngineModeSelect')?.addEventListener('change', (e) => {
      const nextMode = e.target.value;
      setAudioEngineMode(nextMode);
      showToast(describeAudioModeToast(nextMode));
    });

    document.getElementById('whisperProfileSelect')?.addEventListener('change', (e) => {
      setLocalWhisperProfile(e.target.value);
      showToast(`🎙️ Modelo Whisper selecionado: ${formatWhisperProfileLabel(e.target.value)}`);
    });

    document.getElementById('btnPreloadWhisper')?.addEventListener('click', preloadLocalWhisperModel);
    document.getElementById('btnCancelWhisperDownload')?.addEventListener('click', cancelLocalWhisperDownload);
    document.getElementById('btnUnloadWhisper')?.addEventListener('click', async () => {
      await unloadWhisperWorker();
      showToast('🧹 Whisper descarregado da memória RAM (o cache salvo no navegador foi mantido).');
    });

    document.getElementById('btnDeleteConsultation')?.addEventListener('click', async () => {
      if (!state.activeConsultationId) return;
      if (!confirm('Deseja excluir este registro do disco?')) return;
      await window.ScribeDB.deleteConsultation(state.activeConsultationId);
      state.activeConsultationId = null;
      await refreshQueueSidebar();
      await renderActiveConsultationView(null);
      updateStorageStatsUI();
    });

    document.getElementById('referralSpecialtySelect')?.addEventListener('change', () => {
      const customSpec = document.getElementById('referralCustomSpecialty');
      if (customSpec) customSpec.value = '';
    });

    document.getElementById('btnGenerateReferral')?.addEventListener('click', generateStateReferral);
    document.getElementById('btnImproveReferral')?.addEventListener('click', improveCurrentReferral);

    document.getElementById('btnToggleLiveReferralDrawer')?.addEventListener('click', () => {
      const body = document.getElementById('liveReferralDrawerBody');
      const btn = document.getElementById('liveReferralDrawerToggleBtn');
      if (!body) return;
      const isHidden = body.style.display === 'none' || !body.style.display;
      body.style.display = isHidden ? 'block' : 'none';
      if (btn) btn.textContent = isHidden ? '▲ Minimizar Encaminhamento' : '▼ Abrir Encaminhamento';
    });
    document.getElementById('liveReferralSpecialtySelect')?.addEventListener('change', () => {
      const customSpec = document.getElementById('liveReferralCustomSpecialty');
      if (customSpec) customSpec.value = '';
    });
    document.getElementById('btnGenerateLiveReferralNow')?.addEventListener('click', generateLiveReferralDuringConsultation);
    document.getElementById('btnCopyLiveJustificationOnly')?.addEventListener('click', (ev) => {
      const fullText = document.getElementById('liveReferralResultEditor')?.value || '';
      const justMatch = fullText.match(/JUSTIFICATIVA CLÍNICA PARA A? REGULAÇÃO:\s*\n+([\s\S]+?)(?=\n+(?:ENQUADRAMENTO|⚠️\s*PENDÊNCIAS)|$)/i);
      const textToCopy = (justMatch && justMatch[1].trim()) ? justMatch[1].trim() : fullText;
      copyToClipboard(textToCopy, '📋 Justificativa clínica copiada para o GERCON/SISREG!', ev.currentTarget);
    });
    document.getElementById('btnCopyLiveReferralAll')?.addEventListener('click', (ev) => {
      const text = document.getElementById('liveReferralResultEditor')?.value || '';
      copyToClipboard(text, '🏛️ Encaminhamento completo copiado!', ev.currentTarget);
    });
    document.getElementById('btnCopyJustificationOnly')?.addEventListener('click', (ev) => {
      const fullText = document.getElementById('referralResultEditor')?.value || '';
      // Extrai apenas o bloco da justificativa clínica pronta para o GERCON/SISREG
      const justMatch = fullText.match(/JUSTIFICATIVA CLÍNICA PARA A? REGULAÇÃO:\s*\n+([\s\S]+?)(?=\n+(?:ENQUADRAMENTO|⚠️\s*PENDÊNCIAS)|$)/i);
      const textToCopy = (justMatch && justMatch[1].trim()) ? justMatch[1].trim() : fullText;
      copyToClipboard(textToCopy, '📋 Justificativa clínica copiada para o GERCON/SISREG!', ev.currentTarget);
    });

    document.getElementById('btnCopyReferral')?.addEventListener('click', (ev) => {
      const text = document.getElementById('referralResultEditor')?.value || '';
      copyToClipboard(text, '🏛️ Encaminhamento completo com Enquadramento e Pendências copiado!', ev.currentTarget);
    });
    document.getElementById('btnToggleReferralDrawer')?.addEventListener('click', () => {
      toggleReferralDrawer();
    });
    document.getElementById('btnCloseActiveReferralView')?.addEventListener('click', async () => {
      state.activeReferralId = null;
      const outBox = document.getElementById('referralOutputContainer');
      if (outBox) outBox.style.display = 'none';
      if (state.activeConsultationId) {
        const c = await window.ScribeDB.getConsultation(state.activeConsultationId);
        if (c) renderSavedReferralsForConsultation(c);
      }
    });

    // Modal de Sincronização entre Computadores / Evoluir de Casa (PIN Fixo Pessoal)
    const openCloudSync = () => {
      const chk = document.getElementById('chkAutoCloudSync');
      if (chk) chk.checked = state.autoCloudSync;
      const pinInput = document.getElementById('syncFixedPinInput');
      if (pinInput) pinInput.value = getSavedSyncPin();
      const modal = document.getElementById('cloudSyncModal');
      if (modal) modal.style.display = 'flex';
    };
    document.getElementById('btnOpenCloudSyncModal')?.addEventListener('click', openCloudSync);
    document.getElementById('btnHistoryCloudSync')?.addEventListener('click', openCloudSync);
    document.getElementById('btnCloseCloudSyncModal')?.addEventListener('click', () => {
      const modal = document.getElementById('cloudSyncModal');
      if (modal) modal.style.display = 'none';
    });
    document.getElementById('chkAutoCloudSync')?.addEventListener('change', (e) => {
      state.autoCloudSync = Boolean(e.target.checked);
      safeLocalStorageSet('ubs_auto_cloud_sync', String(state.autoCloudSync));
    });
    document.getElementById('btnSaveSyncFixedPin')?.addEventListener('click', () => {
      const pinInput = document.getElementById('syncFixedPinInput');
      const pin = (pinInput?.value || '').trim();
      if (!pin) {
        showToast('⚠️ Digite seu PIN fixo pessoal antes de salvar.');
        return;
      }
      setSavedSyncPin(pin);
      state.autoCloudSync = true;
      safeLocalStorageSet('ubs_auto_cloud_sync', 'true');
      const chk = document.getElementById('chkAutoCloudSync');
      if (chk) chk.checked = true;
      showToast('💾 PIN salvo! Sincronizando com a nuvem...');
      pushConsultationsToCloud(false).catch(() => {});
    });
    document.getElementById('syncFixedPinInput')?.addEventListener('change', (e) => {
      setSavedSyncPin(e.target.value);
    });
    document.getElementById('btnPushCloudSync')?.addEventListener('click', () => pushConsultationsToCloud(false));
    document.getElementById('btnPullCloudSync')?.addEventListener('click', pullConsultationsFromCloud);
    document.getElementById('btnExportPlantaoFile')?.addEventListener('click', exportPlantaoToFile);
    document.getElementById('importPlantaoFileInput')?.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) {
        importPlantaoFromFile(e.target.files[0]);
        e.target.value = '';
      }
    });

    document.getElementById('btnOpenApiKeyModal')?.addEventListener('click', openApiKeyModal);
    document.getElementById('btnOpenQuotaMonitor')?.addEventListener('click', openApiKeyModal);
    document.getElementById('btnProbeKeysQuota')?.addEventListener('click', probeAllKeysLiveQuota);
    document.getElementById('btnTestApiKeysValidity')?.addEventListener('click', testSavedApiKeysValidity);
    document.getElementById('btnResetTodayQuotaStats')?.addEventListener('click', resetTodayQuotaStats);
    document.getElementById('btnCloseApiKeyModal')?.addEventListener('click', () => {
      const modal = document.getElementById('apiKeyModal');
      if (modal) modal.style.display = 'none';
    });

    let lastApiKeySaveTs = 0;
    const cleanKeyStr = (val) => String(val || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const persistKeysFromInputsNow = (options = {}) => {
      const explicitSave = Boolean(options.explicitSave);
      const changedInputId = options.changedInputId || '';
      const mainKey = cleanKeyStr(document.getElementById('apiKeyInput')?.value);
      const secondKey = cleanKeyStr(document.getElementById('secondApiKeyInput')?.value);
      const extraKeysRaw = cleanKeyStr(document.getElementById('extraApiKeysInput')?.value);
      const combinedExtras = [secondKey, extraKeysRaw].filter(Boolean).join('\n');
      const mode = document.querySelector('input[name="keyStorageMode"]:checked')?.value || 'permanent';
      const allowClearSecondary = explicitSave || changedInputId === 'secondApiKeyInput' || changedInputId === 'extraApiKeysInput';

      if (mode === 'session') {
        if (mainKey) sessionStorage.setItem('ubs_gemini_api_key', mainKey);
        else if (explicitSave || changedInputId === 'apiKeyInput') sessionStorage.removeItem('ubs_gemini_api_key');
        if (secondKey) sessionStorage.setItem('ubs_second_api_key', secondKey);
        else if (allowClearSecondary) sessionStorage.removeItem('ubs_second_api_key');
        if (combinedExtras) sessionStorage.setItem('ubs_extra_api_keys', combinedExtras);
        else if (allowClearSecondary) sessionStorage.removeItem('ubs_extra_api_keys');
        localStorage.removeItem('ubs_gemini_api_key');
        if (allowClearSecondary || secondKey) localStorage.removeItem('ubs_second_api_key');
        if (allowClearSecondary || combinedExtras) localStorage.removeItem('ubs_extra_api_keys');
      } else {
        if (mainKey) localStorage.setItem('ubs_gemini_api_key', mainKey);
        else if (explicitSave || changedInputId === 'apiKeyInput') localStorage.removeItem('ubs_gemini_api_key');
        if (secondKey) localStorage.setItem('ubs_second_api_key', secondKey);
        else if (allowClearSecondary) localStorage.removeItem('ubs_second_api_key');
        if (combinedExtras) localStorage.setItem('ubs_extra_api_keys', combinedExtras);
        else if (allowClearSecondary) localStorage.removeItem('ubs_extra_api_keys');
        sessionStorage.removeItem('ubs_gemini_api_key');
        if (allowClearSecondary || secondKey) sessionStorage.removeItem('ubs_second_api_key');
        if (allowClearSecondary || combinedExtras) sessionStorage.removeItem('ubs_extra_api_keys');
      }
      return { mainKey, secondKey, combinedExtras };
    };

    const saveApiKeyHandler = async (e) => {
      if (e && e.preventDefault) e.preventDefault();
      const nowTs = Date.now();
      if (nowTs - lastApiKeySaveTs < 300) return;
      lastApiKeySaveTs = nowTs;

      const { mainKey, secondKey } = persistKeysFromInputsNow({ explicitSave: true });

      // Salva no Gerenciador de Senhas do Google Chrome sem travar o fechamento do modal
      try {
        if (mainKey && window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
          const cred = new window.PasswordCredential({
            id: 'Chave API Gemini - Prontuário APS',
            name: 'Chave API Gemini - Prontuário APS',
            password: mainKey
          });
          Promise.resolve(navigator.credentials.store(cred)).catch(() => {});
        }
      } catch (_) {}

      updateApiKeyStatusBadge();
      updateTokenMonitorUI();
      renderApiKeysQuotaDashboard();
      const prefModel = document.getElementById('preferredModelSelect')?.value || 'auto';
      localStorage.setItem('ubs_preferred_model', prefModel);
      const savedKeysList = getSavedApiKeysList();
      for (const k of savedKeysList) {
        if (prefModel !== 'auto') {
          rememberWorkingModelForKey(prefModel, k);
        }
        delete cachedDiscoveredModelsByKey[getKeyShortHash(k)];
      }

      const apiModalEl = document.getElementById('apiKeyModal');
      if (apiModalEl) apiModalEl.style.display = 'none';
      if (secondKey && mainKey && secondKey === mainKey) {
        showToast('⚠️ A Chave #2 colada é idêntica à Chave #1 — insira uma chave de outra conta/projeto Google para multiplicar a cota!');
      } else {
        showToast(savedKeysList.length > 1
          ? `🔒 ${savedKeysList.length} Chaves API salvas com rotação automática!`
          : '🔒 Credencial salva com sucesso!');
      }
      retryAllPendingConsultations();
      processQueueInBackground();
    };

    document.getElementById('preferredModelSelect')?.addEventListener('change', (e) => {
      const chosen = e.target.value;
      localStorage.setItem('ubs_preferred_model', chosen);
      const savedKeysList = getSavedApiKeysList();
      for (const k of savedKeysList) {
        if (chosen !== 'auto') {
          rememberWorkingModelForKey(chosen, k);
          delete cachedDiscoveredModelsByKey[getKeyShortHash(k)];
        }
      }
      updateTokenMonitorUI();
      renderApiKeysQuotaDashboard();
      showToast(`⚡ Modelo preferido alterado para: ${formatModelName(chosen)}`);
    });

    ['apiKeyInput', 'secondApiKeyInput', 'extraApiKeysInput'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const syncHandler = () => {
        const isModalOpen = Boolean(document.getElementById('apiKeyModal')?.style?.display === 'flex');
        if (!isModalOpen) return;
        persistKeysFromInputsNow({ changedInputId: id });
        updateApiKeyStatusBadge();
        updateTokenMonitorUI();
        renderApiKeysQuotaDashboard();
      };
      el.addEventListener('input', syncHandler);
      el.addEventListener('change', syncHandler);
    });

    document.getElementById('apiKeyForm')?.addEventListener('submit', saveApiKeyHandler);
    document.getElementById('btnSaveApiKey')?.addEventListener('click', saveApiKeyHandler);

    document.getElementById('btnRetryAllPending')?.addEventListener('click', retryAllPendingConsultations);

    document.getElementById('btnOpenTemplatesModal')?.addEventListener('click', openTemplateEditorModal);
    document.getElementById('btnCloseTemplatesModal')?.addEventListener('click', () => {
      const tModal = document.getElementById('templatesModal');
      if (tModal) tModal.style.display = 'none';
    });
    document.getElementById('tplEditorSelect')?.addEventListener('change', (e) => {
      const tpl = state.templates[e.target.value];
      const tplTa = document.getElementById('tplEditorTextarea');
      if (tpl && tplTa) tplTa.value = tpl.templateText;
    });
    document.getElementById('btnSaveTemplateEdit')?.addEventListener('click', () => {
      const selEl = document.getElementById('tplEditorSelect');
      const taEl = document.getElementById('tplEditorTextarea');
      const id = selEl ? selEl.value : '';
      if (id && state.templates[id] && taEl) {
        state.templates[id].templateText = taEl.value;
        state.templates[id].isCustomEdited = true;
        saveTemplatesToLocal();
        showToast('✅ Modelo atualizado!');
        const tModal = document.getElementById('templatesModal');
        if (tModal) tModal.style.display = 'none';
      }
    });
    document.getElementById('btnResetTemplatesDefault')?.addEventListener('click', () => {
      if (confirm('Restaurar todos os 9 modelos para o texto original padrão?')) {
        localStorage.removeItem('ubs_custom_templates_v10');
        localStorage.removeItem('ubs_custom_templates_v11');
        localStorage.removeItem('ubs_custom_templates_v12');
        loadCustomOrDefaultTemplates();
        openTemplateEditorModal();
        showToast('🔄 Modelos originais restaurados!');
      }
    });

    // Proteção contra fechamento acidental da aba enquanto uma folha de atendimento estiver aberta
    window.addEventListener('beforeunload', (e) => {
      if (state.isRecording) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    document.getElementById('btnSelectDiskFolder')?.addEventListener('click', async () => {
      try {
        const folderName = await window.ScribeDB.selectPhysicalFolder();
        const btnSel = document.getElementById('btnSelectDiskFolder');
        if (btnSel) btnSel.textContent = `📁 Pasta: ${folderName}`;
        showToast(`📁 Backup ativado na pasta "${folderName}"!`);
      } catch (err) {
        if (err.name !== 'AbortError') alert(err.message);
      }
    });

    document.getElementById('btnClearOldAudios')?.addEventListener('click', async () => {
      if (!confirm('Deseja limpar todos os registros salvos neste navegador?')) return;
      await window.ScribeDB.clearAllData();
      state.activeConsultationId = null;
      await refreshQueueSidebar();
      await renderActiveConsultationView(null);
      updateStorageStatsUI();
      showToast('🧹 Registros locais limpos!');
    });

    // Gerenciador de Gravações Salvas neste Computador
    let savedModalAudioUrls = [];
    const revokeSavedModalAudioUrls = () => {
      for (const u of savedModalAudioUrls) {
        try { URL.revokeObjectURL(u); } catch (_) {}
      }
      savedModalAudioUrls = [];
    };

    const closeSavedRecordingsModal = () => {
      revokeSavedModalAudioUrls();
      const modal = document.getElementById('savedRecordingsModal');
      if (modal) modal.style.display = 'none';
    };

    async function renderSavedRecordingsModalList() {
      revokeSavedModalAudioUrls();
      const summaryEl = document.getElementById('savedRecordingsSummary');
      const listEl = document.getElementById('savedRecordingsList');
      if (!listEl || !summaryEl) return;

      const all = await window.ScribeDB.getAllConsultations();
      const audioMap = (window.ScribeDB.getSavedAudioSummaryByConsultation)
        ? await window.ScribeDB.getSavedAudioSummaryByConsultation()
        : {};
      const itemsWithAudio = all.filter(c => Boolean(audioMap[c.id]));

      let totalBytes = 0;
      for (const c of itemsWithAudio) {
        totalBytes += audioMap[c.id].totalBytes || 0;
      }
      const totalMB = (totalBytes / (1024 * 1024)).toFixed(1);

      summaryEl.innerHTML = itemsWithAudio.length > 0
        ? `<strong>${itemsWithAudio.length} gravação(ões) salva(s) neste computador</strong> · Total ocupado: <strong>${totalMB} MB</strong>. Clique em <em>Ouvir</em>, <em>Retranscrever</em> ou <em>Baixar</em> conforme necessário (consultas já evoluídas são limpas do áudio após 24h; não evoluídas permanecem por 7 dias).`
        : 'Nenhuma gravação de áudio está salva neste navegador no momento.';

      if (itemsWithAudio.length === 0) {
        listEl.innerHTML = `
          <div style="text-align:center; padding: 28px 16px; color: var(--text-muted); font-size: 0.9rem;">
            Nenhuma gravação local encontrada. Atendimentos importados via nuvem não trazem áudio; para transferir gravações entre PCs, use <strong>Baixar arquivo (.ubs)</strong>.
          </div>
        `;
        return;
      }

      listEl.innerHTML = '';
      for (const c of itemsWithAudio) {
        const info = audioMap[c.id];
        const sizeMB = (info.totalBytes / (1024 * 1024)).toFixed(2);
        const dt = new Date(c.createdAt || Date.now());
        const dtStr = `${dt.toLocaleDateString('pt-BR')} ${dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
        const durSec = Math.max(0, Math.round(c.durationSeconds || 0));
        const durStr = `${String(Math.floor(durSec / 60)).padStart(2, '0')}:${String(durSec % 60).padStart(2, '0')}`;
        const pecBadge = c.evolvedInPEC
          ? '<span class="q-status st-done">✓ No PEC</span>'
          : '<span class="q-status st-pending-pec">Falta evoluir</span>';

        const card = document.createElement('div');
        card.className = 'saved-rec-item';
        card.innerHTML = `
          <div class="saved-rec-item-top">
            <div>
              <strong>${escapeHtml(c.patientLabel || 'Atendimento')}</strong>
              <div class="saved-rec-meta">
                <span>${escapeHtml(c.templateName || 'SOAP')}</span>
                <span>·</span>
                <span>${dtStr}</span>
                <span>·</span>
                <span>Duração ${durStr}</span>
                <span>·</span>
                <span>${sizeMB} MB (${info.chunkCount} parte${info.chunkCount > 1 ? 's' : ''})</span>
                ${pecBadge}
              </div>
            </div>
            <div class="saved-rec-actions">
              <button type="button" class="btn btn-secondary btn-sm btn-rec-listen">Ouvir</button>
              <button type="button" class="btn btn-secondary btn-sm btn-rec-open">Abrir</button>
              <button type="button" class="btn btn-primary btn-sm btn-rec-retranscribe">Retranscrever</button>
              <button type="button" class="btn btn-secondary btn-sm btn-rec-download">Baixar</button>
              <button type="button" class="btn btn-danger-quiet btn-sm btn-rec-delete">Apagar áudio</button>
            </div>
          </div>
        `;

        card.querySelector('.btn-rec-listen')?.addEventListener('click', async (ev) => {
          const btn = ev.currentTarget;
          let player = card.querySelector('audio.saved-rec-player');
          if (player) {
            player.remove();
            btn.textContent = 'Ouvir';
            return;
          }
          btn.disabled = true;
          btn.textContent = 'Carregando...';
          try {
            const blob = await window.ScribeDB.assembleAudioBlob(c.id, c.mimeType);
            if (!blob) {
              showToast('⚠️ Áudio não encontrado no disco local.');
              btn.textContent = 'Ouvir';
              btn.disabled = false;
              return;
            }
            const url = URL.createObjectURL(blob);
            savedModalAudioUrls.push(url);
            player = document.createElement('audio');
            player.className = 'saved-rec-player';
            player.controls = true;
            player.src = url;
            card.appendChild(player);
            player.play().catch(() => {});
            btn.textContent = 'Ocultar';
          } finally {
            btn.disabled = false;
          }
        });

        card.querySelector('.btn-rec-open')?.addEventListener('click', async () => {
          closeSavedRecordingsModal();
          await selectConsultationToView(c.id);
        });

        card.querySelector('.btn-rec-retranscribe')?.addEventListener('click', async () => {
          closeSavedRecordingsModal();
          await retranscribeConsultationAudioById(c.id, { openModal: true });
        });

        card.querySelector('.btn-rec-download')?.addEventListener('click', async () => {
          const blob = await window.ScribeDB.assembleAudioBlob(c.id, c.mimeType);
          if (!blob) {
            showToast('⚠️ Áudio não encontrado no disco local.');
            return;
          }
          const url = URL.createObjectURL(blob);
          const ext = (blob.type && blob.type.includes('mp4')) ? 'm4a' : ((blob.type && blob.type.includes('ogg')) ? 'ogg' : 'webm');
          const a = document.createElement('a');
          a.href = url;
          a.download = `${(c.patientLabel || 'Atendimento').replace(/[^a-zA-Z0-9_-]/g, '_')}.${ext}`;
          a.click();
          setTimeout(() => { try { URL.revokeObjectURL(url); } catch (_) {} }, 5000);
        });

        card.querySelector('.btn-rec-delete')?.addEventListener('click', async () => {
          if (!confirm(`Apagar apenas o arquivo de áudio de "${c.patientLabel}"? A evolução em texto e a transcrição continuarão salvas.`)) return;
          await window.ScribeDB.deleteAudioChunksOnly(c.id);
          await refreshQueueSidebar();
          await updateStorageStatsUI();
          await renderSavedRecordingsModalList();
          if (state.activeConsultationId === c.id) {
            const refreshed = await window.ScribeDB.getConsultation(c.id);
            if (refreshed) await renderActiveConsultationView(refreshed);
          }
          showToast('🗑️ Áudio local apagado (evolução em texto preservada).');
        });

        listEl.appendChild(card);
      }
    }

    async function openSavedRecordingsModal() {
      const modal = document.getElementById('savedRecordingsModal');
      if (!modal) return;
      modal.style.display = 'flex';
      await renderSavedRecordingsModalList();
    }

    document.getElementById('btnOpenSavedRecordingsModal')?.addEventListener('click', openSavedRecordingsModal);
    document.getElementById('btnCloseSavedRecordingsModal')?.addEventListener('click', closeSavedRecordingsModal);
    document.getElementById('savedRecordingsModal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'savedRecordingsModal') {
        closeSavedRecordingsModal();
      }
    });

    // Modal de Reportar Bug (100% anônimo / LGPD-safe)
    document.getElementById('btnOpenBugReportModal')?.addEventListener('click', () => {
      openBugReportModal(null);
    });
    document.getElementById('btnReportBugFromConsultation')?.addEventListener('click', () => {
      openBugReportModal(state.activeConsultationId || null);
    });
    document.getElementById('btnCloseBugReportModal')?.addEventListener('click', () => {
      const m = document.getElementById('bugReportModal');
      if (m) m.style.display = 'none';
    });
    document.getElementById('bugReportModal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'bugReportModal') {
        e.target.style.display = 'none';
      }
    });
    document.getElementById('bugReportCategorySelect')?.addEventListener('change', refreshBugReportPreview);
    document.getElementById('bugReportDescriptionInput')?.addEventListener('input', refreshBugReportPreview);
    document.getElementById('btnCopyBugReport')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const md = await buildBugReportMarkdown(bugReportContextConsultId);
      copyToClipboard(md, '📋 Relatório técnico copiado! Cole no chat ou WhatsApp.', btn);
    });
    document.getElementById('btnOpenGithubBugIssue')?.addEventListener('click', async (ev) => {
      const btn = ev.currentTarget;
      const md = await buildBugReportMarkdown(bugReportContextConsultId);
      copyToClipboard(md, '📋 Relatório copiado e abrindo GitHub...', btn);
      const cat = document.getElementById('bugReportCategorySelect')?.value || 'Outro';
      const title = `[Bug] ${cat}`.slice(0, 120);
      const safeBody = md.length > 3400 ? `${md.slice(0, 3400)}\n\n... (relatório completo já copiado para a área de transferência — cole com Ctrl+V)` : md;
      const url = `https://github.com/matheuscesardasilva1-design/escriba-ubs/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(safeBody)}`;
      window.open(url, '_blank', 'noopener');
    });

    // Assistente Clínico APS (Dúvidas e condutas — folha atual e modal)
    bindClinicalCopilotEvents();
    // Busca cirúrgica na transcrição para completar o que faltou
    bindMissingInfoFinderEvents();
    // Reprocessamento em lote das consultas de hoje (somente por clique explícito + confirmação)
    bindBatchReprocessTodayEvents();
  }

  let bugReportContextConsultId = null;

  async function buildBugReportMarkdown(contextConsultId = null) {
    const versionBadge = document.getElementById('appVersionBadge')?.textContent?.trim() || 'desconhecida';
    const category = document.getElementById('bugReportCategorySelect')?.value || 'Outro';
    const description = (document.getElementById('bugReportDescriptionInput')?.value || '').trim();
    const audioMode = getAudioEngineMode();
    const whisperProf = getLocalWhisperProfile();
    const prefModel = localStorage.getItem('ubs_preferred_model') || 'auto';
    const keysCount = getSavedApiKeysList().length;
    const gpuInfo = whisperCachedCaps
      ? `WebGPU=${whisperCachedCaps.hasWebGpu ? 'sim' : 'não'}, FP16=${whisperCachedCaps.hasF16 ? 'sim' : 'não'}, StrongGPU=${whisperCachedCaps.isStrongGpu ? 'sim' : 'não'}, RAM=${whisperCachedCaps.ramGB || '?'}GB, Cores=${whisperCachedCaps.cores || '?'}`
      : `WebGPU=${navigator.gpu ? 'disponível (não testado)' : 'não'}`;

    let consultMetaText = 'Nenhum atendimento selecionado.';
    let consultFallbackEvents = [];
    let fallbackScopeTag = '';
    if (contextConsultId) {
      try {
        const c = await window.ScribeDB.getConsultation(contextConsultId);
        if (c) {
          const rawDt = c._diagTelemetry || {};
          const isUploadingOrQueued = c.status === 'uploading' || c.status === 'queued';
          const dtBelongsToOtherConsult = Boolean(rawDt.consultationId && rawDt.consultationId !== c.id);
          const dtStaleDuringUpload = Boolean(
            isUploadingOrQueued
            && (rawDt.stage2Model || (rawDt.recordedAt && c.updatedAt && (c.updatedAt - rawDt.recordedAt) > 30000))
          );
          const isCrossRunTelemetry = dtBelongsToOtherConsult || dtStaleDuringUpload;
          const dt = isCrossRunTelemetry ? {} : rawDt;
          const summarizedAlerts = summarizeAuditAlertsForBugReport(c.auditAlerts);
          const alertsText = summarizedAlerts.length > 0
            ? summarizedAlerts.map(a => `${a.code} (${a.summary})`).join('; ')
            : 'Nenhum';
          if (Array.isArray(dt.fallbackEvents) && dt.fallbackEvents.length > 0) {
            consultFallbackEvents = dt.fallbackEvents;
          }
          const inferredStage1Model = dt.stage1Model || (c.transcriptionEngine === 'whisper-local' ? (c.whisperModelUsed || 'whisper-local') : '');
          const inferredHasPrev = typeof dt.hasPreviousConsultation === 'boolean'
            ? dt.hasPreviousConsultation
            : Boolean(c.previousConsultationText && String(c.previousConsultationText).trim());
          const inferredPrevChars = typeof dt.previousConsultationChars === 'number'
            ? dt.previousConsultationChars
            : String(c.previousConsultationText || '').length;
          const inferredStage1Chars = typeof dt.stage1Chars === 'number' && dt.stage1Chars > 0
            ? dt.stage1Chars
            : String(c.rawTranscript || '').length;
          const totalDurSec = Math.max(1, Number(c.durationSeconds || 0));
          const inferredStage1CharsPerSec = typeof dt.stage1CharsPerSec === 'number' && dt.stage1CharsPerSec > 0
            ? dt.stage1CharsPerSec
            : (inferredStage1Chars > 0 && c.durationSeconds > 0 ? Number((inferredStage1Chars / totalDurSec).toFixed(1)) : 0);
          const inferredStage1SegmentSummary = dt.stage1SegmentSummary
            || (Array.isArray(c._stage1SegmentStates) && c._stage1SegmentStates.length > 0
              ? buildStage1SegmentSummary(c._stage1SegmentStates)
              : (isCrossRunTelemetry ? 'n/a [sessão/execução diferente]' : 'n/a'));
          const activeCooldownsText = isCrossRunTelemetry
            ? 'n/a [sessão/execução diferente]'
            : formatActiveCooldownsAtStart(dt.activeCooldownsAtStart);
          const telemetryStatusLine = isCrossRunTelemetry
            ? `- telemetryStatus: [sessão/execução diferente — telemetria antiga isolada]`
            : (isUploadingOrQueued ? `- telemetryStatus: [em andamento (${c.status})]` : '');
          consultMetaText = [
            `- templateId: ${c.templateId || 'geral'}`,
            `- status: ${c.status || '?'}`,
            telemetryStatusLine,
            `- transcriptionEngine: ${c.transcriptionEngine || 'desconhecido'}${c.whisperModelUsed ? ` (${c.whisperModelUsed})` : ''}`,
            `- modelUsed: ${c.modelUsed || 'não registrado'}`,
            `- durationSeconds: ${c.durationSeconds || 0}s | chunks: ${c.chunkCount || 0} | anexos: ${c.examFileCount || 0}`,
            `- stage1Model: ${inferredStage1Model || (isCrossRunTelemetry ? 'n/a [sessão/execução diferente]' : 'n/a')} | stage1KeySlot: ${dt.stage1KeySlot || 'n/a'} | stage1FinishReason: ${dt.stage1FinishReason || 'n/a'}`,
            `- stage1EstTokens: ${dt.stage1EstTokens || 0} | stage1Chars: ${inferredStage1Chars} | stage1CharsPerSec: ${inferredStage1CharsPerSec} | stage1OverlapTrimmedChars: ${dt.stage1OverlapTrimmedChars || 0} | stage1Complete: ${typeof dt.stage1Complete === 'boolean' ? dt.stage1Complete : (c._stage1Complete === true)}`,
            `- stage1Segments: ${dt.stage1Segments || (Array.isArray(c._stage1SegmentStates) ? c._stage1SegmentStates.length : 0)} | stage1AudioBytes: ${dt.stage1AudioBytes || 0} | stage1MimeType: ${sanitizeDiagnosticText(dt.stage1MimeType || 'n/a')}`,
            `- stage1SegmentSummary: ${sanitizeDiagnosticText(inferredStage1SegmentSummary, 1200)}`,
            `- activeCooldownsAtStart: ${sanitizeDiagnosticText(activeCooldownsText, 1200)}`,
            `- stage2Model: ${dt.stage2Model || (isCrossRunTelemetry ? 'n/a [sessão/execução diferente]' : 'n/a')} | stage2KeySlot: ${dt.stage2KeySlot || 'n/a'} | stage2FinishReason: ${dt.stage2FinishReason || 'n/a'} | stage2ElapsedMs: ${dt.stage2ElapsedMs || 0}`,
            `- hasPreviousConsultation: ${inferredHasPrev} | previousConsultationChars: ${inferredPrevChars}`,
            `- auditAlerts (${summarizedAlerts.length}): ${alertsText}`,
            c.errorMessage ? `- errorMessage: ${sanitizeDiagnosticText(c.errorMessage)}` : ''
          ].filter(Boolean).join('\n');
        }
      } catch (_) {}
    }

    let fallbackList = [];
    if (consultFallbackEvents.length > 0) {
      fallbackList = consultFallbackEvents.slice(-15);
    } else if (contextConsultId) {
      const sameConsultEvents = recentFallbackEvents.filter(ev => ev.consultationId === contextConsultId);
      if (sameConsultEvents.length > 0) {
        fallbackList = sameConsultEvents.slice(-15);
      } else if (recentFallbackEvents.length > 0) {
        fallbackList = recentFallbackEvents.slice(-15);
        fallbackScopeTag = ' [sessão/execução diferente]';
      }
    } else {
      fallbackList = recentFallbackEvents.slice(-15);
    }
    const fallbackSection = fallbackList.length > 0
      ? fallbackList.map(ev => `- [${ev.at || '--:--:--'}]${fallbackScopeTag} ${ev.stage || 'gemini'} | ${ev.model || '?'} (${ev.keySlot || '?'}) -> HTTP/Status ${ev.status || '?'} (${ev.reason || '?'})${ev.elapsedMs ? ` em ${ev.elapsedMs}ms` : ''}${ev.nextModel ? ` -> próximo: ${ev.nextModel}${ev.nextKeySlot ? ` (${ev.nextKeySlot})` : ''}` : ''}`).join('\n')
      : 'Nenhum evento HTTP 429/503/timeout/fallback registrado nesta sessão.';

    const errorsList = recentTechnicalErrors.slice(-10);
    const errorsSection = errorsList.length > 0
      ? errorsList.map(e => `- ${e}`).join('\n')
      : 'Nenhum erro técnico capturado nesta sessão.';

    return [
      `### Relatório Técnico — Prontuário APS (${versionBadge})`,
      `**Categoria:** ${category}`,
      `**Descrição do usuário:**\n${description || '(não preenchida)'}`,
      '',
      '### Ambiente & Configuração (Anônimo)',
      `- Versão do App: ${versionBadge}`,
      `- Navegador/SO: ${navigator.userAgent}`,
      `- Hardware/GPU: ${gpuInfo}`,
      `- Modo de Áudio: ${audioMode} | Perfil Whisper: ${whisperProf}`,
      `- Modelo Gemini preferido: ${prefModel} | Chaves configuradas: ${keysCount}`,
      `- Fila ativa: ${state.queueRunning ? 'sim' : 'não'} | Dark Mode: ${document.documentElement.classList.contains('dark-mode') ? 'sim' : 'não'}`,
      '',
      '### Metadados Técnicos do Atendimento (Sem Dados Pessoais)',
      consultMetaText,
      '',
      '### Eventos de Fallback / HTTP (429 / 503 / Timeout)',
      fallbackSection,
      '',
      '### Últimos Erros Técnicos Capturados',
      errorsSection
    ].join('\n');
  }

  async function refreshBugReportPreview() {
    const pre = document.getElementById('bugReportDiagPreview');
    if (!pre) return;
    pre.textContent = await buildBugReportMarkdown(bugReportContextConsultId);
  }

  async function openBugReportModal(contextConsultId = null) {
    bugReportContextConsultId = contextConsultId;
    const modal = document.getElementById('bugReportModal');
    const descEl = document.getElementById('bugReportDescriptionInput');
    if (descEl && !modal?.style?.display?.includes('flex')) {
      descEl.value = '';
    }
    await refreshBugReportPreview();
    if (modal) modal.style.display = 'flex';
  }

  function openTemplateEditorModal() {
    const modal = document.getElementById('templatesModal');
    const select = document.getElementById('tplEditorSelect');
    const textarea = document.getElementById('tplEditorTextarea');
    select.innerHTML = '';
    Object.values(state.templates).forEach(tpl => {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = `${tpl.icon} ${tpl.name}`;
      if (tpl.id === state.selectedTemplateId) opt.selected = true;
      select.appendChild(opt);
    });
    textarea.value = state.templates[state.selectedTemplateId]?.templateText || '';
    modal.style.display = 'flex';
  }

  function extractSectionFromText(fullText, sectionKey) {
    // Leitura por LINHAS: um título de seção só vale quando está sozinho na linha e em MAIÚSCULAS
    // (jamais casa palavras comuns como "avaliação" ou "conduta" dentro de frases).
    const lines = String(fullText || '').split('\n');
    const reTitle = {
      subjetivo: /^\s*(?:#+\s*|\*\*?)?(?:4\.\s*)?SUBJETIVO[:*#\s]*$/,
      objetivo: /^\s*(?:#+\s*|\*\*?)?(?:5\.|6\.\s*)?OBJETIVO(?:\s*\(EXAME FÍSICO\))?[:*#\s]*$/,
      exames: /^\s*(?:#+\s*|\*\*?)?(?:EXAMES COMPLEMENTARES|ULTRASSONOGRAFIA)[:*#\s]*$/,
      avaliacao: /^\s*(?:#+\s*|\*\*?)?(?:7\.|8\.|9\.\s*)?AVALIAÇÃO(?:\s+E\s+CRITÉRIOS)?[:*#\s]*$/,
      conduta: /^\s*(?:#+\s*|\*\*?)?(?:10\.\s*)?CONDUTA[:*#\s]*$/,
      plano: /^\s*(?:#+\s*|\*\*?)?(?:11\.\s*)?PLANO[:*#\s]*$/
    };
    if (!reTitle[sectionKey]) return fullText;
    const order = ['subjetivo', 'objetivo', 'exames', 'avaliacao', 'conduta', 'plano'];
    const isAnyTitle = (line) => order.some(k => reTitle[k].test(line));
    const idx = lines.findIndex(l => reTitle[sectionKey].test(l));
    if (idx < 0) return '';
    let end = lines.length;
    for (let i = idx + 1; i < lines.length; i++) {
      if (isAnyTitle(lines[i])) { end = i; break; }
    }
    if (sectionKey === 'subjetivo') {
      // Mantém o comportamento anterior: o bloco do Subjetivo inclui o cabeçalho "#" que vem antes dele
      return lines.slice(0, end).join('\n').trim();
    }
    if (sectionKey === 'exames') {
      // Exames inclui também a Ultrassonografia (Pré-Natal): só termina na Avaliação/Conduta/Plano
      let examEnd = lines.length;
      for (let i = idx + 1; i < lines.length; i++) {
        if (isAnyTitle(lines[i]) && !reTitle.exames.test(lines[i])) { examEnd = i; break; }
      }
      return lines.slice(idx, examEnd).join('\n').trim();
    }
    return lines.slice(idx + 1, end).join('\n').trim();
  }

  function updateRecordingControlsUI() {
    const btnStart = document.getElementById('btnStartRec');
    const btnPause = document.getElementById('btnPauseRec');
    const btnStop = document.getElementById('btnStopRec');
    const btnCancel = document.getElementById('btnCancelRec');
    const statusDot = document.getElementById('recStatusDot');
    const statusLabel = document.getElementById('recStatusLabel');
    const sessionStrip = document.getElementById('clinicalSessionStrip');

    if (state.isRecording) {
      btnStart.style.display = 'none';
      btnPause.style.display = 'inline-flex';
      btnStop.style.display = 'inline-flex';
      if (btnCancel) btnCancel.style.display = 'inline-flex';
      btnPause.textContent = state.isPaused ? 'Retomar' : 'Pausar';
      btnPause.classList.toggle('is-paused', Boolean(state.isPaused));
      statusDot.className = state.isPaused ? 'rec-dot paused' : 'rec-dot active';
      if (sessionStrip) {
        sessionStrip.classList.toggle('is-active', !state.isPaused);
        sessionStrip.classList.toggle('is-paused', Boolean(state.isPaused));
      }
      statusLabel.textContent = state.isPaused
        ? 'Atendimento em pausa'
        : 'Atendimento em andamento';
    } else {
      btnStart.style.display = 'inline-flex';
      btnPause.style.display = 'none';
      btnStop.style.display = 'none';
      if (btnCancel) btnCancel.style.display = 'none';
      btnPause.classList.remove('is-paused');
      statusDot.className = 'rec-dot';
      if (sessionStrip) {
        sessionStrip.classList.remove('is-active');
        sessionStrip.classList.remove('is-paused');
      }
      statusLabel.textContent = 'Pronto para iniciar';
    }
  }

  function updateRecordingTimerUI() {
    const el = document.getElementById('recTimerDisplay');
    if (!el) return;
    const mm = String(Math.floor(state.recordingSeconds / 60)).padStart(2, '0');
    const ss = String(state.recordingSeconds % 60).padStart(2, '0');
    el.textContent = `${mm}:${ss}`;
  }

  async function updateStorageStatsUI() {
    const stats = await window.ScribeDB.getStorageStats();
    const el = document.getElementById('diskUsageBadge');
    if (el) {
      el.textContent = `${stats.totalAudioMB} MB (${stats.consultationCount})`;
    }
    const btnRecs = document.getElementById('btnOpenSavedRecordingsModal');
    if (btnRecs) {
      const recCount = Number.isFinite(stats.savedRecordingsCount) ? stats.savedRecordingsCount : 0;
      btnRecs.textContent = `Gravações salvas (${recCount})`;
    }
  }

  function flashButtonConfirmed(btn, label = 'Copiado!', durationMs = 2200) {
    if (!btn || !(btn instanceof HTMLElement)) return;
    if (!btn.dataset.origHtml) {
      btn.dataset.origHtml = btn.innerHTML;
    }
    btn.classList.add('btn-just-copied');
    btn.innerHTML = `<svg class="ui-icon ui-icon-sm" viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg><span>${escapeHtml(label)}</span>`;
    clearTimeout(btn._flashTimer);
    btn._flashTimer = setTimeout(() => {
      btn.classList.remove('btn-just-copied');
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
      }
    }, durationMs);
  }

  function flashDiskSaveIndicator(label = '✓ Salvo localmente', durationMs = 1800) {
    const diskBadge = document.getElementById('diskSaveIndicator');
    if (!diskBadge) return;
    if (!diskBadge.dataset.origText) {
      diskBadge.dataset.origText = diskBadge.textContent;
    }
    diskBadge.textContent = label;
    diskBadge.classList.add('is-saved');
    clearTimeout(diskBadge._saveTimer);
    diskBadge._saveTimer = setTimeout(() => {
      diskBadge.classList.remove('is-saved');
      diskBadge.textContent = diskBadge.dataset.origText || 'Salvo localmente';
    }, durationMs);
  }

  function copyToClipboard(text, message, triggerBtn = null) {
    if (!text) return;
    const targetBtn = triggerBtn || (document.activeElement && document.activeElement.tagName === 'BUTTON' ? document.activeElement : null);
    const onCopied = () => {
      if (targetBtn) flashButtonConfirmed(targetBtn, 'Copiado!');
      showToast(message || 'Copiado!', 'success');
    };
    navigator.clipboard.writeText(text).then(onCopied).catch(() => {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      onCopied();
    });
  }

  function showToast(msg, tone = 'auto') {
    const toast = document.getElementById('toastNotification');
    if (!toast) return;
    const text = String(msg || '');
    let resolvedTone = tone;
    if (!resolvedTone || resolvedTone === 'auto') {
      if (/🔴|erro|falhou|inválid/i.test(text)) resolvedTone = 'error';
      else if (/⚠️|🔄|ℹ️|aviso|cota|pausa|esgotad/i.test(text)) resolvedTone = 'warn';
      else if (/✅|📋|✓|copiad|salvo|pronta|concluíd|evoluíd|gerado/i.test(text)) resolvedTone = 'success';
      else resolvedTone = 'info';
    }
    toast.classList.remove('toast-success', 'toast-warn', 'toast-error', 'toast-info');
    toast.classList.add(`toast-${resolvedTone}`);
    toast.textContent = text;
    toast.classList.add('visible');
    clearTimeout(toast._timeout);
    toast._timeout = setTimeout(() => toast.classList.remove('visible'), 4000);
  }
  window.showToast = showToast;

  // =========================================================================
  // ASSISTENTE CLÍNICO APS (DÚVIDAS, FONTES OFICIAIS & AÇÕES RÁPIDAS)
  // =========================================================================
  const copilotState = {
    live: { history: [], busy: false },
    modal: { history: [], busy: false }
  };

  function getCopilotDomIds(scope) {
    if (scope === 'modal') {
      return {
        toggleHeader: 'btnToggleModalCopilotDrawer',
        toggleBtn: 'modalCopilotDrawerToggleBtn',
        body: 'modalCopilotDrawerBody',
        openLabel: 'Abrir assistente',
        closeLabel: 'Minimizar assistente',
        summary: 'modalCopilotContextSummary',
        messages: 'modalCopilotMessages',
        input: 'modalCopilotInput',
        sendBtn: 'btnModalCopilotSend',
        clearBtn: 'btnModalCopilotClear',
        webChk: 'chkModalCopilotWebSearch'
      };
    }
    return {
      toggleHeader: 'btnToggleLiveCopilotDrawer',
      toggleBtn: 'liveCopilotDrawerToggleBtn',
      body: 'liveCopilotDrawerBody',
      openLabel: 'Abrir apoio clínico',
      closeLabel: 'Minimizar apoio clínico',
      summary: 'liveCopilotContextSummary',
      messages: 'liveCopilotMessages',
      input: 'liveCopilotInput',
      sendBtn: 'btnLiveCopilotSend',
      clearBtn: 'btnLiveCopilotClear',
      webChk: 'chkLiveCopilotWebSearch'
    };
  }

  function sanitizeClinicalContextForAI(rawText) {
    if (!rawText) return '';
    return String(rawText)
      .replace(/^Nome(?:\s+Social|\s+de\s+Registro)?\s*:.*$/gim, 'Identificação omitida')
      .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF omitido]')
      .trim();
  }

  function buildAnonymousClinicalContext(scope, consultObj = null) {
    if (scope === 'modal') {
      const tplEl = document.getElementById('viewTemplateBadge');
      const tplName = consultObj?.templateName || tplEl?.textContent?.trim() || 'Atendimento APS';
      const age = consultObj?.patientAge ? `${consultObj.patientAge} anos` : '';
      const sex = consultObj?.patientSex || '';
      const demo = [age, sex ? `Sexo: ${sex}` : ''].filter(Boolean).join(' | ');
      const evoText = sanitizeClinicalContextForAI(document.getElementById('mainEvolutionEditor')?.value || consultObj?.evolutionText || '');
      const hasContent = evoText.length > 15;
      const summaryLabel = hasContent
        ? `Contexto anônimo ativo (${tplName}${demo ? ` • ${demo}` : ''} • evolução carregada, sem nome).`
        : `Contexto anônimo (${tplName}) — aguardando evolução ou pergunte livremente.`;
      const contextText = [
        `Modalidade: ${tplName}`,
        demo ? `Dados demográficos: ${demo}` : '',
        evoText ? `Evolução / Quadro clínico atual (anonimizado):\n${evoText.slice(0, 6500)}` : ''
      ].filter(Boolean).join('\n\n');
      return { contextText, summaryLabel };
    }

    const activeTpl = state.templates[state.selectedTemplateId];
    const tplName = activeTpl?.name || 'Consulta Geral (SOAP)';
    const ageVal = (document.getElementById('patientAgeInput')?.value || '').trim();
    const sexVal = (document.getElementById('patientSexSelect')?.value || '').trim();
    const demo = [ageVal ? `${ageVal} anos` : '', sexVal ? `Sexo: ${sexVal}` : ''].filter(Boolean).join(' | ');
    const prevEvo = sanitizeClinicalContextForAI(document.getElementById('previousConsultationInput')?.value || '');
    const quickNotes = sanitizeClinicalContextForAI(document.getElementById('quickNotesInput')?.value || '');
    const liveExams = sanitizeClinicalContextForAI(document.getElementById('liveExamTranscriptionEditor')?.value || '');
    const hasData = Boolean(demo || prevEvo || quickNotes || liveExams);
    const summaryLabel = hasData
      ? `Contexto anônimo carregado (${tplName}${demo ? ` • ${demo}` : ''}, sem nome/prontuário).`
      : `Contexto anônimo (${tplName}) — perguntas gerais ou preencha idade/evolução/notas acima.`;
    const contextText = [
      `Modalidade: ${tplName}`,
      demo ? `Dados demográficos: ${demo}` : '',
      prevEvo ? `Evolução anterior (anonimizada):\n${prevEvo.slice(0, 3500)}` : '',
      quickNotes ? `Anotações rápidas / sinais / exames:\n${quickNotes.slice(0, 2500)}` : '',
      liveExams ? `Exames formatados:\n${liveExams.slice(0, 2000)}` : ''
    ].filter(Boolean).join('\n\n');
    return { contextText, summaryLabel };
  }

  function refreshCopilotContextSummaries(scope = 'both', consultObj = null) {
    const scopes = scope === 'both' ? ['live', 'modal'] : [scope];
    scopes.forEach(sc => {
      const ids = getCopilotDomIds(sc);
      const summaryEl = document.getElementById(ids.summary);
      if (summaryEl) {
        const { summaryLabel } = buildAnonymousClinicalContext(sc, consultObj);
        summaryEl.textContent = summaryLabel;
      }
    });
  }

  function formatCopilotMarkdownSafe(rawText) {
    const escaped = escapeHtml(rawText || '');
    const lines = escaped.split(/\r?\n/);
    const htmlParts = [];
    let inList = false;

    const closeList = () => {
      if (inList) {
        htmlParts.push('</ul>');
        inList = false;
      }
    };

    const inlineFormat = (txt) => txt
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (!trimmed) {
        closeList();
        continue;
      }
      if (/^#{1,4}\s+/.test(trimmed)) {
        closeList();
        htmlParts.push(`<h4>${inlineFormat(trimmed.replace(/^#{1,4}\s+/, ''))}</h4>`);
        continue;
      }
      if (/^[-*•]\s+/.test(trimmed)) {
        if (!inList) {
          htmlParts.push('<ul>');
          inList = true;
        }
        htmlParts.push(`<li>${inlineFormat(trimmed.replace(/^[-*•]\s+/, ''))}</li>`);
        continue;
      }
      closeList();
      htmlParts.push(`<p>${inlineFormat(trimmed)}</p>`);
    }
    closeList();
    return htmlParts.join('') || `<p>${escaped}</p>`;
  }

  function extractGroundingSources(responseJson) {
    const chunks = responseJson?.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (!Array.isArray(chunks)) return [];
    const seen = new Set();
    const out = [];
    for (const ch of chunks) {
      const web = ch?.web;
      const uri = web?.uri || '';
      if (!/^https?:\/\//i.test(uri) || seen.has(uri)) continue;
      seen.add(uri);
      out.push({
        title: (web?.title || uri.replace(/^https?:\/\//i, '').split('/')[0] || 'Fonte').slice(0, 48),
        uri
      });
      if (out.length >= 6) break;
    }
    return out;
  }

  function renderCopilotMessages(scope) {
    const ids = getCopilotDomIds(scope);
    const container = document.getElementById(ids.messages);
    if (!container) return;
    const history = copilotState[scope]?.history || [];
    container.innerHTML = '';

    history.forEach((msg) => {
      const box = document.createElement('div');
      box.className = `copilot-msg ${msg.role === 'user' ? 'copilot-msg-user' : 'copilot-msg-ai'}`;

      if (msg.role === 'user') {
        box.textContent = msg.text;
      } else if (msg.isLoading) {
        const loadingRow = document.createElement('div');
        loadingRow.style.cssText = 'display:flex; align-items:center; gap:8px; color: var(--text-secondary); font-size: 12.5px;';
        loadingRow.innerHTML = `<span class="spinner-ring"></span><span>${escapeHtml(msg.text || 'Consultando...')}</span>`;
        box.appendChild(loadingRow);
      } else {
        const body = document.createElement('div');
        body.className = 'copilot-msg-body';
        body.innerHTML = formatCopilotMarkdownSafe(msg.text);
        box.appendChild(body);

        if (Array.isArray(msg.sources) && msg.sources.length > 0) {
          const srcWrap = document.createElement('div');
          srcWrap.className = 'copilot-sources';
          msg.sources.forEach(s => {
            const a = document.createElement('a');
            a.className = 'copilot-source-link';
            a.href = s.uri;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            a.textContent = `↗ ${s.title}`;
            srcWrap.appendChild(a);
          });
          box.appendChild(srcWrap);
        }

        const actions = document.createElement('div');
        actions.className = 'copilot-msg-actions';
        const meta = document.createElement('span');
        meta.style.cssText = 'font-size: 11px; color: var(--text-muted);';
        const baseModelLabel = msg.modelLabel ? `Modelo: ${msg.modelLabel}` : 'Assistente APS';
        meta.textContent = msg.webFallbackNote
          ? `${baseModelLabel} · Modo direto (sem cota Web gratuita na chave)`
          : baseModelLabel;
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn btn-secondary btn-sm';
        copyBtn.textContent = 'Copiar resposta';
        copyBtn.addEventListener('click', (ev) => {
          copyToClipboard(msg.text, '📋 Resposta do Assistente copiada!', ev.currentTarget);
        });
        actions.appendChild(meta);
        actions.appendChild(copyBtn);
        box.appendChild(actions);
      }
      container.appendChild(box);
    });
    container.scrollTop = container.scrollHeight;
  }

  function getCopilotPresetQuestion(mode, userDraft = '') {
    const cleanDraft = String(userDraft || '').trim();
    switch (mode) {
      case 'interactions':
        return 'Analise todas as medicações em uso contínuo (# MUC) ou prescritas no contexto do caso: destaque interações medicamentosas clinicamente relevantes, ajustes por idade/função renal (TFG/CKD-EPI) e cuidados práticos na APS.';
      case 'patient_guide':
        return 'Redija orientações claras e acolhedoras ao paciente (em português acessível para entregar/ler no consultório) explicando as medicações, cuidados não farmacológicos e sinais de alarme para retorno imediato.';
      case 'red_flags':
        return 'Liste objetivamente os sinais de alarme (red flags), diagnósticos diferenciais prioritários e exames/critérios de regulação essenciais na APS (SUS / TelessaúdeRS / PCDT) aplicáveis a este quadro.';
      case 'dosing':
        return cleanDraft || 'Calcule e revise a posologia pediátrica por kg ou ajuste renal da medicação mencionada no caso, detalhando apresentação disponível no SUS (RENAME), dose máxima diária e sinais de alerta.';
      default:
        return cleanDraft;
    }
  }

  async function askClinicalCopilot(scope, customQuestion = '', presetMode = null) {
    const ids = getCopilotDomIds(scope);
    const bucket = copilotState[scope];
    if (!bucket || bucket.busy) return;

    const inputEl = document.getElementById(ids.input);
    const sendBtn = document.getElementById(ids.sendBtn);
    const webChk = document.getElementById(ids.webChk);

    if (presetMode === 'dosing' && !(customQuestion || inputEl?.value || '').trim()) {
      const { contextText } = buildAnonymousClinicalContext(scope);
      if (contextText.length < 40 && inputEl) {
        inputEl.value = 'Calcular dose por kg ou ajuste renal (ex: Amoxicilina 250mg/5mL para criança de X kg): ';
        inputEl.focus();
        return;
      }
    }

    const question = (presetMode ? getCopilotPresetQuestion(presetMode, customQuestion || inputEl?.value) : (customQuestion || inputEl?.value || '')).trim();
    if (!question) {
      showToast('Digite uma dúvida clínica antes de consultar.', 'warn');
      inputEl?.focus();
      return;
    }

    const apiKey = getSavedApiKey();
    if (!apiKey) {
      showToast('⚠️ Configure sua Chave API do Gemini no topo para usar o Assistente Clínico.', 'warn');
      openApiKeyModal();
      return;
    }

    const bodyEl = document.getElementById(ids.body);
    const toggleBtn = document.getElementById(ids.toggleBtn);
    if (bodyEl && (bodyEl.style.display === 'none' || !bodyEl.style.display)) {
      bodyEl.style.display = 'block';
      if (toggleBtn) toggleBtn.textContent = ids.closeLabel;
    }

    const { contextText } = buildAnonymousClinicalContext(scope);
    const priorHistory = bucket.history.filter(m => !m.isLoading).slice(-6).map(m => ({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    const displayQuestion = presetMode === 'interactions'
      ? 'Checar interações e ajustes das medicações (MUC)'
      : (presetMode === 'patient_guide'
        ? 'Gerar orientações ao paciente em linguagem simples'
        : (presetMode === 'red_flags'
          ? 'Revisar red flags, exames e regulação APS'
          : question));

    bucket.history.push({ role: 'user', text: displayQuestion });
    const loadingMsg = { role: 'ai', text: 'Consultando diretrizes e contexto do caso...', isLoading: true };
    bucket.history.push(loadingMsg);
    if (inputEl && !presetMode) inputEl.value = '';
    renderCopilotMessages(scope);

    bucket.busy = true;
    const origSendText = sendBtn ? sendBtn.textContent : 'Consultar';
    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = 'Consultando...';
    }

    const replaceLoadingMsg = (finalEntry) => {
      const idx = bucket.history.indexOf(loadingMsg);
      if (idx !== -1) {
        bucket.history[idx] = finalEntry;
      } else {
        bucket.history.push(finalEntry);
      }
      renderCopilotMessages(scope);
    };

    try {
      const useWebSearch = Boolean(webChk ? webChk.checked : true);
      const systemInstructionText = [
        'Você é um médico de Família e Comunidade auxiliando outro médico da Atenção Primária à Saúde (APS / SUS Brasil) durante ou logo após o atendimento.',
        'Responda em português (pt-BR), de forma objetiva, prática e estruturada em tópicos curtos.',
        'Priorize diretrizes brasileiras oficiais (Ministério da Saúde, PCDT, Cadernos de Atenção Básica, TelessaúdeRS, RENAME/SUS, Bulário ANVISA) quando aplicável.',
        'Use EXCLUSIVAMENTE os dados clínicos fornecidos no contexto anonimizado; nunca invente idade, peso, TFG, exames ou comorbidades ausentes. Se faltar um dado crítico (ex.: peso para dose pediátrica ou creatinina/idade para ajuste renal), diga explicitamente o que falta.',
        'Ao citar posologia, lembre brevemente de conferir apresentação e contraindicações antes de prescrever.'
      ].join('\n');

      const userPrompt = contextText
        ? `CONTEXTO CLÍNICO ANÔNIMO DO CASO:\n${contextText}\n\nSOLICITAÇÃO DO MÉDICO:\n${question}`
        : `SOLICITAÇÃO DO MÉDICO (APS/SUS):\n${question}`;

      const requestBody = {
        systemInstruction: { parts: [{ text: systemInstructionText }] },
        contents: [...priorHistory, { role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 2048
        }
      };
      if (useWebSearch) {
        requestBody.tools = [{ google_search: {} }];
      }

      const { responseJson, modelUsed, usedWebGrounding } = await callGeminiWithFallbackAndRetry(
        requestBody,
        apiKey,
        (statusMsg) => {
          const cleanStatus = (statusMsg || '').replace(/^[^\wÀ-ÿ]+\s*/, '').trim();
          if (cleanStatus) {
            loadingMsg.text = cleanStatus;
            renderCopilotMessages(scope);
          }
          if (sendBtn && statusMsg) {
            sendBtn.textContent = statusMsg.includes('429') ? 'Alternando chave...' : 'Consultando...';
          }
        },
        {
          fastTimeoutMs: 45000,
          maxRounds: 1,
          allowGemmaFallback: true
        }
      );

      const parts = responseJson?.candidates?.[0]?.content?.parts || [];
      const answerText = parts.map(p => p.text || '').join('').trim();
      if (!answerText) {
        throw new Error('Resposta vazia retornada pelo modelo.');
      }
      const sources = extractGroundingSources(responseJson);
      replaceLoadingMsg({
        role: 'ai',
        text: answerText,
        sources,
        modelLabel: formatModelName(modelUsed || ''),
        webFallbackNote: Boolean(useWebSearch && !usedWebGrounding)
      });
    } catch (err) {
      replaceLoadingMsg({
        role: 'ai',
        text: `Não foi possível concluir a consulta agora: ${err.message || 'falha de rede/cota'}.`,
        sources: [],
        modelLabel: 'Erro'
      });
      showToast(`Erro no Assistente Clínico: ${err.message || 'tente novamente'}`, 'error');
    } finally {
      bucket.busy = false;
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.textContent = origSendText;
      }
    }
  }

  function bindClinicalCopilotEvents() {
    ['live', 'modal'].forEach(scope => {
      const ids = getCopilotDomIds(scope);
      document.getElementById(ids.toggleHeader)?.addEventListener('click', () => {
        const body = document.getElementById(ids.body);
        const btn = document.getElementById(ids.toggleBtn);
        if (!body) return;
        const isHidden = body.style.display === 'none' || !body.style.display;
        body.style.display = isHidden ? 'block' : 'none';
        if (btn) btn.textContent = isHidden ? ids.closeLabel : ids.openLabel;
        if (isHidden) {
          refreshCopilotContextSummaries(scope);
        }
      });

      document.getElementById(ids.sendBtn)?.addEventListener('click', () => {
        askClinicalCopilot(scope);
      });

      document.getElementById(ids.input)?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          askClinicalCopilot(scope);
        }
      });

      document.getElementById(ids.clearBtn)?.addEventListener('click', () => {
        copilotState[scope].history = [];
        renderCopilotMessages(scope);
        showToast('Conversa do Assistente limpa.', 'info');
      });
    });

    document.querySelectorAll('.copilot-quick-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const scope = chip.getAttribute('data-copilot-scope') || 'live';
        const mode = chip.getAttribute('data-copilot-mode') || '';
        askClinicalCopilot(scope, '', mode);
      });
    });

    ['patientAgeInput', 'patientSexSelect', 'previousConsultationInput', 'quickNotesInput', 'liveExamTranscriptionEditor'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => {
        refreshCopilotContextSummaries('live');
      });
      document.getElementById(id)?.addEventListener('change', () => {
        refreshCopilotContextSummaries('live');
      });
    });
  }

  let isCompletingMissingInfo = false;

  async function completeMissingInfoFromTranscript(isAutoScan = false) {
    if (isCompletingMissingInfo) return;
    if (!state.activeConsultationId) return;

    const apiKey = getSavedApiKey();
    if (!apiKey) {
      openApiKeyModal();
      return;
    }

    const queryEl = document.getElementById('missingInfoQueryInput');
    const btnTargeted = document.getElementById('btnSearchMissingTargeted');
    const btnAuto = document.getElementById('btnSearchAllMissingAuto');
    const statusEl = document.getElementById('missingInfoStatusMsg');
    const editor = document.getElementById('mainEvolutionEditor');

    const userQuery = isAutoScan ? '' : String(queryEl?.value || '').trim();
    if (!isAutoScan && !userQuery) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.className = 'missing-finder-status is-not-found';
        statusEl.textContent = 'Digite o assunto que faltou (ex.: dor no joelho, receita, atestado) ou clique em "Vasculhar tudo que faltou".';
      }
      queryEl?.focus();
      return;
    }

    const consult = await window.ScribeDB.getConsultation(state.activeConsultationId);
    if (!consult) return;
    if (consult.status === 'uploading' || consult.status === 'queued') {
      showToast('Aguarde o processamento atual concluir antes de completar.', 'warn');
      return;
    }

    const currentEvolutionText = String((editor && editor.value) || consult.evolutionText || '').trim();
    const availableTranscript = String(
      consult.rawTranscript
      || (consult._preReprocessSnapshot && consult._preReprocessSnapshot.rawTranscript)
      || joinStage1SegmentsText(consult._stage1CompletedSegments)
      || ''
    ).trim();

    if (!availableTranscript && !String(consult.quickNotes || '').trim() && !String(consult.preTranscribedExamsText || '').trim()) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.className = 'missing-finder-status is-not-found';
        statusEl.textContent = 'Este atendimento não possui transcrição literal nem anotações salvas neste computador. Clique em "Re-transcrever áudio" acima se o áudio original estiver disponível.';
      }
      return;
    }

    if (typeof window.buildSurgicalCompletionPrompt !== 'function') {
      showToast('Função de busca na transcrição indisponível. Recarregue a página.', 'error');
      return;
    }

    isCompletingMissingInfo = true;
    const origTargetedLabel = btnTargeted ? btnTargeted.textContent : 'Buscar e completar';
    const origAutoLabel = btnAuto ? btnAuto.textContent : 'Vasculhar tudo que faltou';
    if (btnTargeted) {
      btnTargeted.disabled = true;
      if (!isAutoScan) btnTargeted.textContent = 'Buscando...';
    }
    if (btnAuto) {
      btnAuto.disabled = true;
      if (isAutoScan) btnAuto.textContent = 'Vasculhando...';
    }
    if (statusEl) {
      statusEl.style.display = 'block';
      statusEl.className = 'missing-finder-status';
      statusEl.textContent = userQuery
        ? `Procurando "${userQuery}" na transcrição literal e inserindo na evolução...`
        : 'Vasculhando 100% da transcrição literal em busca de informações omitidas...';
    }

    try {
      const tpl = state.templates[consult.templateId] || window.DEFAULT_TEMPLATES[consult.templateId] || window.DEFAULT_TEMPLATES.geral;
      const prompt = window.buildSurgicalCompletionPrompt({
        currentEvolutionText,
        rawTranscript: availableTranscript,
        quickNotes: consult.quickNotes || '',
        preTranscribedExamsText: consult.preTranscribedExamsText || '',
        zScoreSummary: consult.zScoreSummary || '',
        template: tpl,
        userQuery
      });

      const body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 65536,
          responseMimeType: 'application/json'
        }
      };

      const { responseJson } = await callGeminiWithFallbackAndRetry(body, apiKey, null, {
        preferFullModel: true,
        allowGemmaFallback: true,
        thinkingBudget: 1024,
        fastTimeoutMs: 90000,
        overallTimeoutMs: 180000
      });

      addDailyTokenUsage(responseJson?.usageMetadata?.totalTokenCount || 900);
      const rawReply = extractGeminiCandidateText(responseJson);
      const parsed = parseGeminiEvolutionResponse(rawReply);

      const unfoundItems = Array.isArray(parsed.itens_nao_encontrados_no_audio)
        ? parsed.itens_nao_encontrados_no_audio.map(x => String(x || '').trim()).filter(Boolean)
        : [];
      const summaryMsg = String(parsed.resumo_do_que_foi_adicionado || '').trim();

      if (parsed.encontrou_informacao === false || !parsed.evolucao_completa || String(parsed.evolucao_completa).trim().length < 20) {
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.className = 'missing-finder-status is-not-found';
          statusEl.textContent = summaryMsg || (userQuery
            ? `Não foi encontrada menção sobre "${userQuery}" na transcrição literal ou anotações (nada foi inventado).`
            : 'Nenhuma informação adicional encontrada na transcrição literal para acrescentar.');
        }
        return;
      }

      let candidateEvo = String(parsed.evolucao_completa || '').trim();
      // Protege cabeçalho ## e linhas # se o modelo os omitiu acidentalmente
      const prevSubjSplit = currentEvolutionText.match(/^([\s\S]*?)((?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?SUBJETIVO\b[\s\S]*)$/i);
      const candSubjSplit = candidateEvo.match(/^([\s\S]*?)((?:^|\n)\s*(?:#+\s*|\*\*?)?(?:\d+[\.\-\)]\s*)?SUBJETIVO\b[\s\S]*)$/i);
      if (prevSubjSplit && candSubjSplit) {
        const prevHeader = prevSubjSplit[1].trim();
        const candHeader = candSubjSplit[1].trim();
        const hasHashLines = (s) => /(?:^|\n)\s*#(?![#])\s*\S/.test(s);
        if (hasHashLines(prevHeader) && !hasHashLines(candHeader)) {
          candidateEvo = `${prevHeader}\n\n${candSubjSplit[2].trimStart()}`;
        }
      }

      const { cleanText, codes } = cleanAndExtractCidFromEvolution(
        candidateEvo,
        consult.cidCiapCodes || [],
        consult.templateId,
        consult.previousConsultationText || '',
        consult.soapSubtypeHeader || '',
        consult.patientAge || '',
        consult.patientSex || '',
        availableTranscript,
        consult.vdVisitDate || '',
        consult.quickNotes || '',
        consult.zScoreSummary || '',
        Boolean(consult.examFileCount > 0 || consult.preTranscribedExamsText),
        consult.preTranscribedExamsText || '',
        getPosteriorFlagForConsult(consult),
        consult.posteriorDateStr || '',
        consult.posteriorTimeStr || ''
      );

      // Segurança anti-truncamento: nunca substitui por texto encurtado acidentalmente
      if (currentEvolutionText.length >= 120 && cleanText.trim().length < Math.floor(currentEvolutionText.length * 0.85)) {
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.className = 'missing-finder-status is-not-found';
          statusEl.textContent = 'A atualização retornou mais curta que a evolução atual e foi descartada por segurança para não apagar dados. Tente especificar melhor o item buscado.';
        }
        return;
      }

      if (cleanText.trim() === currentEvolutionText.trim()) {
        if (statusEl) {
          statusEl.style.display = 'block';
          statusEl.className = 'missing-finder-status is-not-found';
          statusEl.textContent = summaryMsg || 'Os fatos encontrados na transcrição já constavam integralmente nesta evolução.';
        }
        return;
      }

      // Salva backup antes de aplicar no editor
      const prevBackups = Array.isArray(consult.evolutionBackups) ? consult.evolutionBackups : [];
      if (currentEvolutionText.length >= 20) {
        consult.evolutionBackups = [{ at: Date.now(), text: currentEvolutionText }, ...prevBackups].slice(0, 5);
      }
      consult.evolutionText = cleanText;
      consult.cidCiapCodes = Array.isArray(codes) ? codes : (consult.cidCiapCodes || []);
      consult.soapParts = {
        subjetivo: extractSectionFromText(cleanText, 'subjetivo'),
        objetivo: extractSectionFromText(cleanText, 'objetivo'),
        exames: extractSectionFromText(cleanText, 'exames'),
        avaliacao: extractSectionFromText(cleanText, 'avaliacao'),
        conduta: extractSectionFromText(cleanText, 'conduta'),
        plano: extractSectionFromText(cleanText, 'plano')
      };
      consult.auditAlerts = mergePipelineAndFieldAuditAlerts(consult.auditAlerts, cleanText, consult.templateId);
      consult.updatedAt = Date.now();
      await saveConsultationFields(consult.id, (cur) => {
        cur.evolutionBackups = consult.evolutionBackups;
        cur.evolutionText = consult.evolutionText;
        cur.cidCiapCodes = consult.cidCiapCodes;
        cur.soapParts = consult.soapParts;
        cur.auditAlerts = mergePipelineAndFieldAuditAlerts(cur.auditAlerts, cleanText, cur.templateId);
        cur.updatedAt = consult.updatedAt;
      }, consult);

      if (editor) editor.value = cleanText;
      updateVdPendenciesConvertButtonVisibility(cleanText);
      const btnRestoreVer = document.getElementById('btnRestorePrevVersion');
      if (btnRestoreVer) btnRestoreVer.style.display = 'inline-flex';

      const auditBox = document.getElementById('auditAlertsBox');
      if (auditBox) {
        if (consult.auditAlerts && consult.auditAlerts.length > 0) {
          auditBox.style.display = 'block';
          auditBox.innerHTML = `<strong>⚠️ Revisão de Campos Obrigatórios:</strong> ${consult.auditAlerts.map(a => `<span class="audit-tag" style="background:#fee2e2;border:1px solid #ef4444;color:#991b1b;font-weight:700;">${escapeHtml(a)}</span>`).join(' ')}`;
        } else {
          auditBox.style.display = 'none';
        }
      }

      refreshCopilotContextSummaries('modal', consult);
      await refreshQueueSidebar();

      if (unfoundItems.length === 0 && queryEl && !isAutoScan) {
        queryEl.value = '';
      }
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.className = 'missing-finder-status is-found';
        const missingNote = unfoundItems.length > 0 ? ` Não encontrado no áudio: ${unfoundItems.join(', ')}.` : '';
        statusEl.textContent = `${summaryMsg || 'Informações encontradas e inseridas na evolução.'}${missingNote} Use "Versão anterior" acima se quiser desfazer.`;
      }
      showToast('Evolução atualizada com os dados encontrados na transcrição!', 'success');
    } catch (err) {
      if (statusEl) {
        statusEl.style.display = 'block';
        statusEl.className = 'missing-finder-status is-not-found';
        statusEl.textContent = `Não foi possível concluir a busca agora: ${err?.message || 'falha de conexão'}`;
      }
    } finally {
      isCompletingMissingInfo = false;
      if (btnTargeted) {
        btnTargeted.disabled = false;
        btnTargeted.textContent = origTargetedLabel;
      }
      if (btnAuto) {
        btnAuto.disabled = false;
        btnAuto.textContent = origAutoLabel;
      }
    }
  }

  function bindMissingInfoFinderEvents() {
    document.getElementById('btnSearchMissingTargeted')?.addEventListener('click', () => {
      completeMissingInfoFromTranscript(false);
    });
    document.getElementById('btnSearchAllMissingAuto')?.addEventListener('click', () => {
      completeMissingInfoFromTranscript(true);
    });
    document.getElementById('missingInfoQueryInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        completeMissingInfoFromTranscript(false);
      }
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = reader.result || '';
        const base64 = res.includes(',') ? res.split(',')[1] : res;
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function sleep(ms) {
    return new Promise(r => setTimeout(r, ms));
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  if (typeof window !== 'undefined' && window.__UBS_ENABLE_TEST_HOOKS__ === true) {
    window.__UBS_TEST_HOOKS__ = {
      callGeminiWithFallbackAndRetry,
      buildModelKeyPlan,
      splitLongAudioBlobsForGeminiStage1,
      STAGE1_WAV_SAMPLE_RATE,
      STAGE1_WAV_SEGMENT_SECONDS,
      STAGE1_WAV_OVERLAP_SECONDS,
      diagnoseStage1SegmentIncompleteness,
      evaluateStage1SegmentDensity,
      buildStage1SegmentSummary,
      snapshotActiveCooldowns,
      setPairCooldown,
      getPairCooldownInfo,
      clearPairCooldown,
      getStage1HealthyPairTtlMs,
      recordLastHealthyStage1Pair,
      invalidateLastHealthyStage1Pair,
      getTechnicalErrorsForTest: () => [...recentTechnicalErrors],
      callGeminiLiveWebSocket,
      validateGeminiResponse,
      joinStage1SegmentsText,
      parseGeminiEvolutionResponse,
      computeAudioSpeechMetrics,
      shouldSkipWhisperSilentSegment,
      computeTranscriptAnchorHash,
      mergePipelineAndFieldAuditAlerts,
      formatRawTranscriptSummaryText,
      normalizeTranscriptSpeakerLabels,
      renderFormattedRawTranscript,
      buildBugReportMarkdown,
      cleanAndExtractCidFromEvolution,
      enforcePreviousHeaderAndExams,
      summarizeAuditAlertsForBugReport,
      getFallbackEventsForTest: () => [...recentFallbackEvents],
      processSingleConsultationWithGemini,
      processQueueInBackground,
      transcribeAudioBlobsWithLocalWhisper,
      uploadLargeFileToGeminiFileAPI,
      estimateRequestTokens,
      shouldStripToolsForModel,
      computeAttemptTimeoutMs,
      computeEscalatedOverloadCooldownMs,
      loadPersistedRoutingState,
      persistRoutingState,
      detectHighDoseDipironaAlert,
      scoreGeminiModelPriority,
      buildStage2MedicalSystemInstruction,
      getPacificQuotaDateString,
      getModelDailyLimit,
      MODEL_QUOTA_CATALOG,
      renderApiKeysQuotaDashboard,
      recordKeyModelUsage,
      issueConsultationRunToken,
      invalidateConsultationRunToken,
      isRunTokenStillValid,
      saveConsultationFields,
      triggerReprocessCurrent: () => triggerReprocessCurrentRef && triggerReprocessCurrentRef(),
      retranscribeConsultationAudioById: (...args) => retranscribeConsultationAudioByIdRef && retranscribeConsultationAudioByIdRef(...args),
      getTodayConsultationsForBatch,
      runTodayBatchReprocess,
      cancelTodayBatchReprocess,
      getBatchReprocessStateForTest: () => ({ ...batchReprocessState }),
      setWhisperCapsForTest: (caps) => { whisperCachedCaps = caps; },
      getStateForTest: () => state,
      getInternalState: () => ({
        pairCooldownUntil,
        pairOverloadStreak,
        globalUnavailableModels,
        lastHealthyPair,
        lastHealthyStage1Pair,
        lastHealthyStage2Pair,
        geminiFileUriCacheBySignatureAndKey,
        uploadedFileSourceByUri,
        activeProcessingConsultId,
        latestRunTokenByConsultId,
        state
      }),
      resetTestState: () => {
        Object.keys(pairCooldownUntil).forEach(k => delete pairCooldownUntil[k]);
        Object.keys(pairOverloadStreak).forEach(k => delete pairOverloadStreak[k]);
        Object.keys(modelCooldownUntil).forEach(k => delete modelCooldownUntil[k]);
        Object.keys(cachedDiscoveredModelsByKey).forEach(k => delete cachedDiscoveredModelsByKey[k]);
        Object.keys(cachedEmergencyLiveModelsByKey).forEach(k => delete cachedEmergencyLiveModelsByKey[k]);
        Object.keys(cachedEmergencyGemmaModelsByKey).forEach(k => delete cachedEmergencyGemmaModelsByKey[k]);
        Object.keys(lastGemmaCallAtByKey).forEach(k => delete lastGemmaCallAtByKey[k]);
        globalUnavailableModels.clear();
        geminiFileUriCacheBySignatureAndKey.clear();
        uploadedFileSourceByUri.clear();
        lastHealthyPair.keyHash = '';
        lastHealthyPair.model = '';
        lastHealthyPair.updatedAt = 0;
        lastHealthyStage1Pair.keyHash = '';
        lastHealthyStage1Pair.model = '';
        lastHealthyStage1Pair.updatedAt = 0;
        lastHealthyStage1Pair.elapsedMs = 0;
        lastHealthyStage2Pair.keyHash = '';
        lastHealthyStage2Pair.model = '';
        lastHealthyStage2Pair.updatedAt = 0;
        lastHealthyStage2Pair.elapsedMs = 0;
        try {
          localStorage.removeItem(STAGE1_HEALTHY_PAIR_STORAGE_KEY);
          localStorage.removeItem(STAGE2_HEALTHY_PAIR_STORAGE_KEY);
          localStorage.removeItem(PAIR_OVERLOAD_STATE_STORAGE_KEY);
        } catch (_) {}
        cancelledConsultIds.clear();
        latestRunTokenByConsultId.clear();
        recentFallbackEvents.length = 0;
        recentTechnicalErrors.length = 0;
        activeProcessingConsultId = null;
        activeProcessingAbortController = null;
        activeProcessingRunToken = null;
        state.queueRunning = false;
        batchReprocessState.running = false;
        batchReprocessState.cancelRequested = false;
        batchReprocessState.mode = '';
        batchReprocessState.total = 0;
        batchReprocessState.currentIndex = 0;
        batchReprocessState.updated = 0;
        batchReprocessState.skipped = 0;
        batchReprocessState.failed = 0;
        batchReprocessState.currentConsultId = null;
        batchReprocessState.currentPatientLabel = '';
        batchReprocessState.lastSummary = null;
      }
    };
  }
})();
