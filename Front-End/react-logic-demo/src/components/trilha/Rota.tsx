/*
Rota do dia: o seletor de tempo, a faixa com o perfil da trilha (largura = tempo,
inclinação = esforço, bandeira = fim da parada) e a barra fina dentro do módulo.
A lista de paradas é o equivalente em texto do desenho.
*/
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { Caminhante } from "./Caminhante";
import { anima, lerp, sorteio, suave, type Trilha } from "./modelo";
import {
  TEMPOS,
  andaPara,
  devolveParadas,
  escolheTempo,
  marcaFeitas,
  marcaVistas,
  nomesDa,
  paradaFeita,
  tiraParada,
  useRota,
  visiveis,
  type Motivo,
  type Parada,
  type TipoParada
} from "./rotaDados";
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

const useNomeDaParada = () => {
  const t = useT();
  // A leitura pode não caber inteira no tempo: o verbo diz se é começo ou continuação.
  return (tipo: TipoParada, titulo: string, inicio = 0) =>
    ({
      revisar: t(`Revisar ${titulo}`, `Review ${titulo}`),
      ler: inicio > 0 ? t(`Continuar ${titulo}`, `Continue ${titulo}`) : t(`Começar ${titulo}`, `Start ${titulo}`),
      atividades: t(`Atividades de ${titulo}`, `${titulo} activities`),
      quiz: t(`Quiz de ${titulo}`, `${titulo} quiz`)
    })[tipo];
};

/** Marca como feita a parada que os dados já mostram feita. */
const useDeteccao = (trilhas: Trilha[], paradas: Parada[], revisoesOk: boolean) => {
  useEffect(() => {
    const prontas = paradas.filter((p) => (revisoesOk || p.tipo !== "revisar") && paradaFeita(p, trilhas)).map((p) => p.id);
    if (prontas.length) marcaFeitas(prontas);
  }, [trilhas, paradas, revisoesOk]);
};

export const SeletorTempo = ({ trilhas, alunoId }: Base) => {
  const t = useT();
  const { tempo } = useRota(alunoId);
  return (
    <div className="rota-tempo">
      <h2 className="h-sec">{t("Quanto tempo você tem agora?", "How much time do you have right now?")}</h2>
      <div className="rota-tempos" role="group" aria-label={t("Tempo disponível", "Available time")}>
        {TEMPOS.map((m) => (
          <button key={m} type="button" aria-pressed={tempo === m} onClick={() => escolheTempo(trilhas, alunoId, tempo === m ? null : m)}>
            {m} min
          </button>
        ))}
      </div>
    </div>
  );
};

/** Desenho do perfil, em px do contêiner. */
const geometria = (paradas: Parada[], tempo: number, largura: number) => {
  const largo = largura >= 600;
  const altura = largo ? 260 : 200;
  const boneco = largo ? 88 : 66;
  const margem = largo ? 24 : 32;
  const larg = Math.max(0, largura - margem - 24);
  const y0 = altura - 26;
  const y1 = boneco + 8;
  const teto = Math.min(1, 0.4 + tempo / 50);
  const peso = (p: Parada) => 4 + p.min * 0.6;
  const total = paradas.reduce((s, p) => s + peso(p), 0) || 1;
  const subida = paradas.reduce((s, p) => s + p.esforco, 0) || 1;
  const sorte = sorteio(77);
  const P: [number, number][] = [[margem, y0]];
  const marcos = [0];
  let x = 0;
  let y = 0;
  paradas.forEach((p) => {
    const dx = peso(p) / total;
    const dy = p.esforco / subida;
    for (let j = 1; j <= 8; j++) {
      const f = j / 8;
      const g = p.tipo === "quiz" ? f ** 1.7 : f ** 1.15;
      const z = j < 8 ? (sorte() - 0.5) * 7 : 0;
      P.push([margem + (x + dx * f) * larg, lerp(y0, y1 + (1 - teto) * (y0 - y1), y + dy * g) + z]);
    }
    x += dx;
    y += dy;
    marcos.push(P.length - 1);
  });
  if (P.length < 2) P.push([margem + larg, y0]);
  const longe: [number, number][] = [];
  for (let q = -10; q <= largura + 24; q += 14) {
    longe.push([q, altura * 0.86 - altura * 0.4 * Math.abs(Math.sin(q / 330 + 1)) - altura * 0.1 * Math.abs(Math.sin(q / 97))]);
  }
  return { largo, altura, boneco, P, marcos, longe, colunas: paradas.map((p) => `minmax(0,${peso(p)}fr)`).join(" ") };
};

const linha = (p: [number, number][]) => p.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");

const Perfil = ({ paradas, feita, tempo, largura }: { paradas: Parada[]; feita: boolean[]; tempo: number; largura: number }) => {
  const s = useRota();
  const g = geometria(paradas, tempo, largura);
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
  const desenho = linha(g.P);

  useLayoutEffect(() => {
    const poe = (u: number) => {
      const i = Math.max(0, Math.min(g.P.length - 2, Math.floor(u)));
      const f = u - i;
      const x = lerp(g.P[i][0], g.P[i + 1][0], f);
      const y = lerp(g.P[i][1], g.P[i + 1][1], f);
      if (boneco.current) boneco.current.style.transform = `translate(${Math.max(0, x - g.boneco / 3)}px,${y - g.boneco * 0.965}px)`;
      caminho.current?.setAttribute("d", u <= 0 ? "" : linha([...g.P.slice(0, i + 1), [x, y]]));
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

  const festa = !andando && paradas.length > 0 && feita.every(Boolean);
  return (
    <div className="rota-perfil" style={{ height: g.altura }}>
      <svg width="100%" height={g.altura} viewBox={`0 0 ${largura} ${g.altura}`} preserveAspectRatio="none" aria-hidden="true">
        <path className="rota-serra" d={`${linha([[-10, g.altura], ...g.longe, [largura + 24, g.altura]])}Z`} />
        <path className="rota-rocha" d={`${linha([[-10, g.altura + 2], [-10, g.P[0][1] + 4], ...g.P, [largura + 10, g.P[g.P.length - 1][1] + 16], [largura + 10, g.altura + 2]])}Z`} />
        <path className="rota-pontilhado" d={desenho} />
        <path ref={caminho} className="rota-andado" />
        {paradas.map((p, i) => {
          const [x, y] = g.P[g.marcos[i + 1]];
          return (
            <g key={p.id} transform={`translate(${x} ${y})`}>
              <path className="rota-mastro" d="M0 0V-42" />
              <path className={`rota-bandeira${feita[i] ? " feita" : ""}`} d="M-1-42L-28-33L-1-24Z" />
            </g>
          );
        })}
      </svg>
      <span ref={boneco} className="tri-boneco">
        <Caminhante pose={festa ? "festa" : "anda"} altura={g.boneco} andando={andando} />
      </span>
    </div>
  );
};

export const RotaFaixa = ({ trilhas, alunoId, onAbrir, revisoesOk = true }: Base & ComRevisoes & { onAbrir: Abrir }) => {
  const t = useT();
  const nome = useNomeDaParada();
  const s = useRota(alunoId);
  const paradas = visiveis(s, trilhas);
  useDeteccao(trilhas, s.tempo ? paradas : [], revisoesOk);
  const caixa = useRef<HTMLElement>(null);
  const [largura, setLargura] = useState(0);
  const aberta = s.tempo !== null;

  useLayoutEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const mede = () => setLargura(el.clientWidth);
    mede();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(mede);
    ro.observe(el);
    return () => ro.disconnect();
  }, [aberta]);

  if (s.tempo === null) return null;

  const feita = paradas.map((p) => s.feitas.includes(p.id));
  const proxima = paradas.find((p) => !s.feitas.includes(p.id));
  const minutos = paradas.reduce((soma, p) => soma + p.min, 0);
  const algumaFeita = feita.some(Boolean);
  // Lista quando as colunas ficariam estreitas demais para o texto.
  const emColunas = largura >= 600 && largura / Math.max(1, paradas.length) >= 140;
  const motivo: Record<Motivo, string> = {
    revisao: t("A revisão vence hoje", "Review is due today"),
    continuar: t("É o seu próximo passo", "This is your next step"),
    seguinte: t("Vem logo depois", "Comes right after"),
    outra: t("Para não parar esta matéria", "Keeps this course moving")
  };
  const comeca = (p: Parada) => {
    andaPara(p.id);
    onAbrir(p.href);
  };

  return (
    <section ref={caixa} className="rota-faixa" aria-label={t("Rota de hoje", "Today's route")}>
      {paradas.length > 0 && largura > 0 && <Perfil paradas={paradas} feita={feita} tempo={s.tempo} largura={largura} />}
      <div className="rota-chao">
        {paradas.length > 0 && (
          <ol
            className={`rota-paradas${emColunas ? " colunas" : ""}`}
            style={emColunas ? { gridTemplateColumns: geometria(paradas, s.tempo, largura).colunas } : undefined}
          >
            {paradas.map((p, i) => {
              const { titulo, materia } = nomesDa(p, trilhas);
              const rotulo = nome(p.tipo, titulo, p.inicio);
              return (
                <li key={p.id} className={`rota-parada${feita[i] ? " feita" : ""}`}>
                  <span className="rota-min">{feita[i] ? t("Feita", "Done") : t(`cerca de ${p.min} min`, `about ${p.min} min`)}</span>
                  <b>{rotulo}</b>
                  <span>{materia}</span>
                  {!feita[i] && (
                    <>
                      <span>{motivo[p.motivo]}</span>
                      <button type="button" className="rota-link" aria-label={t(`Tirar da rota: ${rotulo}`, `Remove from route: ${rotulo}`)} onClick={() => tiraParada(p.id)}>
                        {t("Tirar da rota", "Remove from route")}
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        )}
        <div className="rota-pe">
          {proxima && (
            <button type="button" className="btn btn-acc rota-comeca" onClick={() => comeca(proxima)}>
              {algumaFeita ? t("Seguir para a próxima", "Go to the next one") : t("Começar a rota", "Start the route")}
            </button>
          )}
          <div role="status">
            {paradas.length === 0 ? (
              <p className="rota-grande">
                {s.tiradas.length ? t("Você tirou todas as paradas.", "You removed every stop.") : t("Você está em dia.", "You're all caught up.")}
              </p>
            ) : proxima ? (
              <p>
                {paradas.length === 1 ? t("1 parada", "1 stop") : t(`${paradas.length} paradas`, `${paradas.length} stops`)}
                {t(`, cerca de ${minutos} minutos. Quanto mais íngreme o trecho, mais esforço.`, `, about ${minutos} minutes. The steeper the stretch, the more effort.`)}
              </p>
            ) : (
              <p className="rota-grande">{t(`Rota completa. Foram cerca de ${minutos} minutos.`, `Route complete. That was about ${minutos} minutes.`)}</p>
            )}
          </div>
          {s.tiradas.length > 0 && (
            <button type="button" className="rota-link" onClick={devolveParadas}>
              {t("Devolver as que tirei", "Restore removed stops")}
            </button>
          )}
        </div>
      </div>
    </section>
  );
};

export const RotaDoDia = ({ trilhas, alunoId, onAbrir, revisoesOk }: Base & ComRevisoes & { onAbrir: Abrir }) => (
  <div className="rota">
    <SeletorTempo trilhas={trilhas} alunoId={alunoId} />
    <RotaFaixa trilhas={trilhas} alunoId={alunoId} onAbrir={onAbrir} revisoesOk={revisoesOk} />
  </div>
);

export const RotaBarra = ({ trilhas, alunoId, ovaId, onAbrir, onHome, revisoesOk = true }: Base & ComRevisoes & { ovaId: number; onAbrir: Abrir; onHome: () => void }) => {
  const t = useT();
  const nome = useNomeDaParada();
  const s = useRota(alunoId);
  const paradas = visiveis(s, trilhas);
  const i = paradas.findIndex((p) => p.id === s.emAndamento);
  useDeteccao(trilhas, i >= 0 ? paradas : [], revisoesOk);
  if (s.tempo === null || i < 0) return null;

  const atual = paradas[i];
  const feita = s.feitas.includes(atual.id);
  const rotulo = nome(atual.tipo, nomesDa(atual, trilhas).titulo, atual.inicio);
  const texto =
    t(`Rota de hoje, parada ${i + 1} de ${paradas.length}: `, `Today's route, stop ${i + 1} of ${paradas.length}: `) +
    `${rotulo}, ${feita ? t("feita", "done") : t(`cerca de ${atual.min} min`, `about ${atual.min} min`)}`;
  const conclui = () => {
    marcaFeitas([atual.id]);
    const falta = (p: Parada) => p.id !== atual.id && !s.feitas.includes(p.id);
    const prox = paradas.slice(i + 1).find(falta) ?? paradas.find(falta);
    andaPara(prox?.id ?? null);
    if (prox) onAbrir(prox.href);
    else onHome();
  };

  return (
    <div className="rota-barra" role="region" aria-label={t("Rota de hoje", "Today's route")}>
      <p role="status" title={texto}>{texto}</p>
      <div>
        {atual.ovaId !== ovaId && !feita && (
          <button type="button" className="btn btn-gh btn-sm" onClick={() => onAbrir(atual.href)}>
            {t("Ir para a parada", "Go to this stop")}
          </button>
        )}
        <button type="button" className="btn btn-acc btn-sm" onClick={conclui}>
          {feita ? t("Seguir", "Continue") : t("Concluir parada", "Finish stop")}
        </button>
        <button type="button" className="btn btn-gh btn-sm" onClick={() => andaPara(null)}>
          {t("Sair da rota", "Leave route")}
        </button>
      </div>
    </div>
  );
};
