/*
O roteiro do tutorial da demonstração: o que o guia diz, para onde aponta e quando passa ao
próximo passo. Só dados (sem React), para os testes lerem.

Há dois tipos de passo:
  ver     aponta para uma parte da tela e explica; a pessoa segue no "Próximo".
  fazer   pede um clique (`feito`). Vale o resultado, não o clique: quem chega ao mesmo lugar
          pelo teclado, pela busca ou por outro botão também avança.

`tela` diz onde o passo mora. Fora dela o guia oferece a volta, e sabe chegar lá sozinho
(LUGARES). `abre` é o clique que mostra o alvo quando a tela está certa mas ele não está à
vista (uma aba, um painel recolhido). `opcional`: some se a tela não tiver aquilo.
`{Clique}` e `{clique}` viram "Toque"/"toque" em tela de toque.
*/
export type Txt = readonly [pt: string, en: string];

export type Tela =
  | "turmas" | "turma" | "aluno" | "gestor" | "criar"
  | "materias" | "materia" | "leitura" | "quiz" | "pratica" | "progresso";

export interface Passo {
  id: string;
  tela?: Tela;
  /** Seletores do alvo; vale o primeiro que estiver à vista. */
  alvo: string[];
  titulo: Txt;
  texto: Txt;
  /** Passo de fazer: termina quando a tela muda ou quando o seletor aparece. */
  feito?: { tela: Tela } | { seletor: string };
  /** Passo de fazer pelo menu: o alvo, o título e o texto saem do rótulo. */
  menu?: Tela;
  abre?: string;
  /** O alvo está sempre lá, mas só serve com isto à vista (ex.: a montanha na vista certa). */
  precisa?: string;
  opcional?: boolean;
  /** Quase nunca aparece para quem está começando: só entra na contagem se estiver na tela. */
  raro?: boolean;
  /** Lado preferido do balão, quando o automático taparia algo de que o texto fala. */
  lado?: "abaixo";
  /** Último passo: clicar no alvo também encerra. */
  fim?: boolean;
}

export interface Parte {
  id: string;
  nome: Txt;
  passos: Passo[];
}

export type Visao = "coordenador" | "aluno_teste";

const g = (nome: string) => `[data-guia="${nome}"]`;
const secao = (id: string) => `section[aria-labelledby="${id}"]`;
const aba = (id: string) => `#tab-${id}`;
const abaAberta = (id: string) => `#tab-${id}[aria-selected="true"]`;

/** Endereço de cada tela. As que dependem de um id são aprendidas quando a pessoa passa por elas. */
const PADRAO: Record<Tela, RegExp> = {
  turmas: /^#\/tutor\/?$/,
  turma: /^#\/turma\/\d+\/\d+\/?$/,
  aluno: /^#\/aluno\/\d+/,
  gestor: /^#\/gestor\/?$/,
  criar: /^#\/criar-ova(\/\d+)?\/?$/,
  materias: /^#\/materias\/?$/,
  materia: /^#\/materia\/\d+/,
  leitura: /^#\/modulo\/\d+(\/conteudo)?\/?$/,
  quiz: /^#\/modulo\/\d+\/quiz/,
  pratica: /^#\/pratica\/?$/,
  progresso: /^#\/progresso\/?$/
};

export const telaDe = (hash: string): Tela | null =>
  (Object.keys(PADRAO) as Tela[]).find((t) => PADRAO[t].test(hash)) ?? null;

/** Como chegar a cada tela: pelo endereço fixo ou, sem endereço conhecido, clicando em `link` na tela `de`. */
export const LUGARES: Record<Tela, { hash: string } | { de: Tela; link: string }> = {
  turmas: { hash: "#/tutor" },
  turma: { de: "turmas", link: g("turma") },
  aluno: { de: "turma", link: g("ver-aluno") },
  gestor: { hash: "#/gestor" },
  criar: { hash: "#/criar-ova" },
  materias: { hash: "#/materias" },
  materia: { de: "materias", link: g("materia") },
  leitura: { de: "materia", link: g("modulo") },
  quiz: { de: "leitura", link: g("passo-quiz") },
  pratica: { hash: "#/pratica" },
  progresso: { hash: "#/progresso" }
};

/** Rótulos do menu (os mesmos de Sidebar.tsx). */
export const MENU: Partial<Record<Tela, Txt>> = {
  turmas: ["Minhas turmas", "My classes"],
  gestor: ["Visão do programa", "Program overview"],
  criar: ["Criar módulo com IA", "Create module with AI"],
  materias: ["Matérias", "Courses"],
  pratica: ["Prática personalizada", "Personalized practice"],
  progresso: ["Meu progresso", "My progress"]
};

const itemDoMenu = (hash: string) => `a.nav-item[href="${hash}"]`;
/** No celular o menu fica recolhido: enquanto isso, o alvo é o botão que o abre. */
export const BOTAO_MENU = g("menu");
export const alvoDoMenu = (tela: Tela): string[] => {
  const lugar = LUGARES[tela];
  return "hash" in lugar ? [itemDoMenu(lugar.hash), BOTAO_MENU] : [];
};

const vaiPeloMenu = (tela: Tela, titulo: Txt, texto: Txt): Passo => ({
  id: `ir-${tela}`, menu: tela, alvo: alvoDoMenu(tela), feito: { tela }, titulo, texto
});

const COORDENACAO: Parte[] = [
  {
    id: "turmas",
    nome: ["Minhas turmas", "My classes"],
    passos: [
      {
        id: "menu", tela: "turmas", alvo: alvoDoMenu("turmas"),
        titulo: ["Tudo começa neste menu", "Everything starts in this menu"],
        texto: [
          "Ele leva a cada área da plataforma. Você está em “Minhas turmas”, a tela que mostra quem precisa de você hoje.",
          "It takes you to every area of the platform. You're in “My classes”, the screen that shows who needs you today."
        ]
      },
      {
        id: "cartao", tela: "turmas", alvo: [g("turma")],
        titulo: ["Cada cartão é uma turma em uma matéria", "Each card is one class in one course"],
        texto: [
          "Ele diz quantos alunos precisam de atenção e o domínio médio, uma nota de 0 a 100 do que a turma já sabe. As turmas que mais precisam de você vêm primeiro.",
          "It shows how many students need attention and the average mastery, a 0 to 100 score of what the class already knows. The classes that need you most come first."
        ]
      },
      {
        id: "abrir-turma", tela: "turmas", alvo: [g("turma")], feito: { tela: "turma" },
        titulo: ["Abra a primeira turma", "Open the first class"],
        texto: ["{Clique} no cartão destacado.", "{Clique} the highlighted card."]
      }
    ]
  },
  {
    id: "turma",
    nome: ["Dentro da turma", "Inside a class"],
    passos: [
      {
        id: "numeros", tela: "turma", alvo: [g("turma-numeros")],
        titulo: ["A turma em números", "The class in numbers"],
        texto: [
          "Quantos alunos há, quantos precisam de atenção, os alertas abertos e o domínio médio. A meta de domínio é 80.",
          "How many students there are, how many need attention, the open alerts, and the average mastery. The mastery goal is 80."
        ]
      },
      {
        id: "linha", tela: "turma", alvo: [g("aluno-linha")], opcional: true,
        titulo: ["Quem precisa de ação", "Who needs action"],
        texto: [
          "Cada linha é um aluno, com o motivo e o próximo passo sugerido. A lista vai de quem precisa de atenção até quem está em dia.",
          "Each row is a student, with the reason and a suggested next step. The list goes from who needs attention to who is on track."
        ]
      },
      {
        id: "abrir-aviso", tela: "turma", alvo: [g("aluno-avisos")], opcional: true,
        feito: { seletor: g("aluno-painel") },
        titulo: ["Veja o que a Learnia apontou", "See what Learnia flagged"],
        texto: ["{Clique} no botão destacado.", "{Clique} the highlighted button."]
      },
      {
        id: "aviso", tela: "turma", alvo: [g("aluno-painel")], abre: g("aluno-avisos"), opcional: true,
        titulo: ["Aqui você decide", "You decide here"],
        texto: [
          "Já cuidou do alerta? Marque como tratado. Às vezes a Learnia também escreve um recado para o aluno: ele aparece aqui e só é enviado se você aprovar.",
          "Already dealt with the alert? Mark it as handled. Sometimes Learnia also drafts a message to the student: it shows up here and is only sent if you approve it."
        ]
      },
      {
        id: "trilha", tela: "turma", alvo: [secao("na-trilha")], opcional: true,
        titulo: ["A turma na trilha", "The class on the trail"],
        texto: [
          "Cada marca é um aluno, com as iniciais. Quanto mais perto do topo, mais o aluno já leu. O triângulo indica quem precisa de atenção.",
          "Each marker is a student, with their initials. The closer to the top, the more they've read. A triangle means the student needs attention."
        ]
      },
      {
        id: "trava", tela: "turma", alvo: [secao("trava")], opcional: true,
        titulo: ["Onde a turma trava", "Where the class gets stuck"],
        texto: [
          "O domínio em cada competência, isto é, em cada assunto que a matéria ensina, a partir do mais fraco. O triângulo pede prática, e o ✓ já chegou à meta. Use para planejar a próxima aula.",
          "Mastery of each learning outcome, meaning each topic the course teaches, starting with the weakest. A triangle needs practice, and a ✓ is at goal. Use it to plan your next lesson."
        ]
      },
      {
        id: "acoes", tela: "turma", alvo: ["#add-student-form", g("turma-acoes")],
        titulo: ["Adicionar aluno e Analisar turma", "Add student and Analyze class"],
        texto: [
          "“Adicionar aluno” cria um aluno de exemplo para você testar. “Analisar turma” reavalia todo mundo na hora e abre um alerta se alguém começou a ficar para trás.",
          "“Add student” creates a sample student for you to try things out. “Analyze class” re-evaluates everyone right away and opens an alert if someone is starting to fall behind."
        ]
      }
    ]
  },
  {
    id: "aluno",
    nome: ["A ficha do aluno", "A student's page"],
    passos: [
      {
        id: "abrir-aluno", tela: "turma", alvo: [g("ver-aluno")], feito: { tela: "aluno" },
        titulo: ["Agora abra um aluno", "Now open a student"],
        texto: ["{Clique} em “Ver aluno”.", "{Clique} “View student”."]
      },
      {
        id: "ficha", tela: "aluno", alvo: [g("aluno-resumo")],
        titulo: ["Um aluno de cada vez", "One student at a time"],
        texto: [
          "No alto ficam a situação, o motivo, o próximo passo sugerido e os números: tempo de leitura, atividades e acerto nos quizzes.",
          "At the top you see where the student stands, why, a suggested next step, and their numbers: reading time, activities, and quiz accuracy."
        ]
      },
      {
        id: "sabe", tela: "aluno", alvo: [secao("sabe")],
        titulo: ["O que já sabe", "What they already know"],
        texto: [
          "O domínio em cada competência, separado por matéria. O traço na barra marca a meta de 80.",
          "Mastery of each learning outcome, grouped by course. The line on the bar marks the goal of 80."
        ]
      },
      {
        id: "fez", tela: "aluno", alvo: [secao("fez")],
        titulo: ["O que já fez", "What they've done"],
        texto: [
          "Uma linha por módulo: quanto leu, em quanto tempo, as atividades feitas e o acerto no quiz.",
          "One row per module: how much they read, how long it took, the activities they did, and their quiz results."
        ]
      },
      {
        id: "tempo", tela: "aluno", alvo: [secao("tempo")],
        titulo: ["Onde o tempo foi", "Where the time went"],
        texto: [
          "Leitura, vídeos e podcasts. Só conta o tempo com a página à vista e em uso: vídeo pulado não entra.",
          "Reading, videos, and podcasts. Time only counts while the page is visible and in use: skipped video isn't included."
        ]
      }
    ]
  },
  {
    id: "programa",
    nome: ["Visão do programa", "Program overview"],
    passos: [
      vaiPeloMenu("gestor",
        ["Vá para “Visão do programa”", "Go to “Program overview”"],
        ["É onde a coordenação vê todas as turmas juntas.", "This is where the coordinator sees all classes together."]),
      {
        id: "geral", tela: "gestor", alvo: [g("programa-numeros")],
        titulo: ["O programa em números", "The program in numbers"],
        texto: [
          "Alunos ativos, quem precisa de atenção, quanto foi lido, o acerto nos quizzes e quantas competências já estão na meta.",
          "Active students, who needs attention, how much was read, quiz accuracy, and how many learning outcomes are at goal."
        ]
      },
      {
        id: "aprendizagem", tela: "gestor", alvo: [secao("materias"), "#panel-aprendizagem"], abre: aba("aprendizagem"),
        titulo: ["Aprendizagem: como vai cada matéria", "Learning: how each course is doing"],
        texto: [
          "Compare as matérias. Logo abaixo está a lista das competências que ainda não chegaram à meta, da mais fraca para a mais forte.",
          "Compare the courses. Right below is the list of learning outcomes that aren't at goal yet, from weakest to strongest."
        ]
      },
      {
        id: "abrir-conteudo", tela: "gestor", alvo: [aba("conteudo")], feito: { seletor: abaAberta("conteudo") },
        titulo: ["Abra a aba “Conteúdo”", "Open the “Content” tab"],
        texto: ["{Clique} na aba destacada.", "{Clique} the highlighted tab."]
      },
      {
        id: "conteudo", tela: "gestor", alvo: ["#panel-conteudo"], abre: aba("conteudo"),
        titulo: ["O que melhorar no material", "What to improve in the material"],
        texto: [
          "Questões fáceis ou difíceis demais, competências com pouco material e o ponto em que os alunos param de assistir aos vídeos.",
          "Questions that are too easy or too hard, learning outcomes with too little material, and the point where students stop watching the videos."
        ]
      },
      {
        id: "abrir-engajamento", tela: "gestor", alvo: [aba("engajamento")], feito: { seletor: abaAberta("engajamento") },
        titulo: ["Abra a aba “Engajamento”", "Open the “Engagement” tab"],
        texto: ["{Clique} na aba destacada.", "{Clique} the highlighted tab."]
      },
      {
        id: "engajamento", tela: "gestor", alvo: ["#panel-engajamento"], abre: aba("engajamento"),
        titulo: ["Os alunos estão estudando?", "Are students studying?"],
        texto: [
          "Dias de estudo, uso do tutor e quantas sugestões da Learnia os alunos aceitaram.",
          "Study days, tutor use, and how many of Learnia's suggestions students accepted."
        ]
      }
    ]
  },
  {
    id: "criar",
    nome: ["Criar módulo com IA", "Create module with AI"],
    passos: [
      vaiPeloMenu("criar",
        ["Vá para “Criar módulo com IA”", "Go to “Create module with AI”"],
        ["Aqui um plano de aula vira um módulo pronto para revisar.", "Here a lesson plan becomes a module, ready for you to review."]),
      {
        id: "abrir-plano", tela: "criar", alvo: [g("novo-modulo")], feito: { seletor: g("etapas-modulo") },
        titulo: ["Comece um módulo novo", "Start a new module"],
        texto: ["{Clique} em “Novo módulo”. Nada é criado ainda.", "{Clique} “New module”. Nothing is created yet."]
      },
      {
        id: "etapas", tela: "criar", alvo: [g("etapas-modulo")], abre: g("novo-modulo"),
        titulo: ["Do plano à publicação, em quatro etapas", "From plan to publishing, in four steps"],
        texto: [
          "Você preenche o plano, e título e tópicos já bastam. A IA propõe o esboço, a leitura e o quiz. Você revisa tudo, e os alunos só veem depois que você publicar.",
          "You fill in the plan, and a title and topics are enough. The AI proposes the outline, the reading, and the quiz. You review everything, and students only see it after you publish."
        ]
      }
    ]
  },
  {
    id: "aluno-ve",
    nome: ["O que o aluno vê", "What students see"],
    passos: [
      {
        id: "ir-materias", menu: "materias", alvo: alvoDoMenu("materias"), feito: { tela: "materias" },
        titulo: ["Vá para “Matérias”", "Go to “Courses”"],
        texto: ["Para conferir o material antes da aula.", "To check the material before class."]
      },
      {
        id: "materias", tela: "materias", alvo: [g("materias-lista")],
        titulo: ["O material das matérias", "The course material"],
        texto: [
          "Abra uma matéria para ler os módulos como o aluno lê e conferir o texto e os vídeos. O quiz só abre depois de parte da leitura, igual para o aluno.",
          "Open a course to read its modules the way students do and check the text and the videos. The quiz only opens after part of the reading, just like for students."
        ]
      },
      {
        id: "topo", alvo: [g("topo")],
        titulo: ["Sempre à mão, no topo", "Always at hand, at the top"],
        texto: [
          "Busca, avisos e a sua conta, com privacidade e sair. O idioma e o tema claro ou escuro também se trocam aqui.",
          "Search, notifications, and your account, with privacy and sign out. You can also switch the language and the light or dark theme here."
        ]
      },
      {
        id: "fim", alvo: [g("trocar-visao")], lado: "abaixo", fim: true,
        titulo: ["Falta ver o lado do aluno", "One more side to see: the student's"],
        texto: [
          "{Clique} em “Ver como aluno” para entrar como um aluno de teste. Lá há outro tutorial. Para rever este, use “Tutorial”, ao lado.",
          "{Clique} “View as student” to enter as a test student. There's another tutorial there. To go through this one again, use “Tutorial”, right next to it."
        ]
      }
    ]
  }
];

const ALUNO: Parte[] = [
  {
    id: "materias",
    nome: ["Minhas matérias", "My courses"],
    passos: [
      {
        id: "inicio", tela: "materias", alvo: [g("comeco")],
        titulo: ["Comece sempre por aqui", "Always start here"],
        texto: [
          "A tela inicial diz em que matéria você está e o que vem agora. O botão laranja leva direto para lá.",
          "The home page says which course you're on and what comes next. The orange button takes you straight there."
        ]
      },
      {
        id: "montanha", tela: "materias", alvo: [g("materia")],
        titulo: ["Cada matéria é uma montanha", "Each course is a mountain"],
        texto: [
          "O boneco marca onde você parou. Cada módulo termina em uma bandeira: tracejada quando falta, verde quando está completo.",
          "The hiker marks where you left off. Each module ends at a flag: dashed when it's still ahead, green when it's complete."
        ]
      },
      {
        id: "rota", tela: "materias", alvo: [g("rota")], opcional: true, raro: true,
        titulo: ["Quanto tempo você tem agora?", "How much time do you have right now?"],
        texto: [
          "Escolha o tempo e a Learnia monta uma rota com o que cabe nele, na ordem certa.",
          "Pick a time and Learnia builds a route with what fits, in the right order."
        ]
      },
      {
        id: "fazer", tela: "materias", alvo: [secao("para-fazer")],
        titulo: ["Para fazer", "To do"],
        texto: [
          "As revisões que vencem hoje e as sugestões do tutor aparecem aqui. Revisar na hora certa evita esquecer.",
          "Reviews due today and suggestions from your tutor show up here. Reviewing at the right time keeps you from forgetting."
        ]
      },
      {
        id: "metas", tela: "materias", alvo: [secao("metas")], opcional: true,
        titulo: ["Metas da semana", "Goals this week"],
        texto: [
          "Aceite uma meta e acompanhe quanto falta. É um combinado seu com você: ninguém cobra.",
          "Accept a goal and track how much is left. It's a deal you make with yourself: no one checks up on you."
        ]
      },
      {
        id: "abrir-materia", tela: "materias", alvo: [g("materia")], feito: { tela: "materia" },
        titulo: ["Abra a primeira matéria", "Open the first course"],
        texto: ["{Clique} na montanha destacada.", "{Clique} the highlighted mountain."]
      }
    ]
  },
  {
    id: "materia",
    nome: ["Dentro da matéria", "Inside a course"],
    passos: [
      {
        id: "caminho", tela: "materia", alvo: [g("subida")], precisa: `${g("vista-caminho")}[aria-pressed="true"]`, abre: g("vista-caminho"),
        titulo: ["O caminho até o topo", "The path to the top"],
        texto: [
          "Cada módulo tem uma leitura e um quiz, e alguns têm atividades. O boneco mostra a etapa em que você está, e o botão laranja leva até ela.",
          "Each module has a reading and a quiz, and some have activities. The hiker shows which step you're on, and the orange button takes you there."
        ]
      },
      {
        id: "abrir-sabe", tela: "materia", alvo: [g("vista-sabe")], opcional: true,
        feito: { seletor: `${g("vista-sabe")}[aria-pressed="true"]` },
        titulo: ["Veja a montanha por dentro", "Look inside the mountain"],
        texto: ["{Clique} em “O que já sei”.", "{Clique} “What I know”."]
      },
      {
        id: "camadas", tela: "materia", alvo: [g("subida")], precisa: `${g("vista-sabe")}[aria-pressed="true"]`, abre: g("vista-sabe"), opcional: true,
        titulo: ["Cada camada é um assunto", "Each layer is a topic"],
        texto: [
          "É o que a Learnia chama de competência. A camada engrossa quando você acerta no quiz, e o tracejado é o que falta para saber tudo.",
          "Learnia calls them learning outcomes. A layer gets thicker when you answer quiz questions correctly, and the dashed part is what's left to learn."
        ]
      },
      {
        id: "abrir-modulo", tela: "materia", alvo: [g("modulo")], feito: { tela: "leitura" },
        titulo: ["Abra o primeiro módulo", "Open the first module"],
        texto: ["{Clique} no nome do módulo.", "{Clique} the module's name."]
      }
    ]
  },
  {
    id: "modulo",
    nome: ["Estudar um módulo", "Studying a module"],
    passos: [
      {
        id: "passos", tela: "leitura", alvo: [g("passos-modulo")],
        titulo: ["Uma etapa de cada vez", "One step at a time"],
        texto: [
          "Primeiro a leitura, depois as atividades, se houver, e no fim o quiz. Aqui você vê o que falta e troca de etapa.",
          "First the reading, then the activities, if any, and finally the quiz. Here you see what's left and switch steps."
        ]
      },
      {
        id: "leitura", tela: "leitura", alvo: [g("secao-leitura"), ".folha"],
        titulo: ["Leia no seu ritmo", "Read at your own pace"],
        texto: [
          "“Ouvir” lê a parte em voz alta e “Explicar” pede ao tutor para dizer de outro jeito. A linha laranja na margem mostra o que já contou como lido: rolar depressa não conta.",
          "“Listen” reads this part aloud, and “Explain” asks the tutor to put it another way. The orange line in the margin shows what has counted as read: scrolling fast doesn't count."
        ]
      },
      {
        id: "tutor", tela: "leitura", alvo: [g("tutor")],
        titulo: ["Travou? Pergunte ao tutor", "Stuck? Ask the tutor"],
        texto: [
          "Ele responde sobre este módulo: explica de outro jeito, resume e dá exemplos.",
          "It answers questions about this module: it explains things another way, sums them up, and gives examples."
        ]
      },
      {
        id: "abrir-quiz", tela: "leitura", alvo: [g("passo-quiz")], feito: { tela: "quiz" },
        titulo: ["Agora espie o quiz", "Now take a look at the quiz"],
        texto: ["{Clique} em “Quiz”.", "{Clique} “Quiz”."]
      },
      {
        id: "quiz", tela: "quiz", alvo: [g("quiz")],
        titulo: ["O quiz mede o que você aprendeu", "The quiz measures what you learned"],
        texto: [
          "Ele abre depois de uma parte da leitura. A correção sai na hora, e cada resposta muda a sua nota naquele assunto.",
          "It opens after part of the reading. You see the result right away, and each answer changes your score on that topic."
        ]
      }
    ]
  },
  {
    id: "pratica",
    nome: ["Prática personalizada", "Personalized practice"],
    passos: [
      vaiPeloMenu("pratica",
        ["Vá para “Prática personalizada”", "Go to “Personalized practice”"],
        ["Para treinar o que ficou difícil.", "To practice what you found hard."]),
      {
        id: "treinar", tela: "pratica", alvo: [secao("pratica-treinar")],
        titulo: ["Treine o que mais precisa", "Practice what you need most"],
        texto: [
          "A prática junta leituras, vídeos e questões sobre um assunto. Depois do primeiro quiz, esta lista mostra os seus assuntos mais fracos, para você escolher por onde começar.",
          "A practice set brings together readings, videos, and questions on one topic. After your first quiz, this list shows your weakest topics, so you can choose where to start."
        ]
      }
    ]
  },
  {
    id: "progresso",
    nome: ["Meu progresso", "My progress"],
    passos: [
      vaiPeloMenu("progresso",
        ["Vá para “Meu progresso”", "Go to “My progress”"],
        ["Para ver o quanto você já andou.", "To see how far you've come."]),
      {
        id: "sei", tela: "progresso", alvo: ["#panel-sabe"], abre: aba("sabe"),
        titulo: ["O que já sei", "What I know"],
        texto: [
          "A montanha de cada matéria, com uma camada por competência. Depois do primeiro quiz, a lista mostra a sua nota em cada uma, de 0 a 100. A meta é 80.",
          "Each course's mountain, with one layer per learning outcome. After your first quiz, the list shows your score on each one, from 0 to 100. The goal is 80."
        ]
      },
      {
        id: "abrir-fez", tela: "progresso", alvo: [aba("fez")], feito: { seletor: abaAberta("fez") },
        titulo: ["Abra a aba “O que já fiz”", "Open the “What I've done” tab"],
        texto: ["{Clique} na aba destacada.", "{Clique} the highlighted tab."]
      },
      {
        id: "fiz", tela: "progresso", alvo: ["#panel-fez"], abre: aba("fez"),
        titulo: ["O que já fiz", "What I've done"],
        texto: [
          "Tempo de leitura, atividades e acertos, módulo por módulo, e onde o seu tempo foi. O professor vê estes mesmos números.",
          "Reading time, activities, and correct answers, module by module, and where your time went. Your instructor sees these same numbers."
        ]
      },
      {
        id: "abrir-conquistas", tela: "progresso", alvo: [aba("conquistas")], feito: { seletor: abaAberta("conquistas") },
        titulo: ["Abra a aba “Conquistas”", "Open the “Achievements” tab"],
        texto: ["{Clique} na aba destacada.", "{Clique} the highlighted tab."]
      },
      {
        id: "conquistas", tela: "progresso", alvo: ["#panel-conquistas"], abre: aba("conquistas"),
        titulo: ["Conquistas e ranking", "Achievements and leaderboard"],
        texto: [
          "Estudar rende pontos (XP), níveis e conquistas. O ranking da turma é opcional e aceita apelido. Nesta demonstração, todos já participam.",
          "Studying earns points (XP), levels, and achievements. The class leaderboard is optional, and you can use a nickname. In this demo, everyone is already on it."
        ]
      },
      {
        id: "topo", alvo: [g("topo")],
        titulo: ["Sempre à mão, no topo", "Always at hand, at the top"],
        texto: [
          "Busca, avisos e a sua conta. Em “Privacidade e dados”, no menu da conta, você decide como os seus dados são usados.",
          "Search, notifications, and your account. Under “Privacy & data”, in the account menu, you decide how your data is used."
        ]
      },
      {
        id: "fim", alvo: [g("trocar-visao")], lado: "abaixo", fim: true,
        titulo: ["Agora é com você", "Now it's your turn"],
        texto: [
          "Leia um módulo e faça o quiz. Depois {clique} em “Ver como coordenador”, abra a turma e use “Analisar turma”: o que você fez aparece lá.",
          "Read a module and take the quiz. Then {clique} “View as coordinator”, open the class, and use “Analyze class”: what you did shows up there."
        ]
      }
    ]
  }
];

export const ROTEIROS: Record<Visao, Parte[]> = { coordenador: COORDENACAO, aluno_teste: ALUNO };

export interface PassoNaLista extends Passo {
  parte: string;
  /** Lugar do passo na parte (a partir de 1) e quantos ela tem. */
  k: number;
  total: number;
}

/** Todos os passos em ordem. O id fica único com a parte na frente ("turma/aviso"). */
export const passosDe = (partes: Parte[]): PassoNaLista[] =>
  partes.flatMap((p) => p.passos.map((x, i) => ({ ...x, id: `${p.id}/${x.id}`, parte: p.id, k: i + 1, total: p.passos.length })));
