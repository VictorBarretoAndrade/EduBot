# MELHORIA (Integração de IA real) — Camada de provider da LLM.
#
# Centraliza a escolha do "cérebro" do EduBot. Por padrão o provider é "mock"
# (comportamento atual, determinístico, sem custo). Suporta:
#   - mock: determinístico, sem rede nem custo
#   - azure / openai: Azure AI Foundry / Azure OpenAI (ex.: gpt-5-mini)
#   - bedrock: AWS Bedrock (Claude)
#   - anthropic: API direta da Anthropic (Claude)
import json
import logging
import os
import time
import urllib.error
import urllib.request

logger = logging.getLogger("edubot.llm")

# mock | bedrock | anthropic | azure | openai
PROVIDER = os.getenv("EDUBOT_LLM_PROVIDER", "mock").lower()
AWS_REGION = os.getenv("AWS_REGION", "us-east-1")

# Azure AI Foundry / OpenAI
AZURE_OPENAI_ENDPOINT = os.getenv("AZURE_OPENAI_ENDPOINT", "")
AZURE_OPENAI_API_KEY = os.getenv("AZURE_OPENAI_API_KEY", "")
AZURE_OPENAI_DEPLOYMENT = os.getenv("AZURE_OPENAI_DEPLOYMENT", "gpt-5-mini")

# --- Circuit breaker (B.4) -------------------------------------------------
# Sob falha da LLM (timeout/erro de provider), evitar pagar timeout em cascata
# no sweep noturno: após N falhas CONSECUTIVAS, `is_real()` passa a devolver
# False por um período de "esfriamento" — os caminhos degradam para template/
# mock automaticamente (best-effort já existente). Um sucesso zera o contador.
BREAKER_THRESHOLD = int(os.getenv("EDUBOT_LLM_BREAKER_THRESHOLD", "3"))
BREAKER_COOLDOWN_SECONDS = int(os.getenv("EDUBOT_LLM_BREAKER_COOLDOWN", "600"))  # 10 min
_consecutive_failures = 0
_circuit_open_until = 0.0


# Breakers nomeados (ex.: "authoring"): estado próprio, para a geração de OVAs não
# abrir o breaker dos alunos. O breaker "default" usa as globais acima.
_named_breakers = {}


def _record_success(breaker="default"):
    global _consecutive_failures, _circuit_open_until
    if breaker == "default":
        _consecutive_failures = 0
        _circuit_open_until = 0.0
    else:
        _named_breakers[breaker] = [0, 0.0]


def _record_failure(breaker="default"):
    global _consecutive_failures, _circuit_open_until
    if breaker == "default":
        _consecutive_failures += 1
        failures = _consecutive_failures
        if failures >= BREAKER_THRESHOLD:
            _circuit_open_until = time.time() + BREAKER_COOLDOWN_SECONDS
    else:
        state = _named_breakers.setdefault(breaker, [0, 0.0])
        state[0] += 1
        failures = state[0]
        if failures >= BREAKER_THRESHOLD:
            state[1] = time.time() + BREAKER_COOLDOWN_SECONDS
    if failures >= BREAKER_THRESHOLD:
        logger.warning("Circuit breaker '%s' ABERTO: %s falhas consecutivas da LLM; "
                       "degradando para template/mock por %ss.",
                       breaker, failures, BREAKER_COOLDOWN_SECONDS)


def circuit_open(breaker="default"):
    """True enquanto o breaker está aberto (janela de esfriamento não expirou)."""
    if breaker == "default":
        return time.time() < _circuit_open_until
    return time.time() < _named_breakers.get(breaker, [0, 0.0])[1]


def reset_breaker(breaker="default"):
    """Zera o estado do breaker (usado em testes)."""
    _record_success(breaker)


DEFAULT_MODEL = os.getenv("EDUBOT_LLM_MODEL", "gpt-5-mini" if PROVIDER in ("azure", "openai") else "claude-sonnet-4-6")
MAX_TOKENS = int(os.getenv("EDUBOT_LLM_MAX_TOKENS", "2048"))

_client = None


class Block(dict):
    """Representa um bloco de resposta (text ou tool_use), com acesso a atributos e dict."""
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self.__dict__ = self

    @property
    def text(self):
        return self.get("text", "")

    @property
    def type(self):
        return self.get("type", "")


class LLMResponse:
    """Envelope retornado por messages_create, compatível com a interface consumida
    pelos agentes (tutor, coach, loop, redactor)."""
    def __init__(self, content, model, id, stop_reason, input_tokens=0, output_tokens=0):
        self.content = content
        self.model = model
        self.id = id
        self.stop_reason = stop_reason
        self.usage = Block(input_tokens=input_tokens, output_tokens=output_tokens)

    def model_dump(self):
        return {
            "content": [dict(b) for b in self.content],
            "model": self.model,
            "id": self.id,
            "stop_reason": self.stop_reason,
            "usage": {
                "input_tokens": self.usage.input_tokens,
                "output_tokens": self.usage.output_tokens
            }
        }


def normalize_azure_url(endpoint):
    """Garante que a URL do Azure aponte para o endpoint chat/completions."""
    ep = (endpoint or "").strip()
    if ep.endswith("/openai/v1/responses"):
        return ep[:-len("/responses")] + "/chat/completions"
    elif ep.endswith("/openai/v1"):
        return ep + "/chat/completions"
    elif ep.endswith("/chat/completions"):
        return ep
    elif "/openai/v1" not in ep:
        return ep.rstrip("/") + "/openai/v1/chat/completions"
    return ep


def _convert_messages_for_openai(system, messages):
    """Traduz as mensagens do formato interno/Anthropic para o padrão OpenAI."""
    out = []
    if system:
        if isinstance(system, list):
            sys_text = "\n".join(b.get("text", "") for b in system if isinstance(b, dict))
        else:
            sys_text = str(system)
        if sys_text.strip():
            out.append({"role": "system", "content": sys_text.strip()})

    for m in messages:
        role = m.get("role")
        content = m.get("content")
        if role == "user":
            if isinstance(content, list):
                tool_results = [b for b in content if isinstance(b, dict) and b.get("type") == "tool_result"]
                if tool_results:
                    for tr in tool_results:
                        out.append({
                            "role": "tool",
                            "tool_call_id": tr.get("tool_use_id"),
                            "content": str(tr.get("content", ""))
                        })
                    continue
                else:
                    text = "".join(b.get("text", "") for b in content if isinstance(b, dict))
                    out.append({"role": "user", "content": text})
            else:
                out.append({"role": "user", "content": str(content or "")})
        elif role == "assistant":
            if isinstance(content, list):
                tool_calls = []
                text_parts = []
                for b in content:
                    b_type = getattr(b, "type", None) or (b.get("type") if isinstance(b, dict) else None)
                    if b_type == "tool_use":
                        tc_id = getattr(b, "id", None) or b.get("id")
                        tc_name = getattr(b, "name", None) or b.get("name")
                        tc_input = getattr(b, "input", None) or b.get("input", {})
                        tool_calls.append({
                            "id": tc_id,
                            "type": "function",
                            "function": {
                                "name": tc_name,
                                "arguments": json.dumps(tc_input) if not isinstance(tc_input, str) else tc_input
                            }
                        })
                    elif b_type == "text":
                        text_parts.append(getattr(b, "text", "") or b.get("text", ""))
                msg_obj = {"role": "assistant", "content": "".join(text_parts) or None}
                if tool_calls:
                    msg_obj["tool_calls"] = tool_calls
                out.append(msg_obj)
            else:
                out.append({"role": "assistant", "content": str(content or "")})
        else:
            out.append({"role": role, "content": str(content or "")})
    return out


def _azure_tool_choice(tool_choice):
    """Traduz tool_choice do formato Anthropic para o do OpenAI/Azure."""
    if isinstance(tool_choice, dict):
        kind = tool_choice.get("type")
        if kind == "tool" and tool_choice.get("name"):
            return {"type": "function", "function": {"name": tool_choice["name"]}}
        if kind == "any":
            return "required"
        if kind == "auto":
            return "auto"
        if kind == "none":
            return "none"
    return tool_choice


def _azure_messages_create(system, messages, tools=None, max_tokens=None, model=None,
                           tool_choice=None, timeout=None):
    """Executa a chamada HTTP para o Azure AI Foundry / OpenAI chat/completions."""
    url = normalize_azure_url(AZURE_OPENAI_ENDPOINT)
    api_key = AZURE_OPENAI_API_KEY
    headers = {
        "Content-Type": "application/json",
        "api-key": api_key,
        "Authorization": f"Bearer {api_key}"
    }

    out_messages = _convert_messages_for_openai(system, messages)
    target_model = model or AZURE_OPENAI_DEPLOYMENT or DEFAULT_MODEL
    payload = {
        "model": target_model,
        "messages": out_messages,
        "max_completion_tokens": max(max_tokens or MAX_TOKENS, 2048)
    }
    if any(k in (target_model or "").lower() for k in ("gpt-5", "o1", "o3", "o4")):
        payload["reasoning_effort"] = os.getenv("AZURE_REASONING_EFFORT", "low")

    if tools:
        payload["tools"] = [{
            "type": "function",
            "function": {
                "name": t["name"],
                "description": t.get("description", ""),
                "parameters": t.get("input_schema", {})
            }
        } for t in tools]
        if tool_choice:
            payload["tool_choice"] = _azure_tool_choice(tool_choice)

    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout or 45) as raw_resp:
        resp_data = json.loads(raw_resp.read().decode("utf-8"))

    choice = resp_data["choices"][0]
    finish_reason = choice.get("finish_reason")
    msg = choice.get("message", {})
    usage = resp_data.get("usage", {})
    input_tokens = usage.get("prompt_tokens", 0)
    output_tokens = usage.get("completion_tokens", 0)

    content_blocks = []
    if msg.get("content"):
        content_blocks.append(Block(type="text", text=msg["content"]))

    if msg.get("tool_calls"):
        for tc in msg["tool_calls"]:
            fn = tc.get("function", {})
            invalid = False
            try:
                fn_args = json.loads(fn.get("arguments", "{}"))
            except Exception:
                fn_args = fn.get("arguments", "{}")
                if tool_choice:
                    # Chamada com tool_choice (autoria): JSON inválido vira {} e o
                    # bloco é marcado; o chamador trata. Sem tool_choice, mantém o
                    # comportamento antigo (input = string).
                    fn_args = {}
                    invalid = True
            blk = Block(
                type="tool_use",
                id=tc.get("id"),
                name=fn.get("name"),
                input=fn_args
            )
            if invalid:
                blk["invalid_json"] = True
            content_blocks.append(blk)

    if finish_reason == "length":
        stop_reason = "max_tokens"
    elif msg.get("tool_calls") or finish_reason == "tool_calls":
        stop_reason = "tool_use"
    else:
        stop_reason = "end_turn"
    return LLMResponse(
        content=content_blocks,
        model=resp_data.get("model", model or AZURE_OPENAI_DEPLOYMENT),
        id=resp_data.get("id", ""),
        stop_reason=stop_reason,
        input_tokens=input_tokens,
        output_tokens=output_tokens
    )


def is_real(breaker="default"):
    """True quando um provider de LLM real está configurado (não-mock) E o
    circuit breaker (B.4) não está aberto. Com o breaker aberto, os caminhos de
    IA degradam para template/mock sem tentar a rede. O mesmo vale quando o teto
    TOTAL de gasto foi atingido (services/ai_budget.py)."""
    return (PROVIDER in ("bedrock", "anthropic", "azure", "openai")
            and not circuit_open(breaker) and not ai_paused())


def ai_paused():
    """True quando o teto total de gasto com IA foi atingido."""
    from edubot.services import ai_budget  # tardio: services importa agent
    return ai_budget.paused()


def model_id(model=None):
    """Id do modelo já no formato exigido pelo provider.

    Se for Azure, intercepta modelos default claude-* e substitui pelo deployment
    Azure configurado (evita 404 por deployment inexistente)."""
    if PROVIDER in ("azure", "openai"):
        if model and not model.startswith("claude-") and not model.startswith(("anthropic.", "us.anthropic.", "eu.anthropic.")):
            return model
        return AZURE_OPENAI_DEPLOYMENT or DEFAULT_MODEL

    mid = model or DEFAULT_MODEL
    if PROVIDER == "bedrock" and not mid.startswith(("anthropic.", "us.anthropic.", "eu.anthropic.")):
        mid = "anthropic." + mid
    return mid


def get_client():
    """Constrói (uma vez) o cliente do SDK `anthropic` para o provider atual.

    A importação do SDK é preguiçosa: no modo mock ou azure o pacote `anthropic` nem
    precisa ser usado.
    """
    global _client
    if _client is not None:
        return _client

    if PROVIDER == "bedrock":
        from anthropic import AnthropicBedrock
        _client = AnthropicBedrock(aws_region=AWS_REGION)
    elif PROVIDER == "anthropic":
        from anthropic import Anthropic
        _client = Anthropic()
    elif PROVIDER in ("azure", "openai"):
        return None
    else:
        raise RuntimeError(
            "EDUBOT_LLM_PROVIDER='mock': nenhum cliente real configurado.")
    return _client


# Modelos que já recusaram tool_choice forçado nesta execução do processo.
_NO_FORCED_TOOL_CHOICE = set()


def _forced_tool_name(tool_choice):
    if isinstance(tool_choice, dict) and tool_choice.get("type") == "tool":
        return tool_choice.get("name")
    return None


def _is_forced_tool_choice_rejection(err):
    return getattr(err, "status_code", None) == 400 and "tool_choice" in str(err)


def _degrade_forced_tool_choice(kwargs, tool_name):
    """Troca o tool_choice forçado por "auto" e pede a ferramenta no system."""
    kwargs["tool_choice"] = {"type": "auto"}
    hint = (f"Responda obrigatoriamente chamando a ferramenta `{tool_name}`, "
            "sem texto fora dela.")
    system = kwargs.get("system")
    if isinstance(system, list):
        kwargs["system"] = list(system) + [{"type": "text", "text": hint}]
    else:
        kwargs["system"] = ((system or "").rstrip() + "\n\n" + hint).strip()


def messages_create(system, messages, tools=None, max_tokens=None, model=None,
                    tool_choice=None, timeout=None, breaker="default"):
    """Porta única das chamadas pagas: confere o teto total antes e grava o gasto depois.

    Parâmetros em `_send`. Com o teto atingido levanta `ai_budget.AiPaused` sem tocar na
    rede nem no circuit breaker."""
    from edubot.services import ai_budget  # tardio: services importa agent
    ai_budget.ensure_available()
    try:
        resp = _send(system, messages, tools=tools, max_tokens=max_tokens, model=model,
                     tool_choice=tool_choice, timeout=timeout, breaker=breaker)
    except Exception as err:
        if "timeout" in type(err).__name__.lower():
            # O provider cobra mesmo quando paramos de esperar. Sem os números dele, conta
            # por cima: ~3 caracteres por token na entrada e a saída máxima permitida.
            sent = json.dumps([system, messages, tools], ensure_ascii=False, default=str)
            ai_budget.record(PROVIDER, model_id(model), {
                "input_tokens": len(sent) // 3, "output_tokens": max_tokens or MAX_TOKENS})
        raise
    ai_budget.record(PROVIDER, getattr(resp, "model", None) or model_id(model),
                     getattr(resp, "usage", None))
    return resp


STREAM_TIMEOUT = 60  # segundos sem receber nada do provider


def messages_stream(system, messages, max_tokens=None, model=None, timeout=None,
                    breaker="default", meta=None):
    """Como `messages_create`, em fluxo. Gera ("texto", str) e ("citacao", objeto).

    Mesmas garantias: teto conferido antes, breaker alimentado e gasto gravado uma única
    vez. Se o fluxo não chegar ao fim (desconexão ou erro no meio), grava por cima: a saída
    máxima permitida. `meta` (dict) recebe charged, model, input_tokens (já com o peso do
    cache) e output_tokens, para a rota registrar a decisão. Em azure/openai faz a chamada
    normal e entrega o texto inteiro."""
    from edubot.services import ai_budget  # tardio: services importa agent
    meta = {} if meta is None else meta

    def anotar(used_model, usage):
        get = ai_budget._get
        meta.update(charged=True, model=used_model,
                    input_tokens=int(get(usage, "input_tokens")
                                     + 1.25 * get(usage, "cache_creation_input_tokens")
                                     + 0.1 * get(usage, "cache_read_input_tokens")),
                    output_tokens=int(get(usage, "output_tokens")))

    if PROVIDER not in ("bedrock", "anthropic"):
        with ai_budget.conexao_propria():
            resp = messages_create(system, messages, max_tokens=max_tokens, model=model,
                                   timeout=timeout, breaker=breaker)
        anotar(resp.model, resp.usage)
        yield "texto", "".join(b.text for b in resp.content if b.type == "text")
        return

    def gravar(used_model, usage):
        anotar(used_model, usage)
        with ai_budget.conexao_propria():
            ai_budget.record(PROVIDER, used_model, usage)

    with ai_budget.conexao_propria():
        ai_budget.ensure_available()
    client = get_client()
    if hasattr(client, "with_options"):
        # O SDK repetiria 2 vezes por baixo: até 3 cobranças para uma gravada, e o aluno esperando.
        client = client.with_options(max_retries=0)
    max_tokens = max_tokens or MAX_TOKENS
    used_model = model_id(model)
    # Estimativa de entrada quando o provider não chegou a informar (~3 caracteres/token).
    estimated_in = len(json.dumps([system, messages], ensure_ascii=False, default=str)) // 3
    try:
        stream = client.messages.create(model=used_model, max_tokens=max_tokens, system=system,
                                        messages=messages, stream=True,
                                        timeout=timeout or STREAM_TIMEOUT)
    except Exception as err:
        _record_failure(breaker)
        if "timeout" in type(err).__name__.lower():
            gravar(used_model, {"input_tokens": estimated_in, "output_tokens": max_tokens})
        raise

    start_usage, output_tokens, complete = None, 0, False
    try:
        for event in stream:
            if event.type == "message_start":
                used_model = getattr(event.message, "model", None) or used_model
                start_usage = event.message.usage
            elif event.type == "content_block_delta":
                if event.delta.type == "text_delta":
                    yield "texto", event.delta.text
                elif event.delta.type == "citations_delta":
                    yield "citacao", event.delta.citation
            elif event.type == "message_delta":
                output_tokens = getattr(event.usage, "output_tokens", 0) or 0
            elif event.type == "message_stop":
                complete = True
        if not complete:
            raise ConnectionError("Fluxo da LLM terminou antes do fim da resposta.")
        _record_success(breaker)
    except Exception:
        _record_failure(breaker)
        raise
    finally:
        keys = ("input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")
        usage = {k: ai_budget._get(start_usage, k) for k in keys} if start_usage is not None \
            else {"input_tokens": estimated_in}
        usage["output_tokens"] = output_tokens if complete else max_tokens
        gravar(used_model, usage)   # antes de fechar: um erro no close não pode sumir com o gasto
        try:
            getattr(stream, "close", lambda: None)()
        except Exception:  # noqa: BLE001 — a conexão já não serve para mais nada
            pass


def _send(system, messages, tools=None, max_tokens=None, model=None,
          tool_choice=None, timeout=None, breaker="default"):
    """Chamada unificada à Messages API (compatível com Azure, Bedrock e Anthropic).

    `model` sobrescreve o modelo padrão nesta chamada (ex.: coach com modelo
    barato). `tool_choice` (formato Anthropic, ex.: {"type":"tool","name":X}) força
    o uso de uma ferramenta; `timeout` (s) vale para a chamada; `breaker` nomeia o
    circuit breaker alimentado (a autoria usa "authoring"). Devolve o envelope de
    resposta (com .content[], .stop_reason, .model, .usage).
    """
    if PROVIDER in ("azure", "openai"):
        try:
            resp = _azure_messages_create(
                system=system,
                messages=messages,
                tools=tools,
                max_tokens=max_tokens,
                model=model_id(model),
                tool_choice=tool_choice,
                timeout=timeout,
            )
            _record_success(breaker)
            return resp
        except Exception:
            _record_failure(breaker)
            raise

    client = get_client()
    kwargs = {
        "model": model_id(model),
        "max_tokens": max_tokens or MAX_TOKENS,
        "system": system,
        "messages": messages,
    }
    if tools:
        kwargs["tools"] = tools
        if tool_choice:
            kwargs["tool_choice"] = tool_choice
    if timeout:
        kwargs["timeout"] = timeout
    # Revisão Opus: a autoria já faz a própria nova tentativa (authoring._structured);
    # sem isto o SDK repetiria mais 2 vezes por baixo (até 6 requisições por etapa).
    if breaker == "authoring" and hasattr(client, "with_options"):
        client = client.with_options(max_retries=0)
    forced = _forced_tool_name(tool_choice) if tools else None
    if forced and kwargs["model"] in _NO_FORCED_TOOL_CHOICE:
        _degrade_forced_tool_choice(kwargs, forced)
    try:
        try:
            resp = client.messages.create(**kwargs)
        except Exception as err:
            # Modelos novos (Claude Opus 5.5, Sonnet 5.5, Fable 5.1+) recusam
            # tool_choice forçado com 400. Repete uma vez com "auto" + instrução
            # explícita no system e lembra do modelo para as próximas chamadas.
            if not (forced and _is_forced_tool_choice_rejection(err)):
                raise
            _NO_FORCED_TOOL_CHOICE.add(kwargs["model"])
            _degrade_forced_tool_choice(kwargs, forced)
            resp = client.messages.create(**kwargs)
    except Exception:
        # B.4: alimenta o circuit breaker e repropaga — os chamadores já tratam
        # a exceção degradando para template/mock (padrão best-effort).
        _record_failure(breaker)
        raise
    _record_success(breaker)
    return resp
