# Contrato da geração de OVAs (Fase 0)

Fonte da verdade entre os lotes. Plano completo: [`PLANO_GERACAO_OVAS.md`](../../PLANO_GERACAO_OVAS.md).
Validador: `Back-End/edubot/services/ova_schema.py` (já existe). Esqueleto do gerador:
`Back-End/edubot/agent/authoring.py` (assinaturas fixas).

## 0. Decisões do Victor (10/12/2026)

- O **professor publica direto** e é o revisor. Não há aprovação do coordenador.
- **1 aula = 1 OVA.** Três aulas na semana são três OVAs.
- Modelo **forte** para esboço, seção, questões e juiz; modelo **barato** para tradução
  (`EDUBOT_AUTHORING_MODEL_STRONG` / `EDUBOT_AUTHORING_MODEL_FAST`; sem elas, usa o `EDUBOT_LLM_MODEL`).
- Custo não é prioridade agora: o teto `EDUBOT_AUTHORING_DAILY_BUDGET_USD` tem padrão **20.00**, separado do teto
  dos alunos.
- **Não** mostrar aviso de "gerado por IA" por enquanto.
- Checkbox "tenho direito de usar este material" no formulário (`plan.rights_ack`).
- **A IA busca conteúdo real**: vídeos, links externos e leituras via `services/content_search.py`, além de
  gerar resumo e questões. Nunca inventa URL: só itens que vieram de uma busca.

## 1. Plano da aula (`plan_json`, entrada do formulário)

```json
{
  "title": "Limites laterais e continuidade",        // obrigatório
  "lesson_date": "2026-12-14",                        // opcional (YYYY-MM-DD)
  "workload_hours": 2,                                // opcional
  "objective": "…",                                   // opcional
  "capacities": ["Calcular limites laterais…"],       // opcional: viram competências
  "socioemotional": ["Trabalho em equipe"],           // opcional: só contexto
  "topics": ["Limites laterais", "Continuidade"],     // obrigatório, 1..10
  "strategy": "situacao_problema",                    // opcional: situacao_problema | estudo_de_caso | projeto_integrador | pesquisa_aplicada
  "assessment": "…",                                  // opcional: critérios de avaliação
  "instructions": "Foque em exemplos de chão de fábrica", // opcional
  "rights_ack": true                                  // obrigatório se houver source_text
}
```

## 2. Pacote do rascunho (`package_json`)

```json
{
  "outline": {
    "title": "…", "intro": "…",
    "competencies": [ {"ref": "c1", "existing_id": 4}, {"ref": "c2", "new": "Calcular …"} ],
    "sections": [ {"id": "limites-laterais", "heading": "…", "goal": "…", "bloom": "aplicar",
                   "competency_ref": "c1"} ]
  },
  "outline_approved": false,
  "sections": { "<section_id>": { "blocks": [ … ], "warnings": ["…"], "sources": ["trecho…"],
                                   "generated_at": "ISO" } },
  "questions": [ { "competency_ref": "c1", "statement": "…",
                   "alternatives": {"alternatives": ["…","…","…","…"]},
                   "answer": "c", "difficulty": 2, "rationale": "…",
                   "judge": {"agrees": true, "answer": "c"}, "accepted": true } ],
  "media": [ { "id": "m1", "section_id": "limites-laterais", "competency_ref": "c1",
               "kind": "video", "title": "…", "url": "https://…", "source": "youtube",
               "snippet": "…", "accepted": false } ],
  "quiz_gate_perc": null,
  "en": { "status": "pendente|pronto|desatualizado", "title": "…", "intro": "…",
          "competencies": {"c2": "Calculate …"},
          "sections": { "<section_id>": { "heading": "…", "blocks": [ … ] } },
          "questions": { "<índice>": { "statement": "…",
                                      "alternatives": {"a": "…", "b": "…", "c": "…", "d": "…"} } } }
}
```

- **Blocos** (`ova_schema.validate_block`): `paragraph{text}`, `list{items[], ordered?}`,
  `callout{variant: atencao|exemplo|dica|nota, title?, text}`, `code{text, language?}`, `formula{latex}`,
  `image{src: https://… | /imagens/…, alt}`, `carousel{items[{title?, image?, text}]}`,
  `accordion{items[{title, body}]}`.
- **Ids de seção** estáveis (`ova_schema.unique_slug`), fixados no esboço. Edições nunca mudam o id.
- Qualquer `PUT` em esboço, seção ou questão depois da tradução marca `en.status = "desatualizado"`.

## 3. Banco (`Database/sql/migration_027_ova_authoring.sql`, idempotente, schema `ova_db`)

- `ova_content(ova_content_id PK, ova_id FK ovas CASCADE, lang VARCHAR(5) 'pt', version INT 1,
  content_json JSON, created_by INT NULL, created_at)` com `UNIQUE(ova_id, lang, version)`.
- `ova_draft(draft_id PK, author_id INT, course_id INT NULL, subject_id FK course_subjects CASCADE,
  status VARCHAR(20) 'rascunho', lesson_date DATE NULL, plan_json JSON, source_text MEDIUMTEXT NULL,
  package_json JSON NULL, published_ova_id INT NULL UNIQUE, created_at, updated_at)`.
- `ovas`: + `content_source VARCHAR(10) NULL` ('html' | 'db'; NULL = html), + `created_by INT NULL`,
  + `position INT NULL`.
- Modelos Peewee: `data/models/ova_content.py` (`OvaContent`, tabela `ova_content`),
  `data/models/ova_draft.py` (`OvaDraft`, tabela `ova_draft`), campos novos em `OVAs`. Entram em
  `tests/conftest.py::ALL_MODELS`.

## 4. API

Todas com `@require_auth`. `/authoring/*` exige `is_staff` (tutor/admin). Erros: `{"error": "…",
"details": [...]}`.

| Método e rota | Corpo → resposta |
|---|---|
| `GET /ova/<id>/content?lang=pt\|en` | → `OvaContent` (última versão; EN cai no PT). 404 se o OVA não tem conteúdo no banco |
| `GET /authoring/subjects` | → `[{subject_id, name, name_en, course_id, competencies:[{id, description}]}]` das matérias do curso do professor (admin sem curso: todas) |
| `GET /authoring/drafts` | → `[draft resumido]` do autor (admin: todos), sem `package` |
| `POST /authoring/plan-modules` | `{subject_id, source_text, rights_ack: true, max_modules?: 1..12 (6), instructions?, course_id?}` → `{modules:[{title, objective, topics[1..10], capacities[], source_excerpt}], mock}`. Não grava nada; o front cria um rascunho por módulo. 422/404/429/502/501 como as demais; conta como UMA chamada de geração |
| `POST /authoring/drafts` | `{subject_id, plan, source_text?, course_id?}` → `draft` (201). Valida matéria no curso |
| `GET /authoring/drafts/<id>` | → `draft` |
| `DELETE /authoring/drafts/<id>` | → `{ok: true}` (status `descartado`) |
| `POST /authoring/drafts/<id>/outline` | → `draft` (gera ou regenera; zera `outline_approved`) |
| `PUT /authoring/drafts/<id>/outline` | `{outline, approve?: bool}` → `draft` (valida ids e `existing_id` ∈ matéria) |
| `POST /authoring/drafts/<id>/sections/<sid>/generate` | → `draft` (exige `outline_approved`) |
| `PUT /authoring/drafts/<id>/sections/<sid>` | `{blocks}` → `draft` |
| `POST /authoring/drafts/<id>/questions/generate` | → `draft` |
| `PUT /authoring/drafts/<id>/questions` | `{questions:[…]}` → `draft` (a lista inteira; não sorteia de novo) |
| `POST /authoring/drafts/<id>/media/search` | → `draft` (preenche `package.media`) |
| `PUT /authoring/drafts/<id>/media` | `{media:[…]}` → `draft` (aceitar/rejeitar, colar URL própria) |
| `POST /authoring/drafts/<id>/translate` | → `draft` |
| `POST /authoring/drafts/<id>/publish` | `{quiz_gate_perc?}` → `{ova_id, draft}`; 422 com `details` se `validate_package(for_publish=True)` falhar |

`draft` = `{draft_id, status, subject_id, course_id, lesson_date, plan, source_text, package,
published_ova_id, created_at, updated_at}`.

Mapeamento de erros do gerador: `AuthoringBudgetExceeded` → 429; `AuthoringError` → 502;
`NotImplementedError` → 501. Rotas que chamam a LLM: rate limit de 30/min por professor.

**Listagens:** `content_source` (opcional) em cada OVA de `/student/me` (`student_context.py`),
`GET /ova/course/<id>`, `GET /ova/subject/<id>` e `/api/v1` (`publicApiRoute.py`). Ordenação por
`(position, ova_id)`, com `position` nulo no fim.

**Orçamento (lote B, `services/decisions.py`):** `spent_today_usd(day=None, trigger_type=None,
exclude_trigger_type=None)`; o `budget_exceeded()` de sempre passa a **excluir** `trigger_type='authoring'`;
o novo `authoring_budget_exceeded()` usa só `'authoring'` e `EDUBOT_AUTHORING_DAILY_BUDGET_USD` (padrão 20.00).

## 5. Publicação (`services/ova_content.py::publish_draft(draft, author)` → `ova_id`)

Numa transação (`db.atomic()`):
1. `UPDATE ova_draft SET status='publicado' WHERE draft_id=? AND status='rascunho'`. Se 0 linhas: devolve
   `published_ova_id` (duplo clique).
2. `validate_package(package, for_publish=True)`. Se houver erros: rollback e `ValueError(erros)` → 422.
3. Competências `new` → `Competencies` (description, description_en do `en.competencies`).
   `existing_id` precisa ser da matéria.
4. `OVAs`: `ova_name`, `ova_name_en`, `subject_id`, `num_interactions = nº de seções`, `link = ''`,
   `quiz_gate_perc` (nulo → 70; 0 vale), `content_source='db'`, `created_by`, `position = max+1` na matéria.
5. `ova_content`: PT sempre; EN só se `en.status == 'pronto'`. Ambos com `version 1`.
6. `Questions` aceitas: `alternatives` como está; `alternatives_en = {"alternatives": [en.a, en.b, en.c,
   en.d]}`; `statement_en`; `answer`, `difficulty`, `competency_id`, `ova_id`.
7. `Resources`: um `texto` por competência (título = heading da 1ª seção dela, `competency_id`,
   `resource_url` nulo) e uma linha por mídia aceita (`video` → `media_type` `youtube` se a URL for do YouTube,
   senão `link`; `link` e `leitura` → `resource_type` `texto` com `media_type` `link`; `podcast` → `podcast`).
8. `ova_draft.published_ova_id = ova_id`.

## 6. Front (TypeScript)

`src/services/ovaContent.ts`:

```ts
export type OvaBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "image"; src: string; alt?: string }
  | { kind: "carousel"; items: CarouselItem[] }
  | { kind: "accordion"; items: { title: string; body: string }[] }
  | { kind: "list"; items: string[]; ordered?: boolean }
  | { kind: "callout"; variant: "atencao" | "exemplo" | "dica" | "nota"; title?: string; text: string }
  | { kind: "code"; text: string; language?: string }
  | { kind: "formula"; latex: string };
```

`OvaInfo`/perfil ganham `content_source?: "html" | "db" | null`. Com `"db"`, o leitor chama
`GET /ova/<id>/content` e **nunca** o HTML. O `OvaReader` ganha a prop `preview?: OvaContent`: renderiza o
conteúdo recebido e desliga fetch, rastreio, eventos, quiz e gamificação.

Tela do professor: view `#/criar-ova` e `#/criar-ova/<draftId>`, só para staff.

## 7. Arquivos por lote (disjuntos)

| Lote | Quem | Arquivos |
|---|---|---|
| A — dados, publicação e rotas | Claude Sonnet | `migration_027`, `models/ova_content.py`, `models/ova_draft.py`, `models/ovas.py`, `services/ova_content.py`, `api/routes/authoringRoute.py`, `api/routes/ovaRoute.py`, `api/app.py`, `services/student_context.py`, `api/routes/publicApiRoute.py`, `tests/conftest.py`, `tests/test_ova_authoring_api.py` |
| B — IA e busca | Claude Sonnet | `agent/llm.py`, `agent/authoring.py`, `services/decisions.py`, `services/content_search.py`, `tests/test_authoring_generator.py`, `tests/test_content_search.py`, `tests/test_llm_tool_choice.py` |
| C — leitor | Gemini Carbon | `src/services/ovaContent.ts`, `src/components/ova/OvaReader.tsx`, `src/components/ova/OvaBlocks.tsx` (novo), `src/services/api.ts` (só o tipo `OvaInfo`) |
| D — tela do professor | Gemini Carbon | `src/services/authoring.ts` (novo), `src/components/authoring/*` (novo), `src/App.tsx`, `src/components/Sidebar.tsx`, `src/i18n.tsx` |
