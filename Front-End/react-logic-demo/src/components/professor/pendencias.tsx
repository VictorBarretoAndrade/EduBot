/*
O que a Learnia deixou para o professor decidir sobre cada aluno, dentro da linha dele:

  recado   ação que ela propõe e NÃO executa sozinha (B.5: mensagem ao aluno, alerta de
           prioridade alta). Aprovar executa (o recado sai assinado pelo professor); recusar
           descarta. Nada chega ao aluno sem aprovação.
  alerta   aviso das regras (POST /tutor/evaluate) ou pedido do aluno (senha, exclusão de
           dados). O professor marca como tratado (A.4), e a regra pode avisar de novo.

O que foi resolvido fica no lugar, com o resultado escrito, até a próxima visita: a lista não
pula embaixo do cursor. O foco vai para a próxima pendência ou, se acabou, para o título.
*/
import { Check, Copy, KeyRound, LoaderCircle, X } from "lucide-react";
import { MouseEvent, ReactNode, useEffect, useRef, useState } from "react";
import { QueueItem, TutorAlert, ackTutorAlert, approveQueueItem, rejectQueueItem, tutorResetPassword } from "../../services/api";
import { useLanguage, useT } from "../../i18n";
import { formatDate } from "../../services/format";
import { StatusIcon } from "../ui/Relevo";
import { useToast } from "../ui/Toast";
import { maiuscula, paraProfessor } from "./situacao";

const vazio: ReadonlySet<number> = new Set();

export const usePendencias = () => {
  const t = useT();
  const toast = useToast();
  const [alertas, setAlertas] = useState<TutorAlert[]>([]);
  const [fila, setFila] = useState<QueueItem[]>([]);
  /** Item da fila já decidido nesta visita: true = aprovado. */
  const [decisoes, setDecisoes] = useState<Record<number, boolean>>({});
  const [tratados, setTratados] = useState(vazio);
  const [ocupados, setOcupados] = useState(vazio);
  // Plano 6: "Esqueci minha senha" — a senha temporária aparece UMA vez, aqui.
  const [senhas, setSenhas] = useState<Record<number, string>>({});
  const foco = useRef<{ de: number; mouse: boolean } | null>(null);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => { vivo.current = false; };
  }, []);

  useEffect(() => {
    const f = foco.current;
    if (!f) return;
    foco.current = null;
    const item = document.querySelector<HTMLElement>(`[data-item="${f.de}"]`);
    // Quem já foi para outro lugar enquanto o servidor respondia não é puxado de volta.
    if (!item || (document.activeElement !== document.body && !item.contains(document.activeElement))) return;
    const secao = item.closest("section");
    const outros = [...(secao?.querySelectorAll<HTMLElement>("[data-pendente]") ?? [])].filter((el) => !item.contains(el));
    const alvo =
      item.querySelector<HTMLElement>("[data-senha]") ??
      outros.find((el) => item.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) ??
      outros[0] ??
      secao?.querySelector<HTMLElement>("h2");
    alvo?.focus({ preventScroll: f.mouse });
  });

  /** Uma ação por item de cada vez; no fim, o foco sai do botão que sumiu. */
  const faz = (id: number, e: MouseEvent, acao: () => Promise<void>, falha: string) => {
    if (ocupados.has(id)) return;
    const mouse = e.detail > 0;
    setOcupados((s) => new Set(s).add(id));
    acao()
      .then(() => { foco.current = { de: id, mouse }; })
      .catch(() => { if (vivo.current) toast.error(falha); })
      .finally(() => setOcupados((s) => { const n = new Set(s); n.delete(id); return n; }));
  };

  const marcaLido = (id: number) => setAlertas((l) => l.map((a) => (a.alert_id === id ? { ...a, read: true } : a)));
  const daTela = (a: TutorAlert) => !a.read || tratados.has(a.alert_id) || !!senhas[a.alert_id];

  return {
    alertas,
    fila,
    decisoes,
    senhas,
    ocupados,
    carrega: (a: TutorAlert[], f: QueueItem[]) => { setAlertas(a); setFila(f); },
    /** Alertas abertos e os resolvidos nesta visita. O resto é histórico. */
    abertos: alertas.filter(daTela),
    historico: alertas.filter((a) => !daTela(a)),
    decide: (item: QueueItem, aprova: boolean, e: MouseEvent) =>
      faz(item.alert_id, e, async () => {
        await (aprova ? approveQueueItem : rejectQueueItem)(item.alert_id);
        setDecisoes((d) => ({ ...d, [item.alert_id]: aprova }));
        toast.success(aprova ? t("Aprovado.", "Approved.") : t("Recusado. Nada foi enviado.", "Declined. Nothing was sent."));
      }, t("Não foi possível concluir.", "Couldn't complete.")),
    trata: (id: number, e: MouseEvent) =>
      faz(id, e, async () => {
        await ackTutorAlert(id);
        setTratados((s) => new Set(s).add(id));
        marcaLido(id);
      }, t("Não foi possível marcar o alerta como tratado.", "Couldn't mark the alert as handled.")),
    geraSenha: (id: number, e: MouseEvent) =>
      faz(id, e, async () => {
        const r = await tutorResetPassword(id);
        setSenhas((s) => ({ ...s, [id]: r.senha_temporaria }));
        marcaLido(id);
      }, t("Não foi possível gerar a senha agora.", "Couldn't create the password right now."))
  };
};
export type Pendencias = ReturnType<typeof usePendencias>;

/** O texto do alerta sem o nome do aluno na frente ("Ana Sá: errou…", "Ana Sá (RA 9) pediu…"). */
export const textoDoAlerta = (a: { aluno: string; message: string }): string => {
  if (!a.message.startsWith(a.aluno)) return paraProfessor(a.message);
  return paraProfessor(maiuscula(a.message.slice(a.aluno.length).replace(/^\s*(\([^)]*\))?\s*:?\s*/, "").replace(/\.$/, ""))) || a.message;
};

/** Pedido de senha primeiro (tem aluno do lado de fora), depois prioridade alta. */
export const urgencia = (a: TutorAlert) => (a.type === "redefinir_senha" ? 0 : a.severity === "alta" ? 1 : 2);

const Feito = ({ recusado = false, children }: { recusado?: boolean; children: ReactNode }) => (
  <p role="status" className={`inline-flex items-center gap-1.5 text-sm [&>svg]:h-4 [&>svg]:w-4 ${recusado ? "text-muted" : "text-mata"}`}>
    {recusado ? <X aria-hidden="true" /> : <StatusIcon kind="ok" />}
    {children}
  </p>
);
const Gira = () => <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />;

export const ItemRecado = ({ item, pend, nome }: { item: QueueItem; pend: Pendencias; /** Fora da linha do aluno, diz de quem é. */ nome?: boolean }) => {
  const t = useT();
  const recado = item.proposed_action?.mensagem_aluno;
  const ocupado = pend.ocupados.has(item.alert_id);
  const decisao = pend.decisoes[item.alert_id];
  return (
    <li data-item={item.alert_id}>
      <div className="max-w-[72ch]">
        <p className="text-sm text-muted">
          {recado
            ? nome ? t(`Recado para ${item.aluno}, escrito pela Learnia`, `Message to ${item.aluno}, drafted by Learnia`) : t("Recado escrito pela Learnia", "Message drafted by Learnia")
            : nome ? item.aluno : t("Alerta que espera a sua aprovação", "Alert waiting for your approval")}
        </p>
        <p className="text-ink">{recado ? `“${recado}”` : textoDoAlerta(item)}</p>
        {item.proposed_action?.justificativa && (
          <p className="text-sm text-muted">{t("Motivo: ", "Reason: ")}{item.proposed_action.justificativa}</p>
        )}
      </div>
      <div className="botoes">
        {decisao != null ? (
          <Feito recusado={!decisao}>{!decisao ? t("Recusado, nada foi enviado", "Declined, nothing was sent") : recado ? t("Enviado ao aluno", "Sent to the student") : t("Aprovado", "Approved")}</Feito>
        ) : (
          <>
            <button type="button" data-pendente onClick={(e) => pend.decide(item, true, e)} aria-disabled={ocupado} className="btn btn-pri btn-sm">
              {ocupado ? <Gira /> : <Check size={16} aria-hidden="true" />} {recado ? t("Aprovar e enviar", "Approve and send") : t("Aprovar", "Approve")}
            </button>
            <button type="button" onClick={(e) => pend.decide(item, false, e)} aria-disabled={ocupado} className="btn btn-gh btn-sm">
              <X size={16} aria-hidden="true" /> {t("Recusar", "Decline")}
            </button>
          </>
        )}
      </div>
    </li>
  );
};

export const ItemAlerta = ({ alerta, pend, nome }: { alerta: TutorAlert; pend: Pendencias; nome?: boolean }) => {
  const t = useT();
  const { lang } = useLanguage();
  const toast = useToast();
  const ocupado = pend.ocupados.has(alerta.alert_id);
  const senha = pend.senhas[alerta.alert_id];
  return (
    <li data-item={alerta.alert_id}>
      <div className="max-w-[72ch]">
        <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
          {t(`Alerta de ${formatDate(alerta.created_at, lang)}`, `Alert from ${formatDate(alerta.created_at, lang)}`)}
          {alerta.severity === "alta" && !alerta.read && (
            <span className="inline-flex items-center gap-1.5 text-ink [&>svg]:h-4 [&>svg]:w-4"><StatusIcon kind="low" />{t("Prioridade alta", "High priority")}</span>
          )}
        </p>
        <p className={alerta.read ? "text-muted" : "text-ink"}>{nome ? `${alerta.aluno}: ${textoDoAlerta(alerta)}` : textoDoAlerta(alerta)}</p>
      </div>
      <div className="botoes">
        {alerta.read ? (
          <Feito>{t("Tratado", "Handled")}</Feito>
        ) : alerta.type === "redefinir_senha" ? (
          <button type="button" data-pendente onClick={(e) => pend.geraSenha(alerta.alert_id, e)} aria-disabled={ocupado} className="btn btn-gh btn-sm">
            {ocupado ? <Gira /> : <KeyRound size={16} aria-hidden="true" />}
            {t("Gerar senha temporária", "Create temporary password")}
          </button>
        ) : (
          <button type="button" data-pendente onClick={(e) => pend.trata(alerta.alert_id, e)} aria-disabled={ocupado} className="btn btn-gh btn-sm">
            {ocupado ? <Gira /> : <Check size={16} aria-hidden="true" />}
            {t("Marcar como tratado", "Mark as handled")}
          </button>
        )}
      </div>
      {senha && (
        <div role="status" className="larga card max-w-[480px] p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-ink">
              {t("Senha temporária:", "Temporary password:")}{" "}
              <code className="font-mono text-lg font-semibold">{senha}</code>
            </p>
            <button
              type="button"
              data-senha
              onClick={() => navigator.clipboard?.writeText(senha).then(() => toast.success(t("Copiada.", "Copied.")))}
              className="btn btn-gh btn-sm"
            >
              <Copy size={16} aria-hidden="true" /> {t("Copiar", "Copy")}
            </button>
          </div>
          <p className="mt-1 text-sm text-muted">
            {t("Entregue ao aluno pessoalmente. Ela só aparece agora.", "Give it to the student in person. It's only shown now.")}
          </p>
        </div>
      )}
    </li>
  );
};
