"""Confere se os vídeos e podcasts cadastrados abrem, e mostra o título de verdade de cada um.

    python Back-End/tools/conferir_midias.py            # no servidor: docker exec ova_back_end python tools/...

Só lê: consulta a tabela `resources`, o oEmbed público do YouTube e os primeiros bytes de cada
áudio. Compare o título do vídeo com o do recurso: um cronômetro de 20 segundos "abre" muito
bem. Termina com código 1 se algo não abrir."""
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import json  # noqa: E402

from edubot.data.models.resources import Resources  # noqa: E402

_ID = re.compile(r"(?:v=|youtu\.be/|/embed/|/shorts/|/live/|/v/)([\w-]{11})(?![\w-])")
PAUSA_S = 0.4       # o YouTube responde 429 a rajadas


def _abre(url):
    pedido = urllib.request.Request(url, headers={"Range": "bytes=0-1023", "User-Agent": "Mozilla/5.0"})
    return urllib.request.urlopen(pedido, timeout=15)


def confere(url):
    """(abriu, descrição)."""
    if not re.match(r"https?://", url or ""):
        return False, "sem endereço http(s)"
    yt = _ID.search(url) if re.search(r"youtu\.?be", url) else None
    try:
        if yt:
            assistir = urllib.parse.quote("https://www.youtube.com/watch?v=" + yt.group(1), safe="")
            with _abre("https://www.youtube.com/oembed?format=json&url=" + assistir) as r:
                d = json.load(r)
            return True, f"{d['title']} ({d['author_name']})"
        with _abre(url) as r:
            tipo = r.headers.get_content_type()
        return tipo.split("/")[0] in ("audio", "video"), tipo
    except urllib.error.HTTPError as e:
        motivo = {401: "incorporação proibida", 403: "privado ou proibido", 404: "não existe",
                  429: "YouTube limitou as consultas, tente mais tarde"}.get(e.code, "")
        return False, f"HTTP {e.code} {motivo}".strip()
    except (OSError, ValueError) as e:
        return False, str(e)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ruins = 0
    usos = {}
    for r in (Resources.select().where(Resources.resource_type.in_(("video", "podcast")))
              .order_by(Resources.resource_id)):
        for idioma, url in (("pt", r.resource_url), ("en", r.resource_url_en)):
            if idioma == "en" and not url:
                continue        # sem versão em inglês, o app usa a em português
            ok, texto = confere(url)
            ruins += not ok
            repetido = usos.setdefault((idioma, url), r.resource_id)
            print(f"{'ok   ' if ok else 'FALHA'} {r.resource_id:>4} {idioma}  {r.resource_title}\n"
                  f"                -> {texto}" + (f"  (repete o recurso {repetido})" if repetido != r.resource_id else ""))
            time.sleep(PAUSA_S)
    print(f"\n{ruins} com problema.")
    return 1 if ruins else 0


if __name__ == "__main__":
    sys.exit(main())
