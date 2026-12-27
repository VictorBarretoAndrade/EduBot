# MELHORIA (Roteiro Cena 4) — Recomendação de conteúdo EXTERNO.
#
# Além de remediar com o banco interno, o EduBot sugere materiais de fora da
# plataforma (artigos científicos) por competência, atendendo ao "explorar bases
# de dados científicas" do roteiro.
#
# Usa a API pública da Crossref (sem chave) — apenas leitura, com timeout curto e
# cache em memória por consulta. Se a rede falhar ou o sistema estiver em modo
# offline/mock (Plano B do Hackathon), devolve instantaneamente um catálogo
# pequeno e conferido (vazio para as áreas sem artigo confiável).
import json
import os
import urllib.parse
import urllib.request

from edubot.agent import llm

CROSSREF_URL = "https://api.crossref.org/works"
TIMEOUT_S = 4
# "mailto" é a etiqueta de boa cidadania pedida pela Crossref (pool educado).
USER_AGENT = "EduBot/1.0 (mailto:edubot@example.edu)"

_cache = {}

# Catálogo offline (modo mock / sem internet). Cada DOI foi conferido na Crossref em
# 26/12/2026: título, fonte e ano são os do registro. Só entra o que é SOBRE a matéria;
# sem artigo confiável, a lista fica vazia e a tela esconde a seção. Nunca complete
# este catálogo de memória: três referências inventadas saíram daqui nessa conferência.
_OFFLINE_CATALOG = {
    "quant": [
        {
            "titulo": "Quantum Computation and Quantum Information",
            "url": "https://doi.org/10.1017/CBO9780511976667",
            "fonte": "Cambridge University Press",
            "ano": 2012,
        },
        {
            "titulo": "Quantum supremacy using a programmable superconducting processor",
            "url": "https://doi.org/10.1038/s41586-019-1666-5",
            "fonte": "Nature",
            "ano": 2019,
        },
        {
            "titulo": "A variational eigenvalue solver on a photonic quantum processor",
            "url": "https://doi.org/10.1038/ncomms5213",
            "fonte": "Nature Communications",
            "ano": 2014,
        },
    ],
    "nuvem": [
        {
            "titulo": "A view of cloud computing",
            "url": "https://doi.org/10.1145/1721654.1721672",
            "fonte": "Communications of the ACM",
            "ano": 2010,
        },
        {
            "titulo": "The NIST definition of cloud computing",
            "url": "https://doi.org/10.6028/NIST.SP.800-145",
            "fonte": "National Institute of Standards and Technology",
            "ano": 2011,
        },
    ],
}


def _offline_fallback(query, limit=3):
    q = (query or "").lower()
    if any(k in q for k in ("quânt", "quant", "qubit", "superpos", "emaranh")):
        items = _OFFLINE_CATALOG["quant"]
    elif any(k in q for k in ("nuvem", "cloud", "iaas", "paas", "saas", "aws", "azure", "servidor")):
        items = _OFFLINE_CATALOG["nuvem"]
    else:
        items = []
    return [dict(x) for x in items[:limit]]


def search_external(query, limit=3):
    """Busca artigos científicos relacionados a `query`. Retorna uma lista de
    dicts {titulo, url, fonte, ano} (no máximo `limit`)."""
    query = (query or "").strip()
    if not query:
        return []

    key = (query.lower(), limit)
    if key in _cache:
        return _cache[key]

    # Em modo offline explícito ou provider mock, responde em <1ms sem tentar rede
    offline_mode = os.getenv("EDUBOT_OFFLINE", "0").lower() in ("1", "true", "on", "yes")
    if offline_mode or not llm.is_real():
        out = _offline_fallback(query, limit=limit)
        _cache[key] = out
        return out

    params = urllib.parse.urlencode({
        "query.bibliographic": query,
        "rows": limit,
        "select": "title,URL,published,container-title",
    })
    req = urllib.request.Request(f"{CROSSREF_URL}?{params}", headers={"User-Agent": USER_AGENT})

    out = []
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
            data = json.loads(resp.read().decode("utf-8", "ignore"))
        for item in data.get("message", {}).get("items", []):
            titulo = (item.get("title") or [None])[0]
            if not titulo:
                continue
            ano = None
            published = item.get("published") or {}
            parts = published.get("date-parts") or [[None]]
            if parts and parts[0]:
                ano = parts[0][0]
            fonte = (item.get("container-title") or ["Crossref"])[0]
            out.append({
                "titulo": titulo,
                "url": item.get("URL"),
                "fonte": fonte,
                "ano": ano,
            })
    except Exception as err:  # noqa: BLE001 — fonte externa cai no catálogo curado offline
        print(f"[external_sources] Crossref indisponível ({err}); usando catálogo curado offline.")
        out = _offline_fallback(query, limit=limit)

    if not out:
        out = _offline_fallback(query, limit=limit)

    _cache[key] = out
    return out