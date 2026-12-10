# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Usuários primários**: Médicos de Família e Comunidade / médicos da Atenção Primária à Saúde (APS/SUS) — o autor e colegas de UBS — operando a ferramenta continuamente durante os turnos de consultório (Windows na UBS) e em casa (macOS) para revisar e concluir evoluções.

## Product Purpose

**Prontuário APS** é uma ferramenta clínica local-first para uso contínuo em consultório médico na APS/SUS. Ela captura e organiza atendimentos, anotações rápidas, evoluções anteriores e exames complementares em evoluções clínicas estruturadas (SOAP e modelos específicos da APS) prontas para cópia imediata no PEC (e-SUS APS), além de reunir calculadoras clínicas, apoio clínico anônimo e encaminhamentos regulatórios (GERCON / TelessaúdeRS).

Sucesso significa concluir o ciclo **iniciar atendimento → finalizar → revisar/editar SOAP → copiar para o PEC** com carga cognitiva mínima, precisão clínica e continuidade confiável entre o posto e casa.

## Positioning

Diferente de gravadores genéricos ou sistemas em nuvem dependentes de backend corporativo, o **Prontuário APS** roda 100% localmente no navegador com persistência em IndexedDB (sem etapa de build, compartilhável entre colegas sem expor chaves API), traz 9 formatos nativos da realidade APS/SUS (Consulta Geral SOAP, Pré-Natal, Puericultura c/ Z-Score OMS, Visita Domiciliar, Interconsulta com Enfermagem, Discussão Telessaúde, LGBTQIAP+ 1ª Consulta e Seguimento, Ditado Livre), integra protocolos do TelessaúdeRS (RegulaSUS/GERCON) e mantém discrição visual à beira-leito.

É uma ferramenta clínica interna de trabalho contínuo — não possui superfície pública de marketing ou onboarding comercial.

## Operating Context

- **Ambiente físico e dispositivos**: Navegadores desktop (Chrome/Edge no Windows da UBS via `Iniciar_Escriba_Windows.bat` ou `index.html`, e macOS em casa via `Iniciar_Escriba_Mac.command` ou `index.html`), com uso diurno e noturno contínuo exigindo modo claro e modo escuro (`ubs_theme` / `.dark-mode`).
- **Fluxo de trabalho acoplado ao PEC (e-SUS APS)**:
  1. Selecionar formato clínico e subtipo (quando aplicável).
  2. Iniciar/pausar/finalizar sessão clínica discreta (ou importar áudio externo / anotações / PDFs de exames).
  3. Abrir o atendimento no Histórico (janela de 30 dias), ler/editar a evolução estruturada, copiar a evolução completa ou seções individuais (`Subjetivo`, `Objetivo`, `Exames`, `Avaliação`, `Conduta`, `Plano`) para o PEC e marcar como evoluído.
- **Processamento e continuidade**: Motor híbrido configurável por computador (Gemini na nuvem com rotação de chaves e controle de cota diária + Whisper local opcional no navegador via `whisper-worker.js`). Sincronização opcional entre consultório e casa via nuvem criptografada com PIN pessoal (AES-256) ou arquivo portátil offline (`.ubs`).

## Capabilities and Constraints

- **Fluxo principal (prioridade absoluta)**: Seleção de modelo clínico, barra de sessão clínica (`Iniciar atendimento`, `Pausar`, `Finalizar atendimento`, `Descartar`, atalho `Alt+R`), folha de evolução anterior/anotações rápidas, extração de exames (PDF/foto), modal de detalhe com editor de evolução SOAP e barra de cópia rápida para o PEC.
- **Ferramentas secundárias (devem permanecer discretas e bem organizadas)**:
  - Antropometria e Z-Score OMS na Puericultura (`zscore.js`).
  - Calculadora de IG/DPP e exame físico obstétrico no Pré-Natal.
  - Encaminhamentos para regulação estadual (GERCON / TelessaúdeRS) durante a consulta e no detalhe do atendimento.
  - Apoio Clínico APS anônimo (interações MUC, orientações ao paciente, red flags, doses pediátricas/ajuste renal).
  - Personalização das 9 máscaras de evolução (`Máscaras`).
  - Gestão de credenciais API, cotas e motor Whisper local (`Credenciais`), sincronização (`Sincronizar`) e reporte de bug compatível com LGPD.
- **Regra técnica obrigatória**: Preservar 100% dos IDs do DOM, atributos `data-*` e handlers/contratos JavaScript entre `index.html`, `app.js`, `db.js`, `templates.js`, `zscore.js` e `whisper-worker.js`. Futuras alterações visuais devem atuar apenas em CSS, tokens visuais e estrutura segura de layout, sem quebrar nenhuma funcionalidade clínica.
- **Discrição à beira-leito (obrigatório)**: A barra de sessão clínica (`#clinicalSessionStrip`) deve permanecer totalmente discreta, sem sinais visuais chamativos de gravação na frente do paciente.
- **Privacidade e LGPD**: Chaves API nunca ficam gravadas nos arquivos do repositório; gravações e evoluções persistem localmente em IndexedDB; o Apoio Clínico e o relatório de bugs operam sem dados nominais do paciente.
- **Arquitetura estática**: HTML, CSS e JavaScript puros, sem bundler/build step obrigatório.

## Brand Commitments

- **Nome oficial**: Prontuário APS (título legado nos lançadores/README: *Escriba Médico UBS - SOAP & Regulação Estadual*).
- **Idioma e terminologia**: Português do Brasil (pt-BR), preservando nomenclatura clínica fiel à APS/SUS (`SOAP`, `PEC`, `e-SUS`, `MUC`, `GERCON`, `TelessaúdeRS`, `RegulaSUS`, `Z-Score OMS`, `IG/DPP`, `VD`, `RENAME`).
- **Restrições visuais vinculantes declaradas pelo usuário**:
  - Suporte obrigatório a modo claro e modo escuro para uso contínuo em consultório.
  - Direção visual de cockpit moderno e limpo (referência Linear/Raycast), com baixa carga cognitiva, chrome silencioso, tipografia altamente legível para leitura longa de SOAP e contraste nítido.
  - Hierarquia absoluta para o fluxo principal (iniciar/finalizar atendimento e copiar evolução), mantendo as ferramentas secundárias (Z-Score, IG/DPP, GERCON, Apoio Clínico, Máscaras, Credenciais) discretas e bem organizadas.

## Evidence on Hand

- Aplicação web estática funcional em `/Users/matheus/.gemini/antigravity/scratch/ubs-medical-scribe/`: `index.html`, `styles.css`, `app.js`, `templates.js`, `zscore.js`, `db.js`, `whisper-worker.js`, `Iniciar_Escriba_Mac.command`, `Iniciar_Escriba_Windows.bat` e `LEIA-ME.txt`.
- Ausências deliberadas: sem site institucional, depoimentos, métricas públicas, preços ou casos de uso de marketing — trabalhos futuros não devem fabricar nenhum desses elementos.

## Product Principles

1. **Hierarquia absoluta no fluxo clínico principal**: Iniciar/finalizar atendimento, ler o SOAP e copiar para o PEC comandam a tela; ferramentas secundárias ficam silenciosas até serem acionadas.
2. **Discrição total diante do paciente**: Nenhum controle de sessão deve parecer um gravador chamativo em consulta.
3. **Ergonomia para leitura longa e turno contínuo**: Chrome silencioso, baixa carga cognitiva e contraste nítido em modo claro e escuro.
4. **Preservação integral dos contratos funcionais**: Toda mudança de UI respeita integralmente IDs, atributos de dados e handlers JS existentes.
5. **Local-first e segurança LGPD por padrão**: Dados do paciente e chaves permanecem sob controle local do médico, com anonimização em apoio clínico e diagnóstico técnico.

## Accessibility & Inclusion

- Suporte completo a modo claro e modo escuro com contraste nítido e tipografia confortável para leitura prolongada de evoluções clínicas.
- Preservação de atalhos de teclado (`Alt+R`, `ESC`), rótulos associados (`<label for>`), foco visível e atributos ARIA existentes.
