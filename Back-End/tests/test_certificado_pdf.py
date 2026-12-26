"""Certificado em PDF: leitura em tempo linear, orçamento de descompressão e limite de envios."""
import io
import time
import zlib

import pytest

from edubot.data.models.resources import Resources
from edubot.services import certificates


@pytest.mark.parametrize("pedaco", [b"stream\n", b"stream ", b"stream\nendstream", b"endstream\n"])
def test_pdf_hostil_e_lido_em_tempo_linear(pedaco):
    data = b"%PDF-" + pedaco * (certificates.MAX_BYTES // len(pedaco) - 1)
    started = time.perf_counter()
    result = certificates.evaluate_certificate(data, "a.pdf", "Curso")
    assert result["status"] == "recusado"
    assert time.perf_counter() - started < 5      # antes: 80 KB levavam 9 s


def test_stream_corrompido_no_fim_gasta_o_orcamento():
    # Cada stream expande 10 MB e só então falha: sem contar, seriam 100 MB de trabalho.
    corrompido = zlib.compress(b"\0" * (10 * 1024 * 1024))[:-4] + b"\xff\xff\xff\xff"
    data = b"%PDF-" + (b"stream\n" + corrompido + b"\nendstream\n") * 10
    with pytest.raises(certificates._PdfTooLarge):
        certificates._pdf_text(data)


@pytest.mark.parametrize("nl", [b"\n", b"\r\n"])
def test_pdf_comprimido_continua_legivel(nl):
    texto = b"Cisco Networking Academy certificate " * 20000      # passa de um pedaço
    data = b"%PDF-1.4" + nl + b"stream" + nl + zlib.compress(texto) + nl + b"endstream"
    assert certificates._pdf_text(data).count("cisco networking academy") == 20000


def test_envio_de_certificado_tem_limite_por_minuto(client, auth):
    Resources.create(resource_id=500, ova_id=1, resource_type="curso_externo",
                     resource_title="Curso Cisco: X", resource_url="x", competency_id=1)

    def enviar(sid):
        return client.post("/resource/500/certificate", headers=auth(sid),
                           data={"file": (io.BytesIO(b"%PDF-"), "a.pdf")},
                           content_type="multipart/form-data").status_code
    assert [enviar(1) for _ in range(11)] == [201] * 10 + [429]
    assert enviar(2) == 201
