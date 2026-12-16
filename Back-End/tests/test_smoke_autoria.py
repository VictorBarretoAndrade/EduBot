"""Smoke da autoria (tools/smoke_autoria.py) em modo mock, sem rede."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))

import smoke_autoria  # noqa: E402
from edubot.agent import llm  # noqa: E402


def test_smoke_mock_termina_com_zero_e_imprime_relatorio(monkeypatch, capsys, tmp_path):
    monkeypatch.setattr(llm, "PROVIDER", "mock")
    monkeypatch.setenv("EDUBOT_CONTENT_SEARCH", "off")  # nada de rede
    destino = tmp_path / "pacote.json"
    code = smoke_autoria.main(["--permitir-mock", "--json", str(destino)])
    out = capsys.readouterr().out
    assert code == 0
    assert "SMOKE DA AUTORIA DE OVA" in out
    assert "Tokens e custo" in out and "Qualidade" in out
    pacote = json.loads(destino.read_text(encoding="utf-8"))["pacote"]
    assert pacote["outline"]["sections"] and pacote["en"]["status"] == "pronto"


def test_smoke_recusa_mock_sem_flag(monkeypatch, capsys):
    monkeypatch.setattr(llm, "PROVIDER", "mock")
    assert smoke_autoria.main([]) == 2
    assert "provider real" in capsys.readouterr().out
