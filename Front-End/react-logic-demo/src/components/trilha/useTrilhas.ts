/*
As trilhas do aluno (uma por matéria), do perfil + revisões. A falha ao buscar revisões
não derruba nada: fica valendo a última lista que chegou.
*/
import { useEffect, useMemo, useState } from "react";
import { getReviews, type ReviewItem, type StudentProfile } from "../../services/api";
import { useT } from "../../i18n";
import { groupBySubject } from "../../services/subjects";
import { montaTrilha, semMovimento, type Trilha } from "./modelo";

interface Trilhas {
  trilhas: Trilha[];
  /** "carregando" até /reviews responder; a Rota só decide o que foi feito com "ok". */
  revisoes: "carregando" | "ok" | "falhou";
}

export const useTrilhas = (profile: StudentProfile, comRevisoes = true): Trilhas => {
  const t = useT();
  const [vencidas, setVencidas] = useState<ReviewItem[]>([]);
  const [revisoes, setSituacao] = useState<Trilhas["revisoes"]>("carregando");
  // O perfil é recarregado a cada avanço do aluno: as revisões acompanham.
  useEffect(() => {
    if (!comRevisoes) return;
    let vivo = true;
    getReviews()
      .then((r) => {
        if (!vivo) return;
        setVencidas(r.reviews.filter((x) => x.vencida));
        setSituacao("ok");
      })
      .catch(() => vivo && setSituacao("falhou"));
    return () => {
      vivo = false;
    };
  }, [profile, comRevisoes]);
  const semMateria = profile.estudante.curso ?? t("Minhas matérias", "My courses");
  const trilhas = useMemo(
    () => groupBySubject(profile, semMateria).map((g) => montaTrilha(g, vencidas)),
    [profile, vencidas, semMateria]
  );
  return { trilhas, revisoes };
};

type ComTransicao = Document & {
  startViewTransition?: (muda: () => Promise<void>) => { ready: Promise<void>; finished: Promise<void> };
};

/**
 * Abre a página da matéria fazendo o quadro crescer até virar a cena grande. A rota é por
 * hash e a tela é carregada sob demanda, então espera a cena aparecer (até 600 ms). Sem
 * suporte no navegador, ou com "reduzir movimento", só navega.
 */
export const abreCrescendo = (quadro: HTMLElement | null, navega: () => void) => {
  const doc = document as ComTransicao;
  if (!quadro || !doc.startViewTransition || semMovimento()) {
    navega();
    return;
  }
  quadro.style.setProperty("view-transition-name", "montanha");
  const transicao = doc.startViewTransition(async () => {
    navega();
    const limite = performance.now() + 600;
    while (!document.querySelector(".mon-subida .mon-svg") && performance.now() < limite) {
      await new Promise((ok) => setTimeout(ok, 16));
    }
    quadro.style.removeProperty("view-transition-name");
    document.querySelector<HTMLElement>(".mon-subida")?.style.setProperty("view-transition-name", "montanha");
  });
  transicao.ready.catch(() => undefined);
  transicao.finished
    .catch(() => undefined)
    .finally(() => document.querySelector<HTMLElement>(".mon-subida")?.style.removeProperty("view-transition-name"));
};
