// ============================================================================
// TESTES SINTÉTICOS DE ROTEAMENTO, PAYLOAD E PARSER *-transcribe (node e jsc)
// Sem chaves de API e sem dados reais de pacientes.
// ============================================================================

(function() {
  const isNode = (typeof process !== 'undefined' && process.versions && process.versions.node);

  if (typeof globalThis.console === 'undefined') {
    const out = (...args) => print(args.map(a => String(a)).join(' '));
    globalThis.console = { log: out, info: out, warn: function() {}, error: out };
  }

  let readTextFile;
  let execFile;
  let exitWithCode;

  if (isNode) {
    const fs = require('fs');
    const path = require('path');
    const vm = require('vm');
    const rootDir = path.resolve(__dirname, '..');
    readTextFile = (relPath) => fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    execFile = (relPath) => {
      const code = readTextFile(relPath);
      vm.runInThisContext(code, { filename: relPath });
    };
    exitWithCode = (code) => process.exit(code);
  } else {
    readTextFile = (relPath) => readFile(relPath);
    execFile = (relPath) => load(relPath);
    exitWithCode = (code) => {
      if (code !== 0) throw new Error(`Test suite failed with exit code ${code}`);
    };
  }

  globalThis.window = globalThis;
  globalThis.self = globalThis;
  if (typeof globalThis.addEventListener !== 'function') globalThis.addEventListener = function() {};
  if (typeof globalThis.document === 'undefined') {
    globalThis.document = {
      addEventListener: function() {},
      getElementById: function() { return null; },
      querySelector: function() { return null; },
      querySelectorAll: function() { return []; }
    };
  }
  if (typeof globalThis.localStorage === 'undefined') {
    globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  }
  if (typeof globalThis.navigator === 'undefined') globalThis.navigator = { userAgent: 'test' };
  if (typeof globalThis.location === 'undefined') globalThis.location = { href: 'http://localhost/', hostname: 'localhost' };

  execFile('templates.js');
  execFile('app.js');

  const api = globalThis.window.__geminiRouting;
  const appSource = readTextFile('app.js');

  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      passed++;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`FAIL: ${name} -> ${err && err.message ? err.message : String(err)}`);
    }
  }

  function assert(cond, msg) {
    if (!cond) throw new Error(msg || 'Assertion failed');
  }

  function assertEqual(actual, expected, msg) {
    if (actual !== expected) {
      throw new Error(`${msg || 'Mismatch'}\n  Esperado: ${JSON.stringify(expected)}\n  Obtido:   ${JSON.stringify(actual)}`);
    }
  }

  // 1. Parser multi-parts do gemini-transcribe-1 + fallback para audioTranscription.text
  test('Parser concatena múltiplos parts do gemini-transcribe-1 e ignora thought', () => {
    const resp3Parts = {
      candidates: [{
        content: {
          parts: [
            { text: 'Primeira frase sintética.', audioTranscription: { text: 'Primeira frase sintética.' } },
            { text: 'Segunda frase sintética.', audioTranscription: { text: 'Segunda frase sintética.' } },
            { text: 'Terceira frase sintética.', audioTranscription: { text: 'Terceira frase sintética.' } }
          ]
        }
      }]
    };
    assertEqual(
      api.extractGeminiCandidateText(resp3Parts),
      'Primeira frase sintética.\nSegunda frase sintética.\nTerceira frase sintética.',
      'Deve unir todas as 3 frases com quebra de linha'
    );

    const respFallback = {
      candidates: [{
        content: {
          parts: [
            { thought: true, text: 'raciocínio interno ignorado' },
            { audioTranscription: { text: 'Segmento via audioTranscription.' } },
            { text: '   ', audioTranscription: { text: 'Segundo segmento via fallback.' } },
            { text: 'Terceiro segmento normal.' }
          ]
        }
      }]
    };
    assertEqual(
      api.extractGeminiCandidateText(respFallback),
      'Segmento via audioTranscription.\nSegundo segmento via fallback.\nTerceiro segmento normal.',
      'Deve ignorar thought e usar audioTranscription.text quando text estiver ausente/vazio'
    );
  });

  // 2. Ordem da Etapa 1: gemini-transcribe-1 -> gemini-3.5-transcribe -> principais -> *-lite
  test('Ordem da Etapa 1 inicia por gemini-transcribe-1 -> gemini-3.5-transcribe -> principais -> *-lite', () => {
    const queue = api.buildModelQueueForStage({
      stage: 'stage1',
      discoveredModels: [
        'gemini-4-neon',
        'gemini-4-carbon',
        'gemini-3.1-pro',
        'gemini-2-flash',
        'gemini-2-flash-lite',
        'gemini-helium',
        'gemini-4-helium',
        'gemini-4-hydrogen',
        'gemini-transcribe-1',
        'gemini-3.5-transcribe',
        'gemini-3.5-flash-lite'
      ],
      rememberedModel: 'gemini-3.5-flash-lite',
      preferredModel: 'gemini-3.5-flash-lite'
    });

    assertEqual(queue[0], 'gemini-transcribe-1', '1º da Etapa 1 deve ser gemini-transcribe-1');
    assertEqual(queue[1], 'gemini-3.5-transcribe', '2º da Etapa 1 deve ser gemini-3.5-transcribe');

    // Nenhum modelo 0/0 pode entrar
    for (const blocked of ['gemini-4-neon', 'gemini-4-carbon', 'gemini-3.1-pro', 'gemini-2-flash', 'gemini-2-flash-lite']) {
      assert(!queue.includes(blocked), `Modelo 0/0 não deve entrar na fila: ${blocked}`);
    }

    // Todos os principais devem aparecer antes de qualquer *-lite
    const firstLiteIdx = queue.findIndex(m => m.includes('lite'));
    assert(firstLiteIdx > 1, 'Modelos *-lite devem existir apenas no final da fila');
    for (const primary of ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-helium', 'gemini-4-helium']) {
      const idx = queue.indexOf(primary);
      assert(idx >= 2 && idx < firstLiteIdx, `${primary} deve estar entre os principais e antes de *-lite (idx=${idx}, firstLiteIdx=${firstLiteIdx})`);
    }
    for (let i = firstLiteIdx; i < queue.length; i++) {
      assert(queue[i].includes('lite'), `Após firstLiteIdx só podem haver modelos *-lite, encontrado: ${queue[i]}`);
    }

    // Mesmo com rememberedModel = Flash, não pode furar a fila de *-transcribe na Etapa 1
    const queueWithFlashRemembered = api.buildModelQueueForStage({
      stage: 'stage1',
      rememberedModel: 'gemini-3.8-flash'
    });
    assertEqual(queueWithFlashRemembered[0], 'gemini-transcribe-1', 'Flash lembrado não pode furar gemini-transcribe-1 na Etapa 1');
    assertEqual(queueWithFlashRemembered[1], 'gemini-3.5-transcribe', 'Flash lembrado não pode furar gemini-3.5-transcribe na Etapa 1');
  });

  // 3. Payload limpo de *-transcribe contendo apenas inlineData (sem systemInstruction / thinkingConfig / prompt longo)
  test('Payload de *-transcribe contém apenas inlineData de áudio', () => {
    const rawStage1Body = {
      systemInstruction: { parts: [{ text: 'Instrução longa de sistema.' }] },
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'audio/webm', data: 'U0FNUExFX0FVRElPX0JBU0U2NA==' } },
          { text: 'Prompt longo de transcrição literal...' }
        ]
      }],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens: 65536,
        thinkingConfig: { thinkingBudget: 512 }
      }
    };
    const cleanPayload = api.buildTranscribePayload(rawStage1Body);
    const topKeys = Object.keys(cleanPayload).sort();
    assertEqual(JSON.stringify(topKeys), JSON.stringify(['contents']), 'Deve conter apenas a chave contents');
    assert(!('systemInstruction' in cleanPayload), 'Não deve incluir systemInstruction');
    assert(!('generationConfig' in cleanPayload), 'Não deve incluir generationConfig/thinkingConfig');
    assertEqual(cleanPayload.contents.length, 1, 'contents deve ter 1 item');
    assertEqual(cleanPayload.contents[0].parts.length, 1, 'parts deve conter apenas o áudio');
    assertEqual(cleanPayload.contents[0].parts[0].inlineData.mimeType, 'audio/webm', 'Deve preservar mimeType original sem forçar WAV');
    assertEqual(cleanPayload.contents[0].parts[0].inlineData.data, 'U0FNUExFX0FVRElPX0JBU0U2NA==', 'Deve preservar base64 original');
    assert(!('text' in cleanPayload.contents[0].parts[0]), 'Não deve incluir prompt de texto');
  });

  // 4. Ordem da Etapa 2 incluindo gemini-helium e gemini-4-helium antes de qualquer *-lite
  test('Ordem da Etapa 2 inclui gemini-helium e gemini-4-helium antes de qualquer *-lite', () => {
    const queue = api.buildModelQueueForStage({
      stage: 'stage2',
      discoveredModels: [
        'gemini-transcribe-1',
        'gemini-3.5-transcribe',
        'gemini-4-neon',
        'gemini-4-carbon',
        'gemini-3.1-pro',
        'gemini-2-flash',
        'gemini-2-flash-lite',
        'gemini-helium',
        'gemini-4-helium',
        'gemini-4-hydrogen'
      ],
      rememberedModel: 'gemini-3.5-flash-lite'
    });

    assert(!queue.includes('gemini-transcribe-1'), 'Etapa 2 não deve usar gemini-transcribe-1');
    assert(!queue.includes('gemini-3.5-transcribe'), 'Etapa 2 não deve usar gemini-3.5-transcribe');
    for (const blocked of ['gemini-4-neon', 'gemini-4-carbon', 'gemini-3.1-pro', 'gemini-2-flash', 'gemini-2-flash-lite']) {
      assert(!queue.includes(blocked), `Modelo 0/0 não deve entrar na Etapa 2: ${blocked}`);
    }

    const firstLiteIdx = queue.findIndex(m => m.includes('lite'));
    assert(firstLiteIdx >= 6, `Devem existir ao menos 6 modelos principais antes de *-lite (firstLiteIdx=${firstLiteIdx})`);
    for (const primary of ['gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3-flash-preview', 'gemini-helium', 'gemini-4-helium']) {
      const idx = queue.indexOf(primary);
      assert(idx >= 0 && idx < firstLiteIdx, `${primary} deve estar antes de qualquer *-lite na Etapa 2 (idx=${idx}, firstLiteIdx=${firstLiteIdx})`);
    }
    assert(!queue[0].includes('lite'), 'rememberedModel *-lite não pode furar a fila da Etapa 2');
  });

  // 5. Avisos de fallback *-lite e marcação explícita de stage em app.js
  test('app.js conecta stage1/stage2 explicitamente e mantém alertas de fallback *-lite', () => {
    assert(/stage:\s*'stage1'/.test(appSource), 'Chamadas da Etapa 1 devem informar stage: "stage1"');
    assert(/stage:\s*'stage2'/.test(appSource), 'Chamadas da Etapa 2 devem informar stage: "stage2"');
    assert(/stage1LiteModelUsed/.test(appSource) && /stage2LiteModelUsed/.test(appSource), 'Deve registrar fallback *-lite em alertas de auditoria');
    assert(/Fallback de emerg[êe]ncia:/.test(appSource), 'Deve exibir toast de fallback de emergência para *-lite');
    assert(/!lower\.includes\('lite'\)/.test(appSource), 'rememberWorkingModelForKey não pode fixar *-lite em cache');
  });

  // 6. fileData preservado, zero mutação do payload original e fallback 400/404 em *-transcribe
  test('buildTranscribePayload preserva fileData sem mutar original e *-transcribe faz fallback em 400/404', () => {
    const originalBody = {
      systemInstruction: { parts: [{ text: 'Instrução de sistema intacta.' }] },
      contents: [{
        role: 'user',
        parts: [
          { inlineData: { mimeType: 'audio/webm', data: 'QVVESU8x' } },
          { fileData: { mimeType: 'audio/mp4', fileUri: 'https://generativelanguage.googleapis.com/v1beta/files/synth-123' } },
          { text: 'Prompt longo que deve permanecer no original.' }
        ]
      }],
      generationConfig: {
        temperature: 0.0,
        maxOutputTokens: 65536,
        thinkingConfig: { thinkingBudget: 512 }
      }
    };
    const snapshotBefore = JSON.stringify(originalBody);
    const clean = api.buildTranscribePayload(originalBody);
    const snapshotAfter = JSON.stringify(originalBody);

    assertEqual(snapshotAfter, snapshotBefore, 'buildTranscribePayload não pode mutar o payload original');
    assertEqual(clean.contents[0].parts.length, 2, 'Deve preservar inlineData e fileData e remover texto');
    assertEqual(clean.contents[0].parts[0].inlineData.mimeType, 'audio/webm', 'inlineData preservado');
    assertEqual(clean.contents[0].parts[1].fileData.fileUri, 'https://generativelanguage.googleapis.com/v1beta/files/synth-123', 'fileData preservado');
    assert(clean.contents[0].parts.every(p => !('text' in p)), 'Nenhuma parte de texto deve ir para *-transcribe');
    assert(originalBody.contents[0].parts.some(p => 'text' in p), 'Próximo modelo Flash ainda recebe prompt completo');

    const act400 = api.classifyTranscribeFallbackAction('gemini-transcribe-1', 400, 'Invalid argument');
    assert(act400.shouldFallback === true && act400.disableModel === false, 'HTTP 400 em *-transcribe deve cair para próximo modelo sem desabilitar');
    const act404 = api.classifyTranscribeFallbackAction('gemini-transcribe-1', 404, 'Model not found');
    assert(act404.shouldFallback === true && act404.disableModel === true, 'HTTP 404 em *-transcribe deve cair para próximo modelo e desabilitar');
    const actApiKey = api.classifyTranscribeFallbackAction('gemini-transcribe-1', 400, 'API key not valid');
    assert(actApiKey.shouldFallback === false, 'Erro de API key não deve ser mascarado como fallback simples do modelo');
    const actFlash = api.classifyTranscribeFallbackAction('gemini-3.8-flash', 400, 'Invalid argument');
    assert(actFlash.shouldFallback === false, 'Helper só deve aplicar regra específica para *-transcribe');

    assert(/classifyTranscribeFallbackAction\(model,\s*res\.status,\s*errMsg\)/.test(appSource), 'callGeminiWithFallbackAndRetry deve usar classifyTranscribeFallbackAction');
  });

  // 7. Ruído constante de consultório não é contado como fala longa (piso adaptativo)
  test('Ruído constante não é contado como fala longa pelo piso adaptativo', () => {
    const sr = 16000;
    const durationSec = 30;
    const pcm = new Float32Array(sr * durationSec);
    let seed = 1337;
    for (let i = 0; i < pcm.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = ((seed / 4294967296) * 2 - 1) * 0.008;
      const hum = Math.sin((2 * Math.PI * 120 * i) / sr) * 0.007;
      pcm[i] = white + hum;
    }

    const metrics = api.computeAudioSpeechMetrics(pcm, sr);
    assert(metrics.noiseFloorRms > 0.005, `Esperado noiseFloorRms > 0.005 para ruído constante (obtido ${metrics.noiseFloorRms})`);
    assert(metrics.speechThresholdRms > metrics.noiseFloorRms * 2, 'speechThresholdRms deve superar noiseFloorRms * 2');
    assert(metrics.activeSpeechSec < 1.5, `Ruído constante não deve gerar fala longa (obtido ${metrics.activeSpeechSec}s)`);
    assertEqual(metrics.hasLikelySpeech, false, 'Ruído constante deve classificar hasLikelySpeech = false');

    const check = api.shouldRunStage1ConfirmatoryCheck({
      segText: '',
      activeSpeechSec: metrics.activeSpeechSec,
      durationSec,
      hasLikelySpeech: metrics.hasLikelySpeech
    });
    assertEqual(check.shouldConfirm, false, 'Trecho classificado como ruído constante não deve disparar checagem confirmatória');
  });

  // 8. Rajadas de fala sobre ruído constante (e fala baixa sobre silêncio) são detectadas
  test('Rajadas de fala são detectadas sobre ruído constante e silêncio', () => {
    const sr = 16000;
    const durationSec = 30;
    const pcm = new Float32Array(sr * durationSec);
    let seed = 4242;
    for (let i = 0; i < pcm.length; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = ((seed / 4294967296) * 2 - 1) * 0.008;
      const hum = Math.sin((2 * Math.PI * 120 * i) / sr) * 0.007;
      pcm[i] = white + hum;
    }
    const burstStarts = [2, 9, 16, 23];
    for (let b = 0; b < burstStarts.length; b++) {
      const start = burstStarts[b] * sr;
      const end = (burstStarts[b] + 2) * sr;
      for (let i = start; i < end; i++) {
        const t = (i - start) / sr;
        const env = 0.7 + 0.3 * Math.sin(2 * Math.PI * 4 * t);
        pcm[i] += env * (Math.sin(2 * Math.PI * 260 * t) * 0.045 + Math.sin(2 * Math.PI * 520 * t) * 0.025);
      }
    }

    const metrics = api.computeAudioSpeechMetrics(pcm, sr);
    assert(metrics.activeSpeechSec >= 6 && metrics.activeSpeechSec <= 10, `Esperado entre 6s e 10s de fala detectada (obtido ${metrics.activeSpeechSec}s)`);
    assertEqual(metrics.hasLikelySpeech, true, 'Rajadas de fala sobre ruído devem marcar hasLikelySpeech = true');

    // Fala baixa sobre silêncio quase absoluto
    const quietPcm = new Float32Array(sr * 12);
    for (let i = 0; i < quietPcm.length; i++) {
      quietPcm[i] = Math.sin(2 * Math.PI * 60 * i / sr) * 0.0002;
    }
    for (let i = 4 * sr; i < 8 * sr; i++) {
      const t = i / sr;
      quietPcm[i] += Math.sin(2 * Math.PI * 300 * t) * 0.007;
    }
    const quietMetrics = api.computeAudioSpeechMetrics(quietPcm, sr);
    assert(quietMetrics.activeSpeechSec >= 3, `Fala baixa sobre silêncio deve ser detectada (obtido ${quietMetrics.activeSpeechSec}s)`);
    assertEqual(quietMetrics.hasLikelySpeech, true, 'Fala baixa sobre silêncio deve marcar hasLikelySpeech = true');
  });

  // 9. Vazio confirmado nos dois modelos não lança exceção, registra aviso e avança
  test('Vazio confirmado nos dois modelos não lança exceção e avança para próxima parte', () => {
    const queue = api.buildModelQueueForStage({
      stage: 'stage1',
      discoveredModels: ['gemini-transcribe-1', 'gemini-3.5-transcribe', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
    });
    assertEqual(api.pickStage1ConfirmatoryModel(queue, 'gemini-transcribe-1'), 'gemini-3.5-transcribe', 'Confirmação deve usar o próximo elegível da Etapa 1');
    assertEqual(api.pickStage1ConfirmatoryModel(['gemini-3.8-flash', 'gemini-3.5-flash-lite'], 'gemini-transcribe-1'), 'gemini-3.8-flash', 'Sem segundo *-transcribe deve usar Flash principal');
    assertEqual(api.pickStage1ConfirmatoryModel(['gemini-transcribe-1', 'gemini-3.5-flash-lite'], 'gemini-transcribe-1'), '', 'Nunca deve forçar *-lite como modelo confirmatório');

    const check = api.shouldRunStage1ConfirmatoryCheck({
      segText: '',
      activeSpeechSec: 12,
      durationSec: 180,
      hasLikelySpeech: true
    });
    assertEqual(check.shouldConfirm, true, 'Suspeita de fala com vazio deve acionar 1 checagem confirmatória');

    const outcome1 = api.resolveStage1SegmentResult({
      partIndex: 0,
      totalParts: 2,
      primaryText: '',
      primaryFinishReason: 'STOP',
      confirmatoryText: '',
      confirmatoryFinishReason: 'STOP',
      ranConfirmatory: true
    });
    assertEqual(outcome1.status, 'silence', 'Vazio confirmado deve virar status silence sem lançar erro');
    assertEqual(outcome1.savedValue, api.STAGE1_SILENCE_SENTINEL, 'Deve salvar sentinel de silêncio');
    assert(outcome1.warning.indexOf('Parte 1/2 sem fala audível — ignorada') !== -1, `Aviso discreto inesperado: ${outcome1.warning}`);

    const outcome2 = api.resolveStage1SegmentResult({
      partIndex: 1,
      totalParts: 2,
      primaryText: '[PACIENTE]: Retorno para avaliação de exames.',
      primaryFinishReason: 'STOP',
      ranConfirmatory: false
    });
    const combined = api.joinStage1SegmentsText([outcome1.savedValue, outcome2.savedValue]);
    assert(combined.indexOf('Retorno para avaliação de exames.') !== -1, 'Parte 2/2 deve ser preservada após parte 1/2 ignorada');
    assert(combined.indexOf(api.STAGE1_SILENCE_SENTINEL) === -1, 'Sentinel não deve vazar para a transcrição final');

    assert(!/tem fala aud[íi]vel/.test(appSource), 'Mensagem fatal antiga "tem fala audível" deve ter sido removida');
    assert(!/mas o modelo n[ãa]o devolveu transcri[çc][ãa]o/.test(appSource), 'Erro fatal antigo de vazio confirmado deve ter sido removido');
    assert(/excludeLite:\s*true/.test(appSource), 'Checagem confirmatória deve impedir fallback forçado para *-lite');
    assert(/resolveStage1SegmentResult\(/.test(appSource), 'Loop da Etapa 1 deve usar resolveStage1SegmentResult');
  });

  // 10. Fala recuperada na checagem confirmatória é aproveitada
  test('Fala recuperada na checagem confirmatória é aproveitada', () => {
    const check = api.shouldRunStage1ConfirmatoryCheck({
      segText: '',
      activeSpeechSec: 10,
      durationSec: 120,
      hasLikelySpeech: true
    });
    assertEqual(check.shouldConfirm, true, 'Deve acionar checagem confirmatória quando há suspeita de fala e vazio');

    const recovered = '[MÉDICO]: Bom dia, como passou a semana?\n[PACIENTE]: Bem melhor da pressão.';
    const outcome = api.resolveStage1SegmentResult({
      partIndex: 0,
      totalParts: 2,
      primaryText: '',
      primaryFinishReason: 'STOP',
      confirmatoryText: recovered,
      confirmatoryFinishReason: 'STOP',
      ranConfirmatory: true
    });
    assertEqual(outcome.status, 'transcribed', 'Fala recuperada deve ser marcada como transcribed');
    assertEqual(outcome.recoveredByConfirmatory, true, 'Deve sinalizar recuperação na checagem confirmatória');
    assertEqual(outcome.warning, '', 'Fala recuperada não deve gerar aviso de silêncio');
    const joined = api.joinStage1SegmentsText([outcome.savedValue]);
    assert(joined.indexOf('Bom dia, como passou a semana?') !== -1 && joined.indexOf('Bem melhor da pressão.') !== -1, 'Transcrição recuperada deve ser preservada na junção final');
  });

  // 11. Blindagem contra travamento em áudio longo de VD (File API >14MB, timeouts, polling ACTIVE e sem Content-Length proibido)
  test('Áudio longo de VD usa File API >14MB e possui proteções contra travamento', () => {
    assertEqual(api.GEMINI_INLINE_AUDIO_MAX_BYTES, 14 * 1024 * 1024, 'Limite inline deve ser 14 MiB');
    assertEqual(api.shouldUseGeminiFileApiForBlob(19602000), true, 'Áudio VD ~19,6 MB deve ir obrigatoriamente para File API');
    assertEqual(api.shouldUseGeminiFileApiForBlob(5760000), false, 'Bloco WAV de 3 min (~5,76 MB) deve permanecer inline');

    assert(/raceWithTimeoutAndSignal\([\s\S]*?audioCtx\.decodeAudioData/.test(appSource), 'decodeAudioBlobTo16kMono deve usar raceWithTimeoutAndSignal em decodeAudioData');
    assert(/const modelsAbortCtrl = new AbortController\(\);/.test(appSource), 'getActiveGeminiModels deve ter timeout via AbortController');
    assert(/fileObj\.state === 'PROCESSING'/.test(appSource), 'uploadLargeFileToGeminiFileAPI deve aguardar state PROCESSING até ACTIVE');
    assert(!/['"]X-Goog-Upload-Offset['"][\s\S]{0,120}['"]Content-Length['"]/.test(appSource), 'Upload resumable não deve enviar header proibido Content-Length');
    assert(!/['"]Content-Length['"][\s\S]{0,120}['"]X-Goog-Upload-Offset['"]/.test(appSource), 'Upload resumable não deve enviar header proibido Content-Length');
    assert(/const gemmaAbortCtrl = new AbortController\(\);/.test(appSource), 'Fallback Gemma 4 deve ter timeout via AbortController');
  });

  // 12. Cooldown em AbortError + teto de 45s na diarização + failover rápido na Etapa 2
  test('Timeout aplica cooldown no modelo e diarização possui teto de 45s sem travar Etapa 2', () => {
    assert(/networkErr\.name === 'AbortError'[\s\S]{0,180}modelCooldownUntil\[currentKey\.slice\(-8\) \+ '\|' \+ model\] = Date\.now\(\) \+ 180000;/.test(appSource), 'AbortError deve aplicar cooldown de 180s no modelo/chave');
    assert(/const DIARIZE_TOTAL_BUDGET_MS = 45000;/.test(appSource), 'attributeSpeakersToUnlabeledTranscript deve definir DIARIZE_TOTAL_BUDGET_MS = 45000');
    assert(/stage:\s*'stage2',\s*disableThinking:\s*true,\s*allowGemmaFallback:\s*false/.test(appSource), 'Diarização não deve usar fallback Gemma 4 e deve marcar stage2 sem thinking');
    assert(/thinkingBudget:\s*stage2ThinkingBudget \|\| undefined,\s*fastTimeoutMs:\s*55000/.test(appSource), 'Chamada principal da Etapa 2 deve usar fastTimeoutMs: 55000');
  });

  // 13. Exames instantâneos e encaminhamentos sempre em stage2 + busca TelessaúdeRS sem acentos e ignorando sumário
  test('Exames ao vivo e encaminhamentos usam stage2 explícito e TelessaúdeRS ignora sumário/acentos', () => {
    assertEqual(api.getTelessaudeSlug('Cirurgia plastica'), 'protocolo-de-cirurgia-plastica', 'Deve localizar slug mesmo sem acento');
    assertEqual(api.getTelessaudeSlug('Oftalmologia pediatrica'), 'protocolo-de-oftalmologia-pediatrica', 'Especialidade pediátrica deve vencer genérica');

    const filler = 'texto introdutório do manual '.repeat(250);
    const mockProtocol = [
      filler,
      'Protocolo 1 – Cardiopatia Isquêmica ............................ 12',
      'Protocolo 2 – Insuficiência Cardíaca ........................... 20',
      'Protocolo 2 – Insuficiência Cardíaca: atualização de critérios no resumo.',
      'Protocolo 2 – Insuficiência Cardíaca\nCondições clínicas que indicam necessidade de encaminhamento: pacientes com dispneia aos esforços e fração de ejeção reduzida após tratamento otimizado.\nConteúdo descritivo mínimo que o encaminhamento deve ter: ecocardiograma recente, classe NYHA, medicações em uso contínuo com doses e função renal.\n' + 'detalhe '.repeat(120),
      'Protocolo 5 – Hipertensão Arterial Sistêmica\nCondições clínicas que indicam necessidade de encaminhamento: HAS resistente.\nConteúdo descritivo mínimo: MRPA e medicações.\n' + 'info '.repeat(120)
    ].join('\n\n');

    const picked = api.extractRelevantProtocolSection(mockProtocol, 'paciente com has e dispneia', 'insuficiencia cardiaca');
    assert(picked.indexOf('Conteúdo descritivo mínimo que o encaminhamento deve ter: ecocardiograma recente') !== -1, 'Deve retornar o capítulo completo de Insuficiência Cardíaca');
    assert(!/\.{4,}/.test(picked), 'Não deve selecionar linha de sumário pontilhado');
    assert(picked.indexOf('atualização de critérios no resumo.') === -1, 'Não deve selecionar changelog curto');

    assert(/const stage = options\.stage === 'stage1' \? 'stage1' : 'stage2';/.test(appSource), 'Chamadas sem stage: "stage1" explícito não podem ser sequestradas por *-transcribe');
    assert(/function transcribePendingExamsNow[\s\S]*?stage:\s*'stage2'/.test(appSource), 'transcribePendingExamsNow deve usar stage: "stage2"');
    assert(/function generateLiveReferralDuringConsultation[\s\S]*?stage:\s*'stage2'/.test(appSource), 'generateLiveReferralDuringConsultation deve usar stage: "stage2"');
    assert(/function generateStateReferral[\s\S]*?stage:\s*'stage2'/.test(appSource), 'generateStateReferral deve usar stage: "stage2"');
    assert(/function improveCurrentReferral[\s\S]*?stage:\s*'stage2'/.test(appSource), 'improveCurrentReferral deve usar stage: "stage2"');
  });

  const total = passed + failed;
  console.log(`\nResultado: ${passed}/${total} PASS`);
  if (failed > 0) exitWithCode(1);
})();
