/*
E.2 (Plano 2) — fonte ÚNICA das intervenções pendentes do EduBot.

Antes, o sino da topbar lia `profile.historico_intervencoes` (inclui lidas) e o
card do dashboard lia `/edubot/interventions` (só não lidas) — duas fontes,
contagens incoerentes. Este hook centraliza as NÃO LIDAS; o badge do sino e o
card passam a bater. Dispensar (`ack`) remove local + no backend.

U19 (auditoria 2026-12-16): cada chamada do hook tinha o próprio useState, então
dispensar no "Próximos passos" não apagava o badge do sino (e vice-versa). O
estado agora vive num store do módulo, compartilhado por todas as instâncias.
*/
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { UnreadIntervention, ackIntervention, getInterventions, getToken } from "../services/api";
import { useLanguage } from "../i18n";

// null = ainda não carregou (o card mostra "carregando"; o sino trata como vazio).
let items: UnreadIntervention[] | null = null;
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;
// Idioma + token do último carregamento: troca de usuário (logout, "Ver como
// aluno" da demo) ou de idioma recarrega; o store não vaza entre contas.
let loadedKey: string | null = null;

function setItems(next: UnreadIntervention[] | null) {
  items = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let inflightKey: string | null = null;

function load(key: string): Promise<void> {
  // Várias instâncias montando juntas (sino + card) fazem UMA requisição por chave.
  if (inflight && inflightKey === key) return inflight;
  inflightKey = key;
  const p: Promise<void> = getInterventions()
    .then((r) => {
      // Resposta de uma chave antiga (outro usuário/idioma) é descartada.
      if (inflightKey === key) setItems(r.interventions);
    })
    .catch(() => {
      if (inflightKey === key) setItems(items ?? []);
    })
    .finally(() => {
      if (inflight === p) inflight = null;
    });
  inflight = p;
  return p;
}

/** Limpa o store (troca de usuário/logout). */
export function resetInterventions() {
  loadedKey = null;
  setItems(null);
}

export function useInterventions() {
  // Plano 6: recarrega ao trocar o idioma (o texto vem traduzido do backend).
  const { lang } = useLanguage();
  const current = useSyncExternalStore(subscribe, () => items);

  const key = `${lang}|${getToken() ?? ""}`;
  useEffect(() => {
    if (loadedKey === key) return;
    if (loadedKey !== null && !loadedKey.endsWith(`|${getToken() ?? ""}`)) setItems(null);
    loadedKey = key;
    void load(key);
  }, [key]);

  const reload = useCallback(() => load(loadedKey ?? key), [key]);

  const dismiss = useCallback((id: number) => {
    setItems((items ?? []).filter((i) => i.intervention_id !== id));
    ackIntervention(id).catch(() => undefined);
  }, []);

  return { items: current ?? [], loaded: current !== null, dismiss, reload };
}
