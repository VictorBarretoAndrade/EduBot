/*
Rota do dia: o que cabe no tempo que o aluno tem. A cena mostra o caminho: cada minuto
anda e sobe o mesmo tanto, a forma diz o tipo de parada (revisão é um morrinho, leitura é
encosta, atividades são degraus, quiz é paredão) e a cor é a do módulo na montanha. A lista
ao lado traz as mesmas paradas, com o mesmo número: é o equivalente em texto do desenho.
*/
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useLanguage, useT } from "../../i18n";
import { plural } from "../../services/format";
import { Caminhante } from "./Caminhante";
import { anima, corDoModulo, lerp, sorteio, suave, type Trilha } from "./modelo";
import { traco, type Ponto } from "./paisagem";
import {
  TEMPOS,
  andaPara,
  devolveParadas,
  escolheTempo,
  marcaFeitas,
  marcaVistas,
  moduloDa,
  nomesDa,
  paradaFeita,
  tiraParada,
  useRota,
  visiveis,
  type Parada,
  type TipoParada
} from "./rotaDados";
import type { ParadaNaMontanha } from "./Montanha";
import { serraDeFundo, sombraDaBase } from "./terreno";
import "./trilha.css";
import "./rota.css";

interface Base {
  trilhas: Trilha[];
  alunoId: number;
}
/** Falso quando /reviews falhou: sem a lista, não dá para dizer que uma revisão foi feita. */
interface ComRevisoes {
  revisoesOk?: boolean;
}
type Abrir = (href: string) => void;

/** O que se faz na parada; o nome do módulo (ou da competência) é o título dela. */
const useAcaoDaParada = () => {
  const t = useT();
  return (p: Parada) =>
    ({
      revisar: t("Revisão que vence hoje", "Review due today"),
      ler: p.inicio ? t("Continuar a leitura", "Keep reading") : t("Começar a leitura", "Start reading"),
      atividades: t("Atividades", "Activities"),
      quiz: "Quiz"
    })[p.tipo];
};

/** A cor do módulo da parada, a mesma da montanha. */
const corDaParada = (p: Parada, trilhas: Trilha[]) => {
  const achado = moduloDa(p, trilhas);
  return achado ? corDoModulo(p.materiaId, achado.t.modulos.indexOf(achado.m), achado.t.modulos.length) : corDoModulo(p.materiaId, 0, 1);
};

/** Marca como feita a parada que os dados já mostram feita. */
const useDeteccao = (trilhas: Trilha[], paradas: Parada[], revisoesOk: boolean) => {
  useEffect(() => {
    const prontas = paradas.filter((p) => (revisoesOk || p.tipo !== "revisar") && paradaFeita(p, trilhas)).map((p) => p.id);
    if (prontas.length) marcaFeitas(prontas);
  }, [trilhas, paradas, revisoesOk]);
};

/** As paradas da rota, por matéria, para numerar as montanhas. */
export const paradasPorMateria = (paradas: Parada[], feitas: string[], trilhas: Trilha[]): Map<number, ParadaNaMontanha[]> => {
  const mapa = new Map<number, ParadaNaMontanha[]>();
  paradas.forEach((p, i) => {
    const mod = trilhas.find((t) => t.id === p.materiaId)?.modulos.findIndex((m) => m.ova.ova_id === p.ovaId) ?? -1;
    if (mod < 0) return;
    const etapas = trilhas.find((t) => t.id === p.materiaId)!.modulos[mod].etapas;
    const etapa = p.tipo === "revisar" ? null : etapas.findIndex((e) => e.tipo === (p.tipo === "ler" ? "leitura" : p.tipo));
    if (etapa === -1) return;
    mapa.set(p.materiaId, [...(mapa.get(p.materiaId) ?? []), { n: i + 1, mod, etapa, feita: feitas.includes(p.id) }]);
  });
  return mapa;
};

export const SeletorTempo = ({ trilhas, alunoId }: Base) => {
  const t = useT();
  const { tempo } = useRota(alunoId);
  const revisoes = trilhas.reduce((s, x) => s + x.revisoes, 0);
  return (
    <div className="rota-tempo">
      <div>
        <h2 className="h-sec text-ink">{t("Quanto tempo você tem agora?", "How much time do you have right now?")}</h2>
        <p className="mt-1 text-muted">
          {revisoes > 0
            ? t("A rota começa pelo que vence hoje e segue até onde o tempo der.", "Your route starts with what's due today and fills the time you have.")
            : t("Escolha e veja o que cabe nele, na ordem certa.", "Pick one to see what fits, in the right order.")}
        </p>
      </div>
      <div className="rota-escolha">
        {tempo !== null && (
          <button type="button" className="btn-quieto" onClick={() => escolheTempo(trilhas, alunoId, null)}>
            <X size={18} aria-hidden="true" />
            {t("Fechar a rota", "Close route")}
          </button>
        )}
        <div className="seg" role="group" aria-label={t("Tempo disponível", "Available time")}>
          {TEMPOS.map((m) => (
            <button key={m} type="button" aria-pressed={tempo === m} onClick={() => escolheTempo(trilhas, alunoId, tempo === m ? null : m)}>
              {m} min
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/** Desenho do perfil, em px da cena. */
const geometria = (paradas: Parada[], W: number, H: number) => {
  const largo = W >= 520;
  const boneco = largo ? 84 : 62;
  const x0 = boneco * 0.62;
  const x1 = W - 22;
  const y0 = H - (largo ? 92 : 74);
  const teto = boneco + 26;
  const total = paradas.reduce((s, p) => s + p.min, 0) || 1;
  // Rota curta sobe menos: 10 minutos não são a mesma ladeira que 40.
  const y1 = lerp(y0, teto, Math.min(1, 0.45 + total / 70));
  // Largura = minutos, com um mínimo para o número da parada caber no celular.
  const MINIMO = 34;
  const curtas = paradas.filter((p) => ((x1 - x0) * p.min) / total < MINIMO);
  const resto = total - curtas.reduce((s, p) => s + p.min, 0) || 1;
  const larguraDe = (p: Parada) => (curtas.includes(p) ? MINIMO : ((x1 - x0 - curtas.length * MINIMO) * p.min) / resto);
  const sorte = sorteio(77);
  const P: Ponto[] = [[x0, y0]];
  const marcos = [0];
  const PASSOS = 14;
  let x = x0;
  let y = y0;
  let min = 0;
  const eixo = [{ x: x0, min: 0 }];
  paradas.forEach((p) => {
    const dx = larguraDe(p);
    const dy = ((y0 - y1) * p.min) / total;
    const morro = Math.min(dx * 0.3, (y0 - y1) * 0.2);
    for (let j = 1; j <= PASSOS; j++) {
      const f = j / PASSOS;
      const z = j < PASSOS ? (sorte() - 0.5) * 4 : 0;
      let alt = dy * f;
      if (p.tipo === "revisar") alt += morro * Math.sin(Math.PI * f) ** 1.3;
      else if (p.tipo === "atividades") alt = dy * Math.min(1, (Math.floor(f * 3) + Math.min(1, ((f * 3) % 1) * 3)) / 3);
      else if (p.tipo === "quiz") alt = dy * (f < 0.42 ? f * 0.16 : f < 0.6 ? 0.07 + ((f - 0.42) / 0.18) * 0.9 : 0.97 + (f - 0.6) * 0.075);
      P.push([x + dx * f, y - alt + z]);
    }
    x += dx;
    y -= dy;
    min += p.min;
    marcos.push(P.length - 1);
    eixo.push({ x, min });
  });
  if (P.length < 2) P.push([x1, y0]);
  return { largo, boneco, P, marcos, eixo, x0, x1, y0, y1 };
};

const Perfil = ({ paradas, cores, feita, W, H }: { paradas: Parada[]; cores: string[]; feita: boolean[]; W: number; H: number }) => {
  const s = useRota();
  const g = useMemo(() => geometria(paradas, W, H), [paradas, W, H]);
  // O boneco só passa pelas paradas feitas em sequência: não pinta trecho que falta.
  const emSequencia = (ok: (i: number) => boolean) => {
    let n = 0;
    while (n < paradas.length && ok(n)) n++;
    return n;
  };
  const alvo = g.marcos[emSequencia((i) => feita[i])];
  const de = Math.min(alvo, g.marcos[emSequencia((i) => feita[i] && s.vistas.includes(paradas[i].id))]);
  const boneco = useRef<HTMLSpanElement>(null);
  const caminho = useRef<SVGPathElement>(null);
  const [andando, setAndando] = useState(false);
  const desenho = traco(g.P);

  useLayoutEffect(() => {
    const poe = (u: number) => {
      const i = Math.max(0, Math.min(g.P.length - 2, Math.floor(u)));
      const f = u - i;
      const x = lerp(g.P[i][0], g.P[i + 1][0], f);
      const y = lerp(g.P[i][1], g.P[i + 1][1], f);
      if (boneco.current) boneco.current.style.transform = `translate(${Math.max(0, x - g.boneco / 3)}px,${y - g.boneco * 0.965}px)`;
      caminho.current?.setAttribute("d", u <= 0 ? "" : traco([...g.P.slice(0, i + 1), [x, y]]));
    };
    poe(de);
    if (de >= alvo) {
      setAndando(false);
      marcaVistas();
      return;
    }
    setAndando(true);
    return anima(
      1100,
      (k) => poe(lerp(de, alvo, suave(k))),
      () => {
        setAndando(false);
        marcaVistas();
      }
    );
    // `desenho` resume a geometria.
  }, [desenho, de, alvo, g.boneco]);

  /* Terreno: uma fatia por parada, na cor do módulo. */
  const fatias = useMemo(
    () =>
      paradas.map((p, i) => {
        const a = i === 0 ? -10 : g.eixo[i].x;
        // Meio px por cima da vizinha: sem isso aparece um fio de céu entre duas da mesma cor.
        const b = i === paradas.length - 1 ? W + 10 : g.eixo[i + 1].x + 0.6;
        const meio = g.P.slice(g.marcos[i], g.marcos[i + 1] + 1);
        return {
          id: p.id,
          chao: `${traco([[a, H + 4], [a, meio[0][1]], ...meio, [b, meio[meio.length - 1][1]], [b, H + 4]])}Z`
        };
      }),
    [g, paradas, W, H]
  );
  const sombra = useMemo(() => sombraDaBase(W, H, H * 0.78), [W, H]);
  const serra = useMemo(() => serraDeFundo(W, H), [W, H]);

  const festa = !andando && paradas.length > 0 && feita.every(Boolean);
  return (
    <>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
        <defs>
          {fatias.map((f, i) => (
            <clipPath key={f.id} id={`rota-f${i}`}>
              <path d={f.chao} />
            </clipPath>
          ))}
        </defs>
        <path d={serra[0]} fill="var(--serra-1)" />
        <path d={serra[1]} fill="var(--serra-2)" />
        {fatias.map((f, i) => (
          <g key={f.id} clipPath={`url(#rota-f${i})`}>
            <path d={f.chao} fill={cores[i]} />
            <path d={sombra} fill="#14161a" opacity=".12" />
            <path d={f.chao} fill="var(--noite)" />
          </g>
        ))}
        {/* Rodapé escuro só para o eixo de minutos ser lido em qualquer cor de terreno. */}
        <rect x="0" y={H - 30} width={W} height="30" fill="#14161a" opacity=".62" />
        {g.eixo.slice(1, -1).map((e) => (
          <path key={e.min} d={`M${e.x} ${H - 30}v-8`} stroke="#14161a" strokeWidth="2" opacity=".62" />
        ))}
        {g.eixo.map((e, i) => {
          const fim = i === g.eixo.length - 1;
          return (
            <text key={i} className="rota-eixo" x={i === 0 ? 12 : fim ? W - 12 : e.x} y={H - 10} textAnchor={i === 0 ? "start" : fim ? "end" : "middle"}>
              {fim ? `${e.min} min` : e.min}
            </text>
          );
        })}
        <path className="rota-pontilhado" d={desenho} />
        <path ref={caminho} className="rota-andado" />
      </svg>
      {paradas.map((p, i) => {
        const [a, b] = [g.marcos[i], g.marcos[i + 1]];
        const [x, y] = g.P[Math.round((a + b) / 2)];
        return (
          <span key={p.id} className={`tri-num rota-num${feita[i] ? " feita" : ""}`} aria-hidden="true" style={{ transform: `translate(${x}px, ${y + 24}px) translate(-50%, -50%)` }}>
            {i + 1}
          </span>
        );
      })}
      <span ref={boneco} className="tri-boneco">
        <Caminhante pose={festa ? "festa" : "anda"} altura={g.boneco} andando={andando} />
      </span>
    </>
  );
};

export const RotaFaixa = ({ trilhas, alunoId, onAbrir, revisoesOk = true }: Base & ComRevisoes & { onAbrir: Abrir }) => {
  const t = useT();
  const { lang } = useLanguage();
  const acao = useAcaoDaParada();
  const s = useRota(alunoId);
  const paradas = useMemo(() => visiveis(s, trilhas), [s, trilhas]);
  useDeteccao(trilhas, s.tempo ? paradas : [], revisoesOk);
  const cena = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState({ W: 0, H: 0 });
  const aberta = s.tempo !== null && paradas.length > 0;

  useLayoutEffect(() => {
    const el = cena.current;
    if (!el) return;
    const mede = () => setMedida((m) => (m.W === el.clientWidth && m.H === el.clientHeight ? m : { W: el.clientWidth, H: el.clientHeight }));
    mede();
    const ro = new ResizeObserver(mede);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aberta]);

  if (s.tempo === null) return null;

  const feita = paradas.map((p) => s.feitas.includes(p.id));
  const proxima = paradas.find((p) => !s.feitas.includes(p.id));
  const minutos = paradas.reduce((soma, p) => soma + p.min, 0);
  const algumaFeita = feita.some(Boolean);
  const cores = paradas.map((p) => corDaParada(p, trilhas));
  const comeca = (p: Parada) => {
    andaPara(p.id);
    onAbrir(p.href);
  };

  return (
    <section className="rota-faixa" aria-label={t("Rota de hoje", "Today's route")}>
      {paradas.length > 0 && (
        <div ref={cena} className="rota-cena">{medida.W > 0 && <Perfil paradas={paradas} cores={cores} feita={feita} W={medida.W} H={medida.H} />}</div>
      )}
      <div className="rota-painel">
        {paradas.length > 0 && (
          <ol className="rota-paradas">
            {paradas.map((p, i) => {
              const { titulo, materia } = nomesDa(p, trilhas);
              return (
                <li key={p.id} className={feita[i] ? "feita" : undefined}>
                  <span className={`tri-num${feita[i] ? " feita" : ""}`} aria-hidden="true">{i + 1}</span>
                  <span className="rota-texto">
                    <button type="button" onClick={() => comeca(p)} aria-label={`${titulo}. ${acao(p)}, ${materia}`}>{titulo}</button>
                    <span aria-hidden="true">
                      <i style={{ background: cores[i] }} />
                      {acao(p)}, {materia}
                    </span>
                  </span>
                  <span className="rota-min">{feita[i] ? t("Feita", "Done") : `${p.min} min`}</span>
                  {feita[i] ? (
                    <span />
                  ) : (
                    <button type="button" className="rota-tira" title={t("Tirar da rota", "Remove from route")} aria-label={t(`Tirar da rota: ${titulo}`, `Remove from route: ${titulo}`)} onClick={() => tiraParada(p.id)}>
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <div className="rota-pe">
          <div role="status">
            {paradas.length === 0 ? (
              <p>{s.tiradas.length ? t("Você tirou todas as paradas.", "You removed every stop.") : t("Nada cabe na rota agora: você está em dia.", "Nothing to put on the route: you're all caught up.")}</p>
            ) : proxima ? (
              <p>
                <b>{t(`Cerca de ${minutos} min`, `About ${minutos} min`)}</b>{t(" em ", " in ")}{plural(paradas.length, lang, ["parada", "paradas"], ["stop", "stops"])}
              </p>
            ) : (
              <p><b>{t("Rota completa.", "Route complete.")}</b> {t(`Foram cerca de ${minutos} minutos.`, `That was about ${minutos} minutes.`)}</p>
            )}
          </div>
          {proxima && (
            <button type="button" className="btn btn-acc" onClick={() => comeca(proxima)}>
              {algumaFeita ? t("Seguir para a próxima", "Go to the next one") : t("Começar a rota", "Start the route")}
            </button>
          )}
          {s.tiradas.length > 0 && (
            <button type="button" className="btn btn-gh" onClick={devolveParadas}>
              {t("Devolver as que tirei", "Restore removed stops")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

export const RotaDoDia = ({ trilhas, alunoId, onAbrir, revisoesOk }: Base & ComRevisoes & { onAbrir: Abrir }) => (
  <div data-guia="rota" className="rota">
    <SeletorTempo trilhas={trilhas} alunoId={alunoId} />
    <RotaFaixa trilhas={trilhas} alunoId={alunoId} onAbrir={onAbrir} revisoesOk={revisoesOk} />
  </div>
);

export const RotaBarra = ({ trilhas, alunoId, ovaId, onAbrir, onHome, revisoesOk = true }: Base & ComRevisoes & { ovaId: number; onAbrir: Abrir; onHome: () => void }) => {
  const t = useT();
  const acao = useAcaoDaParada();
  const s = useRota(alunoId);
  const paradas = visiveis(s, trilhas);
  const i = paradas.findIndex((p) => p.id === s.emAndamento);
  useDeteccao(trilhas, i >= 0 ? paradas : [], revisoesOk);
  if (s.tempo === null || i < 0) return null;

  const atual = paradas[i];
  const feita = s.feitas.includes(atual.id);
  const depois = paradas.slice(i + 1).find((p) => !s.feitas.includes(p.id));
  // Pular não marca como feita: ela continua na lista da rota, na tela inicial.
  const segue = () => {
    andaPara(depois?.id ?? null);
    if (depois) onAbrir(depois.href);
    else onHome();
  };

  return (
    <div className="rota-barra" role="region" aria-label={t("Rota de hoje", "Today's route")}>
      <span className={`tri-num${feita ? " feita" : ""}`} aria-hidden="true">{i + 1}</span>
      <p role="status">
        <b>{nomesDa(atual, trilhas).titulo}</b>
        <span>
          {t(`Parada ${i + 1} de ${paradas.length}. `, `Stop ${i + 1} of ${paradas.length}. `)}
          {feita ? t("Feita.", "Done.") : t(`${acao(atual)}, cerca de ${atual.min} min.`, `${acao(atual)}, about ${atual.min} min.`)}
        </span>
      </p>
      <button type="button" className="btn-icone" title={t("Sair da rota", "Leave route")} aria-label={t("Sair da rota", "Leave route")} onClick={() => andaPara(null)}>
        <X size={18} aria-hidden="true" />
      </button>
      <div>
        {atual.ovaId !== ovaId && !feita && (
          <button type="button" className="btn btn-gh btn-sm" onClick={() => onAbrir(atual.href)}>
            {t("Ir para a parada", "Go to this stop")}
          </button>
        )}
        {feita ? (
          <button type="button" className="btn btn-pri btn-sm" onClick={segue}>
            {depois ? t("Próxima parada", "Next stop") : t("Terminar a rota", "Finish route")}
          </button>
        ) : (
          depois && (
            <button type="button" className="btn btn-gh btn-sm" onClick={segue}>
              {t("Pular parada", "Skip stop")}
            </button>
          )
        )}
      </div>
    </div>
  );
};
