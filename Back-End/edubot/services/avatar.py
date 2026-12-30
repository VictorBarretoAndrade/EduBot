"""O avatar que o aluno monta: só nomes de opções, conferidos contra este catálogo.

O front desenha cada opção (Front-End/react-logic-demo/src/services/avatar.ts) e
tests/avatar.test.ts compara as duas listas: opção nova entra nos dois lugares.
"""
import json

_TECIDOS = ("verde", "jeans", "roxo", "rosa", "vermelho", "laranja", "amarelo", "branco", "cinza", "preto")

CATALOGO = {
    "corpo": ("feminino", "masculino"),
    "pele": ("p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"),
    "cabelo": ("curto", "degrade", "raspado", "careca", "cachos", "afro", "chanel", "liso", "cacheado",
               "trancas", "rabo", "coque", "lenco"),
    "corCabelo": ("preto", "castanho-escuro", "castanho", "castanho-claro", "loiro", "ruivo", "grisalho",
                  "branco", "azul", "rosa"),
    "corLenco": _TECIDOS,
    "olhos": ("castanho-escuro", "castanho", "mel", "verde", "azul", "cinza"),
    "sobrancelhas": ("finas", "medias", "grossas"),
    "cilios": ("discretos", "marcados"),
    "barba": ("nenhuma", "rala", "bigode", "cavanhaque", "cheia"),
    "roupa": ("moletom", "camiseta", "camisa", "jaqueta", "jardineira", "vestido"),
    "corRoupa": _TECIDOS,
    "oculos": ("nenhum", "retangular", "redondo"),
    "acessorio": ("nenhum", "argolas", "fone", "aparelho"),
}


def validar(dado):
    """O avatar só com os campos conhecidos, ou None se faltar campo ou houver opção de fora."""
    if not isinstance(dado, dict):
        return None
    limpo = {campo: dado.get(campo) for campo in CATALOGO}
    if any(not isinstance(v, str) or v not in CATALOGO[c] for c, v in limpo.items()):
        return None
    return limpo


def ler(guardado):
    """O que está no banco, ou None. Texto estragado não pode derrubar o perfil do aluno."""
    try:
        dado = json.loads(guardado) if guardado else None
    except ValueError:
        return None
    return dado if isinstance(dado, dict) else None


def gravar(avatar):
    return json.dumps(avatar, separators=(",", ":"))
