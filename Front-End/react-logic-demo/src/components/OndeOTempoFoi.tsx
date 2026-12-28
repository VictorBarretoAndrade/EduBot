/*
Onde o tempo de estudo foi: por módulo (leitura, vídeo, áudio, atividades, quiz) e por sessão.
O aluno vê o próprio em "Meu progresso" e o professor vê o mesmo na ficha do aluno.

Tempo aqui é sempre o medido com a aba à vista e o aluno ativo. O que não se pode afirmar
(vídeo com a aba escondida, leitura num site de fora) aparece com esse nome, à parte.
*/
import { ChevronDown } from "lucide-react";
import { ReactNode, useEffect, useMemo, useState } from "react";
import type { AtividadeDoAluno, MidiaVista, ModuloEstudado, OvaState } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { useTitulosDeSecao } from "../hooks/useTitulosDeSecao";
import { duracao, plural, relogio } from "../services/format";
import { ErroDeCarga, Numeros, useCorte } from "./professor/comum";

/** Os trechos assistidos na linha do tempo do vídeo. */
const LinhaDoTempo = ({ midia }: { midia: MidiaVista }) => {
  const t = useT();
  if (!midia.duracao || !midia.trechos.length) return null;
  const total = midia.duracao;
  const texto = midia.trechos.slice(0, 12).map(([a, b]) => t(`${relogio(a)} a ${relogio(b)}`, `${relogio(a)} to ${relogio(b)}`)).join(", ");
  return (
    <div role="img" aria-label={t(`Trechos tocados: ${texto}`, `Parts played: ${texto}`)} title={texto} className="relative mt-2 h-2 overflow-hidden rounded-sm bg-surface-2">
      {midia.trechos.map(([a, b]) => (
        <span key={a} className="absolute inset-y-0 bg-ink" style={{ left: `${(100 * a) / total}%`, width: `max(2px, ${(100 * (Math.min(b, total) - a)) / total}%)` }} />
      ))}
    </div>
  );
};

const Midia = ({ midia }: { midia: MidiaVista }) => {
  const t = useT();
  const partes: string[] = [];
  if (midia.tipo === "texto") {
    partes.push(
      midia.escondido_segundos > 0
        ? t(`cerca de ${duracao(midia.escondido_segundos)} no outro site`, `about ${duracao(midia.escondido_segundos)} on the other site`)
        : t("marcada como lida", "marked as read")
    );
  } else {
    if (midia.assistido_perc === null) partes.push(t("registro antigo, sem a parte tocada", "older record, without the parts played"));
    else partes.push(t(`${midia.assistido_perc}% de ${midia.duracao ? relogio(midia.duracao) : "?"}`, `${midia.assistido_perc}% of ${midia.duracao ? relogio(midia.duracao) : "?"}`));
    if (!midia.concluido && midia.parou_em) partes.push(t(`parou em ${relogio(midia.parou_em)}`, `stopped at ${relogio(midia.parou_em)}`));
    if (midia.escondido_segundos >= 5) partes.push(t(`mais ${duracao(midia.escondido_segundos)} com a aba escondida`, `plus ${duracao(midia.escondido_segundos)} with the tab hidden`));
  }
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-6">
        <span className="min-w-0 font-medium text-ink">{midia.titulo}</span>
        {midia.tipo !== "texto" && <span className="shrink-0 text-ink">{duracao(midia.segundos)}</span>}
      </div>
      <p className="text-sm text-muted">{partes.join(", ")}</p>
      <LinhaDoTempo midia={midia} />
    </li>
  );
};

const Linha = ({ nome, valor, apoio }: { nome: string; valor: string; apoio?: ReactNode }) => (
  <li className="py-3">
    <div className="flex items-baseline justify-between gap-6">
      <span className="min-w-0 font-medium text-ink">{nome}</span>
      <span className="shrink-0 text-ink">{valor}</span>
    </div>
    {apoio && <p className="text-sm text-muted">{apoio}</p>}
  </li>
);

const Detalhe = ({ modulo, ovas }: { modulo: ModuloEstudado; ovas: OvaState[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const secoes = useMemo(() => modulo.secoes.map((s) => ({ ...s, ova_id: modulo.ova_id, ova_nome: modulo.ova_nome })), [modulo]);
  const titulo = useTitulosDeSecao(secoes, ovas);
  const { leitura } = modulo;
  return (
    <div className="space-y-6 pb-6 pt-2">
      <ul className="divide-y divide-line">
        <Linha
          nome={t("Leitura", "Reading")}
          valor={duracao(leitura.segundos)}
          apoio={[
            t(`${leitura.perc}% do texto apareceu na tela`, `${leitura.perc}% of the text was on screen`),
            (leitura.com_audio ?? 0) >= 60 && t(`${duracao(leitura.com_audio ?? 0)} ouvindo o áudio ao mesmo tempo`, `${duracao(leitura.com_audio ?? 0)} while listening to the audio`),
            leitura.esperado != null && t(`uma leitura corrida leva cerca de ${duracao(leitura.esperado)}`, `a straight read takes about ${duracao(leitura.esperado)}`)
          ].filter(Boolean).join("; ")}
        />
        {modulo.midias.map((m) => <Midia key={m.resource_id} midia={m} />)}
        {modulo.atividades_segundos > 0 && <Linha nome={t("Atividades", "Activities")} valor={duracao(modulo.atividades_segundos)} />}
        {modulo.quiz_segundos > 0 && <Linha nome="Quiz" valor={duracao(modulo.quiz_segundos)} />}
      </ul>
      {secoes.length > 0 && (
        <table className="tab-lista prof-uma">
          <caption className="mb-2 text-left font-semibold text-ink">{t("Leitura por seção", "Reading by section")}</caption>
          <thead>
            <tr>
              <th scope="col">{t("Seção", "Section")}</th>
              <th scope="col" className="dir">{t("Tempo", "Time")}</th>
              <th scope="col" className="dir">{t("Leitura corrida", "Straight read")}</th>
              <th scope="col" className="dir">{t("Vezes", "Visits")}</th>
            </tr>
          </thead>
          <tbody>
            {secoes.map((s) => (
              <tr key={s.section_id}>
                <th scope="row">{titulo(s)}</th>
                <td className="dir" data-col={t("Tempo", "Time")}>{duracao(s.segundos)}</td>
                <td className="dir" data-col={t("Leitura corrida", "Straight read")}>{s.esperado != null ? duracao(s.esperado) : <span className="text-muted">{t("sem dado", "no data")}</span>}</td>
                <td className="dir" data-col={t("Vezes", "Visits")}>{s.visitas.toLocaleString(lang === "en" ? "en-US" : "pt-BR")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
};

const Modulo = ({ modulo, ovas }: { modulo: ModuloEstudado; ovas: OvaState[] }) => {
  const t = useT();
  const [aberto, setAberto] = useState(false);
  // Ler com o podcast tocando está nos dois tempos; no total, conta uma vez.
  const total = modulo.leitura.segundos - (modulo.leitura.com_audio ?? 0) + modulo.atividades_segundos + modulo.quiz_segundos
    + modulo.midias.reduce((s, m) => s + (m.tipo === "texto" ? 0 : m.segundos), 0);
  const ritmo = {
    folheou: t("passou rápido pelo texto", "went through the text quickly"),
    parcial: t("leu parte do texto", "read part of the text"),
    leu: t("leu o texto", "read the text")
  };
  return (
    <li>
      <details className="group" onToggle={(e) => setAberto(e.currentTarget.open)}>
        <summary className="flex min-h-[56px] cursor-pointer list-none items-center gap-4 py-2 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-ink">{modulo.ova_nome}</span>
            <span className="block text-sm text-muted">{[modulo.subject_nome, modulo.leitura.ritmo && ritmo[modulo.leitura.ritmo]].filter(Boolean).join(", ")}</span>
          </span>
          <span className="shrink-0 text-ink">{duracao(total)}</span>
          <ChevronDown size={20} className="shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        {aberto && <Detalhe modulo={modulo} ovas={ovas} />}
      </details>
    </li>
  );
};

export const OndeOTempoFoi = ({ carrega, ovas }: { carrega: () => Promise<AtividadeDoAluno>; ovas: OvaState[] }) => {
  const t = useT();
  const { lang } = useLanguage();
  const [dados, setDados] = useState<AtividadeDoAluno | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let vivo = true;
    setFalhou(false);
    carrega().then((d) => vivo && setDados(d), () => vivo && setFalhou(true));
    return () => {
      vivo = false;
    };
    // `carrega` é uma função nova a cada redesenho de quem usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, tentativa]);

  const [sessoes, mais] = useCorte(dados?.sessoes ?? [], 5, (n) => t(`Mostrar as outras ${n}`, `Show the other ${n}`));
  const local = lang === "en" ? "en-US" : "pt-BR";
  if (falhou) return <ErroDeCarga tentar={() => setTentativa((n) => n + 1)}>{t("Não deu para carregar o tempo de estudo.", "Couldn't load study time.")}</ErroDeCarga>;
  if (!dados) return <p role="status" className="text-muted">{t("Carregando", "Loading")}</p>;
  if (!dados.modulos.length) return <p className="text-muted">{t("Ainda não há estudo registrado.", "No study time recorded yet.")}</p>;

  const { totais } = dados;
  const numero = (s: number, pt: string, en: string) => s > 0 && { valor: duracao(s), rotulo: t(pt, en) };
  return (
    <div className="space-y-8">
      <Numeros
        itens={[
          numero(totais.leitura, "de leitura", "reading"),
          numero(totais.video, "de vídeo", "on videos"),
          numero(totais.audio, "de áudio", "on audio"),
          numero(totais.atividades, "em atividades", "on activities"),
          numero(totais.quiz, "no quiz", "on quizzes")
        ]}
      />
      <ul className="divide-y divide-line border-y border-line">
        {dados.modulos.map((m) => <Modulo key={m.ova_id} modulo={m} ovas={ovas} />)}
      </ul>
      {sessoes.length > 0 && (
        <section aria-labelledby="sessoes">
          <h3 id="sessoes" className="mb-2 text-lg font-semibold text-ink">{t("Últimas sessões de estudo", "Latest study sessions")}</h3>
          <ul className="divide-y divide-line border-y border-line">
            {sessoes.map((s) => (
              <li key={s.inicio} className="flex items-baseline justify-between gap-6 py-3">
                <span className="min-w-0">
                  <span className="block font-medium text-ink">
                    {new Date(s.inicio).toLocaleString(local, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <span className="block text-sm text-muted">
                    {s.modulos.length > 2 ? plural(s.modulos.length, lang, ["módulo", "módulos"], ["module", "modules"]) : s.modulos.join(", ")}
                  </span>
                </span>
                <span className="shrink-0 text-ink">{duracao(s.segundos)}</span>
              </li>
            ))}
          </ul>
          {mais}
        </section>
      )}
      <p className="text-sm text-muted">
        {t("O tempo só corre com a página à vista e em uso. Vídeo pulado ou com a aba escondida não conta como assistido.",
           "Time only runs while the page is visible and in use. Video that is skipped or plays with the tab hidden doesn't count as watched.")}
      </p>
    </div>
  );
};
