/*
Lote D — Cliente das rotas /authoring/* (geração de OVAs com IA pelo professor).
Segue estritamente o contrato em docs/geracao-ova/CONTRATO.md (§1, §2, §4, §6).
*/
import { ApiError, request } from "./api";

// Cada etapa de geração com IA real pode levar até ~3 min: timeout de 5 min.
const IA_TIMEOUT_MS = 300_000;

export type AuthoringStrategy =
  | "situacao_problema"
  | "estudo_de_caso"
  | "projeto_integrador"
  | "pesquisa_aplicada";

export interface AuthoringPlan {
  title: string;
  lesson_date?: string;
  workload_hours?: number;
  objective?: string;
  capacities?: string[];
  socioemotional?: string[];
  topics: string[];
  strategy?: AuthoringStrategy;
  assessment?: string;
  instructions?: string;
  rights_ack?: boolean;
}

export interface OutlineCompetency {
  ref: string;
  existing_id?: number;
  new?: string;
}

export interface OutlineSection {
  id: string;
  heading: string;
  goal: string;
  bloom: string;
  competency_ref: string;
}

export interface Outline {
  title: string;
  intro: string;
  competencies: OutlineCompetency[];
  sections: OutlineSection[];
}

export interface CarouselItem {
  title?: string;
  image?: string;
  text: string;
}

// Botão "Criar OVA com IA" da página da matéria: guarda a matéria escolhida para o
// assistente abrir direto no passo 1 com ela selecionada (consumida uma vez).
export const NEW_OVA_SUBJECT_KEY = "edubot.authoring.newSubject";

export type AuthoringBlock =
  | { kind: "paragraph"; text: string }
  | { kind: "image"; src: string; alt?: string }
  | { kind: "carousel"; items: CarouselItem[] }
  | { kind: "accordion"; items: { title: string; body: string }[] }
  | { kind: "list"; items: string[]; ordered?: boolean }
  | { kind: "callout"; variant: "atencao" | "exemplo" | "dica" | "nota"; title?: string; text: string }
  | { kind: "code"; text: string; language?: string }
  | { kind: "formula"; latex: string };

export interface DraftSectionContent {
  blocks: AuthoringBlock[];
  warnings?: string[];
  sources?: string[];
  generated_at?: string;
}

export type AnswerLetter = "a" | "b" | "c" | "d";

export interface QuestionJudge {
  agrees: boolean;
  answer?: string;
}

export interface DraftQuestion {
  competency_ref: string;
  statement: string;
  alternatives: { alternatives: string[] };
  answer: AnswerLetter;
  difficulty: number;
  rationale?: string;
  judge?: QuestionJudge | null;
  accepted: boolean;
  /** Questão que já está no ar (módulo reaberto): republicar mantém as respostas dos alunos. */
  question_id?: number;
}

export interface DraftMedia {
  id: string;
  section_id?: string | null;
  competency_ref?: string | null;
  kind: string;
  title: string;
  url: string;
  source: string;
  snippet?: string;
  accepted: boolean;
}

export interface DraftEnTranslation {
  status: "pendente" | "pronto" | "desatualizado";
  title?: string;
  intro?: string;
  competencies?: Record<string, string>;
  sections?: Record<string, { heading: string; blocks: AuthoringBlock[] }>;
  questions?: Record<string, { statement: string; alternatives: Record<AnswerLetter, string> }>;
}

export interface DraftPackage {
  outline?: Outline | null;
  outline_approved?: boolean;
  sections?: Record<string, DraftSectionContent>;
  questions?: DraftQuestion[];
  media?: DraftMedia[];
  quiz_gate_perc?: number | null;
  en?: DraftEnTranslation | null;
}

export interface Draft {
  draft_id: number;
  status: string;
  subject_id: number;
  course_id: number | null;
  lesson_date: string | null;
  plan: AuthoringPlan;
  source_text?: string | null;
  package: DraftPackage | null;
  /** Presente (true) quando o plano mudou depois de gerado o esboço. */
  plan_changed_after_outline?: boolean;
  published_ova_id: number | null;
  /** Publicado e reaberto: os alunos seguem vendo a versão no ar até republicar. */
  editing_published?: boolean;
  /** Publicado e retirado do ar. */
  unpublished?: boolean;
  created_at: string;
  updated_at: string;
}

export type DraftSummary = Omit<Draft, "package" | "source_text" | "plan"> & {
  plan?: AuthoringPlan | null;
  title?: string | null;
  package?: DraftPackage | null;
  source_text?: string | null;
};

export interface SubjectCompetency {
  id: number;
  description: string;
}

export interface AuthoringSubjectClass {
  class_id: number;
  nome: string;
  periodo: string | null;
}

export interface AuthoringSubject {
  subject_id: number;
  name: string;
  name_en?: string | null;
  course_id: number | null;
  competencies: SubjectCompetency[];
  classes?: AuthoringSubjectClass[];
}

export interface OvaStoredContent {
  ova_content_id?: number;
  ova_id: number;
  lang: "pt" | "en";
  version: number;
  content_json: unknown;
  created_by?: number | null;
  created_at?: string;
}

// Rotas do contrato §4
export const getOvaStoredContent = (ovaId: number, lang: "pt" | "en" = "pt") =>
  request<OvaStoredContent>(`/ova/${ovaId}/content?lang=${lang}`);

export const getAuthoringSubjects = () =>
  request<AuthoringSubject[]>("/authoring/subjects");

export const listAuthoringDrafts = () =>
  request<DraftSummary[]>("/authoring/drafts");

export const createAuthoringDraft = (payload: {
  subject_id: number;
  plan: AuthoringPlan;
  source_text?: string;
  course_id?: number | null;
}) =>
  request<Draft>("/authoring/drafts", {
    method: "POST",
    body: payload
  });

// Vários módulos a partir de um material (ex.: o PDF do descritivo da matéria):
// a IA propõe uma lista de aulas; o professor revisa e cria um rascunho por aula.
export interface ModuleProposal {
  title: string;
  objective: string;
  topics: string[];
  capacities: string[];
  /** Trecho do material que apoia este módulo (vira o source_text do rascunho). */
  source_excerpt: string;
}

export const MAX_PLAN_MODULES = 12;

export const planModulesFromMaterial = (payload: {
  subject_id: number;
  source_text: string;
  rights_ack: true;
  max_modules?: number;
  instructions?: string;
  course_id?: number | null;
}) =>
  request<{ modules: ModuleProposal[]; mock: boolean }>("/authoring/plan-modules", {
    method: "POST",
    body: payload,
    timeoutMs: IA_TIMEOUT_MS
  });

export const getAuthoringDraft = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}`);

/** Reabre um módulo publicado para edição. */
export const reopenAuthoringDraft = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}/reopen`, { method: "POST", body: {} });

/** Tira o módulo do ar ou devolve; o progresso dos alunos fica guardado. */
export const setAuthoringOnAir = (draftId: number, onAir: boolean) =>
  request<Draft>(`/authoring/drafts/${draftId}/on-air`, { method: "PUT", body: { on_air: onAir } });

export const duplicateAuthoringDraft = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}/duplicate`, { method: "POST", body: {} });

/** Rascunho: apaga. Módulo reaberto: descarta as mudanças e volta ao que está no ar. */
export const deleteAuthoringDraft = (draftId: number) =>
  request<{ ok: boolean; restored?: boolean }>(`/authoring/drafts/${draftId}`, {
    method: "DELETE"
  });

export const updateDraftPlan = (
  draftId: number,
  payload: { plan: AuthoringPlan; source_text?: string }
) =>
  request<Draft>(`/authoring/drafts/${draftId}/plan`, {
    method: "PUT",
    body: payload
  });

export const generateDraftOutline = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}/outline`, {
    method: "POST",
    timeoutMs: IA_TIMEOUT_MS
  });

export const updateDraftOutline = (
  draftId: number,
  payload: { outline: Outline; approve?: boolean }
) =>
  request<Draft>(`/authoring/drafts/${draftId}/outline`, {
    method: "PUT",
    body: payload
  });

export const generateDraftSection = (draftId: number, sectionId: string) =>
  request<Draft>(`/authoring/drafts/${draftId}/sections/${encodeURIComponent(sectionId)}/generate`, {
    method: "POST",
    timeoutMs: IA_TIMEOUT_MS
  });

export const updateDraftSection = (
  draftId: number,
  sectionId: string,
  blocks: AuthoringBlock[]
) =>
  request<Draft>(`/authoring/drafts/${draftId}/sections/${encodeURIComponent(sectionId)}`, {
    method: "PUT",
    body: { blocks }
  });

export const generateDraftQuestions = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}/questions/generate`, {
    method: "POST",
    timeoutMs: IA_TIMEOUT_MS
  });

export const updateDraftQuestions = (draftId: number, questions: DraftQuestion[]) =>
  request<Draft>(`/authoring/drafts/${draftId}/questions`, {
    method: "PUT",
    body: { questions }
  });

export const searchDraftMedia = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}/media/search`, {
    method: "POST",
    timeoutMs: IA_TIMEOUT_MS
  });

export const updateDraftMedia = (draftId: number, media: DraftMedia[]) =>
  request<Draft>(`/authoring/drafts/${draftId}/media`, {
    method: "PUT",
    body: { media }
  });

export const translateAuthoringDraft = (draftId: number) =>
  request<Draft>(`/authoring/drafts/${draftId}/translate`, {
    method: "POST",
    timeoutMs: IA_TIMEOUT_MS
  });

export const publishAuthoringDraft = (draftId: number, quizGatePerc?: number) =>
  request<{ ova_id: number; draft: Draft }>(`/authoring/drafts/${draftId}/publish`, {
    method: "POST",
    body: quizGatePerc !== undefined ? { quiz_gate_perc: quizGatePerc } : {}
  });

export interface ParsedAuthoringError {
  status?: number;
  message: string;
  details: string[];
}

export function parseAuthoringError(
  err: unknown,
  t: (pt: string, en: string) => string
): ParsedAuthoringError {
  if (err instanceof ApiError) {
    let backendError = "";
    let details: string[] = [];
    try {
      const parsed = JSON.parse(err.body ?? "") as { error?: unknown; details?: unknown };
      if (typeof parsed.error === "string") backendError = parsed.error;
      if (Array.isArray(parsed.details)) {
        details = parsed.details.map((item) => String(item));
      }
    } catch {
      backendError = err.message;
    }
    if (!backendError) backendError = err.message;

    if (err.status === 429) {
      return {
        status: 429,
        message: t("Limite diário de geração atingido", "Daily generation limit reached"),
        details
      };
    }
    if (err.status === 503) {
      return {
        status: 503,
        message: t(
          "A criação com IA está pausada: o limite de gasto foi atingido",
          "AI creation is paused: the spending limit was reached"
        ),
        details
      };
    }
    if (err.status === 502) {
      return {
        status: 502,
        message: t("A IA falhou; tente de novo", "AI generation failed; please try again"),
        details
      };
    }
    return {
      status: err.status,
      message: backendError || t(`Erro ${err.status}`, `Error ${err.status}`),
      details
    };
  }

  return {
    message: err instanceof Error && err.message ? err.message : t("Erro inesperado", "Unexpected error"),
    details: []
  };
}

// Gera um slug estável para uma seção nova a partir do heading, sem colidir com ids existentes.
export function uniqueSectionSlug(heading: string, existingIds: Iterable<string>): string {
  const taken = new Set(existingIds);
  const baseRaw = heading
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  const base = baseRaw || "secao";
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) {
    n += 1;
  }
  return `${base}-${n}`;
}
