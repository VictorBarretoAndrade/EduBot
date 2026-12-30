<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="design/relevo/logo/learnia-horizontal-escuro.svg">
    <img src="design/relevo/logo/learnia-horizontal-claro.svg" alt="Learnia" width="300">
  </picture>
</p>

<p align="center">
  <strong>Todo aluno tem um relevo. A Learnia traça a trilha até a meta.</strong><br>
  2º lugar na Grand Final do HACKaSTONE 2026 (Amsterdã) · SENAI CIMATEC
</p>

<p align="center">
  <a href="https://learnia.com.br">Site</a> ·
  <a href="https://learnia.com.br/app/?demo=1">Experimentar o demo</a> ·
  <a href="ARQUITETURA_EDUBOT.md">Arquitetura</a>
</p>

<p align="center">
  <a href="https://github.com/VictorBarretoAndrade/EduBot/actions/workflows/testes.yml"><img src="https://github.com/VictorBarretoAndrade/EduBot/actions/workflows/testes.yml/badge.svg?branch=main" alt="Testes"></a>
</p>

---

## In English

**Learnia** (internal name: EduBot) is an adaptive learning platform. It tracks how each student really studies, finds
the weakest competency and builds a personal reinforcement path, with the teacher in control.
**[Try the live demo](https://learnia.com.br/app/?demo=1)**: no sign-up, and every browser gets its own sample class.

- **Measures** reading time per section, video, audio and quiz attempts, with quizzes graded on the server.
- **Models** the mastery of each competency with Bayesian Knowledge Tracing with forgetting, and schedules spaced reviews.
- **Decides** with deterministic rules when to step in, at no LLM cost.
- **Acts** through an LLM tool-use loop with server-validated IDs, a daily budget cap, a circuit breaker and an audit
  trail. Nothing goes out in the teacher's name without the teacher's approval.

2nd place at the Grand Final of HACKaSTONE 2026 (Amsterdam), a global contest on agentic AI for education. Built by a
team at SENAI CIMATEC University, Brazil. To run it locally, see [Rodar localmente](#rodar-localmente): one
`docker compose` command, and no API key needed. The rest of the documentation is in Portuguese.

---

## Em português

A **Learnia** é uma plataforma de aprendizagem adaptativa. Ela acompanha como cada aluno
estuda num OVA (Objeto Virtual de Aprendizagem) e ajusta o percurso às metas da disciplina,
com IA generativa, um tutor e o professor no controle. O ciclo tem quatro tempos:

1. **Mede** o que o aluno faz: leitura por seção (descontando aba oculta e ociosidade), vídeo,
   áudio, tentativas de quiz corrigidas no servidor e eventos de aprendizagem.
2. **Modela** o domínio de cada competência com BKT (*Bayesian Knowledge Tracing*) com
   esquecimento, e agenda revisões espaçadas.
3. **Decide** com regras determinísticas: se e quando intervir, sem custo de LLM.
4. **Age**: monta uma trilha de reforço personalizada, agenda revisão ou alerta o professor.
   Nada sai em nome do professor sem a aprovação dele.

A LLM, quando ligada, decide só *como dizer* e *o que selecionar*, por um loop de *tool-use*
com IDs validados no servidor, teto de orçamento diário, circuit breaker e trilha de auditoria
(`agent_decisions`).

> **EduBot** é o nome interno do projeto: aparece no código, no repositório e nas variáveis
> `EDUBOT_*`. Na interface, o produto é a **Learnia** e o tutor é o **Explorador**, na
> identidade visual **Relevo** ([`design/relevo/`](design/relevo/)).

## Experimentar

Em [learnia.com.br](https://learnia.com.br), o botão **Demo** abre uma turma de
demonstração sem cadastro. Cada navegador ganha a sua própria turma, com alunos de exemplo
em faixas de risco diferentes, e dá para alternar entre a visão de **coordenador** e a de
**aluno de teste**, criar alunos e ver o painel reagir.

## Rodar localmente

Requer Docker. O build do React roda num container: não é preciso ter Node na máquina.

```bash
git clone https://github.com/VictorBarretoAndrade/EduBot.git
cd EduBot
docker compose up -d --build
```

| Serviço | Endereço |
|---|---|
| Home page | http://localhost:8010/ |
| App (SPA React) | http://localhost:8010/app/ |
| API (Flask) | http://localhost:5010 |
| MySQL | `localhost:3310` |

Sem arquivo `.env`, tudo roda em **modo mock**: a IA responde com textos determinísticos e
não há custo. Para ligar uma IA real, copie [`.env.example`](.env.example) para `.env` e
escolha o provider em `EDUBOT_LLM_PROVIDER` (`azure`/`openai`, `bedrock` ou `anthropic`).

> **Volume MySQL antigo:** as migrations só rodam na primeira inicialização do volume. Se
> `/student/me` responder 500 depois de atualizar o código, recrie o banco com
> `docker compose down -v` ou aplique os `Database/sql/migration_*.sql` novos (são idempotentes).

### Contas do seed

Além do botão **Entrar no Demo**, o banco local já vem com estes perfis. O login aceita RA
ou nome de usuário.

| Perfil | Login | Senha | Estado |
|---|---|---|---|
| Aluno, primeiro acesso | `6` (Thiago) | `6` | Sem histórico: mostra a jornada do zero |
| Aluno, alto desempenho | `1` (Eduardo) | `1` | 96% de consumo, 4% de erro, sequência de 5 dias |
| Aluno, desempenho médio | `3` (Yasmin) | `3` | 46% de erro e trilha de reforço já gerada |
| Aluno em risco | `5` (Pedro) | `5` | Inativo há 14 dias, 83% de erro, alerta aberto para o tutor |
| Tutor da turma | `2` (Gabriel) | `2` | Painel do tutor: risco, mapa de domínio, fila de aprovação |
| Coordenador | `4` (Sanval) | `4` | Painel do tutor e painel do gestor |

Para voltar esses perfis ao estado original:

```bash
docker exec -e PYTHONPATH=/api ova_back_end python /api/tools/seed_perfis_demo.py
```

## Testes

O backend roda em SQLite na memória, sem Docker nem MySQL:

```bash
cd Back-End
pip install -r requirements-dev.txt
python -m pytest
```

Checagem de tipos do front:

```bash
cd Front-End/react-logic-demo
npm install
npx tsc --noEmit
```

## Estrutura

| Pasta | Conteúdo |
|---|---|
| [`Back-End/edubot/api/`](Back-End/edubot/api/) | Flask: `app.py`, autenticação por token Bearer (`auth.py`), chaves de parceiro (`apikey.py`) e as rotas |
| [`Back-End/edubot/services/`](Back-End/edubot/services/) | Regras de negócio: domínio (BKT), quiz, risco, proatividade, reforço, revisões, gamificação, consentimentos |
| [`Back-End/edubot/agent/`](Back-End/edubot/agent/) | Agente: loop de *tool-use*, ferramentas, providers de LLM, tutor, coach e redator |
| [`Back-End/edubot/data/models/`](Back-End/edubot/data/models/) | Modelos Peewee, uma tabela por arquivo |
| [`Back-End/tests/`](Back-End/tests/) | Suíte pytest |
| [`Database/sql/`](Database/sql/) | DDL, seed e migrations numeradas |
| [`Front-End/react-logic-demo/`](Front-End/react-logic-demo/) | App React + TypeScript + Vite + Tailwind; o cliente da API fica em `src/services/api.ts` |
| [`Front-End/files/`](Front-End/files/) | Servido pelo Apache: home page (`index.html`) e o build do app em `app/` |
| [`design/relevo/`](design/relevo/) | Identidade visual: guia, tokens, preset do Tailwind, logo e o tutor Explorador |
| [`integracoes/`](integracoes/) | `edubot-tracker.js` (coleta em sites parceiros) e cliente PHP da API pública |

**Stack:** Python 3.10, Flask, Peewee, APScheduler · MySQL 8.4 · React 18, TypeScript,
Vite 5, Tailwind 3, Recharts · Apache · Caddy (HTTPS em produção) · Docker Compose.

## IA

| Provider | Uso |
|---|---|
| `mock` (padrão) | Respostas determinísticas, sem rede e sem custo. Nada pode quebrar nesse modo |
| `azure` / `openai` | Azure AI Foundry ou OpenAI (ex.: `gpt-5-mini`) |
| `bedrock` | Claude na AWS Bedrock |
| `anthropic` | API direta da Anthropic |

Se o provider falhar ou o teto diário (`EDUBOT_DAILY_BUDGET_USD`) for atingido, a plataforma
volta para os textos de template. Num benchmark de outubro de 2026 com `gpt-5-mini`
(100 chamadas reais por capacidade), a latência média foi de 3,6 s (coach) a 12 s (trilha
personalizada com 4 ferramentas), e o custo estimado ficou em cerca de **US$ 0,08 por aluno
ativo por mês**. Os números completos estão na
[seção 6.6 da arquitetura](ARQUITETURA_EDUBOT.md#66-provedor-de-llm-e-benchmark-real-n--100-por-capacidade).

## Produção

O perfil `cloud` do compose sobe o Caddy na frente do Apache e do Flask, com HTTPS automático
(Let's Encrypt). No `.env` do servidor:

```env
EDUBOT_DOMAIN=learnia.com.br, www.learnia.com.br
EDUBOT_PROXY_HOPS=1
EDUBOT_SECRET=<segredo longo e aleatório>
EDUBOT_PSEUDONYM_SALT=<outro segredo>
```

```bash
docker compose --profile cloud up -d --build
FORCE_REACT_BUILD=1 docker compose --profile cloud up -d --build   # quando o front mudar
```

O build do React é pulado se `Front-End/files/app/` já existir; por isso o
`FORCE_REACT_BUILD=1` depois de mudanças no front. A preparação de uma VM do zero (swap,
Docker, SSH) está em [`GUIA_HOSPEDAGEM_AWS.md`](GUIA_HOSPEDAGEM_AWS.md).

## Integração com outros sistemas

A API pública `/api/v1` dá a parceiros leitura de catálogo, rastreio e métricas, com chave
por parceiro, escopos e aluno pseudonimizado. O `edubot-tracker.js` coleta interações em
materiais HTML hospedados fora da plataforma. Veja
[`INTEGRACAO_API_EXTERNA.md`](INTEGRACAO_API_EXTERNA.md) e [`integracoes/`](integracoes/).

## Documentação

| Documento | Para quê |
|---|---|
| [`ARQUITETURA_EDUBOT.md`](ARQUITETURA_EDUBOT.md) | Referência do sistema: medição, BKT, agente, quiz, painéis, banco, LGPD |
| [`REGRAS_DE_NEGOCIO_E_FLUXO_DO_ALUNO.md`](REGRAS_DE_NEGOCIO_E_FLUXO_DO_ALUNO.md) | Como funciona, em linguagem não técnica, com fluxogramas e regras |
| [`COMO_O_RASTREIO_FUNCIONA.md`](COMO_O_RASTREIO_FUNCIONA.md) | A coleta de dados explicada do zero |
| [`COMO_ADICIONAR_CONTEUDO.md`](COMO_ADICIONAR_CONTEUDO.md) | Cadastro de matérias, competências, recursos e questões |
| [`FLUXOGRAMA_CAMINHO_DO_ALUNO.md`](FLUXOGRAMA_CAMINHO_DO_ALUNO.md) | A jornada do aluno em um diagrama |
| [`INTEGRACAO_API_EXTERNA.md`](INTEGRACAO_API_EXTERNA.md) | API pública para parceiros |
| [`GUIA_HOSPEDAGEM_AWS.md`](GUIA_HOSPEDAGEM_AWS.md) | Preparar uma VM e subir em produção |
| [`design/relevo/guia.html`](design/relevo/guia.html) | Guia da identidade visual |

## Contribuir

- Docs, comentários, commits e textos de interface em português, com versão em inglês pelo
  i18n (colunas `*_en` no banco, `src/i18n.tsx` no front).
- Commits no padrão `tipo(escopo): descrição`, por exemplo `fix(quiz): ...`.
- Mudança de schema vira uma nova `Database/sql/migration_NNN_<nome>.sql`, idempotente.
  Migrations já publicadas não são editadas.
- Campos novos na API são opcionais, e nada pode quebrar em modo mock.
- No front, só os tokens da identidade Relevo, e nada comunicado só por cor (WCAG).

## Licença

[MIT](LICENSE).
