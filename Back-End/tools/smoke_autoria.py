# -*- coding: utf-8 -*-
"""Smoke ponta a ponta do pipeline de autoria de OVA com o provider de LLM configurado.

Roda, em ordem: esboço, todas as seções, questões, mídia e tradução EN
(`edubot/agent/authoring.py`), mede o tempo de cada etapa e imprime um relatório com
tokens, custo estimado e checagens de qualidade. NÃO persiste rascunho nem publica nada.

Uso (no servidor):
    docker exec ova_back_end python tools/smoke_autoria.py [--json pacote.json] [--verbose]
Local, com provider mock (só para testar o script):
    EDUBOT_LLM_PROVIDER=mock python tools/smoke_autoria.py --permitir-mock

Efeito colateral conhecido: as chamadas reais da LLM gravam linhas `agent_decisions`
(trigger "authoring"), como na autoria normal. São registros legítimos de custo e entram
no teto diário (EDUBOT_AUTHORING_DAILY_BUDGET_USD); o smoke não cria mais nada no banco.

Código de saída: 0 = todas as etapas passaram; 1 = alguma falhou; 2 = provider mock sem
--permitir-mock.
"""
import argparse
import json
import os
import sys
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from edubot.agent import authoring, llm  # noqa: E402
from edubot.services import decisions, ova_schema  # noqa: E402

# US$ por milhão de tokens (entrada, saída). Modelo fora da tabela: custo "?".
PRECOS = (
    ("sonnet-4-6", (3.0, 15.0)),
    ("haiku-4-5", (1.0, 5.0)),
)
MIN_CHARS_SECAO = 300

PLANO_PADRAO = {
    "title": "Qubits e superposição",
    "objective": "Explicar o que é um qubit, representar seu estado na esfera de Bloch e "
                 "calcular probabilidades de medição de um estado em superposição.",
    "assessment": "Prova objetiva com questões conceituais e de cálculo de probabilidades.",
    "topics": ["Bit clássico versus qubit", "Superposição e amplitudes", "Medição e probabilidades"],
    "capacities": ["Diferenciar bit clássico de qubit",
                   "Calcular probabilidades de medição de um qubit"],
    "workload_hours": 2,
}


def preco_do_modelo(model_id):
    mid = str(model_id or "").lower()
    for chave, preco in PRECOS:
        if chave in mid:
            return preco
    return None


class Coletor:
    """Captura tokens/modelo de cada chamada que a autoria registra em record_decision,
    sem depender de ler o banco depois (e ainda repassa ao registro original)."""

    def __init__(self):
        self.chamadas = []
        self._original = None

    def __enter__(self):
        self._original = decisions.record_decision

        def espiao(student, trigger_type, **kw):
            if trigger_type == "authoring":
                self.chamadas.append({"model": kw.get("model_id"),
                                     "in": int(kw.get("input_tokens") or 0),
                                     "out": int(kw.get("output_tokens") or 0)})
            return self._original(student, trigger_type, **kw)

        decisions.record_decision = espiao
        return self

    def __exit__(self, *_):
        decisions.record_decision = self._original

    def totais(self):
        """(tokens_in, tokens_out, custo_usd ou None se algum modelo for desconhecido)."""
        t_in = sum(c["in"] for c in self.chamadas)
        t_out = sum(c["out"] for c in self.chamadas)
        custo, conhecido = 0.0, True
        for c in self.chamadas:
            p = preco_do_modelo(c["model"])
            if p is None:
                if c["in"] or c["out"]:
                    conhecido = False
                continue
            custo += c["in"] / 1e6 * p[0] + c["out"] / 1e6 * p[1]
        return t_in, t_out, (custo if conhecido else None)


def executar(nome, fn, etapas, verbose=False):
    """Roda `fn`, mede o tempo e registra o resultado em `etapas`. Devolve o valor ou None."""
    t0 = time.time()
    try:
        valor = fn()
        etapas.append({"nome": nome, "ok": True, "seg": time.time() - t0})
        return valor
    except Exception as err:  # noqa: BLE001 - o smoke precisa relatar qualquer falha
        etapas.append({"nome": nome, "ok": False, "seg": time.time() - t0,
                       "erro": f"{type(err).__name__}: {err}",
                       "trace": traceback.format_exc() if verbose else None})
        return None


def _textos(obj):
    """Todas as strings (recursivo) de um bloco/estrutura."""
    if isinstance(obj, str):
        yield obj
    elif isinstance(obj, dict):
        for v in obj.values():
            yield from _textos(v)
    elif isinstance(obj, (list, tuple)):
        for v in obj:
            yield from _textos(v)


def _texto_corpo(blocks):
    """Texto legível do corpo de uma seção (ignora campos técnicos como kind/variant)."""
    partes = []
    for b in blocks or []:
        if not isinstance(b, dict):
            continue
        for chave in ("text", "title", "items", "latex"):
            partes.extend(_textos(b.get(chave)))
    return " ".join(partes)


def _norm(s):
    return " ".join(str(s or "").lower().split())


def checar_qualidade(pacote, en):
    """Devolve lista de (rotulo, ok, detalhe) com as checagens de qualidade."""
    res = []
    # 1. "[Exemplo]" remanescente
    n_exemplo = sum(t.count("[Exemplo]") + t.count("[Example]") for t in _textos(
        {k: pacote.get(k) for k in ("outline", "sections", "questions")}))
    res.append(("textos com [Exemplo]", n_exemplo == 0, str(n_exemplo)))

    # 2. Seções vazias ou curtas
    curtas = []
    for sid, corpo in (pacote.get("sections") or {}).items():
        n = len(_texto_corpo((corpo or {}).get("blocks")))
        if n < MIN_CHARS_SECAO:
            curtas.append(f"{sid} ({n} car.)")
    esperadas = [s["id"] for s in pacote["outline"]["sections"]]
    ausentes = [sid for sid in esperadas if sid not in (pacote.get("sections") or {})]
    detalhe = "; ".join(curtas + [f"{a} (não gerada)" for a in ausentes]) or "nenhuma"
    res.append((f"seções vazias/curtas (< {MIN_CHARS_SECAO} car.)", not (curtas or ausentes), detalhe))

    # 3. Questões
    problemas = []
    for i, q in enumerate(pacote.get("questions") or []):
        alts = ova_schema.alternatives_list(q.get("alternatives")) or []
        if q.get("answer") not in ova_schema.LETTERS:
            problemas.append(f"q{i}: sem gabarito válido")
        if len(alts) != 4:
            problemas.append(f"q{i}: {len(alts)} alternativas")
        if len({_norm(a) for a in alts}) != len(alts):
            problemas.append(f"q{i}: alternativas repetidas")
    n_q = len(pacote.get("questions") or [])
    res.append((f"questões ({n_q}) com gabarito/alternativas ok", not problemas and n_q > 0,
                "; ".join(problemas) or ("ok" if n_q else "nenhuma questão")))

    # 4. Tradução com os mesmos campos do PT
    if en is None:
        res.append(("tradução EN com os mesmos campos do PT", False, "sem tradução"))
    else:
        dif = []
        if not str(en.get("title") or "").strip():
            dif.append("title vazio")
        for sid in esperadas:
            orig = ((pacote.get("sections") or {}).get(sid) or {}).get("blocks") or []
            trad = (en.get("sections") or {}).get(sid)
            if trad is None:
                dif.append(f"seção {sid} ausente")
                continue
            if not str(trad.get("heading") or "").strip():
                dif.append(f"{sid}: heading vazio")
            if [b.get("kind") for b in orig] != [b.get("kind") for b in trad.get("blocks") or []]:
                dif.append(f"{sid}: blocos diferentes")
        aceitas = {str(i) for i, q in enumerate(pacote.get("questions") or []) if q.get("accepted", True)}
        if aceitas != set((en.get("questions") or {}).keys()):
            dif.append("questões traduzidas diferem das aceitas")
        for k, q in (en.get("questions") or {}).items():
            if sorted((q.get("alternatives") or {}).keys()) != list(ova_schema.LETTERS):
                dif.append(f"questão {k}: alternativas != a..d")
        novas = {c["ref"] for c in pacote["outline"]["competencies"] if c.get("new")}
        if novas != set((en.get("competencies") or {}).keys()):
            dif.append("competências novas traduzidas diferem")
        res.append(("tradução EN com os mesmos campos do PT", not dif, "; ".join(dif) or "ok"))
    return res


def rodar(plano, materia, verbose=False):
    """Executa o pipeline. Devolve (etapas, pacote, en, coletor)."""
    etapas = []
    assunto = {"subject_id": None, "name": materia, "competencies": []}
    pacote = {"outline": None, "sections": {}, "questions": [], "media": []}
    en = None
    with Coletor() as col:
        outline = executar("esboço", lambda: authoring.generate_outline(plano, None, assunto), etapas, verbose)
        if outline is None:
            for nome in ("seções", "questões", "mídia", "tradução"):
                etapas.append({"nome": nome, "ok": False, "seg": 0.0, "erro": "pulada (esboço falhou)"})
            return etapas, pacote, en, col
        pacote["outline"] = outline
        for sec in outline["sections"]:
            corpo = executar(f"seção {sec['id']}",
                             lambda s=sec: authoring.generate_section(plano, outline, s["id"], None),
                             etapas, verbose)
            if corpo is not None:
                pacote["sections"][sec["id"]] = corpo
        qs = executar("questões",
                      lambda: authoring.generate_questions(plano, outline, pacote["sections"], None),
                      etapas, verbose)
        pacote["questions"] = qs or []
        media = executar("mídia", lambda: authoring.suggest_media(plano, outline), etapas, verbose)
        pacote["media"] = media or []
        if qs is None or not pacote["sections"]:
            etapas.append({"nome": "tradução", "ok": False, "seg": 0.0,
                           "erro": "pulada (faltam seções ou questões)"})
        else:
            en = executar("tradução", lambda: authoring.translate_package(pacote), etapas, verbose)
            pacote["en"] = en
    return etapas, pacote, en, col


def imprimir_relatorio(etapas, pacote, en, col, plano, verbose=False):
    print("=" * 72)
    print("  SMOKE DA AUTORIA DE OVA")
    print("=" * 72)
    print(f"Provider: {llm.PROVIDER}   Aula: {plano['title']}")
    print("\nEtapas")
    for e in etapas:
        marca = "ok  " if e["ok"] else "ERRO"
        print(f"  [{marca}] {e['nome']:<28} {e['seg']:7.1f} s")
        if not e["ok"]:
            print(f"         {e.get('erro')}")
            if e.get("trace"):
                print(e["trace"])
    total = sum(e["seg"] for e in etapas)
    print(f"  Tempo total: {total:.1f} s")

    t_in, t_out, custo = col.totais()
    modelos = sorted({str(c["model"]) for c in col.chamadas})
    print("\nTokens e custo")
    print(f"  Chamadas registradas: {len(col.chamadas)}   Modelos: {', '.join(modelos) or '-'}")
    print(f"  Entrada: {t_in}   Saída: {t_out}")
    print("  Custo estimado: " + (f"US$ {custo:.4f}" if custo is not None else "?")
          + ("" if custo is not None else "  (modelo fora da tabela de preços)"))

    if pacote.get("outline"):
        print("\nQualidade")
        for rotulo, ok, detalhe in checar_qualidade(pacote, en):
            print(f"  [{'ok  ' if ok else 'ATENÇÃO'}] {rotulo}: {detalhe}")
        print("\nMídia sugerida")
        if not pacote["media"]:
            print("  (nenhum link: sem chave do YouTube/rede, ou nada encontrado)")
        for m in pacote["media"]:
            print(f"  - [{m.get('source') or '?'}] {m.get('title')} -> {m.get('url')}")
    print()


def main(argv=None):
    ap = argparse.ArgumentParser(description="Smoke ponta a ponta da autoria de OVA.")
    ap.add_argument("--titulo", help="título da aula")
    ap.add_argument("--objetivo", help="objetivo da aula")
    ap.add_argument("--materia", default="Computação Quântica", help="nome da matéria")
    ap.add_argument("--json", metavar="CAMINHO", help="salva o pacote gerado completo")
    ap.add_argument("--permitir-mock", action="store_true", help="aceita o provider mock (teste local)")
    ap.add_argument("--verbose", action="store_true", help="imprime o stack trace das falhas")
    args = ap.parse_args(argv)

    for fluxo in (sys.stdout, sys.stderr):
        try:
            fluxo.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, ValueError):
            pass

    if getattr(llm, "PROVIDER", "mock") == "mock" and not args.permitir_mock:
        print("O smoke é para provider real (EDUBOT_LLM_PROVIDER diferente de mock). "
              "Use --permitir-mock só para testar o script.")
        return 2

    plano = dict(PLANO_PADRAO)
    if args.titulo:
        plano["title"] = args.titulo
    if args.objetivo:
        plano["objective"] = args.objetivo

    etapas, pacote, en, col = rodar(plano, args.materia, args.verbose)
    imprimir_relatorio(etapas, pacote, en, col, plano, args.verbose)

    if args.json:
        t_in, t_out, custo = col.totais()
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump({"provider": llm.PROVIDER, "plano": plano, "pacote": pacote,
                       "etapas": [{k: v for k, v in e.items() if k != "trace"} for e in etapas],
                       "tokens": {"entrada": t_in, "saida": t_out, "custo_usd": custo}},
                      f, ensure_ascii=False, indent=2, default=str)
        print(f"Pacote salvo em {args.json}")
    return 0 if all(e["ok"] for e in etapas) else 1


if __name__ == "__main__":
    sys.exit(main())
