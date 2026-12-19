"""Proteções da borda HTTP: CORS restrito, teto do corpo e segredo obrigatório na nuvem."""
import importlib
import re
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[2]
api = importlib.import_module("edubot.api.app")

SITE_ESTRANHO = "https://site-estranho.example"


@pytest.mark.parametrize("rota", ["/auth/config", "/student/me", "/courses"])
def test_outro_site_nao_le_a_api(client, rota):
    resp = client.get(rota, headers={"Origin": SITE_ESTRANHO})
    assert "Access-Control-Allow-Origin" not in resp.headers


def test_preflight_de_outro_site_nao_e_liberado(client):
    resp = client.options("/auth/google", headers={
        "Origin": SITE_ESTRANHO, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type"})
    assert "Access-Control-Allow-Origin" not in resp.headers


def test_front_local_continua_liberado(client):
    origem = "http://localhost:8010"
    resp = client.options("/student/me", headers={
        "Origin": origem, "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization"})
    assert resp.headers.get("Access-Control-Allow-Origin") == origem
    assert "authorization" in resp.headers.get("Access-Control-Allow-Headers", "").lower()


def test_nenhuma_rota_reabre_o_cors():
    """@cross_origin() sem origem devolve "*" e anula a lista do app.py."""
    for arquivo in (RAIZ / "Back-End/edubot/api/routes").glob("*.py"):
        assert not re.search(r"@cross_origin\(\s*\)", arquivo.read_text(encoding="utf-8")), arquivo.name


def test_corpo_gigante_e_recusado(client):
    resp = client.post("/login", data=b"x" * (8 * 1024 * 1024 + 1), content_type="application/json")
    assert resp.status_code == 413


@pytest.mark.parametrize("segredo", ["", None, "padrao"])
def test_nuvem_nao_sobe_com_segredo_publico(segredo):
    with pytest.raises(SystemExit):
        api.check_secret(segredo, "padrao", proxy_hops=1)


def test_segredo_proprio_ou_uso_local_sobem():
    api.check_secret("um-segredo-proprio", "padrao", proxy_hops=1)
    api.check_secret("padrao", "padrao", proxy_hops=0)


def test_na_nuvem_o_cors_nao_libera_o_desenvolvimento():
    assert api.cors_origins("", proxy_hops=1) == []
    assert "http://localhost:8010" in api.cors_origins("", proxy_hops=0)
    assert api.cors_origins("https://a.com, https://b.com", proxy_hops=1) == ["https://a.com", "https://b.com"]
