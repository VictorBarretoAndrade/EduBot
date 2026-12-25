"""Plano 6 — avaliação do certificado de um curso externo (ex.: Cisco NetAcad).

O aluno faz o curso fora da plataforma e envia o certificado em PDF; o Engage-
Agent confere se o arquivo parece mesmo o certificado daquele curso.

Hoje a avaliação é SIMULADA (determinística, sem custo): lê o texto que o PDF
expõe — inclusive dentro de streams comprimidos com FlateDecode — e procura os
sinais de um certificado da Cisco. O ponto de troca para uma LLM real é
`evaluate_certificate`: mesma entrada (texto extraído + curso esperado), mesma
saída ({status, feedback, feedback_en, mock}).
"""
import re
import zlib

MAX_BYTES = 5 * 1024 * 1024
# Teto TOTAL de bytes descomprimidos por PDF (anti "zip bomb"): um stream de 5 MB
# pode expandir para gigabytes; acima do orçamento o arquivo é tratado como inválido.
MAX_INFLATED_BYTES = 20 * 1024 * 1024
MAX_STREAMS = 2000                 # um certificado real tem poucas dezenas
_INFLATE_STEP = 256 * 1024


class _PdfTooLarge(ValueError):
    """Os streams do PDF estouram o orçamento de descompressão."""
ISSUER_SIGNS = ("cisco", "netacad", "networking academy")
CERT_SIGNS = ("certificate", "certificado", "completion", "conclusão", "conclusao",
              "has successfully", "concluiu", "achievement", "badge")


def _streams(data: bytes):
    """Corpo de cada `stream ... endstream`, em tempo linear no tamanho do arquivo.

    Não use regex aqui: com muitos `stream` sem `endstream`, `(.*?)` relê o arquivo a
    cada ocorrência (custo quadrático) e o `re` segura o GIL. Um PDF de 80 KB parava a
    API inteira por 9 s."""
    pos = 0
    for _ in range(MAX_STREAMS):
        while True:
            start = data.find(b"stream", pos)
            if start < 0:
                return
            pos = start + len(b"stream")
            if data.startswith(b"\r\n", pos):
                pos += 2
                break
            if data.startswith(b"\n", pos):
                pos += 1
                break
        end = data.find(b"endstream", pos)
        if end < 0:
            return      # nenhum outro stream fecha: não há o que procurar adiante
        yield data[pos:end]
        pos = end + len(b"endstream")
    raise _PdfTooLarge()


def _inflate(body: bytes, budget: int):
    """Descomprime em pedaços. Devolve (texto, bytes gastos do orçamento).

    O que saiu antes de um erro também conta: senão, muitos streams corrompidos no fim
    fariam o servidor descomprimir gigabytes sem gastar o orçamento."""
    inflater = zlib.decompressobj()
    parts, used = [], 0
    try:
        while body and not inflater.eof:
            out = inflater.decompress(body, _INFLATE_STEP)
            used += len(out)
            if used > budget:
                raise _PdfTooLarge()
            parts.append(out)
            body = inflater.unconsumed_tail
        parts.append(inflater.flush())      # resto (poucos bytes) que ficou no zlib
    except zlib.error:
        return b"", used
    return b"".join(parts), used


def _pdf_text(data: bytes) -> str:
    """Texto legível do PDF: bytes crus + streams FlateDecode descomprimidos."""
    chunks = [data]
    budget = MAX_INFLATED_BYTES
    for body in _streams(data):
        out, used = _inflate(body, budget)
        budget -= used
        if out:
            chunks.append(out)
    return " ".join(c.decode("latin-1", errors="ignore") for c in chunks).lower()


def evaluate_certificate(data: bytes, filename: str, course_title: str) -> dict:
    """Avalia o arquivo enviado. Retorna {status, feedback, feedback_en, mock}."""
    text = None
    if data.startswith(b"%PDF-"):
        try:
            text = _pdf_text(data) + " " + (filename or "").lower()
        except _PdfTooLarge:
            text = None  # estourou o orçamento de descompressão: PDF inválido
    if text is None:
        return {"status": "recusado", "mock": True,
                "feedback": "O arquivo não é um PDF válido. Envie o certificado exportado pela Cisco em PDF.",
                "feedback_en": "This file isn't a valid PDF. Please upload the certificate exported from Cisco as a PDF."}

    has_issuer = any(sign in text for sign in ISSUER_SIGNS)
    has_cert = any(sign in text for sign in CERT_SIGNS)
    title_words = [w for w in re.findall(r"[a-z]{5,}", course_title.lower())]
    mentions_course = bool(title_words) and all(w in text for w in title_words)

    if has_issuer and (has_cert or mentions_course):
        return {"status": "aprovado", "mock": True,
                "feedback": f"Certificado reconhecido: emitido pela Cisco Networking Academy para \"{course_title}\". Parabéns!",
                "feedback_en": f"Certificate recognized: issued by Cisco Networking Academy for \"{course_title}\". Congratulations!"}
    if has_issuer:
        return {"status": "recusado", "mock": True,
                "feedback": "O PDF é da Cisco, mas não parece um certificado de conclusão deste curso. Envie o certificado final.",
                "feedback_en": "The PDF is from Cisco, but it doesn't look like a completion certificate for this course. Please upload the final certificate."}
    return {"status": "recusado", "mock": True,
            "feedback": "Não encontrei sinais de um certificado da Cisco Networking Academy neste PDF.",
            "feedback_en": "I couldn't find signs of a Cisco Networking Academy certificate in this PDF."}
