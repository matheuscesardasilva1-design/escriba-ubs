// ============================================================================
// MODELOS DE EVOLUÇÃO UBS & PROMPTS CLÍNICOS (SEMIOLOGIA + RESGUARDO JURÍDICO)
// ============================================================================

window.DEFAULT_TEMPLATES = {
  geral: {
    id: 'geral',
    name: 'Consulta Geral (SOAP)',
    badge: 'Clínica / APS',
    icon: '🩺',
    description: 'Demanda espontânea, agendada, retorno médico, Hiperdia, Saúde Mental e intercorrências agudas.',
    templateText: `## DEMANDA ESPONTÂNEA ##

#
# MUC:
# Tabagista:
# Alergias:

SUBJETIVO
Paciente vem em consulta em decorrência de 

OBJETIVO
BEG, LOC, MUC

AVALIAÇÃO


CONDUTA
Oriento sinais de alarme e na presença emergência. Ciente. 
Orientações gerais
Ciente, concordante e sem dúvidas`
  },

  prenatal: {
    id: 'prenatal',
    name: 'Consulta de Pré-Natal',
    badge: 'Obstetrícia APS',
    icon: '🤰',
    description: 'Acompanhamento de Pré-Natal de Risco Habitual ou Alto Risco na UBS.',
    templateText: `## CONSULTA DE PRÉ-NATAL ##
# G PV PC A
# IG: 
# TS: 
# TOXO: 
# SOROLOGIAS:
# VACINAS:
- DT: 
- DTPA: 
- VSR: 
- Hepatite B: 
- Influenza: 
- COVID: 
# Consulta odontologia: 
# MUC: 
# Tabagista: 
# Alergias: 

SUBJETIVO
Paciente vem em consulta de pré-natal. [Descrever queixas/intercorrências se houver, ou se assintomática e sem intercorrências, com negativos pertinentes realmente indagados/respondidos.]

OBJETIVO
BEG, LOC, MUC
ABD: Globoso, indolor à palpação superficial e profunda

AVALIAÇÃO
Gestação em acompanhamento de pré-natal

CONDUTA
Parabenizo paciente sobre acompanhamento no PN
Oriento sobre pródromos de TP
Oriento sinais de alarme e, na presença, procurar atendimento médico imediatamente
Orientações gerais
Ciente, concordante e sem dúvidas`
  },

  puericultura: {
    id: 'puericultura',
    name: 'Puericultura (c/ Z-Score)',
    badge: 'Pediatria APS',
    icon: '👶',
    description: 'Acompanhamento infantil com histórico perinatal, aleitamento/fórmula, DNPM, triagem neonatal e Z-Scores OMS.',
    templateText: `## CONSULTA DE PUERICULTURA - [IDADE EM MESES E DIAS] ##

# 
# MUC:
# Alergias: 
# Histórico do parto
# Triagem neonatal:
# Vacinas:

SUBJETIVO
Paciente comparece acompanhado(a) [do familiar se citado no áudio]. [Descrever integralmente motivo da consulta, queixas/intercorrências, histórico recente e sintomas negados pertinentes.]
Alimentação e hábitos: [descrever aleitamento/fórmula, marca, volume/diluição/frequência, introdução alimentar, suplementação, sono, evacuações, telas/creche/cuidadores se citados no áudio ou notas.]

OBJETIVO
BEG, MUC, ativo, eupneico em ar ambiente, anictérico e acianótico
AP: MVUD, SRA. Sem esforço ventilatório
AC: BNF, 2T, RR, SS
ABD: Globoso, indolor à palpação superficial e profunda, sem visceromegalias
Extremidades: Aquecidas e bem perfundidas. TEC < 2 seg
Sem sinais de desidratação
Fontanelas normotensas

AVALIAÇÃO
Criança em desenvolvimento

CONDUTA
Parabenizo familiar sobre cuidados de saúde com paciente
Oriento sobre alimentação/aleitamento, prevenção de quedas e estímulos ao desenvolvimento
Oriento retorno conforme rotina de puericultura ou antes em caso de sinais de alarme
Familiar ciente, concordante e sem dúvidas`
  },

  visita_domiciliar: {
    id: 'visita_domiciliar',
    name: 'Visita Domiciliar (VD)',
    badge: 'VD / Acamados',
    icon: '🏠',
    description: 'Visita domiciliar com equipe (Enfermagem/ACS), familiar presente e checklist de pendências para fazer no posto.',
    templateText: `## VISITA DOMICILIAR - REGISTRO POSTERIOR ##

#
# MUC:
# Tabagista:
# Alergias:

SUBJETIVO
Visita domiciliar realizada
Paciente 

OBJETIVO
BEG, LOC, MUC

AVALIAÇÃO


CONDUTA
Orientações gerais e sinais de alarme repassados ao paciente e ao familiar/cuidador(a) presente
Ciente, concordante e sem dúvidas

>> PENDÊNCIAS PARA REALIZAR NO POSTO (UBS) PÓS-VISITA:
Receitas / Troca ou ajuste de medicação: 
Solicitação de exames: 
Encaminhamento (Regulação Estadual): 
Outras pendências da equipe: `
  },

  interconsulta: {
    id: 'interconsulta',
    name: 'Interconsulta Enfermagem',
    badge: 'Interconsulta',
    icon: '🤝',
    description: 'Ditado rápido do caso clínico discutido com a Enfermagem, exame físico direcionado, exames e conduta.',
    templateText: `## INTERCONSULTA COM A ENFERMAGEM ##

#
# MUC:
# Alergias:

SUBJETIVO
Realizo interconsulta médica a pedido da equipe de Enfermagem.
Paciente avaliado(a) em decorrência de 

OBJETIVO
BEG, LOC, MUC

AVALIAÇÃO


CONDUTA
Caso discutido e conduta alinhada com equipe de Enfermagem
Oriento sinais de alarme e, na presença destes, procurar atendimento médico / emergência imediatamente
Orientações gerais
Ciente, concordante e sem dúvidas`
  },

  telessaude: {
    id: 'telessaude',
    name: 'Discussão Telessaúde',
    badge: 'Teleconsultoria',
    icon: '📞',
    description: 'Gravação e discussão de caso clínico com o Telessaúde. Gera exclusivamente a parte da CONDUTA em texto corrido detalhado, sem cabeçalho nem outros blocos.',
    templateText: `## DISCUSSÃO COM TELESSAÚDE (TELECONSULTORIA) ##

CONDUTA
Discuto caso clínico com o serviço de Teleconsultoria / Telessaúde e alinho o plano diagnóstico-terapêutico.
Oriento condutas não farmacológicas e medidas de suporte:
Prescrevo medicações alinhadas:
Encaminho conforme pactuação com a teleconsultoria:
Oriento sinais de alarme e retorno precoce se intercorrências.
Paciente e familiar cientes, concordantes e sem dúvidas ao final do atendimento.`
  },

  lgbt_primeira: {
    id: 'lgbt_primeira',
    name: 'LGBTQIAP+ (1ª Consulta)',
    badge: 'População Trans / THAG',
    icon: '🏳️‍⚧️',
    description: 'Primeira consulta médica de acolhimento, avaliação clínica e Terapia Hormonal (THAG).',
    templateText: `## ATENDIMENTO DA PESSOA LGBTQIAP+ (CONSULTA MÉDICA - PRIMEIRA CONSULTA) ##
IDENTIFICAÇÃO E ORIGEM
Nome Social: 
Nome de Registro: 
UBS de Origem: 
Profissão: 
Pronomes: ( ) Ela/Dela  ( ) Ele/Dele  ( ) Neutros ( ) Outros: 
Identidade de Gênero: ( ) Mulher trans ( ) Homem trans ( ) Travesti ( ) Pessoa não binária
Tempo de identificação com o gênero: 
Orientação sexual: ( ) Heterossexual ( ) Homossexual ( ) Bissexual ( ) Pansexual ( ) Assexual

DOCUMENTAÇÃO E CONSENTIMENTO (DADOS PERMANENTES)
Termo de Consentimento Livre e Esclarecido (TCLE):
( ) Assinado em: 
( ) Ainda não assinado / Pendente de assinatura
Retificação de Documentos (Nome/Gênero): ( ) Concluída ( ) Em andamento ( ) Não iniciada

HISTÓRICO CLÍNICO E COMORBIDADES
Comorbidades:
# 
# 
Medicações em uso:
Tabagismo: 
Etilismo: 
Alergias: 

SUBJETIVO
Paciente vem em consulta para 

Expectativas e Transformações Corporais Desejadas:
( ) Redistribuição de gordura ( ) Mudança vocal ( ) Pelos/Barba ( ) Desenvolvimento mamário ( ) Amenorreia

TERAPIA HORMONAL DE AFIRMAÇÃO DE GÊNERO (THAG)
Status de Uso: ( ) Virgem de tratamento ( ) Uso atual ( ) Uso prévio interrompido
Hormônio / Dose / Via: 
Tempo total de uso: 
Origem do uso: ( ) Prescrição médica ( ) Autogestão (conta própria/internet)

OBJETIVO (EXAME FÍSICO)
Peso:  kg 
Altura:  m 
IMC: 
PA:  mmHg
Circunferência Abdominal:  cm

RASTREAMENTOS (BASEADO EM ÓRGÃOS PRESENTES)
Citopatológico (Colo Uterino): 
Indicação: Homens trans/NB com colo presente; bienal após 25 anos ou conforme início da vida sexual
( ) Realizado em:  
( ) Pendente

Mamografia / USG Mamas: 
Indicação: Mulheres trans após 5-10 anos de THAG e idade >50; Homens trans se houver tecido mamário residual
( ) Realizado em: 
( ) Pendente

Avaliação de Próstata: 
Indicação: Mulheres trans/NB com próstata presente; seguir critérios de rastreio por idade ou risco familiar
( ) PSA: 
( ) Toque retal (se indicado)
( ) Pendente

Desejo Reprodutivo / Gestação: ( ) Sim ( ) Não
Indicação: Possibilidade biológica de gestação em Homens Trans, Pessoas Não Binárias e Intersexo com útero e ovários preservados
Contracepção atual: 

SOROLOGIAS E INFECTOLOGIA
( ) Exames ainda não realizados / Aguardando coleta
Data da última coleta: 
Sífilis: 
HIV: 
Hepatite B: 
Hepatite C: 

AVALIAÇÃO E CRITÉRIOS
Hipótese Diagnóstica: ( ) Incongruência de Gênero | ( ) Transexualismo
Critérios Clínicos Observados:
( ) Incongruência acentuada e persistente entre o gênero experienciado e o sexo atribuído.
( ) Desejo de viver e ser aceito como uma pessoa do gênero experienciado.
( ) Desejo de se livrar de características sexuais primárias/secundárias.
( ) Desejo de adquirir características sexuais primárias/secundárias do gênero experienciado.
( ) Duração dos sintomas superior a 6 meses e sofrimento clinicamente significativo.

CONDUTA
Oriento sobre efeitos esperados, tempo de início das transformações e potenciais riscos/efeitos adversos da THAG
Oriento sinais de alarme (eventos tromboembólicos, alterações visuais, dor torácica, dispneia, cefaleia intensa) e na presença procurar emergência imediatamente. Ciente.
Orientações gerais e acolhimento
Ciente, concordante e sem dúvidas`
  },

  lgbt_seguimento: {
    id: 'lgbt_seguimento',
    name: 'LGBTQIAP+ (Seguimento)',
    badge: 'Seguimento THAG',
    icon: '🏳️‍🌈',
    description: 'Consulta médica de retorno/seguimento da população LGBTQIAP+ e ajuste/monitoramento de THAG.',
    templateText: `## ATENDIMENTO DA PESSOA LGBTQIAP+ (CONSULTA MÉDICA - SEGUIMENTO) ##
IDENTIFICAÇÃO E ORIGEM
Nome Social: 
Nome de Registro: 
UBS de Origem: 
Profissão: 
Pronomes: ( ) Ela/Dela  ( ) Ele/Dele  ( ) Neutros ( ) Outros: 
Identidade de Gênero: ( ) Mulher trans ( ) Homem trans ( ) Travesti ( ) Pessoa não binária
Tempo de identificação com o gênero: 
Orientação sexual: ( ) Heterossexual ( ) Homossexual ( ) Bissexual ( ) Pansexual ( ) Assexual

DOCUMENTAÇÃO E CONSENTIMENTO (DADOS PERMANENTES)
Termo de Consentimento Livre e Esclarecido (TCLE):
( ) Assinado em: 
( ) Ainda não assinado / Pendente de assinatura
Retificação de Documentos (Nome/Gênero): ( ) Concluída ( ) Em andamento ( ) Não iniciada

HISTÓRICO CLÍNICO E COMORBIDADES
Comorbidades:
# 
# 
Medicações em uso:
Tabagismo: 
Etilismo: 
Alergias: 

SUBJETIVO
Paciente vem em consulta para 

Expectativas e Transformações Corporais Desejadas:
( ) Redistribuição de gordura ( ) Mudança vocal ( ) Pelos/Barba ( ) Desenvolvimento mamário ( ) Amenorreia

TERAPIA HORMONAL DE AFIRMAÇÃO DE GÊNERO (THAG)
Status de Uso: ( ) Virgem de tratamento ( ) Uso atual ( ) Uso prévio interrompido
Hormônio / Dose / Via: 
Tempo total de uso: 
Origem do uso: ( ) Prescrição médica ( ) Autogestão (conta própria/internet)

OBJETIVO (EXAME FÍSICO)
Peso:  kg 
Altura:  m 
IMC: 
PA:  mmHg
Circunferência Abdominal:  cm

RASTREAMENTOS (BASEADO EM ÓRGÃOS PRESENTES)
Citopatológico (Colo Uterino): 
Indicação: Homens trans/NB com colo presente; bienal após 25 anos ou conforme início da vida sexual
( ) Realizado em:  
( ) Pendente

Mamografia / USG Mamas: 
Indicação: Mulheres trans após 5-10 anos de THAG e idade >50; Homens trans se houver tecido mamário residual
( ) Realizado em: 
( ) Pendente

Avaliação de Próstata: 
Indicação: Mulheres trans/NB com próstata presente; seguir critérios de rastreio por idade ou risco familiar
( ) PSA: 
( ) Toque retal (se indicado)
( ) Pendente

Desejo Reprodutivo / Gestação: ( ) Sim ( ) Não
Indicação: Possibilidade biológica de gestação em Homens Trans, Pessoas Não Binárias e Intersexo com útero e ovários preservados
Contracepção atual: 

SOROLOGIAS E INFECTOLOGIA
( ) Exames ainda não realizados / Aguardando coleta
Data da última coleta: 
Sífilis: 
HIV: 
Hepatite B: 
Hepatite C: 

AVALIAÇÃO E CRITÉRIOS
Hipótese Diagnóstica: ( ) Incongruência de Gênero | ( ) Transexualismo
Critérios Clínicos Observados:
( ) Incongruência acentuada e persistente entre o gênero experienciado e o sexo atribuído.
( ) Desejo de viver e ser aceito como uma pessoa do gênero experienciado.
( ) Desejo de se livrar de características sexuais primárias/secundárias.
( ) Desejo de adquirir características sexuais primárias/secundárias do gênero experienciado.
( ) Duração dos sintomas superior a 6 meses e sofrimento clinicamente significativo.

CONDUTA
Oriento sobre manutenção/ajustes de THAG, adesão e monitoramento laboratorial
Oriento sinais de alarme (eventos tromboembólicos, alterações visuais, dor torácica, dispneia, cefaleia intensa) e na presença procurar emergência imediatamente. Ciente.
Orientações gerais e acolhimento
Ciente, concordante e sem dúvidas`
  },

  ditado_tecnico: {
    id: 'ditado_tecnico',
    name: 'Ditado Livre (Termos Técnicos)',
    badge: 'Sem Máscara / Rápido',
    icon: '🎙️',
    description: 'Fale livremente e o sistema converte tudo em texto médico técnico formal, sem impor formato SOAP.',
    templateText: `Texto clínico livre em terminologia médica técnica formal (sem cabeçalho # e sem divisões SOAP).`
  }
};

// ============================================================================
// DETECTOR INTELIGENTE DE EXAMES LABORATORIAIS E DE IMAGEM NAS ANOTAÇÕES RÁPIDAS
// ============================================================================
window.detectExamsInText = function(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) {
    return { hasLab: false, hasImaging: false, hasAny: false, hasHgtControl: false, hasPaControl: false };
  }

  // Detecta Controle de HGT (glicemia capilar / perfil glicêmico / dextro domiciliar) e Controle de PA (MRPA / PA domiciliar)
  const hasHgtControl = /\b(?:controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:hgt|glic[êe]mico|de\s+glicemia(?:\s+capilar)?)|perfil\s+glic[êe]mico|hgt\s+domiciliar|hgts|glicemias?\s+capilar(?:es)?|dextro(?:s)?)\b/i.test(txt)
    || /\bhgt\b[^\n]*(?:jejum|p[óo]s|pr[ée]|almo[çc]o|caf[ée]|jantar|deitar|madrugada|manh[ãa]|tarde|noite|\d{2,3}\s*[,;/\-–]\s*\d{2,3})/i.test(txt);
  const hasPaControl = /\b(?:controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:pa|press[ãa]o(?:\s+arterial)?|press[óo]rico)|mrpa|pa\s+domiciliar|press[ãa]o\s+domiciliar|m[ée]dias?\s+domiciliar(?:es)?\s+de\s+pa)\b/i.test(txt)
    || /\bpa\b[^\n]*\d{2,3}\s*[\/x×]\s*\d{2,3}[^\n]*\d{2,3}\s*[\/x×]\s*\d{2,3}/i.test(txt);

  // Remove linhas puramente de controle domiciliar de HGT/PA antes de testar labRegex (evita falso positivo por "mg/dL" em linhas de HGT)
  const txtWithoutHomeControls = txt
    .split(/\r?\n/)
    .filter(line => !/^\s*(?:[-•*]\s*)?(?:controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:hgt|glic[êe]mico|pa|press)|perfil\s+glic[êe]mico|hgt\b|hgts\b|glicemia[s]?\s+capilar|dextro|mrpa|pa\s+domiciliar)/i.test(line))
    .join('\n');

  const labRegex = /\b(?:hb|ht|hemoglobina|hemat[oó]crito|hemacias|hem[aá]cias|eritr[oó]citos|vcm|hcm|rdw|leuc[oó]citos|leuco|plaquetas|plaq|glicose|glicemia\s+de\s+jejum|gj|hba1c|hemoglobina\s+glicada|glicada|creatinina|creat|ureia|tfg|ckd-epi|s[oó]dio|pot[aá]ssio|c[aá]lcio|magn[eé]sio|f[oó]sforo|[aá]cido\s+[uú]rico|tgo|tgp|ast|alt|ggt|gama\s*gt|fosfatase\s+alcalina|bilirrubina|colesterol|ct\s+\d|hdl|ldl|vldl|triglicer[ií]deos|triglic[eé]rides|tag\s+\d|tsh|t4\s*l|t4\s+livre|t3|vitamina\s+[bd]|vit\.?\s*b12|vit\.?\s*d|ferritina|ferro\s+s[eé]rico|transferrina|psa|pcr|vhs|equ|eas|urina\s+tipo|urocultura|parasitol[oó]gico|epf|sangue\s+oculto|vdrl|fta-abs|hiv|hbsag|anti-hbs|anti-hcv|toxoplasmose|rub[eé]ola|cmv|beta-hcg|hemograma|lipidograma|coagulograma|tap|inr|ttpa|labs)\b|(?:mg\/dl|g\/dl|meq\/l|uui\/ml|mui\/ml|ng\/ml|pg\/ml|\/mm3|\/ul)/i;

  const imagingRegex = /\b(?:usg|ultrassom|ultrassonografia|ecografia|eco\s+(?:abdominal|abdome|obst[eé]trica|mam[aá]ria|tireoide|pelvica|p[eé]lvica|transvaginal|pr[oó]stata|vias\s+urin[aá]rias|rins|partes\s+moles|ombro|joelho|punho|cotovelo|tornozelo|cervical)|ecocardio|ecocardiograma|raio-x|raio\s+x|rx\s+(?:de\s+)?(?:t[oó]rax|coluna|seios|abdome|joelho|ombro|bacia|m[aã]o|punho|p[eé])|radiografia|tomografia|tc\s+(?:de\s+)?(?:cr[aâ]nio|t[oó]rax|abdome|coluna|seios)|angiotc|resson[aâ]ncia|rm\s+(?:de\s+)?(?:cr[aâ]nio|coluna|joelho|ombro|pelve|abdome)|rmn|mamografia|mmg|bi-?rads|ti-?rads|densitometria|dmo|endoscopia|eda|colonoscopia|retossigmoidoscopia|doppler|duplex|ecg|eletrocardiograma|holter|teste\s+ergom[eé]trico|ergometria|espirometria|eletroneuromiografia|enmg|eletroencefalograma|eeg|cintilografia|pet-ct|colposcopia|citopatol[oó]gico|papanicolau|anatomopatol[oó]gico|bi[oó]psia)\b/i;

  const hasLab = labRegex.test(txtWithoutHomeControls);
  const hasImaging = imagingRegex.test(txt);
  return {
    hasLab,
    hasImaging,
    hasAny: hasLab || hasImaging,
    hasHgtControl,
    hasPaControl
  };
};

// ============================================================================
// CLASSIFICADORES COMPARTILHADOS DE CONDIÇÕES CRÔNICAS x AGUDAS NAS "#"
// ============================================================================
window.ACUTE_OR_ROUTINE_CONDITION_RE = /\b(?:agud[oa]s?|crise\s+(?:hipertensiva|asm[áa]tica|de\s+ansiedade|de\s+p[âa]nico|convulsiva|renal|biliar|[áa]lgica|enxaquecosa|vertiginosa|de\s+gota)|descompensa[çc][ãa]o\s+aguda|exacerba[çc][ãa]o|epis[óo]dio\s+agudo|quadro\s+(?:agudo|viral|gripal|infeccioso|diarreico|respirat[óo]rio|febril|em[ée]tico)|ivas\b|infec[çc][ãa]o\s+de\s+vias\s+a[ée]reas(?:\s+superiores)?|nasofaringite|resfriado(?:\s+comum)?|gripe|s[íi]ndrome\s+gripal|estado\s+gripal|influenza|covid(?:-?19)?|sars-cov-?2|amigdalite|faringite|faringoamigdalite|laringite|sinusite|rinossinusite|otite(?:\s+m[ée]dia|\s+externa)?|labirintite|traqueobronquite|bronquite|bronquiolite|pneumonia|pac\b|tosse|odinofagia|dor\s+de\s+garganta|dor\s+de\s+ouvido|otalgia|coriza|congest[ãa]o\s+nasal|rouquid[ãa]o|disfonia|epistaxe|gastroenterite|geca\b|diarreia|virose|dengue|zika|chikungunya|arbovirose|febre(?:\s+sem\s+sinais)?|n[áa]useas?|v[ôo]mitos?|dor\s+abdominal|epigastralgia|dispepsia|pirose|azia|c[óo]lica\s+(?:nefr[ée]tica|renal|biliar|abdominal|menstrual|do\s+lactente)|constipa[çc][ãa]o|disquesia|hematoquezia|enterorragia|cistite|infec[çc][ãa]o\s+(?:urin[áa]ria|do\s+trato\s+urin[áa]rio)|itu\b|pielonefrite|uretrite|dis[úu]ria|polaci[úu]ria|corrimento|vulvovaginite|vaginose|candid[íi]ase|tricomon[íi]ase|balanopostite|balanite|dismenorreia|sangramento\s+vaginal|metrorragia|conjuntivite|hord[ée]olo|ter[çc]ol|cal[áa]zio|celulite|erisipela|impetigo|fur[úu]nculo|abscesso|foliculite|paron[íi]quia|escabiose|pediculose|herpes\s+(?:zoster|simples|labial)|tinea|tinha|micose(?:\s+superficial)?|dermatite\s+de\s+contato|urtic[áa]ria\s+aguda|exantema|prurido|entorse|contus[ãa]o|distens[ãa]o|estiramento|contratura|torcicolo|tendinite\s+aguda|bursite\s+aguda|trauma\b|traumatismo|fratura\s+aguda|luxa[çc][ãa]o|ferimento|corte\b|lacera[çc][ãa]o|escoria[çc][ãa]o|queimadura|picada|mordedura|corpo\s+estranho|lombalgia|cervicalgia|dorsalgia|ciatalgia|lombociatalgia|dor\s+lombar|dor\s+cervical|dor\s+tor[áa]cica|dor\s+muscular|mialgia|artralgia|cefaleia|vertigem|tontura|s[íi]ncope|palpita[çc][õo]es|dispneia|edema\s+agudo|astenia|mal-?estar|fraqueza|sof\s+positivo|hipovitaminose(?:\s+[a-z0-9]+)?|defici[êe]ncia\s+de\s+vitamina(?:\s+[a-z0-9]+)?|insufici[êe]ncia\s+de\s+vitamina(?:\s+[a-z0-9]+)?|vitamina\s+[bd]\s+(?:baixa|insuficiente|deficiente)|idade\s+corrigida|puericultura|crescimento\s+e\s+desenvolvimento|eutrofia|pr[ée]-natal\s+de\s+(?:risco\s+habitual|baixo\s+risco)|gesta[çc][ãa]o\s+t[óo]pica|consulta\s+de\s+rotina|rotina|check-?up|exames?\s+de\s+rotina|avalia[çc][ãa]o\s+de\s+exames|solicita[çc][ãa]o\s+de\s+exames|renova[çc][ãa]o\s+de\s+receita|emiss[ãa]o\s+de\s+laudo|atestado|orienta[çc][õo]es|sem\s+queixas|pendente\s+realiza[çc][ãa]o|teste\s+do\s+(?:olhinho|pezinho|orelhinha|linguinha|cora[çc][ãa]ozinho)|rea[çc][ãa]o\s+vacinal|icter[íi]cia\s+neonatal|anemia\s+fisiol[óo]gica|estrabismo\s+fisiol[óo]gico|h[ée]rnia\s+umbilical\s+fisiol[óo]gica|demanda\s+espont[âa]nea|retorno\s+m[ée]dico)\b/i;

window.CHRONIC_OR_IMPORTANT_CONDITION_RE = /\b(?:hipertens[ãa]o|has\b|diabet|dm\b|dm1\b|dm2\b|dmg\b|pr[ée]-diabet|intoler[âa]ncia\s+[àa]\s+glicose|resist[êe]ncia\s+insul[íi]nica|dislipidemia|dlp\b|hipercolesterolemia|hipertrigliceridemia|hipotireoidismo|hipertireoidismo|tireoidite|hashimoto|graves|b[óo]cio|n[óo]dulo\s+(?:tireoid|mam[áa]rio|pulmonar|hep[áa]tico|renal)|cisto\s+(?:ovariano|renal|hep[áa]tico|tireoid)|obesidade|sobrepeso|baixo\s+peso|desnutri[çc][ãa]o|s[íi]ndrome\s+metab[óo]lica|asma\b|dpoc\b|doen[çc]a\s+pulmonar\s+obstrutiva|bronquiectasia|fibrose\s+pulmonar|rinite\s+al[ée]rgica|apneia\s+do\s+sono|saos\b|insufici[êe]ncia\s+card[íi]aca|ic\b(?!\s*[:\-]?\s*\d)|icc\b|icfer\b|icfep\b|cardiopatia|coronariopatia|doen[çc]a\s+arterial\s+coronariana|dac\b|angina|infarto\s+pr[ée]vio|iam\b|fibrila[çc][ãa]o\s+atrial|flutter|arritmia|valvopatia|estenose\s+a[óo]rtica|insufici[êe]ncia\s+mitral|marca-?passo|avc\b|ave\b|ait\b|acidente\s+vascular|doen[çc]a\s+arterial\s+perif[ée]rica|daop\b|insufici[êe]ncia\s+venosa|varizes|trombose\s+venosa|tvp\b|tep\b|embolia\s+pulmonar|trombofilia|doen[çc]a\s+renal\s+cr[ôo]nica|drc\b|insufici[êe]ncia\s+renal\s+cr[ôo]nica|irc\b|nefropatia|nefrolit[íi]ase|lit[íi]ase\s+renal|c[áa]lculo\s+renal|rins?\s+polic[íi]sticos?|colelit[íi]ase|colecistolit[íi]ase|calculose\s+biliar|esteatose\s+hep[áa]tica|dheg\b|mash\b|nash\b|cirrose|hepatopatia|hepatite\s+[bc]\b|hepatite\s+cr[ôo]nica|hiv\b|aids\b|drge\b|doen[çc]a\s+do\s+refluxo|esofagite|barrett|gastrite\s+cr[ôo]nica|[úu]lcera\s+p[ée]ptica|polipose|p[óo]lipo|doen[çc]a\s+cel[íi]aca|doen[çc]a\s+de\s+crohn|retocolite\s+ulcerativa|doen[çc]a\s+inflamat[óo]ria\s+intestinal|s[íi]ndrome\s+do\s+intestino\s+irrit[áa]vel|diverticulose|doen[çc]a\s+diverticular|constipa[çc][ãa]o\s+cr[ôo]nica|hemorroid|depress[ãa]o|transtorno\s+depressivo|ansiedade|tag\b|transtorno\s+(?:misto\s+ansioso\s+e\s+depressivo|de\s+ansiedade|do\s+p[âa]nico|obsessivo|afetivo\s+bipolar|bipolar|psic[óo]tico|de\s+personalidade|alimentar|do\s+espectro\s+autista)|tab\b|toc\b|tea\b|autismo|tdah\b|esquizofrenia|ins[ôo]nia\s+cr[ôo]nica|depend[êe]ncia\s+qu[íi]mica|etilismo|alcoolismo|dem[êe]ncia|alzheimer|parkinson|epilepsia|enxaqueca|migr[âa]nea|cefaleia\s+cr[ôo]nica|neuropatia|neuralgia|esclerose\s+m[úu]ltipla|sequela|fibromialgia|osteoartrose|osteoartrite|artrose|gonartrose|coxartrose|espondiloartrose|h[ée]rnia\s+(?:de\s+disco|inguinal|incisional|epig[áa]strica|hiatal|de\s+hiato)|lombalgia\s+cr[ôo]nica|osteoporose|osteopenia|gota\b|hiperuricemia|artrite\s+reumatoide|l[úu]pus|les\b|espondilite|psor[íi]ase|dermatite\s+at[óo]pica|vitiligo|ros[áa]cea|hidradenite|anemia\s+(?:ferropriva|cr[ôo]nica|megalobl[áa]stica|falciforme)|talassemia|hiperplasia\s+prost[áa]tica|hpb\b|incontin[êe]ncia\s+urin[áa]ria|bexiga\s+hiperativa|s[íi]ndrome\s+dos\s+ov[áa]rios\s+polic[íi]sticos|sop\b|endometriose|adenomiose|miomatose|leiomioma|climat[ée]rio|menopausa|infertilidade|incongru[êe]ncia\s+de\s+g[êe]nero|neoplasia|c[âa]ncer|carcinoma|linfoma|leucemia|melanoma|tumor|glaucoma|catarata|retinopatia|surdez|hipoacusia|cirurgia\s+bari[áa]trica|p[óo]s-?bari[áa]trica|colecistectomia|histerectomia|mastectomia|tireoidectomia|revasculariza[çc][ãa]o|angioplastia|stent\b|pr[ée]-?ecl[âa]mpsia|ecl[âa]mpsia|diabetes\s+gestacional|placenta\s+pr[ée]via|aloimuniza[çc][ãa]o|incompet[êe]ncia\s+istmocervical|gesta[çc][ãa]o\s+gemelar|gesta[çc][ãa]o\s+de\s+alto\s+risco|risco\s+(?:aumentado|elevado)\s+para\s+pr[ée]-?ecl[âa]mpsia|tuberculose|hansen[íi]ase|s[íi]filis|chagas|cr[ôo]nic[oa])\b/i;

window.isStructuralHashLine = function(line) {
  const tr = String(line || '').trim();
  if (/^##/.test(tr)) return true;
  return /^#\s*(?:G\d|G\s+PV|IG\b|TS\b|TOXO\b|SOROLOGIAS\b|VACINAS\b|VACINA[ÇC][ÃA]O\b|CALEND[ÁA]RIO\s+VACINAL|SITUA[ÇC][ÃA]O\s+VACINAL|MUC\b|USO\s+CONT[ÍI]NUO|MEDICA[ÇC][ÕO]ES(?:\s+EM\s+USO)?|TABAGIS|EX-?TABAGIS|ALERGIA|CONSULTA\s+ODONTO|DUM\b|HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO\b|NASCIMENTO\b|TRIAGEM\s+NEONATAL|EQUIPE\s+PRESENTE|FAMILIAR\s*\/\s*CUIDADOR|$)/i.test(tr);
};

window.isInvalidHeaderHashLine = function(line) {
  const tr = String(line || '').trim();
  if (!tr || !tr.startsWith('#') || window.isStructuralHashLine(tr)) return false;
  const clean = tr.replace(/^#+\s*/, '').trim();
  if (!clean) return false;
  if (/^(?:nega\s+(?:comorbidades|doen[çc]as(?:\s+cr[ôo]nicas|\s+pr[ée]vias)?|problemas?\s+de\s+sa[úu]de|patologias?)|sem\s+(?:comorbidades|doen[çc]as(?:\s+cr[ôo]nicas|\s+pr[ée]vias)?|problemas?\s+de\s+sa[úu]de|patologias?)|(?:previamente\s+)?h[íi]gid[oa]|saud[áa]vel)\b/i.test(clean)) {
    return false;
  }
  if (/^(?:Paciente|M[ãa]e|Pai|Familiar|Acompanhante|Respons[áa]vel|Crian[çc]a|Lactente|Gestante)\s+(?:refere|relata|nega|comparece|apresenta|chega|trouxe|informa|vem|est[áa]|tem|teve|fez|usou|passou)\b/i.test(clean)) return true;
  if (/^(?:Oriento|Prescrevo|Solicito|Encaminho|Agendo|Renovo|Retorno|Realizo|Mantenho|Suspendo|Forne[çc]o|Entrego|Explico|Refor[çc]o|Reitero)\b/i.test(clean)) return true;
  if (/^(?:Aguardando\s+(?:exame|consulta|vaga|retorno|resultado|regula[çc][ãa]o|agendamento)|Em\s+fila\b|GERCON\b|SISREG\b|Regula[çc][ãa]o\b|LME\b|APAC\b|Atestado\b|Declara[çc][ãa]o\b|Receita\b)/i.test(clean)) return true;
  if (/^(?:Controle\s+(?:de\s+|domiciliar\s+de\s+)?(?:PA|HGT|glicemia|press[ãa]o)|Perfil\s+glic[êe]mico|MRPA)\s*:/i.test(clean)) return true;
  if (/^(?:Uso\s+de\b|Faz\s+uso\b|Fez\s+uso\b|Em\s+uso\s+de\b|Queixa\s+de\b|Relata\b|Refere\b|Nega\s+(?:febre|dor|tosse|v[ôo]mitos?|diarreia|sangramento|queixas?|sintomas?|quedas?|dispneia|intercorr[êe]ncias?)\b)/i.test(clean)) return true;
  if (/^(?:Dor\s+(?:em|na|no|ao|h[áa]|abdomin|tor[áa]c|lombar)|Sangramento\b|Les[ãa]o\s+(?:em|na|no)|Mancha\s+(?:em|na|no)|Ferida\s+(?:em|na|no)|Queda\b|Engasgo\b)/i.test(clean)) return true;
  if (/^(?:Alimenta[çc][ãa]o|Sono|Evacua[çc][õo]es|Diurese|H[áa]bitos?|Exame\s+f[íi]sico|Marcos\s+do\s+desenvolvimento|LABS|USG|Ecografia|Tomografia|Raio-?X|ECG|Peso|Altura|Estatura|Comprimento|PA|FC|FR|Tax|SpO2|HGT|IMC|PC)\s*:/i.test(clean)) return true;
  if (/\bh[áa]\s+\d+\s*(?:dias?|horas?|semanas?)\b/i.test(clean) && !/\b(?:cirurgia|histerectomia|colecistectomia|p[óo]s-?operat[óo]rio|PO\s+de|diagn[óo]stico|tratamento|gesta[çc][ãa]o|quimioterapia|radioterapia)\b/i.test(clean)) return true;
  if (/\.\s+[A-ZÀ-Ý]/.test(clean) || clean.length > 105) return true;
  return false;
};

window.isAcuteHeaderCondition = function(line) {
  const tr = String(line || '').trim();
  if (!tr || window.isStructuralHashLine(tr)) return false;
  const clean = tr.replace(/^#+\s*/, '').trim();
  if (!clean) return false;
  if (/^(?:nega\s+(?:comorbidades|doen[çc]as(?:\s+cr[ôo]nicas|\s+pr[ée]vias)?|problemas?\s+de\s+sa[úu]de|patologias?)|sem\s+(?:comorbidades|doen[çc]as(?:\s+cr[ôo]nicas|\s+pr[ée]vias)?|problemas?\s+de\s+sa[úu]de|patologias?)|(?:previamente\s+)?h[íi]gid[oa]|saud[áa]vel)\b/i.test(clean)) {
    return false;
  }
  if (/^ic\s*[:\-]?\s*\d/i.test(clean) || /\bidade\s+corrigida\b/i.test(clean) || /\b(?:hipovitaminose|defici[êe]ncia\s+de\s+vitamina|insufici[êe]ncia\s+de\s+vitamina)\b/i.test(clean)) {
    return true;
  }
  if (/\b(?:cr[ôo]nic[ao]s?|persistente|recorrente|de\s+repeti[çc][ãa]o|pr[ée]vi[oa]|p[óo]s-?operat[óo]rio|PO\s+de|sequela|hist[óo]rico\s+de|antecedente\s+de|cong[êe]nit[ao]|heredit[áa]ri[oa])\b/i.test(clean)) {
    return false;
  }
  if (/\b(?:agud[oa]s?|crise\s+(?:hipertensiva|asm[áa]tica|de\s+ansiedade|de\s+p[âa]nico|convulsiva|renal|biliar|[áa]lgica|enxaquecosa|vertiginosa|de\s+gota)|descompensa[çc][ãa]o\s+aguda|exacerba[çc][ãa]o|epis[óo]dio\s+agudo|quadro\s+agudo)\b/i.test(clean)) {
    return true;
  }
  if (window.CHRONIC_OR_IMPORTANT_CONDITION_RE.test(clean)) {
    return false;
  }
  return window.ACUTE_OR_ROUTINE_CONDITION_RE.test(clean);
};

window.isChronicOrImportantCondition = function(line) {
  const clean = String(line || '').trim().replace(/^#+\s*/, '').trim();
  if (!clean) return false;
  if (/^ic\s*[:\-]?\s*\d/i.test(clean) || /\bidade\s+corrigida\b/i.test(clean)) return false;
  return !window.isAcuteHeaderCondition(clean) && window.CHRONIC_OR_IMPORTANT_CONDITION_RE.test(clean);
};

window.areMedicalConditionsEquivalent = function(a, b) {
  const stripAccentsLower = (s) => String(s || '')
    .replace(/^#+\s*/, '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  const rawA = stripAccentsLower(a);
  const rawB = stripAccentsLower(b);
  if (!rawA || !rawB) return false;

  // Nunca confunde subtipos distintos de diabetes (DM1 vs DM2 vs DM gestacional)
  const isDm1 = (r) => /\b(?:dm\s*1|diabetes(?:\s+mellitus)?\s+tipo\s*1)\b/i.test(r);
  const isDm2 = (r) => /\b(?:dm\s*2|diabetes(?:\s+mellitus)?\s+tipo\s*2)\b/i.test(r);
  const isDmg = (r) => /\b(?:dmg|diabetes(?:\s+mellitus)?\s+gestacional)\b/i.test(r);
  if ((isDm1(rawA) && isDm2(rawB)) || (isDm2(rawA) && isDm1(rawB))) return false;
  if ((isDmg(rawA) && (isDm1(rawB) || isDm2(rawB))) || (isDmg(rawB) && (isDm1(rawA) || isDm2(rawA)))) return false;

  const compact = (r) => r.replace(/[^a-z0-9]/g, '');
  const getTokens = (r) => r.split(/[^a-z0-9]+/).filter(Boolean);
  const stripParens = (r) => r.replace(/\([^)]*\)/g, ' ');

  const na = compact(rawA);
  const nb = compact(rawB);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.length >= 6 && nb.length >= 6 && (na.includes(nb) || nb.includes(na))) return true;

  const coreA = compact(stripParens(rawA));
  const coreB = compact(stripParens(rawB));
  if (coreA.length >= 6 && coreB.length >= 6 && (coreA.includes(coreB) || coreB.includes(coreA))) return true;

  const tokensA = getTokens(rawA);
  const tokensB = getTokens(rawB);

  const synonymGroups = [
    ['has', 'hipertensao', 'hipertensaoarterial', 'hipertensaoarterialsistemica'],
    ['dm', 'dm2', 'diabetes', 'diabetesmellitus', 'diabetesmellitustipo2', 'diabetestipo2'],
    ['dm1', 'diabetesmellitustipo1', 'diabetestipo1'],
    ['dmg', 'diabetesgestacional', 'diabetesmellitusgestacional'],
    ['dlp', 'dislipidemia', 'hipercolesterolemia', 'hipertrigliceridemia', 'dislipidemiamista'],
    ['tag', 'transtornodeansiedadegeneralizada', 'ansiedade', 'transtornodeansiedade'],
    ['tdm', 'depressao', 'transtornodepressivo', 'transtornodepressivomaior', 'episodiodepressivo'],
    ['drc', 'doencarenalcronica', 'insuficienciarenalcronica', 'irc'],
    ['dpoc', 'doencapulmonarobstrutivacronica', 'enfisemapulmonar'],
    ['drge', 'doencadorefluxogastroesofagico', 'refluxogastroesofagico'],
    ['hpb', 'hiperplasiaprostaticabenigna', 'hiperplasiaprostatica'],
    ['sop', 'sindromedosovariospolicisticos', 'ovariospolicisticos'],
    ['ic', 'icc', 'icfer', 'icfep', 'icfemr', 'icfelr', 'insuficienciacardiaca', 'insuficienciacardiacacongestiva', 'insuficienciacardiacacomfracaodeejecaoreduzida', 'insuficienciacardiacacomfracaodeejecaopreservada'],
    ['iam', 'iamcsst', 'iamssst', 'infartoagudodomiocardio', 'infartodomiocardio', 'infartoprevio'],
    ['dac', 'doencaarterialcoronariana', 'coronariopatia', 'cardiopatiaisquemica'],
    ['avc', 'ave', 'acidentevascularcerebral', 'acidentevascularencefalico'],
    ['fa', 'fibrilacaoatrial'],
    ['tab', 'transtornoafetivobipolar', 'transtornobipolar'],
    ['tea', 'autismo', 'transtornodoespectroautista', 'transtornodoespectroautistatea'],
    ['tdah', 'transtornodedeficitdeatencaoehiperatividade', 'transtornodedeficitdeatencao'],
    ['toc', 'transtornoobsessivocompulsivo'],
    ['rinite', 'rinitealergica'],
    ['asma', 'asmabronquica'],
    ['hipotireoidismo', 'hipotireoidismoprimario', 'hipotireoidismosubclinico'],
    ['obesidade', 'obesidadegrau1', 'obesidadegrau2', 'obesidadegrau3', 'obesidadegraui', 'obesidadegrauii', 'obesidadegrauiii'],
    ['transtornodepressivoeansioso', 'transtornomistoansiosoedepressivo', 'depressaoeansiedade'],
    ['anemiaferropriva', 'anemiapordeficienciadeferro', 'anemiaferropenica'],
    ['prolapsovaginal', 'prolapsogenital', 'prolapsodecupulavaginal', 'prolapsodeparedevaginal', 'prolapsouterino', 'prolapsodeorgaospelvicos'],
    ['incontinenciaurinaria', 'incontinenciaurinariadeurgencia', 'incontinenciaurinariadeesforco', 'incontinenciaurinariamista'],
    ['calculorenal', 'nefrolitiase', 'litiaserenal', 'urolitiase'],
    ['colelitiase', 'calculosebiliar', 'colecistolitiase'],
    ['esteatosehepatica', 'dheg', 'dhgna', 'masld', 'mash', 'nash'],
    ['osteoartrose', 'osteoartrite', 'artrose', 'gonartrose', 'coxartrose'],
    ['enxaqueca', 'migranea'],
    ['hipertrofiamamaria', 'gigantomastia']
  ];

  const matchesGroupKey = (compactVal, tokens, k) => compactVal === k || tokens.includes(k) || (k.length >= 5 && compactVal.includes(k));
  for (const grp of synonymGroups) {
    const aIn = grp.some(k => matchesGroupKey(na, tokensA, k));
    const bIn = grp.some(k => matchesGroupKey(nb, tokensB, k));
    if (aIn && bIn) return true;
  }
  return false;
};

// ============================================================================
// EXTRATOR E ESTRUTURADOR DETERMINÍSTICO DA EVOLUÇÃO ANTERIOR (BLINDAGEM DE #,
// SUB-ITENS "-", IG POR ECO, VACINAS, SOROLOGIAS E HISTÓRICO DE EXAMES)
// ============================================================================
window.parsePreviousConsultationData = function(prevRawText, options = {}) {
  const raw = String(prevRawText || '').trim();
  if (!raw) return null;

  const lines = raw.split(/\r?\n/);
  const headerLines = [];
  const headerGroups = []; // Cada grupo: { hashLine: '# ...', subLines: ['- ...', '> ...'] }
  const unstructuredHeaderLines = [];
  const extractedMucFromDashLines = [];
  const labExamLines = [];
  const usgExamLines = [];
  const avaliacaoLines = [];
  const condutaLines = [];

  let currentSection = 'header';
  let currentGroup = null;
  let currentUsgEntry = [];
  let explicitHeaderLineCount = 0;
  let seenSubjetivoHeader = false;
  let seenNarrativeInSubjetivo = false;

  const flushUsgEntry = () => {
    if (currentUsgEntry.length > 0) {
      usgExamLines.push(currentUsgEntry.join('\n').trim());
      currentUsgEntry = [];
    }
  };

  // Detecta se uma sub-linha "- ..." no cabeçalho antigo na verdade é uma medicação solta (ex.: "- Omeprazol 20mg (1-0-0)", "- NPH (12-0-8)")
  const isDashMedicationLine = (str) => {
    const clean = String(str || '').replace(/^[-*•>]+\s*/, '').trim();
    if (!clean) return false;
    // Não confundir vacinas, sorologias ou medidas/dados do parto (ex.: "PN: 3250 g") com medicações
    if (/^(?:DT|DTPA|VSR|VVSR|COVID|INFLUENZA|HEPATITE|ANTITET[ÂA]NICA|TR\s+HIV|\d{2}\/\d{2}\/\d{2,4})/i.test(clean)) return false;
    if (/\b(?:comprimento|peso\s+ao\s+nascer|pn\s*:|pc\s*:|capurro|apgar|intercorr[êe]ncias|orelhinha|olhinho|cora[çc][ãa]ozinho|pezinho|linguinha|via\s+de\s+parto|tipo\s+de\s+parto|idade\s+gestacional)\b/i.test(clean)) return false;
    return /\b(?:\d+\s*(?:mg|mcg|g|ui|ml|cp|comp|c[áa]ps|gt|gotas|jatos)\b|\(\s*\d+\s*-\s*\d+\s*-\s*\d+\s*\)|\b(?:nph|regular|glargina|detemir|degludeca|losartana|enalapril|captopril|ramipril|anlodipino|nifedipino|hidroclorotiazida|hctz|furosemida|espironolactona|indapamida|atenolol|metoprolol|propranolol|carvedilol|sinvastatina|atorvastatina|rosuvastatina|ciprofibrato|metformina|gliclazida|glibenclamida|dapagliflozina|empagliflozina|omeprazol|pantoprazol|esomeprazol|aas|clopidogrel|varfarina|rivaroxabana|apixabana|levotiroxina|puran|sertralina|fluoxetina|escitalopram|citalopram|paroxetina|venlafaxina|duloxetina|amitriptilina|nortriptilina|bupropiona|trazodona|mirtazapina|clonazepam|diazepam|alprazolam|zolpidem|quetiapina|risperidona|haloperidol|olanzapina|carbonato\s+de\s+l[íi]tio|[áa]cido\s+valproico|valproato|carbamazepina|lamotrigina|topiramato|fenito[íi]na|fenobarbital|gabapentina|pregabalina|levodopa|pramipexol|donepezila|memantina|[áa]cido\s+f[óo]lico|sulfato\s+ferroso|carbonato\s+de\s+c[áa]lcio|colecalciferol|vitamina\s+d|alendronato|salbutamol|beclometasona|budesonida|formoterol|tiotr[óo]pio|prednisona|tansulosina|doxazosina|finasterida|dutasterida)\b)/i.test(clean);
  };

  // Detecta subtítulos vazios / espúrios dentro da área de exames para nunca replicá-los
  const isSpuriousExamSubheader = (str) => {
    const clean = String(str || '').replace(/^[-*#•>\s]+/, '').replace(/[:\s]+$/, '').trim();
    return /^(?:ULTRASSONOGRAFIAS?\s*(?:\/\s*IMAGEM)?|EXAMES?\s+DE\s+IMAGEM|IMAGEM|LABORATORIAIS|EXAMES?\s+LABORATORIAIS|EXAMES?\s+COMPLEMENTARES|LABS|LABORAT[ÓO]RIO|ECOGRAFIAS?|ULTRASSOM|USG)$/i.test(clean);
  };

  const now = new Date();
  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const cleanSectionLine = trimmed
      .replace(/^[*#\s]+/, '')
      .replace(/[*#\s]+$/, '')
      .trim();

    // Reconhece cabeçalhos padrão e variações de evolução antiga/externa ANTES de ignorar títulos "## ... ##"
    // (evita que "## SUBJETIVO ##" ou "## CONDUTA ##" fiquem presos em currentSection === 'header'!)
    if (/^(?:\d+[\.\-\)]\s*)?(?:SUBJETIVO|ANAMNESE|HIST[ÓO]RIA(?:\s+CL[ÍI]NICA)?|HDA|QUEIXA\s+PRINCIPAL|QP)\s*:?$|^(?:\d+[\.\-\)]\s*)?S(?:\s*[:\-]|\s*$)/i.test(cleanSectionLine)
      || /^(?:\d+[\.\-\)]\s*)?(?:SUBJETIVO|ANAMNESE|HDA|QUEIXA\s+PRINCIPAL)\s*[:\-]\s*/i.test(cleanSectionLine)) {
      flushUsgEntry();
      currentSection = 'subjetivo';
      seenSubjetivoHeader = true;
      seenNarrativeInSubjetivo = false;
      continue;
    }
    if (/^(?:\d+[\.\-\)]\s*)?(?:OBJETIVO(?:\s*\(EXAME\s+F[ÍI]SICO\))?|EXAME\s+F[ÍI]SICO|EXAME\s+CL[ÍI]NICO|EF)\s*:?$|^(?:\d+[\.\-\)]\s*)?O(?:\s*[:\-]|\s*$)/i.test(cleanSectionLine)
      || /^(?:\d+[\.\-\)]\s*)?(?:OBJETIVO|EXAME\s+F[ÍI]SICO)\s*[:\-]\s*/i.test(cleanSectionLine)) {
      flushUsgEntry();
      currentSection = 'objetivo';
      continue;
    }
    const labHdrMatch = cleanSectionLine.match(/^(?:\d+[\.\-\)]\s*)?(?:EXAMES\s+COMPLEMENTARES|EXAMES\s+LABORATORIAIS|EXAMES|LABS|LABORAT[ÓO]RIO)\s*:?\s*(.*)$/i);
    if (labHdrMatch) {
      flushUsgEntry();
      currentSection = 'exames_labs';
      if (labHdrMatch[1] && labHdrMatch[1].trim() && !isSpuriousExamSubheader(labHdrMatch[1])) {
        const inlineLab = labHdrMatch[1].trim();
        labExamLines.push(inlineLab.startsWith('-') ? inlineLab : `- ${inlineLab}`);
      }
      continue;
    }
    const usgHdrMatch = cleanSectionLine.match(/^(?:\d+[\.\-\)]\s*)?(?:ULTRASSONOGRAFIAS?(?:\s*\/\s*IMAGEM)?|ECOGRAFIAS?|EXAMES\s+DE\s+IMAGEM|IMAGEM|USG|US|RAIO-X|TC|RM)\s*:?\s*(.*)$/i);
    if (usgHdrMatch) {
      flushUsgEntry();
      currentSection = 'exames_usg';
      if (usgHdrMatch[1] && usgHdrMatch[1].trim() && !isSpuriousExamSubheader(usgHdrMatch[1])) {
        const inlineUsg = usgHdrMatch[1].trim();
        currentUsgEntry.push(inlineUsg.startsWith('-') ? inlineUsg : `- ${inlineUsg}`);
      }
      continue;
    }
    if (/^(?:\d+[\.\-\)]\s*)?(?:RASTREAMENTOS|SOROLOGIAS\s+E\s+INFECTOLOGIA|TERAPIA\s+HORMONAL)\b/i.test(cleanSectionLine)) {
      flushUsgEntry();
      currentSection = 'other_structured';
      continue;
    }
    const avalHdrMatch = cleanSectionLine.match(/^(?:(?:\d+[\.\-\)]\s*)?(?:AVALIA[ÇC][ÃA]O(?:\s+E\s+CRIT[ÉE]RIOS)?|HIP[ÓO]TESE(?:S)?(?:\s+DIAGN[ÓO]STICA[S]?)?|DIAGN[ÓO]STICO(?:S)?|IMPRESS[ÃA]O(?:\s+DIAGN[ÓO]STICA)?)\b|(?:\d+[\.\-\)]\s*)?A(?:\s*[:\-]|\s*$))\s*[:\-–]?\s*(.*)$/i);
    if (avalHdrMatch) {
      flushUsgEntry();
      currentSection = 'avaliacao';
      if (avalHdrMatch[1] && avalHdrMatch[1].trim()) avaliacaoLines.push(avalHdrMatch[1].trim());
      continue;
    }
    const condHdrMatch = cleanSectionLine.match(/^(?:(?:\d+[\.\-\)]\s*)?(?:CONDUTA|PLANO(?:\s+TERAP[ÊE]UTICO)?|PLANEJAMENTO|TRATAMENTO|PRESCRI[ÇC][ÃA]O|ORIENTA[ÇC][ÕO]ES|CD)\b|(?:\d+[\.\-\)]\s*)?P(?:\s*[:\-]|\s*$))\s*[:\-–]?\s*(.*)$/i);
    if (condHdrMatch) {
      flushUsgEntry();
      currentSection = 'conduta';
      if (condHdrMatch[1] && condHdrMatch[1].trim()) condutaLines.push(condHdrMatch[1].trim());
      continue;
    }

    // Ignora títulos de consulta no topo (inclusive títulos malformados com apenas um "#" na frente, ex.: "# ATENDIMENTO DA PESSOA TRANS (CONSULTA MÉDICA) ##")
    if (/^#+\s*.*##\s*$/.test(trimmed)) {
      currentGroup = null;
      continue;
    }
    if (/^#+\s*(?:ATENDIMENTO\s+DA\s+PESSOA|CONSULTA\s+(?:GERAL|M[ÉE]DICA|DE\s+PR[ÉE]-NATAL|DE\s+PUERICULTURA|AGENDADA)|DEMANDA\s+ESPONT[ÂA]NEA|RETORNO\s+M[ÉE]DICO|VISITA\s+DOMICILIAR|INTERCONSULTA|DISCUSS[ÃA]O\s+COM\s+TELESSA[ÚU]DE|REGISTRO\s+POSTERIOR)\b/i.test(trimmed)) {
      currentGroup = null;
      continue;
    }

    // Se dentro do OBJETIVO ou HEADER aparecer uma linha explícita "- LABS DD/MM/AAAA:" ou "- US / - USG / - ECO", captura automaticamente como exame!
    const isExplicitLabLineAnywhere = /^(?:-\s*)?LABS\b(?:\s+\d{2}\/\d{2}\/\d{2,4})?\s*:/i.test(trimmed);
    const isExplicitUsgLineAnywhere = /^(?:-\s*)?(?:US\s+(?:OBST[ÉE]TRIC|MORFOL[ÓO]GIC|TRANSVAGINAL|TV|ABD|MAM[ÁA]RI|TIREOIDE|PELVIC|P[ÉE]LVIC|VAGINAL)|USG\b|ECOGRAFIA\b|ULTRASSONOGRAFIA\s+(?:OBST[ÉE]TRIC|MORFOL[ÓO]GIC|TRANSVAGINAL))/i.test(trimmed);
    if ((currentSection === 'objetivo' || currentSection === 'header') && (isExplicitLabLineAnywhere || isExplicitUsgLineAnywhere)) {
      flushUsgEntry();
      currentSection = isExplicitUsgLineAnywhere ? 'exames_usg' : 'exames_labs';
    }

    if (currentSection === 'subjetivo') {
      if (!trimmed) continue;
      const isSoapLeakHash = /^#\s*(?:S|O|A|P|CD|SUBJETIVO|OBJETIVO|AVALIA[ÇC][ÃA]O|CONDUTA|PLANO|ANAMNESE|EXAME\s+F[ÍI]SICO)(?:\s*[:\-].*|\s*)$/i.test(trimmed);
      const isUnhashedTopField = !seenNarrativeInSubjetivo && /^(?:Hist[óo]rico\s+(?:do\s+parto|perinatal|neonatal)|Dados\s+(?:do\s+(?:parto|nascimento)|perinatais)|Antecedentes\s+(?:perinatais|do\s+parto)|Parto|Nascimento|Triagem\s+neonatal|MUC|Medica[çc][õo]es(?:\s+em\s+uso)?|Uso\s+cont[íi]nuo|Alergias?|Tabagis(?:mo|ta)|Vacinas?|Vacina[çc][ãa]o|Calend[áa]rio\s+vacinal|Situa[çc][ãa]o\s+vacinal)\s*:/i.test(trimmed);
      if ((trimmed.startsWith('#') && !isSoapLeakHash) || isUnhashedTopField) {
        currentSection = 'header';
      } else {
        seenNarrativeInSubjetivo = true;
        continue;
      }
    }

    if (currentSection === 'header') {
      if (!trimmed) continue;
      let processedLine = trimmed;
      if (currentGroup && /^[•*]\s+/.test(processedLine)) {
        processedLine = processedLine.replace(/^[•*]\s+/, '- ');
      }

      // Normaliza cabeçalhos de parto/triagem e campos estruturais escritos sem '#' na evolução anterior
      if (!processedLine.startsWith('#') && !processedLine.startsWith('-') && !processedLine.startsWith('>')) {
        if (/^(?:Hist[óo]rico\s+(?:do\s+parto|perinatal|neonatal)|Dados\s+(?:do\s+(?:parto|nascimento)|perinatais)|Antecedentes\s+(?:perinatais|do\s+parto)|Parto|Nascimento|Triagem\s+neonatal)(?:\s*:\s*.*)?$/i.test(processedLine)) {
          processedLine = `# ${processedLine}`;
        } else if (/^(?:MUC|Medica[çc][õo]es(?:\s+em\s+uso)?|Uso\s+cont[íi]nuo)\s*:/i.test(processedLine)) {
          processedLine = `# MUC: ${processedLine.replace(/^(?:MUC|Medica[çc][õo]es(?:\s+em\s+uso)?|Uso\s+cont[íi]nuo)\s*:\s*/i, '').trim()}`;
        } else if (/^Alergias?\s*:/i.test(processedLine)) {
          processedLine = `# Alergias: ${processedLine.replace(/^Alergias?\s*:\s*/i, '').trim()}`;
        } else if (/^Tabagis(?:mo|ta)\s*:/i.test(processedLine)) {
          processedLine = `# Tabagista: ${processedLine.replace(/^Tabagis(?:mo|ta)\s*:\s*/i, '').trim()}`;
        } else if (/^(?:Vacinas?|Vacina[çc][ãa]o|Calend[áa]rio\s+vacinal|Situa[çc][ãa]o\s+vacinal)\s*:/i.test(processedLine)) {
          processedLine = `# Vacinas: ${processedLine.replace(/^(?:Vacinas?|Vacina[çc][ãa]o|Calend[áa]rio\s+vacinal|Situa[çc][ãa]o\s+vacinal)\s*:\s*/i, '').trim()}`;
        }
      }

      // Descompacta texto corrido inline em "# Histórico do parto: ..." ou "# Triagem neonatal: ..." em sub-linhas
      if (/^#\s*(?:Hist[óo]rico\s+(?:do\s+parto|perinatal|neonatal)|Dados\s+(?:do\s+(?:parto|nascimento)|perinatais)|Antecedentes\s+(?:perinatais|do\s+parto)|Parto|Nascimento)\s*:/i.test(processedLine)) {
        const hm = processedLine.match(/^#\s*([^:]+?)\s*:\s*(.*)$/);
        const inlineBirth = hm ? (hm[2] || '').trim() : '';
        const canonicalBirthHash = '# Histórico do parto';
        headerLines.push(canonicalBirthHash);
        explicitHeaderLineCount++;
        currentGroup = { hashLine: canonicalBirthHash, subLines: [] };
        headerGroups.push(currentGroup);
        if (inlineBirth) {
          const clauses = inlineBirth
            .split(/(?<=\S)\.\s+|;\s+/)
            .map(c => c.replace(/\.\s*$/, '').trim())
            .filter(Boolean);
          for (const cl of clauses) {
            let subFormatted = '';
            if (/^(?:idade\s+gestacional|idade\s+por\s+capurro|capurro|IG(?:\s+ao\s+nascer|\s+por\s+capurro)?)\b/i.test(cl)) {
              const igVal = cl.replace(/^(?:idade\s+gestacional(?:\s+por\s+capurro)?|idade\s+por\s+capurro|capurro|IG(?:\s+ao\s+nascer|\s+por\s+capurro)?)\s*:?\s*/i, '').trim();
              if (igVal) subFormatted = `- Idade por capurro: ${igVal}`;
            } else if (/^APGAR\b/i.test(cl)) {
              const apVal = cl.replace(/^APGAR\s*:?\s*/i, '').trim();
              if (apVal) subFormatted = `- APGAR: ${apVal}`;
            } else if (/^(?:Intercorr[êe]ncia(?:s)?(?:\s+neonata(?:l|is))?|Nega\s+intercorr[êe]ncias?|Sem\s+intercorr[êe]ncias?)\b/i.test(cl)) {
              if (/^(?:Nega|Sem)\s+intercorr/i.test(cl)) {
                subFormatted = '- Intercorrências: Nenhuma';
              } else {
                const intVal = cl.replace(/^Intercorr[êe]ncia(?:s)?(?:\s+neonata(?:l|is))?\s*:?\s*/i, '').trim();
                if (intVal) subFormatted = `- Intercorrências: ${intVal}`;
              }
            } else {
              subFormatted = `- ${cl}`;
            }
            if (subFormatted) {
              headerLines.push(subFormatted);
              currentGroup.subLines.push(subFormatted);
            }
          }
        }
        continue;
      }

      if (/^#\s*Triagem\s+neonatal\b/i.test(processedLine)) {
        const tm = processedLine.match(/^#\s*Triagem\s+neonatal(?:\s*:\s*(.*))?$/i);
        const inlineTri = tm ? (tm[1] || '').trim() : '';
        const canonicalTriHash = '# Triagem neonatal:';
        headerLines.push(canonicalTriHash);
        explicitHeaderLineCount++;
        currentGroup = { hashLine: canonicalTriHash, subLines: [] };
        headerGroups.push(currentGroup);
        if (inlineTri) {
          if (/\b(?:orelhinha|olhinho|cora[çc][ãa]ozinho|pezinho|linguinha)\b/i.test(inlineTri)
            && /\bnorma(?:l|is)\b/i.test(inlineTri)
            && !/\b(?:alterad|anormal|suspeit|reteste|encaminh)\b/i.test(inlineTri)
            && !inlineTri.includes(':')) {
            const triChecks = [
              ['Orelhinha', /\borelhinha\b/i],
              ['Olhinho', /\bolhinho\b/i],
              ['Coraçãozinho', /\bcora[çc][ãa]ozinho\b/i],
              ['Pezinho', /\bpezinho\b/i],
              ['Linguinha', /\blinguinha\b/i]
            ];
            for (const [label, re] of triChecks) {
              if (re.test(inlineTri)) {
                const subTri = `>> ${label}: normal`;
                headerLines.push(subTri);
                currentGroup.subLines.push(subTri);
              }
            }
          } else {
            const triParts = inlineTri.split(/\s*;\s*|\s*\|\s*|\.\s+/).map(s => s.replace(/\.\s*$/, '').trim()).filter(Boolean);
            for (const tp of triParts) {
              const subTri = `>> ${tp.replace(/^(?:Teste\s+d[ao]\s+)/i, '')}`;
              headerLines.push(subTri);
              currentGroup.subLines.push(subTri);
            }
          }
        }
        continue;
      }

      if (/^#\s*(?:Vacinas?|Vacina[çc][ãa]o|Calend[áa]rio\s+vacinal|Situa[çc][ãa]o\s+vacinal)\s*:\s*\S+/i.test(processedLine)) {
        const vm = processedLine.match(/^#\s*(?:Vacinas?|Vacina[çc][ãa]o|Calend[áa]rio\s+vacinal|Situa[çc][ãa]o\s+vacinal)\s*:\s*(.*)$/i);
        const inlineVac = vm ? (vm[1] || '').trim() : '';
        const canonicalVacHash = '# Vacinas:';
        headerLines.push(canonicalVacHash);
        explicitHeaderLineCount++;
        currentGroup = { hashLine: canonicalVacHash, subLines: [] };
        headerGroups.push(currentGroup);
        if (inlineVac) {
          const vacItems = inlineVac.includes('|')
            ? inlineVac.split(/\s*\|\s*/).map(s => s.trim()).filter(Boolean)
            : [inlineVac];
          for (const vi of vacItems) {
            const subVac = vi.startsWith('-') ? vi : `- ${vi}`;
            headerLines.push(subVac);
            currentGroup.subLines.push(subVac);
          }
        }
        continue;
      }

      const isPerinatalGroup = Boolean(
        currentGroup && /^#\s*(?:HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO|NASCIMENTO|TRIAGEM\s+NEONATAL)\b/i.test(currentGroup.hashLine)
      );
      if (
        isPerinatalGroup
        && !processedLine.startsWith('#')
        && !processedLine.startsWith('-')
        && !processedLine.startsWith('>')
        && !/^(?:Vacinas?|MUC|Medica[çc][õo]es|Alergias?|Tabagis|Ex-?tabagis|Comorbidades?|Etilismo|Hist[óo]rico\s+familiar)\s*:/i.test(processedLine)
        && processedLine.length <= 220
        && /^(?:Idade|Capurro|IG\b|Comprimento|Estatura|Est\b|PC\b|PN\b|Peso|PT\b|APGAR|TS\b|Tipo\s+sangu|CD\b|Coombs|Parto|Via\s+de\s+parto|Tipo\s+de\s+parto|Cesariana|Ces[áa]rea|Normal|Vaginal|Intercorr|Nega\s+intercorr|Sem\s+intercorr|Orelhinha|Olhinho|Cora[çc][ãa]ozinho|Pezinho|Linguinha|Teste\s+d[ao]\s+(?:pezinho|olhinho|orelhinha|cora[çc][ãa]ozinho|linguinha))(?:\s*:|\s+\d|\s+(?:normal|alterad|ces|vag|induzid|neonata|\w)|$)/i.test(processedLine)
      ) {
        const isScreeningGroup = /^#\s*TRIAGEM\s+NEONATAL\b/i.test(currentGroup.hashLine)
          || /^(?:Orelhinha|Olhinho|Cora[çc][ãa]ozinho|Pezinho|Linguinha|Teste\s+d[ao]\s+(?:pezinho|olhinho|orelhinha|cora[çc][ãa]ozinho|linguinha))\b/i.test(processedLine);
        processedLine = isScreeningGroup ? `>> ${processedLine}` : `- ${processedLine}`;
      }

      // Se a linha NÃO começa com '#' e NÃO é sub-linha vinculada a um grupo '#', não pertence ao cabeçalho '#'
      // e encerra o grupo '#' anterior para que sub-linhas soltas seguintes (ex.: após "Etilismo:") não vazem para a patologia acima!
      if (!processedLine.startsWith('#') && !processedLine.startsWith('-') && !processedLine.startsWith('>') && !processedLine.startsWith('>>')) {
        currentGroup = null;
        if (seenSubjetivoHeader) {
          currentSection = 'subjetivo';
          seenNarrativeInSubjetivo = true;
        }
        unstructuredHeaderLines.push(processedLine);
        continue;
      }
      if ((processedLine.startsWith('-') || processedLine.startsWith('>') || processedLine.startsWith('>>')) && !currentGroup) {
        if (isDashMedicationLine(processedLine)) {
          extractedMucFromDashLines.push(processedLine.replace(/^[-*•>]+\s*/, '').trim());
        } else {
          unstructuredHeaderLines.push(processedLine);
        }
        continue;
      }

      // Se for uma linha com traço "- Medicamento 20mg (1-0-0)" solta abaixo de uma condição "#" (como no Exemplo 6),
      // NÃO anexa como sub-linha da condição "#" — guarda para a # MUC!
      // Também bloqueia vazamento de sub-linha de etilismo (ex.: "- consome cerveja...") abaixo de condição não relacionada!
      if ((processedLine.startsWith('-') || processedLine.startsWith('>')) && !processedLine.startsWith('>>')) {
        const parentHash = currentGroup ? currentGroup.hashLine.toUpperCase() : '';
        const isProtectedHeaderSubgroup = /^#\s*(?:VACINAS|SOROLOGIAS|HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO|NASCIMENTO|TRIAGEM\s+NEONATAL)\b/i.test(parentHash);
        const isUnderAlcoholGroup = /^#\s*(?:ETILISM|[ÁA]LCOOL|USO\s+DE\s+SUBST|DEPEND[ÊE]NCIA|H[ÁA]BITOS)/i.test(parentHash);
        if (!isUnderAlcoholGroup && /^[-*•>]+\s*(?:(?:eventualmente\s+)?consome\s+(?:cerveja|vinho|[áa]lcool|destilado|bebida\s+alco[óo]lica)|etilismo\b)/i.test(processedLine)) {
          unstructuredHeaderLines.push(processedLine);
          continue;
        }
        if (!isProtectedHeaderSubgroup && isDashMedicationLine(processedLine)) {
          extractedMucFromDashLines.push(processedLine.replace(/^[-*•>]+\s*/, '').trim());
          continue;
        }
      }

      // Normaliza linhas antigas de tabagismo e alergias para os campos padrão "# Tabagista:" e "# Alergias:"
      if (/^#\s*Nega\s+tabagismo\s*\/\s*etilismo\b/i.test(processedLine)) {
        headerLines.push('# Nega etilismo');
        headerGroups.push({ hashLine: '# Nega etilismo', subLines: [] });
        processedLine = '# Tabagista: Nega';
      } else if (/^#\s*(?:Nega\s+tabagismo|N[ãa]o\s+tabagista|Sem\s+tabagismo)\s*$/i.test(processedLine)) {
        processedLine = '# Tabagista: Nega';
      } else if (/^#\s*(?:Tabagis(?:ta|to|mo)\s*:\s*)?Ex-?tabagista\b(.*)$/i.test(processedLine)) {
        const restEx = processedLine.replace(/^#\s*(?:Tabagis(?:ta|to|mo)\s*:\s*)?Ex-?tabagista\s*:?\s*/i, '').trim();
        processedLine = restEx ? `# Ex-tabagista (${restEx.replace(/^\(|\)$/g, '')})` : '# Ex-tabagista';
      } else if (/^#\s*Tabagista\s+passiv([oa])\b(.*)$/i.test(processedLine)) {
        const mPass = processedLine.match(/^#\s*Tabagista\s+passiv([oa])\s*:?\s*(.*)$/i);
        const genderChar = mPass ? mPass[1].toLowerCase() : 'o';
        const extraPass = mPass && mPass[2] ? mPass[2].trim() : '';
        processedLine = extraPass ? `# Tabagista: Tabagista passiv${genderChar} (${extraPass})` : `# Tabagista: Tabagista passiv${genderChar}`;
      } else if (/^#\s*(?:Nega\s+alergias?(?:\s+medicamentosas?)?|Sem\s+alergias?)\s*$/i.test(processedLine)) {
        processedLine = '# Alergias: Nega';
      }

      // Atualiza automaticamente a IG se houver linha "# IG ... POR ECO COM X SEM EM DD/MM/AAAA" mantendo os dados da Eco intactos!
      const igEcoMatch = processedLine.match(/^#\s*IG\s*(?:(\d+)\s*(?:\+|sem\w*|s)\s*(\d+)?)?\s*POR\s+ECO\s+COM\s+(\d+)\s*SEM[A-Z]*(?:\s*E\s*(\d+)\s*DIAS?)?\s+EM\s+(\d{2})\/(\d{2})\/(\d{4})(.*)$/i);
      if (igEcoMatch) {
        const ecoW = parseInt(igEcoMatch[3], 10);
        const ecoD = parseInt(igEcoMatch[4] || '0', 10);
        const dd = parseInt(igEcoMatch[5], 10);
        const mm = parseInt(igEcoMatch[6], 10);
        const yyyy = parseInt(igEcoMatch[7], 10);
        const tail = igEcoMatch[8] || '';
        const ecoDate = new Date(yyyy, mm - 1, dd, 12, 0, 0);
        if (!isNaN(ecoDate.getTime()) && ecoDate <= todayNoon) {
          const daysElapsed = Math.round((todayNoon - ecoDate) / 86400000);
          const totalDays = (ecoW * 7 + ecoD) + daysElapsed;
          const curW = Math.floor(totalDays / 7);
          const curD = totalDays % 7;
          const ecoWStr = igEcoMatch[3];
          const ecoDStr = igEcoMatch[4] ? ` E ${igEcoMatch[4]} DIAS` : '';
          processedLine = `# IG ${curW}+${curD} POR ECO COM ${ecoWStr} SEM${ecoDStr} EM ${igEcoMatch[5]}/${igEcoMatch[6]}/${igEcoMatch[7]}${tail}`;
        }
      }

      headerLines.push(processedLine);
      if (processedLine.startsWith('#')) {
        explicitHeaderLineCount++;
        currentGroup = { hashLine: processedLine, subLines: [] };
        headerGroups.push(currentGroup);
      } else if ((processedLine.startsWith('-') || processedLine.startsWith('>')) && currentGroup) {
        currentGroup.subLines.push(processedLine);
      }
    } else if (currentSection === 'exames_labs' || currentSection === 'exames_usg') {
      if (!trimmed || trimmed === '-' || isSpuriousExamSubheader(trimmed)) continue;
      const isImagingLine = /^(?:-\s*)?(?:US\b|USG\b|ECO\b|ECOGRAFIA|ULTRASSOM|ULTRASSONOGRAFIA|ECOCARDIO|RX\b|RAIO|TC\b|TOMOGRAFIA|RM\b|RESSON|MAMOGRAFIA)/i.test(trimmed)
        || /\b(?:feto\s+[úu]nico|placenta|l[íi]quido\s+amni[óo]tico|biometria\s+fetal|saco\s+gestacional|morfologia\s+fetal)\b/i.test(trimmed);
      const isLabStartLine = /^(?:-\s*)?(?:LABS\b|LABORAT[ÓO]RIO|\d{2}\/\d{2}\/\d{2,4}\s*:)/i.test(trimmed);

      if (isImagingLine) {
        flushUsgEntry();
        currentSection = 'exames_usg';
        currentUsgEntry.push(trimmed.startsWith('-') ? trimmed : `- ${trimmed}`);
      } else if (isLabStartLine) {
        flushUsgEntry();
        currentSection = 'exames_labs';
        const formattedLab = trimmed.startsWith('-') ? trimmed : `- ${trimmed}`;
        labExamLines.push(formattedLab.replace(/^-\s*(?=\d{2}\/\d{2}\/\d{2,4}\s*:)/, '- LABS '));
      } else if (currentSection === 'exames_usg') {
        if (trimmed.startsWith('-')) {
          flushUsgEntry();
          currentUsgEntry.push(trimmed);
        } else if (currentUsgEntry.length > 0) {
          currentUsgEntry.push(trimmed);
        } else {
          currentUsgEntry.push(`- ${trimmed}`);
        }
      } else {
        if (trimmed.startsWith('-')) {
          labExamLines.push(trimmed);
        } else if (labExamLines.length > 0) {
          labExamLines[labExamLines.length - 1] += ' ' + trimmed;
        } else {
          labExamLines.push(`- ${trimmed}`);
        }
      }
    } else if (currentSection === 'avaliacao') {
      if (trimmed) avaliacaoLines.push(trimmed);
    } else if (currentSection === 'conduta') {
      if (trimmed) condutaLines.push(trimmed);
    }
  }
  flushUsgEntry();

  // Extrai fallback determinístico de Histórico do parto e Triagem neonatal a partir de texto corrido (SUBJETIVO / texto livre anterior)
  // sempre com guarda estrita para NÃO confundir Peso/Comprimento/PC atuais do OBJETIVO com medidas ao nascer.
  const extractPerinatalFallbackFromText = (sourceText) => {
    const src = String(sourceText || '');
    if (!src.trim()) return;
    if (options && options.templateId && options.templateId !== 'puericultura') return;
    // Bloqueia qualquer extração de Capurro / Histórico do parto em evoluções de Pré-Natal ou sem contexto pediátrico/puericultura
    if (/\bCONSULTA\s+DE\s+PR[ÉE]-?NATAL\b|#\s*G\d{1,2}\s*P[VC]|#\s*IG\s+\d{1,2}\+\d+\s+POR\s+ECO|#\s*TOXO\s*:|#\s*SOROLOGIAS\s*:|\b(?:DUM|AU|BCF|MF|DU)\s*:/i.test(src)) return;
    if (!(options && options.templateId === 'puericultura')
      && !/\b(?:CONSULTA\s+DE\s+PUERICULTURA|puericultura|lactente|rec[ée]m-?nascido|capurro|apgar|peso\s+ao\s+nascer|\bpn\s*:?\s*\d|nascid[oa]\s+de\s+parto|nasceu\s+(?:pesando|medindo|com)|triagem\s+neonatal|teste\s+d[ao]\s+(?:pezinho|olhinho|orelhinha|cora[çc][ãa]ozinho|linguinha)|\beoa\b|\btrv\b|aleitamento\s+materno|f[óo]rmula\s+infantil|fontanela)\b/i.test(src)) {
      return;
    }

    const normSubKey = (s) => String(s || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');

    // Remove o bloco OBJETIVO atual da evolução antiga para jamais capturar medidas antropométricas atuais como se fossem do nascimento
    const nonObjText = src.replace(/(?:^|\n)[ \t]*(?:O\b|OBJETIVO)\b[^\n]*\n[\s\S]*?(?=\n[ \t]*(?:E\b|EXAMES|ULTRASSONOGRAFIAS?|A\b|AVALIA[ÇC][ÃA]O|P\b|CONDUTA|PLANO)\b|$)/gi, '\n');

    const isBirthHash = (h) => /^#\s*(?:HIST[ÓO]RICO\s+(?:DO\s+PARTO|PERINATAL|NEONATAL)|DADOS\s+(?:DO\s+(?:PARTO|NASCIMENTO)|PERINATAIS)|ANTECEDENTES\s+(?:PERINATAIS|DO\s+PARTO)|PARTO|NASCIMENTO)\b/i.test(h);
    const isTriHash = (h) => /^#\s*TRIAGEM\s+NEONATAL\b/i.test(h);

    let birthGroup = headerGroups.find(g => isBirthHash(g.hashLine));
    const existingBirthText = [
      ...(birthGroup ? [birthGroup.hashLine, ...birthGroup.subLines] : []),
      ...headerLines.filter(l => /capurro|apgar|peso\s+ao\s+nascer|\bpn\b|comprimento|intercorr/i.test(l))
    ].join('\n');

    const birthAdditions = [];

    if (!/(?:capurro|idade\s+gestacional|IG(?:\s+ao\s+nascer|\s+por\s+capurro)?)\s*:?\s*\d{2}/i.test(existingBirthText)) {
      const igMatch = nonObjText.match(/(?:idade\s+gestacional(?:\s+por\s+capurro)?|idade\s+por\s+capurro|capurro|IG(?:\s+(?:ao\s+nascer|por\s+capurro))?|nascid[oa]\s+(?:com|de))(?:\s*:\s*|\s+de\s+|\s+)(\d{2}\s*(?:sem(?:anas?)?(?:\s*(?:e|\+)\s*\d+\s*d(?:ias?)?)?|s(?:em)?(?:\s*\d+\s*d)?|\+\s*\d+))/i)
        || nonObjText.match(/\b(\d{2}\s*(?:semanas?(?:\s*e\s*\d+\s*dias?)?|sem\b))\s*(?:por\s+capurro|de\s+capurro|ao\s+nascer|de\s+IG)\b/i)
        || nonObjText.match(/\ba\s+termo\s*\(\s*(\d{2}\s*(?:s(?:em(?:anas?)?)?(?:\s*(?:\+|e)\s*\d+\s*d)?|\+\s*\d+))\s*\)/i);
      if (igMatch && igMatch[1]) {
        birthAdditions.push(`- Idade por capurro: ${igMatch[1].trim()}`);
      }
    }

    const existingMeasuresText = birthGroup ? birthGroup.subLines.filter(l => /comprimento|estatura|\bpc\b|\bpn\b|peso\s+ao\s+nascer|\bts\b|\bcd\b|coombs/i.test(l)).join(' ') : '';
    const hasPN = /\b(?:pn|peso\s+ao\s+nascer)\s*:?\s*\d/i.test(existingMeasuresText);
    const hasBirthComp = /\b(?:comprimento|estatura|comp)\s*:?\s*\d/i.test(existingMeasuresText);
    const hasBirthPC = /\b(?:pc|per[íi]metro\s+cef[áa]lico)\s*:?\s*\d/i.test(existingMeasuresText);
    const hasTS = /\bTS\s*:/i.test(existingMeasuresText);
    const hasCD = /\b(?:CD|Coombs)\s*:/i.test(existingMeasuresText);

    if (!hasPN || !hasBirthComp || !hasBirthPC || !hasTS || !hasCD) {
      const birthSentences = nonObjText
        .split(/\n+|(?<=\S)\.\s+/)
        .filter(s => /\b(?:ao\s+nascer|ao\s+nascimento|do\s+nascimento|nasceu\s+(?:com|pesando|medindo|de)|peso\s+(?:ao\s+nascer|nasc\.?)|\bpn\b|comprimento\s+ao\s+nascer|pc\s+ao\s+nascer|capurro|apgar|parto\s+(?:ces[áa]re|normal|vaginal|induzido)|coombs)\b/i.test(s));
      const joinedBirthSentences = birthSentences.join(' | ');
      const compM = !hasBirthComp ? joinedBirthSentences.match(/\b(?:comp(?:rimento)?(?:\s+ao\s+nascer)?|est(?:atura)?(?:\s+ao\s+nascer)?|mediu)\s*:?\s*(\d{2}(?:[.,]\d+)?\s*cm)/i) : null;
      const pcM = !hasBirthPC ? joinedBirthSentences.match(/\b(?:pc(?:\s+ao\s+nascer)?|per[íi]metro\s+cef[áa]lico(?:\s+ao\s+nascer)?)\s*:?\s*(\d{2}(?:[.,]\d+)?\s*cm)/i) : null;
      const pnM = !hasPN ? joinedBirthSentences.match(/\b(?:pn|peso\s+(?:ao\s+nascer|nasc\.?)|nasceu\s+pesando|pesou(?:\s+ao\s+nascer)?)\s*:?\s*(\d+(?:[.,]\d+)?\s*(?:kg|g|gramas?)?)/i) : null;
      const tsM = !hasTS ? joinedBirthSentences.match(/\b(?:TS(?:\s+(?:do\s+)?(?:RN|beb[êe]|rec[ée]m-?nascido))?|tipagem\s+sangu[íi]nea(?:\s+do\s+RN)?)\s*:?\s*((?:A|B|AB|O)\s*[+-]?)/i) : null;
      const cdM = !hasCD ? joinedBirthSentences.match(/\b(?:CD|Coombs(?:\s+direto)?)\s*:?\s*(negativo|positivo|neg\.?|pos\.?|n[ãa]o\s+reagente|reagente)/i) : null;
      const measureParts = [];
      if (compM && compM[1]) measureParts.push(`Comprimento: ${compM[1].trim()}`);
      if (pcM && pcM[1]) measureParts.push(`PC: ${pcM[1].trim()}`);
      if (pnM && pnM[1]) measureParts.push(`PN: ${pnM[1].trim()}`);
      if (tsM && tsM[1]) measureParts.push(`TS: ${tsM[1].replace(/\s+/g, '').toUpperCase()}`);
      if (cdM && cdM[1]) measureParts.push(`CD: ${cdM[1].trim()}`);
      if (measureParts.length > 0) {
        birthAdditions.push(`- ${measureParts.join(' | ')}`);
      }
    }

    if (!/\bAPGAR\s*:?\s*\d/i.test(existingBirthText)) {
      const apgarM = nonObjText.match(/\bAPGAR\s*(?:de)?\s*:?\s*(\d{1,2}\s*\/\s*\d{1,2}(?:\s*\/\s*\d{1,2})?)/i);
      if (apgarM && apgarM[1]) {
        birthAdditions.push(`- APGAR: ${apgarM[1].replace(/\s+/g, '')}`);
      }
    }

    if (!/\b(?:ces[áa]re|cesariana|parto\s+(?:normal|vaginal|induzido|f[óo]rceps))\b/i.test(existingBirthText)) {
      const tipoM = nonObjText.match(/(?:via\s+de\s+parto|tipo\s+de\s+parto|nasceu\s+de\s+parto)\s*:?\s*(ces[áa]re[ao]|cesariana|normal|vaginal|induzido(?:\s+por\s+[^.,;\n]+)?)/i)
        || nonObjText.match(/\b(parto\s+(?:ces[áa]re[ao]|cesariana|normal|vaginal|induzido(?:\s+por\s+[^.,;\n]+)?))\b/i);
      if (tipoM && tipoM[1]) {
        const val = tipoM[1].replace(/^parto\s+/i, '').trim();
        birthAdditions.push(`- Tipo de parto: ${val.charAt(0).toUpperCase()}${val.slice(1)}`);
      }
    }

    const existingHasInterc = /\bintercorr[êe]ncia|\b(?:hipoglicemia|icter[íi]cia|fototerapia|uti\s+neonatal|reanima[çc][ãa]o)\b/i.test(existingBirthText);
    if (!existingHasInterc) {
      const nonObjSentences = nonObjText.split(/\n+|(?<=\S)\.\s+/).map(s => s.trim()).filter(Boolean);
      const posIntercSentence = nonObjSentences.find(s =>
        !/\b(?:nega|sem)\s+intercorr/i.test(s)
        && /(?:intercorr[êe]ncias?\s+(?:neonata(?:l|is)|ao\s+nascer|no\s+parto|perinatais?))\s*:\s*(?!nenhuma\b|nega\b|sem\b)[^.\n;]{3,}/i.test(s)
      );
      const posIntercM = posIntercSentence
        ? posIntercSentence.match(/(?:intercorr[êe]ncias?\s+(?:neonata(?:l|is)|ao\s+nascer|no\s+parto|perinatais?))\s*:\s*(?!nenhuma\b|nega\b|sem\b)([^.\n;]+)/i)
        : null;
      if (posIntercM && posIntercM[1] && posIntercM[1].trim().length > 2) {
        birthAdditions.push(`- Intercorrências: ${posIntercM[1].trim()}`);
      } else if (/\b(?:nega|sem)\s+intercorr[êe]ncias?\s*(?:neonata(?:l|is)|perinatais?|ao\s+nascer|no\s+parto)?\b/i.test(nonObjText)) {
        birthAdditions.push('- Intercorrências: Nenhuma');
      }
    }

    if (birthAdditions.length > 0) {
      if (!birthGroup) {
        birthGroup = { hashLine: '# Histórico do parto', subLines: [...birthAdditions] };
        headerGroups.push(birthGroup);
        headerLines.push('# Histórico do parto', ...birthAdditions);
      } else {
        for (const ba of birthAdditions) {
          if (!birthGroup.subLines.some(s => normSubKey(s) === normSubKey(ba))) {
            birthGroup.subLines.push(ba);
            const idx = headerLines.findIndex(l => isBirthHash(l));
            if (idx >= 0) {
              let insertPos = idx + 1;
              while (insertPos < headerLines.length && /^[->>]/.test(headerLines[insertPos].trim())) insertPos++;
              headerLines.splice(insertPos, 0, ba);
            } else {
              headerLines.push(ba);
            }
          }
        }
      }
    }

    // Extrai Triagem neonatal de texto corrido (Pezinho, Orelhinha, Olhinho, Coraçãozinho, Linguinha)
    let triGroup = headerGroups.find(g => isTriHash(g.hashLine));
    const existingTriText = triGroup ? triGroup.subLines.join('\n') : '';
    const triAdditions = [];
    const triSpecs = [
      { key: 'orelhinha', label: 'Orelhinha', re: /(?:teste\s+da\s+)?\b(?:orelhinha|EOA)\b\s*(?::|com\s+resultado)?\s*(normal(?:\s+bilateral)?|passou|reteste|alterad[oa]|sem\s+altera[çc][õo]es|preservad[oa]|ok|realizado|pendente)?/i },
      { key: 'olhinho', label: 'Olhinho', re: /(?:teste\s+do\s+)?\b(?:olhinho|TRV)\b\s*(?::|com\s+resultado)?\s*(normal(?:\s+bilateral)?|presente(?:\s+bilateral)?|alterad[oa]|sem\s+altera[çc][õo]es|preservad[oa]|ok|realizado|pendente)?/i },
      { key: 'coracaozinho', label: 'Coraçãozinho', re: /(?:teste\s+do\s+)?\bcora[çc][ãa]ozinho\b\s*(?::|com\s+resultado)?\s*(normal(?:\s*\([^)]+\))?|negativo|alterad[oa]|sem\s+altera[çc][õo]es|preservad[oa]|ok|realizado|pendente)?/i },
      { key: 'pezinho', label: 'Pezinho', re: /(?:teste\s+do\s+)?\bpezinho\b\s*(?::|com\s+resultado)?\s*(normal|alterad[oa]|sem\s+altera[çc][õo]es|preservad[oa]|ok|realizado|pendente)?/i },
      { key: 'linguinha', label: 'Linguinha', re: /(?:teste\s+da\s+)?\blinguinha\b\s*(?::|com\s+resultado)?\s*(normal|sem\s+altera[çc][õo]es|alterad[oa]|preservad[oa]|ok|realizado|pendente)?/i }
    ];

    for (const spec of triSpecs) {
      if (new RegExp(`\\b${spec.key === 'coracaozinho' ? 'cora[çc][ãa]ozinho' : spec.key}\\b`, 'i').test(existingTriText)) {
        continue;
      }
      const m = nonObjText.match(spec.re);
      if (m) {
        let val = (m[1] || '').trim();
        if (!val) {
          const lineWithMatch = nonObjText.split('\n').find(ln => spec.re.test(ln)) || '';
          if (/\b(?:norma(?:l|is)|sem\s+altera[çc][õo]es|ok|preservad[oa]s?)\b/i.test(lineWithMatch) && !/\b(?:alterad|anormal|reteste|suspeit)\b/i.test(lineWithMatch)) {
            val = 'normal';
          }
        }
        if (val) {
          triAdditions.push(`>> ${spec.label}: ${val}`);
        }
      }
    }

    if (triAdditions.length > 0) {
      if (!triGroup) {
        triGroup = { hashLine: '# Triagem neonatal:', subLines: [...triAdditions] };
        headerGroups.push(triGroup);
        headerLines.push('# Triagem neonatal:', ...triAdditions);
      } else {
        for (const ta of triAdditions) {
          if (!triGroup.subLines.some(s => normSubKey(s) === normSubKey(ta))) {
            triGroup.subLines.push(ta);
            const idx = headerLines.findIndex(l => isTriHash(l));
            if (idx >= 0) {
              let insertPos = idx + 1;
              while (insertPos < headerLines.length && /^[->>]/.test(headerLines[insertPos].trim())) insertPos++;
              headerLines.splice(insertPos, 0, ta);
            } else {
              headerLines.push(ta);
            }
          }
        }
      }
    }
  };
  extractPerinatalFallbackFromText(raw);

  // Se havia medicações com traço "- Omeprazol..." no cabeçalho antigo e não havia "# MUC:" preenchida, monta "# MUC:" automaticamente
  if (extractedMucFromDashLines.length > 0) {
    const existingMucIdx = headerLines.findIndex(l => /^#\s*MUC\s*:/i.test(l));
    if (existingMucIdx >= 0) {
      const currentMucVal = headerLines[existingMucIdx].replace(/^#\s*MUC\s*:\s*/i, '').trim();
      if (!currentMucVal) {
        headerLines[existingMucIdx] = `# MUC: ${extractedMucFromDashLines.join(', ')}`;
      }
    } else {
      headerLines.push(`# MUC: ${extractedMucFromDashLines.join(', ')}`);
    }
  }

  const updatedIgGroup = headerGroups.find(g => /^#\s*IG\b/i.test(g.hashLine));

  // Filtra queixas agudas/pontuais e textos narrativos que eventualmente estavam nas "#" da evolução anterior, preservando 100% das crônicas e estruturais
  const filteredHeaderGroups = headerGroups.filter(g => window.isStructuralHashLine(g.hashLine) || (!window.isAcuteHeaderCondition(g.hashLine) && !window.isInvalidHeaderHashLine(g.hashLine)));
  headerGroups.length = 0;
  headerGroups.push(...filteredHeaderGroups);

  const filteredHeaderLines = [];
  let droppingAcuteHeaderSubs = false;
  for (const hl of headerLines) {
    const tr = String(hl || '').trim();
    if (tr.startsWith('#')) {
      if (!window.isStructuralHashLine(tr) && (window.isAcuteHeaderCondition(tr) || window.isInvalidHeaderHashLine(tr))) {
        droppingAcuteHeaderSubs = true;
        continue;
      }
      droppingAcuteHeaderSubs = false;
      filteredHeaderLines.push(hl);
    } else if (droppingAcuteHeaderSubs && (tr.startsWith('-') || tr.startsWith('>'))) {
      continue;
    } else {
      droppingAcuteHeaderSubs = false;
      filteredHeaderLines.push(hl);
    }
  }
  headerLines.length = 0;
  headerLines.push(...filteredHeaderLines);

  const areSameCondition = window.areMedicalConditionsEquivalent;

  // Promove patologias CRÔNICAS ou IMPORTANTES da AVALIAÇÃO anterior (e de blocos "Comorbidades:" / "Antecedentes:" não-estruturados)
  // para o cabeçalho "#", bloqueando estritamente queixas agudas, diagnósticos apenas suspeitos e itens administrativos/rotina.
  const promotedFromAvaliacao = [];
  const tryPromoteChronicCandidate = (rawPart) => {
    if (!rawPart) return;
    if (/\b(?:suspeit[ao]|a\s+esclarecer|investigar|em\s+investiga[çc][ãa]o|descartar|poss[íi]vel|prov[áa]vel|hip[óo]tese\s+de|rastreamento|rastreio|d[úu]vida)\b|\?/i.test(rawPart)) {
      return;
    }
    const cleaned = rawPart
      .replace(/^[\s\-\*#•\d\.\)]+/, '')
      .replace(/^(?:LME|APAC|BPC|INSS)\s*[-–:]\s*/i, '')
      .replace(/^[A-Z]\d{2}(?:\.\d{1,2})?\s*[-–:]\s*/i, '')
      .replace(/^(?:Hip[óo]tese(?:s)?(?:\s+diagn[óo]stica[s]?)?|Diagn[óo]stico(?:s)?|Comorbidades?|Antecedentes?(?:\s+pessoais)?|Lista\s+de\s+problemas|Patologias?)\s*:\s*/i, '')
      .replace(/\s*\((?:CID(?:-1[01])?|CIAP(?:-2)?)[^)]*\)/gi, '')
      .replace(/(?:\s*(?:,|—|–|-|\()|\s+)(?:compensad[oa]s?|descompensad[oa]s?|controlad[oa]s?|n[ãa]o\s+controlad[oa]s?|controle\s+[^\n,)]+|em\s+(?:abandono\s+terap[êe]utico|tratamento|acompanhamento|investiga[çc][ãa]o|remiss[ãa]o|uso\s+(?:de|irregular)|ajuste|seguimento)[^\n,)]*|sem\s+tratamento|com\s+m[áa]\s+ades[ãa]o|est[áa]vel|inst[áa]vel|em\s+melhora|resolvida|sem\s+controle|de\s+longa\s+data)\)?\.?\s*$/i, '')
      .replace(/\s+com\s+ganho\s+ponderal\s+(?:adequado|insuficiente|excessivo)[^\n,)]*$/i, '')
      .replace(/\s+no\s+per[íi]odo\s*$/i, '')
      .replace(/\.+$/, '')
      .trim();

    if (!cleaned || cleaned.length < 2 || cleaned.length > 95) return;
    if (window.isAcuteHeaderCondition(cleaned)) return;
    if (!window.CHRONIC_OR_IMPORTANT_CONDITION_RE.test(cleaned)) return;

    const candidateHash = `# ${cleaned.replace(/^#\s*/, '')}`;
    const alreadyInHeader = headerLines.some(hl => hl.startsWith('#') && !window.isStructuralHashLine(hl) && areSameCondition(hl, candidateHash));
    const alreadyPromoted = promotedFromAvaliacao.some(pl => areSameCondition(pl, candidateHash));

    if (!alreadyInHeader && !alreadyPromoted) {
      promotedFromAvaliacao.push(candidateHash);
    }
  };

  let inComorbUnstructured = false;
  for (const uLine of unstructuredHeaderLines) {
    const uTrim = String(uLine || '').trim();
    if (!uTrim) { inComorbUnstructured = false; continue; }
    const comorbHeaderMatch = uTrim.match(/^(?:Comorbidades?|Antecedentes?(?:\s+pessoais|\s+patol[óo]gicos)?|Problemas?\s+de\s+sa[úu]de|Lista\s+de\s+problemas|Doen[çc]as?\s+pr[ée]vias?)\s*:\s*(.*)$/i);
    if (comorbHeaderMatch) {
      inComorbUnstructured = true;
      const inlineList = (comorbHeaderMatch[1] || '').trim();
      if (inlineList && !/^(?:nenhum|nenhuma|nega)\b/i.test(inlineList)) {
        for (const chunk of inlineList.split(/\s*[;,\/]\s*/)) {
          tryPromoteChronicCandidate(chunk);
        }
      }
      continue;
    }
    if (inComorbUnstructured) {
      if (/^[-•*]/.test(uTrim)) {
        for (const chunk of uTrim.split(/\s*[;,\/]\s*/)) {
          tryPromoteChronicCandidate(chunk);
        }
      } else if (/^[A-Za-zÀ-ÿ][^:]{2,50}:/.test(uTrim)) {
        inComorbUnstructured = false;
      }
    }
  }

  for (const rawEvalLine of avaliacaoLines) {
    // Divide apenas se houver separação explícita por " / " entre patologias distintas
    const parts = rawEvalLine.split(/\s+\/\s+/);
    for (const part of parts) {
      tryPromoteChronicCandidate(part);
    }
  }

  // Atualiza automaticamente "# MUC:" com trocas, suspensões, ajustes e novas medicações contínuas da CONDUTA ANTERIOR
  const condutaTextJoined = condutaLines.join('\n');
  const prevMucDirectives = window.extractMucModificationDirectives
    ? window.extractMucModificationDirectives(condutaTextJoined, { requirePastOrCurrentContext: false })
    : { replacements: [], suspensions: [], adjustments: [], continuousAdditions: [], hasChanges: false };
  const mucChangeSummaryLines = [];
  if (prevMucDirectives.replacements.length > 0) {
    prevMucDirectives.replacements.forEach(r => mucChangeSummaryLines.push(`- TROCA ANTERIOR: remover "${r.oldDrug}" -> incluir "${r.newEntry}"`));
  }
  if (prevMucDirectives.suspensions.length > 0) {
    prevMucDirectives.suspensions.forEach(s => mucChangeSummaryLines.push(`- SUSPENSÃO ANTERIOR: remover "${s.oldDrug}"`));
  }
  if (prevMucDirectives.adjustments.length > 0) {
    prevMucDirectives.adjustments.forEach(a => mucChangeSummaryLines.push(`- AJUSTE DE DOSE ANTERIOR: ${a}`));
  }
  if (prevMucDirectives.continuousAdditions.length > 0) {
    prevMucDirectives.continuousAdditions.forEach(m => mucChangeSummaryLines.push(`- MEDICAÇÃO CONTÍNUA INICIADA NA ÚLTIMA CONSULTA: ${m}`));
  }

  const prevMucIdx = headerLines.findIndex(l => /^#\s*MUC\s*:/i.test(l) || /^Medica[çc][õo]es\s+em\s+uso\s*:/i.test(l));
  if (prevMucIdx >= 0 && window.applyMucDirectivesToMucString) {
    const mucLine = headerLines[prevMucIdx];
    const mucPrefixMatch = mucLine.match(/^(#\s*MUC\s*:\s*|Medica[çc][õo]es\s+em\s+uso\s*:\s*)(.*)$/i);
    if (mucPrefixMatch) {
      const updatedMucVal = window.applyMucDirectivesToMucString(mucPrefixMatch[2], prevMucDirectives);
      headerLines[prevMucIdx] = updatedMucVal ? `${mucPrefixMatch[1].replace(/\s*$/, ' ')}${updatedMucVal}` : mucPrefixMatch[1].trimEnd();
    }
  }

  const nonObjReferenceText = raw
    .replace(/(?:^|\n)[ \t]*(?:O\b|OBJETIVO(?:\s*\(EXAME\s+F[ÍI]SICO\))?)\b[^\n]*\n[\s\S]*?(?=\n[ \t]*(?:E\b|EXAMES|ULTRASSONOGRAFIAS?|A\b|AVALIA[ÇC][ÃA]O|P\b|CONDUTA|PLANO)\b|$)/gi, '\n')
    .trim()
    .slice(0, 3500);

  return {
    headerText: headerLines.join('\n'),
    headerLines,
    headerGroups,
    hasExplicitHeaderLines: explicitHeaderLineCount > 0,
    nonObjReferenceText,
    unstructuredText: unstructuredHeaderLines.join('\n'),
    isUnstructured: headerLines.length === 0,
    rawText: raw,
    updatedIgLine: updatedIgGroup ? updatedIgGroup.hashLine : '',
    diagnosesToPromote: promotedFromAvaliacao,
    promotedFromAvaliacao,
    labExamLines,
    labLines: labExamLines,
    usgExamLines,
    usgLines: usgExamLines,
    avaliacaoText: avaliacaoLines.join('\n'),
    condutaText: condutaTextJoined,
    prevMucDirectives,
    mucChangeSummaryLines,
    hasPreviousExams: labExamLines.length > 0 || usgExamLines.length > 0
  };
};

window.extractMucModificationDirectives = function(sourceText, options = {}) {
  const requirePast = Boolean(options.requirePastOrCurrentContext);
  const text = String(sourceText || '').trim();
  const out = { replacements: [], suspensions: [], adjustments: [], continuousAdditions: [], hasChanges: false };
  if (!text) return out;

  const cleanDrugPhrase = (s) => {
    let str = String(s || '').trim().replace(/^[\s\-–•*.,;:]+|[.,;:]+$/g, '');
    while (/^(?:o|a|os|as|um|uma|uso\s+(?:de|da|do)|o\s+uso\s+(?:de|da|do)|medica[çc][ãa]o|medicamento|rem[ée]dio|f[áa]rmaco|terapia\s+com)\s+/i.test(str)) {
      str = str.replace(/^(?:o|a|os|as|um|uma|uso\s+(?:de|da|do)|o\s+uso\s+(?:de|da|do)|medica[çc][ãa]o|medicamento|rem[ée]dio|f[áa]rmaco|terapia\s+com)\s+/i, '').trim();
    }
    return str
      .replace(/\s+(?:devido\s+[àa]|por\s+conta\s+de|em\s+raz[ãa]o\s+de|por\s+intoler[âa]ncia|por\s+efeito|por\s+tosse|para\s+(?:melhor|controle|otimiza[çc][ãa]o)|em\s+virtude\s+de)\b[\s\S]*$/i, '')
      .replace(/,?\s*(?:\be\s+)?(?:oriento|orienta[çc][ãa]o|mantenho|manuten[çc][ãa]o|solicito|encaminho|retorno|agendo|forne[çc]o|entrego|refor[çc]o|explico|emito|prescrevo|inicio|introduzo|suspendo|parabenizo)\b[\s\S]*$/i, '')
      .replace(/[.,;:]+$/, '')
      .trim();
  };

  const lines = text.split(/\r?\n/);
  const capturedOldLower = new Set();

  for (const rawLine of lines) {
    const clauses = rawLine.split(/(?<=[.!?])\s+/).map(c => c.trim()).filter(Boolean);
    for (const clause of clauses) {
      if (!clause || clause.length < 8) continue;
      if (requirePast) {
        if (/\b(?:vou|irei|vamos\s+(?:trocar|substituir|suspender|mudar)|a\s+partir\s+de\s+hoje|hoje\s+(?:eu\s+)?(?:troco|substituo|suspendo|inicio))\b/i.test(clause)) {
          continue;
        }
        if (/\bpor\s+\d+\s*(?:dias?|horas?|semanas?)\b|\bpara\s+(?:exame|tomografia|endoscopia|colonoscopia)\b/i.test(clause)) {
          continue;
        }
      }

      // 1. Troca direta ("Troco X por/pelo/pela/para Y", "Na consulta anterior troquei X por Y")
      const swapVerb = requirePast
        ? '(?:troquei|trocamos|trocou|foi\\s+trocad[oa]|substitu[íi]|substituiu|foi\\s+substitu[íi]d[oa]|mudei|mudamos|mudou|alterei|alteramos|alterou)'
        : '(?:troco|trocamos|troquei|trocou|substituo|substitu[íi]|substituiu|mudo|mudei|mudou|altero|alterei|substitui[çc][ãa]o\\s+de)';
      const swapRe = new RegExp(`\\b${swapVerb}\\s+(?:o\\s+|a\\s+|uso\\s+(?:de|da|do)\\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9\\s\\/\\-.,]{1,50}?)\\s+(?:por|pelo|pela|para)\\s+([A-Za-zÀ-ÿ][^\\n.;!?]{1,95})`, 'i');
      const swapMatch = clause.match(swapRe);
      if (swapMatch) {
        const oldDrug = cleanDrugPhrase(swapMatch[1]);
        const newEntry = cleanDrugPhrase(swapMatch[2]);
        if (oldDrug.length >= 3 && newEntry.length >= 3) {
          out.replacements.push({ oldDrug, newEntry, rawClause: clause });
          capturedOldLower.add(oldDrug.toLowerCase().split(/\s+/)[0]);
          out.hasChanges = true;
          continue;
        }
      }

      // 2. Suspensão + Início na mesma frase ("Suspendo X e inicio Y", "Parou de tomar X e está usando Y")
      const suspVerb = requirePast
        ? '(?:suspendi|suspendemos|suspendeu|foi\\s+suspens[oa]|interrompi|interrompeu|cessei|cessou|retirei|retiramos|retirou|parou\\s+(?:de\\s+(?:tomar|usar))?)'
        : '(?:suspendo|suspendi|suspendeu|interrompo|interrompi|cesso|cessei|retiro|retirei|descontinuo)';
      const startVerb = requirePast
        ? '(?:iniciei|iniciamos|iniciou|introduzi|introduziu|prescrevi|prescreveu|passou\\s+(?:a\\s+usar|a\\s+tomar|para)|come[çc]ou\\s+(?:a\\s+(?:tomar|usar)|com)|est[áa]\\s+(?:tomando|usando|em\\s+uso\\s+de)|trocamos\\s+por)'
        : '(?:inicio|iniciei|iniciou|introduzo|introduzi|prescrevo|prescrevi|passo\\s+(?:a\\s+usar|a\\s+tomar|para)|mantendo|substituo\\s+por)';
      const suspSwapRe = new RegExp(`\\b${suspVerb}\\s+(?:o\\s+|a\\s+|uso\\s+(?:de|da|do)\\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9\\s\\/\\-.,]{1,50}?)\\s+(?:e|,\\s*e?)\\s+${startVerb}\\s+([A-Za-zÀ-ÿ][^\\n.;!?]{1,95})`, 'i');
      const suspSwapMatch = clause.match(suspSwapRe);
      if (suspSwapMatch) {
        const oldDrug = cleanDrugPhrase(suspSwapMatch[1]);
        const newEntry = cleanDrugPhrase(suspSwapMatch[2]);
        if (oldDrug.length >= 3 && newEntry.length >= 3) {
          out.replacements.push({ oldDrug, newEntry, rawClause: clause });
          capturedOldLower.add(oldDrug.toLowerCase().split(/\s+/)[0]);
          out.hasChanges = true;
          continue;
        }
      }

      // 3. Suspensão pura (sem substituto explícito na mesma frase)
      const pureSuspRe = requirePast
        ? /\b(?:parou\s+definitivamente\s+de\s+(?:tomar|usar)|(?:suspendi|suspendeu|foi\s+suspens[oa]|retirei|retiramos)\s+definitivamente|n[ãa]o\s+(?:toma|usa)\s+mais)\s+(?:o\s+|a\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9\s/-]{2,40})/i
        : /\b(?:suspendo|interrompo|descontinuo|retiro)\s+(?:definitivamente\s+)?(?:o\s+|a\s+|uso\s+(?:de|da|do)\s+)?([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9\s/-]{2,40})/i;
      const pureSuspMatch = clause.match(pureSuspRe);
      if (pureSuspMatch) {
        const oldDrug = cleanDrugPhrase(pureSuspMatch[1]);
        const firstTok = oldDrug.toLowerCase().split(/\s+/)[0];
        if (oldDrug.length >= 3 && !capturedOldLower.has(firstTok)) {
          out.suspensions.push({ oldDrug, rawClause: clause });
          capturedOldLower.add(firstTok);
          out.hasChanges = true;
          continue;
        }
      }

      if (!requirePast) {
        // 4. Ajustes de dose em conduta anterior
        if (/\b(?:ajusto|reajusto|ajuste\s+d[ae]|aumento|reduzo|dobro)\b/i.test(clause)
          && /\b(?:\d+\s*(?:mg|mcg|ui|cp|ml|gotas?|jatos?)|dose|posologia|insulina|nph|regular)\b/i.test(clause)) {
          out.adjustments.push(clause);
          out.hasChanges = true;
        }

        // 5. Início de medicação de uso contínuo na conduta anterior (jamais antibióticos/sintomáticos de curto prazo)
        const startContMatch = clause.match(/^(?:Inicio|Introduzo|Associo|Prescrevo)\s+(?:uso\s+cont[íi]nuo\s+de\s+)?([A-Za-zÀ-ÿ][^\n.;!?]{3,95})/i);
        if (startContMatch
          && !(/\b(?:mantenho|manuten[çc][ãa]o|renovo|renova[çc][ãa]o)\b/i.test(clause) && !/^(?:Inicio|Introduzo|Associo)\b/i.test(clause))
          && !/\b(?:por\s+\d+\s*(?:dias?|semanas?)|durante\s+\d+\s*(?:dias?|semanas?)|se\s+(?:dor|febre|crise|n[áa]usea|v[ôo]mito|tosse|falta)|em\s+caso\s+de|dose\s+[úu]nica|ampolas?|soro\s+de\s+reidrata|lavagem\s+nasal|repelente|atestado|laudo|exame)\b/i.test(clause)) {
          const isExplicitContinuous = /\b(?:uso\s+cont[íi]nuo|continuamente|para\s+controle\s+cr[ôo]nico)\b/i.test(clause);
          const isChronicClass = /\b(?:losartana|enalapril|captopril|valsartana|anlodipino|hidroclorotiazida|hctz|clortalidona|furosemida|espironolactona|atenolol|metoprolol|carvedilol|propranolol|metformina|glifage|gliclazida|glibenclamida|dapagliflozina|empagliflozina|insulina|nph|sinvastatina|atorvastatina|rosuvastatina|ciprofibrato|fenofibrato|levotiroxina|puran|aas\b|clopidogrel|alopurinol|sertralina|escitalopram|fluoxetina|citalopram|amitriptilina|trazodona|donaren|valproato|acido\s+valproico|carbamazepina|risperidona|aripiprazol|quetiapina|olanzapina|haloperidol|carbonato\s+de\s+litio|budesonida|beclometasona|clenil|formoterol|alenia|tiotropio|pantoprazol|omeprazol|colecalciferol|mecobalamina|ad-?til|endofer|neutrofer|sulfato\s+ferroso|acido\s+folico)\b/i.test(clause);
          if (isExplicitContinuous || isChronicClass) {
            const medEntry = cleanDrugPhrase(startContMatch[1]);
            if (medEntry.length >= 3 && !/\b(?:oriento|solicito|encaminho|emito|agendo|retorno|parabenizo)\b/i.test(medEntry)) {
              out.continuousAdditions.push(medEntry);
              out.hasChanges = true;
            }
          }
        }
      }
    }
  }
  return out;
};

window.applyMucDirectivesToMucString = function(mucValueStr, directives) {
  const raw = String(mucValueStr || '').trim();
  if (!directives) return raw;

  const extractDrugKey = (phrase) => {
    const normWords = String(phrase || '')
      .toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const skipFirst = new Set(['o', 'a', 'os', 'as', 'de', 'da', 'do', 'uso', 'medicacao', 'medicamento', 'remedio', 'acido', 'cloridrato', 'sulfato', 'maleato', 'succinato', 'tartarato', 'fumarato', 'besilato', 'nitrato', 'carbonato', 'dipropionato', 'insulina']);
    const meaningful = normWords.filter(w => w.length >= 3 && !skipFirst.has(w) && !/^\d/.test(w));
    return meaningful[0] || normWords.find(w => w.length >= 3) || '';
  };

  let items = (!raw || /^(?:nega|nenhum|nenhuma|sem\s+medica[çc][õo]es?)\.?$/i.test(raw))
    ? []
    : raw.split(/\s*;\s*|\s*,(?!\d)\s*(?=[A-Za-zÀ-ÿ])/).map(s => s.trim()).filter(Boolean)
      .filter(it => !/^(?:e\s+)?(?:oriento|solicito|encaminho|emito|agendo|retorno|parabenizo|mantenho)\b|\boriento\s+a\s+manuten[çc][ãa]o\b/i.test(it))
      .map(it => it.replace(/,?\s*(?:e\s+)?(?:oriento|solicito|encaminho|emito|parabenizo)\b[\s\S]*$/i, '').replace(/[,;.\s]+$/, '').trim())
      .filter(Boolean);

  for (const rep of (directives.replacements || [])) {
    const oldKey = extractDrugKey(rep.oldDrug);
    const newKey = extractDrugKey(rep.newEntry);
    if (!oldKey || !rep.newEntry) continue;
    const oldIdx = items.findIndex(it => extractDrugKey(it) === oldKey);
    const hasNewAlready = newKey && items.some(it => extractDrugKey(it) === newKey);
    if (oldIdx >= 0) {
      if (hasNewAlready && oldKey !== newKey) {
        items.splice(oldIdx, 1);
      } else {
        items.splice(oldIdx, 1, rep.newEntry);
      }
    } else if (!hasNewAlready) {
      items.push(rep.newEntry);
    }
  }

  for (const susp of (directives.suspensions || [])) {
    const oldKey = extractDrugKey(susp.oldDrug);
    if (!oldKey) continue;
    items = items.filter(it => extractDrugKey(it) !== oldKey);
  }

  for (const addMed of (directives.continuousAdditions || [])) {
    const addKey = extractDrugKey(addMed);
    if (!addKey) continue;
    if (!items.some(it => extractDrugKey(it) === addKey)) {
      items.push(addMed);
    }
  }

  const seenMucKeys = new Set();
  items = items.filter(it => {
    const k = extractDrugKey(it);
    if (!k) return true;
    if (seenMucKeys.has(k)) return false;
    seenMucKeys.add(k);
    return true;
  });

  if (items.length === 0) {
    return /^(?:nega|nenhum)/i.test(raw) ? raw : '';
  }
  return items.join(', ');
};

// ============================================================================
// ETAPA 1 DEDICADA: TRANSCRIÇÃO LITERAL PALAVRA POR PALAVRA DE 100% DO ÁUDIO
// ============================================================================
window.buildVerbatimAudioTranscriptionPrompt = function(durationSeconds, contextInfo = {}) {
  const approxMin = durationSeconds ? Math.max(1, Math.round(durationSeconds / 60)) : null;
  const audioCount = contextInfo.audioFilesCount || 1;
  const contextLines = [];
  if (contextInfo.templateName) contextLines.push(`- Tipo de Atendimento: ${contextInfo.templateName}`);
  if (audioCount > 1) contextLines.push(`- ATENÇÃO MÚLTIPLOS ÁUDIOS (${audioCount} arquivos anexados): Ouça e transcreva TODOS os ${audioCount} arquivos de áudio em sequência cronológica contínua, juntando e integrando 100% das informações de todos os áudios!`);
  if (contextInfo.previousHeaderSummary) contextLines.push(`- Contexto Prévio / Comorbidades e MUC do Paciente:\n${contextInfo.previousHeaderSummary}`);
  if (contextInfo.quickNotes) contextLines.push(`- Notas Rápidas do Médico Hoje:\n${contextInfo.quickNotes}`);
  const contextBlock = contextLines.length > 0
    ? `\n=== CONTEXTO CLÍNICO DA CONSULTA (USE PARA ENTENDER OS TERMOS MÉDICOS, MEDICAÇÕES E MANTER A LINHA DE RACIOCÍNIO) ===\n${contextLines.join('\n')}\n`
    : '';

  return `Você é um transcritor médico forense especialista em consultas da Atenção Primária à Saúde (UBS / SUS).
Sua ÚNICA tarefa nesta etapa é ouvir ${audioCount > 1 ? `TODOS os ${audioCount} arquivos de áudio anexados na íntegra` : 'o áudio anexado do segundo 00:00 até o último segundo'}${approxMin ? ` (duração aproximada: ${approxMin} min)` : ''} e transcrever LITERALMENTE, PALAVRA POR PALAVRA, 100% de tudo o que foi dito na consulta, mantendo perfeita coerência com o contexto clínico.
${contextBlock}
LEI SUPREMA: PROIBIÇÃO ABSOLUTA DE ABREVIAR, RESUMIR, INVENTAR NOMES/DOSAGENS OU CORTAR TRECHOS (TRANSCRIÇÃO 100% INTEGRAL):
1. PROIBIÇÃO TOTAL DE ABREVIAR OU SINTETIZAR:
   - O médico precisa desta transcrição completa para compor o prontuário legal do paciente.
   - É TERMINANTEMENTE PROIBIDO resumir falas, omitir perguntas ou respostas, abreviar frases, pular assuntos ou parar a transcrição antes do último segundo da gravação!
   - Transcreva CADA PALAVRA dita pelo médico, paciente e acompanhante, do primeiro segundo até o encerramento do áudio.
2. IDENTIFICAÇÃO OBRIGATÓRIA DOS INTERLOCUTORES EM 100% DAS FALAS (JAMAIS OMITA OU INVENTE NOMES!):
   - TODA linha falada DEVE começar obrigatoriamente com uma das três etiquetas exatas: "[MÉDICO]: ", "[PACIENTE]: " ou "[ACOMPANHANTE]: ". Nunca envie blocos de diálogo sem identificação de quem falou cada frase!
   - COMO DISTINGUIR SEM ERRAR:
     * "[MÉDICO]: " -> quem conduz a consulta, pergunta sobre sintomas/duração/uso de remédios, interpreta exames, descreve achados de exame físico, orienta, prescreve receitas/doses ou solicita exames/encaminhamentos (se houver monólogo/ditado só do médico, prefixe com "[MÉDICO]: ").
     * "[PACIENTE]: " -> quem relata queixas, responde às perguntas sobre seu estado de saúde, confirma ou nega sintomas e hábitos.
     * "[ACOMPANHANTE]: " -> familiar, mãe, pai ou cuidador falando sobre o paciente ou complementando a história.
   - Use sempre quebra de linha quando trocar quem está falando. Seja rigoroso para nunca inverter paciente e médico!
   - O "CONTEXTO CLÍNICO DA CONSULTA" acima serve APENAS para ajudar na grafia correta de medicações e patologias CASO tenham sido ditas no áudio — JAMAIS invente, complete ou deduza falas, nomes de doenças, exames, datas ou frases baseadas no contexto prévio ou nas notas se elas não foram claramente pronunciadas no áudio! Se um trecho contiver apenas silêncio, digitação ou ruído ambiente sem fala humana clara, devolva string vazia!
   - É TERMINANTEMENTE PROIBIDO adivinhar, deduzir ou inventar nomes próprios de pessoas (como "Joel", "Maria", nome de enfermeira ou ACS), grau de parentesco ("filho", "filha", "esposo") ou nomes de unidades de saúde / bairros / cidades (UBS, ESF, UPA, hospital) se não tiverem sido pronunciados com 100% de nitidez!
   - PROIBIÇÃO DE ALUCINAÇÃO EM SILÊNCIO OU RUÍDO E PROIBIÇÃO DE SUPOR DOSAGENS: Nunca invente palavras, falas, queixas, condutas (como renovação de receitas) ou miligramagens/dosagens de medicamentos que não tenham sido ditas de forma clara no áudio. Se o médico falou apenas o nome do remédio sem dizer a dose em mg/mcg/gotas, transcreva apenas o nome dito!
   - PROIBIÇÃO ABSOLUTA DE INVENTAR, DEFORMAR OU ESCREVER EM INGLÊS NOMES DE MEDICAÇÕES, FÓRMULAS E PRODUTOS: Escreva 100% dos fármacos exclusivamente em PORTUGUÊS DO BRASIL segundo a DCB/RENAME (ex.: Losartana — nunca Losartan; Metformina — nunca Metformin; Omeprazol — nunca Omeprazole; Sinvastatina — nunca Simvastatin; Anlodipino — nunca Amlodipine; Amoxicilina — nunca Amoxicillin; Levotiroxina — nunca Levothyroxine; Sulfato ferroso — nunca Ferrous sulfate; Paracetamol — nunca Acetaminophen; Salbutamol — nunca Albuterol) ou nomes comerciais reais no Brasil (ex.: Aptamil, NAN, Nestogeno, Pregomin, Neocate, Ad-Til/Adtil, Endofer, Neutrofer, Noripurum, Sulfato Ferroso, Rinosoro, Clenil, Salbutamol/Aerolin, Risperidona, Desloratadina, Prednisolona, Atoderm, Cetaphil, Fisiogel, Lipikar, Bepantol, Hipoglós, Nistatina). Se um nome comercial/produto estiver abafado ou inaudível no áudio e NÃO estiver escrito nas Notas Rápidas, JAMAIS fabrique um nome fonético inexistente (como "Aletosderme" ou "Optamil") — transcreva literalmente "[marca/medicação inaudível]"! Da mesma forma, JAMAIS adivinhe ou deforme nomes próprios de enfermeiros(as) ou profissionais se não tiver 100% de nitidez (omita o nome próprio se houver dúvida).
3. CAPTAÇÃO TOTAL DE DETALHES CLÍNICOS, TABAGISMO E ALERGIAS (NÃO DEIXE ESCAPAR NADA!):
   - Se (e somente se) o médico disser LITERALMENTE "registro posterior", "registro tardio/retroativo" ou "evolução posterior", transcreva exatamente essa fala. NUNCA escreva essas palavras se não foram ditas.
   - Transcreva todas as queixas, dores, sintomas, história da doença atual e tempo de evolução relatados pelo(a) paciente (mesmo que a voz do paciente esteja mais baixa ou distante do microfone!).
   - Transcreva obrigatoriamente todas as perguntas e respostas sobre TABAGISMO (se fuma, se é ex-tabagista / já fumou e parou, ou se é tabagista passivo / alguém fuma em casa) e ALERGIAS medicamentosas ou alimentares!
   - Transcreva todas as perguntas feitas pelo médico e todas as confirmações ou negativas do paciente (ex.: se o médico perguntar sobre febre, sangramento, perda de líquido, disúria, cefaleia, escotomas, movimentos fetais, etc., transcreva a pergunta e a resposta!).
   - Transcreva integralmente qualquer relato de passagem por Emergência / Pronto Atendimento / Hospital / Maternidade / UPA, incluindo o que sentiu, quando foi, quais exames ou medicações fez lá.
   - Transcreva todos os nomes de medicamentos citados, concentrações e dosagens (mg, mcg, mg/ml, mcg/jato, UI, ml, gotas, jatos, puffs, sachês, colheres), posologias (6/6h, 8/8h, 12/12h, 1x/dia, 2x/dia, 3x/dia), duração, adesão ou efeitos colaterais ao longo de TODA a consulta (início, meio e fim).
   - Transcreva integralmente TODOS os valores ditados/lidos de controle de glicemia capilar (HGT / dextro — incluindo jejum, pré/pós-café, pré/pós-almoço, pré/pós-jantar, madrugada, horários, datas, picos e hipoglicemias) e controle de pressão arterial (PA domiciliar / MRPA — todos os valores e datas/horários lidos), além de PA e HGT aferidos na hora, peso, estatura, altura uterina (AU), batimentos cardiofetais (BCF), perímetro cefálico e qualquer achado de exame físico falado pelo médico. NUNCA resuma nem omita os números lidos de cadernetas/planilhas de HGT ou PA!
   - Transcreva todos os resultados de exames laboratoriais ou ultrassonografias lidos em voz alta durante a consulta.
   - Transcreva todas as orientações finais, receitas/prescrições, exames solicitados, encaminhamentos, atestados, sinais de alarme e prazo de retorno falados pelo médico até o último segundo do áudio.
4. CAPTAÇÃO OBRIGATÓRIA E INFALÍVEL DO FINAL DA GRAVAÇÃO (RECEITAS, PRESCRIÇÕES E CONDUTAS):
   - O final da gravação médica (últimos minutos) é o momento crítico em que o médico realiza a PRESCRIÇÃO DE MEDICAMENTOS, dita as receitas, explica posologias, doses, quantidades e solicita exames!
   - É TERMINANTEMENTE PROIBIDO cortar ou parar a transcrição antes do último segundo da gravação!
   - Transcreva CADA medicamento prescrito ou renovado, concentração e dosagem exatas (mg, mcg, mg/ml, mcg/jato, UI, ml, gotas, jatos, puffs, sachês, colheres), quantidade de comprimidos/frascos, frequência (de 6/6h, 8/8h, 12/12h, 1x ao dia pela manhã, 2x/dia, 3x/dia, à noite), duração e orientações ditadas pelo médico!
   - Se qualquer medicamento prescrito for omitido, a transcrição será considerada INCOMPLETA E NULA!

Responda APENAS com a transcrição literal completa do início ao fim do áudio, iniciando OBRIGATORIAMENTE cada fala em nova linha com "[MÉDICO]: ", "[PACIENTE]: " ou "[ACOMPANHANTE]: " (sem blocos markdown e sem comentários extras).`;
};

// ============================================================================
// GERADOR DE PROMPT CLÍNICO PARA EVOLUÇÃO SOAP + PDF DE EXAMES COMPLEMENTARES
// ============================================================================
window.buildMedicalEvolutionPrompt = function(templateObj, quickNotes, zScoreSummary, hasExamFiles, previousEvolutionContext, previousConsultationText, preTranscribedExamsText, soapSubtypeHeader, hasPreTranscribedAudio = false, patientAge = '', patientSex = '', vdVisitDate = '', transcriptionSource = 'gemini', isPosteriorFlag = false, posteriorDateStr = '') {
  const todayStr = new Date().toLocaleDateString('pt-BR');
  const notesExamDetection = window.detectExamsInText(quickNotes);
  const parsedPrev = window.parsePreviousConsultationData(previousConsultationText, { templateId: templateObj && templateObj.id });
  const isPrenatalTemplate = templateObj.id === 'prenatal';
  const effectivePatientSex = isPrenatalTemplate ? 'F' : (patientSex || '');
  const isPuericulturaTemplate = templateObj.id === 'puericultura';
  const isInterconsultaTemplate = templateObj.id === 'interconsulta';
  const isLgbtTemplate = templateObj.id === 'lgbt_primeira' || templateObj.id === 'lgbt_seguimento';
  const isGeralTemplate = templateObj.id === 'geral';
  const isTelessaudeTemplate = templateObj.id === 'telessaude';
  const isVdTemplate = templateObj.id === 'visita_domiciliar';
  const isFreeDictationTemplate = templateObj.id === 'ditado_tecnico';
  const isWhisperSource = transcriptionSource === 'whisper-local';
  const hasAnyExamsToFormat = Boolean(
    hasExamFiles ||
    preTranscribedExamsText ||
    notesExamDetection.hasAny ||
    (isPrenatalTemplate && parsedPrev && parsedPrev.hasPreviousExams)
  );

  // Modo rápido e sem máscara fixa: Ditado Livre convertido em terminologia médica técnica formal
  if (isFreeDictationTemplate) {
    const posteriorInstruction = `\n- "REGISTRO POSTERIOR": NUNCA escreva "REGISTRO POSTERIOR" nem crie título "## ... ##" por conta própria — o sistema adiciona essa marcação automaticamente somente quando o médico pedir.`;
    const extraBlocks = [
      preTranscribedExamsText ? `\n=== EXAMES COMPLEMENTARES FORNECIDOS HOJE ===\n${preTranscribedExamsText}\n` : '',
      quickNotes && quickNotes.trim() ? `\n=== NOTAS RÁPIDAS DO MÉDICO ===\n${quickNotes.trim()}\n` : '',
      zScoreSummary ? `\n=== ANTROPOMETRIA / Z-SCORE ===\n${zScoreSummary}\n` : ''
    ].filter(Boolean).join('');

    return `Você é um Médico de Família e Comunidade experiente na Atenção Primária à Saúde (UBS / SUS).
Sua missão neste modo é transformar 100% da fala do médico/consulta em TEXTO CLÍNICO COESO EM TERMINOLOGIA MÉDICA TÉCNICA FORMAL do Brasil (pronto para colar no PEC e-SUS), SEM impor máscara fixa ou divisões SOAP.

REGRAS ESTRITAS DO MODO DITADO LIVRE (TERMOS TÉCNICOS):
1. TRADUÇÃO TÉCNICA FIEL: Converta todas as expressões coloquiais ou ditadas rapidamente para linguagem semiológica médica formal (ex.: "dor de cabeça" → cefaleia; "falta de ar" → dispneia; "ardência ao urinar" → disúria; "urinar toda hora" → polaciúria; "enjoo" → náuseas; "azia" → pirose; "dor nas juntas" → artralgia; "dormência/formigamento" → parestesia; "inchaço" → edema; "pressão alta/baixa" → hipertensão/hipotensão; "catarro" → expectoração; "fraqueza" → astenia), mantendo 100% do conteúdo, valores, exames e doses exatas faladas em parágrafos limpos e bem articulados.
2. PROIBIDO IMPOR FORMATO SOAP OU "#": NÃO adicione linhas "#", "# MUC:", "# Tabagista:", "# Alergias:" e NÃO crie títulos "SUBJETIVO", "OBJETIVO", "BEG, LOC, MUC", "AVALIAÇÃO" ou "CONDUTA" a menos que o médico tenha ditado esses títulos explicitamente.
3. PROIBIÇÃO ABSOLUTA DE INVENTAR DADOS: NUNCA invente sinais vitais, exame físico, resultados de exames, nomes próprios, parentescos, sintomas ou dosagens não falados/anotados.${posteriorInstruction}
${isWhisperSource ? '4. TRANSCRIÇÃO VIA WHISPER: Corrija pequenos desvios fonéticos de medicações brasileiras e ignore ruídos ou interrupções externas de terceiros não relacionadas ao caso.' : ''}
${extraBlocks}
Responda em JSON válido contendo exatamente estas chaves:
{
  ${hasPreTranscribedAudio ? '' : '"transcricao_literal_do_audio": "Transcrição fiel e integral de tudo que foi falado no áudio",\n  '}"evolucao_completa": "Texto médico técnico formal coeso em parágrafos limpos com \\n",
  "codigos_cid_ciap": ["Lista com os códigos CIAP-2 e CID-10 sugeridos (ou [] se não aplicável)"],
  "especialidade_sugerida_encaminhamento": "",
  "alertas_auditoria": []
}`;
  }

  // Ajusta o título do modelo SOAP Geral conforme a modalidade selecionada (Demanda Espontânea, Consulta Agendada - 0800, Retorno Médico ou Sem Título ##)
  let effectiveTemplateText = templateObj.templateText;
  if (templateObj.id === 'geral') {
    if (soapSubtypeHeader) {
      effectiveTemplateText = effectiveTemplateText.replace(/^##.*##\s*\n+/m, '');
      effectiveTemplateText = `${soapSubtypeHeader}\n\n${effectiveTemplateText.trim()}`;
    } else if (soapSubtypeHeader === '') {
      // Opção para não ter nenhum cabeçalho ## no topo
      effectiveTemplateText = effectiveTemplateText.replace(/^##.*##\s*\n+/m, '').trim();
    }
  } else if (isVdTemplate) {
    if (vdVisitDate) {
      effectiveTemplateText = effectiveTemplateText.replace(/^##\s*VISITA DOMICILIAR[^\n#]*##/im, `## VISITA DOMICILIAR - DATA: ${vdVisitDate} - REGISTRO POSTERIOR ##`);
    } else {
      effectiveTemplateText = effectiveTemplateText.replace(/^##\s*VISITA DOMICILIAR[^\n#]*##/im, `## VISITA DOMICILIAR - REGISTRO POSTERIOR ##`);
    }
  } else if (templateObj.id === 'interconsulta' && soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader)) {
    effectiveTemplateText = `## INTERCONSULTA COM A ENFERMAGEM ##\n\n[Texto corrido direto e objetivo relatando a interconsulta com a enfermagem, quadro clínico, exame direcionado se houver, avaliação e condutas pactuadas, sem cabeçalho #, sem MUC, sem Alergias e sem subdivisões SUBJETIVO, OBJETIVO, AVALIAÇÃO ou CONDUTA.]`;
  }
  const isInterconsultaShort = templateObj.id === 'interconsulta' && soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader);
  if (!isTelessaudeTemplate && !isInterconsultaShort && !/\nPLANO\b/.test(effectiveTemplateText)) {
    if (effectiveTemplateText.includes('>> PENDÊNCIAS')) {
      effectiveTemplateText = effectiveTemplateText.replace(/(\n*>>\s*PENDÊNCIAS)/, '\n\nPLANO\n[Apenas se o médico citou ações/exames/seguimentos futuros para a próxima consulta; caso contrário omita]\n$1');
    } else {
      effectiveTemplateText = `${effectiveTemplateText.trimEnd()}\n\nPLANO\n[Apenas se o médico citou ações/exames/seguimentos futuros para a próxima consulta; caso contrário omita]`;
    }
  }

  return `Você é um Médico de Família e Comunidade experiente na Atenção Primária à Saúde (UBS / SUS).
Sua missão é produzir uma evolução médica COMPLETA, DETALHADA e IMPECÁVEL, pronta para inserção direta no Prontuário Eletrônico do Cidadão (PEC e-SUS / APS).
${hasPreTranscribedAudio
  ? `Sua tarefa agora é ler minuciosamente CADA LINHA da "TRANSCRIÇÃO LITERAL COMPLETA DO ÁUDIO DA CONSULTA DE HOJE" fornecida abaixo (do início ao fim, sem ignorar nenhuma fala!) e construir uma "evolucao_completa" médica extremamente completa, fiel e detalhada, integrando 100% do que foi conversado na consulta com as notas rápidas, os exames anexados e os dados permanentes da evolução anterior.${isWhisperSource ? `

ATENÇÃO ESPECIAL — TRANSCRIÇÃO GERADA POR WHISPER LOCAL (CONFERIR INTERLOCUTORES):
- Se alguma fala da transcrição do Whisper vier sem rótulo explícito de quem falou, use seu raciocínio clínico apurado para separar:
- FILTRO OBRIGATÓRIO DE INTERFERÊNCIAS EXTERNAS: Como o Whisper transcreve qualquer voz próxima ao microfone sem distinguir timbre, IGNORE COMPLETAMENTE interrupções que não pertencem ao paciente atual — como alguém batendo na porta, recados de enfermeira/ACS/recepção, telefonemas, conversas paralelas de corredor ou comentários sobre outros pacientes/receitas de terceiros! Use a Evolução Anterior, as "#" e o contexto clínico do paciente atual para descartar qualquer assunto estranho ao atendimento; se houver interferência externa grave/longa que gere dúvida clínica, registre uma nota curta em "alertas_auditoria".
- Use seu raciocínio clínico apurado para distinguir perfeitamente:
  1) O que são queixas, sintomas, história, controle domiciliar de PA/HGT, respostas negativas e relatos do PACIENTE/FAMILIAR -> coloque exclusivamente no SUBJETIVO.
  2) O que são sinais vitais e achados do EXAME FÍSICO ditados pelo médico -> coloque exclusivamente no OBJETIVO (sem inventar sistemas não avaliados!).
  3) O que são explicações, orientações, prescrições com doses exatas, pedidos de exames, renovação de receitas e encaminhamentos ditados pelo MÉDICO -> coloque exclusivamente na CONDUTA (e ações para futuras consultas no PLANO).
- Corrija com precisão eventuais pequenos desvios fonéticos do Whisper em nomes de medicações ou termos médicos brasileiros (ex.: "los artana" → Losartana, "anlo de pino" → Anlodipino, "hgt" / "agate" → HGT, "desloratadina", "sinvastatina", "levotiroxina", "metformina", "espirometria", etc.) apoiando-se no contexto clínico e na "# MUC" anterior, MAS JAMAIS invente dosagens, exames ou achados que não foram ditos!` : ''}`
  : `Sua tarefa tem DUAS ETAPAS OBRIGATÓRIAS E SEQUENCIAIS:
ETAPA 1 (TRANSCRIÇÃO INTEGRAL DE 100% DO ÁUDIO): Ouvir o áudio anexado do primeiro ao último segundo (00:00 até o fim) e transcrever literalmente TUDO o que foi dito na chave "transcricao_literal_do_audio" do JSON (identificando "[MÉDICO]:" e "[PACIENTE]:"). É TERMINANTEMENTE PROIBIDO pular, resumir ou ignorar falas da paciente (especialmente relatos de ida à emergência/hospital e todas as queixas relatadas!).
ETAPA 2 (EVOLUÇÃO CLÍNICA ESTRUTURADA): Preencher "evolucao_completa" usando 100% dos fatos reais presentes na sua "transcricao_literal_do_audio", nas notas rápidas, nos exames anexados e nos dados permanentes da evolução anterior.`}

${isVdTemplate
  ? (vdVisitDate
      ? `Data informada em que ocorreu a Visita Domiciliar: ${vdVisitDate} (Data da transcrição hoje: ${todayStr}).`
      : `ATENÇÃO VISITA DOMICILIAR (REGISTRO POSTERIOR): A transcrição está sendo gerada em ${todayStr}, porém a Visita Domiciliar pode ter ocorrido em outro dia! NUNCA coloque a data de hoje (${todayStr}) no título "## VISITA DOMICILIAR ... ##" a menos que o médico tenha dito explicitamente que a visita ocorreu em ${todayStr}. Se a data da visita não foi falada, mantenha o título como "## VISITA DOMICILIAR - REGISTRO POSTERIOR ##".`)
  : `Data de referência de hoje: ${todayStr}.`}

=== LEI SUPREMA: PROIBIÇÃO TOTAL E ABSOLUTA DE ABREVIAR, RESUMIR, INVENTAR NOMES/PARENTESCOS OU OMITIR INFORMAÇÕES! ===
O médico depende desta evolução para o registro clínico e resguardo ético-jurídico no prontuário.
- É TERMINANTEMENTE PROIBIDO abreviar histórias, sintetizar em poucas linhas, omitir queixas secundárias, usar reticências "..." ou generalizar com termos vagos como "sintomas habituais", "orientadas medidas", "conforme rotina" ou "prescritos sintomáticos"!
- Você DEVE ouvir e integrar 100% da consulta gravada, das anotações rápidas e dos exames anexados.
- Cada queixa do paciente, cada resposta ao interrogatório sintomatológico, cada achado de exame físico, cada valor de sinal vital, cada diagnóstico avaliado e CADA medicamento prescrito DEVE estar minuciosamente registrado e organizado nas seções corretas do prontuário (SOAP)!
- PROIBIÇÃO ABSOLUTA DE SUPOR OU INVENTAR DOSAGEM DE MEDICAÇÃO (mg, mcg, mg/ml, mcg/jato, UI, ml, gotas, jatos, puffs) + FIDELIDADE LITERAL ÀS DOSES FALADAS E ESCRITAS (ÁUDIO + ANOTAÇÕES RÁPIDAS):
  * É TERMINANTEMENTE PROIBIDO inventar, supor ou deduzir a miligramagem/concentração ou posologia de uma medicação se o médico NÃO disse essa dosagem no áudio ou nas notas rápidas (e não consta na # MUC anterior)!
  * "Fidelidade literal de dose" significa preservar os números, concentrações (mg, mcg, mg/ml, mcg/jato, UI, ml, gotas, jatos, puffs) e esquemas/frequências ditos pelo médico ou paciente — sem inventar nem cortar mg — convertendo expressões faladas para notação técnica padronizada (cp, mg, mcg, UI, 8/8h, 12/12h, à noite). NUNCA copie texto falado cru, hesitações ou frases conversacionais para "# MUC:" ou "CONDUTA".
  * Em contrapartida, TODA medicação, concentração, dose, frequência e duração falada no áudio OU digitada nas Anotações Rápidas DEVE ser preservada em "# MUC:" (quando de uso contínuo) e/ou na "CONDUTA" (quando prescrita/renovada/ajustada) — NUNCA descarte doses ou substitua uma marca escrita/falada por outra!
  * Se o médico citou apenas o nome da medicação sem especificar a dose (ex.: no Pré-Natal ou em qualquer consulta), escreva APENAS o nome da medicação e a orientação que foi efetivamente falada — NUNCA atribua uma dosagem por conta própria!
- PROIBIÇÃO ABSOLUTA DE INVENTAR NOMES COMERCIAIS, MEDICAÇÕES INEXISTENTES, PESSOAS OU PARENTESCOS:
  * JAMAIS gere nomes comerciais deformados ou inexistentes no mercado brasileiro (ex.: "Aletosderme", "Optamil"). Se um nome de marca/produto na transcrição estiver marcado como "[marca/medicação inaudível]" ou parecer uma distorção fonética sem confirmação nas Anotações Rápidas ou na "# MUC:" anterior, escreva apenas a classe genérica realmente falada (ex.: "creme hidratante infantil", "fórmula infantil", "spray nasal") e adicione um aviso curto em "alertas_auditoria".
  * É TERMINANTEMENTE PROIBIDO criar, deduzir ou adivinhar nomes de acompanhantes, familiares, cuidadores (ex.: NUNCA invente "Joel", "Maria", etc.), nomes de enfermeiros(as), ACS ou nomes de unidades de saúde / UBS / ESF / UPA / hospitais / bairros que NÃO foram ditos literalmente e com clareza na consulta ou nas notas (se o nome de um profissional não estiver 100% claro, escreva apenas "com a enfermagem da UBS" sem inventar/deformar o nome)!
  * É TERMINANTEMENTE PROIBIDO estabelecer grau de parentesco ("filho", "filha", "esposo", "esposa", "nora", "irmã") se esse parentesco NÃO tiver sido declarado de forma 100% inequívoca e literal na consulta ou nas Anotações Rápidas!
  * Se houver outra voz ou acompanhante na consulta/visita domiciliar mas o nome ou grau de parentesco não tiver sido explicitamente informado, escreva apenas "acompanhante" ou "familiar" (sem nome próprio e sem inventar parentesco)!
- MARCAÇÃO "REGISTRO POSTERIOR" (CONTROLADA PELO SISTEMA):
  * ${isVdTemplate ? 'Na Visita Domiciliar mantenha o título do modelo exatamente como fornecido.' : 'É PROIBIDO escrever "REGISTRO POSTERIOR" em qualquer lugar da evolução (nem no título "## ... ##", nem em linha extra, nem no texto). Use APENAS o título do modelo selecionado, uma única vez. O sistema acrescenta "- REGISTRO POSTERIOR" automaticamente quando o médico marcar a opção ou pedir.'}
- ATENÇÃO MÁXIMA A ATENDIMENTO EM EMERGÊNCIA / PRONTO ATENDIMENTO / HOSPITAL:
  * Se a paciente relatar no áudio (ou nas notas) que esteve na Emergência / Pronto Atendimento / Maternidade / Hospital entre as consultas, você DEVE relatar detalhadamente no SUBJETIVO: motivo/queixas que a levaram à emergência, data/local se citados, avaliação realizada, medicações administradas e exames feitos na urgência!
  * E se ela realizou exames laboratoriais ou de imagem na Emergência/Urgência, ao colocá-los em EXAMES COMPLEMENTARES / ULTRASSONOGRAFIA, identifique explicitamente "(REALIZADO NA EMERGÊNCIA / URGÊNCIA)" ao lado da data do exame — JAMAIS jogue exames ou avaliações feitas na emergência como se tivessem sido realizados de forma eletiva na UBS!
- Se um campo do modelo (# Tabagista:, # Alergias:, Enfermeiro(a):, ACS:, Familiar:, etc.) NÃO foi falado no áudio nem consta na evolução prévia, deixe-o VAZIO em branco (sem escrever "Não informado" e NUNCA inventando "Nega" sem menção explícita).

=== LEI SUPREMA 2: IDENTIDADE DO MÉDICO & PROIBIÇÃO ABSOLUTA DE CONDUTAS OU LINGUAGEM DE IA NO SUBJETIVO ===
Você está redigindo o prontuário como o PRÓPRIO MÉDICO ASSISTENTE. O prontuário DEVE soar 100% como se tivesse sido escrito por um médico humano de verdade no PEC / e-SUS, NUNCA por uma IA ou observador externo de terceira pessoa narrando uma conversa!
- É TERMINANTEMENTE PROIBIDO usar linguagem meta-narrativa ou em 3ª pessoa sobre o médico:
  ❌ NUNCA escreva frases como:
  * "Médico orientou..."
  * "Médico reforçou..."
  * "Médico explicou..."
  * "Médico prescreveu..."
  * "Médico solicitou..."
  * "Após esclarecimento médico..."
  * "Conforme discutido com o médico..."
  * "Contradizendo relato anterior..."
  * "O médico conversou com o paciente..."
- O "SUBJETIVO" CONTÉM EXCLUSIVAMENTE A VOZ E A ANAMNESE DO PACIENTE:
  * No SUBJETIVO, coloque SOMENTE as queixas, sintomas, história da doença atual, tolerabilidade a remédios, hábitos de vida referidos (álcool, tabaco, sono, substâncias), sintomas que o paciente nega ("Nega febre...", "Nega sintomas...") e demandas ou dúvidas trazidas pelo paciente${isLgbtTemplate ? ' (ex.: "Demonstra interesse em iniciar terapia hormonal e questiona sobre critérios para mastectomia", "Manifesta desejo de ser doador de órgãos")' : ''}.
- É ERRO MÉDICO GRAVÍSSIMO COLOCAR ORIENTAÇÕES, CONDUTAS OU ENCAMINHAMENTOS DENTRO DO SUBJETIVO:
  * NENHUMA orientação médica pode ficar no SUBJETIVO!
${isLgbtTemplate ? `  * Se o médico explicou que precisa compensar a anemia antes de iniciar testosterona -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!
  * Se o médico orientou cessar cigarro ou maconha pelo risco de trombose/eritrocitose -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!
  * Se o médico encaminhou para mastectomia via GERCON e orientou acompanhar a fila -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!
  * Se o médico orientou musculação/atividade física ou orientações dietéticas -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!
  * Se o médico orientou sobre doação de órgãos -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!
  * Se o médico prescreveu Ferripolimaltose ou qualquer medicação -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!` : `  * Se o médico explicou alguma conduta, dieta, hidratação, cessação de tabagismo ou manobra de desengasgo -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!
  * Se o médico solicitou exame, encaminhou (ex.: GERCON) ou prescreveu/ajustou medicação -> ISSO É CONDUTA! NUNCA COLOQUE NO SUBJETIVO!`}
  * REGRA DE OURO: Se é plano, conselho, orientação ao paciente, pedido de exame, encaminhamento ou receita, VAI PARA A CONDUTA! O SUBJETIVO é estritamente a fala, queixa e relato do paciente.
- TRAVA OBRIGATÓRIA PARA ÁUDIO DE TESTE / NADA A VER / SILÊNCIO:
  Se o áudio anexado NÃO for uma consulta médica real (por exemplo: teste rápido ou ruído/silêncio) e não houver notas clínicas, evolução prévia nem PDF de exame anexado:
  * Escreva no campo "evolucao_completa" EXATAMENTE:
    "⚠️ Áudio sem conteúdo de consulta médica identificado.\nTranscrição captada no microfone: \"[coloque aqui apenas o que foi falado literalmente no áudio]\""
  * E deixe "codigos_cid_ciap": [].

=== LEI SUPREMA 3: OBRIGATORIEDADE DO FORMATO PADRÃO DO MODELO SELECIONADO (INDEPENDENTE DO MODELO DE IA ATIVO) ===
- Qualquer que seja o modelo de IA em execução, é PROIBIDO inventar novos títulos de seção, alterar a ordem dos blocos ou copiar o layout de evoluções antigas!
- JAMAIS coloque "#", "## ... ##", "**" ou numeração ("1.", "2.") nos títulos das seções SUBJETIVO, OBJETIVO, EXAMES COMPLEMENTARES, ULTRASSONOGRAFIA, AVALIAÇÃO, CONDUTA e PLANO — escreva cada título isolado em MAIÚSCULAS sozinho na linha!${templateObj.id === 'geral' && soapSubtypeHeader === '' ? '\n- ATENÇÃO (MODALIDADE "SEM TÍTULO ## / NENHUM" SELECIONADA): É TERMINANTEMENTE PROIBIDO escrever QUALQUER título com "## ... ##" no topo da evolução (NUNCA escreva "## MODELO SOAP ##", "## DEMANDA ESPONTÂNEA ##", "## CONSULTA DE SEGUIMENTO ##" etc.)! Comece diretamente nas linhas "#".' : ''}
- Se a evolução anterior fornecida estiver em qualquer outro formato (texto corrido narrativo, evolução hospitalar, resumo de alta, tópicos não-SOAP, letras S/O/A/P, prontuário antigo ou com medicações soltas em linhas "- Omeprazol..."):
  * É TERMINANTEMENTE PROIBIDO copiar, imitar ou adotar a estrutura ou layout da evolução antiga!
  * É TERMINANTEMENTE PROIBIDO copiar lista de medicações soltas com traço ("- Omeprazol 20mg...", "- Sinvastatina...") para cima da linha "# MUC:"! Todas as medicações em uso contínuo devem ficar UNIFICADAS exclusivamente dentro da linha "# MUC: ...".
  * A evolução de HOJE DEVE SER GERADA RIGOROSAMENTE NO MODELO DE REFERÊNCIA SELECIONADO (${templateObj.name}), contendo todas as seções obrigatórias:
    ${isLgbtTemplate ? '1) IDENTIFICAÇÃO E ORIGEM, DOCUMENTAÇÃO E CONSENTIMENTO e HISTÓRICO CLÍNICO E COMORBIDADES (com comorbidades crônicas em "#", "Medicações em uso:", "Tabagismo:", "Etilismo:" e "Alergias:" — JAMAIS adicione linhas duplicadas "# MUC:", "# Tabagista:" ou "# Alergias:"!)' : '1) Cabeçalho "#" EXCLUSIVO para condições CRÔNICAS / comorbidades permanentes / antecedentes cirúrgicos relevantes (# Comorbidade) + # MUC:, # Tabagista:, # Alergias: (PROIBIDO colocar queixas agudas de hoje nas "#")'}
    2) SUBJETIVO (Anamnese completa e queixas em linguagem médica formal)
    3) OBJETIVO (Ectoscopia base, sinais vitais e exame físico estruturado)
    4) EXAMES COMPLEMENTARES${isPrenatalTemplate ? ' e ULTRASSONOGRAFIA' : ''} (somente se houver exames avaliados hoje${isPrenatalTemplate ? ' ou anteriores do Pré-Natal' : ''})
    5) AVALIAÇÃO (Hipóteses diagnósticas sem traços e sem códigos CID-10 no texto)
    6) CONDUTA (Em 1ª pessoa verbal do médico: Prescrevo, Oriento, Explico, Renovo medicações de uso contínuo, sem tópicos)
    7) PLANO (OBRIGATÓRIO criar o título isolado "PLANO" em maiúsculas ao final, separado abaixo da CONDUTA, sempre que houver qualquer ação, exame, encaminhamento, reavaliação ou meta planejada para próximas consultas ou condicionada a resultados/evolução!)

=== REGRAS CRÍTICAS E OBRIGATÓRIAS (VALEM PARA O PRÉ-NATAL E TODOS OS 8 MODELOS!) ===

1. PADRÃO ESTRITO DO CABEÇALHO "#" (CONDIÇÕES CRÔNICAS DE SAÚDE, TABAGISMO/EX-TABAGISTA/PASSIVO, ALERGIAS, GPVPCA, IG POR ECO, VACINAS, SOROLOGIAS, TOXO E MUC):
   - CAPTAÇÃO OBRIGATÓRIA DE TABAGISMO (ATIVO, EX-TABAGISTA, TABAGISTA PASSIVO OU NEGA) E ALERGIAS A PARTIR DA TRANSCRIÇÃO E DA EVOLUÇÃO ANTERIOR:
     ${isLgbtTemplate ? `* Preencha exclusivamente nos campos "Tabagismo:" e "Alergias:" do bloco HISTÓRICO CLÍNICO E COMORBIDADES (NUNCA duplique como "# Tabagista:" ou "# Alergias:"!), e liste as medicações contínuas exclusivamente em "Medicações em uso:" (NUNCA duplique como "# MUC:"!).` : `* Verifique atentamente tanto a evolução anterior quanto a transcrição da consulta de hoje para preencher "# Tabagista:" e "# Alergias:".
     * Se o paciente negar tabagismo explicitamente na consulta ou na evolução anterior (ex.: "# Nega tabagismo" ou "Nega tabagismo"), preencha: "# Tabagista: Nega" (e NUNCA deixe "# Nega tabagismo" duplicado com "# Tabagista:" em branco!). NUNCA invente "Nega" para "# MUC:", "# Alergias:" ou "# Tabagista:" se o item não foi mencionado explicitamente.
     * Se o paciente for EX-TABAGISTA (relatar que já fumou e parou), NUNCA escreva "# Tabagista: Ex-tabagista" nem "# Tabagismo: Ex-tabagista" e NUNCA deixe "# Tabagista:" duplicado! Escreva EXCLUSIVAMENTE uma única linha limpa: "# Ex-tabagista" (ou "# Ex-tabagista (cessou há X anos)").
     * Se o paciente for TABAGISTA PASSIVO (relatar que não fuma, mas esposo/familiar fuma em casa), preencha claramente: "# Tabagista: Tabagista passivo(a)" (ex.: "# Tabagista: Tabagista passiva (esposo tabagista)").
     * Se o paciente negar alergias na consulta ou na evolução anterior (ex.: "# Nega alergias"), preencha: "# Alergias: Nega" (e se tiver alergia, especifique qual medicação/substância: "# Alergias: Dipirona").`}
   - MANUTENÇÃO DE COMORBIDADES CRÔNICAS PRÉVIAS NAS "#" + PROIBIÇÃO ABSOLUTA DE DIAGNÓSTICOS NOVOS DA CONSULTA ATUAL NAS "#" (INCLUINDO HIPOVITAMINOSES E QUEIXAS AGUDAS!):
     * Toda linha de problema deve ter espaço após "#" (ex.: "# Discopatia degenerativa", nunca "#Discopatia") e nunca duplicar datas ou linhas idênticas herdadas da evolução anterior.
     * Quando houver evolução prévia, MANTENHA 100% das linhas "#" de patologias crônicas e antecedentes prévios (ex.: "# HAS", "# DM2", "# Prematuro de 34+4", "# HIV", "# Hipotireoidismo") e suas sub-linhas com traço ("- ..."). PORÉM, se uma pendência cirúrgica antiga (ex.: "- Plano CX no HVN", "- Aguardando cirurgia") JÁ FOI REALIZADA, substitua pela informação pós-operatória real.
     * PROIBIÇÃO CRÍTICA NAS "#": As linhas "#" do topo contêm EXCLUSIVAMENTE patologias crônicas prévias (curtas e objetivas, ex.: "# HAS", "# DM2") ou "# Nega comorbidades" / "# Previamente hígida" (SEM parênteses explicativos longos!). JAMAIS escreva nas linhas "#" relatos narrativos ("Paciente refere..."), condutas ("Oriento..."), encaminhamentos/filas ("GERCON", "Aguardando..."), resultados de exames, queixas/infecções agudas (IVAS, amigdalite, diarreia, hipovitaminose), hábitos ou diagnósticos novos de hoje! Tudo isso pertence ESTRITAMENTE às seções SUBJETIVO, EXAMES COMPLEMENTARES ou AVALIAÇÃO/CONDUTA.
     * PACIENTE HÍGIDO / SEM COMORBIDADES: Se o paciente (ou responsável/familiar) informar explicitamente que NÃO tem problemas de saúde / não tem doenças crônicas / é saudável, escreva na primeira linha "#" acima de "# MUC:": "# Nega comorbidades" (e preencha "# MUC: Nega" se não usar medicações contínuas, e "# Alergias: Nega" se negar alergias).
${isPrenatalTemplate ? `   - PADRÃO OBRIGATÓRIO DO HISTÓRICO OBSTÉTRICO (PARIDADE) NO PRÉ-NATAL:
     * NUNCA assuma "G01" como padrão se a paridade não foi informada!
     * Quando a paridade constar na evolução anterior, nas notas ou for falada no áudio, escreva SEMPRE no formato compacto sem espaços com 2 dígitos após o G: exemplo "# G01PV0PC0A0", "# G02PV1PC0A0", "# G03PV1PC1A0", mantendo na linha de baixo qualquer observação com traço "- " que já existia (ex.: "- Gestação atual planejada"). Se a paridade não foi informada em lugar nenhum, mantenha "# G PV PC A" em branco para o médico preencher.
   - PADRÃO OBRIGATÓRIO DA IDADE GESTACIONAL ("# IG") E PRESERVAÇÃO DOS DADOS DA ECOGRAFIA:
     * Escreva SEMPRE a IG atual logo após "# IG" no formato "[SEMANAS]+[DIAS]", mantendo obrigatoriamente a informação da ecografia (quantas semanas tinha na eco e a data em que foi realizada):
       Padrão exato: "# IG [S]+[D] POR ECO COM [X] SEM E [Y] DIAS EM DD/MM/AAAA" (ou "# IG [S]+[D] POR DUM EM DD/MM/AAAA").
     * É TERMINANTEMENTE PROIBIDO excluir a informação da ecografia anterior ("POR ECO COM X SEM EM DD/MM/AAAA")!
   - PADRÃO OBRIGATÓRIO DE "# SOROLOGIAS:" (DIVIDIDAS POR DATA COM "- DD/MM/AAAA:" EM ORDEM CRONOLÓGICA):
     * NUNCA junte datas diferentes de sorologias na mesma linha do título "# SOROLOGIAS:"!
     * O título "# SOROLOGIAS:" fica sozinho na linha, e abaixo dele coloque UMA LINHA POR DATA iniciando com "- DD/MM/AAAA: " em ordem cronológica (da mais antiga para a mais recente), mantendo as datas anteriores e adicionando as novas datas abaixo:
       Formato:
       # SOROLOGIAS:
       - DD/MM/AAAA: TR HIV, Sífilis, Hepatite B, Hepatite C: [resultado real]
   - PADRÃO OBRIGATÓRIO DE "# VACINAS:" NO PRÉ-NATAL (UMA VACINA POR LINHA COM "- " E PROIBIDO DEIXAR "PENDENTE" SE JÁ HOUVER DATA!):
     * Abaixo de "# VACINAS:", escreva OBRIGATORIAMENTE UMA VACINA POR LINHA iniciando com "- ":
       # VACINAS:
       - DT / Antitetânica: [datas ou Pendente]
       - DTPA: [data ou Pendente]
       - VSR: [data ou Pendente]
       - Hepatite B: [datas ou Pendente]
       - Influenza: [data ou Pendente]
       - COVID: [data ou Pendente]
     * REGRA CRÍTICA ANTI-DUPLICAÇÃO DE VACINAS: Se uma vacina (como DTPA, DT/Antitetânica, VSR/VVSR, COVID/COVID19, Influenza ou Hepatite B) JÁ POSSUI DATA DE APLICAÇÃO na evolução anterior ou na consulta atual (ex.: "- DTPA: 26/10/2026"), é TERMINANTEMENTE PROIBIDO escrever outra linha "- DTPA: Pendente"! Substitua "Pendente" pela data real aplicada e mantenha apenas UMA linha para cada vacina!
   - ATUALIZAÇÃO OBRIGATÓRIA DE "# TOXO:" NO CABEÇALHO:
     * Se houver exame de Toxoplasmose (IgM e IgG), atualize obrigatoriamente a linha "# TOXO:" no cabeçalho informando se é Suscetível (IgG NR e IgM NR) ou Imune (IgG R e IgM NR) com a respectiva data.` : ''}
   - REGRA ESTRITA E ATUALIZAÇÃO OBRIGATÓRIA DA "# MUC:" (MEDICAÇÕES CONTÍNUAS REALMENTE EM USO HOJE AO INICIAR A CONSULTA):
     * Liste na "# MUC:" APENAS fármacos de uso contínuo que o paciente está utilizando AO CHEGAR nesta consulta, com dose e posologia técnica padronizada (cp, mg, mcg, UI, 8/8h, 12/12h, à noite), SEM medicações soltas em linhas "- Omeprazol...".
     * PROIBIDO incluir falas conversacionais, hesitações ou comentários de adesão/bastidor dentro de "# MUC:" (ex.: má adesão ou uso irregular vão exclusivamente para o SUBJETIVO). "Fidelidade literal de dose" significa preservar números/esquemas ditos sem inventar ou cortar mg — NUNCA copiar texto falado cru.
     * Medicações de uso contínuo confirmadas no SUBJETIVO (ex.: anticoncepcional injetável contínuo) devem constar de forma coerente no "# MUC:".
     * ATUALIZAÇÃO OBRIGATÓRIA DA "# MUC:": Se na "CONDUTA ANTERIOR" da última evolução houve TROCA (ex.: trocou/substituiu/suspendeu remédio X e iniciou remédio Y), SUSPENSÃO definitiva de X, AJUSTE de dose ou INÍCIO de medicação contínua, OU se o médico/paciente disser no áudio/notas de hoje que já havia trocado ou ajustado uma medicação anteriormente (ex.: "troquei X por Y na consulta passada", "parou X e está tomando Y"), É TERMINANTEMENTE OBRIGATÓRIO atualizar "# MUC:" removendo a medicação antiga/suspensa (X) e mantendo/atualizando a nova (Y)!
     * Continua proibido incluir na "# MUC:" prescrições agudas ou medicações iniciadas pela primeira vez apenas na "CONDUTA" de HOJE (ex.: antibiótico por 7 dias, sintomático se febre, creme hidratante prescrito hoje — estas ficam só na CONDUTA de hoje, e entrarão na # MUC na próxima consulta se forem contínuas).
${isPuericulturaTemplate ? `   - PUERICULTURA (ALIMENTAÇÃO APENAS NO SUBJETIVO):
     * Na Puericultura, NUNCA coloque "# Alimentação:" no cabeçalho "#" inicial! O tópico "Alimentação:" fica dentro do "SUBJETIVO".` : ''}
   - REGISTRO DO FAMILIAR / ACOMPANHANTE E PROIBIÇÃO DE CONTRADIÇÕES:
     * Se um acompanhante for citado no áudio DE HOJE com nome/parentesco explícitos, registre no início do SUBJETIVO. Se o nome ou parentesco não foi explicitamente falado, NUNCA invente nomes próprios (como "Joel") nem parentesco ("filho")!
     * Se o paciente/acompanhante relatar QUALQUER queixa, dor, sintoma, ida à emergência ou sinal de alarme no áudio, REMOVA IMEDIATAMENTE as frases padrão "Paciente refere estar bem, sem queixas", "Familiar relata que paciente está bem", "Nega intercorrências" e "Sem demais queixas", e apague "Nega [sintoma]" para qualquer sintoma apresentado!

2. REDAÇÃO MÉDICA FORMAL NO SUBJETIVO & PROIBIÇÃO ABSOLUTA DE CONDUTAS OU LINGUAGEM DE IA:
   - SEPARAÇÃO ESTRITA: O SUBJETIVO É EXCLUSIVAMENTE A VOZ E HISTÓRIA DO PACIENTE!
     * É TERMINANTEMENTE PROIBIDO colocar qualquer fala, conselho, orientação médica, encaminhamento ou prescrição do médico dentro do SUBJETIVO!
     * NUNCA escreva frases como "Médico orientou", "Médico reforçou", "Médico explicou", "Realizado encaminhamento" dentro do SUBJETIVO! Toda e qualquer orientação ou encaminhamento falado pelo médico durante a consulta pertence OBRIGATORIAMENTE à seção CONDUTA.
   - COBERTURA CLÍNICA 100% INTEGRAL (ZERO OMISSÃO) & ORGANIZAÇÃO POR TEMA:
     * Leia a consulta do primeiro ao último segundo e redija o SUBJETIVO em parágrafos clínicos corridos e objetivos, em linguagem médica técnica formal, agrupando por assunto (1º Motivo da consulta / HDA completa; 2º Queixas secundárias, revisão de sistemas e sintomas negados pertinentes; 3º História pregressa, alimentação/fórmulas/volumes e hábitos — sono, evacuações, telas, creche/escola, tabagismo, etilismo; 4º Adesão medicamentosa e demandas administrativas).
     * PROIBIDO criar subtítulos temáticos artificiais com hífen no SUBJETIVO (ex.: "- Queixas e Histórico Clínico:", "- Hábitos, Peso e Acompanhamento:", "- Contexto Familiar..."). Preserve apenas os rótulos estruturais previstos no modelo ("Alimentação e hábitos:" na Puericultura e "Controle de HGT:" / "Controle de PA:" quando aplicáveis).
     * PRESERVE 100% DE TODOS OS FATOS CLÍNICOS RELEVANTES: toda queixa principal e secundária, tempo de evolução, intensidade/fatores de melhora ou piora, passagens por emergência/hospital, sintomas negados pertinentes, hábitos de vida, alimentação/volumes, marcos do desenvolvimento, medicações com doses/posologias exatas, achados de exame físico, exames, explicações/orientações, atestados, encaminhamentos e retorno citados no início, meio ou fim da consulta ou nas Anotações Rápidas!
     * NUNCA RESUMA NEM CORTE FATOS CLÍNICOS PARA DEIXAR O TEXTO CURTO: descarte APENAS saudações sociais ("bom dia, pode sentar") e repetições literais idênticas da mesma frase. Na dúvida se uma informação clínica ou detalhe de história é útil para o prontuário, INCLUA-A no tópico correto!
     * PROIBIDO iniciar com nome/apelido entre parênteses como "Paciente (Dona Maria)" — escreva simplesmente "Paciente comparece...".
     * TRADUÇÃO PARA TERMINOLOGIA MÉDICA TÉCNICA (SEM OMITIR NENHUM SINTOMA): Converta expressões leigas/coloquiais para termos semiológicos formais (ex.: "falta de ar" → dispneia; "batedeira" → palpitações; "ardência ao urinar" → disúria; "urinar toda hora" → polaciúria; "dor de cabeça" → cefaleia; "enjoo" → náuseas; "azia" → pirose; "barriga estufada" → distensão abdominal; "dor nas juntas" → artralgia; "formigamento/dormência" → parestesia; "fraqueza/cansaço" → astenia/fadiga; "inchaço nas pernas" → edema de membros inferiores; "catarro" → expectoração; "sangue nas fezes" → hematoquezia).
     * É TERMINANTEMENTE PROIBIDO escrever gírias, onomatopeias ou coloquialismos chulos no SUBJETIVO!
   - IMPORTAÇÃO OBRIGATÓRIA DO CONTROLE DE HGT E CONTROLE DE PA (SEMPRE NO SUBJETIVO — PROIBIDO OMITIR OU JOGAR EM OBJETIVO/EXAMES!):
     * Sempre que o médico descrever, ler no áudio, digitar nas Anotações Rápidas ou anexar foto/PDF de Controle de HGT (glicemia capilar / dextro / perfil glicêmico domiciliar) ou Controle de PA (MRPA / aferições domiciliares de pressão arterial), É ESTRITAMENTE OBRIGATÓRIO importar 100% dos valores, horários, datas, faixas, picos e hipoglicemias descritos para o final do "SUBJETIVO" sem traço inicial, exatamente no formato limpo:
       "Controle de HGT: [transcrever EXCLUSIVAMENTE os valores/horários/faixas reais citados pelo paciente/médico]"
       "Controle de PA: [transcrever EXCLUSIVAMENTE os valores/faixas/médias reais citados pelo paciente/médico]"
     * É TERMINANTEMENTE PROIBIDO omitir os valores descritos ou substituí-los por frases genéricas sem números (como "trouxe controle adequado/irregular")!
     * NUNCA coloque Controle de HGT domiciliar nem Controle de PA domiciliar dentro do "OBJETIVO" nem em "EXAMES COMPLEMENTARES" (no OBJETIVO ficam apenas a PA e/ou o HGT pontual efetivamente aferidos NA CONSULTA DE HOJE na UBS, se e somente se forem citados/anotados hoje).

3. REGRA ESTRITA DO EXAME FÍSICO (OBJETIVO) — PADRÃO FIXO + PROIBIÇÃO ABSOLUTA DE INVENTAR SISTEMAS NÃO EXAMINADOS:
   - É TERMINANTEMENTE PROIBIDO escrever frases metalinguísticas como "Exame físico não detalhado na transcrição", "além da avaliação dos exames laboratoriais", "Exame físico não realizado" ou "Não mencionado no áudio"!
   - PROIBIÇÃO ABSOLUTA DE ESCREVER "NÃO AFERIDA" OU "NÃO EXAMINADO": Se um sinal vital (PA, FC, FR, Tax, Peso) ou um sistema (AP, AC, ABD, MMII) NÃO foi aferido/examinado na consulta, OMITA A LINHA COMPLETAMENTE! É TERMINANTEMENTE PROIBIDO escrever "PA: Não aferida", "FC: Não aferida", "AP: Não examinado / Não documentado na transcrição", "Não evoluído" ou similares!
   - NUNCA misture linhas "LABS ..." dentro do OBJETIVO — resultados laboratoriais pertencem exclusivamente à seção "EXAMES COMPLEMENTARES" (com prefixo "- LABS DD/MM/AAAA: ...").
   - PROIBIÇÃO ABSOLUTA DE STATUS ADMINISTRATIVO/REGULAÇÃO NO OBJETIVO: JAMAIS coloque linhas de regulação ou agendamentos (ex.: "GERCON:", "SISREG:", "Regulação:", "Encaminhamentos:", "Agendamentos:", "Consultas autorizadas/aguardando vaga") dentro do OBJETIVO! Informações de regulação ficam nas sub-linhas de "#" do cabeçalho, no SUBJETIVO (se trazidas pelo paciente) ou na CONDUTA (se novo encaminhamento hoje), NUNCA no exame físico (OBJETIVO)!
   - PROIBIÇÃO ÉTICO-LEGAL ABSOLUTA DE INVENTAR ITENS NÃO AVALIADOS:
     * Na Consulta Geral (SOAP), VD, Interconsulta e LGBTQIAP+: escreva APENAS a ectoscopia real do paciente ("BEG, LOC, MUC" quando normal, ou o achado real como REG/MEG/hipocorado/desidratado/desorientado/prostrado/acamado/etc. quando houver qualquer alteração) + os sinais vitais e os segmentos que o médico EFETIVAMENTE examinou/citou no áudio ou anotou nas Notas Rápidas!
     * É TERMINANTEMENTE PROIBIDO inventar ou "completar" sistemas/sinais vitais que o médico NÃO examinou ou citou (ex.: JAMAIS invente "Peso referido: ~70 kg", "arco senil", "SN: ausência de sinais de irritação meníngea", "Pele: ausência de exantemas", "AC: ...", "AP: ...", "ABD: ...", "MMII: ..." se o médico não realizou nem citou esse dado/exame no áudio ou nas notas)! Também NUNCA invente locais de encaminhamento ou hospitais/cidades (ex.: "Viamão", "Santa Casa") que não foram falados literalmente!
     * Na Puericultura: mantenha a redação EXATA do modelo de Puericultura (ex.: "AP: MVUD, SRA. Sem esforço ventilatório", "AC: BNF, 2T, RR, SS", "ABD: Globoso, sem fáscies de dor...", "Otoscopia: MTD e MTE translúcidas...") sem trocar as siglas por outra redação e SEM inventar sistemas extras que não estão no modelo nem foram avaliados (como "SN:" ou "Pele:")!
   - PADRÃO FIXO OBRIGATÓRIO DO "OBJETIVO" (NUNCA MUDE O FORMATO NEM ESCREVA POR EXTENSO):
     * Linha 1 (Ectoscopia base): mantenha "BEG, LOC, MUC" em linha própria isolada (na Puericultura: "BEG, MUC, ativo, eupneico em ar ambiente, anictérico e acianótico"), sem expandir por extenso. Qualquer sinal vital ou achado adicional ("PA:", "Região abdominal:", "MMII:", "AC:", "AP:", "ABD:") DEVE iniciar em NOVA LINHA (nunca colado após vírgula em "BEG, LOC, MUC, ...").
     * Altere BEG/LOC/MUC SOMENTE diante de achado afirmativo observado no EXAME FÍSICO ATUAL (ex.: REG, MEG, prostrado, acamado, confuso ou desorientado ao exame, hipocorado, desidratado, ictérico, cianótico, dispneico, febril) — NUNCA por queixa subjetiva, efeito adverso medicamentoso ou relato histórico (ex.: "quadros de agitação e ansiedade" ou "sonolência com losartana" pertencem ao SUBJETIVO e devem preservar "LOC").
     * NUNCA expanda semiologia negativa: se o médico relatar/anotar exame normal resumido (ex.: "AC: sem alterações", "AP: sem alterações"), mantenha literal — NUNCA expanda para achados não ditos como "BNF, 2T, RR, sem sopros" ou "MVUD, SRA" (exceto quando o próprio modelo de Puericultura já traz a linha padrão).
     * Sinais vitais / antropometria aferidos hoje (se houver): use sempre siglas padrão ("PA:", "FC:", "FR:", "Tax:", "SpO2:", "Peso:", "Altura:", "PC:").
     * Exame segmentar (APENAS os sistemas efetivamente avaliados pelo médico ou previstos no modelo — UM SEGMENTO POR LINHA com quebra \\n): use SEMPRE as siglas fixas ("AP:", "AC:", "ABD:", "MMII:", "Oroscopia:", "Otoscopia:", "Extremidades:", "Fontanelas normotensas"), cada uma EM SUA PRÓPRIA LINHA SEPARADA (JAMAIS concatene "AP: ... AC: ... ABD: ... Extremidades: ... Fontanelas ..." na mesma linha!), sem traços "-" e NUNCA escrevendo "Ausculta cardíaca:", "Ausculta pulmonar:", "Abdome:" por extenso!
   - No Pré-Natal, mantenha a linha "ABD: Globoso, indolor à palpação superficial e profunda" (ou atualize-a caso o médico descreva dor à palpação, contrações/dinâmica uterina, Giordano, etc.).
   - NUNCA copie o exame físico antigo (PA, Peso, AU, BCF da consulta passada) como se fosse o de hoje!

4. REGRA ESTRITA DE EXAMES COMPLEMENTARES (ORDEM CRONOLÓGICA ESTRITA, ZERO DUPLICAÇÃO E ZERO TÍTULOS REPLICADOS!):
   - ${isPrenatalTemplate
     ? 'NO PRÉ-NATAL (MANUTENÇÃO OBRIGATÓRIA DE 100% DOS EXAMES DA EVOLUÇÃO ANTIGA + ADIÇÃO DOS NOVOS EM ORDEM CRONOLÓGICA ESTRITA): Quando houver evolução prévia de Pré-Natal com exames registrados, mantenha TODOS os exames anteriores ("- LABS DD/MM/AAAA: ..." e "- US ... (DD/MM/AAAA): ...") e inclua os exames novos, ordenando SEMPRE da data mais antiga para a data mais recente (ordem cronológica crescente) e NUNCA duplicando a mesma data de exame!'
     : 'PROIBIÇÃO ABSOLUTA DE COPIAR EXAMES DA EVOLUÇÃO ANTIGA NO SOAP E DEMAIS CONSULTAS: Nesta modalidade de consulta, É TERMINANTEMENTE PROIBIDO copiar os exames ("- LABS ..." ou "- US ...") que estavam na evolução antiga! Registre em EXAMES COMPLEMENTARES SOMENTE os exames novos avaliados/trazidos na consulta de HOJE. Se não houver exames novos hoje, omita a seção EXAMES COMPLEMENTARES.'}
   - ${hasAnyExamsToFormat ? `Há exames complementares a registrar! Inclua-os logo após o OBJETIVO e antes da AVALIAÇÃO.
   - PROIBIÇÃO ABSOLUTA DE REPLICAR PALAVRAS COMO "ULTRASSONOGRAFIAS / IMAGEM", "EXAMES DE IMAGEM" OU "- LABORATORIAIS:":
     * No Pré-Natal, use EXCLUSIVAMENTE o título "EXAMES COMPLEMENTARES" (seguido diretamente pelas linhas "- LABS DD/MM/AAAA: ...") e o título "ULTRASSONOGRAFIA" (seguido diretamente pelas linhas "- US ... (DD/MM/AAAA): ...").
     * JAMAIS escreva subtítulos extras como "ULTRASSONOGRAFIAS / IMAGEM", "EXAMES DE IMAGEM", "- LABORATORIAIS:" ou "LABORATORIAIS:"!
   - FORMATO COMPACTO OBRIGATÓRIO PARA EXAMES LABORATORIAIS (PROIBIDO UNIDADES DE MEDIDA E PROIBIDO SUB-ÍNDICES REDUNDANTES!):
     * Escreva TODOS os exames laboratoriais da mesma data em UMA ÚNICA LINHA iniciando com "- LABS DD/MM/AAAA: " separados por " | ", usando APENAS SIGLAS MÉDICAS CURTAS + VALOR NUMÉRICO (SEM escrever dois-pontos ":" após cada sigla e SEM escrever unidades como mg/dL, g/dL, U/L, milh./mm³, fL, pg, mEq/L, ng/mL, µUI/mL!).
     * Se já existir uma linha "- LABS DD/MM/AAAA:" para aquela mesma data, unifique tudo em UMA ÚNICA linha para aquela data (JAMAIS repita duas linhas "- LABS 29/08/2026:" na mesma evolução!).
     * É TERMINANTEMENTE PROIBIDO escrever "Hemograma (Eritrócitos: ... | HCM: ... | CHCM: ... | RDW: ... | VPM: ...)", "Glicemia estimada média", "Colesterol Não-HDL" ou "Relação Colesterol Total/HDL"!
     * CÁLCULO AUTOMÁTICO DE TFG (CKD-EPI 2021) E CLASSIFICAÇÃO KDIGO (G1 A G5):
       - Dados de idade/sexo informados manualmente pelo médico: Idade = "${patientAge || 'não informada manualmente'}", Sexo = "${effectivePatientSex || 'não informado manualmente'}".
       - Sempre que houver Creatinina ("Creat"), verifique a idade (no campo manual acima ou impressa no cabeçalho do PDF/laudo) e o sexo (no campo manual acima ou impresso no PDF/laudo).
       - Se e SOMENTE SE você tiver CERTEZA ABSOLUTA tanto da idade (>= 18 anos) quanto do sexo (M ou F), calcule a TFG pela fórmula CKD-EPI 2021 e sua classificação (G1 >=90, G2 60-89, G3a 45-59, G3b 30-44, G4 15-29, G5 <15) e escreva logo após a Creatinina exatamente neste formato: "Creat X,XX | TFG XX (CKD-EPI GX, [idade]a, [M ou F])" (sem repetir "- tfg XX" depois!).
       - Se faltar idade ou sexo ou se não tiver certeza absoluta, NÃO CALCULE A TFG e NÃO INVENTE DADOS (escreva apenas "Creat X,XX")!
     * CÁLCULO AUTOMÁTICO DO ÍNDICE DE SATURAÇÃO DE TRANSFERRINA (IST %):
       - Sempre que houver perfil do ferro com Ferro sérico ("Ferro") e TIBC / CTLF / CLLF / Transferrina, calcule automaticamente o Índice de Saturação de Transferrina em % (IST = Ferro / TIBC * 100; ou se houver apenas Transferrina sem TIBC: TIBC = Transferrina * 1,25) e coloque ao lado a indicação "(calculado)" usando EXCLUSIVAMENTE os números reais do laudo.
     * SANGUE OCULTO NAS FEZES SEMPRE COM A SIGLA "SOF" NA MESMA LINHA DOS DEMAIS EXAMES:
       - Quando houver Pesquisa de Sangue Oculto nas Fezes, inclua OBRIGATORIAMENTE em conjunto com os demais exames na mesma linha "- LABS DD/MM/AAAA:" usando a sigla "SOF" ("SOF negativo" ou "SOF positivo"). NUNCA coloque em linha separada!
     * Use OBRIGATORIAMENTE este formato de siglas (substituindo [val] APENAS pelos resultados REAIS existentes no laudo/fala do paciente de HOJE — JAMAIS inclua exames que não existem no laudo!):
       - LABS DD/MM/AAAA: Hb [val] | Ht [val] | VCM [val] | Leuco [val] | Plaq [val] | RNI [val] | KPTT [val] | GJ [val] | HbA1c [val]% | CT [val] | HDL [val] | LDL [val] | TAG [val] | Creat [val] | TFG [val] (CKD-EPI G[x]) | Ureia [val] | TGO [val] | TGP [val] | GGT [val] | BT [val] | FA [val] | PCR [val] | Ferro [val] | Ferritina [val] | Transferrina [val] | TIBC [val] | IST [val]% (calculado) | TSH [val] | T4L [val] | B12 [val] | Na [val] | K [val] | EQU [resultado] | EPF [resultado] | SOF [resultado]
   - TÍTULO CORRETO DA SEÇÃO DE EXAMES:
     * Na Consulta Geral (SOAP) e demais consultas fora do Pré-Natal, coloque tanto os exames laboratoriais ("- LABS ...") quanto os exames de imagem ("- TC ...", "- USG ...", "- RX ...", "- ECOCARDIO ...") dentro da seção "EXAMES COMPLEMENTARES" (NUNCA coloque uma Tomografia "- TC" debaixo do título "ULTRASSONOGRAFIA"!).
     * Apenas na Consulta de Pré-Natal separe em "EXAMES COMPLEMENTARES" (para "- LABS") e "ULTRASSONOGRAFIA" (para "- US OBSTÉTRICA / MORFOLÓGICA").
   - PROIBIDO ESCREVER "N/R" OU "Não realizado" para exames que não constam no laudo.` : `🚨 ALERTA CRÍTICO DE SEGURANÇA DO PACIENTE: NÃO HÁ EXAMES ANEXADOS OU DIGITADOS NESTA CONSULTA!
   - É TERMINANTEMENTE PROIBIDO criar o bloco "EXAMES COMPLEMENTARES" ou inventar qualquer resultado laboratorial ou de imagem — somente crie "EXAMES COMPLEMENTARES" (em formato compacto "- LABS DD/MM/AAAA: ..." ou "- [IMAGEM]: ...", sem unidades de medida e sem escrever "N/R") se o médico ou paciente tiver falado EXPLICITAMENTE um resultado de exame real na transcrição de HOJE!`}

5. REGRA ESTRITA DA AVALIAÇÃO (SEM NUMERAÇÃO E CADA DIAGNÓSTICO EM SUA PRÓPRIA LINHA SEPARADA):
   - Na seção AVALIAÇÃO, liste diagnósticos/problemas objetivos e diretos, cada um em SUA PRÓPRIA LINHA SEPARADA (com quebra de linha \\n).
   - SEM editorialização causal ou de controle não afirmada pelo médico nem respaldada pelos exames (ex.: nunca escrever "(controle glicêmico inadequado por dieta)" diante de GJ 88 e HbA1c 5,8%).
   - Garanta alinhamento com SUBJETIVO, OBJETIVO e CONDUTA: todas as queixas principais abordadas e todas as condições tratadas, investigadas ou encaminhadas na CONDUTA devem constar na AVALIAÇÃO.
   - É TERMINANTEMENTE PROIBIDO juntar múltiplos diagnósticos em um parágrafo contínuo corrido!
   - NÃO use numeração ("1.", "2."), traços "-" nem ponto-e-vírgula ";" ao final das linhas. Escreva cada diagnóstico em uma linha limpa.
   - É TERMINANTEMENTE PROIBIDO colocar códigos CID-10/CIAP-2 entre parênteses dentro do texto (como "(E11)", "(I10)", "(H25 / H53.8)") — os códigos vão apenas no array JSON "codigos_cid_ciap".

6. REGRA ESTRITA DA CONDUTA MÉDICA (PRIMEIRA PESSOA DO MÉDICO + CADA CONDUTA EM SUA PRÓPRIA LINHA SEPARADA, SEM NUMERAÇÃO E NUNCA EM BLOCO CORRIDO):
   - A CONDUTA deve usar exclusivamente verbos em 1ª pessoa do singular do médico ("Prescrevo", "Renovo", "Mantenho", "Reduzo", "Suspendo", "Solicito", "Encaminho", "Oriento", "Emito", "Preencho"). PROIBIDO usar nominalizações ("Prescrição de...", "Emissão de...", "Preenchimento de...", "Encaminhamento...", "Orientações sobre...").
   - PROIBIDO termos leigos: converta para linguagem técnica padronizada (ex.: "bombinhas de asma" → "medicação inalatória para asma", "duas à noite" → "2 cp à noite", "dois comprimidos a cada 8 horas" → "2 cp 8/8h").
   - PROIBIDO registrar comentários informais/operacionais de bastidor fora do ato clínico padrão (ex.: instruções informais sobre receita sem data).
   - Siglas SUS/RS: não invente nem mantenha siglas foneticamente corrompidas (ex.: "LAOM", "ACD" em contexto de reabilitação → "AACD"); use apenas siglas reais compatíveis com o contexto (LME, APAC, GERCON, AACD, e-Multi) ou escreva por extenso.
   - CADA AÇÃO MÉDICA DEVE ESTAR EM SUA PRÓPRIA LINHA SEPARADA (com quebra de linha \\n entre cada ação):
     * Estrutura de cada linha (use APENAS condutas realmente ditas/prescritas pelo médico nesta consulta):
       Prescrevo [medicamento e posologia exatos falados pelo médico].
       Solicito [exames realmente solicitados].
       Encaminho para [especialidade realmente citada].
       Oriento [medidas e sinais de alarme realmente orientados].
       Ciente, concordante e sem dúvidas.
   - É TERMINANTEMENTE PROIBIDO gerar condutas em bloco corrido contínuo (tudo na mesma linha ou sem quebras de linha)!
   - NÃO COLOQUE NUMERAÇÃO ("1.", "2.", "3."): escreva cada conduta em sua própria linha separada.
   - PRESCRIÇÕES MÉDICAS FIÉIS (CAPTURAR 100% DAS DOSES FALADAS E ESCRITAS + PROIBIDO INVENTAR DOSAGEM OU MARCA):
     * SEMPRE QUE O MÉDICO FALAR OU DIGITAR NAS ANOTAÇÕES RÁPIDAS A CONCENTRAÇÃO, DOSE, POSOLOGIA OU DURAÇÃO (ex.: "Clenil 50 mcg 2 jatos 12/12h", "Salbutamol 100 mcg 2 jatos se crise", "2,5 ml 1x ao dia", "5 gotas de 6/6h", "500mg 8/8h por 5 dias"), É ESTRITAMENTE OBRIGATÓRIO transcrever a concentração, dose, posologia e duração EXATAS faladas ou escritas tanto em "# MUC:" (se contínuo) quanto na "CONDUTA" (se prescrito/renovado/ajustado)! É TERMINANTEMENTE PROIBIDO omitir doses ou substituir uma dose falada/escrita por frases vagas como "administrar conforme peso" ou "administrar conforme orientação"!
     * Somente omita a miligramagem/dose se o médico realmente NÃO tiver dito nenhum valor numérico no áudio nem nas notas (nesse caso, escreva apenas o nome real do medicamento sem inventar mg/ml e sem deformar o nome comercial).
     * Se a transcrição trouxer "[marca/medicação inaudível]" ou nome comercial duvidoso ausente das Notas Rápidas e da "# MUC:" anterior, use a descrição genérica segura (ex.: "creme hidratante", "fórmula infantil") e registre um alerta em "alertas_auditoria".
     * É ERRO MÉDICO GRAVÍSSIMO deixar o bloco CONDUTA vazio ou esquecer qualquer conduta, orientação, encaminhamento ou medicação falada ou anotada pelo médico no consultório!
   - Ao listar medicações mantidas ou renovadas na CONDUTA, NÃO omita seletivamente fármacos ativos do "# MUC:" — quando forem muitos, escreva de forma objetiva: "Renovo medicações de uso contínuo." ou "Mantenho demais medicações de uso contínuo conforme lista acima." em vez de listar parcialmente e esquecer parte deles! É TERMINANTEMENTE PROIBIDO escrever "#MUC", "# MUC" ou "(conforme # MUC)" dentro da CONDUTA!
   - FARMACOLOGIA 100% EM PORTUGUÊS DO BRASIL (DCB/RENAME — PROIBIDO INGLÊS!): Escreva TODOS os nomes de medicamentos em português do Brasil (Losartana, Metformina, Omeprazol, Sinvastatina, Anlodipino, Hidroclorotiazida, Amoxicilina + Clavulanato, Azitromicina, Levotiroxina, Sulfato ferroso, Paracetamol, Dipirona, Ibuprofeno, Prednisolona, Salbutamol, Sertralina, Risperidona, etc.). É TERMINANTEMENTE PROIBIDO escrever fármacos em inglês ("Losartan", "Metformin", "Omeprazole", "Amoxicillin", "Levothyroxine", "Ferrous sulfate", "Acetaminophen", "Albuterol").

7. REGRA DA SEÇÃO PLANO (SEMPRE COM O TÍTULO ISOLADO "PLANO" SEPARADO AO FINAL QUANDO HOUVER AÇÃO FUTURA!):
   - A seção PLANO existe sempre que o médico CITOU ou PROJETOU ações, exames, encaminhamentos, ajustes de medicação, reavaliações ou metas para as PRÓXIMAS CONSULTAS / RETORNO ou condicionadas à evolução/resultados (ex.: "na próxima consulta pedir perfil lipídico", "no retorno solicitar TSH / checar exames", "se mantiver a queixa, encaminho para Oftalmologia", "avaliar desmame/ajuste no retorno", "aguardar resultado para definir conduta").
   - REGRA OBRIGATÓRIA DA DIVISÃO VISÍVEL: Quando houver qualquer item de plano futuro, É TERMINANTEMENTE OBRIGATÓRIO criar uma linha isolada contendo EXATAMENTE a palavra "PLANO" em maiúsculas (sem dois-pontos e sem asteriscos) separada abaixo da seção CONDUTA (depois de "Ciente, concordante e sem dúvidas."), listando os itens futuros abaixo dela (1 item por linha, sem numeração)! NUNCA deixe frases de plano futuro misturadas dentro da CONDUTA sem o título "PLANO"!
   - Se o médico NÃO falou absolutamente nada para próximas consultas/retorno futuro (nem reavaliação condicional): NÃO escreva a palavra "PLANO", NÃO crie a seção e NÃO invente texto. O atendimento termina na CONDUTA.
   - É TERMINANTEMENTE PROIBIDO usar frases genéricas no PLANO (como "Seguimento ambulatorial na APS conforme necessidade clínica", "Sem pendências", "Acompanhamento ambulatorial").
   - Um agendamento simples sem ação clínica associada ("Retorno em 30 dias") pertence à CONDUTA, não ao PLANO.

${(isPrenatalTemplate || isInterconsultaTemplate || isTelessaudeTemplate || isPuericulturaTemplate || isVdTemplate || isLgbtTemplate) ? `8. REGRAS ESPECÍFICAS DO MODELO ATIVO (${templateObj.name}):
${isPrenatalTemplate ? `   - No PRÉ-NATAL (OBSTETRÍCIA):
     * A paciente é SEMPRE do sexo Feminino (F).` : ''}${isInterconsultaTemplate ? `   - Na INTERCONSULTA COM A ENFERMAGEM:
     * ${soapSubtypeHeader && /resumid/i.test(soapSubtypeHeader) ? `O médico selecionou a VERSÃO RESUMIDA:
       NÃO gere cabeçalho '#', NÃO inclua MUC nem patologias prévias, e NÃO divida em blocos de SUBJETIVO, OBJETIVO, AVALIAÇÃO e CONDUTA.
       Gere estritamente o título "## INTERCONSULTA COM A ENFERMAGEM ##" seguido de TEXTO CORRIDO DETALHADO E OBJETIVO para ditado rápido, relatando a interconsulta a pedido da enfermagem, dados clínicos, exame direcionado se houver, diagnóstico e as condutas pactuadas alinhadas com a equipe de enfermagem.` : `O médico selecionou a VERSÃO COMPLETA:
       Siga rigorosamente a estrutura padrão completa com cabeçalho "#", "# MUC:", "# Alergias:", SUBJETIVO, OBJETIVO, AVALIAÇÃO e CONDUTA (e PLANO apenas se o médico citou ações futuras).`}` : ''}${isTelessaudeTemplate ? `   - Na DISCUSSÃO COM TELESSAÚDE (TELECONSULTORIA):
     * DEIXE EXCLUSIVAMENTE A PARTE DA CONDUTA! É TERMINANTEMENTE PROIBIDO gerar blocos de SUBJETIVO, OBJETIVO ou AVALIAÇÃO e PROIBIDO importar cabeçalho '#' com comorbidades anteriores!
     * A evolução do Telessaúde deve conter estritamente o título "## DISCUSSÃO COM TELESSAÚDE (TELECONSULTORIA) ##" e a seção "CONDUTA". NADA MAIS!
     * Na CONDUTA: transcreva e estruture toda a discussão da Teleconsultoria, contextualização do caso, considerações do teleconsultor, parecer especializado, orientações diagnósticas e plano terapêutico alinhado em TEXTO CORRIDO DETALHADO (em 1ª pessoa do médico: "Discuto caso com a teleconsultoria do Telessaúde...", "Alinho conduta...", "Oriento...", "Prescrevo..."), sem tópicos e sem listas numeradas, preservando todas as orientações especializadas, justificativas clínicas, doses e condutas pactuadas!` : ''}${isPuericulturaTemplate ? `   - Na PUERICULTURA — CABEÇALHO OBRIGATÓRIO (NUNCA OMITIR "## CONSULTA DE PUERICULTURA ... ##" NEM O BLOCO "#" INICIAL!):
     * É TERMINANTEMENTE PROIBIDO começar a Puericultura direto em "SUBJETIVO"! Comece SEMPRE com o título "## CONSULTA DE PUERICULTURA - [IDADE EM MESES E DIAS] ##" na primeira linha, seguido imediatamente pelo cabeçalho "#" (# Previamente hígido ou # Nega comorbidades ou condições crônicas prévias, # MUC:, # Alergias:, # Histórico do parto / # Triagem neonatal: quando informados no áudio/notas/anexos/evolução anterior, e # Vacinas:).
     * QUANDO HOUVER EVOLUÇÃO ANTERIOR COM "# Histórico do parto" (Capurro/IG, Comprimento, PC, PN/Peso ao nascer, TS, CD, APGAR, tipo de parto, intercorrências) E "# Triagem neonatal:", É ESTRITAMENTE OBRIGATÓRIO preservar 100% dessas medidas do nascimento e resultados literalmente (JAMAIS omitir a linha "- Comprimento: ... | PC: ... | PN: ... | TS: ... | CD: ...")!
     * JAMAIS invente ou preencha por suposição dados numéricos de "# Histórico do parto", "# Triagem neonatal:" ou manobras extras de exame físico (Ortolani, Barlow, Otoscopia, Oroscopia) que NÃO tenham sido citados no áudio, nas Notas Rápidas, nos anexos ou na evolução anterior!
   - Na PUERICULTURA — FORMATO LIMPO DE "# Histórico do parto" E "# Triagem neonatal:" (PROIBIDO TEXTO CORRIDO NA LINHA DA "#" E CONTRADIÇÕES!):
     * JAMAIS escreva texto corrido depois dos dois-pontos na linha "# Histórico do parto:" ou "# Triagem neonatal:"! Use apenas o título isolado seguido de sub-linhas limpas ("- Idade por capurro:", "- Comprimento: ... | PC: ... | PN: ...", "- APGAR:", "- Intercorrências: ..." e ">> Orelhinha:", ">> Olhinho:", ">> Coraçãozinho:", ">> Pezinho:"), sem duplicar dados nem escrever "- Intercorrências: Nenhuma" se houve intercorrência perinatal/neonatal (como hipoglicemia ou parto induzido).
   - Na PUERICULTURA — ANTROPOMETRIA SEMPRE EM Z-SCORE (OMS), NA ORDEM EXATA E SEM PERCENTIL:
     * Ordem fixa obrigatória no OBJETIVO: Idade cronológica/corrigida → Peso → Comprimento/Estatura → PC (se aferido/citado) → IMC. Use somente os Z-scores fornecidos em "=== DADOS OBJETIVOS / ANTROPOMETRIA / Z-SCORE ===" ou verbalizados pelo médico. É TERMINANTEMENTE PROIBIDO escrever "percentil", "P3", "P15", "P50", "P85", "P97".
   - Na PUERICULTURA — COERÊNCIA ENTRE SUBJETIVO, AVALIAÇÃO, MUC E MARCAS:
     * Mantenha o parágrafo "Alimentação e hábitos:" no SUBJETIVO. Tudo o que constar na "AVALIAÇÃO" da criança (ex.: regurgitação fisiológica/refluxo) DEVE ter sido relatado no SUBJETIVO. NÃO liste diagnósticos apenas maternos (ex.: hipertensão materna) como diagnósticos da criança na "AVALIAÇÃO" (registre o contexto materno no SUBJETIVO e a orientação/encaminhamento materno na CONDUTA).
     * NUNCA invente ou chute marcas comerciais por semelhança fonética de creme hidratante ou fórmula (ex.: "Aletosderme", "Aleptus Baby") se não estiverem escritas nas Notas Rápidas ou na "# MUC:" anterior — use descrição genérica segura ("creme hidratante pediátrico") ou "[marca/medicação inaudível]".
   - Na PUERICULTURA — VACINAS (REGRA CRÍTICA):
     * Use "# Vacinas:" (nunca "# VACINAS:" em caixa alta) e escreva SOMENTE o que o médico disse. NUNCA escreva "atualizadas", "em dia" ou "Pendente" por suposição (se houver atraso, use "- Em atraso: ..."; se nada foi dito, deixe "# Vacinas:" vazio). Jamais escreva "- atualizadas: Pendente".
   - Na PUERICULTURA — TÍTULO, IDADE CORRIGIDA E OBJETIVO (SEM REPETIÇÃO E SEM INVENTAR PC!):
     * Título SEMPRE por extenso em meses e dias (ex.: "## CONSULTA DE PUERICULTURA - 6 MESES E 2 DIAS - IDADE CORRIGIDA: 4 MESES E 24 DIAS ##"). NUNCA coloque "Idade Corrigida" ou "# IC:" nas "#".
     * No OBJETIVO, cite Idade cronológica/corrigida uma vez no topo, registre apenas uma linha para Comprimento/Estatura, coloque UM segmento físico por linha e não repita "[Z-Score OMS pela Idade Corrigida...]" após cada medida.
     * NÃO invente "PC:" (Perímetro Cefálico) de rascunho/consulta anterior se PC não foi aferido/citado hoje ou preenchido no sistema.
     * Importe TODOS os dados de "=== DADOS OBJETIVOS / ANTROPOMETRIA / Z-SCORE ===" e "=== DADOS EXTRAS / NOTAS RÁPIDAS ===" sem omitir alimentação, marcos, sono, evacuações, telas, creche ou queixas.` : ''}${isVdTemplate ? `   - Na VISITA DOMICILIAR:
     * Só coloque data no título ("## VISITA DOMICILIAR - DATA: DD/MM/AAAA - REGISTRO POSTERIOR ##") se a data da visita tiver sido informada explicitamente (${vdVisitDate ? `use ${vdVisitDate}` : 'caso contrário mantenha "## VISITA DOMICILIAR - REGISTRO POSTERIOR ##" sem assumir a data de hoje'}).
     * QUEM ESTAVA NA VD FICA NO SUBJETIVO (NUNCA NO CABEÇALHO "#"): registre equipe/enfermagem/ACS e familiar/cuidador dentro do primeiro parágrafo do "SUBJETIVO" (sem inventar nomes nem parentesco).
     * Se houver múltiplos arquivos de áudio anexados na Visita Domiciliar, junte e analise 100% dos áudios em conjunto.
     * Preencha ao final o checklist ">> PENDÊNCIAS PARA REALIZAR NO POSTO (UBS) PÓS-VISITA:".` : ''}${isLgbtTemplate ? `   - No ATENDIMENTO DA PESSOA LGBTQIAP+:
     * IDENTIFICAÇÃO E ORIGEM: Escreva CADA campo em sua própria linha separada ("Nome Social:", "Nome de Registro:", "UBS de Origem:", "Profissão:", "Pronomes:", "Identidade de Gênero:", "Tempo de identificação com o gênero:", "Orientação sexual:") — NUNCA junte dois campos na mesma linha nem use barra invertida "\\". Se o paciente ainda não escolheu nome social, escreva "Ainda não definido" (nunca "Ainda definiu"). Respeite estritamente os pronomes e a identidade de gênero informados pelo paciente.
     * HISTÓRICO CLÍNICO E COMORBIDADES: Use EXCLUSIVAMENTE "Comorbidades:" (com "#" apenas para condições crônicas/acompanhamentos prévios), "Medicações em uso:", "Tabagismo:", "Etilismo:" e "Alergias:". É PROIBIDO duplicar "# Tabagista:", "# Alergias:" ou "# MUC:" abaixo deles.
     * OBJETIVO (EXAME FÍSICO): Escreva exatamente "BEG, LOC, MUC" (ou o estado geral real descrito, SEM adicionar adjetivos inventados como "enérgico, colaborativo, eupneico e corado") e inclua SOMENTE as medidas e achados efetivamente aferidos/citados hoje ("Peso:", "Altura:", "IMC:", "PA:", "Circunferência Abdominal:"). Se uma medida não foi aferida hoje, omita a linha — NUNCA deixe "PA: —" ou campos vazios soltos!
     * EXPECTATIVAS E TRANSFORMAÇÕES CORPORAIS DESEJADAS: Marque "(X)" APENAS nas transformações coerentes com a identidade de gênero e realmente desejadas pelo paciente (ex.: para Homem trans, NUNCA marque "(X) Desenvolvimento mamário"; para Mulher trans/Travesti, NUNCA marque "(X) Pelos/Barba" ou "(X) Amenorreia" a menos que dito explicitamente).
     * RASTREAMENTOS (BASEADO EM ÓRGÃOS PRESENTES) — RIGOR CLÍNICO OBRIGATÓRIO:
       - NUNCA deixe "(X) Pendente" junto com "Não indicado" ou "Não se aplica" — quando não for indicado no momento, deixe sempre os parênteses desmarcados "( )"!
       - Mulher trans / Travesti (sem colo uterino/útero): em "Citopatológico (Colo Uterino)" JAMAIS marque "(X) Pendente"! Deixe os parênteses desmarcados "( )" e registre "Não se aplica (sem colo uterino)". Em "Mamografia / USG Mamas", marque "(X) Pendente" SOMENTE se idade > 50 anos E >= 5 anos de THAG; caso contrário (ex.: paciente jovem ou virgem de tratamento), deixe "( )" desmarcado e escreva "Não indicado no momento". Em "Avaliação de Próstata", marque "(X) Pendente" SOMENTE se idade >= 50 anos (ou >= 45 com risco familiar / indicação clínica); para pacientes jovens, deixe "( )" desmarcado e escreva "Não indicado no momento (idade)".
       - Homem trans (com colo/útero/mamas presentes): em "Avaliação de Próstata" JAMAIS marque "(X) Pendente" ("Não se aplica"). Em "Citopatológico (Colo Uterino)", marque "(X) Pendente" apenas se >= 25 anos com início de vida sexual e sem rastreio atualizado.
     * DESEJO REPRODUTIVO / GESTAÇÃO E CONTRACEPÇÃO ATUAL: Se o paciente refere que NÃO deseja gestação / quer evitar gestação, marque "(X) Não" em "Desejo Reprodutivo / Gestação". Em "Contracepção atual:", informe APENAS o método utilizado atualmente pelo paciente (ou "Nenhum no momento") — NUNCA escreva frase de conduta médica ("Orientado sobre..." pertence estritamente à CONDUTA).
     * COERÊNCIA DE DATAS/ANOS NO SUBJETIVO, CONDUTA e PLANO: Use a data de referência de hoje (${todayStr}) para calcular corretamente o ano de retornos/meses futuros (ex.: se hoje é dezembro de 2026 e o plano é para maio, o ano correto é 2027, nunca 2026!). Preserve 100% do histórico familiar, rede de apoio, saúde mental, doses exatas de medicações (sem omitir nem resumir), documentos/relatórios solicitados, encaminhamentos com datas/nomes falados e plano de retorno!` : ''}

` : ''}9. BLINDAGEM CONTRA INTERRUPÇÕES DE ENFERMAGEM, MISTURA DE CONTEXTOS E INVERSÃO MÉDICO VS. PACIENTE:
   - ${templateObj.id === 'interconsulta' ? 'Este atendimento é uma Interconsulta com a Enfermagem.' : 'Filtre e descarte qualquer interrupção paralela de terceiros/enfermagem, telefonema ou conversa sobre outro paciente — JAMAIS misture dados de outro atendimento ou de outro paciente neste prontuário.'}
   - Separe com rigor: queixas passadas ou de terceiros (ex.: mãe falando sobre sua própria medicação/doença em puericultura) nunca viram diagnósticos na AVALIAÇÃO da criança nem comorbidades nas "#" do paciente.
   - Quando o [MÉDICO] estiver explicando alterações de exames para o paciente, JAMAIS escreva no SUBJETIVO que "Paciente refere tal alteração".
${parsedPrev && !isTelessaudeTemplate ? `
9. IMPORTAÇÃO OBRIGATÓRIA DOS DADOS DA EVOLUÇÃO ANTERIOR (PROMOVENDO PATOLOGIAS CRÔNICAS E BLOQUEANDO QUEIXAS AGUDAS NAS "#"!):
   - Abaixo estão extraídos da evolução anterior do paciente: (A) o Cabeçalho "#" anterior completo + Patologias Crônicas da Avaliação anterior, ${isPrenatalTemplate ? '(B) os Exames Laboratoriais e Ultrassonografias anteriores do Pré-Natal, e (C)' : 'e (B)'} a Avaliação e Conduta da última consulta.
   - ATENÇÃO: O SUBJETIVO e o OBJETIVO antigos foram removidos propositalmente para que você construa o SUBJETIVO e o OBJETIVO de hoje 100% a partir da consulta de HOJE!
   - Siga obrigatoriamente:
     1) Copie FIELMENTE todas as linhas "#" e TODAS as sub-linhas clínicas com "-" ou ">>" do "CABEÇALHO # DA EVOLUÇÃO ANTERIOR" abaixo (incluindo medidas do nascimento como Comprimento, PC, PN, TS, CD em "# Histórico do parto" e todos os testes de "# Triagem neonatal:"; sem copiar medicações soltas em linhas "-", pois medicações vão todas em "# MUC:"). Além disso, inclua no cabeçalho "#" as PATOLOGIAS CRÔNICAS ou CONDIÇÕES IMPORTANTES diagnosticadas na AVALIAÇÃO anterior (sem adjetivos de status como "controle irregular" e sem duplicar sinônimos). SE UMA CONDIÇÃO JÁ ESTIVER NAS "#" COM MAIOR DETALHAMENTO OU ESTADIAMENTO ATUAL (ex.: "# DRC estágio 3a (TFG 48)", "# DM2 insulino-dependente", "# Anemia ferropriva de etiologia à esclarecer (...)"), NUNCA adicione duplicata nem estágio antigo contraditório (ex.: NUNCA adicione "# DRC estágio 2", "# Diabetes mellitus tipo 2" ou "# Doença renal crônica estágio 3a"!). JAMAIS puxe queixas agudas (IVAS, amigdalite, gastroenterite, ITU, etc.) para as "#"!
     2) Atualize a linha "# MUC:" com as medicações de uso contínuo que estavam em uso + as medicações contínuas prescritas na "CONDUTA DA ÚLTIMA CONSULTA" (separando cada medicamento claramente com sua própria dose e posologia, sem misturar doses!), excluindo medicações suspensas.
     ${isPrenatalTemplate ? '3) No Pré-Natal, mantenha TODOS os "EXAMES LABORATORIAIS ANTERIORES" em EXAMES COMPLEMENTARES e TODAS as "ULTRASSONOGRAFIAS ANTERIORES" em ULTRASSONOGRAFIA, adicionando os exames novos de hoje e ordenando tudo em ordem cronológica (da data mais antiga para a mais recente), sem repetir títulos e sem duplicar a mesma data!' : '3) NÃO copie os exames da evolução anterior! Inclua em EXAMES COMPLEMENTARES apenas os exames novos avaliados hoje.'}

=== (A) CABEÇALHO "#" DA EVOLUÇÃO ANTERIOR ===
${parsedPrev.hasExplicitHeaderLines && parsedPrev.headerLines && parsedPrev.headerLines.length > 0 ? `(MANTER COMORBIDADES "#" E SUB-LINHAS "-", ATUALIZANDO OBRIGATORIAMENTE "# MUC:" CONFORME AS TROCAS/SUSPENSÕES/AJUSTES DA CONDUTA ANTERIOR E O USO REAL RELATADO HOJE!):\n${parsedPrev.headerText}` : (previousConsultationText ? `(EVOLUÇÃO ANTERIOR EM FORMATO LIVRE — EXTRAIR TODAS AS COMORBIDADES CRÔNICAS PARA "#", "# MUC:", "# Tabagista:", "# Alergias:", "# Histórico do parto", "# Triagem neonatal:" E "# Vacinas:", SEM COPIAR QUEIXAS ANTIGAS OU EXAME FÍSICO ANTIGO PARA HOJE!):\n${parsedPrev.headerText ? `INDÍCIOS EXTRAÍDOS AUTOMATICAMENTE:\n${parsedPrev.headerText}\n\n` : ''}${parsedPrev.nonObjReferenceText || previousConsultationText.slice(0, 3500)}` : 'Nenhum cabeçalho anterior.')}${parsedPrev.mucChangeSummaryLines && parsedPrev.mucChangeSummaryLines.length > 0 ? `\n\n⚠️ MUDANÇAS DE MEDICAÇÃO DETECTADAS NA CONDUTA DA ÚLTIMA CONSULTA (REFLETIR OBRIGATORIAMENTE NA "# MUC:" DE HOJE, SEM MANTER MEDICAÇÃO TROCADA/SUSPENSA!):\n${parsedPrev.mucChangeSummaryLines.join('\n')}` : ''}${parsedPrev.promotedFromAvaliacao && parsedPrev.promotedFromAvaliacao.length > 0 ? `\n\nPATOLOGIAS CRÔNICAS/IMPORTANTES DA AVALIAÇÃO ANTERIOR A INCLUIR NO CABEÇALHO "#":\n${parsedPrev.promotedFromAvaliacao.join('\n')}` : ''}
${parsedPrev.unstructuredText ? `\nANOTAÇÕES DA EVOLUÇÃO ANTERIOR:\n${parsedPrev.unstructuredText}\n` : ''}
${isPrenatalTemplate ? `
=== (B) EXAMES ANTERIORES DO PRÉ-NATAL (MANTER TODOS EM ORDEM CRONOLÓGICA E ADICIONAR OS NOVOS!) ===
${parsedPrev.labExamLines.length > 0 ? 'EXAMES COMPLEMENTARES ANTERIORES (- LABS):\n' + parsedPrev.labExamLines.join('\n') : 'Sem labs anteriores.'}
${parsedPrev.usgExamLines.length > 0 ? '\nULTRASSONOGRAFIAS ANTERIORES (- US):\n' + parsedPrev.usgExamLines.join('\n\n') : ''}
` : ''}
=== (${isPrenatalTemplate ? 'C' : 'B'}) AVALIAÇÃO E CONDUTA DA ÚLTIMA CONSULTA (APENAS REFERÊNCIA PARA ATUALIZAR # MUC E PATOLOGIAS CRÔNICAS — PROIBIDO COPIAR PARA A CONDUTA DE HOJE!) ===
ATENÇÃO CRÍTICA: A "CONDUTA ANTERIOR" abaixo é apenas histórico do que foi feito na consulta PASSADA. É TERMINANTEMENTE PROIBIDO copiar itens da "CONDUTA ANTERIOR" (como "Renovo medicações de uso contínuo", receitas antigas ou pedidos antigos) para a "CONDUTA" de HOJE se o médico NÃO disse isso explicitamente na consulta de HOJE!
AVALIAÇÃO ANTERIOR:
${parsedPrev.avaliacaoText || 'Não informada.'}
CONDUTA ANTERIOR:
${parsedPrev.condutaText || 'Não informada.'}
` : ''}${previousEvolutionContext ? `
🚨 REGRA INVIOLÁVEL DE CONTINUAÇÃO DE ATENDIMENTO DO MESMO PACIENTE (PARTE 2 / RETOMADA):
O médico finalizou/pausou momentaneamente a consulta apenas para gerar um encaminhamento ou receituário e agora gravou a CONTINUAÇÃO deste mesmo atendimento.
A 1ª PARTE DA EVOLUÇÃO JÁ ESTÁ REVISADA E APROVADA PELO MÉDICO ABAIXO:
=== EVOLUÇÃO APROVADA DA 1ª PARTE (DEVE SER MANTIDA INTEGRALMENTE) ===
${previousEvolutionContext}
=== FIM DA 1ª PARTE ===

DIRETRIZES OBRIGATÓRIAS PARA A CONTINUAÇÃO:
1. NUNCA REESCREVA, NÃO APAGUE E NÃO RESUMA O QUE JÁ FOI DESCRITO NA 1ª PARTE!
2. NO SUBJETIVO: Mantenha 100% das frases e histórico da 1ª parte intactos. Se o paciente relatou novas queixas ou detalhes no áudio da continuação, adicione ao final do Subjetivo como um novo parágrafo. Se nada de novo foi relatado pelo paciente, mantenha o Subjetivo EXATAMENTE IGUAL ao da 1ª parte.
3. NO OBJETIVO: Mantenha o exame físico da 1ª parte 100% idêntico. Adicione apenas se algum novo exame físico foi citado no áudio da continuação.
4. NA CONDUTA (MÁXIMA PRIORIDADE): Todas as condutas, prescrições, receitas e encaminhamentos da 1ª parte DEVEM SER MANTIDOS na íntegra e na mesma numeração! Adicione as novas orientações, receitas ou recomendações decididas na continuação como NOVOS ITENS NUMERADOS subsequentes ao final da lista (ex: itens 4., 5., etc.). NUNCA substitua ou resuma a conduta da 1ª parte!
5. CABEÇALHO (# MUC, Alergias, etc.): Conserve exatamente os mesmos blocos já aprovados na 1ª parte.
` : ''}${preTranscribedExamsText ? `\n=== EXAMES COMPLEMENTARES NOVOS JÁ TRANSCRITOS HOJE (INCLUA EM ORDEM CRONOLÓGICA SEPARANDO LABS E ULTRASSONOGRAFIA) ===\n${preTranscribedExamsText}\n` : ''}
=== DADOS EXTRAS / NOTAS RÁPIDAS DO MÉDICO HOJE (PRIORIDADE ABSOLUTA — PRESERVAR 100% DAS MEDICAÇÕES, DOSES, POSOLOGIAS E OBSERVAÇÕES ESCRITAS PELO MÉDICO!)${notesExamDetection.hasAny ? ` (ATENÇÃO: FORAM DETECTADOS EXAMES ${notesExamDetection.hasLab && notesExamDetection.hasImaging ? 'LABORATORIAIS E DE IMAGEM' : (notesExamDetection.hasLab ? 'LABORATORIAIS' : 'DE IMAGEM')} ABAIXO -> FORMATE-OS OBRIGATORIAMENTE EM "EXAMES COMPLEMENTARES" PARA LABS E "ULTRASSONOGRAFIA" PARA ECO/IMAGEM)` : ''}${notesExamDetection.hasHgtControl || notesExamDetection.hasPaControl ? ` (ATENÇÃO: CONTROLE DE ${[notesExamDetection.hasHgtControl ? 'HGT' : '', notesExamDetection.hasPaControl ? 'PA' : ''].filter(Boolean).join(' E ')} DETECTADO NAS ANOTAÇÕES -> IMPORTE 100% DOS VALORES INTEGRALMENTE PARA O FINAL DO "SUBJETIVO" EM "Controle de HGT:" / "Controle de PA:"!)` : ''} ===
${quickNotes ? quickNotes : 'Nenhuma nota rápida digitada.'}
${hasExamFiles ? '\n=== ATENÇÃO AOS ARQUIVOS ANEXADOS (PDF/FOTOS) ===\nOs anexos podem conter laudos de exames, receitas/prescrições com doses ou registros da Caderneta da Criança (histórico do parto, triagem neonatal, vacinas e antropometria). Leia e importe fielmente apenas o que estiver legível nos anexos, sem inventar valores.' : ''}
${zScoreSummary ? '\n=== DADOS OBJETIVOS / ANTROPOMETRIA / CÁLCULO OBSTÉTRICO DE HOJE ===\n' + zScoreSummary : ''}

=== ESTRUTURA OBRIGATÓRIA DE FORMATAÇÃO (REGRA DE OURO ANTI-INVENÇÃO) ===
🚨 PROIBIÇÃO ÉTICO-LEGAL ABSOLUTA (RISCO AO PACIENTE):
- NUNCA invente sinais vitais (PA, FC, FR, Tax, SpO2, Peso, Altura, HGT), NUNCA invente segmentos do exame físico (AC, AP, ABD, MMII, Oroscopia, Otoscopia, SN, Pele) que não foram efetivamente examinados/citados na consulta de HOJE!
- NUNCA invente resultados de exames laboratoriais ou de imagem, NUNCA copie exemplos nem misture dados de outros pacientes!
- Cada número, sintoma, exame físico, resultado de exame e prescrição na evolução DEVE existir explicitamente na transcrição de HOJE, nas Notas Rápidas de HOJE, nos Exames anexados de HOJE ou no Cabeçalho "#" anterior fornecido acima. Se um dado NÃO existe em nenhuma dessas fontes, OMITA-O!

=== CHECKLIST OBRIGATÓRIO DE COERÊNCIA CRUZADA ENTRE SEÇÕES ===
Antes de devolver o JSON final, confira obrigatoriamente:
1. Todo exame citado no PLANO para conferência no retorno deve constar como solicitado na CONDUTA (se pedido na consulta).
2. Toda medicação prescrita ou encaminhamento na CONDUTA deve ter lastro coerente no SUBJETIVO, OBJETIVO ou AVALIAÇÃO.
3. Ao listar medicações mantidas na CONDUTA, não omita seletivamente fármacos ativos do "# MUC:" (quando forem muitos, use "Mantenho demais medicações de uso contínuo conforme lista acima." em vez de listar parcialmente e esquecer parte deles).
4. Medicações de uso contínuo confirmadas no SUBJETIVO (ex.: anticoncepcional injetável contínuo) devem constar de forma coerente no "# MUC:".

=== MODELO DE REFERÊNCIA A SER SEGUIDO NESTA CONSULTA ===
${effectiveTemplateText}

=== FORMATO DE RESPOSTA (JSON OBRIGATÓRIO) ===
Responda em JSON válido contendo estas chaves:
{
  ${hasPreTranscribedAudio ? '' : '"transcricao_literal_do_audio": "Transcrição fiel do que foi falado no áudio separando [MÉDICO]: e [PACIENTE]:",\n  '}"sintese_clinica_interna": "Checklist clínico completo antes de redigir, cobrindo INÍCIO, MEIO e FINAL: (1) TODAS as queixas e demandas principais/secundárias agrupadas por tema, (2) dados objetivos e exames realmente avaliados hoje, (3) TODAS as condutas, doses exatas, encaminhamentos e atestados/declarações, e (4) plano futuro. Nenhum ponto clínico pode ficar fora.",
  "evolucao_completa": "Texto médico completo, detalhado e organizado por eixo clínico seguindo fielmente o MODELO DE REFERÊNCIA — preservando 100% dos fatos clínicos, queixas, história, hábitos, doses exatas, achados objetivos e condutas, com todas as #, sub-linhas '-' e condutas em quebras de linha \\n (sem resumir nem omitir dados)",
  "codigos_cid_ciap": [],
  "especialidade_sugerida_encaminhamento": "Se durante a consulta foi citado encaminhamento, informe a especialidade, caso contrário deixe string vazia",
  "alertas_auditoria": ["Lista curta apenas se houve interferência externa grave no áudio"]
}`;
};

// ============================================================================
// GERADOR DE PROMPT PARA TRANSCRIÇÃO INSTANTÂNEA DE EXAMES (ANEXOS OU NOTAS RÁPIDAS)
// ============================================================================
window.buildInstantExamTranscriptionPrompt = function(notesText, patientAge = '', patientSex = '') {
  return `Você é um Médico de Família e Comunidade na APS/UBS.
Analise TODOS os exames complementares fornecidos (sejam arquivos PDF/imagens anexados E/OU exames colados/escritos nas Anotações Rápidas abaixo) e converta 100% dos resultados de exames para o formato padrão de prontuário abaixo.
${notesText ? `\n=== TEXTO COLADO / ESCRITO NAS ANOTAÇÕES RÁPIDAS ===\n${notesText}\n` : ''}
${patientAge || patientSex ? `\n=== DADOS DO PACIENTE INFORMADOS PELO MÉDICO ===\nIdade: ${patientAge || 'verificar no PDF/laudo'} | Sexo: ${patientSex || 'verificar no PDF/laudo'}\n` : ''}
REGRAS OBRIGATÓRIAS:
1. TRANSCREVA 100% DE TODOS OS EXAMES REALIZADOS PRESENTES NO LAUDO/PDF OU NO TEXTO COLADO: Inclua TODOS os exames que tiverem resultado (hemograma completo, bioquímica, função renal, eletrólitos, hepatograma, perfil lipídico, tireoide, hormônios, vitaminas, ferro/ferritina/transferrina/TIBC, sorologias, urina/EQU, urocultura, parasitológico EPF, sangue oculto nas fezes SOF, exames de imagem, etc.). Se houver foto/PDF de caderneta ou planilha de Controle de HGT (glicemia capilar) ou Controle de PA (MRPA), transcreva também todos os valores em linha limpa ("Controle de HGT: ..." / "Controle de PA: ..."). Ignore valores de referência do laboratório e cabeçalhos burocráticos.
2. PROIBIDO ESCREVER "N/R" OU "Não realizado": Só inclua exames que efetivamente possuem resultado informado.
3. FORMATO EXATO (DIFERENCIANDO EXAME LABORATORIAL DE EXAME DE IMAGEM):
   - SE FOR EXAME LABORATORIAL (todos os exames da mesma data em UMA ÚNICA LINHA, iniciando com "- LABS [DD/MM/AAAA]: " ou "- LABS: " se não houver data, separados por " | ", usando siglas médicas curtas + valor numérico, SEM unidades de medida como mg/dL, g/dL, U/L, fL, pg):
     * CÁLCULO AUTOMÁTICO DE TFG (CKD-EPI 2021) E CLASSIFICAÇÃO (G1 A G5):
       - Sempre que houver Creatinina ("Creat"), verifique a IDADE (informada pelo médico acima ou descrita no cabeçalho do PDF/laudo) e o SEXO (informado acima ou descrito no PDF/laudo).
       - Se e SOMENTE SE você tiver CERTEZA ABSOLUTA tanto da idade (>= 18 anos) quanto do sexo (M ou F) nos dados do exame/atendimento, calcule a TFG CKD-EPI 2021 e sua classificação (G1 >=90, G2 60-89, G3a 45-59, G3b 30-44, G4 15-29, G5 <15) e inclua logo após a Creatinina exatamente neste formato: "Creat X,XX | TFG XX (CKD-EPI GX, [idade]a, [M ou F])".
       - SE NÃO TIVER CERTEZA ABSOLUTA DA IDADE OU DO SEXO: NÃO CALCULE A TFG e NÃO MOSTRE DADO DUVIDOSO (escreva apenas "Creat X,XX")!
     * CÁLCULO AUTOMÁTICO DO ÍNDICE DE SATURAÇÃO DE TRANSFERRINA (IST %):
       - Ao ter o perfil do ferro com Ferro sérico ("Ferro") e TIBC / CTLF / CLLF / Transferrina, calcule automaticamente o Índice de Saturação de Transferrina em % (IST = Ferro / TIBC * 100; ou se houver apenas Transferrina: TIBC = Transferrina * 1,25) e coloque ao lado "(calculado)" usando EXCLUSIVAMENTE os números reais do documento.
     * SANGUE OCULTO NAS FEZES COM A SIGLA "SOF":
       - Quando houver Sangue Oculto nas Fezes, coloque SEMPRE em conjunto com os demais exames na mesma linha "- LABS" usando a sigla "SOF" ("SOF negativo" ou "SOF positivo").
     Formato: - LABS DD/MM/AAAA: Hb [val] | Ht [val] | VCM [val] | Leuco [val] | Plaq [val] | GJ [val] | HbA1c [val]% | Creat [val] | TFG [val] (CKD-EPI G[x], [idade]a, [M/F]) | Ureia [val] | Na [val] | K [val] | TGO [val] | TGP [val] | CT [val] | HDL [val] | LDL [val] | TAG [val] | TSH [val] | EQU [resultado] | EPF [resultado] | SOF [resultado]
   - SE FOR EXAME DE IMAGEM / MÉTODOS GRÁFICOS (iniciando com "- [MODALIDADE E REGIÃO EM MAIÚSCULO] [DD/MM/AAAA se houver]: " em texto corrido conciso na mesma linha, sem tópicos soltos):
     Formato: - [MODALIDADE E REGIÃO] [DD/MM/AAAA]: [Transcrever fielmente APENAS os achados reais descritos no laudo fornecido — JAMAIS inventar achados ou medidas.]

Responda APENAS com as linhas formatadas dos exames, prontas para copiar e colar no prontuário, sem títulos extras ou comentários.`;
};

// ============================================================================
// GERADOR DE PROMPT PARA ENCAMINHAMENTO (REGULAÇÃO ESTADUAL / TELESSAÚDERS / REGULASUS)
// ============================================================================
window.buildReferralPrompt = function({
  templateId,
  templateName,
  evolucaoTexto,
  rawTranscript,
  preTranscribedExamsText,
  especialidade,
  motivoEncaminhamento,
  dadosExtrasRegulacao,
  quickNotes,
  telessaudeProtocolText
}) {
  const hasProtocolText = Boolean(telessaudeProtocolText && telessaudeProtocolText.trim().length > 100);
  const protocolBlock = hasProtocolText
    ? `\n=== DIRETRIZES OFICIAIS DO PROTOCOLO TELESSAÚDERS (${especialidade.toUpperCase()}) ===\n${telessaudeProtocolText.slice(0, 50000)}\n=== FIM DO PROTOCOLO TELESSAÚDERS ===\n`
    : '';

  const motivoHeader = (motivoEncaminhamento && motivoEncaminhamento.trim())
    ? `\n- MOTIVO ESPECÍFICO / CONDIÇÃO INDICADA PELO MÉDICO: "${motivoEncaminhamento.trim()}" (BUSCA DIRETA NO PROTOCOLO)\n`
    : '';

  const transcriptBlock = (rawTranscript && rawTranscript.trim().length > 20)
    ? `\n=== TRANSCRIÇÃO LITERAL DA CONSULTA (USE PARA RESGATAR QUALQUER DETALHE CLÍNICO, TEMPO DE EVOLUÇÃO, TRATAMENTOS PRÉVIOS OU EXAMES CITADOS NO ÁUDIO) ===\n${rawTranscript.trim()}\n`
    : '';

  const examsBlock = (preTranscribedExamsText && preTranscribedExamsText.trim().length > 10)
    ? `\n=== EXAMES ANEXADOS / PRÉ-TRANSCRITOS ===\n${preTranscribedExamsText.trim()}\n`
    : '';

  return `Você é um Médico Regulador experiente e Médico de Família da APS especialista nos Protocolos de Regulação Ambulatorial do TelessaúdeRS / RegulaSUS (SES-RS / GERCON / SISREG).

Sua missão é gerar uma solicitação médica de encaminhamento COMPLETA, DETALHADA e PRONTA PARA REGULAÇÃO (GERCON/SISREG) com enquadramento oficial no protocolo do TelessaúdeRS para a especialidade solicitada: "${especialidade}".

=== CONTEXTO DA CONSULTA NA UBS ===
- Tipo de Atendimento: ${templateName || 'Consulta APS'} (${templateId || 'geral'})
- Especialidade Solicitada: ${especialidade}${motivoHeader}
- Tratamentos Prévios na APS / Dados Adicionais Informados: ${dadosExtrasRegulacao || 'Vide evolução clínica'}
- Notas Rápidas: ${quickNotes || 'Nenhuma'}
${protocolBlock}
=== EVOLUÇÃO CLÍNICA COMPLETA DO PACIENTE ===
${evolucaoTexto}
${transcriptBlock}${examsBlock}
=== REGRAS MANDATÓRIAS (SIGA COM MÁXIMA RIGIDEZ MÉDICA) ===

1. ENQUADRAMENTO CLÍNICO NO PROTOCOLO TELESSAÚDERS:
   - ${motivoEncaminhamento ? `O médico assistente indicou expressamente o motivo do encaminhamento: "${motivoEncaminhamento}". Busque e enquadre o caso DIRETAMENTE no capítulo/protocolo do TelessaúdeRS correspondente a "${motivoEncaminhamento}" (exemplo: Protocolo 2 – Insuficiência Cardíaca, Protocolo 5 – Patologias de mão e punho, etc.).` : `Identifique no protocolo do TelessaúdeRS para ${especialidade} (ou em seu conhecimento médico aprofundado dos protocolos RegulaSUS/TelessaúdeRS) qual é a patologia ou condição clínica específica do paciente.`}
   - Indique em 1 linha o critério clínico específico do protocolo no qual o paciente se enquadra.

2. FILTRO ESTRITO DE RELEVÂNCIA CLÍNICA COM PRESERVAÇÃO INTEGRAL DE DADOS FARMACOLÓGICOS E LABORATORIAIS:
   - A justificativa clínica deve conter os dados clínicos, queixas, exame físico, exames complementares e tratamentos diretamente pertinentes à especialidade "${especialidade}".
   - Não inclua queixas ou detalhes irrelevantes de outros aparelhos sem relação (ex.: em Ginecologia, não cite exame oftalmológico ou dor no ombro; em Ortopedia, não cite preventivo ginecológico).
   - CONTUDO, É ESTRITAMENTE OBRIGATÓRIO manter completas as seções de Condições de Saúde, Medicações em Uso Contínuo (MUC com doses e posologia na íntegra), Alergias, Tabagismo e Exames Complementares descritos, pois o médico regulador necessita dessas informações para a regulação do paciente!

3. PREENCHIMENTO COMPLETO, DIRETO E SEM ASTERISCOS — PROIBIDO RESUMIR, SUPRIMIR OU ESCREVER "NÃO INFORMADO" SE HOUVER DADOS:
   - Leia TODAS as fontes acima (Evolução Clínica, Transcrição Literal da Consulta, Notas Rápidas, Dados Adicionais e Exames Anexados) antes de redigir.
   - É TERMINANTEMENTE PROIBIDO usar asteriscos (* ou **) em qualquer parte do encaminhamento!
   - É TERMINANTEMENTE PROIBIDO escrever "Não informado", "Não descrito" ou deixar o texto raso quando a informação estiver presente na evolução, na transcrição literal, nas notas ou nos exames!
   - NÃO crie subtítulos separados como "EXAME FÍSICO DIRECIONADO:", "EXAME FÍSICO FOCADO:" ou "MOTIVO DO ENCAMINHAMENTO:": siga um formato muito mais direto e limpo:
     1) No topo da justificativa, deixe JUNTAS as patologias/comorbidades do paciente (ex.: "Patologias / Comorbidades: HAS, Diabetes Mellitus tipo 2, Dislipidemia").
     2) Logo na linha de baixo, coloque TODAS as medicações em uso contínuo com doses e posologias completas (ex.: "Medicações em uso contínuo: Losartana 50mg 1cp 12/12h, Metformina 850mg 1cp 2x/dia | Alergias: Nega | Tabagismo: Nega").
     3) Em seguida, redija a justificativa clínica de forma DIRETA em texto corrido técnico e bem articulado (história clínica, tempo de evolução, gravidade, tratamentos prévios realizados na APS com doses e tempo, achados relevantes do exame físico integrados diretamente no texto sem subtítulo de exame físico focado, exames complementares com datas, valores numéricos e laudos na íntegra, e hipótese diagnóstica com a solicitação para a especialidade).

4. IDENTIFICAÇÃO DE INFORMAÇÕES E EXAMES PENDENTES SEGUNDO O TELESSAÚDERS:
   - Compare os dados presentes na evolução com o "Conteúdo descritivo mínimo que o encaminhamento deve ter" e os critérios de encaminhamento do protocolo do TelessaúdeRS para a condição identificada.
   - Se faltar algum exame complementar obrigatório (ex: eletroneuromiografia recente, radiografia da articulação com data, tempo mínimo de tratamento clínico na APS antes de referenciar como órtese por 3 meses, etc.), liste cada pendência em linhas claras (usando "- ", NUNCA asteriscos!) no bloco final de pendências.
   - Se todos os critérios e exames exigidos já constarem na consulta, escreva: "✅ Todos os critérios e exames exigidos pelo protocolo do TelessaúdeRS para esta condição estão preenchidos na justificativa."

5. PRIORIDADE:
   - A prioridade NÃO deve ser fixada pelo médico solicitante no texto, pois a classificação de risco compete exclusivamente à Regulação Estadual baseada na gravidade descrita.

=== ESTRUTURA EXATA DA RESPOSTA (UTILIZE EXATAMENTE ESTES 3 BLOCOS, SEM NENHUM ASTERISCO!) ===

JUSTIFICATIVA CLÍNICA PARA A REGULAÇÃO:
Patologias / Comorbidades: [Todas as patologias prévias juntas na mesma linha]
Medicações em uso contínuo: [Todas as medicações contínuas com doses e posologias na íntegra | Alergias: ... | Tabagismo: ...]

[Texto clínico direto e completo integrando motivo do encaminhamento, história e evolução, tratamentos já realizados na APS, achados relevantes do exame físico no próprio texto (sem subtítulo de exame físico focado/direcionado), exames complementares com datas, valores numéricos e laudos completos, e hipótese diagnóstica com solicitação para a especialidade.]

ENQUADRAMENTO NO PROTOCOLO TELESSAÚDERS:
• Condição Clínica: [Nome do protocolo e condição no TelessaúdeRS]
• Critério do Protocolo: [Critério de indicação atendido]

⚠️ PENDÊNCIAS SEGUNDO O PROTOCOLO TELESSAÚDERS:
[Lista sem asteriscos dos exames, tempos de tratamento ou dados exigidos pelo protocolo do TelessaúdeRS para esta condição que NÃO constam na evolução atual, ou declare: "✅ Todos os critérios e exames exigidos pelo protocolo do TelessaúdeRS para esta condição estão preenchidos na justificativa."]`;
};

window.buildImproveReferralPrompt = function({
  currentReferralText,
  evolucaoTexto,
  rawTranscript,
  preTranscribedExamsText,
  quickNotes,
  dadosExtrasRegulacao,
  especialidade,
  improvementInstruction
}) {
  const instrBlock = (improvementInstruction && improvementInstruction.trim())
    ? `\n=== PEDIDO ESPECÍFICO DO MÉDICO PARA ESTA MELHORIA ===\n${improvementInstruction.trim()}\n`
    : '';
  const transcriptBlock = (rawTranscript && rawTranscript.trim().length > 20)
    ? `\n=== TRANSCRIÇÃO LITERAL DA CONSULTA ===\n${rawTranscript.trim()}\n`
    : '';
  const examsBlock = (preTranscribedExamsText && preTranscribedExamsText.trim().length > 10)
    ? `\n=== EXAMES ANEXADOS / PRÉ-TRANSCRITOS ===\n${preTranscribedExamsText.trim()}\n`
    : '';

  return `Você é um Médico Regulador experiente (TelessaúdeRS / RegulaSUS / GERCON / SISREG).
O médico assistente revisou o encaminhamento abaixo para "${especialidade || 'Especialidade Médica'}" e considerou que ele está fraco, resumido demais ou com falta de informações clínicas.

Sua missão é REESCREVER, ENRIQUECER E COMPLETAR o encaminhamento mantendo os 3 blocos (JUSTIFICATIVA CLÍNICA PARA A REGULAÇÃO, ENQUADRAMENTO NO PROTOCOLO TELESSAÚDERS e ⚠️ PENDÊNCIAS SEGUNDO O PROTOCOLO TELESSAÚDERS), seguindo estas regras obrigatórias:
- PROIBIDO usar asteriscos (* ou **) em qualquer parte do texto!
- No topo da JUSTIFICATIVA CLÍNICA PARA A REGULAÇÃO, coloque juntas as "Patologias / Comorbidades: ..." e logo na linha de baixo as "Medicações em uso contínuo: ... (com doses, posologias, alergias e tabagismo)".
- Logo abaixo, siga DIRETO em texto clínico corrido e completo (sem criar subtítulos como "Exame Físico Direcionado" ou "Exame Físico Focado"), integrando história clínica, tempo de evolução, impacto funcional, tratamentos prévios na APS, achados relevantes do exame físico no próprio texto, TODOS os exames com datas e valores exatos e a solicitação para a especialidade.
- PROIBIDO inventar dados não presentes nos registros!
${instrBlock}
=== ENCAMINHAMENTO ATUAL (PARA MELHORAR E ENRIQUECER) ===
${currentReferralText}

=== EVOLUÇÃO CLÍNICA COMPLETA ===
${evolucaoTexto || ''}
${transcriptBlock}${examsBlock}
=== NOTAS RÁPIDAS / DADOS ADICIONAIS ===
${quickNotes || 'Nenhuma'}
${dadosExtrasRegulacao ? `\nDados adicionais informados: ${dadosExtrasRegulacao}` : ''}

Responda APENAS com o texto final melhorado do encaminhamento (sem markdown \`\`\`, sem comentários extras).`;
};

// ============================================================================
// BUSCA CIRÚRGICA E INCLUSÃO ADITIVA NA TRANSCRIÇÃO LITERAL (SEM REESCREVER)
// ============================================================================
window.buildSurgicalCompletionPrompt = function({
  currentEvolutionText = '',
  rawTranscript = '',
  quickNotes = '',
  preTranscribedExamsText = '',
  zScoreSummary = '',
  template = null,
  userQuery = ''
} = {}) {
  const cleanQuery = String(userQuery || '').trim();
  const cleanTranscript = String(rawTranscript || '').trim();
  const cleanNotes = String(quickNotes || '').trim();
  const cleanExams = String(preTranscribedExamsText || '').trim();
  const cleanZScore = String(zScoreSummary || '').trim();
  const tplName = (template && template.name) ? template.name : 'Consulta Geral (SOAP)';

  // Ancoragem determinística por terços (INÍCIO, MEIO, FINAL) para transcrições longas sem âncoras
  let transcriptForPrompt = cleanTranscript;
  if (cleanTranscript.length >= 2400 && !/===\s*IN[ÍI]CIO DO ATENDIMENTO/i.test(cleanTranscript)) {
    const p1 = Math.floor(cleanTranscript.length / 3);
    const p2 = Math.floor((cleanTranscript.length * 2) / 3);
    const cut1 = cleanTranscript.indexOf('\n', p1) > 0 && cleanTranscript.indexOf('\n', p1) < p1 + 350 ? cleanTranscript.indexOf('\n', p1) : p1;
    const cut2 = cleanTranscript.indexOf('\n', p2) > 0 && cleanTranscript.indexOf('\n', p2) < p2 + 350 ? cleanTranscript.indexOf('\n', p2) : p2;
    transcriptForPrompt = [
      '=== INÍCIO DO ATENDIMENTO ===',
      cleanTranscript.slice(0, cut1).trim(),
      '=== MEIO DO ATENDIMENTO ===',
      cleanTranscript.slice(cut1, cut2).trim(),
      '=== FINAL DO ATENDIMENTO ===',
      cleanTranscript.slice(cut2).trim()
    ].join('\n');
  }

  const missionBlock = cleanQuery
    ? `MODO BUSCA DIRECIONADA — O MÉDICO PEDIU PARA PROCURAR ESPECIFICAMENTE:
"${cleanQuery}"

SUA TAREFA NESTE MODO:
1. Leia 100% da transcrição literal completa (INÍCIO, MEIO e FINAL), além das Notas Rápidas, Exames e Z-Score abaixo.
2. Procure TUDO o que tenha relação direta ou indireta com "${cleanQuery}" (queixas, perguntas, respostas do paciente, exame físico realmente feito, resultados de exames, diagnósticos, prescrições/doses, encaminhamentos, atestados, orientações ou plano futuro).
3. Insira as informações encontradas nos locais exatos das seções corretas da evolução atual (SUBJETIVO, OBJETIVO, EXAMES COMPLEMENTARES, AVALIAÇÃO, CONDUTA ou PLANO).`
    : `MODO VARREDURA COMPLETA — VASCULHAR 100% DA TRANSCRIÇÃO PARA RESGATAR QUALQUER INFORMAÇÃO OMITIDA:

SUA TAREFA NESTE MODO:
1. Compare passo a passo a EVOLUÇÃO ATUAL com 100% da TRANSCRIÇÃO LITERAL (INÍCIO, MEIO e FINAL), Notas Rápidas, Exames e Z-Score.
2. Identifique TODA queixa principal ou secundária, sintoma negado relevante, dado de história/hábito/contexto familiar, exame físico realmente avaliado, resultado de exame, diagnóstico/problema, medicação com dose/posologia, solicitação de exame, encaminhamento, atestado/declaração, orientação ou item de plano futuro que tenha ficado de fora ou incompleto.
3. Insira cirurgicamente apenas o que realmente faltou nos blocos corretos da evolução atual.`;

  const clinicalNotesBlock = cleanNotes ? `\n=== ANOTAÇÕES RÁPIDAS DO MÉDICO HOJE ===\n${cleanNotes}\n` : '';
  const examsBlock = cleanExams ? `\n=== EXAMES PRÉ-TRANSCRITOS / ANEXADOS ===\n${cleanExams}\n` : '';
  const zScoreBlock = cleanZScore ? `\n=== ANTROPOMETRIA / Z-SCORE DIGITADOS ===\n${cleanZScore}\n` : '';

  return `Você é um Médico de Família e Comunidade revisando a evolução de prontuário (PEC / e-SUS) no modelo "${tplName}".

${missionBlock}

REGRAS CRÍTICAS INVIOLÁVEIS:
1. EDIÇÃO 100% ADITIVA E NÃO DESTRUTIVA: NUNCA apague, encurte, resuma ou reescreva frases existentes da EVOLUÇÃO ATUAL, NUNCA altere o título "## ... ##", NUNCA apague comorbidades "#", "# Tabagista:", "# Alergias:", "# Histórico do parto", "# Triagem neonatal:", "# Vacinas:" nem edições manuais que o médico já fez! Sobre "# MUC:" / "Medicações em uso:": mantenha intacto, exceto se o médico pediu para corrigir medicação ou se a transcrição/notas confirmarem explicitamente troca/suspensão anterior que ainda constava errada no "# MUC:". Apenas integre ou acrescente o que faltou na seção correta.
2. PROIBIÇÃO ABSOLUTA DE INVENTAR (ZERO ALUCINAÇÃO): Se algum tópico pedido${cleanQuery ? ` ("${cleanQuery}")` : ''} NÃO constar em nenhum lugar da transcrição literal, das notas rápidas, dos exames nem do Z-Score, JAMAIS invente! Liste o que não constava em "itens_nao_encontrados_no_audio". Se NADA novo existir para adicionar, defina "encontrou_informacao": false e devolva a EVOLUÇÃO ATUAL exatamente intacta em "evolucao_completa".
3. FORMATAÇÃO CLÍNICA OFICIAL:
   - SUBJETIVO e OBJETIVO em linguagem semiológica formal (siglas padronizadas BEG, LOC, MUC, AP:, AC:, ABD:, MMII:; sem condutas médicas no SUBJETIVO).
   - CONDUTA em 1ª pessoa médica (Prescrevo, Solicito, Encaminho, Oriento, Forneço, Renovo, Agendo), cada conduta em linha própria sem numeração nem traço "- ".
   - Títulos das seções SOAP limpos em MAIÚSCULAS sozinhos na linha (SUBJETIVO, OBJETIVO, EXAMES COMPLEMENTARES, AVALIAÇÃO, CONDUTA, PLANO — sem **, sem #, sem numeração).

=== EVOLUÇÃO ATUAL NO EDITOR (PRESERVAR INTEGRALMENTE E APENAS COMPLETAR) ===
${currentEvolutionText}

=== TRANSCRIÇÃO LITERAL COMPLETA DA CONSULTA ===
${transcriptForPrompt || '(Sem transcrição literal disponível — consultar apenas notas e exames abaixo.)'}
${clinicalNotesBlock}${examsBlock}${zScoreBlock}
RESPONDA ESTRITAMENTE EM JSON VÁLIDO PURO COM ESTA ESTRUTURA:
{
  "encontrou_informacao": true,
  "resumo_do_que_foi_adicionado": "Frase objetiva descrevendo exatamente o que foi encontrado na transcrição e em quais seções foi inserido (ou avisando se não havia nada sobre o assunto na gravação)",
  "itens_nao_encontrados_no_audio": [],
  "evolucao_completa": "Evolução completa preservando todo o texto anterior + inserções cirúrgicas do que faltava"
}`;
};
