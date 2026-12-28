// Navegador e API de mentira para testar os serviços de rastreio no Node.
import { register } from "node:module";

register(new URL("./resolve.mjs", import.meta.url));

const guarda = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const eventos = () => {
  const l = {};
  return {
    addEventListener: (t, f) => (l[t] ??= new Set()).add(f),
    removeEventListener: (t, f) => l[t]?.delete(f),
    avisa: (t) => [...(l[t] ?? [])].forEach((f) => f())
  };
};
const define = (nome, valor) => Object.defineProperty(globalThis, nome, { value: valor, configurable: true, writable: true });
define("localStorage", guarda());
define("sessionStorage", guarda());
define("window", { ...eventos(), localStorage, sessionStorage, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {} });
define("document", { ...eventos(), visibilityState: "visible", activeElement: null });

/** O que os testes mexem: quem está logado, a rede e o relógio. */
export const mundo = { aluno: 1, rede: "ok", enviados: [], presos: [], agora: 1e6 };
define("mundo", mundo);
performance.now = () => mundo.agora;
Date.now = () => 1.7e12 + mundo.agora;
export const respira = () => new Promise((ok) => setTimeout(ok, 10));

// O relógio de envio dos eventos não pode segurar o processo de teste aberto.
const relogio = globalThis.setInterval;
globalThis.setInterval = (...a) => relogio(...a).unref();
