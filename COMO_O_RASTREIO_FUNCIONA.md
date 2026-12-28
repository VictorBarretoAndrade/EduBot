# Como o rastreio do EduBot funciona — a tecnologia por trás

> **Pergunta**: na prática, com que tecnologia o EduBot mede o que o aluno faz?
>
> **Para quem**: quem precisa *explicar* o sistema — em banca, em reunião, num
> artigo — sem ter escrito o código. Assume que você sabe o que é um site e uma
> requisição HTTP; não assume mais nada.
>
> **Resumo em uma frase**: o rastreio é um **programa em JavaScript que roda no
> navegador do aluno**, observa o que acontece na tela através de sensores que o
> próprio navegador oferece, e a cada 15 segundos envia um resumo por **HTTP,
> carimbado com um token de identidade**, para uma **API em Python** que soma
> esses números dentro do **MySQL**.
>
> Documento vizinho: [ARQUITETURA_EDUBOT.md](ARQUITETURA_EDUBOT.md) (o sistema
> inteiro).

---

## 1. O desenho mínimo

Três peças, e nada mais:

```
   NAVEGADOR DO ALUNO                SERVIDOR                    BANCO
┌─────────────────────┐      ┌────────────────────┐      ┌──────────────┐
│  JavaScript (React) │      │  Python (Flask)    │      │  MySQL 8.4   │
│                     │      │                    │      │              │
│  sensores ──────────┼─────▶│  confere o token   │─────▶│  soma o      │
│  acumulam números   │ HTTP │  identifica o aluno│ SQL  │  número na   │
│  a cada 1 segundo   │ JSON │  valida o dado     │      │  linha dele  │
│                     │      │                    │      │              │
│  envia a cada 15 s  │      │  @require_auth     │      │  UPDATE      │
└─────────────────────┘      └────────────────────┘      └──────────────┘
```

Uma frase por peça:

- **O navegador mede.** Ele é o único lugar que sabe se a aba está visível, se o
  mouse mexeu, se o vídeo está tocando, se a seção está na tela.
- **O servidor decide se acredita.** Ele confere quem está falando e recusa
  qualquer dado que não venha com identidade válida.
- **O banco acumula.** Ele é a única fonte de verdade. O navegador só guarda, por até
  7 dias, o que ainda não conseguiu entregar.

---

## 2. A primeira coisa a entender: o crachá

Antes de medir qualquer coisa, o sistema precisa saber **de quem** é aquele
segundo de leitura. É aqui que entra o **token**.

### O que é o token, concretamente

Quando o aluno faz login, o servidor devolve uma string com duas partes separadas
por um ponto:

```
eyJzaWQiOiA0MiwgImV4cCI6IDE3NTgyMzQ1Njd9.a3f9c2e1b8...
└──────────── parte 1 ────────────────┘ └── parte 2 ──┘
     os dados, em base64                   a assinatura
```

- **Parte 1** são os dados, legíveis por qualquer um: o número do aluno (`sid`) e
  a data de expiração (`exp`, sete dias à frente). Não é segredo — é só
  codificação, não criptografia.
- **Parte 2** é a **assinatura HMAC-SHA256**: o servidor passou a parte 1 por uma
  função matemática junto com uma chave secreta que só ele conhece.

A propriedade que faz isso funcionar: **qualquer pessoa pode ler a parte 1, mas
ninguém consegue produzir a parte 2 sem a chave secreta.** Se um aluno editar o
token para dizer `"sid": 43` e tentar se passar por outro, a assinatura não bate
mais e o servidor recusa.

> **Detalhe de segurança real no código**: a comparação da assinatura usa
> `hmac.compare_digest` em vez de `==`. Um `==` comum para de comparar no primeiro
> caractere diferente, e o tempo dessa comparação vaza informação suficiente para
> um atacante adivinhar a assinatura byte a byte. `compare_digest` sempre leva o
> mesmo tempo.

Não é JWT — é um formato próprio de três linhas, feito só com a biblioteca padrão
do Python, sem dependência externa.

### Como o token viaja

Toda requisição de rastreio leva um cabeçalho HTTP:

```
Authorization: Bearer eyJzaWQiOiA0Mi...a3f9c2e1b8
Content-Type: application/json
```

No servidor, um **decorador** do Flask chamado `@require_auth` intercepta a
requisição antes de a rota rodar: ele lê o cabeçalho, confere a assinatura, busca
o aluno no banco e o deixa disponível em `g.student`.

**Essa é a regra de ouro do sistema inteiro:** o aluno é sempre resolvido *do
token*, **nunca lido do corpo da requisição**. Mesmo que alguém envie
`{"student_id": 7}` no JSON, o servidor ignora — ele usa `g.student`. É o que
impede um aluno de gravar progresso na conta de outro.

---

## 3. Os cinco sensores do navegador

O JavaScript não "adivinha" nada: ele usa APIs que o próprio navegador
disponibiliza. São cinco, e cada uma responde a uma pergunta diferente.

### Sensor 1 — O cronômetro: `setInterval`

```js
window.setInterval(() => { /* ... */ }, 1000);
```

Roda uma função uma vez por segundo. É o coração do rastreio de tempo. Mas ele
**não** conta o segundo automaticamente — antes de contar, consulta os sensores 2
e 3.

### Sensor 2 — O olho: Page Visibility API

```js
document.visibilityState === "hidden"
```

O navegador informa se a aba está realmente à vista. Se o aluno trocou de aba,
minimizou a janela ou abriu outro programa por cima, isso vira `"hidden"` e o
segundo é descartado. **É o que impede "deixar a aba aberta" de virar tempo de
estudo.**

### Sensor 3 — A presença: escuta de eventos de interação

```js
["mousemove", "keydown", "pointerdown"].forEach(ev =>
  window.addEventListener(ev, markActivity, { passive: true }));
window.addEventListener("scroll", onScroll, { passive: true });
```

Cada vez que o aluno mexe o mouse, digita, toca a tela ou rola a página, o código
anota o horário. Se passarem **180 segundos** sem nenhum desses sinais, o
cronômetro entende que o aluno saiu da frente do computador, para de contar e
registra um evento `idle_start`. Quando ele volta, registra `idle_end` com quanto
tempo ficou ausente.

> `{ passive: true }` avisa ao navegador que a função não vai bloquear a rolagem.
> Sem isso, escutar `scroll` deixa a página perceptivelmente travada.

### Sensor 4 — A posição na página: `getBoundingClientRect`

Uma vez por segundo, junto com o cronômetro, o código pergunta ao navegador onde estão
o texto e cada seção em relação à tela. Daí saem duas medidas:

- **Quanto do texto apareceu.** O texto (sem o cabeçalho e os vídeos) é dividido em 100
  faixas; a faixa acende depois de alguns segundos na tela com o aluno ativo. O mínimo dá
  uns 20 s por módulo: apertar End ou atravessar o texto rolando não conclui a leitura.
- **De qual seção é o segundo.** Ele é repartido entre as seções visíveis, pela área que
  cada uma ocupa. Voltar a uma seção depois de 5 segundos fora dela é uma nova visita.

> Até dezembro de 2026 isto usava `IntersectionObserver` com "metade da seção visível".
> Seção mais alta que duas telas nunca chegava à metade, e no celular quase todas são.

### Sensor 5 — Os players de mídia

O `<video>` e o `<audio>` do HTML dizem onde estão (`currentTime`). O YouTube fica num
iframe de outro domínio, que o navegador **proíbe** ler; a saída é a **YouTube IFrame
Player API**, um canal oficial para perguntar a posição, a duração e a velocidade.

Nos três casos o código só faz duas perguntas, duas vezes por segundo: *em que ponto está*
e *está tocando*. A regra do que conta mora num lugar só (`medidorMidia.ts`, seção 7).

---

## 4. O carteiro: `fetch` com token e `keepalive`

Medir não adianta se o dado não chegar. O envio usa a API `fetch` do navegador:

```js
fetch(BASE_URL + path, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`
  },
  keepalive: options.keepalive,
  body: JSON.stringify(data)
});
```

Três detalhes que importam:

**`keepalive: true`** é o que permite que um POST **sobreviva ao fechamento da
aba**. Normalmente, quando o aluno fecha a página, o navegador cancela as
requisições pendentes — e os últimos segundos de leitura se perderiam. Com
`keepalive`, o navegador se compromete a terminar o envio mesmo com o documento
já sendo destruído.

**Por que não `navigator.sendBeacon`** — que é a API "clássica" para isso? Porque
o `sendBeacon` **não permite definir cabeçalhos**, e sem o cabeçalho
`Authorization` o servidor não saberia de quem é o dado. Como o EduBot resolve o
aluno pelo token, o `fetch` com `keepalive` é a única opção que funciona.

**O gatilho é `pagehide`, não `unload`.** O evento `pagehide` cobre mais casos
(fechar a aba, navegar para fora, o navegador descarregar a página em segundo
plano no celular) e é o recomendado atualmente.

---

## 5. Um segundo de leitura, do olho ao disco

Agora juntando tudo. O aluno está lendo um módulo há 3 minutos.

**No navegador, a cada segundo:**

1. O `setInterval` dispara e mede quanto tempo **de verdade** passou desde a volta anterior.
2. A aba está visível? Se não → descarta, fim.
3. Houve interação nos últimos 180 s? Se não → registra `idle_start`, descarta, fim.
4. Há um vídeo tocando? Então o tempo é do vídeo, não da leitura.
5. O tempo entra no total do passo em que o aluno está: **leitura**, **atividades** ou
   **quiz**. Só o primeiro é leitura. Se um podcast toca enquanto ele lê, o tempo vale
   para os dois, e o servidor sabe quanto foi junto para não somar em dobro.
6. O sensor 4 reparte esse tempo entre as seções na tela.

**A cada 15 segundos** (ou quando a aba é escondida, no `pagehide` e ao trocar de passo):

```http
POST /progress/ova
Authorization: Bearer eyJzaWQiOiA0Mi...

{"ova_id": 3, "session_id": "d9c359f7-…", "read_total": 195, "quiz_total": 0,
 "scroll_bitmap": "1111110000…", "words": 620}
```

Repare que ele manda **195, o total da sessão**, e não "mais 15".

**No servidor:**

7. O `@require_auth` confere a assinatura do token e descobre que é o aluno 42.
8. A tabela `tracking_sessions` diz que esta sessão já tinha 180. A diferença, 15, é o que
   é novo; ela é somada em `ova_progress.read_time` na mesma transação.
9. O total não pode passar do tempo de relógio desde o começo da sessão (com folga de 10
   minutos). O que passar é aparado.

---

## 6. Por que mandar o total, e não a diferença

Antes o navegador mandava "mais 15". Funciona até a rede falhar:

| O que acontece | Mandando a diferença | Mandando o total |
|---|---|---|
| A resposta se perde e ele reenvia | soma 15 de novo | o servidor vê que já tem 195 |
| Um envio não chega | os 15 s somem | o próximo, 210, cobre os dois |
| A aba morre sem rede | o tempo some | o total fica guardado e vai na próxima visita |

O que ainda não foi confirmado fica na **caixa de saída** (`envios.ts`, no
`localStorage`), separada por aluno. Ela é esvaziada ao abrir o app e quando a rede volta.

A soma continua acontecendo **dentro do banco** (`read_time = read_time + 15`), com a linha
travada: duas abas do mesmo aluno são duas sessões, e as duas somam.

---

## 7. O caso do vídeo: trechos, não cronômetro

Medir vídeo é mais difícil que medir texto, porque o aluno pode **pular**, acelerar,
esperar carregar ou deixar tocando noutra aba.

A cada meio segundo o medidor compara **quanto a posição andou** com **quanto podia ter
andado** no tempo real que passou, na velocidade escolhida:

| Situação | O que se vê | O que conta |
|---|---|---|
| Tocando | andou o esperado | trecho e tempo |
| A 2x | 10 min de vídeo em 5 min | trecho de 10 min, tempo de 5 min |
| Pulou | andou demais, ou voltou | nada; vira evento `seeked` |
| Carregando, anúncio | a posição não anda | nada |
| Aba escondida | tocou sem o aluno ver | só "com a aba escondida", à parte |

O resultado são **trechos em segundos**, `[[0, 41.5], [90, 120]]`, o mesmo formato do
perfil de vídeo do xAPI. Deles sai a sequência de **100 zeros e uns** usada nas telas: um
pedaço de 1% acende com pelo menos metade dele assistida. O vídeo só é concluído com
**90% de cobertura**; arrastar a barra até o fim não conclui.

O servidor une os trechos novos com os guardados. Se o recurso tem um vídeo em português e
outro em inglês, cada um guarda os seus (`media_ref`).

> **Exceção deliberada**: o **podcast** conta com a aba escondida. Quem escuta podcast não
> fica olhando para a tela.

### Folheou ou leu?

O tempo de leitura é comparado com o de uma leitura corrida do mesmo texto, a 238 palavras
por minuto (média de adultos em leitura silenciosa, Brysbaert, 2019). Abaixo de 30% a tela
diz "passou rápido pelo texto"; acima de 70%, "leu o texto". É um sinal para conversar com
o aluno, não uma nota, e não bloqueia nada.

---

## 8. O segundo canal: os eventos

Além dos números que se acumulam (segundos, porcentagens), o sistema registra
**acontecimentos**: entrou, pausou, pulou, respondeu, perguntou ao tutor. São os
**eventos de aprendizado**, num formato inspirado no padrão xAPI:

```json
{
  "verb": "section_enter",
  "object_type": "ova_section",
  "object_id": 3,
  "context": { "section_id": "bkt-intro", "session_id": "a3f9-..." },
  "occurred_at": "2026-09-18T13:42:07.512Z"
}
```

Quatro decisões de projeto explicam esse formato:

**O vocabulário é fechado.** Existe uma lista única de verbos e 6 tipos de objeto
aceitos, definidos no servidor. Um verbo fora da lista é
recusado. Parece burocracia, mas é o que permite perguntar "quantas vezes a turma
pausou vídeos esta semana" — com texto livre em português, como era antes, essa
pergunta não tem resposta.

**Os eventos viajam em lote.** Eles se acumulam no navegador e partem juntos a cada
15 segundos, no máximo 50 por vez. Cada um leva um `id`: se o lote for reenviado, o
servidor reconhece os repetidos. Sem isso, um aluno mexendo na barra do vídeo
geraria dezenas de requisições por minuto.

**Cada aba tem uma identidade própria.** Um identificador aleatório (UUID v4) é
gerado por aba e guardado no `sessionStorage` — que, diferente do `localStorage`,
morre quando a aba fecha, que é exatamente o tempo de vida de uma sessão de
estudo. Ele é injetado automaticamente em todo evento, o que permite separar duas
abas do mesmo aluno. Ele não identifica a pessoa: o aluno já vem do token.

**O horário é convertido no servidor.** O navegador envia o horário em UTC (o
formato `...512Z`). O servidor converte para o fuso local antes de gravar. Sem
essa conversão, no Brasil todo evento apareceria 3 horas no futuro — o suficiente
para cair no dia errado e bagunçar o cálculo de inatividade.

---

## 9. O terceiro canal: a resposta do quiz

Os dois canais anteriores são "dispare e esqueça". O quiz é diferente: ele precisa
responder na hora se o aluno acertou. E precisa fazer isso **no servidor**.

Antes, a resposta certa ia junto com a pergunta, escondida num atributo do HTML —
qualquer aluno que abrisse as ferramentas de desenvolvedor do navegador via o
gabarito. Hoje o navegador envia só a alternativa marcada, e a comparação acontece
no Python. Na mesma requisição, o servidor ainda atualiza o modelo de domínio do
aluno e a agenda de revisão espaçada.

Há também uma proteção contra contagem dupla: o front reenvia o lote inteiro de
questões a cada clique, então o servidor verifica se aquela questão já foi
acertada antes e, em caso positivo, não gera nova tentativa nem novo evento.

---

## 10. Onde cada coisa mora, se você quiser ler o código

| Quero entender… | Arquivo |
|---|---|
| O cronômetro da leitura, os portões e as seções | [useLeitura.ts](Front-End/react-logic-demo/src/hooks/useLeitura.ts) |
| O que conta como vídeo assistido | [medidorMidia.ts](Front-End/react-logic-demo/src/services/medidorMidia.ts) |
| O envio do progresso de mídia | [acompanhaMidia.ts](Front-End/react-logic-demo/src/services/acompanhaMidia.ts) |
| A sessão e os totais | [sessaoRastreio.ts](Front-End/react-logic-demo/src/services/sessaoRastreio.ts) |
| A caixa de saída | [envios.ts](Front-End/react-logic-demo/src/services/envios.ts) |
| A fila de eventos | [events.ts](Front-End/react-logic-demo/src/services/events.ts) |
| O token HMAC e o `@require_auth` | [auth.py](Back-End/edubot/api/auth.py) |
| As rotas que gravam progresso | [progressRoute.py](Back-End/edubot/api/routes/progressRoute.py) |
| Total por sessão e ritmo de leitura | [rastreio.py](Back-End/edubot/services/rastreio.py) |
| Trechos, cobertura e versões do vídeo | [media.py](Back-End/edubot/services/media.py) |
| "Onde o tempo foi", para o aluno e o professor | [atividade.py](Back-End/edubot/services/atividade.py) |
| O vocabulário de verbos | [events.py](Back-End/edubot/services/events.py) |
| A correção do quiz no servidor | [questionRoute.py](Back-End/edubot/api/routes/questionRoute.py) |

### O que não dá para medir

- Se o aluno **prestou atenção**: só que a página estava à vista e em uso.
- O que acontece **num site de fora**. Sabe-se por quanto tempo ele ficou longe daqui.
- O vídeo do YouTube em **janela flutuante**: com a aba escondida, conta como escondido.

---

## 11. Glossário

**API** — o conjunto de endereços que o servidor expõe para receber e devolver
dados. Aqui, coisas como `POST /progress/ova`.

**Bearer token** — literalmente "token ao portador": quem apresenta o token é
tratado como o dono dele. Vai num cabeçalho HTTP a cada requisição.

**Cabeçalho HTTP** — informação que acompanha a requisição sem fazer parte do
conteúdo, como o remetente num envelope.

**Delta** — a diferença desde a última vez, em vez do valor total. O navegador manda o
total; quem calcula o delta é o servidor.

**Decorador (`@require_auth`)** — em Python, uma função que embrulha outra e roda
antes dela. Aqui, o porteiro que confere o crachá antes de a rota executar.

**HMAC-SHA256** — algoritmo que produz uma assinatura a partir de um texto e de
uma chave secreta. Quem não tem a chave não consegue forjar a assinatura.

**Idempotente** — operação que pode ser repetida sem mudar o resultado. Enviar a
mesma resposta certa duas vezes não cria duas tentativas.

**Marca d'água** — valor que só sobe, nunca desce, como a marca que a água deixa
na parede depois da enchente.

**ORM (Peewee)** — biblioteca que traduz objetos Python em comandos SQL.

**SPA (Single Page Application)** — site que carrega uma vez e reescreve a tela
com JavaScript em vez de recarregar a página a cada clique. É o caso do EduBot.

**UUID v4** — identificador aleatório de 128 bits, praticamente impossível de
repetir por acaso.

**xAPI** — padrão aberto para registrar experiências de aprendizagem na forma
"alguém — fez algo — em alguma coisa". O EduBot usa uma versão simplificada.

---

*Gerado em 18/09/2026 e refeito em 28/12/2026 (migration 032), a partir de leitura direta do
código de captura.*
