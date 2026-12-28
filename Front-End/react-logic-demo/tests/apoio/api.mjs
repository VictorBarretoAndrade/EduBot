const { mundo } = globalThis;
export class ApiError extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}
export const getSession = () => (mundo.aluno ? { student_id: mundo.aluno } : null);
export const getToken = () => (mundo.aluno ? "t" : null);
export const request = async (path, { body, keepalive }) => {
  if (mundo.rede === "fora") throw new TypeError("sem rede");
  mundo.enviados.push({ path, body, keepalive: !!keepalive });
  if (mundo.rede === "lenta") await new Promise((ok) => mundo.presos.push(ok));
  return {};
};
export const postEvents = async () => ({});
export const LearningEventInput = undefined;
