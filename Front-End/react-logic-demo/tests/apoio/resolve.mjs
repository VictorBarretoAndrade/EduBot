// O Vite aceita import sem extensão; o Node não. E a API vira a de mentira.
export async function resolve(alvo, contexto, proximo) {
  if (contexto.parentURL?.includes("/src/services/") && alvo.startsWith("./")) {
    if (alvo === "./api") return { url: new URL("./api.mjs", import.meta.url).href, shortCircuit: true };
    if (!alvo.endsWith(".ts")) return proximo(`${alvo}.ts`, contexto);
  }
  return proximo(alvo, contexto);
}
