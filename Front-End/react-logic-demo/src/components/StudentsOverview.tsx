/*
"Quem precisa de ação", na página da turma: a lista dos alunos em três grupos (precisam de
atenção, para acompanhar, em dia), na ordem do risco. O grupo já diz a situação; a linha diz
o motivo e o próximo passo, e leva à ficha. O recado que espera aprovação e o alerta aberto
ficam na linha do aluno ("Ver recado", "Ver alerta"), e não em listas à parte com as mesmas
pessoas. Quem está em dia e os alertas já tratados ficam recolhidos em uma linha cada.
*/
import { Bell, ChevronDown } from "lucide-react";
import { ReactNode, useMemo, useState } from "react";
import { useLanguage, useT } from "../i18n";
import { MasteryRow, QueueItem, TurmaStudent, TutorAlert } from "../services/api";
import { formatDate, plural } from "../services/format";
import { META } from "./ui/Dominio";
import { StatusIcon, StatusKind } from "./ui/Relevo";
import { useCorte } from "./professor/comum";
import { ItemAlerta, ItemRecado, textoDoAlerta, urgencia, type Pendencias } from "./professor/pendencias";
import { maiuscula, motivoDe, nomeDaAcao, proximoPassoDe, riscoEmDetalhe, sinaisDe, situacaoDe, ultimoAcesso, type Situacao } from "./professor/situacao";

interface Linha {
  aluno: TurmaStudent;
  situacao: Situacao;
  recados: QueueItem[];
  alertas: TutorAlert[];
  /** Recados e alertas do aluno, com os resolvidos nesta visita: a linha não muda de grupo na hora. */
  total: number;
  /** Domínio médio do aluno nas competências desta matéria (0 a 100). */
  media: number | null;
}

const scoreDe = (a: TurmaStudent) => (a.risco ? a.risco.score : (a.taxa_erro ?? 0) > 0.5 ? 50 : 0);

/** Alertas que repetem os sinais do risco: o motivo da linha já diz o mesmo, com os números
    de hoje. Os outros (pedido de senha, exclusão de dados, sugestão) aparecem na linha. */
const JA_NO_MOTIVO = new Set(["inatividade", "erro_quiz", "risco_evasao"]);

/** Pedidos do próprio aluno: vêm antes do motivo. Sugestão da Learnia vem depois, mesmo com prioridade alta. */
const PEDIDOS = new Set(["redefinir_senha", "delete_request"]);

const Grupo = ({ kind, children }: { kind: StatusKind; children: ReactNode }) => (
  <h3 className="prof-grupo">
    <span className={`icone ${kind === "ok" ? "text-mata" : ""}`}><StatusIcon kind={kind} /></span>
    {children}
  </h3>
);

/** Linha que abre uma lista recolhida. */
const Recolhido = ({ id, icone, titulo, children }: { id: string; icone: ReactNode; titulo: string; children: () => ReactNode }) => {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="border-t border-line">
      <h3>
        <button type="button" className="prof-grupo hover:bg-surface-2" aria-expanded={aberto} aria-controls={id} onClick={() => setAberto((v) => !v)}>
          <span className="icone">{icone}</span>
          {titulo}
          <ChevronDown size={20} aria-hidden="true" className={`ml-auto shrink-0 transition-transform ${aberto ? "rotate-180" : ""}`} />
        </button>
      </h3>
      <ul id={id} hidden={!aberto}>{aberto && children()}</ul>
    </div>
  );
};

export const StudentsOverview = ({ alunos, matriz, pend, materiaDoErro }: {
  alunos: TurmaStudent[];
  matriz: MasteryRow[];
  pend: Pendencias;
  /** Aluno → matéria em que ele mais erra, quando não é a desta página. */
  materiaDoErro: ReadonlyMap<number, string>;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const [abertos, setAbertos] = useState<ReadonlySet<number>>(() => new Set());
  const { fila, alertas: todos } = pend;

  const linhas = useMemo<Linha[]>(() => {
    const medias = new Map(
      matriz.map((r) => {
        const v = r.celulas.flatMap((c) => (c.p_mastery != null ? [c.p_mastery] : []));
        return [r.student_id, v.length ? Math.round((100 * v.reduce((s, x) => s + x, 0)) / v.length) : null];
      })
    );
    const senha = (l: Linha) => Number(l.alertas.some((a) => a.type === "redefinir_senha"));
    return alunos
      .map((aluno) => {
        const recados = fila.filter((q) => q.student_id === aluno.student_id);
        const alertas = pend.abertos.filter((a) => a.student_id === aluno.student_id).sort((a, b) => urgencia(a) - urgencia(b));
        // /tutor/alerts devolve só os 50 mais recentes: um alerta mais antigo só aparece na conta do backend.
        const total = recados.length + alertas.length || aluno.alertas_abertos;
        return { aluno, recados, alertas, total, situacao: situacaoDe(aluno, total), media: medias.get(aluno.student_id) ?? null };
      })
      .sort((a, b) => senha(b) - senha(a) || scoreDe(b.aluno) - scoreDe(a.aluno) || b.total - a.total || a.aluno.nome.localeCompare(b.aluno.nome));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alunos, matriz, fila, todos]);

  const atencao = linhas.filter((l) => l.situacao === "atencao");
  const acompanhar = linhas.filter((l) => l.situacao === "acompanhar");
  const emDia = linhas.filter((l) => l.situacao === "em_dia");
  const [visiveis, mais] = useCorte(acompanhar, 6, (n) => t(`Mostrar os outros ${n}`, `Show the other ${n}`));
  const naTurma = new Set(alunos.map((a) => a.student_id));
  const recadosAEnviar = fila.filter((q) => naTurma.has(q.student_id) && q.proposed_action?.mensagem_aluno && pend.decisoes[q.alert_id] == null).length;

  const linha = ({ aluno, situacao, recados, alertas, total, media }: Linha) => {
    const id = aluno.student_id;
    const rotina = situacao === "em_dia";
    const n = recados.length + alertas.length;
    const comRecado = recados.some((q) => q.proposed_action?.mensagem_aluno);
    const aDecidir = recados.some((q) => q.proposed_action?.mensagem_aluno && pend.decisoes[q.alert_id] == null);
    const pendente = recados.some((q) => pend.decisoes[q.alert_id] == null) || alertas.some((a) => !a.read);
    const semSinal = sinaisDe(aluno).length === 0;
    // Pedido vem antes do motivo; sugestão, embaixo. Sem sinal de risco, o alerta é o motivo.
    const naLinha = alertas.filter((a) => semSinal || !JA_NO_MOTIVO.has(a.type));
    const pedidos = naLinha.filter((a) => PEDIDOS.has(a.type)).map(textoDoAlerta);
    const outros = naLinha.filter((a) => !PEDIDOS.has(a.type)).map(textoDoAlerta);
    const principal = rotina
      ? [maiuscula(ultimoAcesso(aluno.dias_sem_acesso, t))]
      : semSinal && naLinha.length ? [...pedidos, ...outros] : [...pedidos, motivoDe(aluno, total, t, lang, materiaDoErro.get(id))];
    const passo = rotina
      ? media != null && media >= META ? t("Propor o modo desafio", "Suggest challenge mode") : ""
      : alertas.some((a) => a.type === "redefinir_senha" && !a.read) ? t("Gerar a senha temporária", "Create a temporary password")
        : aDecidir ? t("Aprovar ou recusar o recado", "Decide on the message")
          : semSinal && n > 0 && !pendente ? "" : proximoPassoDe(aluno, t);
    const aberto = abertos.has(id);
    const ver = comRecado
      ? recados.length > 1 ? t("Ver recados", "View messages") : t("Ver recado", "View message")
      : n > 1 ? t("Ver alertas", "View alerts") : t("Ver alerta", "View alert");
    return (
      <li key={id} data-guia="aluno-linha" className="prof-aluno">
        <span className="font-semibold text-ink">{aluno.nome}</span>
        <div title={riscoEmDetalhe(aluno, t)}>
          {principal.map((m, i) => <p key={i} className="text-ink">{m}</p>)}
          {!semSinal && outros.map((m, i) => <p key={i} className="text-sm text-muted">{m}</p>)}
          {aluno.ultimo_contato && (
            <p className="text-sm text-muted">
              {[nomeDaAcao(aluno.ultimo_contato.tipo, t), formatDate(aluno.ultimo_contato.quando, lang), aluno.ultimo_contato.autor].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        {passo ? (
          <span className="passo text-ink" data-rotulo={t("Próximo passo: ", "Next step: ")}>
            {/* Passo que é falar com o aluno abre a ficha com a mensagem pronta para escrever. */}
            {!rotina && !semSinal && passo === proximoPassoDe(aluno, t)
              ? <a href={`#/aluno/${id}/mensagem`} className="underline underline-offset-4">{passo}<span className="sr-only">: {aluno.nome}</span></a>
              : passo}
          </span>
        ) : <span />}
        <div className="acoes">
          {n > 0 && (
            <button
              type="button"
              className="btn btn-gh btn-sm"
              aria-expanded={aberto}
              aria-controls={`pend-${id}`}
              data-guia="aluno-avisos"
              aria-label={`${ver}: ${aluno.nome}`}
              data-pendente={pendente && !aberto ? "" : undefined}
              onClick={() => setAbertos((s) => { const novo = new Set(s); if (!novo.delete(id)) novo.add(id); return novo; })}
            >
              {ver}
              <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${aberto ? "rotate-180" : ""}`} />
            </button>
          )}
          <a href={`#/aluno/${id}`} data-guia="ver-aluno" className="btn btn-gh btn-sm" aria-label={t(`Ver aluno: ${aluno.nome}`, `View student: ${aluno.nome}`)}>
            {t("Ver aluno", "View student")}
          </a>
        </div>
        {n > 0 && (
          <ul id={`pend-${id}`} data-guia="aluno-painel" hidden={!aberto} className="prof-painel">
            {aberto && recados.map((q) => <ItemRecado key={q.alert_id} item={q} pend={pend} />)}
            {aberto && alertas.map((a) => <ItemAlerta key={a.alert_id} alerta={a} pend={pend} />)}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section aria-labelledby="acao">
      <h2 id="acao" tabIndex={-1} className="h-sec text-ink">{t("Quem precisa de ação", "Who needs action")}</h2>
      {alunos.length === 0 ? (
        <p className="mt-1 text-muted">{t("Nenhum aluno estudou nesta turma ainda.", "No students have studied in this class yet.")}</p>
      ) : (
        <>
          <p className="mt-1 text-muted">
            {recadosAEnviar > 0 &&
              (recadosAEnviar === 1
                ? t("A Learnia escreveu 1 recado, que só chega ao aluno se você aprovar. ", "Learnia drafted 1 message, and it only goes out if you approve it. ")
                : t(`A Learnia escreveu ${recadosAEnviar} recados, que só chegam aos alunos se você aprovar. `, `Learnia drafted ${recadosAEnviar} messages, and they only go out if you approve them. `))}
            {atencao.length + acompanhar.length === 0
              ? t("Ninguém precisa de ação agora. “Analisar turma” procura quem começou a ficar para trás.", "No one needs action right now. “Analyze class” looks for students who are starting to fall behind.")
              : t("O motivo considera todas as matérias do aluno.", "The reason takes all of the student’s courses into account.")}
          </p>
          <div className="mt-3 space-y-3">
            {atencao.length > 0 && (
              <div>
                <Grupo kind="low">{atencao.length === 1 ? t("1 precisa de atenção", "1 needs attention") : t(`${atencao.length} precisam de atenção`, `${atencao.length} need attention`)}</Grupo>
                <ul>{atencao.map(linha)}</ul>
              </div>
            )}
            {acompanhar.length > 0 && (
              <div>
                <Grupo kind="mid">{t(`${acompanhar.length} para acompanhar`, `${acompanhar.length} to keep an eye on`)}</Grupo>
                <ul>{visiveis.map(linha)}</ul>
                {mais}
              </div>
            )}
            <div className="border-b border-line">
              {emDia.length > 0 && (
                <Recolhido id="em-dia" icone={<span className="contents text-mata"><StatusIcon kind="ok" /></span>} titulo={t(`${emDia.length} em dia`, `${emDia.length} on track`)}>
                  {() => emDia.map(linha)}
                </Recolhido>
              )}
              {pend.historico.length > 0 && (
                <Recolhido id="tratados" icone={<Bell aria-hidden="true" />} titulo={plural(pend.historico.length, lang, ["alerta tratado", "alertas tratados"], ["handled alert", "handled alerts"])}>
                  {() => pend.historico.map((a) => (
                    <li key={a.alert_id} className="border-t border-line py-3">
                      <p className="text-ink">{a.message}</p>
                      <p className="text-sm text-muted">{formatDate(a.created_at, lang)}</p>
                    </li>
                  ))}
                </Recolhido>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};

/** Recado ou alerta de quem não está na lista da turma (saiu, ou a lista não trouxe). */
export const OutrosAvisos = ({ alunos, pend }: { alunos: TurmaStudent[]; pend: Pendencias }) => {
  const t = useT();
  const naTurma = new Set(alunos.map((a) => a.student_id));
  const recados = pend.fila.filter((q) => !naTurma.has(q.student_id));
  const alertas = pend.abertos.filter((a) => !naTurma.has(a.student_id)).sort((a, b) => urgencia(a) - urgencia(b));
  if (!recados.length && !alertas.length) return null;
  return (
    <section aria-labelledby="outros">
      <h2 id="outros" tabIndex={-1} className="h-sec text-ink">{t("Avisos de quem não está na lista", "Alerts for students not on this list")}</h2>
      <ul className="prof-painel border-b border-line">
        {recados.map((q) => <ItemRecado key={q.alert_id} item={q} pend={pend} nome />)}
        {alertas.map((a) => <ItemAlerta key={a.alert_id} alerta={a} pend={pend} nome />)}
      </ul>
    </section>
  );
};
