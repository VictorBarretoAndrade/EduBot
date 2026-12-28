"""Consumo real de mídia (Plano de Rastreabilidade — Fase 1).

O player antigo reportava a POSIÇÃO máxima como se fosse consumo: um seek para o
fim marcava 100% sem o aluno assistir nada (auditoria P2). Aqui mora a regra que
torna a métrica honesta: a linha do tempo é dividida em `BITMAP_SIZE` baldes e um
balde só acende quando a reprodução passa por ele. Seek não acende balde.

O cliente envia o bitmap ACUMULADO da sessão (não um delta) e o servidor faz OR
com o que já estava salvo. Isso dá auto-heal: se duas abas colidirem e um OR se
perder, o próximo sync reenvia o acumulado e a cobertura se recompõe — mesmo
espírito da marca d'água de `perc_scrolled`.

Migration 032: o player passou a mandar os TRECHOS assistidos, em segundos
([[0, 41.5], [90, 120]], como o `played-segments` do perfil de vídeo do xAPI). O bitmap é
derivado deles: um balde só acende com metade dele assistida, senão um toque de 1 s num
vídeo de 20 min valeria 12 s.
"""
import json
import math

BITMAP_SIZE = 100

# Vídeo/podcast considerados concluídos com 90% de cobertura real (espelha o
# MEDIA_COMPLETED_PERC do student_context, que classifica o consumo no perfil).
COVERAGE_COMPLETED_PERC = 90


def normalize_bitmap(value):
    """Sanitiza o bitmap vindo do cliente: exatamente BITMAP_SIZE chars '0'/'1'.

    Retorna None quando não há bitmap utilizável (payload legado ou lixo), para o
    chamador saber que não deve mexer na cobertura."""
    if not isinstance(value, str) or not value:
        return None
    truncated = value[:BITMAP_SIZE]
    normalized = "".join("1" if char == "1" else "0" for char in truncated)
    return normalized.ljust(BITMAP_SIZE, "0")


def merge_bitmap(stored, incoming):
    """OR entre o bitmap salvo e o recebido. Retorna (bitmap, coverage_perc).

    Qualquer um dos lados pode ser None (primeiro acesso / payload legado)."""
    stored_bits = normalize_bitmap(stored)
    incoming_bits = normalize_bitmap(incoming)
    if stored_bits is None and incoming_bits is None:
        return None, 0
    if stored_bits is None:
        merged = incoming_bits
    elif incoming_bits is None:
        merged = stored_bits
    else:
        merged = "".join("1" if a == "1" or b == "1" else "0"
                         for a, b in zip(stored_bits, incoming_bits))
    return merged, merged.count("1")


MAX_OUTRAS_MIDIAS = 4       # além da principal: na prática, a versão em inglês


def outras_midias(texto):
    """{ref: {segments, bitmap, perc, duration, position}} do campo `other_media`."""
    try:
        valor = json.loads(texto) if texto else {}
    except ValueError:
        return {}
    return {r: m for r, m in valor.items() if isinstance(m, dict)} if isinstance(valor, dict) else {}


def _peso(midia):
    # Medida por trechos vale mais que o registro antigo; entre iguais, a mais vista.
    return bool(midia.get("segments")), midia.get("perc") or 0


def guarda_midia(ref_principal, principal, outras, ref, desta):
    """Quem ocupa as colunas do progresso e quem vai para `other_media`.

    Cada mídia guarda o que foi visto dela: trocar o idioma no meio e voltar não apaga nada.
    Devolve (ref, principal, outras)."""
    outras = {r: m for r, m in outras.items() if r not in (ref, ref_principal)}
    if ref_principal is None or ref == ref_principal:
        return ref, desta, outras
    if _peso(desta) >= _peso(principal):
        ref, desta, ref_principal, principal = ref_principal, principal, ref, desta
    mais_vistas = sorted(outras.items(), key=lambda i: _peso(i[1]), reverse=True)[:MAX_OUTRAS_MIDIAS - 1]
    return ref_principal, principal, {**dict(mais_vistas), ref: desta}


MAX_TRECHOS = 300           # trechos guardados por aluno e mídia
MAX_DURACAO_S = 12 * 3600
_EMENDA_S = 0.3             # buraco menor que isto é arredondamento, não pulo


def normaliza_duracao(valor):
    """Duração plausível em segundos, ou None."""
    try:
        d = float(valor)
    except (TypeError, ValueError, OverflowError):
        return None
    return d if math.isfinite(d) and 0 < d <= MAX_DURACAO_S else None


def une_trechos(*listas):
    """União de listas de trechos: ordenada, sem sobreposição, em décimos de segundo.

    Item malformado é ignorado (mesma política do resto do rastreio)."""
    validos = []
    for lista in listas:
        if not isinstance(lista, (list, tuple)):
            continue
        for item in lista[:MAX_TRECHOS * 2]:
            try:
                ini, fim = float(item[0]), float(item[1])
            except (TypeError, ValueError, IndexError, KeyError, OverflowError):
                continue
            if math.isfinite(ini) and math.isfinite(fim) and 0 <= ini < fim <= MAX_DURACAO_S:
                validos.append((round(ini, 1), round(fim, 1)))
    unidos = []
    for ini, fim in sorted(validos):
        if unidos and ini <= unidos[-1][1] + _EMENDA_S:
            unidos[-1][1] = max(unidos[-1][1], fim)
        else:
            unidos.append([ini, fim])
    # Teto de armazenamento: ficam os trechos maiores.
    if len(unidos) > MAX_TRECHOS:
        unidos = sorted(sorted(unidos, key=lambda t: t[0] - t[1])[:MAX_TRECHOS])
    return unidos


def bitmap_dos_trechos(trechos, duracao):
    """Baldes de 1% com pelo menos metade assistida, ou None sem trechos/duração."""
    if not trechos or not duracao:
        return None
    balde = duracao / BITMAP_SIZE
    visto = [0.0] * BITMAP_SIZE
    for ini, fim in trechos:
        fim = min(fim, duracao)
        b = int(ini / balde)
        while b < BITMAP_SIZE and b * balde < fim:
            visto[b] += min(fim, (b + 1) * balde) - max(ini, b * balde)
            b += 1
    return "".join("1" if v >= balde / 2 - 1e-6 else "0" for v in visto)
