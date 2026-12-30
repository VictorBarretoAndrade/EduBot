/*
Montar o avatar: a prévia de um lado, as opções do outro.

As opções são botões de rádio de verdade (setas do teclado e leitor de tela funcionam sozinhos).
Toda cor tem nome escrito; toda forma tem foto e nome. Sem WebGL, sobram os nomes, e dá para montar.
*/
import { ArrowLeft, ArrowRight, Check, Shuffle, Undo2 } from "lucide-react";
import { Suspense, lazy, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { saveAvatar } from "../../services/api";
import { CATALOGO, PADRAO, escolher, mesmoAvatar, sanear, sortear, type Avatar, type Campo, type Opcao } from "../../services/avatar";
import { useT } from "../../i18n";
import "./avatar.css";

const Previa = lazy(() => import("./Previa").then((m) => ({ default: m.Previa })));
const Fotografo = lazy(() => import("./Previa").then((m) => ({ default: m.Fotografo })));

type Txt = [pt: string, en: string];
const NOMES: Record<Campo, Txt> = {
  corpo: ["Corpo", "Body"], pele: ["Tom de pele", "Skin tone"], cabelo: ["Cabelo ou lenço", "Hair or headscarf"], corCabelo: ["Cor do cabelo", "Hair color"],
  corLenco: ["Cor do lenço", "Headscarf color"], olhos: ["Cor dos olhos", "Eye color"], sobrancelhas: ["Sobrancelhas", "Eyebrows"],
  cilios: ["Cílios", "Eyelashes"], barba: ["Barba", "Facial hair"], roupa: ["Roupa", "Clothes"], corRoupa: ["Cor da roupa", "Clothing color"],
  oculos: ["Óculos", "Glasses"], acessorio: ["Acessório", "Accessory"]
};
const ABAS: { id: string; nome: Txt; campos: (a: Avatar) => Campo[] }[] = [
  { id: "corpo", nome: ["Corpo", "Body"], campos: () => ["corpo", "pele"] },
  // Com lenço, a cor que aparece é a dele; a do cabelo ainda vale para sobrancelha e barba.
  { id: "cabelo", nome: ["Cabelo", "Hair"], campos: (a) => (a.cabelo === "lenco" ? ["cabelo", "corLenco", "corCabelo"] : ["cabelo", "corCabelo"]) },
  { id: "rosto", nome: ["Rosto", "Face"], campos: () => ["olhos", "sobrancelhas", "cilios", "barba"] },
  { id: "roupa", nome: ["Roupa", "Clothes"], campos: () => ["roupa", "corRoupa"] },
  { id: "extras", nome: ["Extras", "Extras"], campos: () => ["oculos", "acessorio"] }
];

const COBRE_AS_ORELHAS = new Set(["afro", "chanel", "liso", "cacheado", "lenco"]);

/** O que aparece na foto de cada campo: trocar o resto não refaz as fotos. */
const naFoto = (a: Avatar, campo: Campo, id: string) => {
  const com = escolher(a, campo, id);
  const de = (...campos: Campo[]) => Object.fromEntries(campos.map((c) => [c, com[c]]));
  const rosto = de("pele", "cabelo", "corCabelo", "corLenco", "olhos", "sobrancelhas", "cilios", "barba", "oculos");
  const visivel = campo === "corpo" ? com
    : campo === "roupa" ? { ...de("corpo", "pele", "roupa", "corRoupa"), cabelo: "careca" }
    : campo === "cabelo" ? { ...rosto, corpo: com.corpo, corRoupa: com.corRoupa, oculos: "nenhum", barba: "nenhuma" }
    : campo === "acessorio" ? { ...rosto, acessorio: id, corRoupa: com.corRoupa }
    : campo === "oculos" ? rosto
    : { ...rosto, oculos: "nenhum" };
  return { ...PADRAO, ...visivel } as Avatar;
};

function Opcoes({ campo, avatar, fotos, aoEscolher }: { campo: Campo; avatar: Avatar; fotos: Record<string, string> | null; aoEscolher: (campo: Campo, id: string) => void }) {
  const t = useT();
  const grupo = useId();
  const lista: Opcao[] = CATALOGO[campo];
  const cores = Boolean(lista[0].cor);
  return (
    <fieldset className="avatar-campo">
      <legend>{campo === "corCabelo" && avatar.cabelo === "lenco" ? t("Cor da sobrancelha e da barba", "Eyebrow and facial hair color") : t(...NOMES[campo])}</legend>
      <div className={cores ? "avatar-cores" : "avatar-formas"}>
        {lista.map((o) => {
          const foto = fotos?.[chaveDaFoto(avatar, campo, o.id)];
          return (
            <label key={o.id} className="avatar-opcao">
              <input type="radio" name={grupo} value={o.id} checked={avatar[campo] === o.id} onChange={() => aoEscolher(campo, o.id)} />
              {o.cor ? <span className="avatar-cor" style={{ background: o.cor }} aria-hidden="true" />
                : fotos && <span className="avatar-foto" aria-hidden="true">{foto && <img src={foto} alt="" draggable={false} />}</span>}
              <span className="avatar-nome">{t(o.pt, o.en)}</span>
              <span className="avatar-marca" aria-hidden="true"><Check size={14} strokeWidth={3} /></span>
            </label>
          );
        })}
      </div>
      {campo === "acessorio" && COBRE_AS_ORELHAS.has(avatar.cabelo) && (
        <p className="avatar-nota">{t("O que está na cabeça cobre as orelhas: argolas e aparelho podem não aparecer.", "This style covers the ears, so hoops and hearing aids may not show.")}</p>
      )}
    </fieldset>
  );
}
const chaveDaFoto = (a: Avatar, campo: Campo, id: string) => `${campo}:${Object.values(naFoto(a, campo, id)).join(",")}`;

interface EditorProps {
  /** O avatar salvo (vem do perfil); ausente = ainda não montou. */
  atual?: unknown;
  aoSalvar: (avatar: Avatar) => void;
  /** Dentro da sala há para onde voltar, ao cancelar ou depois de salvar; na página própria, não. */
  aoVoltar?: () => void;
}

export function EditorDeAvatar({ atual, aoSalvar, aoVoltar }: EditorProps) {
  const t = useT();
  const base = useId();
  const [salvo, setSalvo] = useState<Avatar | null>(() => (atual ? sanear(atual) : null));
  const [avatar, setAvatar] = useState<Avatar>(() => sanear(atual));
  const [antes, setAntes] = useState<Avatar[]>([]);
  const [aba, setAba] = useState(ABAS[0].id);
  const [giro, setGiro] = useState(0);
  const [sem3d, setSem3d] = useState(false);
  const [fotos, setFotos] = useState<Record<string, string>>({});
  const [estado, setEstado] = useState<"" | "salvando" | "salvo" | "erro">("");
  const arrasto = useRef<{ x: number; giro: number } | null>(null);
  const abas = useRef<Record<string, HTMLButtonElement | null>>({});

  const salvando = estado === "salvando";
  // Quem fechou o editor no meio do envio não pode ver a resposta fechar o que abriu depois.
  const aberto = useRef(true);
  useEffect(() => { aberto.current = true; return () => { aberto.current = false; }; }, []);

  const trocar = (novo: Avatar) => {
    if (salvando || mesmoAvatar(novo, avatar)) return;
    setAntes((a) => [...a.slice(-29), avatar]);
    setAvatar(novo);
    setEstado("");
  };
  const desfazer = () => {
    const anterior = antes[antes.length - 1];
    if (!anterior || salvando) return;
    setAntes(antes.slice(0, -1));
    setAvatar(anterior);
    setEstado("");
  };
  const mudou = !salvo || !mesmoAvatar(avatar, salvo);
  const salvar = async () => {
    if (salvando || !mudou) return;
    setEstado("salvando");
    try {
      await saveAvatar(avatar);
      setSalvo(avatar);
      setEstado("salvo");
      aoSalvar(avatar);
      if (aberto.current) aoVoltar?.();
    } catch {
      setEstado("erro");
    }
  };

  const campos = ABAS.find((a) => a.id === aba)!.campos(avatar);
  const pedidos = useMemo(
    () => campos.filter((c) => !(CATALOGO[c] as Opcao[])[0].cor)
      .flatMap((campo) => CATALOGO[campo].map((o) => ({ chave: chaveDaFoto(avatar, campo, o.id), campo, avatar: naFoto(avatar, campo, o.id) })))
      .filter((p) => !fotos[p.chave]),
    // Só quando muda o que aparece: cada foto que chega não pode reiniciar a fila.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [avatar, aba]
  );
  const naTela = useRef(new Set<string>());
  naTela.current = new Set(campos.flatMap((c) => CATALOGO[c].map((o) => chaveDaFoto(avatar, c, o.id))));
  const guardarFoto = useCallback((chave: string, foto: string) => setFotos((f) => {
    // Cada combinação gera fotos novas: passou de 200, ficam as mais novas e as que estão na tela.
    const chaves = Object.keys(f);
    const resto = chaves.length < 200 ? f : Object.fromEntries(chaves.filter((k, i) => i >= chaves.length - 150 || naTela.current.has(k)).map((k) => [k, f[k]]));
    return { ...resto, [chave]: foto };
  }), []);

  // Rosto se escolhe de frente.
  const abrir = (id: string) => { setAba(id); if (id === "rosto") setGiro(0); };
  const teclaNaAba = (e: KeyboardEvent) => {
    const i = ABAS.findIndex((a) => a.id === aba);
    const novo = e.key === "ArrowRight" ? (i + 1) % ABAS.length : e.key === "ArrowLeft" ? (i + ABAS.length - 1) % ABAS.length
      : e.key === "Home" ? 0 : e.key === "End" ? ABAS.length - 1 : -1;
    if (novo < 0) return;
    e.preventDefault();
    abrir(ABAS[novo].id);
    abas.current[ABAS[novo].id]?.focus();
  };

  return (
    <div className="avatar-editor">
      <div className="avatar-previa">
        {sem3d ? (
          <p className="avatar-sem3d">{t("Este navegador não mostra o avatar em 3D. Escolha pelos nomes: ele fica salvo e aparece em outro aparelho.", "This browser can't show the avatar in 3D. Choose by name: it's saved and will show up on another device.")}</p>
        ) : (
          <>
            <div
              className="avatar-palco" role="img" aria-label={t("Prévia do seu avatar", "Preview of your avatar")}
              onPointerDown={(e: PointerEvent<HTMLDivElement>) => { arrasto.current = { x: e.clientX, giro }; e.currentTarget.setPointerCapture(e.pointerId); }}
              onPointerMove={(e) => { if (arrasto.current) setGiro(arrasto.current.giro + (e.clientX - arrasto.current.x) * 0.012); }}
              onPointerUp={() => { arrasto.current = null; }} onPointerCancel={() => { arrasto.current = null; }}
            >
              <Suspense fallback={null}><Previa avatar={avatar} giro={giro} corpoTodo={aba === "roupa"} aoFalhar={() => setSem3d(true)} /></Suspense>
            </div>
            <div className="avatar-girar">
              <button type="button" className="btn-icone" onClick={() => setGiro((g) => g - Math.PI / 4)} aria-label={t("Girar para a esquerda", "Turn left")}><ArrowLeft size={18} aria-hidden="true" /></button>
              <button type="button" className="btn-icone" onClick={() => setGiro((g) => g + Math.PI / 4)} aria-label={t("Girar para a direita", "Turn right")}><ArrowRight size={18} aria-hidden="true" /></button>
            </div>
          </>
        )}
        <div className="avatar-atalhos">
          <button type="button" className="btn-quieto" onClick={() => { setGiro(0); trocar(sortear(avatar)); }} disabled={salvando}><Shuffle size={18} aria-hidden="true" />{t("Sortear", "Surprise me")}</button>
          <button type="button" className="btn-quieto" onClick={desfazer} disabled={!antes.length || salvando}><Undo2 size={18} aria-hidden="true" />{t("Desfazer", "Undo")}</button>
        </div>
      </div>

      <div className="avatar-escolhas">
        <div role="tablist" aria-label={t("Partes do avatar", "Avatar parts")} className="avatar-abas" onKeyDown={teclaNaAba}>
          {ABAS.map((a) => (
            <button key={a.id} ref={(el) => { abas.current[a.id] = el; }} type="button" role="tab" id={`${base}-${a.id}`} aria-selected={a.id === aba}
              aria-controls={`${base}-painel`} tabIndex={a.id === aba ? 0 : -1} onClick={() => abrir(a.id)}>{t(...a.nome)}</button>
          ))}
        </div>
        <div role="tabpanel" id={`${base}-painel`} aria-labelledby={`${base}-${aba}`} className="avatar-painel" key={aba}>
          <fieldset disabled={salvando}>
          {campos.map((c) => <Opcoes key={c} campo={c} avatar={avatar} fotos={sem3d ? null : fotos} aoEscolher={(campo, id) => trocar(escolher(avatar, campo, id))} />)}
          </fieldset>
        </div>
        <div className="avatar-pe">
          <p role="status">
            {estado === "salvo" ? t("Avatar salvo. Ele aparece na sala do professor.", "Avatar saved. You'll see it in office hours.")
              : estado === "erro" ? t("Não deu para salvar. Confira a internet e tente de novo.", "Couldn't save. Check your connection and try again.")
              : ""}
          </p>
          {aoVoltar && <button type="button" className="btn btn-gh" onClick={aoVoltar} disabled={salvando}>{t("Cancelar", "Cancel")}</button>}
          <button type="button" className="btn btn-pri" onClick={() => void salvar()} aria-disabled={salvando || !mudou || undefined}>
            {salvando ? t("Salvando…", "Saving…") : t("Salvar avatar", "Save avatar")}
          </button>
        </div>
      </div>

      {!sem3d && <Suspense fallback={null}><Fotografo pedidos={pedidos} aoTirar={guardarFoto} /></Suspense>}
    </div>
  );
}
