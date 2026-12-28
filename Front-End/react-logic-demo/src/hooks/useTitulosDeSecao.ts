/* Título de cada seção no conteúdo do módulo: o rastreio só guarda o identificador
   ("regra-da-cadeia"). Sem o conteúdo, o identificador vira texto legível. */
import { useEffect, useState } from "react";
import { useLanguage } from "../i18n";
import { fetchOvaContentFromApi, loadOvaContent } from "../services/ovaContent";
import type { OvaState } from "../services/api";
import { maiuscula } from "../components/professor/situacao";

interface Secao {
  ova_id: number;
  ova_nome: string;
  section_id: string;
}

export const useTitulosDeSecao = (secoes: Secao[], ovas?: OvaState[]) => {
  const { lang } = useLanguage();
  const [titulos, setTitulos] = useState<Record<string, string>>({});
  useEffect(() => {
    let ativo = true;
    const nomes = new Map(secoes.map((s) => [s.ova_id, s.ova_nome]));
    Promise.all(
      [...nomes].map(([id, nome]) => {
        const ova = ovas?.find((o) => o.ova_id === id);
        return (ova ? loadOvaContent(ova, lang) : fetchOvaContentFromApi(id, nome, lang))
          .then((c) => c.sections.flatMap((s) => (s.heading ? [[`${id}/${s.id}`, s.heading] as const] : [])))
          .catch(() => []);
      })
    ).then((r) => ativo && setTitulos(Object.fromEntries(r.flat())));
    return () => {
      ativo = false;
    };
  }, [secoes, ovas, lang]);
  return (s: Secao) => titulos[`${s.ova_id}/${s.section_id}`] ?? maiuscula(s.section_id.replace(/[-_]+/g, " "));
};
