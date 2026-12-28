/*
"O que já fizemos" na ficha do aluno: mandar uma mensagem (chega em "Para fazer" e no sino
dele), registrar uma conversa (só a equipe vê) e o histórico com quem fez e quando. Alertas
tratados e recados aprovados ou recusados entram sozinhos.

#/aluno/:id/mensagem abre a página já com o campo de mensagem.
*/
import { Check, MessageSquarePlus, NotebookPen } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { AcaoComAluno, ApiError, getAcoes, postAcao, putResultado } from "../../services/api";
import { useLanguage } from "../../i18n";
import { formatDate } from "../../services/format";
import { Aviso } from "../entrada/Aviso";
import { useToast } from "../ui/Toast";
import { ErroDeCarga, useCorte } from "./comum";
import { nomeDaAcao, paraProfessor } from "./situacao";

const TEXTO_MAX = 1000;

export const Contato = ({ alunoId, nome }: { alunoId: number; nome: string }) => {
  const { t, lang } = useLanguage();
  const toast = useToast();
  const [acoes, setAcoes] = useState<AcaoComAluno[] | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [semRota, setSemRota] = useState(false);
  const [modo, setModo] = useState<"mensagem" | "conversa" | null>(() => (/^#\/aluno\/\d+\/mensagem$/.test(window.location.hash) ? "mensagem" : null));
  const [texto, setTexto] = useState("");
  const [seguir, setSeguir] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const vivo = useRef(true);
  const primeiro = nome.split(" ")[0];

  const carrega = () => {
    setFalhou(false);
    getAcoes(alunoId)
      .then((r) => { if (vivo.current) setAcoes(r.acoes); })
      .catch((err) => {
        if (!vivo.current) return;
        // Servidor sem o registro (versão antiga): a seção não aparece.
        if (err instanceof ApiError && err.status === 404) setSemRota(true);
        else setFalhou(true);
      });
  };
  useEffect(() => {
    vivo.current = true;
    carrega();
    return () => { vivo.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alunoId]);
  // A ficha põe o foco no título ao carregar; com o campo aberto, ele vai para o campo.
  useEffect(() => {
    if (!modo) return;
    campo.current?.focus();
    const id = window.setTimeout(() => campo.current?.focus(), 0);
    return () => window.clearTimeout(id);
  }, [modo]);

  const abre = (m: "mensagem" | "conversa") => {
    setErro(null);
    setModo(m);
  };
  const envia = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado || !modo) return;
    if (!texto.trim()) {
      setErro(modo === "mensagem" ? t("Escreva a mensagem.", "Write the message.") : t("Escreva o que foi combinado.", "Write what you agreed on."));
      campo.current?.focus();
      return;
    }
    setErro(null);
    setOcupado(true);
    try {
      const r = await postAcao(alunoId, modo, texto.trim(), modo === "conversa" ? (seguir ? "acompanhar" : "resolvido") : undefined);
      if (!vivo.current) return;
      setAcoes(r.acoes);
      setFalhou(false);
      toast.success(modo === "mensagem" ? t(`Mensagem enviada a ${primeiro}.`, `Message sent to ${primeiro}.`) : t("Conversa registrada.", "Conversation logged."));
      setTexto("");
      setModo(null);
    } catch {
      if (vivo.current) setErro(t("Não foi possível salvar agora. O texto continua aqui.", "Couldn't save right now. Your text is still here."));
    } finally {
      if (vivo.current) setOcupado(false);
    }
  };
  const resolve = (a: AcaoComAluno) =>
    putResultado(a.action_id, "resolvido")
      .then(() => setAcoes((l) => (l ?? []).map((x) => (x.action_id === a.action_id ? { ...x, resultado: "resolvido" } : x))))
      .catch(() => toast.error(t("Não foi possível salvar agora.", "Couldn't save right now.")));

  const [visiveis, mais] = useCorte(acoes ?? [], 4, (n) => t(`Mostrar os outros ${n}`, `Show the other ${n}`));
  const detalhe = (a: AcaoComAluno) => [
    formatDate(a.quando, lang),
    a.autor,
    a.visto === true ? t(`${primeiro} já viu`, `${primeiro} has seen it`) : a.visto === false ? t(`${primeiro} ainda não viu`, `${primeiro} hasn't seen it yet`) : null,
    a.resultado === "acompanhar" ? t("a acompanhar", "following up") : a.resultado === "resolvido" ? t("resolvido", "resolved") : null
  ].filter(Boolean).join(" · ");

  if (semRota) return null;
  return (
    <section aria-labelledby="contato">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <h2 id="contato" className="h-sec text-ink">{t("O que já fizemos", "What we've done")}</h2>
        {!modo && (
          <div className="flex flex-wrap gap-3">
            <button type="button" onClick={() => abre("mensagem")} className="btn btn-acc">
              <MessageSquarePlus size={18} aria-hidden="true" /> {t("Mandar mensagem", "Send a message")}
            </button>
            <button type="button" onClick={() => abre("conversa")} className="btn btn-gh">
              <NotebookPen size={18} aria-hidden="true" /> {t("Registrar conversa", "Log a conversation")}
            </button>
          </div>
        )}
      </div>

      {modo && (
        <form onSubmit={envia} noValidate className="mt-3 border-y border-line py-4">
          <label htmlFor="contato-texto" className="mb-1.5 block text-sm font-medium text-ink">
            {modo === "mensagem" ? t(`Mensagem para ${primeiro}`, `Message to ${primeiro}`) : t("O que vocês conversaram e combinaram", "What you talked about and agreed on")}
          </label>
          <textarea
            ref={campo}
            id="contato-texto"
            rows={4}
            maxLength={TEXTO_MAX}
            value={texto}
            onChange={(e) => { setTexto(e.target.value); setErro(null); }}
            aria-invalid={Boolean(erro)}
            aria-describedby={`contato-ajuda${erro ? " contato-erro" : ""}`}
            className="field max-w-[72ch]"
          />
          <p id="contato-ajuda" className="mt-1 max-w-[65ch] text-sm text-muted">
            {modo === "mensagem"
              ? t("Aparece na tela inicial do aluno, como recado do professor.", "It shows up on the student's home screen as a message from their instructor.")
              : t("Só a equipe vê aqui. O aluno pode pedir para ler, então escreva fatos e combinados.", "Only staff see it here. The student can ask to read it, so stick to facts and agreements.")}
          </p>
          {modo === "conversa" && (
            <label className="mt-2 flex min-h-[44px] cursor-pointer items-center gap-3 text-ink">
              <input type="checkbox" checked={seguir} onChange={(e) => setSeguir(e.target.checked)} className="h-5 w-5 shrink-0 accent-ink" />
              {t("Preciso acompanhar", "I need to follow up")}
            </label>
          )}
          {erro && <Aviso id="contato-erro" className="mt-2">{erro}</Aviso>}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="submit" disabled={ocupado} className="btn btn-pri">{modo === "mensagem" ? t("Enviar", "Send") : t("Salvar", "Save")}</button>
            <button type="button" onClick={() => setModo(null)} disabled={ocupado} className="btn btn-gh">{t("Cancelar", "Cancel")}</button>
          </div>
        </form>
      )}

      {falhou && <div className="mt-3"><ErroDeCarga tentar={carrega}>{t("Não foi possível carregar o histórico.", "Couldn't load the history.")}</ErroDeCarga></div>}
      {acoes && acoes.length === 0 && !modo && (
        <p className="mt-2 text-muted">{t("Nenhum contato registrado ainda.", "No contact logged yet.")}</p>
      )}
      {visiveis.length > 0 && (
        <ul className="mt-3 divide-y divide-line border-y border-line">
          {visiveis.map((a) => (
            <li key={a.action_id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3">
              <div className="min-w-0 max-w-[72ch]">
                <p className="font-semibold text-ink">{nomeDaAcao(a.tipo, t)}</p>
                {a.texto && <p className="whitespace-pre-line text-ink [overflow-wrap:anywhere]">{a.tipo === "alerta_tratado" ? paraProfessor(a.texto) : a.texto}</p>}
                <p className="text-sm text-muted">{detalhe(a)}</p>
              </div>
              {a.resultado === "acompanhar" && (
                <button type="button" onClick={() => void resolve(a)} className="btn btn-gh btn-sm">
                  <Check size={16} aria-hidden="true" /> {t("Marcar como resolvido", "Mark as resolved")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {mais}
    </section>
  );
};
