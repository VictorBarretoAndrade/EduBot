"""services/content_search.py: HTTP falso, sem rede."""
import io
import json
import urllib.request

import pytest

from edubot.agent import llm
from edubot.services import content_search as cs


class _Resp(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "on")
    monkeypatch.delenv("EDUBOT_YOUTUBE_API_KEY", raising=False)
    cs.clear_cache()


def _fake_urlopen(monkeypatch, routes, seen=None):
    def fake(req, timeout=None):
        url = req.full_url
        if seen is not None:
            seen.append((url, timeout, req.get_header("User-agent")))
        for key, payload in routes.items():
            if key in url:
                if isinstance(payload, Exception):
                    raise payload
                return _Resp(json.dumps(payload).encode())
        raise AssertionError("URL inesperada: " + url)
    monkeypatch.setattr(urllib.request, "urlopen", fake)


def test_videos_sem_chave_devolve_vazio(monkeypatch):
    _fake_urlopen(monkeypatch, {})  # qualquer chamada de rede falharia
    assert cs.search_videos("limites") == []


def test_videos_youtube(monkeypatch):
    monkeypatch.setenv("EDUBOT_YOUTUBE_API_KEY", "k")
    seen = []
    _fake_urlopen(monkeypatch, {"googleapis.com/youtube": {"items": [
        {"id": {"videoId": "abc123"}, "snippet": {"title": "Limites &amp; derivadas", "description": "Aula"}},
        {"id": {}, "snippet": {"title": "sem id"}}]}}, seen)
    out = cs.search_videos("limites", lang="pt", limit=3)
    assert out == [{"kind": "video", "title": "Limites & derivadas",
                    "url": "https://www.youtube.com/watch?v=abc123", "source": "youtube", "snippet": "Aula"}]
    url, timeout, ua = seen[0]
    assert "safeSearch=strict" in url and "relevanceLanguage=pt" in url and "type=video" in url
    assert timeout == 5 and "EduBot" not in ua
    cs.search_videos("limites", lang="pt", limit=3)
    assert len(seen) == 1  # cache


def test_videos_erro_de_rede(monkeypatch):
    monkeypatch.setenv("EDUBOT_YOUTUBE_API_KEY", "k")
    _fake_urlopen(monkeypatch, {"googleapis": OSError("sem rede")})
    assert cs.search_videos("limites") == []


def test_links_wikipedia_e_crossref(monkeypatch):
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": True)
    from edubot.agent import external_sources
    external_sources._cache.clear()
    _fake_urlopen(monkeypatch, {
        "pt.wikipedia.org": {"pages": [{"key": "Limite_(matemática)", "title": "Limite",
                                        "excerpt": 'um <span class="x">conceito</span> básico'}]},
        "api.crossref.org": {"message": {"items": [{"title": ["Artigo X"], "URL": "https://doi.org/10.1/x",
                                                    "published": {"date-parts": [[2020]]},
                                                    "container-title": ["Revista"]}]}}})
    out = cs.search_links("limite de funções", lang="pt", limit=2)
    wiki = next(i for i in out if i["source"] == "wikipedia")
    assert wiki["kind"] == "leitura" and wiki["snippet"] == "um conceito básico"
    assert wiki["url"].startswith("https://pt.wikipedia.org/wiki/Limite_(matem")
    art = next(i for i in out if i["source"] == "crossref")
    assert art["kind"] == "link" and art["url"] == "https://doi.org/10.1/x"


def test_links_erro_de_rede_devolve_vazio(monkeypatch):
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": False)
    _fake_urlopen(monkeypatch, {"wikipedia.org": OSError("fora")})
    assert cs.search_links("qualquer coisa") == []


def test_links_json_quebrado_nao_levanta(monkeypatch):
    monkeypatch.setattr(llm, "is_real", lambda breaker="default": False)
    monkeypatch.setattr(urllib.request, "urlopen", lambda req, timeout=None: _Resp(b"<html>nao e json"))
    assert cs.search_links("x") == []


def test_desligado_por_variavel(monkeypatch):
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")
    monkeypatch.setenv("EDUBOT_YOUTUBE_API_KEY", "k")
    _fake_urlopen(monkeypatch, {})
    assert cs.search_videos("x") == [] and cs.search_links("x") == []
