"""Busca de conteúdo REAL para os OVAs gerados (vídeos, leituras e artigos).

Nunca inventa URL: só devolve itens que vieram de uma API pública.
  - YouTube Data API v3 (só com EDUBOT_YOUTUBE_API_KEY);
  - Wikipedia (REST, sem chave);
  - Crossref, via agent/external_sources.search_external.

Tudo com urllib, timeout curto, cache em memória e NUNCA levanta exceção: erro
de rede ou resposta estranha vira lista vazia. EDUBOT_CONTENT_SEARCH=off desliga
a rede (usado nos testes).
"""
import html
import json
import logging
import os
import re
import urllib.parse
import urllib.request

logger = logging.getLogger("edubot.content_search")

TIMEOUT_S = 5
USER_AGENT = "Mozilla/5.0 (compatible; OvaContentSearch/1.0)"
YOUTUBE_URL = "https://www.googleapis.com/youtube/v3/search"

_cache = {}


def _enabled():
    return os.getenv("EDUBOT_CONTENT_SEARCH", "on").strip().lower() not in ("off", "0", "false", "no")


def clear_cache():
    _cache.clear()


def _get_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=TIMEOUT_S) as resp:
        return json.loads(resp.read().decode("utf-8", "ignore"))


def _clean(text):
    text = re.sub(r"<[^>]+>", "", str(text or ""))
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def _lang(lang):
    return "en" if str(lang or "").lower().startswith("en") else "pt"


def search_videos(query, lang="pt", limit=3):
    """Vídeos do YouTube. Sem EDUBOT_YOUTUBE_API_KEY (ou sem rede), devolve []."""
    query = (query or "").strip()
    key = os.getenv("EDUBOT_YOUTUBE_API_KEY", "").strip()
    if not query or not key or not _enabled():
        return []
    lang = _lang(lang)
    ck = ("video", query.lower(), lang, limit)
    if ck in _cache:
        return [dict(x) for x in _cache[ck]]
    out = []
    try:
        params = urllib.parse.urlencode({
            "part": "snippet", "type": "video", "safeSearch": "strict",
            "relevanceLanguage": lang, "maxResults": limit, "q": query, "key": key,
        })
        data = _get_json(f"{YOUTUBE_URL}?{params}")
        for item in (data.get("items") or [])[:limit]:
            vid = (item.get("id") or {}).get("videoId")
            snip = item.get("snippet") or {}
            title = _clean(snip.get("title"))
            if not vid or not title:
                continue
            out.append({
                "kind": "video", "title": title,
                "url": f"https://www.youtube.com/watch?v={vid}",
                "source": "youtube", "snippet": _clean(snip.get("description"))[:300],
            })
    except Exception as err:  # noqa: BLE001 — busca é best-effort
        logger.warning("YouTube indisponível: %s", type(err).__name__)
        return []
    _cache[ck] = out
    return [dict(x) for x in out]


def _wikipedia_pages(query, lang, limit):
    params = urllib.parse.urlencode({"q": query, "limit": limit})
    data = _get_json(f"https://{lang}.wikipedia.org/w/rest.php/v1/search/page?{params}")
    out = []
    for page in (data.get("pages") or [])[:limit]:
        pkey = page.get("key")
        title = _clean(page.get("title"))
        if not pkey or not title:
            continue
        out.append({
            "kind": "leitura", "title": title,
            "url": f"https://{lang}.wikipedia.org/wiki/{urllib.parse.quote(str(pkey), safe='_(),:')}",
            "source": "wikipedia",
            "snippet": _clean(page.get("excerpt") or page.get("description"))[:300],
        })
    return out


def _wikipedia(query, lang, limit):
    """Busca na Wikipedia do idioma; se a `pt` voltar vazia, tenta a `en`."""
    out = _wikipedia_pages(query, lang, limit)
    if not out and lang != "en":
        out = _wikipedia_pages(query, "en", limit)
    return out


def search_links(query, lang="pt", limit=3):
    """Leituras (Wikipedia) e artigos (Crossref). Erro de rede → o que já veio, ou []."""
    query = (query or "").strip()
    if not query or not _enabled():
        return []
    lang = _lang(lang)
    ck = ("link", query.lower(), lang, limit)
    if ck in _cache:
        return [dict(x) for x in _cache[ck]]
    out = []
    try:
        out.extend(_wikipedia(query, lang, limit))
    except Exception as err:  # noqa: BLE001
        logger.warning("Wikipedia indisponível: %s", type(err).__name__)
    try:
        from edubot.agent import external_sources, llm
        # Em provider mock, search_external só devolve o catálogo curado offline
        # (nada a ver com o assunto): não vale como "conteúdo real" da busca.
        arts = (external_sources.search_external(query, limit=limit) or []) if llm.is_real("authoring") else []
        for art in arts:
            url = art.get("url")
            if not url or not str(url).startswith(("https://", "http://")):
                continue
            out.append({
                "kind": "link", "title": _clean(art.get("titulo")), "url": url,
                "source": "crossref",
                "snippet": _clean(f"{art.get('fonte') or ''} {art.get('ano') or ''}"),
            })
    except Exception as err:  # noqa: BLE001
        logger.warning("Crossref indisponível: %s", type(err).__name__)
    out = [x for x in out if x.get("title")]
    if out:
        _cache[ck] = out
    return [dict(x) for x in out]
