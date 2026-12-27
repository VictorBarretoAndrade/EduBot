/*
"A turma na trilha": a montanha da matéria vista de lado, com um marcador por aluno na
altura do que ele já leu (consumo_percentual, 0 a 100, somando todos os módulos). O eixo é
regular: cada módulo tem a mesma largura e, dentro dele, cada 25% também.

Quem está no mesmo ponto fica empilhado a partir da trilha, com quem precisa de atenção
embaixo. Pilha de mais de três vira "+N", que abre os nomes. Quem precisa de atenção é um
triângulo cheio; os demais, um círculo. Todo aluno é um link para a ficha, com nome,
leitura e situação no texto lido pelo leitor de tela: a lista, em ordem de leitura, é o
equivalente do desenho.
*/
import { useMemo, useState } from "react";
import type { TurmaStudent } from "../../services/api";
import { useLanguage, useT } from "../../i18n";
import { plural } from "../../services/format";
import { clamp, lerp } from "../trilha/modelo";
import { useMedida } from "../trilha/Montanha";
import type { Ponto } from "../trilha/paisagem";
import { alturaEm, linhaDoPerfil, Relevo, type Perfil } from "./Relevo";
import { enumera, iniciais, situacaoDe } from "./situacao";
import "./professor.css";

/** Lado do marcador (o alvo do toque) e quantos cabem em uma pilha. */
const CASA = 44;
const PILHA = 3;

interface Item {
  aluno: TurmaStudent;
  pct: number;
  atencao: boolean;
}
interface Pilha {
  x: number;
  /** Centro do marcador de baixo; os outros sobem de CASA em CASA. */
  y: number;
  visiveis: Item[];
  resto: Item[];
}

/** Quanto uma pilha pode sair do ponto exato para não cobrir a vizinha. */
const DESVIO = 12;

/** Quem lê quase o mesmo fica junto: a pilha anda até DESVIO px e, se não basta, se une à
    vizinha. 0% e 100% não saem do lugar. */
const emPilhas = (itens: Item[], xDe: (pct: number) => number) => {
  let pilhas: { x: number; preso: boolean; itens: Item[] }[] = [];
  for (const i of itens) {
    const ultima = pilhas[pilhas.length - 1];
    if (ultima && ultima.itens[0].pct === i.pct) ultima.itens.push(i);
    else pilhas.push({ x: xDe(i.pct), preso: i.pct === 0 || i.pct === 100, itens: [i] });
  }
  for (;;) {
    const xs = pilhas.map((p) => p.x);
    let perto = 0;
    for (let volta = 0; volta < 24; volta++)
      for (let j = 1; j < pilhas.length; j++) {
        const falta = CASA - (xs[j] - xs[j - 1]);
        if (falta <= 0.01) continue;
        const [a, b] = [pilhas[j - 1], pilhas[j]];
        const parte = a.preso ? 0 : b.preso ? 1 : b.itens.length / (a.itens.length + b.itens.length);
        xs[j - 1] -= falta * parte;
        xs[j] += falta * (1 - parte);
      }
    for (let j = 1; j < pilhas.length; j++) if (!perto || pilhas[j].x - pilhas[j - 1].x < pilhas[perto].x - pilhas[perto - 1].x) perto = j;
    if (!perto || xs.every((x, j) => Math.abs(x - pilhas[j].x) <= DESVIO && (!j || x - xs[j - 1] > CASA - 1))) {
      return pilhas.map((p, j) => ({ ...p, x: xs[j] }));
    }
    const [a, b] = [pilhas[perto - 1], pilhas[perto]];
    const meio = (a.x * a.itens.length + b.x * b.itens.length) / (a.itens.length + b.itens.length);
    const junta = { x: a.preso ? a.x : b.preso ? b.x : meio, preso: a.preso || b.preso, itens: [...a.itens, ...b.itens] };
    pilhas = [...pilhas.slice(0, perto - 1), junta, ...pilhas.slice(perto + 1)];
  }
};

/** Altura do centro para a forma encostar na encosta sem entrar nela. */
const apoio = (pontos: Ponto[], x: number, triangulo: boolean) => {
  let y = Infinity;
  for (let dx = -20; dx <= 20; dx += 2) y = Math.min(y, alturaEm(pontos, x + dx) - (triangulo ? 19 : Math.sqrt(21.5 ** 2 - dx ** 2)));
  return y;
};

const monta = (alunos: TurmaStudent[], subjectId: number, modulos: number, W: number) => {
  const estreito = W < 560;
  const itens = alunos
    .map((aluno): Item => ({ aluno, pct: clamp(Math.round(aluno.consumo_percentual), 0, 100), atencao: situacaoDe(aluno) === "atencao" }))
    .sort((a, b) => a.pct - b.pct || a.aluno.nome.localeCompare(b.aluno.nome));
  const x0 = CASA / 2 + (estreito ? 8 : 18);
  const x1 = W - (estreito ? 44 : Math.max(72, W * 0.09));
  const pilhas = emPilhas(itens, (pct) => lerp(x0, x1, pct / 100)).map((p) => {
    const ordem = [...p.itens].sort((a, b) => Number(b.atencao) - Number(a.atencao));
    const corte = ordem.length > PILHA ? PILHA - 1 : PILHA;
    return { x: p.x, visiveis: ordem.slice(0, corte), resto: ordem.slice(corte) };
  });
  // O céu cresce até caber a pilha mais alta.
  const sobe = estreito ? 130 : 160;
  const tenta = (y1: number): { perfil: Perfil; pontos: Ponto[]; pilhas: Pilha[] } => {
    const perfil: Perfil = { W, H: y1 + sobe + 38, x0, x1, x2: Math.min(W - 6, x1 + CASA / 2 + 4), y0: y1 + sobe, y1 };
    const pontos = linhaDoPerfil(subjectId, perfil, modulos);
    return { perfil, pontos, pilhas: pilhas.map((p) => ({ ...p, y: apoio(pontos, p.x, p.visiveis[0].atencao) })) };
  };
  const cena = tenta(84);
  const topo = Math.min(...cena.pilhas.map((p) => p.y - (p.visiveis.length + (p.resto.length ? 1 : 0) - 0.5) * CASA));
  return topo < 12 ? tenta(84 + 12 - topo) : cena;
};

const Forma = ({ atencao }: { atencao: boolean }) => (
  <svg viewBox="0 0 44 44" aria-hidden="true">{atencao ? <path d={TRIANGULO} /> : <circle cx="22" cy="22" r="20.4" />}</svg>
);

export const TrilhaTurma = ({ alunos, subjectId, modulos = 1 }: {
  alunos: TurmaStudent[];
  subjectId: number;
  /** Quantos módulos a matéria tem (GET /tutor/classes). */
  modulos?: number;
}) => {
  const t = useT();
  const { lang } = useLanguage();
  const [ref, m] = useMedida();
  const [ativo, setAtivo] = useState<number | null>(null);
  /** Pilha com os nomes do "+N" abertos. */
  const [aberta, setAberta] = useState<number | null>(null);
  const W = m?.W ?? 0;
  const n = Math.max(1, modulos);
  const cena = useMemo(() => (W ? monta(alunos, subjectId, n, W) : null), [alunos, subjectId, n, W]);
  const ficha = (i: Item) => `${i.aluno.nome}, ${t(`${i.pct}% lido`, `${i.pct}% read`)}${i.atencao ? `, ${t("precisa de atenção", "needs attention")}` : ""}`;

  let dica: { x: number; y: number; item: Item } | null = null;
  cena?.pilhas.forEach((p) => p.visiveis.forEach((item, k) => { if (item.aluno.student_id === ativo) dica = { x: p.x, y: p.y - k * CASA, item }; }));

  return (
    <section aria-labelledby="na-trilha">
      <h2 id="na-trilha" className="h-sec text-ink">{t("A turma na trilha", "The class on the trail")}</h2>
      <div className="mb-4 mt-1 flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <p className="text-muted">
          {n > 1
            ? t(`Quanto cada aluno já leu, somando os ${n} módulos da matéria.`, `How much each student has read across the course’s ${n} modules.`)
            : t("Quanto cada aluno já leu desta matéria.", "How much of this course each student has read.")}
        </p>
        {cena?.pilhas.some((p) => [...p.visiveis, ...p.resto].some((i) => i.atencao)) && (
          <p className="flex items-center gap-2 text-sm text-ink">
            <svg viewBox="0 0 44 44" className="h-5 w-5 shrink-0 text-ink" aria-hidden="true"><path d={TRIANGULO} fill="currentColor" /></svg>
            {t("Precisa de atenção", "Needs attention")}
          </p>
        )}
      </div>
      {/* A altura entra antes da medida para a página não pular. */}
      <div ref={ref} className="prof-cena" style={{ height: cena?.perfil.H ?? 282 }}>
        {cena && (
          <>
            <Relevo subjectId={subjectId} perfil={cena.perfil} pontos={cena.pontos} modulos={n} trilha className="prof-relevo" />
            <ul>
              {cena.pilhas.map((p, i) => [
                ...p.visiveis.map((item, k) => (
                  <li key={item.aluno.student_id}>
                    <a
                      href={`#/aluno/${item.aluno.student_id}`}
                      className={`prof-marcador${item.atencao ? " atencao" : ""}`}
                      style={{ transform: `translate(${p.x - CASA / 2}px, ${p.y - (k + 0.5) * CASA}px)` }}
                      aria-label={ficha(item)}
                      onPointerEnter={() => setAtivo(item.aluno.student_id)}
                      onPointerLeave={() => setAtivo(null)}
                      onFocus={() => setAtivo(item.aluno.student_id)}
                      onBlur={() => setAtivo(null)}
                    >
                      <Forma atencao={item.atencao} />
                      <span aria-hidden="true">{iniciais(item.aluno.nome)}</span>
                    </a>
                  </li>
                )),
                p.resto.length > 0 && (
                  <li
                    key={`mais-${i}`}
                    onPointerEnter={(e) => e.pointerType === "mouse" && setAberta(i)}
                    onPointerLeave={(e) => e.pointerType === "mouse" && setAberta(null)}
                    onFocus={() => setAberta(i)}
                    onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setAberta(null); }}
                    onKeyDown={(e) => {
                      if (e.key !== "Escape") return;
                      // O foco volta ao "+N" (o que o reabriria) antes de fechar.
                      e.currentTarget.querySelector("button")?.focus();
                      setAberta(null);
                    }}
                  >
                    <button
                      type="button"
                      className="prof-marcador mais"
                      style={{ transform: `translate(${p.x - CASA / 2}px, ${p.y - (p.visiveis.length + 0.5) * CASA}px)` }}
                      aria-expanded={aberta === i}
                      aria-controls={aberta === i ? `mais-${i}` : undefined}
                      aria-label={`${t(`Mais ${p.resto.length} no mesmo ponto`, `${p.resto.length} more at the same point`)}: ${enumera(p.resto.map((r) => r.aluno.nome), t)}`}
                      onClick={() => setAberta(i)}
                    >
                      <Forma atencao={false} />
                      <span aria-hidden="true">+{p.resto.length}</span>
                    </button>
                    {aberta === i && (
                      <ul
                        id={`mais-${i}`}
                        className="prof-dica nomes"
                        style={{
                          top: p.y - (p.visiveis.length + 0.5) * CASA,
                          ...(p.x > W / 2 ? { right: W - p.x + CASA / 2 } : { left: p.x + CASA / 2 }),
                          maxWidth: Math.min(300, (p.x > W / 2 ? p.x : W - p.x) - CASA / 2)
                        }}
                      >
                        {p.resto.map((r) => (
                          <li key={r.aluno.student_id}>
                            <a href={`#/aluno/${r.aluno.student_id}`} aria-label={ficha(r)}>
                              <b>{r.aluno.nome}</b>
                              <span>{t(`${r.pct}% lido`, `${r.pct}% read`)}{r.atencao && `, ${t("precisa de atenção", "needs attention")}`}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )
              ])}
            </ul>
            {dica && <Dica {...(dica as { x: number; y: number; item: Item })} W={W} />}
          </>
        )}
      </div>
      {cena && <Eixo perfil={cena.perfil} modulos={n} nome={(k) => plural(k, lang, ["módulo", "módulos"], ["module", "modules"])} />}
    </section>
  );
};

const Dica = ({ x, y, item, W }: { x: number; y: number; item: Item; W: number }) => {
  const t = useT();
  return (
    <p
      className="prof-dica"
      aria-hidden="true"
      style={{
        maxWidth: Math.min(280, W - 16),
        left: x,
        top: y - CASA / 2 - 6,
        transform: `translate(${x < 140 ? "-24px" : x > W - 140 ? "calc(-100% + 24px)" : "-50%"}, ${y < 86 ? `${CASA + 12}px` : "-100%"})`
      }}
    >
      <b>{item.aluno.nome}</b>
      <span>{t(`${item.pct}% lido`, `${item.pct}% read`)}</span>
    </p>
  );
};

/** Um risco a cada 25% de módulo; o número fica onde um módulo termina. */
const Eixo = ({ perfil: { x0, x1 }, modulos, nome }: { perfil: Perfil; modulos: number; nome: (k: number) => string }) => {
  const larg = (x1 - x0) / modulos;
  // Módulo único: os quartos ganham número. Módulos demais: só os que cabem.
  const quartos = modulos === 1 && larg > 320;
  const pula = Math.ceil(78 / larg);
  return (
    <div className="prof-eixo" aria-hidden="true">
      {Array.from({ length: modulos * 4 + 1 }, (_, i) => {
        const k = i / 4;
        const fim = Number.isInteger(k);
        const numero = quartos || (fim && (k === modulos || (k % pula === 0 && modulos - k >= pula)));
        return (
          <span key={i} className={fim ? "fim" : undefined} style={{ left: lerp(x0, x1, k / modulos) }}>
            {numero && <b>{Math.round((100 * k) / modulos)}%{modulos > 1 && k > 0 && <small>{nome(k)}</small>}</b>}
          </span>
        );
      })}
    </div>
  );
};

/** Triângulo de cantos redondos, 44 × 44; as iniciais ficam na parte larga. */
const TRIANGULO = "M19.2 4.2a3.2 3.2 0 0 1 5.6 0L42 35.6a3.2 3.2 0 0 1-2.8 4.7H4.8A3.2 3.2 0 0 1 2 35.6Z";
