/* Matéria de exemplo (dados fixos) para o login e as boas-vindas: um módulo concluído, um pela metade, um por fazer. */
import type { OvaState } from "../../services/api";
import type { Etapa, EstadoBandeira, ModuloTrilha, Trilha } from "../trilha/modelo";

type T = (pt: string, en: string) => string;

const modulo = (id: number, nome: string, bandeira: EstadoBandeira, leitura: number, resto: number): ModuloTrilha => ({
  ova: { ova_id: id, ova_name: nome } as OvaState,
  bandeira,
  revisoes: [],
  etapas: [
    { tipo: "leitura", p: leitura, href: "" },
    { tipo: "atividades", p: resto, href: "" },
    { tipo: "quiz", p: resto, href: "" }
  ] satisfies Etapa[]
});

/** `p` = quanto da leitura do módulo 2 já foi feito (onde o boneco para). */
export const materiaExemplo = (t: T, p = 0.3): Trilha => ({
  id: 1, // paleta do pico nevado
  nome: t("Cálculo", "Calculus"),
  modulos: [
    modulo(1, t("Limites", "Limits"), "feita", 1, 1),
    modulo(2, t("Derivadas", "Derivatives"), "falta", p, 0),
    modulo(3, t("Integrais", "Integrals"), "falta", 0, 0)
  ],
  posicao: { mod: 1, etapa: 0, p },
  proxima: { mod: 1, etapa: 0 },
  comecou: true,
  noTopo: false,
  revisoes: 0,
  ultimoAcesso: ""
});
