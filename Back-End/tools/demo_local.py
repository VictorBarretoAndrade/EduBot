"""Servidor de demonstração local, sem Docker nem MySQL.

    python Back-End/tools/demo_local.py [--porta 8090] [--recriar] [--pasta DIR]

API Flask sobre um SQLite em Back-End/.demo_local/demo.db (ou DIR/demo.db), só em
127.0.0.1, com a IA em modo mock, três matérias, um aluno no meio do caminho (Bruno),
duas turmas, a professora e a coordenadora. Sem --recriar o progresso é
reaproveitado; com ele, começa do zero. Não lê .env (por isso serve com waitress: o
app.run do Flask carregaria o .env se o python-dotenv estivesse instalado).
"""
import argparse
import datetime
import importlib
import json
import os
import pkgutil
import random
import secrets
import socket
import sys

BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PASTA = os.path.join(BACKEND, ".demo_local")
BANCO = os.path.join(PASTA, "demo.db")

ORIGENS = "http://127.0.0.1:5173,http://localhost:5173"


# ---------------------------------------------------------------------------
# Ambiente (tudo ANTES de importar o pacote edubot, que lê a config no import)
# ---------------------------------------------------------------------------
def usar_pasta(pasta):
    global PASTA, BANCO
    PASTA = os.path.abspath(pasta)
    BANCO = os.path.join(PASTA, "demo.db")


def preparar_pasta(recriar):
    os.makedirs(PASTA, exist_ok=True)
    ignorar = os.path.join(PASTA, ".gitignore")
    if not os.path.exists(ignorar):  # --pasta pode apontar para uma pasta que já tem o seu
        with open(ignorar, "w", encoding="utf-8") as f:
            f.write("*\n")  # banco e segredo nunca entram no git
    if recriar:
        apagar_banco()


def apagar_banco():
    for sufixo in ("", "-wal", "-shm", "-journal"):
        try:
            os.remove(BANCO + sufixo)
        except FileNotFoundError:
            pass
        except PermissionError:
            sys.exit(f"Não consegui apagar {BANCO}{sufixo}: feche o outro servidor de demonstração.")


def segredo():
    caminho = os.path.join(PASTA, "segredo")
    if os.path.exists(caminho):
        with open(caminho, encoding="utf-8") as f:
            valor = f.read().strip()
        if valor:
            return valor
    valor = secrets.token_hex(32)
    with open(caminho, "w", encoding="utf-8") as f:
        f.write(valor)
    return valor


def configurar_ambiente():
    os.environ.update(
        EDUBOT_DB="sqlite", EDUBOT_SQLITE_PATH=BANCO, EDUBOT_SECRET=segredo(),
        EDUBOT_LLM_PROVIDER="mock", EDUBOT_SCHEDULER="off", EDUBOT_SPEECH="off",
        EDUBOT_CONTENT_SEARCH="off", EDUBOT_CORS_ORIGINS=ORIGENS, EDUBOT_GAMIFICATION="on",
        EDUBOT_LOGIN_RA="1", EDUBOT_DEMO_SEM_LOGIN="0", EDUBOT_GOOGLE_CLIENT_ID="",
        EDUBOT_PROXY_HOPS="0", EDUBOT_DEBUG="0")
    sys.path.insert(0, BACKEND)


def todos_os_modelos():
    import edubot.data.models as pacote
    from edubot.data.models.base import BaseModel
    for info in pkgutil.iter_modules(pacote.__path__):
        importlib.import_module(f"{pacote.__name__}.{info.name}")

    def filhos(cls):
        for sub in cls.__subclasses__():
            yield sub
            yield from filhos(sub)

    return list(filhos(BaseModel))


# ---------------------------------------------------------------------------
# Conteúdo. Questão: (competência, dificuldade, PT, EN, certa, erradas PT, erradas EN, posição
# da certa). "erradas" tem 3 itens; EN igual ao PT quando é só símbolo.
# ---------------------------------------------------------------------------
def q(comp, dif, pt, en, pos, pt_alts, en_alts=None):
    """`pt_alts`/`en_alts`: a PRIMEIRA é a certa; ela vai para a posição `pos` (0 a 3)."""
    def mover(alts):
        certa, resto = alts[0], list(alts[1:])
        resto.insert(pos, certa)
        return resto
    return dict(comp=comp, dif=dif, pt=pt, en=en, resp="abcd"[pos],
                alts=mover(pt_alts), alts_en=mover(en_alts or pt_alts))


def s(sid, titulo, *paragrafos, **extra):
    blocos = [{"kind": "paragraph", "text": p} for p in paragrafos]
    if "dica" in extra:
        blocos.append({"kind": "callout", "variant": "dica", "title": "Dica", "text": extra["dica"]})
    if "exemplo" in extra:
        blocos.append({"kind": "callout", "variant": "exemplo", "title": "Exemplo", "text": extra["exemplo"]})
    if "lista" in extra:
        blocos.append({"kind": "list", "items": extra["lista"]})
    return {"id": sid, "heading": titulo, "blocks": blocos, "hasQuiz": False}


MATERIAS = [
    (1, "Computação Quântica", "Quantum Computing"),
    (2, "Cálculo", "Calculus"),
    (3, "Computação em Nuvem", "Cloud Computing"),
]

COMPETENCIAS = [  # (id, matéria, PT, EN)
    (1, 1, "Qubit e superposição", "Qubit and superposition"),
    (2, 1, "Medição", "Measurement"),
    (3, 1, "Portas quânticas", "Quantum gates"),
    (4, 1, "Emaranhamento", "Entanglement"),
    (5, 2, "Limites", "Limits"),
    (6, 2, "Regras de derivação", "Differentiation rules"),
    (7, 2, "Regra da cadeia", "Chain rule"),
    (8, 2, "Integrais", "Integrals"),
    (9, 3, "Modelos de serviço", "Service models"),
    (10, 3, "Regiões e zonas", "Regions and zones"),
    (11, 3, "Elasticidade", "Elasticity"),
    (12, 3, "Contêineres e custo", "Containers and cost"),
]

# Vídeos e podcasts reais, os mesmos da migration 032.
# (id, módulo, competência, tipo, título, título em inglês, URL, URL em inglês, duração em s)
_YT = "https://www.youtube.com/watch?v="
_RSS = "https://anchor.fm/s/{}/podcast/play/{}/https%3A%2F%2Fd3ctxlq1ktw2nl.cloudfront.net%2Fstaging%2F{}.mp3"
MIDIAS = [
    (101, 1, 1, "video", "Vídeo: O qubit, o bit quântico (IF-USP)", "Video: What is a qubit?",
     _YT + "Nc-xoGjkqPw", _YT + "90za6mazNps", 305),
    (102, 1, 1, "podcast", "Podcast: Computação quântica, desafios e aplicações (PodCIn/UFPE)",
     "Podcast: Quantum computing, challenges and applications (PodCIn/UFPE, in Portuguese)",
     _RSS.format("65c4e568", "68283462", "2023-3-9%2F7a041434-a0f9-3300-8a55-0f54572ba5cf"), None, 2705),
    (103, 2, 3, "video", "Vídeo: Introdução à Computação Quântica", "Video: Introduction to Quantum Computing",
     _YT + "SUTKLyJ-5bo", _YT + "QuR969uMICM", 827),
    (104, 3, 5, "video", "Vídeo: Entendendo limites de forma intuitiva", "Video: Understanding limits intuitively",
     _YT + "8jaLYCGG7io", _YT + "riXcZT2ICjA", 763),
    (105, 4, 6, "video", "Vídeo: O que é uma derivada", "Video: Derivatives from scratch (3Blue1Brown)",
     _YT + "BtsDNUzUUZU", _YT + "9vKqVkMQHKk", 912),
    (106, 5, 8, "video", "Vídeo: Integração e o teorema fundamental do Cálculo", "Video: Integration, the core idea",
     _YT + "FUDzXCvh2Ec", _YT + "rfG8ce4nNh0", 594),
    (107, 6, 9, "video", "Vídeo: Computação em nuvem explicada", "Video: Cloud computing explained",
     _YT + "97l0Ahu2efE", _YT + "_a6us8kaq0g", 667),
]

MODULOS = [
    {"ova": 1, "materia": 1, "pos": 1, "pt": "Introdução à computação quântica",
     "en": "Introduction to quantum computing",
     "atividades": [("Explore a esfera de Bloch", "Explore the Bloch sphere"),
                    ("Lista: probabilidades de medição", "Problem set: measurement probabilities")],
     "secoes": [
         s("o-que-e-um-qubit", "O que é um qubit",
           "O bit clássico vale 0 ou 1. O qubit é a unidade de informação quântica: o seu estado "
           "pode combinar os dois valores, escritos como |0⟩ e |1⟩.",
           "Na notação de Dirac, um estado geral é α|0⟩ + β|1⟩. Os números α e β são as amplitudes."),
         s("superposicao", "Superposição",
           "Superposição é o estado em que as duas amplitudes são diferentes de zero. Não é um valor "
           "intermediário entre 0 e 1: é uma combinação que ainda pode interferir.",
           exemplo="No estado (|0⟩ + |1⟩)/√2, medir dá 0 ou 1 com 50% de chance cada."),
         s("medicao", "Medição",
           "Medir um qubit produz um bit: 0 com probabilidade |α|² ou 1 com probabilidade |β|². "
           "As duas probabilidades somam 1.",
           "Depois da medição o estado passa a ser o resultado obtido, e a superposição anterior se perde."),
         s("esfera-de-bloch", "Esfera de Bloch",
           "Cada estado puro de um qubit pode ser desenhado como um ponto na superfície de uma esfera. "
           "O polo norte é |0⟩ e o polo sul é |1⟩.",
           dica="Os pontos do equador são as superposições com 50% de chance para cada resultado."),
     ],
     "questoes": [
         q(1, 1, "O que distingue um qubit de um bit clássico?", "What sets a qubit apart from a classical bit?", 1,
           ["Ele pode estar numa superposição de |0⟩ e |1⟩", "Ele armazena infinitos bits legíveis",
            "Ele só vale 1", "Ele nunca pode ser medido"],
           ["It can be in a superposition of |0⟩ and |1⟩", "It stores infinitely many readable bits",
            "It can only be 1", "It can never be measured"]),
         q(1, 1, "Em α|0⟩ + β|1⟩, o que são α e β?", "In α|0⟩ + β|1⟩, what are α and β?", 3,
           ["Amplitudes", "Bits já medidos", "Portas lógicas", "Temperaturas"],
           ["Amplitudes", "Already measured bits", "Logic gates", "Temperatures"]),
         q(1, 2, "Onde fica o estado |0⟩ na esfera de Bloch?", "Where is the |0⟩ state on the Bloch sphere?", 0,
           ["No polo norte", "No polo sul", "No equador", "No centro"],
           ["At the north pole", "At the south pole", "On the equator", "At the center"]),
         q(2, 1, "Qual é a chance de medir 0 em (|0⟩ + |1⟩)/√2?",
           "What is the chance of measuring 0 in (|0⟩ + |1⟩)/√2?", 2,
           ["50%", "0%", "25%", "100%"]),
         q(2, 2, "Depois de medir um qubit e obter 1, uma nova medição imediata na mesma base dá…",
           "After measuring a qubit and getting 1, an immediate new measurement in the same basis gives…", 1,
           ["1", "0", "0 ou 1, ao acaso", "nenhum resultado"],
           ["1", "0", "0 or 1, at random", "no result"]),
     ]},
    {"ova": 2, "materia": 1, "pos": 2, "pt": "Aprofundando: portas e emaranhamento",
     "en": "Going further: gates and entanglement", "atividades": [],
     "secoes": [
         s("porta-x", "Porta X",
           "Portas quânticas transformam o estado de um qubit. A porta X troca |0⟩ por |1⟩ e |1⟩ por |0⟩, "
           "como um NOT."),
         s("porta-hadamard", "Porta Hadamard",
           "A porta Hadamard leva |0⟩ a uma superposição igual, (|0⟩ + |1⟩)/√2.",
           dica="Aplicada duas vezes seguidas, a Hadamard desfaz a si mesma."),
         s("circuitos", "Circuitos",
           "Um circuito quântico é uma sequência de portas lida da esquerda para a direita.",
           "A ordem importa: trocar duas portas de lugar pode mudar o resultado."),
         s("cnot", "Porta CNOT",
           "A CNOT age em dois qubits: inverte o alvo apenas quando o controle vale 1.",
           lista=["|00⟩ continua |00⟩", "|01⟩ continua |01⟩", "|10⟩ vira |11⟩", "|11⟩ vira |10⟩"]),
         s("emaranhamento", "Emaranhamento",
           "Quando dois qubits ficam emaranhados, o resultado de um passa a depender do outro.",
           exemplo="No par de Bell (|00⟩ + |11⟩)/√2, medir o primeiro já diz o que sairá no segundo."),
     ],
     "questoes": [
         q(3, 1, "A porta X aplicada a |0⟩ resulta em…", "The X gate applied to |0⟩ gives…", 1,
           ["|1⟩", "|0⟩", "superposição igual", "nada definido"],
           ["|1⟩", "|0⟩", "an equal superposition", "nothing defined"]),
         q(3, 1, "Qual porta leva |0⟩ a uma superposição igual?",
           "Which gate takes |0⟩ to an equal superposition?", 3,
           ["Hadamard", "X", "Z", "Identidade"], ["Hadamard", "X", "Z", "Identity"]),
         q(3, 2, "Duas portas Hadamard seguidas em |0⟩ resultam em…",
           "Two Hadamard gates in a row on |0⟩ give…", 0,
           ["|0⟩", "|1⟩", "superposição igual", "nada definido"],
           ["|0⟩", "|1⟩", "an equal superposition", "nothing defined"]),
         q(4, 2, "No par de Bell (|00⟩ + |11⟩)/√2, a primeira medida deu 0. Na mesma base, a segunda dá…",
           "In the Bell pair (|00⟩ + |11⟩)/√2, the first measurement gave 0. In the same basis, the second gives…", 2,
           ["0", "1", "0 ou 1, ao acaso", "nenhum resultado"], ["0", "1", "0 or 1, at random", "no result"]),
         q(4, 2, "Partindo de |00⟩: Hadamard no primeiro qubit e depois CNOT com ele de controle. O que se forma?",
           "Starting from |00⟩: Hadamard on the first qubit, then CNOT with it as control. What is formed?", 1,
           ["Um par emaranhado", "Dois qubits independentes", "O estado |11⟩", "Um bit clássico"],
           ["An entangled pair", "Two independent qubits", "The |11⟩ state", "A classical bit"]),
     ]},
    {"ova": 3, "materia": 2, "pos": 1, "pt": "Limites", "en": "Limits",
     "atividades": [("Lista: limites e continuidade", "Problem set: limits and continuity")],
     "secoes": [
         s("ideia-de-limite", "Ideia de limite",
           "O limite descreve para onde f(x) vai quando x se aproxima de um valor, mesmo que a função "
           "não esteja definida exatamente ali.",
           exemplo="(x² − 1)/(x − 1) não existe em x = 1, mas se aproxima de 2 quando x se aproxima de 1."),
         s("limites-laterais", "Limites laterais",
           "Podemos chegar a um ponto pela esquerda ou pela direita. O limite existe somente quando os "
           "dois lados levam ao mesmo valor."),
         s("continuidade", "Continuidade",
           "Uma função é contínua em a quando três coisas acontecem:",
           lista=["f(a) existe", "o limite em a existe", "o limite é igual a f(a)"]),
         s("limites-no-infinito", "Limites no infinito",
           "Também perguntamos o que acontece quando x cresce sem parar. Frações como 1/x se aproximam "
           "de zero."),
     ],
     "questoes": [
         q(5, 1, "Quanto vale o limite de 3x + 1 quando x tende a 2?",
           "What is the limit of 3x + 1 as x approaches 2?", 2, ["7", "3", "6", "9"]),
         q(5, 2, "Quanto vale o limite de (x² − 1)/(x − 1) quando x tende a 1?",
           "What is the limit of (x² − 1)/(x − 1) as x approaches 1?", 0,
           ["2", "0", "1", "Não existe"], ["2", "0", "1", "It does not exist"]),
         q(5, 1, "Se o limite pela esquerda é 1 e pela direita é 4, o limite no ponto…",
           "If the left-hand limit is 1 and the right-hand limit is 4, the limit at the point…", 3,
           ["não existe", "é 1", "é 4", "é 2,5"], ["does not exist", "is 1", "is 4", "is 2.5"]),
         q(5, 2, "Para f ser contínua em a, o limite de f em a precisa ser igual a…",
           "For f to be continuous at a, the limit of f at a must equal…", 1,
           ["f(a)", "a", "zero", "f'(a)"], ["f(a)", "a", "zero", "f'(a)"]),
         q(5, 1, "Quanto vale o limite de 1/x quando x cresce sem parar?",
           "What is the limit of 1/x as x grows without bound?", 2,
           ["0", "1", "Infinito", "−1"], ["0", "1", "Infinity", "−1"]),
     ]},
    {"ova": 4, "materia": 2, "pos": 2, "pt": "Derivadas", "en": "Derivatives",
     "atividades": [("Lista: regras de derivação", "Problem set: differentiation rules")],
     "secoes": [
         s("taxa-de-variacao", "Taxa de variação",
           "A derivada mede a inclinação da curva num ponto. Trecho plano, derivada zero. Quanto mais "
           "íngreme a subida, maior a derivada."),
         s("regras-de-derivacao", "Regras de derivação",
           "Na regra da potência, o expoente desce multiplicando e diminui em uma unidade.",
           lista=["A derivada de uma constante é 0", "A derivada de xⁿ é n·xⁿ⁻¹",
                  "A derivada de uma soma é a soma das derivadas"]),
         s("regra-da-cadeia", "Regra da cadeia",
           "Quando há uma função dentro da outra, derive a de fora, mantenha a de dentro e multiplique "
           "pela derivada da de dentro.",
           exemplo="A derivada de (2x + 1)² é 2(2x + 1)·2 = 4(2x + 1)."),
         s("maximos-e-minimos", "Máximos e mínimos",
           "Onde a função atinge um máximo ou mínimo suave, a inclinação é zero. Por isso começamos a "
           "busca resolvendo f'(x) = 0."),
     ],
     "questoes": [
         q(6, 1, "Para f(x) = x², qual é a inclinação em x = 3?", "For f(x) = x², what is the slope at x = 3?", 1,
           ["6", "3", "9", "12"]),
         q(6, 1, "A derivada de 5x³ é…", "The derivative of 5x³ is…", 0, ["15x²", "5x²", "15x³", "8x²"]),
         q(7, 2, "A derivada de (2x + 1)² é…", "The derivative of (2x + 1)² is…", 3,
           ["4(2x + 1)", "2(2x + 1)", "2x + 1", "4x²"]),
         q(7, 3, "A derivada de (x² + 1)³ é…", "The derivative of (x² + 1)³ is…", 2,
           ["6x(x² + 1)²", "3(x² + 1)²", "6x(x² + 1)³", "2x(x² + 1)²"]),
         q(6, 2, "Para f(x) = x² − 4x, em que ponto a inclinação é zero?",
           "For f(x) = x² − 4x, where is the slope zero?", 1, ["x = 2", "x = 0", "x = 4", "x = −4"]),
     ]},
    {"ova": 5, "materia": 2, "pos": 3, "pt": "Integrais", "en": "Integrals",
     "atividades": [("Lista: áreas e primitivas", "Problem set: areas and antiderivatives")],
     "secoes": [
         s("area-sob-a-curva", "Área sob a curva",
           "A integral definida soma fatias muito finas de área embaixo da curva. É assim que se passa "
           "da velocidade para a distância percorrida."),
         s("primitivas", "Primitivas",
           "Achar uma primitiva é derivar ao contrário: qual função, derivada, dá a função que temos?",
           dica="Toda primitiva admite uma constante somada, porque a derivada da constante é zero."),
         s("teorema-fundamental", "Teorema fundamental do cálculo",
           "Se F é uma primitiva de f, a integral de f entre a e b vale F(b) − F(a)."),
         s("integracao-por-partes", "Integração por partes",
           "A integração por partes vem da regra do produto integrada dos dois lados.",
           exemplo="∫u dv = uv − ∫v du."),
     ],
     "questoes": [
         q(8, 1, "Quanto vale a integral da constante 2 entre 0 e 5?",
           "What is the integral of the constant 2 from 0 to 5?", 2, ["10", "5", "7", "25"]),
         q(8, 1, "Uma primitiva de 3x² é…", "An antiderivative of 3x² is…", 1, ["x³", "6x", "3x³", "x²"]),
         q(8, 2, "Quanto vale a integral de x entre 0 e 4?", "What is the integral of x from 0 to 4?", 3,
           ["8", "4", "12", "16"]),
         q(8, 2, "A integração por partes nasce de qual regra de derivação?",
           "Integration by parts comes from which differentiation rule?", 0,
           ["Do produto", "Da cadeia", "Do quociente", "Da potência"],
           ["The product rule", "The chain rule", "The quotient rule", "The power rule"]),
         q(8, 3, "Quanto vale a integral de 3x² entre 1 e 2?", "What is the integral of 3x² from 1 to 2?", 1,
           ["7", "3", "8", "9"]),
     ]},
    {"ova": 6, "materia": 3, "pos": 1, "pt": "Fundamentos da nuvem", "en": "Cloud fundamentals",
     "atividades": [],
     "secoes": [
         s("o-que-e-nuvem", "O que é nuvem",
           "Computação em nuvem é usar recursos de computação pela rede, sob demanda, pagando conforme "
           "o uso em vez de comprar o equipamento."),
         s("iaas-paas-saas", "IaaS, PaaS e SaaS",
           "Os três modelos de serviço mudam o quanto você administra.",
           lista=["IaaS: você aluga máquinas, rede e disco", "PaaS: você entrega o código e a plataforma executa",
                  "SaaS: você usa o software pronto"]),
         s("regioes-e-zonas", "Regiões e zonas",
           "Uma região é uma área geográfica do provedor. Dentro dela há zonas de disponibilidade, "
           "isoladas entre si para que uma falha não derrube todas.",
           dica="Distribuir a aplicação em mais de uma zona aumenta a disponibilidade."),
         s("responsabilidade-compartilhada", "Responsabilidade compartilhada",
           "O provedor cuida da infraestrutura física. O cliente continua responsável pelos seus dados, "
           "acessos e configurações."),
     ],
     "questoes": [
         q(9, 1, "Um serviço de e-mail usado direto no navegador é um exemplo de…",
           "An email service used straight from the browser is an example of…", 1,
           ["SaaS", "IaaS", "PaaS", "hardware local"], ["SaaS", "IaaS", "PaaS", "on-premises hardware"]),
         q(9, 1, "Em qual modelo você aluga máquinas virtuais e administra o sistema operacional?",
           "In which model do you rent virtual machines and manage the operating system?", 2,
           ["IaaS", "SaaS", "PaaS", "Nenhum"], ["IaaS", "SaaS", "PaaS", "None"]),
         q(9, 2, "Em PaaS, o que o cliente entrega principalmente?",
           "In PaaS, what does the customer mainly provide?", 0,
           ["A aplicação e os dados", "Os servidores físicos", "O datacenter", "Os cabos de rede"],
           ["The application and the data", "The physical servers", "The data center", "The network cables"]),
         q(10, 1, "Para que servem várias zonas de disponibilidade numa região?",
           "What are multiple availability zones in a region for?", 3,
           ["Continuar funcionando se uma zona falhar", "Eliminar todo custo",
            "Dispensar cópias de segurança", "Acabar com a latência"],
           ["To keep running if one zone fails", "To remove all costs",
            "To make backups unnecessary", "To eliminate latency"]),
         q(10, 2, "Qual critério ajuda a escolher a região de uma aplicação?",
           "Which criterion helps choose an application's region?", 1,
           ["A proximidade dos usuários", "A ordem alfabética", "A cor do painel", "O nome do projeto"],
           ["How close it is to users", "Alphabetical order", "The dashboard color", "The project name"]),
     ]},
    {"ova": 7, "materia": 3, "pos": 2, "pt": "A nuvem na prática", "en": "The cloud in practice",
     "atividades": [],
     "secoes": [
         s("conteineres", "Contêineres",
           "Um contêiner empacota a aplicação com as suas dependências. Contêineres na mesma máquina "
           "compartilham o kernel, por isso são mais leves que máquinas virtuais."),
         s("elasticidade", "Elasticidade",
           "Elasticidade é ajustar os recursos conforme a demanda: eles crescem no pico e encolhem depois."),
         s("custo", "Custo",
           "Na nuvem, recurso ligado é recurso cobrado, mesmo parado.",
           lista=["Desligue o que não está em uso", "Defina alertas de orçamento",
                  "Dimensione pela medição, não pelo palpite"]),
         s("monitoramento", "Monitoramento",
           "Métricas e registros mostram a saúde da aplicação e alimentam o escalonamento automático."),
     ],
     "questoes": [
         q(11, 1, "Elasticidade na nuvem é…", "Elasticity in the cloud is…", 1,
           ["ajustar os recursos conforme a demanda", "comprar servidores maiores",
            "copiar os dados em duas regiões", "reduzir a latência"],
           ["adjusting resources to demand", "buying bigger servers",
            "copying data to two regions", "reducing latency"]),
         q(11, 2, "Escalar horizontalmente significa…", "Scaling horizontally means…", 2,
           ["adicionar mais instâncias", "trocar por um processador mais rápido",
            "apagar registros antigos", "mudar a linguagem do código"],
           ["adding more instances", "switching to a faster processor",
            "deleting old logs", "changing the programming language"]),
         q(12, 1, "Contêineres na mesma máquina compartilham…", "Containers on the same machine share…", 0,
           ["o kernel do sistema operacional", "o mesmo código", "a mesma imagem", "os mesmos dados"],
           ["the operating system kernel", "the same code", "the same image", "the same data"]),
         q(12, 1, "Qual prática ajuda a controlar o custo na nuvem?",
           "Which practice helps control cloud cost?", 3,
           ["Desligar recursos sem uso", "Manter tudo ligado por garantia",
            "Ignorar os alertas", "Superdimensionar sempre"],
           ["Shutting down unused resources", "Keeping everything on just in case",
            "Ignoring alerts", "Always over-provisioning"]),
         q(11, 2, "O que costuma disparar o escalonamento automático?",
           "What usually triggers auto scaling?", 2,
           ["Uma métrica, como o uso de CPU", "O nome da aplicação",
            "A cor do painel", "O tamanho do logotipo"],
           ["A metric such as CPU usage", "The application name",
            "The dashboard color", "The logo size"]),
     ]},
]


# ---------------------------------------------------------------------------
# Semeadura
# ---------------------------------------------------------------------------
def semear():
    from edubot.api.auth import hash_password
    from edubot.data.models.answers import Answers
    from edubot.data.models.attempts import Attempts
    from edubot.data.models.classes import Classes, ClassSubjects
    from edubot.data.models.competencies import Competencies
    from edubot.data.models.courses import Courses
    from edubot.data.models.offerings import Offerings
    from edubot.data.models.ova_content import OvaContent
    from edubot.data.models.ova_progress import OVAProgress
    from edubot.data.models.ovas import OVAs
    from edubot.data.models.questions import Questions
    from edubot.data.models.resource_progress import ResourceProgress
    from edubot.data.models.resources import Resources
    from edubot.data.models.review_schedule import ReviewSchedule
    from edubot.data.models.student_mastery_history import StudentMasteryHistory
    from edubot.data.models.students import Students
    from edubot.data.models.subjects import Subjects
    from edubot.services import ova_schema
    from edubot.services.consents import set_consent
    from edubot.services.gamification import award, check_achievements, update_streak
    from edubot.services.mastery import update_on_attempt

    agora = datetime.datetime.now()
    hoje = agora.date()

    def momento(dias, hora=19, minuto=0):
        return datetime.datetime.combine(hoje - datetime.timedelta(days=dias), datetime.time(hora, minuto))

    Courses.create(course_id=1, course_name="Engenharia de Computação", course_name_en="Computer Engineering")
    Classes.create(class_id=1, course_id=1, class_name="Engenharia de Computação",
                   class_name_en="Computer Engineering", term=f"{hoje.year}.2", created_at=momento(60))
    for sid, pt, en in MATERIAS:
        Subjects.create(subject_id=sid, subject_name=pt, subject_name_en=en)
        Offerings.create(course_id=1, subject_id=sid)
        ClassSubjects.create(class_id=1, subject_id=sid)
    for cid, materia, pt, en in COMPETENCIAS:
        Competencies.create(competency_id=cid, subject_id=materia,
                            competency_description=pt, competency_description_en=en)

    bruno = Students.create(student_id=1, ra="1", student_password=hash_password("1"),
                            student_name="Bruno Costa", course_id=1, class_id=1,
                            is_admin=False, role="aluno")
    Students.create(student_id=2, ra="2", student_password=hash_password("2"),
                    student_name="Marina Alves", course_id=1, class_id=1,
                    is_admin=False, role="tutor")
    set_consent(bruno, "tracking_pedagogico", True)
    set_consent(bruno, "ia_sobre_dados", True)

    questoes, atividades = {}, {}
    proxima_questao = proximo_recurso = 1
    for m in MODULOS:
        ova = m["ova"]
        OVAs.create(ova_id=ova, ova_name=m["pt"], ova_name_en=m["en"], subject_id=m["materia"],
                    num_interactions=0, link="", quiz_gate_perc=60, content_source="db",
                    position=m["pos"])
        conteudo = {"title": m["pt"], "heroLabel": None, "intro": None, "sections": m["secoes"]}
        erros = ova_schema.validate_content(conteudo)
        if erros:
            raise SystemExit(f"Conteúdo inválido no módulo {ova}: {erros}")
        OvaContent.create(ova_id=ova, lang="pt", version=1, content_json=conteudo, created_at=momento(30))
        for item in m["questoes"]:
            Questions.create(question_id=proxima_questao, ova_id=ova, competency_id=item["comp"],
                             difficulty=item["dif"], statement=item["pt"], statement_en=item["en"],
                             alternatives={"alternatives": item["alts"]},
                             alternatives_en={"alternatives": item["alts_en"]}, answer=item["resp"])
            questoes.setdefault(ova, []).append((proxima_questao, item["comp"]))
            proxima_questao += 1
        for pt, en in m["atividades"]:
            Resources.create(resource_id=proximo_recurso, ova_id=ova, resource_type="atividade",
                             resource_title=pt, resource_title_en=en, resource_url="",
                             competency_id=m["questoes"][0]["comp"])
            atividades.setdefault(ova, []).append(proximo_recurso)
            proximo_recurso += 1

    for rid, ova, comp, tipo, pt, en, url, url_en, duracao in MIDIAS:
        Resources.create(resource_id=rid, ova_id=ova, resource_type=tipo, resource_title=pt,
                         resource_title_en=en, resource_url=url, resource_url_en=url_en,
                         media_type="youtube" if tipo == "video" else "upload",
                         duration_seconds=duracao, competency_id=comp)

    # Leitura: (módulo, % lido, concluído, dias atrás, segundos). O módulo 2 de
    # Quântica é o acesso mais recente; os módulos 4 e 5 ficam intocados.
    for ova, perc, feito, dias, segundos in (
            (6, 100, True, 12, 820), (7, 100, True, 10, 900), (3, 100, True, 6, 760),
            (1, 100, True, 3, 880), (2, 39, False, 1, 310)):
        OVAProgress.create(student_id=bruno, ova_id=ova, perc_scrolled=perc, completed=feito,
                           read_time=segundos, last_access=momento(dias, 20))
    for ova, dias in ((1, 2), (3, 5)):
        for rid in atividades.get(ova, []):
            ResourceProgress.create(student_id=bruno, resource_id=rid, perc_consumed=100,
                                    seconds_consumed=240, completed=True, last_access=momento(dias))

    # Quiz: tentativas em ordem cronológica, pelo BKT real. True = acertou de primeira.
    for ova, dias, acertos in (
            (6, 11, (True, True, True, True, True)),
            (7, 9, (True, True, False, True, True)),
            (3, 5, (True, False, True, True, True)),
            (1, 2, (True, True, True, False, True))):
        for i, ((qid, comp), acertou) in enumerate(zip(questoes[ova], acertos)):
            quando = momento(dias, 19, i * 2)
            Attempts.create(student_id=bruno, question_id=qid, is_correct=acertou, attempt_time=quando)
            if acertou:
                Answers.create(student_id=bruno, question_id=qid)
            dominio = update_on_attempt(1, comp, acertou, now=quando)
            StudentMasteryHistory.replace(student_id=1, competency_id=comp,
                                          snapshot_date=quando.date(), p_mastery=dominio).execute()

    # Revisões: duas vencem hoje (Nuvem). As outras ficam além da janela de 7 dias.
    for comp, dias, intervalo, status in (
            (10, 0, 3, "vencida"), (11, 0, 3, "vencida"),
            (9, 12, 14, "agendada"), (1, 10, 12, "agendada"), (5, 9, 14, "agendada")):
        ReviewSchedule.create(student_id=1, competency_id=comp,
                              due_date=hoje + datetime.timedelta(days=dias), interval_days=intervalo,
                              status=status, created_by="rule", created_at=momento(3))

    # Sequência de 4 dias (até ontem: estudar hoje vira 5) e o XP correspondente.
    for dias in (4, 3, 2, 1):
        dia = hoje - datetime.timedelta(days=dias)
        update_streak(1, today=dia)
        award(1, "dia_de_estudo", today=dia)
    for ova, dias in ((6, 4), (7, 3), (3, 2), (1, 1)):
        dia = hoje - datetime.timedelta(days=dias)
        award(1, "modulo_concluido", "ova", ova, today=dia)
        award(1, "quiz_do_modulo", "ova", ova, today=dia)
    check_achievements(1)


# ---------------------------------------------------------------------------
# Turma, coordenação e o que os painéis de professor e gestor leem. Nada aqui grava
# em nome do Bruno (student_id 1): os números dele são os de semear().
# ---------------------------------------------------------------------------
# (RA, nome, perfil, turma, dias desde o último acesso, sequência, ranking,
#  módulos em ordem de estudo como (módulo, % lido, dias atrás))
TURMA = [
    (11, "Larissa Monteiro Prado", "topo", 1, 1, 12, True,
     ((6, 100, 34), (7, 100, 27), (3, 100, 20), (4, 100, 13), (1, 100, 6), (2, 100, 3), (5, 100, 1))),
    (12, "Rafael Tanaka", "topo", 1, 1, 9, True,
     ((3, 100, 31), (4, 100, 24), (5, 100, 17), (6, 100, 12), (7, 100, 8), (1, 100, 4), (2, 100, 1))),
    (13, "Maria Eduarda Albuquerque Cavalcanti de Figueiredo Nascimento", "bom", 1, 1, 5, True,
     ((6, 100, 30), (7, 100, 22), (3, 100, 15), (1, 100, 5), (4, 80, 1))),
    (14, "João Pedro Sampaio", "bom", 1, 1, 3, True,
     ((3, 100, 26), (6, 100, 18), (1, 100, 9), (7, 100, 4), (2, 75, 1))),
    (15, "Camila Ferreira dos Santos", "bom", 1, 2, 1, False,
     ((6, 100, 28), (1, 100, 19), (3, 100, 11), (4, 100, 5), (7, 70, 2))),
    (16, "Ana Sá", "meio", 1, 2, 2, True,
     ((6, 100, 25), (3, 100, 14), (1, 90, 6), (7, 65, 2))),
    (17, "Thiago Ribeiro Lima", "meio", 1, 3, 0, False,
     ((3, 100, 23), (6, 100, 10), (4, 60, 3))),
    (18, "Juliana Oliveira", "meio", 1, 4, 0, False,
     ((6, 100, 29), (1, 100, 16), (3, 75, 4))),
    (19, "Gustavo Henrique Barros", "risco", 1, 9, 0, False,
     ((6, 65, 15), (3, 10, 9))),
    (20, "Letícia Moraes", "risco", 1, 13, 0, False,
     ((3, 62, 21), (6, 12, 13))),
    (21, "Diego Araújo", "nunca", 1, None, 0, False, ()),
    # Segunda turma, pequena: só Cálculo e Nuvem.
    (31, "Beatriz Nunes", "bom", 2, 1, 4, True, ((3, 100, 17), (6, 100, 9), (4, 100, 1))),
    (32, "Vinícius Cardoso", "meio", 2, 3, 0, False, ((6, 100, 20), (3, 85, 3))),
    (33, "Fernanda Lopes", "meio", 2, 2, 1, False, ((3, 100, 12), (7, 70, 2))),
]
# Quem entrou no ranking aparece com o apelido que escolheu.
APELIDOS = {11: "Lari", 12: "Tanaka", 13: "Duda", 14: "JP", 16: "Aninha", 31: "Bia"}
CHANCE_DE_ERRO = {"topo": 0.04, "bom": 0.16, "meio": 0.38, "risco": 0.75}
SECOES_DIFICEIS = {"medicao", "cnot", "regra-da-cadeia"}


def semear_turma():
    from edubot.api.auth import hash_password
    from edubot.data.models.access_log import AccessLog
    from edubot.data.models.agent_decisions import AgentDecisions
    from edubot.data.models.alerts import Alerts
    from edubot.data.models.answers import Answers
    from edubot.data.models.attempts import Attempts
    from edubot.data.models.classes import Classes, ClassSubjects
    from edubot.data.models.interventions import Interventions
    from edubot.data.models.learning_events import LearningEvents
    from edubot.data.models.ova_progress import OVAProgress
    from edubot.data.models.ova_section_progress import OVASectionProgress
    from edubot.data.models.questions import Questions
    from edubot.data.models.resource_progress import ResourceProgress
    from edubot.data.models.resources import Resources
    from edubot.data.models.review_schedule import ReviewSchedule
    from edubot.data.models.student_mastery_history import StudentMasteryHistory
    from edubot.data.models.students import Students
    from edubot.services.consents import set_consent
    from edubot.services.gamification import award, check_achievements, update_streak
    from edubot.services.mastery import update_on_attempt
    from edubot.services.media import bitmap_dos_trechos

    rng = random.Random(2026)
    sorte = random.Random(32)  # à parte: o vídeo não muda o resto da turma
    agora = datetime.datetime.now()
    hoje = agora.date()
    utc = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)

    def momento(dias, hora=19, minuto=0):
        return datetime.datetime.combine(hoje - datetime.timedelta(days=dias), datetime.time(hora, minuto))

    def evento(sid, verbo, tipo, objeto, quando, **contexto):
        LearningEvents.create(student_id=sid, verb=verbo, object_type=tipo, object_id=objeto,
                              context=contexto or None, occurred_at=quando)

    def acesso(sid, dias):
        AccessLog.create(student_id=sid, method="senha", email=None,
                         accessed_at=utc - datetime.timedelta(days=dias, minutes=rng.randrange(600)))

    Classes.create(class_id=2, course_id=1, class_name="Engenharia de Computação (noturno)",
                   class_name_en="Computer Engineering (evening)", term=f"{hoje.year}.2",
                   created_at=momento(60))
    for materia in (2, 3):
        ClassSubjects.create(class_id=2, subject_id=materia)

    Students.create(student_id=4, ra="4", student_password=hash_password("4"),
                    student_name="Patrícia Nogueira", course_id=1, class_id=None,
                    is_admin=True, role="admin")

    conteudo = {m["ova"]: m["secoes"] for m in MODULOS}
    questoes, atividades = {}, {}
    for item in Questions.select().order_by(Questions.question_id):
        questoes.setdefault(item.__data__["ova_id"], []).append(item)
    for item in (Resources.select().where(Resources.resource_type == "atividade")
                 .order_by(Resources.resource_id)):
        atividades.setdefault(item.__data__["ova_id"], []).append(item.resource_id)

    erros_na_dificil = 0
    for ra, nome, perfil, turma, ultimo, sequencia, ranking, modulos in TURMA:
        aluno = Students.create(student_id=ra, ra=str(ra), student_password=hash_password(str(ra)),
                                student_name=nome, course_id=1, class_id=turma, nickname=APELIDOS.get(ra),
                                is_admin=False, role="aluno")
        if perfil == "nunca":
            # Linha sem data: sem ela o painel do professor não lista quem nunca entrou.
            OVAProgress.create(student_id=ra, ova_id=6, perc_scrolled=0, completed=False,
                               read_time=0, last_access=None)
            continue
        set_consent(aluno, "tracking_pedagogico", True)
        set_consent(aluno, "ia_sobre_dados", True)
        if ranking:
            set_consent(aluno, "ranking_turma", True)

        for ova, perc, dias in modulos:
            OVAProgress.create(student_id=ra, ova_id=ova, perc_scrolled=perc, completed=perc == 100,
                               read_time=int(perc * rng.uniform(7, 10)), last_access=momento(dias, 18))
            secoes = conteudo[ova]
            for indice, secao in enumerate(secoes[:max(1, round(len(secoes) * perc / 100))]):
                dificil = secao["id"] in SECOES_DIFICEIS
                OVASectionProgress.create(
                    student_id=ra, ova_id=ova, section_id=secao["id"], section_index=indice,
                    active_seconds=int(rng.uniform(50, 110) * (2.6 if dificil else 1)),
                    max_scroll_perc=100, visits=rng.randint(2, 3) if dificil else 1,
                    words=len(str(secao["blocks"]).split()),
                    last_access=momento(dias, 18, 10))
            if perc == 100 and perfil != "risco":
                for recurso in atividades.get(ova, []):
                    ResourceProgress.create(student_id=ra, resource_id=recurso, perc_consumed=100,
                                            seconds_consumed=rng.randint(180, 420), completed=True,
                                            last_access=momento(dias, 18, 40))
            for rid, do_ova, _, tipo, _, _, url, _, duracao in MIDIAS:
                if do_ova != ova or tipo != "video" or sorte.random() < 0.2:
                    continue
                # Uns veem tudo, outros largam no meio; alguns pulam um pedaço.
                fim = duracao if perfil in ("topo", "bom") else int(duracao * sorte.uniform(0.15, 0.7))
                trechos = [[0, fim]] if sorte.random() < 0.6 else [[0, fim * 0.5], [fim * 0.6, fim]]
                bitmap = bitmap_dos_trechos(trechos, duracao)
                ResourceProgress.create(
                    student_id=ra, resource_id=rid, watched_seconds=int(sum(b - a for a, b in trechos)),
                    segments=json.dumps(trechos), coverage_bitmap=bitmap, coverage_perc=bitmap.count("1"),
                    completed=bitmap.count("1") >= 90, last_position_seconds=fim, duration_seconds=duracao,
                    media_ref="yt:" + url[-11:], last_access=momento(dias, 18, 50))
            if perc < 60:  # quiz travado, como no app
                continue
            for indice, item in enumerate(questoes[ova]):
                certa = item.answer
                erradas = [letra for letra in "abcd" if letra != certa]
                acertou = rng.random() >= CHANCE_DE_ERRO[perfil]
                marcada = None
                # Três questões de comportamento conhecido, para "saúde das questões".
                if ova == 6 and indice == 0:        # fácil demais
                    acertou, marcada = True, certa
                elif ova == 6 and indice == 1:      # dois distratores que ninguém marca
                    marcada = certa if acertou else erradas[0]
                elif ova == 1 and indice == 3:      # difícil demais (o Bruno também errou)
                    acertou, marcada = False, erradas[erros_na_dificil % 3]
                    erros_na_dificil += 1
                quando = momento(dias, 19, indice * 3)
                tentativas = [(acertou, quando, marcada)]
                if not acertou and perfil in ("topo", "bom") and not (ova == 1 and indice == 3):
                    tentativas.append((True, momento(dias, 19, indice * 3 + 1),
                                       certa if marcada else None))
                for ok, instante, letra in tentativas:
                    Attempts.create(student_id=ra, question_id=item.question_id, is_correct=ok,
                                    attempt_time=instante)
                    if ok:
                        Answers.create(student_id=ra, question_id=item.question_id)
                    comp = item.__data__["competency_id"]
                    dominio = update_on_attempt(ra, comp, ok, now=instante)
                    StudentMasteryHistory.replace(student_id=ra, competency_id=comp,
                                                  snapshot_date=instante.date(), p_mastery=dominio).execute()
                    evento(ra, "answered", "question", item.question_id, instante,
                           correct=ok, **({"selected": letra} if letra else {}))

        # Dias de estudo: as últimas 4 semanas e as 4 anteriores (antes x depois).
        recentes, antigos = {"topo": (14, 8), "bom": (10, 7), "meio": (6, 5), "risco": (2, 6)}[perfil]
        dias_ativos = {ultimo}
        dias_ativos.update(rng.sample(range(ultimo + 1, 27), min(recentes, 26 - ultimo) - 1))
        dias_ativos.update(rng.sample(range(29, 55), antigos))
        for dias in sorted(dias_ativos, reverse=True):
            evento(ra, "logged_in", "session", None, momento(dias, 17, 30))
            if dias < 27:
                acesso(ra, dias)
        if perfil in ("topo", "bom"):
            ova = modulos[-1][0]
            for verbo, tipo, objeto, vezes in (("companion_spoke", "session", None, 2),
                                               ("played", "ova_section", ova, 3),
                                               ("companion_listened", "session", None, 2),
                                               ("companion_explain", "ova", ova, 1)):
                for i in range(rng.randint(1, vezes)):
                    evento(ra, verbo, tipo, objeto, momento(ultimo, 18, 20 + i))

        for dias in range(ultimo + sequencia - 1, ultimo - 1, -1) if sequencia else ():
            dia = hoje - datetime.timedelta(days=dias)
            update_streak(ra, today=dia)
            award(ra, "dia_de_estudo", today=dia)
        for ova, perc, dias in modulos:
            if perc == 100 and perfil != "risco":
                dia = hoje - datetime.timedelta(days=dias)
                award(ra, "modulo_concluido", "ova", ova, today=dia)
                award(ra, "quiz_do_modulo", "ova", ova, today=dia)
        check_achievements(ra)

        # Revisões: quem anda em dia só tem agendadas; o resto acumula vencidas.
        vistas = sorted({q.__data__["competency_id"] for ova, perc, _ in modulos if perc >= 60
                         for q in questoes[ova]})
        vencidas = {"topo": 0, "bom": 0, "meio": 2, "risco": 3}[perfil]
        for i, comp in enumerate(vistas[:4]):
            atrasada = i < vencidas
            ReviewSchedule.create(
                student_id=ra, competency_id=comp, interval_days=7,
                due_date=hoje + datetime.timedelta(days=-i if atrasada else 3 + i * 3),
                status="vencida" if atrasada else "agendada", created_by="rule", created_at=momento(10))

    # Coordenação e professora também aparecem no registro de acessos.
    for sid, dias in ((2, 1), (2, 3), (2, 8), (4, 2), (4, 9)):
        acesso(sid, dias)

    # Histórico do agente (60 dias): intervenção + decisão com o desfecho.
    # (RA, tipo, formato, desfecho, dias atrás)
    for ra, tipo, formato, desfecho, dias in (
            (13, "reforco_sugerido", "video", "melhorou", 33), (14, "reforco_sugerido", "video", "aceita", 29),
            (16, "reforco_sugerido", "texto", "melhorou", 24), (17, "reforco_sugerido", "podcast", "dispensada", 19),
            (18, "reforco_sugerido", "video", "aceita", 12), (32, "reforco_sugerido", "texto", None, 2),
            (16, "erro_quiz", "texto", "aceita", 21), (17, "erro_quiz", "video", "melhorou", 17),
            (18, "erro_quiz", "texto", "expirada", 26), (19, "erro_quiz", "video", "dispensada", 14),
            (32, "erro_quiz", "video", "melhorou", 9), (18, "erro_quiz", "podcast", None, 3),
            (19, "inatividade", "texto", "expirada", 22), (20, "inatividade", "video", "dispensada", 16),
            (15, "inatividade", "texto", "aceita", 27), (33, "inatividade", "podcast", "aceita", 18),
            (20, "inatividade", "texto", None, 4),
            (11, "ova_personalizada", "video", "aceita", 15), (12, "ova_personalizada", "texto", "melhorou", 11),
            (14, "ova_personalizada", "video", "melhorou", 7), (31, "ova_personalizada", "podcast", "dispensada", 8)):
        AgentDecisions.create(student_id=ra, trigger_type="sweep", mock=True, outcome=desfecho,
                              input_digest={"tipo": tipo, "formato_sugerido": formato},
                              created_at=momento(dias, 8))
        Interventions.create(student_id=ra, date=hoje - datetime.timedelta(days=dias), type=tipo,
                             description="Separei um reforço curto para você retomar o conteúdo.",
                             description_en="I set aside a short review to help you catch up.",
                             result=desfecho or "pendente")

    nomes = {linha[0]: linha[1] for linha in TURMA}
    for ra, tipo, severidade, pt, en, dias, lido in (
            (19, "inatividade", "alta", "sem acesso há 9 dias e com o quiz abaixo do esperado",
             "inactive for 9 days, with quiz results below expectations", 2, False),
            (20, "risco_evasao", "alta", "duas semanas sem estudar, com revisões acumuladas",
             "two weeks without studying, with overdue reviews piling up", 3, False),
            (21, "inatividade", "media", "ainda não entrou na plataforma", "has not signed in yet", 5, False),
            (18, "erro_quiz", "media", "errou várias questões nos últimos quizzes",
             "missed several questions in recent quizzes", 3, False),
            (17, "reforco_sugerido", "baixa", "pode se beneficiar de um reforço em Regras de derivação",
             "could benefit from extra practice on Differentiation rules", 2, False),
            (33, "erro_quiz", "baixa", "teve dificuldade em Limites", "struggled with Limits", 6, False),
            (15, "inatividade", "media", "ficou uma semana sem acessar", "was away for a week", 12, True)):
        Alerts.create(student_id=ra, type=tipo, message=f"{nomes[ra]}: {pt}",
                      message_en=f"{nomes[ra]}: {en}", severity=severidade,
                      created_at=momento(dias, 8), read=lido)

    # Fila de aprovação: duas mensagens propostas, ligadas à decisão que as gerou.
    for ra, mensagem, motivo, dias in (
            (19, "Gustavo, senti sua falta. Que tal retomar por Limites? São 15 minutos, "
                 "e eu tiro as dúvidas com você.",
             "9 dias sem acesso e maioria das respostas do quiz erradas.", 1),
            (20, "Letícia, suas revisões ficaram paradas. Quer marcar 20 minutos esta semana "
                 "para recomeçarmos juntas?",
             "13 dias sem acesso e revisões vencidas.", 1)):
        decisao = AgentDecisions.create(student_id=ra, trigger_type="sweep", mock=True,
                                        input_digest={"tipo": "mensagem_proposta"},
                                        created_at=momento(dias, 8))
        Alerts.create(student_id=ra, type="mensagem_proposta",
                      message=f"Mensagem proposta para {nomes[ra]}",
                      message_en=f"Proposed message for {nomes[ra]}", severity="alta",
                      created_at=momento(dias, 8), read=False, status="aguardando_aprovacao",
                      decision_id=decisao.decision_id,
                      proposed_action={"type": "intervencao_do_tutor", "mensagem_aluno": mensagem,
                                       "justificativa": motivo})


# ---------------------------------------------------------------------------
# Autoteste
# ---------------------------------------------------------------------------
def autoteste(app, novo):
    """Login do Bruno + /student/me + /reviews pelo test_client. Num banco recém-criado,
    confere o cenário descrito; num reaproveitado o progresso já pode ter mudado, então
    só confere que as rotas respondem."""
    def exigir(condicao, motivo):
        if not condicao:
            raise AssertionError(motivo)

    cliente = app.test_client()
    r = cliente.post("/login", json={"ra": "1", "password": "1"})
    exigir(r.status_code == 200, f"/login do Bruno respondeu {r.status_code}")
    cab = {"Authorization": "Bearer " + r.get_json(force=True)["token"]}

    r = cliente.get("/student/me", headers=cab)
    exigir(r.status_code == 200, f"/student/me respondeu {r.status_code}")
    eu = r.get_json(force=True)
    ovas = {o["ova_id"]: o for o in eu["ovas"]}
    exigir({o["subject_id"] for o in ovas.values()} == {1, 2, 3} and len(ovas) == 7,
           "esperadas 3 matérias e 7 módulos")

    r = cliente.get("/reviews", headers=cab)
    exigir(r.status_code == 200, f"/reviews respondeu {r.status_code}")
    revisoes = r.get_json(force=True)["reviews"]
    if not novo:
        return

    lido = {i: o["perc_scrolled"] for i, o in ovas.items()}
    exigir(lido == {1: 100, 2: 39, 3: 100, 4: 0, 5: 0, 6: 100, 7: 100}, f"leitura inesperada: {lido}")
    feitos = {i for i, o in ovas.items() if o["completed"]}
    exigir(feitos == {1, 3, 6, 7}, f"módulos concluídos inesperados: {feitos}")
    respondidas = {i: o["quiz"]["respondidas"] for i, o in ovas.items()}
    exigir(respondidas == {1: 5, 2: 0, 3: 5, 4: 0, 5: 0, 6: 5, 7: 5},
           f"quizzes inesperados: {respondidas}")
    exigir(ovas[2]["quiz"]["leitura_minima"] == 60 and not ovas[2]["quiz"]["liberado"],
           "o quiz do módulo 2 de Quântica deveria estar travado (mínimo 60%)")
    exigir(max((o for o in ovas.values() if o["last_access"]),
               key=lambda o: o["last_access"])["ova_id"] == 2, "o acesso mais recente deveria ser Quântica")
    situacao = {c["status"] for c in eu["competencias"]}
    exigir(situacao == {"desenvolvida", "em desenvolvimento", "não iniciada"},
           f"domínio pouco variado: {situacao}")
    exigir(sorted(x["competency_id"] for x in revisoes) == [10, 11] and all(x["vencida"] for x in revisoes),
           f"esperadas 2 revisões vencidas de Nuvem, veio {revisoes}")
    autoteste_equipe(cliente, exigir)


def autoteste_equipe(cliente, exigir):
    """Professora (RA 2) e coordenadora (RA 4): todo painel precisa ter conteúdo."""
    for ra in ("2", "4"):
        r = cliente.post("/login", json={"ra": ra, "password": ra})
        exigir(r.status_code == 200, f"/login do RA {ra} respondeu {r.status_code}")
        cab = {"Authorization": "Bearer " + r.get_json(force=True)["token"]}

        def pegar(rota):
            resposta = cliente.get(rota, headers=cab)
            exigir(resposta.status_code == 200, f"RA {ra}: {rota} respondeu {resposta.status_code}")
            return resposta.get_json(force=True)

        turmas = {(c["class_id"], c["subject_id"]): c for c in pegar("/tutor/classes")["turmas"]}
        exigir(sorted(turmas) == [(1, 1), (1, 2), (1, 3), (2, 2), (2, 3)], f"turmas: {sorted(turmas)}")
        alunos = {a["ra"]: a for a in pegar("/tutor/turma?class_id=1")["alunos"]}
        exigir(sorted(alunos, key=int) == ["1"] + [str(n) for n in range(11, 22)],
               f"alunos da turma 1: {sorted(alunos)}")
        risco = sorted(a for a, v in alunos.items() if v["risco"]["em_risco"])
        exigir(risco == ["19", "20"], f"em risco deveriam ser os RAs 19 e 20, veio {risco}")
        exigir(alunos["21"]["dias_sem_acesso"] is None, "o RA 21 nunca deveria ter entrado")
        for rota, chave in (("/tutor/alerts", "alertas"), ("/tutor/queue", "fila"),
                            ("/tutor/mastery", "competencias"), ("/tutor/mastery", "matriz"),
                            ("/tutor/question-health", "questoes"), ("/tutor/agent-kpi", "kpis"),
                            ("/tutor/agent-kpi", "kpis_por_formato"), ("/tutor/engagement", "em_risco"),
                            ("/tutor/overview", "por_assunto"), ("/tutor/overview", "secoes_dificeis"),
                            ("/tutor/overview", "lacunas_conteudo")):
            exigir(pegar(rota)[chave], f"RA {ra}: {rota} veio com '{chave}' vazio")
        exigir(len(pegar("/tutor/queue")["fila"]) == 2, "esperados 2 itens na fila")
        exigir(pegar("/tutor/student/13")["estudante"]["ra"] == "13", "detalhe do RA 13")


def porta_ocupada(porta):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.5)
        return sock.connect_ex(("127.0.0.1", porta)) == 0


def main():
    for fluxo in (sys.stdout, sys.stderr):
        fluxo.reconfigure(errors="replace")
    args = argparse.ArgumentParser(description="API de demonstração local (SQLite, IA mock).")
    args.add_argument("--porta", type=int, default=8090)
    args.add_argument("--recriar", action="store_true", help="apaga o banco e começa do zero")
    args.add_argument("--pasta", default=PASTA, help="pasta do banco (padrão: Back-End/.demo_local)")
    args = args.parse_args()
    usar_pasta(args.pasta)
    if porta_ocupada(args.porta):
        sys.exit(f"A porta {args.porta} já está em uso. Feche o outro servidor ou use --porta.")

    preparar_pasta(args.recriar)
    configurar_ambiente()

    # Sem waitress instalado, o servidor do Werkzeug direto: também não lê .env.
    try:
        from waitress import serve
    except ImportError:
        from werkzeug.serving import run_simple

        def serve(app, host, port, **_):
            run_simple(host, port, app, threaded=True)

    from edubot.api.app import app
    from edubot.data.models.base import db
    from edubot.data.models.students import Students

    db.connect(reuse_if_open=True)
    db.create_tables(todos_os_modelos(), safe=True)
    # Uma transação só: se a semeadura falhar no meio, o banco continua vazio.
    with db.atomic():
        novo = not Students.select().exists()
        if novo:
            semear()
            semear_turma()
    try:
        autoteste(app, novo)
    except (AssertionError, KeyError) as erro:
        db.close()
        if novo:
            apagar_banco()
        sys.exit(f"AUTOTESTE FALHOU: {erro}" + ("" if novo else "  (tente --recriar)"))
    # WAL: leitura e escrita ao mesmo tempo (duas abas abertas davam "database is locked").
    db.execute_sql("PRAGMA journal_mode=WAL")
    db.close()
    # A transação já nasce de escrita e espera a vez. A que lê primeiro e grava depois falha
    # na hora se outra aba gravou nesse meio-tempo, por mais longa que seja a espera.
    abrir = db.begin
    db.begin = lambda lock_type=None: abrir(lock_type or "IMMEDIATE")

    url = f"http://127.0.0.1:{args.porta}"
    print(f"""
Demonstração no ar: API em {url} ({'banco novo' if novo else 'progresso reaproveitado'}).
Autoteste: OK.

1. Em outro terminal, na pasta Front-End/react-logic-demo, suba o app apontando para esta API:
     PowerShell:  $env:VITE_API_URL="{url}"; npm run dev
     Git Bash:    VITE_API_URL={url} npm run dev
2. Abra http://127.0.0.1:5173 e entre com:
     Aluno:      RA 1, senha 1  (Bruno Costa)
     Professora: RA 2, senha 2  (Marina Alves)
     Coordenação: RA 4, senha 4 (Patrícia Nogueira) -> #/gestor
     Colegas:    RA 11 a 21 e 31 a 33, senha = RA (19 e 20 em risco; 21 nunca entrou)
     (#/acessos exige login Google do dono; não funciona nesta demonstração.)

Ctrl+C encerra. Para voltar ao começo: --recriar.
""", flush=True)
    serve(app, host="127.0.0.1", port=args.porta, ident=None, threads=8, connection_limit=400)


if __name__ == "__main__":
    main()
