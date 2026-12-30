"""Material do módulo montado no servidor, para o tutor não depender do texto do cliente.

Mesmo formato de `ovaContextText` (Front-End/react-logic-demo/src/services/ovaContent.ts):
`# título`, `## seção` e os blocos em texto. Mudou lá, muda aqui. A diferença é o código, que
aqui vai entre ``` para o tutor não perder o recuo nem tomar `# comentário` por título."""
from edubot.i18n import tr
from edubot.services.ova_content import get_content


def _textos(block):
    kind = block.get("kind")
    if kind == "paragraph":
        return [block.get("text", "")]
    if kind == "code":
        return ["```", block.get("text", ""), "```"]
    if kind == "carousel":
        return [f"{i['title']}: {i.get('text', '')}" if i.get("title") else i.get("text", "")
                for i in block.get("items", [])]
    if kind == "accordion":
        return [f"{i.get('title', '')}: {i.get('body', '')}" for i in block.get("items", [])]
    if kind == "list":
        return [str(i) for i in block.get("items", [])]
    if kind == "callout":
        text = block.get("text", "")
        return [f"{block['title']}: {text}" if block.get("title") else text]
    if kind == "formula":
        return [block.get("latex", "")]
    return []


def material_do_modulo(ova, lang="pt"):
    """Texto do módulo a partir do conteúdo no banco; None se o módulo não tem (HTML antigo)."""
    row = get_content(ova.ova_id, lang)
    if row is None:
        return None
    content = row.content_json
    lines = [f"# {content.get('title') or tr(ova.ova_name, ova.ova_name_en, lang)}"]
    if content.get("intro"):
        lines += ["## Introdução", content["intro"]]
    for section in content.get("sections") or []:
        heading = section.get("heading")
        lines.append(f"## {heading if heading is not None else section.get('id', '')}")
        lines.append("\n".join(t for b in section.get("blocks") or [] for t in _textos(b)))
    return "\n".join(lines)
