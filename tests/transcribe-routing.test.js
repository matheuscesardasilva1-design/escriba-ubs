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

  const total = passed + failed;
  console.log(`\nResultado: ${passed}/${total} PASS`);
  if (failed > 0) exitWithCode(1);
})();
