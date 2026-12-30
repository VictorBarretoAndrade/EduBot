// Um React mínimo, só com o que os ganchos da sala usam: roda o gancho de verdade, sem tela.
import { register } from "node:module";

register("data:text/javascript," + encodeURIComponent(`
const modulo = (c) => ({ url: "data:text/javascript," + encodeURIComponent(c), shortCircuit: true });
const TROCAS = {
  react: "const G=globalThis; export const useState=(i)=>G.H.state(i); export const useRef=(i)=>G.H.ref(i); export const useCallback=(f,d)=>G.H.memo(()=>f,d); export const useMemo=(f,d)=>G.H.memo(f,d); export const useEffect=(f,d)=>G.H.effect(f,d);",
  "../services/api": "const A=globalThis.api; export const apiUrl=(u)=>u; export class ApiError extends Error{constructor(s){super();this.status=s}} export const TutorMessage=0,TutorSource=0; export const synthesizeSpeech=(...a)=>A.falar(...a); export const tutorChat=(...a)=>A.chat(...a); export const tutorChatStream=(...a)=>A.fluxo(...a);",
  "../services/storage": "export const safeGet=()=>null; export const safeSet=()=>{};",
  "../i18n": "export const useT=()=>(pt)=>pt; export const useLanguage=()=>({lang:'pt'});"
};
export async function resolve(alvo, contexto, proximo) {
  if (contexto.parentURL?.includes("/src/")) {
    if (TROCAS[alvo]) return modulo(TROCAS[alvo]);
    if (alvo.startsWith(".") && !alvo.endsWith(".ts")) return proximo(alvo + ".ts", contexto);
  }
  return proximo(alvo, contexto);
}`));

/** O que cada teste troca: a voz do servidor, o chat e o fluxo da resposta. */
export const api = (globalThis.api = { falar: async () => ({ available: false }), chat: null, fluxo: null });

export function monta(gancho) {
  const vagas = [];
  let i = 0, efeitos = [], agendado = false;
  const h = { atual: null };
  const mudou = (a, b) => !a || !b || a.some((x, k) => !Object.is(x, b[k]));
  const desenha = () => {
    agendado = false; i = 0; efeitos = [];
    globalThis.H = {
      state(inicial) {
        const k = i++;
        const s = (vagas[k] ??= { v: typeof inicial === "function" ? inicial() : inicial });
        s.set ??= (n) => {
          const v = typeof n === "function" ? n(s.v) : n;
          if (Object.is(v, s.v)) return;
          s.v = v;
          if (!agendado) { agendado = true; setImmediate(desenha); }
        };
        return [s.v, s.set];
      },
      ref(inicial) { return (vagas[i++] ??= { current: inicial }); },
      memo(f, d) { const k = i++; if (!vagas[k] || mudou(vagas[k].d, d)) vagas[k] = { d, v: f() }; return vagas[k].v; },
      effect(f, d) { const k = i++; if (!vagas[k] || mudou(vagas[k].d, d)) efeitos.push([k, f, d]); }
    };
    h.atual = gancho();
    for (const [k, f, d] of efeitos) { vagas[k]?.limpa?.(); vagas[k] = { d, limpa: f() }; }
  };
  desenha();
  return h;
}
export const espera = (ms = 20) => new Promise((ok) => setTimeout(ok, ms));
