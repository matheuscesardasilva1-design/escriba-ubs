// ============================================================================
// TESTES SINTÉTICOS DE FORMATAÇÃO E COERÊNCIA SOAP (compatível com node e jsc)
// Sem chaves de API e sem nomes/dados reais de pacientes.
// ============================================================================

(function() {
  const isNode = (typeof process !== 'undefined' && process.versions && process.versions.node);

  // Polyfill mínimo de console para JavaScriptCore (jsc)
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

  // Stubs mínimos de browser para carregar templates.js e app.js sem DOM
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

  const api = globalThis.window.__soapPostProcess;
  const appSource = readTextFile('app.js');
  const templatesSource = readTextFile('templates.js');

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

  // 1. # MUC: remoção de fala crua vazada e padronização de "duas à noite"
  test('MUC remove fala crua vazada e padroniza "duas à noite"', () => {
    const raw = 'Losartana 50mg 1 cp 12/12h, Amitriptilina (duas à noite), mim só pegando aí, só pegar as receitas novas daqui';
    const got = api.sanitizeMucValue(raw);
    assertEqual(
      got,
      'Losartana 50mg 1 cp 12/12h, Amitriptilina (2 cp à noite)',
      'Deveria manter fármacos, padronizar "duas à noite" e remover falas cruas'
    );
    assert(!/mim\s+s[óo]/i.test(got), 'Não deve manter "mim só pegando aí"');
    assert(!/receitas\s+novas/i.test(got), 'Não deve manter "só pegar as receitas novas daqui"');
    assert(!/Amitriptilina\s*\(\s*\d+\s*mg/i.test(got), 'Não deve inventar mg para Amitriptilina');
  });

  // 2. # MUC: padronização posológica falada sem inventar mg
  test('MUC padroniza expressões faladas sem inventar mg', () => {
    const gaba = api.sanitizeMucValue('Gabapentina (dois comprimidos a cada 8 horas)');
    assertEqual(gaba, 'Gabapentina (2 cp 8/8h)', 'Gabapentina falada deve virar 2 cp 8/8h');
    assert(!/\bmg\b/i.test(gaba), 'Não deve inventar mg para Gabapentina');

    const glic = api.sanitizeMucValue('Gliclazida (dois comprimidos de 60mg pela manhã)');
    assertEqual(glic, 'Gliclazida (60mg 2 cp pela manhã)', 'Gliclazida 60mg deve virar 60mg 2 cp pela manhã');

    const noite = api.standardizeSpokenPosology('duas à noite');
    assertEqual(noite, '2 cp à noite', '"duas à noite" deve virar "2 cp à noite"');
    assert(!/\bmg\b/i.test(noite), 'Não deve inventar mg em "duas à noite"');

    // Ponta a ponta via cleanAndExtractCidFromEvolution
    const evo = [
      '## DEMANDA ESPONTÂNEA ##',
      '',
      '# Hipertensão arterial sistêmica',
      '# MUC: Gabapentina (dois comprimidos a cada 8 horas), Amitriptilina (duas à noite), mim só pegando aí, só pegar as receitas novas daqui',
      '# Tabagista:',
      '# Alergias:',
      '',
      'SUBJETIVO',
      'Paciente comparece para revisão de medicações.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'AVALIAÇÃO',
      'Hipertensão arterial sistêmica',
      '',
      'CONDUTA',
      'Oriento sinais de alarme.',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const res = api.cleanAndExtractCidFromEvolution(evo, [], 'geral', '', '## DEMANDA ESPONTÂNEA ##');
    assert(
      res.cleanText.includes('# MUC: Gabapentina (2 cp 8/8h), Amitriptilina (2 cp à noite)'),
      `Evolução final com # MUC inesperado:\n${res.cleanText}`
    );
  });

  // 3. #Discopatia -> # Discopatia preservando ## TÍTULO ## e # vazio
  test('Cabeçalho corrige #Discopatia para # Discopatia preservando ## TÍTULO ##', () => {
    const evo = [
      '## DEMANDA ESPONTÂNEA ##',
      '',
      '#Discopatia degenerativa',
      '#',
      '#MUC: Losartana 50mg 1 cp 12/12h',
      '#Tabagista:',
      '#Alergias:',
      '',
      'SUBJETIVO',
      'Paciente comparece por lombalgia crônica.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'AVALIAÇÃO',
      'Discopatia degenerativa',
      '',
      'CONDUTA',
      'Oriento sinais de alarme.',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const res = api.cleanAndExtractCidFromEvolution(evo, [], 'geral', '', '## DEMANDA ESPONTÂNEA ##');
    assert(res.cleanText.startsWith('## DEMANDA ESPONTÂNEA ##'), 'Deve preservar ## TÍTULO ##');
    assert(res.cleanText.includes('\n# Discopatia degenerativa\n'), 'Deve adicionar espaço após # em #Discopatia');
    assert(!/#Discopatia/i.test(res.cleanText), 'Não deve restar #Discopatia');
    assert(res.cleanText.includes('\n# MUC: Losartana 50mg 1 cp 12/12h\n'), 'Deve adicionar espaço em #MUC:');
    assert(res.cleanText.includes('\n# Tabagista:'), 'Deve adicionar espaço em #Tabagista:');
    assert(res.cleanText.includes('\n# Alergias:'), 'Deve adicionar espaço em #Alergias:');
  });

  // 4. # Tabagista: vazio + "Nega tabagismo" no SUBJETIVO -> "# Tabagista: Nega" (e vazio quando ausente)
  test('# Tabagista: preenche Nega apenas com negação explícita no SUBJETIVO', () => {
    const evoWithDenial = [
      '## DEMANDA ESPONTÂNEA ##',
      '# MUC:',
      '# Tabagista:',
      '# Alergias:',
      '',
      'SUBJETIVO',
      'Paciente comparece para avaliação. Nega tabagismo e etilismo.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'AVALIAÇÃO',
      'Avaliação clínica de rotina',
      '',
      'CONDUTA',
      'Oriento medidas gerais.',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const r1 = api.cleanAndExtractCidFromEvolution(evoWithDenial, [], 'geral');
    assert(/^# Tabagista: Nega$/m.test(r1.cleanText), `Esperado "# Tabagista: Nega", obtido:\n${r1.cleanText}`);

    const evoNoMention = [
      '## DEMANDA ESPONTÂNEA ##',
      '# MUC:',
      '# Tabagista:',
      '# Alergias:',
      '',
      'SUBJETIVO',
      'Paciente comparece para reavaliação de lombalgia mecânica.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'AVALIAÇÃO',
      'Lombalgia mecânica',
      '',
      'CONDUTA',
      'Oriento medidas posturais.',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const r2 = api.cleanAndExtractCidFromEvolution(evoNoMention, [], 'geral');
    assert(/^# Tabagista:[ \t]*$/m.test(r2.cleanText), `Sem menção deve manter "# Tabagista:" vazio, obtido:\n${r2.cleanText}`);
    assert(!/# Tabagista:\s*Nega/i.test(r2.cleanText), 'Não pode inventar Nega sem menção explícita');

    const evoExSmoker = evoNoMention.replace(
      'reavaliação de lombalgia mecânica.',
      'reavaliação. Refere que não fuma mais há 5 anos.'
    );
    const r3 = api.cleanAndExtractCidFromEvolution(evoExSmoker, [], 'geral');
    assert(/^# Ex-tabagista\b/m.test(r3.cleanText), 'Não fuma mais deve virar Ex-tabagista, nunca Nega');
    assert(!/# Tabagista:\s*Nega/i.test(r3.cleanText), 'Não fuma mais não deve virar # Tabagista: Nega');
  });

  // 5. OBJETIVO quebra linha após BEG, LOC, MUC quando colado com rótulo de exame
  test('OBJETIVO quebra BEG, LOC, MUC colado com rótulos de exame', () => {
    const evo = [
      '## DEMANDA ESPONTÂNEA ##',
      '# MUC:',
      '# Tabagista:',
      '# Alergias:',
      '',
      'SUBJETIVO',
      'Paciente comparece para avaliação de abdome e pressão.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC, Região abdominal: sem lipodistrofia',
      '',
      'AVALIAÇÃO',
      'Avaliação clínica',
      '',
      'CONDUTA',
      'Oriento medidas gerais.',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const r1 = api.cleanAndExtractCidFromEvolution(evo, [], 'geral');
    assert(
      r1.cleanText.includes('BEG, LOC, MUC\nRegião abdominal: sem lipodistrofia'),
      `Quebra de linha falhou para Região abdominal:\n${r1.cleanText}`
    );

    const evoPa = evo.replace(
      'BEG, LOC, MUC, Região abdominal: sem lipodistrofia',
      'BEG, LOC, MUC, PA: 120/80 mmHg'
    );
    const r2 = api.cleanAndExtractCidFromEvolution(
      evoPa, [], 'geral', '', '', '', '',
      '[MÉDICO]: Pressão arterial 120 por 80 hoje na consulta.'
    );
    assert(
      r2.cleanText.includes('BEG, LOC, MUC\nPA: 120/80 mmHg'),
      `Quebra de linha falhou para PA:\n${r2.cleanText}`
    );

    const evoMmii = evo.replace(
      'BEG, LOC, MUC, Região abdominal: sem lipodistrofia',
      'BEG, LOC, MUC, MMII: sem edema'
    );
    const r3 = api.cleanAndExtractCidFromEvolution(
      evoMmii, [], 'geral', '', '', '', '',
      '[MÉDICO]: Examinei membros inferiores e pernas, sem edema.'
    );
    assert(
      r3.cleanText.includes('BEG, LOC, MUC\nMMII: sem edema'),
      `Quebra de linha falhou para MMII:\n${r3.cleanText}`
    );
  });

  // 6. Preservação de LOC diante de queixa subjetiva / efeito adverso
  test('Queixas subjetivas ("agitação e ansiedade", "sonolência com losartana") preservam LOC', () => {
    const evoSubj1 = [
      '## DEMANDA ESPONTÂNEA ##',
      '# MUC: Losartana 50mg 1 cp 12/12h',
      '# Tabagista:',
      '# Alergias:',
      '',
      'SUBJETIVO',
      'Paciente relata quadros de agitação e ansiedade na última semana e refere sonolência com losartana.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'AVALIAÇÃO',
      'Ansiedade',
      '',
      'CONDUTA',
      'Oriento acompanhamento.',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const r1 = api.cleanAndExtractCidFromEvolution(evoSubj1, [], 'geral');
    assert(/\nOBJETIVO\nBEG, LOC, MUC\n/.test(r1.cleanText), `LOC deveria permanecer intacto:\n${r1.cleanText}`);

    // Se a IA indevidamente trocou LOC por sonolento/agitado/ansioso por causa de queixa subjetiva, restaura BEG, LOC, MUC
    const evoCorrupted1 = evoSubj1.replace('BEG, LOC, MUC', 'BEG, sonolento, MUC');
    const r2 = api.cleanAndExtractCidFromEvolution(evoCorrupted1, [], 'geral');
    assert(/\nOBJETIVO\nBEG, LOC, MUC\n/.test(r2.cleanText), `Deveria restaurar BEG, LOC, MUC para sonolência com losartana:\n${r2.cleanText}`);

    const evoCorrupted2 = evoSubj1.replace('BEG, LOC, MUC', 'BEG, agitado e ansioso, MUC');
    const r3 = api.cleanAndExtractCidFromEvolution(evoCorrupted2, [], 'geral');
    assert(/\nOBJETIVO\nBEG, LOC, MUC\n/.test(r3.cleanText), `Deveria restaurar BEG, LOC, MUC para quadros de agitação e ansiedade:\n${r3.cleanText}`);

    // Se houver achado afirmativo no exame físico atual, preserva
    const evoRealExam = evoSubj1.replace('BEG, LOC, MUC', 'REG, sonolento e desorientado, MUC');
    const r4 = api.cleanAndExtractCidFromEvolution(
      evoRealExam, [], 'geral', '', '', '', '',
      '[MÉDICO]: Ao exame físico, paciente encontra-se sonolento e desorientado.'
    );
    assert(r4.cleanText.includes('REG, sonolento e desorientado, MUC'), 'Achado afirmativo ao exame físico deve ser preservado');
  });

  // 7. Conversão conservadora de nominalizações na CONDUTA
  test('CONDUTA converte nominalizações conservadoras preservando "Orientações gerais"', () => {
    const evo = [
      '## DEMANDA ESPONTÂNEA ##',
      '# MUC:',
      '# Tabagista:',
      '# Alergias:',
      '',
      'SUBJETIVO',
      'Paciente comparece para avaliação clínica.',
      '',
      'OBJETIVO',
      'BEG, LOC, MUC',
      '',
      'AVALIAÇÃO',
      'Dor lombar',
      '',
      'CONDUTA',
      'Prescrição de analgesia simples.',
      'Solicitação de exames laboratoriais.',
      'Encaminhamento para fisioterapia.',
      'Orientações sobre sinais de alarme.',
      'Orientações gerais',
      'Ciente, concordante e sem dúvidas.'
    ].join('\n');
    const r = api.cleanAndExtractCidFromEvolution(evo, [], 'geral');
    assert(r.cleanText.includes('\nPrescrevo analgesia simples.\n'), 'Prescrição de -> Prescrevo');
    assert(r.cleanText.includes('\nSolicito exames laboratoriais.\n'), 'Solicitação de -> Solicito');
    assert(r.cleanText.includes('\nEncaminho para fisioterapia.\n'), 'Encaminhamento para -> Encaminho para');
    assert(r.cleanText.includes('\nOriento sobre sinais de alarme.\n'), 'Orientações sobre -> Oriento sobre');
    assert(r.cleanText.includes('\nOrientações gerais\n'), 'Deve preservar "Orientações gerais" intacto');
  });

  // 8. Regras de estilo e coerência cruzada nos prompts de templates.js e Etapa 2 em app.js
  test('Prompts de templates.js e Etapa 2 em app.js contêm todas as regras exigidas', () => {
    const tplPrompt = globalThis.window.buildMedicalEvolutionPrompt(
      globalThis.window.DEFAULT_TEMPLATES.geral,
      '', '', false, '', '', '', '## DEMANDA ESPONTÂNEA ##', true, '', '', '', 'gemini', false, ''
    );
    // templates.js
    assert(/Discopatia degenerativa/i.test(tplPrompt), 'templates.js: regra de espaço após #');
    assert(/PROIBIDO incluir falas conversacionais/i.test(tplPrompt), 'templates.js: # MUC sem fala conversacional');
    assert(/Fidelidade literal de dose/i.test(tplPrompt) && /NUNCA copie texto falado cru/i.test(tplPrompt), 'templates.js: esclarecimento de fidelidade literal de dose');
    assert(/NUNCA invente "Nega" para "# MUC:", "# Alergias:" ou "# Tabagista:"/i.test(tplPrompt), 'templates.js: proibição de inventar Nega');
    assert(/PROIBIDO criar subt[íi]tulos tem[áa]ticos artificiais com h[íi]fen/i.test(tplPrompt), 'templates.js: SUBJETIVO sem subtítulos artificiais com hífen');
    assert(/mantenha "BEG, LOC, MUC" em linha pr[óo]pria/i.test(tplPrompt), 'templates.js: BEG, LOC, MUC em linha própria');
    assert(/SOMENTE diante de achado afirmativo observado no EXAME F[ÍI]SICO ATUAL/i.test(tplPrompt), 'templates.js: alterar BEG/LOC/MUC só por achado afirmativo');
    assert(/NUNCA expanda semiologia negativa/i.test(tplPrompt), 'templates.js: nunca expandir semiologia negativa');
    assert(/SEM editorializa[çc][ãa]o causal ou de controle/i.test(tplPrompt), 'templates.js: AVALIAÇÃO sem editorialização causal/controle');
    assert(/exclusivamente verbos em 1ª pessoa do singular/i.test(tplPrompt) && /Preencho/i.test(tplPrompt), 'templates.js: CONDUTA em 1ª pessoa');
    assert(/PROIBIDO usar nominaliza[çc][õo]es/i.test(tplPrompt), 'templates.js: proibição de nominalizações');
    assert(/bombinhas de asma/i.test(tplPrompt) && /medica[çc][ãa]o inalat[óo]ria para asma/i.test(tplPrompt), 'templates.js: proibição de termos leigos');
    assert(/LME, APAC, GERCON, AACD, e-Multi/.test(tplPrompt), 'templates.js: siglas SUS/RS válidas');
    assert(/CHECKLIST OBRIGAT[ÓO]RIO DE COER[ÊE]NCIA CRUZADA/.test(tplPrompt), 'templates.js: checklist de coerência cruzada');
    assert(/Mantenho demais medica[çc][õo]es de uso cont[íi]nuo conforme lista acima/.test(tplPrompt), 'templates.js: não omitir seletivamente fármacos do MUC');
    assert(/anticoncepcional injet[áa]vel cont[íi]nuo/i.test(tplPrompt), 'templates.js: coerência SUBJETIVO -> # MUC');

    // Etapa 2 em app.js
    assert(/CHECKLIST DE COER[ÊE]NCIA CRUZADA ENTRE SE[ÇC][ÕO]ES/.test(appSource), 'app.js: checklist na Etapa 2');
    assert(/PROIBIDO criar subt[íi]tulos tem[áa]ticos artificiais com h[íi]fen/.test(appSource), 'app.js: SUBJETIVO sem subtítulos com hífen na Etapa 2');
    assert(/BEG, LOC, MUC em linha pr[óo]pria/.test(appSource), 'app.js: BEG, LOC, MUC em linha própria na Etapa 2');
    assert(/sem expandir semiologia negativa/.test(appSource), 'app.js: sem expandir semiologia negativa na Etapa 2');
    assert(/sem editorializa[çc][ãa]o causal ou de controle n[ãa]o afirmada/.test(appSource), 'app.js: AVALIAÇÃO sem editorialização na Etapa 2');
    assert(/LME, APAC, GERCON, AACD, e-Multi/.test(appSource), 'app.js: siglas SUS/RS na Etapa 2');
    assert(/Mantenho demais medica[çc][õo]es de uso cont[íi]nuo conforme lista acima/.test(appSource), 'app.js: frase para múltiplos MUC na Etapa 2');
    assert(templatesSource.length > 0, 'templates.js carregado');
  });

  const total = passed + failed;
  console.log(`\nResultado: ${passed}/${total} PASS`);
  if (failed > 0) exitWithCode(1);
})();
