/*
"Minhas matérias": a tela inicial do aluno, em três perguntas. Onde estou (cada matéria é
uma montanha no próprio quadro), o que faço agora (o botão grande e a Rota: "Quanto tempo
você tem agora?") e o que ficou para fazer. "Para fazer" é o único lugar onde o aluno age
sobre o que o tutor sugeriu (C.2). As regras do desenho estão em trilha/modelo.ts.
*/
import { useInterventions } from "../hooks/useInterventions";
import { useMedia } from "../hooks/useMedia";
import { ArrowRight, CalendarClock, MessageCircle, Square, Volume2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { ReviewItem, StudentProfile, UnreadIntervention, getEdubotRecommendation } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { useSpeech } from "../hooks/useSpeech";
import { BandeiraMini } from "./ui/Relevo";
import { REFORCO_COMP_KEY, competencyFromDescription, stripCompetencyMarker } from "../services/reinforcementTarget";
import { Placar, WeeklyGoals } from "./Gamification";
import { safeSet } from "../services/storage";
import { noticeTypeLabel } from "../services/labels";
import { plural } from "../services/format";
import { classLabel } from "./SubjectBlock";
import { ComPrazo } from "./ComPrazo";
import { MontanhaQuadro } from "./trilha/Montanha";
import { RotaDoDia, paradasPorMateria } from "./trilha/Rota";
import { linkRevisao, trilhaAtual } from "./trilha/modelo";
import { useRota, visiveis } from "./trilha/rotaDados";
import { acaoDa, oQueFalta, situacao } from "./trilha/textos";
import { abreCrescendo, useTrilhas } from "./trilha/useTrilhas";

/* Uma lista só: revisões que vencem hoje (as que não estão na rota aberta) e o que o tutor
   sugeriu. Cada linha tem uma ação. */
const PEDE_PRATICA = new Set(["reforco", "reforco_sugerido", "revisao_alternativa", "erro_quiz", "ova_personalizada", "personalized_ova"]);

const ParaFazer = ({ persona, revisoes, naRota, continuar, onOpenPractice }: {
  persona: string;
  /** Para onde vai o recado que não é de prática: o próximo passo do aluno. */
  continuar?: string;
  /** null enquanto /reviews não responde. */
  revisoes: (ReviewItem & { materia: string })[] | null;
  naRota: number;
  onOpenPractice: () => void;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const { speak, stop, speaking, supported } = useSpeech();
  // U19: mesma fonte do sino (store compartilhado): dispensar aqui apaga o badge.
  const { items, loaded, dismiss, reload } = useInterventions();
  const [falando, setFalando] = useState<number | null>(null);
  const [pedindo, setPedindo] = useState(false);

  useEffect(() => {
    if (!speaking) setFalando(null);
  }, [speaking]);

  const ouvir = (item: UnreadIntervention) => {
    if (falando === item.intervention_id) {
      stop();
      setFalando(null);
      return;
    }
    setFalando(item.intervention_id);
    void speak(stripCompetencyMarker(item.descricao) || noticeTypeLabel(item.tipo, lang), lang, persona);
  };
  const praticar = (item: UnreadIntervention) => {
    const alvo = competencyFromDescription(item.descricao);
    if (alvo != null) safeSet("session", REFORCO_COMP_KEY, String(alvo));
    dismiss(item.intervention_id);
    onOpenPractice();
  };
  // Lista vazia: o aluno pode pedir uma sugestão na hora; ela entra nesta mesma lista.
  const pedir = () => {
    setPedindo(true);
    getEdubotRecommendation()
      .then(reload)
      .catch(() => undefined)
      .finally(() => setPedindo(false));
  };

  const pronto = loaded && revisoes !== null;
  const vazio = pronto && items.length === 0 && revisoes.length === 0;
  return (
    <section aria-labelledby="para-fazer" className="min-w-0">
      <h2 id="para-fazer" className="h-sec mb-3 text-ink">{t("Para fazer", "To do")}</h2>
      {!pronto && <div className="h-[74px] border-y border-line" aria-hidden="true" />}
      {pronto && !vazio && (
        <ul className="divide-y divide-line border-y border-line">
          {revisoes.map((r) => (
            <li key={`r${r.review_id}`} className="fazer-item">
              <CalendarClock size={20} className="mt-0.5 text-muted" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold text-ink">{t(`Revisar ${r.competencia ?? ""}`, `Review ${r.competencia ?? ""}`)}</p>
                <p className="text-sm text-muted">{t(`Vence hoje, em ${r.materia}`, `Due today, in ${r.materia}`)}</p>
              </div>
              <div className="fazer-acoes">
                <a href={linkRevisao(r.ova_id!, [r.competency_id])} className="btn btn-gh btn-sm">{t("Revisar", "Review")}</a>
              </div>
            </li>
          ))}
          {items.map((item) => (
            <li key={item.intervention_id} className="fazer-item">
              <MessageCircle size={20} className="mt-0.5 text-muted" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold text-ink">{noticeTypeLabel(item.tipo, lang)}</p>
                {item.descricao && <p className="max-w-[64ch] text-ink">{stripCompetencyMarker(item.descricao)}</p>}
              </div>
              <div className="fazer-acoes">
                {PEDE_PRATICA.has(item.tipo) || competencyFromDescription(item.descricao) != null ? (
                  <button type="button" onClick={() => praticar(item)} className="btn btn-gh btn-sm">{t("Praticar", "Practice")}</button>
                ) : (
                  continuar && <a href={continuar} onClick={() => dismiss(item.intervention_id)} className="btn btn-gh btn-sm">{t("Continuar", "Continue")}</a>
                )}
                {supported && (
                  <button type="button" onClick={() => ouvir(item)} className="btn-icone" aria-label={falando === item.intervention_id ? t("Parar de ouvir", "Stop listening") : t("Ouvir", "Listen")} title={falando === item.intervention_id ? t("Parar", "Stop") : t("Ouvir", "Listen")}>
                    {falando === item.intervention_id ? <Square size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
                  </button>
                )}
                <button type="button" onClick={() => dismiss(item.intervention_id)} className="btn-icone" aria-label={t("Dispensar", "Dismiss")} title={t("Dispensar", "Dismiss")}>
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {vazio && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-line py-4">
          <p className="min-w-0 flex-1 basis-[260px] text-ink">
            {naRota > 0
              ? t("As revisões de hoje já estão na sua rota. Nada além delas.", "Today's reviews are already on your route. Nothing else.")
              : t("Nada pendente. Se o tutor tiver uma sugestão, ela aparece aqui.", "Nothing pending. If your tutor has a suggestion, it shows up here.")}
          </p>
          <button type="button" onClick={pedir} disabled={pedindo} className="btn btn-gh btn-sm">
            {pedindo ? t("Pensando…", "Thinking…") : t("Pedir uma sugestão", "Ask for a suggestion")}
          </button>
        </div>
      )}
    </section>
  );
};

/** O que cada bandeira quer dizer, com o mesmo desenho das montanhas. */
const Legenda = () => {
  const t = useT();
  const itens = [
    ["feita", t("módulo completo", "module complete")],
    ["caida", t("hora de revisar", "time to review")],
    ["falta", t("ainda falta", "not done yet")]
  ] as const;
  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
      {itens.map(([estado, nome]) => (
        <li key={estado} className="flex items-center gap-1.5">
          <BandeiraMini estado={estado} className="h-5 w-5" />
          {nome}
        </li>
      ))}
    </ul>
  );
};

interface CoursesHomeProps {
  profile: StudentProfile;
  onOpenSubject: (subjectId: number) => void;
  onOpenPractice: () => void;
  // Professor/coordenação: pré-visualização do material, sem os elementos do aluno.
  preview?: boolean;
}

export const CoursesHome = ({ profile, onOpenSubject, onOpenPractice, preview = false }: CoursesHomeProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const { trilhas, revisoes } = useTrilhas(profile, !preview);
  const alunoId = profile.estudante.student_id;
  // Com a rota aberta, o destaque passa para "Começar a rota": um botão laranja por vez.
  const rota = useRota(alunoId);
  const paradas = useMemo(() => (preview || rota.tempo === null ? [] : visiveis(rota, trilhas)), [preview, rota, trilhas]);
  const rotaAberta = paradas.length > 0;
  const numeros = useMemo(() => paradasPorMateria(paradas, rota.feitas, trilhas), [paradas, rota.feitas, trilhas]);
  // Revisão que já está na rota não se repete em "Para fazer".
  const naRota = new Set(paradas.filter((p) => p.tipo === "revisar").map((p) => p.ovaId));
  const vencidas = trilhas.flatMap((x) => x.modulos.flatMap((m) => m.revisoes.map((r) => ({ ...r, materia: x.nome }))));
  const turma = profile.estudante.turma;
  const firstName = profile.estudante.nome.split(" ")[0];
  const isFresh = !preview && trilhas.every((x) => !x.comecou);
  const atual = preview ? undefined : trilhaAtual(trilhas);
  // Terminou esta montanha e não há revisão nela: o convite é a próxima com algo a fazer.
  const convite = atual && (atual.proxima || atual.revisoes ? atual : trilhas.find((x) => x.proxima) ?? trilhas.find((x) => x.revisoes) ?? atual);

  const titulo = () => {
    if (preview || !atual || !convite) return t("Matérias", "Courses");
    if (isFresh) return t(`Boas-vindas, ${firstName}. Sua primeira subida é ${convite.nome}`, `Welcome, ${firstName}. Your first climb is ${convite.nome}`);
    if (atual.proxima) return t(`${firstName}, você está subindo ${atual.nome}`, `${firstName}, you're climbing ${atual.nome}`);
    return t(`${firstName}, você chegou ao topo de ${atual.nome}`, `${firstName}, you reached the top of ${atual.nome}`);
  };
  const texto = () => {
    if (!atual || !convite) return "";
    if (isFresh) return t("Cada matéria é uma montanha, e cada módulo termina numa bandeira. Ler e fazer o quiz leva você para cima.", "Each course is a mountain, and each module ends at a flag. Reading and taking the quiz moves you up.");
    if (convite.proxima) return convite === atual ? oQueFalta(atual, t) : t(`A próxima subida é ${convite.nome}. ${oQueFalta(convite, t)}`, `Your next climb is ${convite.nome}. ${oQueFalta(convite, t)}`);
    if (convite.revisoes) {
      const n = plural(convite.revisoes, lang, ["revisão", "revisões"], ["review", "reviews"]);
      return t(`${n} para hoje em ${convite.nome}, para a bandeira ficar de pé.`, `${n} due today in ${convite.nome}, to keep the flag standing.`);
    }
    return t("Todas as montanhas concluídas e nada para revisar hoje.", "Every mountain is done and there's nothing to review today.");
  };
  const acao = () => {
    if (!convite) return null;
    if (convite.proxima) {
      const modulo = convite.modulos[convite.proxima.mod];
      const etapa = modulo.etapas[convite.proxima.etapa];
      // Quiz travado pela leitura mínima: o caminho é a leitura.
      const alvo = etapa.travado ? modulo.etapas[0] : etapa;
      return { href: alvo.href, texto: isFresh ? t("Começar o primeiro módulo", "Start the first module") : acaoDa(alvo, t) };
    }
    const caido = convite.modulos.find((m) => m.revisoes.length);
    return caido ? { href: linkRevisao(caido.ova.ova_id, caido.revisoes.map((r) => r.competency_id)), texto: t("Revisar agora", "Review now") } : null;
  };
  const botao = acao();
  // No celular os quadros ocupam quase três telas: o que vence hoje vem antes deles.
  const celular = useMedia("(max-width: 639px)");
  const paraFazer = !preview && (
    <ParaFazer
      persona={profile.estudante.persona}
      revisoes={revisoes === "carregando" ? null : vencidas.filter((r) => r.ova_id == null || !naRota.has(r.ova_id))}
      naRota={naRota.size}
      continuar={botao?.href}
      onOpenPractice={onOpenPractice}
    />
  );
  const abre = (href: string) => {
    window.location.hash = href;
  };

  return (
    <section className="space-y-10">
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div data-guia="comeco" className="max-w-[720px]">
          <h1 className="h-display text-ink">{titulo()}</h1>
          {preview ? (
            <p className="mt-3 text-muted">{t("Pré-visualize o material como o aluno vê.", "Preview the material the way students see it.")}</p>
          ) : (
            <p className="mt-3 max-w-[56ch] text-lg text-ink">{texto()}</p>
          )}
          {botao && (
            <a href={botao.href} className={`btn btn-lg mt-5 ${rotaAberta && !isFresh ? "btn-gh" : "btn-acc"}`}>
              {botao.texto}
              <ArrowRight size={18} className="arw" aria-hidden="true" />
            </a>
          )}
        </div>
        {!preview && !isFresh && <Placar />}
      </div>

      {!preview && <ComPrazo />}

      {/* Fica no lugar enquanto as revisões carregam, para a tela não pular. */}
      {!preview && !isFresh && (revisoes === "carregando"
        ? <div className="min-h-[60px]" aria-hidden="true" />
        : <RotaDoDia trilhas={trilhas} alunoId={alunoId} onAbrir={abre} revisoesOk={revisoes === "ok"} />)}

      {celular && paraFazer}

      <section aria-labelledby="materias">
        {!preview && (
          <div className="mb-4 flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
            <div>
              <h2 id="materias" className="h-sec text-ink">{t("Minhas matérias", "My courses")}</h2>
              {turma && <p className="text-sm text-muted">{classLabel(turma.nome, turma.periodo)}</p>}
            </div>
            <Legenda />
          </div>
        )}
        <ul data-guia="materias-lista" className="mon-grade">
          {trilhas.map((x, i) => (
            <li key={x.id}>
              <button
                type="button"
                data-guia="materia"
                className="mon-materia"
                onClick={(e) => abreCrescendo(e.currentTarget.querySelector<HTMLElement>("[data-quadro]"), () => onOpenSubject(x.id))}
              >
                <MontanhaQuadro trilha={x} lugar={i} alunoId={alunoId} aqui={x === atual} neutra={preview} paradas={numeros.get(x.id)} />
                <span>
                  <strong>{x.nome}</strong>
                  <small>{preview ? plural(x.modulos.length, lang, ["módulo", "módulos"], ["module", "modules"]) : situacao(x, lang, t)}</small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {!preview && (
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-12">
          {!celular && paraFazer}
          <WeeklyGoals />
        </div>
      )}
    </section>
  );
};
