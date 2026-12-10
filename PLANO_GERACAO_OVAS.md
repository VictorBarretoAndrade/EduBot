# Plano — Geração de OVAs com IA a partir do plano de aula

> **Objetivo:** o professor (ou coordenador) chega com o que vai dar na aula, por exemplo "segunda-feira,
> assuntos X e Y, com estes objetivos e este material", e a plataforma gera um **OVA da matéria**: conteúdo
> em seções, questões ligadas às competências e versão em inglês. O professor revisa, ajusta e publica. A partir
> daí, o OVA funciona como os de hoje: o leitor nativo exibe o conteúdo, o rastreio mede a leitura por seção,
> o gate libera o quiz, o BKT mede o domínio e o reforço usa o conteúdo.
>
> **Escopo:** OVA **da matéria**, igual para a turma inteira. Não é a OVA personalizada de reforço, que
> continua sendo montada por aluno a partir do acervo.
>
> **Data:** 10/12/2026 · **Branch base:** `feat/login-google-demo` (`b1b0648`)

## Como este plano foi feito

O código foi mapeado por cinco frentes em paralelo, seguindo o
[`METODO_ORQUESTRACAO.md`](_arquivo/benchmark-multiagente/METODO_ORQUESTRACAO.md). Cada afirmação usada aqui foi
conferida no `caminho:linha` citado.

| Frente | Quem | Custo |
|---|---|---|
| G1. Como o conteúdo é criado hoje (docs e `LOG_EXECUCAO.md`) | Gemini 4 Neon `medium` (agy) | 37 s, 39 k tokens (cota do Google) |
| G2. O contrato técnico de um OVA (parser, rastreio, quiz) | Gemini 4 Neon `medium` (agy) | 60 s, 49 k tokens (cota do Google) |
| G3. A camada de LLM reaproveitável | Gemini 4 Hydrogen `medium` (agy) | 27 s, 43 k tokens (cota do Google) |
| C1. Papéis, escopo do professor, rotas de escrita, UI, jobs, testes | Claude `explorador` | 103 k tokens |
| C2. Estado da arte, MSEP/SENAI, riscos (pesquisa na web) | Claude `general-purpose` | 132 k tokens |
| Arquitetura, decisões e este documento | Claude Opus (orquestrador) | — |
| REV. Segunda opinião sobre o plano contra o código | Gemini 4 Carbon `high` (agy) | 277 s, 82 k tokens (cota do Google). 16 achados: 15 aceitos, 1 descartado (§12) |

---

## 1. Onde estamos (diagnóstico)

| Fato | Evidência | Consequência para a geração |
|---|---|---|
| **Todo conteúdo entra por SQL.** Não há rota que crie ou edite OVA, questão, recurso, competência ou matéria. | `COMO_ADICIONAR_CONTEUDO.md:4-5`; `ARQUITETURA_EDUBOT.md:707`; nenhum POST de conteúdo nas rotas | A geração cria a **primeira** rota de escrita de conteúdo. Ela precisa de autorização e auditoria novas. |
| O OVA é um **HTML estático** em `Front-End/files/html/ovas/<link>`, servido pelo Apache. O leitor nativo o baixa e o converte num modelo estruturado (`OvaContent`: seções → blocos `paragraph`/`image`/`carousel`/`accordion`). | `services/ovaContent.ts:17-41,106-139` | O formato-alvo **já existe**: é o `OvaContent`. A IA deve gerar esse JSON, e não HTML. |
| O parser descarta listas, tabelas, código e subtítulos, e reescreve toda imagem para `/imagens/<arquivo>`. | `ovaContent.ts:46-51,85-104` | HTML gerado perderia conteúdo em silêncio. Mais um motivo para gerar JSON. |
| O rastreio por seção usa o `id` da `<section>` como chave única `(aluno, OVA, seção)`, truncado em 120 caracteres, com no máximo 60 seções por lote. | `useSectionTracking.ts:120`; `progressRoute.py:266,297`; `migration_020` | Os ids de seção gerados precisam ser **estáveis** (slug fixo, que não muda ao editar). |
| O quiz é liberado pelo backend quando a leitura passa de `ovas.quiz_gate_perc` (padrão 70). | `services/quiz.py:105-120` | O OVA gerado herda o gate sem mudanças. |
| Questão = enunciado + `{"alternatives": [...]}` + letra do gabarito + `competency_id` + `difficulty` 1–3. O EN mantém a **mesma ordem** das alternativas. | `models/questions.py:9-28`; `quiz.py:11-24` | O gerador emite exatamente esse formato. O EN é traduzido alternativa por alternativa, na mesma ordem. |
| Invariante de cobertura: **≥ 3 questões e ≥ 2 formatos por competência**. Hoje três competências reprovam, e o serviço só reporta: "produzir as questões que faltam é trabalho editorial". | `services/coverage.py:1-26`; `ARQUITETURA_EDUBOT.md:717-725` | A geração **fecha essa lacuna**: ela é o trabalho editorial que faltava. |
| Decisão registrada: na OVA personalizada, o agente é "**curador do acervo, nunca autor**". | `ARQUITETURA_EDUBOT.md:472-475` | Essa regra **continua valendo para o aluno**. A autoria por IA é nova e fica **só com o professor, sempre com revisão humana**. Registrar no `LOG_EXECUCAO.md`. |
| Papéis: `students.role` ∈ `aluno`/`tutor`/`admin`. O "coordenador" do demo é `admin` com `demo_kind='coordenador'`. O escopo do professor é **um curso** (`g.student.course_id`), e a matéria liga ao curso por `offerings`. | `models/students.py:20-22`; `services/demo.py:48`; `tutorRoute.py:64-65`; `models/offerings.py:11-17` | Regra de autorização: `is_staff` **e** matéria ofertada no curso do professor. |
| O aluno recebe os OVAs por `/student/me` (`student_context.py:271-290`) e por `GET /ova/course/<id>` (`ovaRoute.py:28-45`), **sem filtro de estado**. | idem | Rascunho **não pode** virar linha em `ovas`. Ele mora numa tabela própria até ser publicado. |
| LLM: `llm.messages_create(system, messages, tools, max_tokens, model)`. Tem tool-use, mas não tem `tool_choice`, JSON mode nem retry. O timeout é fixo em 45 s (Azure/OpenAI) e o teto padrão é de 2048 tokens. Há circuit breaker. | `agent/llm.py:65,213-216,301-340` | Gerar **em várias chamadas pequenas** (uma por etapa ou seção). Acrescentar `tool_choice` e timeout opcionais. |
| Auditoria e orçamento: `record_decision` grava em `agent_decisions`, e `budget_exceeded()` usa um teto diário de US$ 1,00 **compartilhado** com o agente do aluno. `spent_today_usd()` soma **todas** as decisões não-mock, sem filtrar por `trigger_type`. | `services/decisions.py:30,45-94` (soma em `:72-85`) | A autoria precisa de um **orçamento próprio**, e `spent_today_usd`/`budget_exceeded` precisam de um filtro por `trigger_type`. Sem isso, um professor gerando OVAs desliga a IA dos alunos naquele dia. |
| O **circuit breaker** de `llm.py` é global ao processo: 3 falhas seguidas fazem `is_real()` devolver `False` por 10 min. | `agent/llm.py:32-61,254-258,319-338` | Um timeout numa geração pesada não pode derrubar o Tutor IA dos alunos. A autoria precisa de um **breaker próprio**. |
| `ovas.num_interactions` é obrigatório; `link` é usado pelo leitor (`OvaReader.tsx:218`) e exposto pela API pública `/api/v1` (`publicApiRoute.py:177`). | `models/ovas.py:16` | A publicação preenche `num_interactions` (= número de seções) e `link=''`, e a API pública ganha `content_source`. |
| Jobs: só há o APScheduler, em processo e sem tabela de status. A OVA personalizada é gerada dentro da requisição. | `services/scheduler.py:46-66`; `personalizedOvaRoute.py:70` | Não existe infraestrutura de fila. A geração por etapas, conduzida pelo front, dispensa uma (§3.4). |
| Uploads: o único é o de certificado, que nem grava o arquivo. | `certificateRoute.py:86-110` | No MVP, o material de apoio entra como **texto colado**. Upload de PDF/DOCX fica para a Fase 5. |
| Mock: `get_client()` falha no modo mock, e cada fluxo tem o próprio mock (`personalized.py:132`, `tutor.py:124`). | `llm.py:295-297` | O gerador precisa de um **mock determinístico** que produza um OVA válido, para a demo e para os testes. |

---

## 2. A proposta em uma frase

**Rascunho → esboço aprovado → conteúdo por seção → questões → checagens → revisão do professor → publicar.**
A IA gera o **JSON do `OvaContent`** e as questões no formato do banco, ancorada no plano de aula e no material
do professor. Tudo fica num **rascunho** fora das tabelas vivas. A publicação cria, numa transação, as linhas de
`ovas`, `competencies` e `questions` e o conteúdo em `ova_content`. O leitor nativo passa a ler esse conteúdo do
banco quando ele existe e continua lendo o HTML dos OVAs antigos.

```
Professor ──► [1. Plano de aula] ──► [2. Esboço] ──► professor aprova/edita
                 formulário             IA: título, competências,
                 + material colado      seções com objetivo e nível de Bloom
                                                 │
                                                 ▼
              [3. Conteúdo por seção]  ◄── 1 chamada por seção (cabe em 45 s / 2 k tokens)
              [4. Questões por competência] ◄── 3 a 5 por competência, dificuldade 1/2/3
              [5. Checagens] determinísticas + "resolver sem gabarito" (juiz)
              [6. Tradução EN] (mesma ordem de alternativas)
                                                 │
                                                 ▼
              [7. Revisão] editor por seção · regenerar trecho · aceitar/rejeitar questão
                                                 │  Publicar (transação)
                                                 ▼
       ovas + ova_content + competencies (novas) + questions  ──► aluno vê na matéria
```

---

## 3. Decisões de arquitetura (com o porquê)

### 3.1 Gerar JSON estruturado, não HTML

O `OvaContent` (`ovaContent.ts:17-41`) já é o modelo que o leitor renderiza. Gerando esse modelo:
- não há parser frágil no caminho (`.carrousel` com dois "r", listas perdidas, imagens reescritas);
- não há XSS: o texto é texto, e nenhum HTML gerado chega ao navegador;
- não é preciso gravar arquivo no volume do Apache nem refazer build para publicar;
- o JSON é **validável no backend** (ids estáveis, ≤ 60 seções, PT/EN pareados);
- o texto para o Tutor IA (`ovaContextText`) sai direto do JSON.

**Blocos novos** (opcionais; o leitor antigo ignora `kind` desconhecido): `list` (itens), `callout`
(destaque: "atenção", "exemplo", "dica"), `code` (trecho de código, sem execução) e `formula` (texto LaTeX,
renderizado depois). Listas e exemplos são o que mais falta num OVA técnico, e o parser de HTML de hoje os perde.

### 3.2 Rascunho fora das tabelas vivas

O rascunho fica em `ova_draft`, com o pacote inteiro em JSON: plano, esboço, seções, questões, competências
propostas, avisos das checagens e estado de cada etapa. **Nada** aparece para o aluno antes de publicar, e
nenhuma consulta existente (`student_context`, `ovaRoute`, `coverage`, gamificação) precisa de filtro novo.
A publicação é **uma transação**: ou cria tudo, ou não cria nada.

### 3.3 Conteúdo publicado no banco, com versão

`ova_content (ova_id, lang, version, content_json, created_by, created_at)`. O leitor pede
`GET /ova/<id>/content?lang=en` (com `@require_auth`; o `ovaRoute.py` de hoje não exige token). Se houver
versão EN, ela vem; se não, vem a PT. A escolha da fonte é **explícita**: com `content_source === 'db'`, o front
só usa o banco e mostra um erro se ele falhar; **nunca** cai no HTML (com `link=''`, ele buscaria o diretório
base e receberia 200). Só OVAs com `content_source` nulo ou `'html'` usam o `link`, como hoje.
`fetchOvaContent` passa a receber `ova_id` e `content_source`, além do `link`. Editar depois de publicar cria uma versão nova e
**preserva os ids das seções**. Isso resolve, para os OVAs novos, a pendência "seções renomeadas"
(`LOG_EXECUCAO.md:2071`).

### 3.4 Geração por etapas, conduzida pelo front (sem fila no MVP)

Cada etapa é **uma requisição curta**, com uma ou poucas chamadas à LLM, e cabe nos 45 s:
`POST /authoring/drafts/<id>/outline`, `.../sections/<sid>/generate`, `.../questions/generate`,
`.../translate`. O front chama as etapas em sequência e mostra o progresso seção a seção. Isso traz:
- **zero infraestrutura nova** (sem worker, sem tabela de jobs, sem polling);
- **"regenerar esta seção"** de graça, porque é a mesma rota;
- **retomada** se o professor fechar a aba, já que o rascunho guarda o estado de cada etapa;
- custo controlado, porque cada etapa confere o orçamento antes de chamar a LLM.

Fila assíncrona (tabela `ova_generation_job` mais um worker) só entra se a geração em lote, como "gerar o
semestre inteiro", virar requisito. Fica na Fase 5.

### 3.5 Saída estruturada por tool-use forçado

Cada etapa declara uma ferramenta com `input_schema` (por exemplo `registrar_secao`) e força o seu uso
(`tool_choice`). O backend valida o JSON com um validador próprio. Se ele for inválido, há **uma** nova
tentativa, com o erro exato no prompt. Se falhar de novo, a etapa volta com o erro e o professor pode tentar
outra vez.

Mudanças em `llm.py`, todas opcionais e sem quebrar os chamadores atuais:
- `tool_choice=` **traduzido por provider**: o formato da Anthropic e o do OpenAI/Azure são diferentes.
- `stop_reason="tool_use"` derivado da presença de `tool_calls`. Hoje o Azure devolve `finish_reason="stop"`
  e vira `end_turn` (`llm.py:229-243`).
- `finish_reason == "length"` tratado como **truncamento**, ou seja, erro. Hoje o `json.loads` falha em
  silêncio e o `input` vira string.
- O chamador confere `isinstance(input, dict)`.
- `timeout=` repassado também ao SDK da Anthropic e do Bedrock, além do `urlopen`.
- `max_tokens` por chamada (a autoria usa ~4 k por seção). No Azure há um piso de 2048 (`llm.py:198`).
- `breaker=` com nome, para a autoria ter **circuit breaker próprio** (§1).

**Escolha de modelo:** o parâmetro `model=` não serve para trocar de modelo entre providers. No Azure,
`model_id()` troca qualquer `claude-*` pelo deployment único; no Bedrock, prefixa `anthropic.`
(`llm.py:261-274`). Por isso os modelos da autoria vêm de variáveis próprias:
`EDUBOT_AUTHORING_MODEL_STRONG` (esboço, seção, juiz) e `EDUBOT_AUTHORING_MODEL_FAST` (tradução).

### 3.6 Ancoragem no material do professor

O prompt de cada seção leva: o objetivo da seção, o nível de Bloom, os assuntos do plano e **os trechos mais
relevantes do material colado pelo professor** (recuperação por palavras-chave, no mesmo padrão do
`tutor.py:36-44,193-212`, com teto de caracteres). Instrução fixa: "use o material como fonte principal; o que
não estiver nele, marque como `[conferir]`". A busca roda sobre o `source_text` **inteiro**, e o teto de caracteres se aplica só aos trechos
recuperados que vão ao prompt. Não copie o `tutor.py` aqui: ele trunca o contexto **antes** de buscar
(`tutor.py:191-192`) e jogaria fora o fim de um material longo. Cada bloco gerado leva no rascunho o campo
`source` com o trecho
do material que o apoia, ou `null`. A UI mostra a origem ao passar o mouse e destaca os blocos "sem fonte",
como fazem o NotebookLM e o Coursebox (§11). O material é tratado como **dado, nunca como instrução** (defesa
contra prompt injection num PDF colado). Mais contexto melhora a correção, mas não a aderência ao que foi
ensinado: o modelo "extrapola". Por isso o prompt leva só os trechos recuperados, e não o material inteiro.

### 3.7 Competências: casar antes de criar

O esboço propõe, para cada assunto, uma competência **existente** da matéria (com o id) ou uma **nova**
(descrição no infinitivo, no padrão "Calcular…", "Identificar…"). O professor confirma no passo do esboço. As
competências novas só são criadas na publicação. Isso evita duplicar competências, o que espalharia o BKT
por várias linhas.

### 3.8 Questões que respeitam o sistema

- **3 a 5 questões por competência** (o mínimo de cobertura é 3), com **pelo menos 2 de dificuldade ≤ 2 e 1
  de dificuldade 3**. Isso alimenta o pool adaptativo sem travar o modo desafio (`403 challenge_locked`) e
  sem pôr questão difícil para o iniciante (`quiz.py:30-102`).
- A ferramenta pede `{correta, distratores[3]}` **sem prefixos**; o backend limpa qualquer `^[a-dA-D][).:-]`.
  Distratores vêm de erros comuns, sem "todas/nenhuma das anteriores".
- A posição da correta é **sorteada no backend uma única vez**, na geração, **antes** de escrever a
  justificativa e de rodar o juiz. Assim as letras citadas batem. Ela nunca é sorteada de novo depois de uma
  edição (a LLM tende a pôr a correta na "b" ou na "c"). O `answer` é sempre uma letra de `a` a `d`.
- No banco, as alternativas ficam como `{"alternatives": [...]}`, que é o formato que `quiz.py:19-24` e
  `questionRoute.py` esperam. No rascunho também, para não haver conversão.
- Cada questão leva uma `justificativa` (por que a correta é correta), que fica só no rascunho, para o
  professor revisar. Ela pode virar, numa fase futura, o feedback ao aluno.
- **Regras determinísticas primeiro:** numa rubrica de 19 falhas de redação de itens, regras detectaram 91%
  das falhas e o GPT-4, 79% (§11). As regras: alternativas de tamanho parecido; a correta não repete palavras
  do enunciado que as outras não repetem; sem negação dupla; sem alternativas duplicadas; enunciado que se
  responde sem olhar as alternativas.
- **Juiz de gabarito:** outra chamada resolve a questão **sem ver o gabarito**. Se a resposta divergir, a
  questão é marcada "⚠ conferir". Juízes LLM são inconsistentes item a item, então o juiz **sinaliza e nunca
  aprova**: a decisão final é sempre do professor.

### 3.9 Imagens e mídia

No MVP, **sem imagens geradas por IA.** Num OVA técnico, uma imagem inventada é arriscada (diagrama errado com
cara de certo) e cria dúvida de direitos. O gerador propõe **marcadores** ("sugestão de imagem: diagrama do
circuito RC com legenda X") que o professor troca por uma imagem do acervo ou por um link. Vídeos e podcasts:
o gerador sugere **termos de busca**, nunca URL, porque a LLM inventa links. O professor cola o link, e ele
vira um `resources` com `competency_id`, que alimenta o reforço.

### 3.10 Recursos na publicação (o segundo formato da cobertura)

Questões sozinhas não cumprem o invariante de cobertura, que pede ≥ 2 **formatos** de `resources` por
competência (`coverage.py:45-50`). Sem eles, o reforço fica sem material no primeiro erro do aluno. Por isso a
publicação cria, na mesma transação:
- um `resources` tipo `texto` por competência, com `competency_id`, apontando para a(s) seção(ões) do OVA
  daquela competência;
- um `resources` por link de mídia colado pelo professor (vídeo, podcast), com tipo, `media_type` e
  `competency_id`. O pacote do rascunho guarda os links em `media_suggestions[].url`.

Na L1, conferir como o reforço renderiza um recurso `texto` sem URL externa. Se precisar de URL, usar um deep
link para a seção.

### 3.11 Pré-visualização sem efeitos colaterais

O `OvaReader`, ao montar, busca o HTML e os recursos, liga o rastreio de seção e de scroll e dispara
`registerInteraction` e `track("opened")` (`OvaReader.tsx:121,214-260`). Num rascunho, isso falharia (não há
`ova_id`) e contaminaria a telemetria. O leitor ganha um modo `preview`: recebe o `OvaContent` em memória e
desliga fetch, rastreio, eventos, quiz e gamificação.

### 3.12 Mock determinístico

`EDUBOT_LLM_PROVIDER=mock` gera um OVA **válido e reconhecível como de exemplo**. Os assuntos do plano viram
seções; os parágrafos saem de template com o nome do assunto; as questões, de template, com gabarito
conhecido. A demo funciona sem custo, e os testes cobrem o pipeline inteiro: validação, publicação, leitura,
rastreio e quiz.

---

## 4. Modelo de dados (Fase 1–2)

Uma migration: `Database/sql/migration_027_ova_authoring.sql`, idempotente, no padrão das anteriores.

```sql
-- Conteúdo estruturado de um OVA publicado (substitui o HTML para OVAs gerados)
CREATE TABLE IF NOT EXISTS ova_content (
  ova_content_id INT PRIMARY KEY AUTO_INCREMENT,
  ova_id         INT NOT NULL,
  lang           VARCHAR(5) NOT NULL DEFAULT 'pt',     -- 'pt' | 'en'
  version        INT NOT NULL DEFAULT 1,
  content_json   JSON NOT NULL,                        -- OvaContent validado
  created_by     INT NULL,                             -- students.student_id do professor
  created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ova_lang_version (ova_id, lang, version),
  FOREIGN KEY (ova_id) REFERENCES ovas(ova_id) ON DELETE CASCADE ON UPDATE CASCADE
);

-- Rascunho de geração (nunca visível ao aluno)
CREATE TABLE IF NOT EXISTS ova_draft (
  draft_id       INT PRIMARY KEY AUTO_INCREMENT,
  author_id      INT NOT NULL,                         -- professor (do token)
  course_id      INT NOT NULL,                         -- escopo validado no servidor
  subject_id     INT NOT NULL,
  status         VARCHAR(20) NOT NULL DEFAULT 'rascunho', -- rascunho | publicado | descartado
  lesson_date    DATE NULL,                            -- "segunda-feira"
  plan_json      JSON NOT NULL,                        -- formulário do plano de aula
  source_text    MEDIUMTEXT NULL,                      -- material colado (dado, não instrução)
  package_json   JSON NULL,                            -- esboço, seções, questões, avisos, estado das etapas
  published_ova_id INT NULL,
  created_at     DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (subject_id) REFERENCES course_subjects(subject_id) ON DELETE CASCADE
);

-- Origem e autoria do OVA (opcionais; OVAs antigos ficam NULL = 'html')
ALTER TABLE ova_draft ADD UNIQUE KEY uq_draft_published (published_ova_id);
ALTER TABLE ovas ADD COLUMN content_source VARCHAR(10) NULL;   -- 'html' | 'db'
ALTER TABLE ovas ADD COLUMN created_by INT NULL;
ALTER TABLE ovas ADD COLUMN position INT NULL;                 -- ordem do módulo na matéria
```

(Cada `ALTER` vai dentro do bloco `information_schema` + `PREPARE`, como em `migration_004_quiz_gate.sql`.
A tabela de matérias se chama `course_subjects`, conforme o `Meta` de `models/subjects.py`. `position` só tem
efeito se as listagens passarem a ordenar por `(position, ova_id)`: hoje `student_context.py:290` ordena só por
`ova_id`. Essa mudança entra na L1.)

**Pacote do rascunho** (`package_json`), em resumo:

```json
{
  "outline": { "title": "...", "title_en": null, "intro": "...",
               "competencies": [{"ref": "c1", "existing_id": 4}, {"ref": "c2", "new": "Calcular ..."}],
               "sections": [{"id": "limites-laterais", "heading": "...", "goal": "...",
                             "bloom": "aplicar", "competency_ref": "c1", "status": "pendente"}] },
  "sections": { "limites-laterais": { "blocks": [ {"kind": "paragraph", "text": "..."},
                                                  {"kind": "list", "items": ["..."]} ],
                                      "warnings": ["[conferir] ..."], "generated_at": "..." } },
  "questions": [ { "competency_ref": "c1", "statement": "...", "alternatives": ["..","..","..",".."],
                   "answer": "c", "difficulty": 2, "rationale": "...",
                   "judge": {"agrees": true}, "accepted": true } ],
  "media_suggestions": [ {"section_id": "...", "kind": "video", "search": "..."} ],
  "quiz_gate_perc": 70,
  "en": { "status": "pendente | pronto | desatualizado",
          "title": "...", "intro": "...", "competencies": {"c2": "Calculate ..."},
          "sections": { "limites-laterais": { "heading": "...", "blocks": [] } },
          "questions": { "0": { "statement": "...", "alternatives": {"a": "..", "b": "..", "c": "..", "d": ".."} } } }
}
```

- `quiz_gate_perc`: `null` usa o padrão 70; `0` desliga o gate. São coisas diferentes, e nunca
  `gate or 70`.
- **EN chaveado por letra:** a tradução devolve as alternativas com as chaves `a` a `d`, e o validador exige
  as 4 chaves. A ordem do PT é preservada por construção, e o `answer` continua valendo.
- **EN invalidado por edição:** qualquer `PUT` em seção, questão ou esboço depois da tradução marca
  `en.status='desatualizado'`. O checklist de publicação pede para traduzir de novo ou publicar só em PT.
  O EN inclui `competency_description_en` das competências novas.

---

## 5. API (contrato; todos os campos novos são opcionais para as telas antigas)

| Rota | Quem | O que faz |
|---|---|---|
| `GET /ova/<id>/content?lang=` | aluno/staff | `OvaContent` publicado (EN com queda para PT). **404 = use o HTML**. |
| `GET /ova/course/<id>` e `/student/me` | — | ganham o campo opcional `content_source` em cada OVA |
| `POST /authoring/drafts` | staff | cria o rascunho a partir do plano; valida `subject_id ∈ offerings(course do professor)` |
| `GET /authoring/drafts` · `GET /authoring/drafts/<id>` | staff (autor ou admin) | lista e abre |
| `POST /authoring/drafts/<id>/outline` | staff | gera ou regenera o esboço |
| `PUT /authoring/drafts/<id>/outline` | staff | professor edita e aprova o esboço |
| `POST /authoring/drafts/<id>/sections/<sid>/generate` | staff | gera ou regenera uma seção |
| `PUT /authoring/drafts/<id>/sections/<sid>` | staff | professor edita uma seção |
| `POST /authoring/drafts/<id>/questions/generate` | staff | gera as questões por competência e roda o juiz |
| `PUT /authoring/drafts/<id>/questions` | staff | aceita, edita ou rejeita questões |
| `POST /authoring/drafts/<id>/translate` | staff | gera o EN (título, seções, questões na mesma ordem) |
| `POST /authoring/drafts/<id>/publish` | staff | valida tudo e publica em transação; devolve `ova_id` |
| `DELETE /authoring/drafts/<id>` | staff | descarta (soft: `status='descartado'`) |

**Regras de segurança** (as mesmas do resto do backend):
- o autor vem do **token**. Para o tutor, o `course_id` vem do token, nunca do payload. O admin ou
  coordenador pode não ter curso: ele escolhe o curso explicitamente, e o servidor valida;
- quando a matéria é ofertada em mais de um curso (`offerings`), a tela avisa que o OVA aparece em todos eles,
  porque o OVA liga à matéria, não ao curso;
- `existing_id` de competência precisa pertencer a `draft.subject_id`;
- **publicação idempotente:** `UPDATE ova_draft SET status='publicado' WHERE draft_id=? AND
  status='rascunho'` dentro da transação. Se nenhuma linha mudar, a requisição é um duplo clique e devolve o
  `ova_id` já publicado. Questões com `accepted=false` saem **antes** da checagem de cobertura e do insert;
- a matéria precisa estar ofertada no curso do professor;
- só o autor (ou um admin) mexe no rascunho;
- rate limit por professor nas rotas que chamam a LLM;
- **orçamento próprio** (`EDUBOT_AUTHORING_DAILY_BUDGET_USD`), conferido antes de cada chamada. Quando
  estoura, a etapa responde `429` com mensagem clara, e a IA dos alunos não é afetada;
- cada chamada grava em `agent_decisions` (`trigger_type='authoring'`, com tokens e latência). O
  `input_digest` leva só o id do rascunho e a etapa, **sem dados de aluno** (a autoria nunca lê dados de
  aluno);
- validação do conteúdo antes de gravar: tamanho de cada bloco, ≤ 30 seções, ids `^[a-z0-9-]{1,80}$` e
  únicos, só os `kind` conhecidos, e nada de HTML (`<` e `>` escapados na renderização, que já é feita por
  `textContent` ou JSX).

---

## 6. A tela do professor (Fase 3)

Nova view `#/criar-ova` (e `#/criar-ova/<draft>`), no menu do staff (`Sidebar.tsx:46,49`), registrada em
`App.tsx:54` e `renderView`. Também há um botão **"Criar OVA com IA"** no topo da página de cada matéria, para o
staff. É um assistente em 4 passos:

1. **Plano da aula**, no formato da unidade curricular da MSEP (§11):
   - matéria (só as do curso do professor), data e carga horária da aula, título;
   - objetivo geral;
   - **capacidades** técnicas/básicas (viram as competências do BKT) e socioemocionais (só contexto);
   - **conhecimentos**, ou seja, os assuntos da aula, um por linha;
   - **estratégia de aprendizagem** (situação-problema, estudo de caso, projeto integrador, pesquisa
     aplicada), que molda o tom das seções e uma seção final de desafio;
   - critérios de avaliação, que guiam as questões;
   - instruções extras ("foque em exemplos de chão de fábrica");
   - **material de apoio**: texto colado no MVP, upload na Fase 5.

   Os campos opcionais podem ficar em branco. Um professor com pressa preenche só a matéria e os assuntos.
2. **Esboço.** A lista de seções, com objetivo, nível de Bloom e competência (existente ou nova). O professor
   arrasta, renomeia, apaga e acrescenta. Botões: "Regenerar esboço" e "Aprovar e gerar conteúdo".
3. **Conteúdo e questões.** As seções vão aparecendo conforme ficam prontas, cada uma com **Editar**,
   **Regenerar** e os avisos "[conferir]". Abaixo vêm as questões por competência, com o selo do juiz
   (✔ confere / ⚠ conferir) e botões de aceitar, editar e rejeitar. Ao lado, as sugestões de mídia, com campo
   para colar o link.
4. **Revisar e publicar.** Uma **pré-visualização no próprio `OvaReader`**, como o aluno vai ver; um checklist
   de pendências (cobertura ≥ 3 questões por competência, nenhum "⚠" sem decisão, EN gerado ou não); o gate
   do quiz (70 por padrão) e o botão **Publicar**.

Acessibilidade: os passos usam `aria-current="step"`, o progresso da geração é anunciado por `aria-live`
("Seção 3 de 6 pronta"), e os selos nunca dependem só da cor (ícone e texto).

---

## 7. Qualidade (o que torna isso confiável)

| Camada | O que confere | Onde |
|---|---|---|
| Esquema | JSON válido, campos obrigatórios, tipos, ids, tamanhos | validador no backend, em cada etapa |
| Regras pedagógicas | ≥ 3 questões por competência, mistura de dificuldade, 4 alternativas distintas e de tamanho parecido, gabarito sorteado, sem "todas as anteriores", seção com objetivo e nível de Bloom | validador, antes de publicar |
| Acessibilidade | toda imagem com texto alternativo (WCAG 1.1.1), frases curtas, termo técnico explicado na primeira vez | validador (alt) + prompt + checklist |
| Ancoragem | trecho sem apoio no material marcado `[conferir]`; o professor vê | prompt e UI |
| Juiz de gabarito | outra chamada resolve a questão sem o gabarito; se divergir → ⚠ | etapa de questões |
| Revisão humana | nada é publicado sem o professor apertar Publicar | fluxo |
| Depois de publicar | questão com acerto anômalo (quase 0% ou quase 100%) ou com alternativa nunca escolhida vira alerta no painel do professor | Fase 4, com os dados de `answers` |

**Métricas do recurso** (Fase 4): tempo do plano até a publicação; % de texto editado pelo professor por seção;
% de questões rejeitadas e % marcadas pelo juiz; custo e tokens por OVA (`agent_decisions`); cobertura antes e
depois.

---

## 8. Plano de execução

**Legenda:** 🤖 Claude (Opus decide e integra; Sonnet implementa lógica sensível) · ♊ Gemini (Carbon `high`
para lotes mecânicos em worktree própria; Neon para rascunhos e varreduras) · 👤 Victor.
**Esforço:** P (até meio dia) · M (1–2 dias) · G (3+ dias).

### Andamento (10/12/2026, branch `feat/geracao-ova-ia`)

| Fase | Estado |
|---|---|
| 0 — Contratos | ✅ `docs/geracao-ova/CONTRATO.md`, `services/ova_schema.py`, esqueleto do gerador |
| 1 — OVA lido do banco | ✅ L1, L1b (Sonnet) e L2 (Gemini Carbon): `migration_027`, `ova_content`, `GET /ova/<id>/content`, leitor com blocos novos e pré-visualização |
| 2 — Gerador | ✅ L3–L5 (Sonnet): `llm.py` (`tool_choice`, `timeout`, breaker por nome), `authoring.py` (mock determinístico + LLM real), `content_search.py` (YouTube/Wikipedia/Crossref), rotas `/authoring/*`, orçamento separado. Teste de ponta a ponta em mock |
| 3 — Tela do professor | ✅ L7–L8 (Gemini Carbon): `#/criar-ova` em 4 passos, validada no navegador em mock (plano → publicado) |
| 3 — QA Playwright (L10) | ⏳ falta o script automatizado; o fluxo foi testado à mão no navegador |
| 4 e 5 | ⏳ não iniciadas |
| **Pendente antes de produção** | rodar com a **LLM real** (Bedrock) e medir custo/tempo por OVA; aplicar `migration_027` no MySQL; `EDUBOT_YOUTUBE_API_KEY` para vídeos |

### Fase 0 — Decisões e contratos (P)

| # | Tarefa | Quem |
|---|---|---|
| 0.1 | Responder as decisões da §9 | 👤 |
| 0.2 | Fixar o contrato: tipos `OvaContent` com os blocos novos (TS) e o validador correspondente (Python), mais o pacote do rascunho e a tabela de rotas da §5. Commit só de contrato e testes vazios | 🤖 Opus |
| 0.3 | Registrar no `LOG_EXECUCAO.md` a decisão "autoria por IA só para o professor, com revisão humana; o agente do aluno continua curador" | 🤖 |

### Fase 1 — OVA lido do banco, ainda sem IA (M)

Prova que um OVA que nasce como JSON funciona de ponta a ponta, antes de pôr a LLM no meio.

| Lote | Conteúdo | Tipo | Quem |
|---|---|---|---|
| L1 | `migration_027`, modelos `OvaContent` e `OvaDraft`, colunas novas em `ovas`, `conftest.ALL_MODELS`; `GET /ova/<id>/content`; `services/ova_content.py` (validar, publicar em transação); script `tools/publicar_ova_json.py` para publicar um JSON escrito à mão | sensível (migration, transação) | 🤖 `implementador` Sonnet |
| L1b | `content_source` (e `ova_name_en` onde falta) em `student_context.py`, `ovaRoute.py` e `publicApiRoute.py`; ordenação por `(position, ova_id)`; filtro por `trigger_type` em `decisions.spent_today_usd`/`budget_exceeded` | sensível (contrato da API e orçamento) | 🤖 Sonnet, junto com a L1 |
| L2 | Front: escolha explícita da fonte (`content_source === 'db'` → só o banco; nunca o HTML); o `OvaReader` renderiza `list`, `callout`, `code` e `formula`; `readSection` (TTS) lê também `list` e `callout`; `ovaContextText` cobre os blocos novos e mantém os cabeçalhos `## <seção>` que o `_parse_context` do tutor espera; modo `preview` (§3.11) | mecânico | ♊ Carbon `high`, worktree |

**Pronto quando:** um OVA publicado só por JSON aparece na matéria, o rastreio grava as seções com os ids do
JSON, o quiz é liberado aos 70% e o Tutor IA responde com base nele, **em PT e EN**. Os 4 OVAs HTML continuam
idênticos. Testes: pytest novo (publicar, ler, 404 → HTML, escopo do professor) e `tsc` limpo.

### Fase 2 — O gerador (G)

| Lote | Conteúdo | Tipo | Quem |
|---|---|---|---|
| L3 | `llm.py`: `tool_choice=`, `timeout=` e `max_tokens` por chamada (opcionais, sem mudar os chamadores atuais) | sensível (núcleo da IA) | 🤖 Sonnet + 2ª opinião ♊ |
| L4 | `agent/authoring.py`: prompts e ferramentas por etapa (esboço, seção, questões, juiz, tradução), recuperação de trechos do material, validação com 1 nova tentativa, sorteio do gabarito, **mock determinístico**, orçamento próprio e `record_decision` | sensível | 🤖 Sonnet |
| L5 | `api/routes/authoringRoute.py`: as rotas da §5, com autorização, escopo, rate limit e publicação em transação | sensível (autorização) | 🤖 Sonnet |
| L6 | Rascunho dos testes: casos de pytest no estilo do `conftest.py` (escopo, matéria de outro curso → 403, rascunho invisível ao aluno, publicação atômica, cobertura, orçamento estourado → 429, mock gera um OVA válido) | rascunho | ♊ Neon → 🤖 roda e filtra |

**Pronto quando:** em modo mock, o fluxo plano → esboço → seções → questões → EN → publicar cria um OVA
válido por API, e o aluno o vê e faz o quiz. Com o provider real, um OVA de 4 a 6 seções sai em menos de 3
minutos, com custo registrado em `agent_decisions`. Revisão: ♊ Carbon no diff inteiro, depois o revisor Opus só
em `authoring.py`, `authoringRoute.py` e `llm.py`.

### Fase 3 — A tela do professor (G)

| Lote | Conteúdo | Tipo | Quem |
|---|---|---|---|
| L7 | `api.ts` (cliente das rotas), view `#/criar-ova`, passos 1 e 2 (plano e esboço editável), item no menu, botão na página da matéria | mecânico com contrato fixo | ♊ Carbon `high`, worktree |
| L8 | Passos 3 e 4: geração seção a seção com progresso, editor por seção, questões com selo do juiz, pré-visualização no `OvaReader`, checklist e Publicar | mecânico, com revisão cuidadosa do estado | ♊ Carbon `high` → 🤖 revisa |
| L9 | i18n PT/EN de todas as strings novas (glossário do `PLANO_EXECUCAO_6.md` D.1) e `aria-*` | mecânico | ♊ Neon |
| L10 | QA com Playwright: o professor RA 2 cria e publica; o aluno RA 1 lê, o gate libera, o quiz corrige; troca para EN | QA | ♊ escreve o script → 🤖 roda |

### Fase 4 — Qualidade, inglês e medição (M)

- Painel "Saúde das questões" (acerto anômalo, distrator nunca escolhido) no painel do professor. 🤖
- Métricas do recurso (§7) no painel do gestor. ♊ + 🤖
- Cobertura: botão "gerar questões que faltam" para competências abaixo do mínimo, que reaproveita a etapa de
  questões do gerador. Isso fecha a lacuna das competências 7–9. 🤖
- Termo de responsabilidade no passo 1 ("tenho direito de usar este material") e aviso de IA no OVA
  publicado ("conteúdo gerado com IA e revisado por <professor>"). 🤖 + 👤

### Fase 5 — Extensões (cada uma M, por prioridade)

1. **Upload de material** (PDF/DOCX → texto no servidor, sem guardar o arquivo além do necessário).
2. **Editar OVA publicado** (nova versão em `ova_content`, ids de seção preservados, aviso se uma seção já
   lida pelos alunos for apagada).
3. **Arquivar ou despublicar** um OVA: uma coluna `archived`, filtrada nas listagens e na contagem da
   conquista "todos os módulos" (`gamification.py:277-286`).
4. **Agenda de aulas:** `lesson_date` → o OVA só aparece para o aluno a partir da data (coluna
   `available_from`).
5. **Gerar a partir do plano de ensino inteiro** (semestre → N OVAs). Aqui entra a fila assíncrona (§3.4).
6. **Mídia:** busca assistida de vídeos (YouTube com chave da API) e imagens de banco aberto, com licença
   registrada.
7. **Reforço por seção:** em vez de um `texto` por competência (§3.10), um recurso por seção, com o
   rastreio de consumo de cada uma.

### Ordem e paralelismo

```
Fase 0 ─► L1 ─┬─► L3 ─► L4 ─► L5 ─┬─► L7 ─► L8 ─► L9 ─► L10 ─► Fase 4
              └─► L2 (♊, paralelo) └─► L6 (♊, paralelo)
```

- L1 e L2 rodam em paralelo depois do contrato (arquivos disjuntos: backend × front).
- L6 começa assim que as rotas da L5 estiverem fixadas no contrato.
- L7 pode começar com o backend em mock.

Custo estimado do plano Claude: ~4 lotes Sonnet (L1, L3–L5), a integração e a revisão do Opus. Os lotes
L2 e L6–L10 vão para a cota do Gemini, uns 6 lotes, o que cabe numa janela de 5 h em `high`.

---

## 9. Decisões que dependem de você 👤

> **Respondidas em 10/12/2026:**
> - D1: o professor publica direto;
> - D2: 1 aula = 1 OVA;
> - D3: modelo forte para o esboço e o conteúdo, e barato para a tradução;
> - D4: custo fora da prioridade por agora (teto da autoria com padrão alto, US$ 20/dia, separado do teto
>   dos alunos);
> - D5: **sem** aviso de IA por enquanto;
> - D6: checkbox de direito de uso, sim.
>
> **Mudança na §3.9:** a IA deve **buscar conteúdo real**, ou seja, vídeos, links externos e leituras, além
> de gerar resumo e questões. Ela não se limita a sugerir termos de busca. A busca usa APIs reais (YouTube Data
> API com chave, Wikipedia, Crossref), e a LLM só escolhe entre os resultados: **nunca inventa URL**.
> Detalhes em [`docs/geracao-ova/CONTRATO.md`](docs/geracao-ova/CONTRATO.md).


| # | Pergunta | Recomendação |
|---|---|---|
| D1 | Quem publica: o professor direto, ou o coordenador aprova? | **O professor publica direto** no MVP (ele é o revisor). Aprovação do coordenador como opção por curso na Fase 5. |
| D2 | 1 aula = 1 OVA? | **Sim.** Cada assunto da aula vira de 1 a 3 seções. Uma aula longa com assuntos sem relação entre si pode ser dividida no esboço. |
| D3 | Qual modelo na autoria? | O mesmo provider da plataforma, com um **modelo mais forte** para esboço, seção e juiz (o parâmetro `model=` já existe), e um mais barato para tradução. A decisão sai da medição da Fase 2. |
| D4 | Orçamento diário da autoria | Começar com um teto **separado** do teto dos alunos e ajustar depois de medir o custo real por OVA na Fase 2. |
| D5 | O OVA gerado avisa que foi feito com IA? | **Sim**, com uma linha discreta no rodapé, citando o professor revisor. |
| D6 | Material colado pode ter conteúdo protegido por direito autoral? | O professor declara que tem o direito de uso (checkbox). O texto fica no rascunho e não é publicado. |

---

## 10. Riscos

| Risco | Mitigação |
|---|---|
| Conteúdo errado com cara de certo (alucinação) | Ancoragem no material, marcas `[conferir]`, juiz de gabarito, revisão humana obrigatória, aviso de IA |
| Professor publica sem ler | Checklist de pendências que bloqueia com "⚠" não decidido; pré-visualização obrigatória |
| Prompt injection no material colado | Material só como dado, entre delimitadores; saída só por ferramenta com esquema; nenhuma ação além de preencher o rascunho |
| Custo fora de controle | Orçamento próprio, rate limit, geração por etapa (nada roda sem o professor pedir), mock como padrão |
| Rascunho vazando para o aluno | Rascunho em tabela separada; teste "aluno não vê rascunho" |
| Competências duplicadas espalhando o BKT | Casar com as existentes no esboço; o professor confirma |
| Ids de seção mudando e zerando o progresso | Ids fixados no esboço; edições preservam os ids; validador recusa duplicata |
| Timeout da LLM (45 s) | Uma seção por chamada; `timeout=` configurável; nova tentativa única |
| A autoria derrubar a IA dos alunos | Orçamento e circuit breaker próprios (§1, §3.5) |
| Gabarito dessincronizado entre PT e EN | Alternativas EN chaveadas por letra; o EN fica `desatualizado` a cada edição (§4) |
| Duplo clique em Publicar duplicar o OVA | Transição atômica `rascunho → publicado` e `UNIQUE (published_ova_id)` (§5) |
| Quebrar os OVAs atuais | `content_source` opcional; 404 em `/content` → HTML; teste de regressão dos 4 OVAs |

---

## 11. Referências externas (pesquisa da frente C2)

**O mercado converge para o mesmo fluxo:**
- **Canvas IgniteAI Agent**, liberado a todos os instrutores em 3/11/2025: monta módulos e páginas a partir de
  materiais existentes ([Instructure](https://www.instructure.com/resources/blog/more-time-teaching-less-time-tasking-igniteai-agent)).
- **Moodle**: a geração de curso vem de plugins (Course Creator AI, Dixeo)
  ([docs](https://docs.moodle.org/503/en/AI_tools), [plugin](https://moodle.org/plugins/local_coursegen)).
- **Google Classroom e NotebookLM**: quiz a partir de tema e objetivos, ancorado nas fontes, com citação
  ([Google](https://blog.google/products-and-platforms/products/education/classroom-ai-features/)).
- **Coursebox**: é o exemplo mais claro do **esboço primeiro**. Nada é escrito antes do *Generate*, e o
  refinamento é feito por chat ([manual](https://support.coursebox.ai/article/generation-of-course-content)).
- A Common Sense Media (ago/2025) classificou Gemini, Khanmigo, MagicSchool e Curipod como **risco moderado**:
  material com aparência profissional mas com erros, e **publicar sem revisar é fácil demais**
  ([relatório](https://www.commonsensemedia.org/ai-ratings/ai-teacher-assistants)). Isso justifica o
  checklist que bloqueia a publicação.

**Qualidade das questões de múltipla escolha geradas por LLM:**
- Revisão sistemática: todos os 8 estudos tiveram questões defeituosas
  ([BMC Med Educ 2024](https://pmc.ncbi.nlm.nih.gov/articles/pmid/38553693)).
- Prova com GPT-4: 0,5% das questões erradas e 15% precisando de revisão
  ([PMC10580534](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10580534/)).
- Em português: qualidade próxima da humana, mas com distratores fracos e problemas de clareza
  ([Leite et al. 2025](https://arxiv.org/abs/2506.15598)).
- Os distratores raramente imitam os erros reais dos alunos
  ([arXiv 2508.20217](https://arxiv.org/pdf/2508.20217v1)). Por isso a Fase 4 mede os distratores nunca
  escolhidos.
- Regras determinísticas detectam 91% das falhas de redação; o GPT-4, 79%
  ([Moore et al. 2023](https://arxiv.org/abs/2307.08161)).
- Juízes LLM são enviesados e inconsistentes item a item
  ([arXiv 2605.15015](https://arxiv.org/html/2605.15015v1)).
- RAG e verificador contra alucinação: mais contexto melhora a correção, mas o modelo extrapola o que foi
  ensinado ([arXiv 2505.11899](https://arxiv.org/html/2505.11899v1),
  [arXiv 2506.05925](https://arxiv.org/pdf/2506.05925v2)).

**SENAI (MSEP):**
- Três eixos: Perfil Profissional, Desenho Curricular e Prática Pedagógica.
- A **situação de aprendizagem** usa quatro estratégias: situação-problema, estudo de caso, projeto
  integrador e pesquisa aplicada ([Germann et al. 2024](https://bts.senac.br/bts/article/download/996/820/2503)).
- A unidade curricular tem: objetivo geral; capacidades básicas ou técnicas e socioemocionais;
  conhecimentos; ambientes e materiais
  ([exemplo de plano de curso](https://sicepot2.task.com.br/AprendizagemIndustrial/PC_AprendiInd_MecMaqPesadas.pdf)).
- ⚠ Não há modelo público único do plano de ensino MSEP (varia por regional). **Confirmar os campos com a
  coordenação do CIMATEC** antes da Fase 3.

**Governança:**
- **Direito autoral:** a Lei 9.610/98, art. 46, VIII, permite citar pequenos trechos, numa leitura restritiva
  ([UFSCar](https://www.sibi.ufscar.br/arquivos/direitos-autorais.pdf)). Por isso o material colado fica no
  rascunho e não é publicado.
- **LGPD:** a ANPD trata quem põe dados pessoais de terceiros num prompt como agente de tratamento
  ([Radar ANPD](https://www.iapp.org/news/a/what-brazil-s-anpd-expects-from-companies-using-generative-ai)).
  Por isso a autoria nunca lê dados de aluno.
- **Acessibilidade:** texto alternativo é critério 1.1.1, nível A
  ([W3C](https://www.w3.org/WAI/WCAG21/Understanding/non-text-content)); linguagem simples segue a ISO 24495-1:2023.
- **Imagens de IA** em diagramas técnicos saem com rótulos sem sentido e aumentam a confiança do aluno no
  erro ([Springer](https://link.springer.com/article/10.1007/s43681-024-00587-3)). No Wikimedia Commons, o
  crédito mínimo é autor mais licença ([Commons](https://commons.wikimedia.org/wiki/Commons:Credit_line/en)).
  Isso sustenta a §3.9.

## 12. Segunda opinião (Gemini 4 Carbon) — o que mudou no plano

A revisão leu o plano contra 10 arquivos do código. O orquestrador conferiu cada achado no `caminho:linha`
citado antes de aceitar.

| Achado | Gravidade | Decisão |
|---|---|---|
| O custo da autoria entra no teto diário dos alunos (`decisions.py:72-85` soma tudo) | alta | **Aceito.** Filtro por `trigger_type` na L1b |
| Um timeout da autoria abre o circuit breaker global e derruba o Tutor IA | alta | **Aceito.** Breaker próprio (§3.5) |
| A pré-visualização no `OvaReader` dispara rastreio e fetches de um OVA inexistente | alta | **Aceito.** Modo `preview` (§3.11) |
| As alternativas precisam do envelope `{"alternatives": [...]}` | alta | **Aceito** (§3.8) |
| A publicação não cria `resources`, e a competência nova nasce sem formatos | alta | **Aceito** (§3.10) |
| O `tool_choice` no Azure devolve `stop`/`length`, e o JSON truncado passa em silêncio | alta | **Aceito** (§3.5) |
| Uma edição depois da tradução dessincroniza o gabarito EN; falta `competency_description_en` | alta | **Aceito.** EN chaveado por letra e status `desatualizado` (§4) |
| Com `content_source='db'` e `link=''`, a queda para o HTML busca o diretório (200) | alta | **Aceito.** Escolha explícita da fonte (§3.3) |
| Copiar o `tutor.py` truncaria o material antes da busca | média | **Aceito** (§3.6) |
| Sortear o gabarito depois da justificativa e do juiz quebra as letras citadas | média | **Aceito.** Sorteio único, antes de ambos (§3.8) |
| Publicação sem trava duplica tudo; `existing_id` sem validação; questões rejeitadas contadas | média | **Aceito** (§5) |
| O TTS (`readSection`) ignora os blocos novos; `ovaContextText` precisa manter os cabeçalhos | média | **Aceito** (L2) |
| `model=` não troca de modelo entre providers; o SDK da Anthropic não recebe `timeout` | média | **Aceito.** Variáveis `EDUBOT_AUTHORING_MODEL_*` (§3.5) |
| Admin sem `course_id`; matéria compartilhada entre cursos; falta arquivar | média | **Aceito** (§5; arquivar na Fase 5) |
| A distribuição de dificuldade pode travar o modo desafio | média | **Aceito.** ≥ 2 questões de dificuldade ≤ 2 e ≥ 1 de dificuldade 3 por competência (§3.8) |
| `/ova/<id>/content` sem `@require_auth`; `position` ignorado; `quiz_gate_perc` 0 × nulo | baixa | **Aceito** (§3.3, §4) |
| A `migration_027` deveria usar `TABLE_SCHEMA=DATABASE()` em vez de `'ova_db'` | baixa | **Descartado.** Todas as migrations publicadas usam `'ova_db'`; mudar só esta quebraria o padrão. Se o schema mudar um dia, muda em todas |
