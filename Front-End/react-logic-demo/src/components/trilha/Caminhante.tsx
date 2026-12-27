/*
O Explorador de corpo inteiro: é sempre o ALUNO (laranja = você). Traço do guia Relevo.
Poses: anda (parado, de bastão), escala (de costas, na parede) e festa (no topo).
*/
export type Pose = "anda" | "escala" | "festa";

const Chapeu = ({ y = 0 }: { y?: number }) => (
  <g transform={`translate(0 ${y})`}>
    <path className="p" d="M21 15C21 1 41 1 41 15Z" />
    <path fill="#e2501b" d="M21 11.6H41V15.2H21Z" />
    <path className="p" d="M12 16C20 12 43 12 51 16C43 19.4 20 19.4 12 16Z" />
  </g>
);

export const Caminhante = ({ pose = "anda", altura = 84, andando = false }: { pose?: Pose; altura?: number; andando?: boolean }) => (
  <svg
    className={`tri-gente${andando ? " andando" : ""}${pose === "festa" ? " festa" : ""}`}
    viewBox="0 0 64 96"
    width={(altura * 64) / 96}
    height={altura}
    aria-hidden="true"
  >
    {pose === "anda" && (
      <>
        <g className="perna b"><path className="l" d="M27 59L24 75L20 90" /><path className="l" d="M19 91.5H25" /></g>
        <g className="perna a"><path className="l" d="M33 59L36 75L36 90" /><path className="l" d="M35 91.5H42" /></g>
        <rect className="k" x="8" y="32" width="17" height="25" rx="6" />
        <rect className="p" x="7" y="26" width="19" height="7" rx="3.5" />
        <path className="o" d="M20 38Q21 31 28 31H33Q40 31 40.5 38L41 61H20Z" />
        <path className="f" strokeWidth="3" d="M50.5 37L54 92" />
        <path className="l" strokeWidth="4.5" d="M34 39L41 50L51 47" />
        <circle className="p" cx="31" cy="21" r="10" />
        <ellipse className="k" cx="36" cy="21" rx="1.6" ry="2.2" />
        <path className="f" d="M32.5 26Q36 28.5 38.5 25.5" />
        <Chapeu />
      </>
    )}
    {pose === "festa" && (
      <>
        <path className="l" d="M27 59L22 90M34 59L39 90M18 91.5H24M38 91.5H44" />
        <rect className="k" x="10" y="33" width="15" height="24" rx="6" />
        <path className="l" d="M23 38L9 24M38 38L53 22" />
        <path className="o" d="M20 38Q21 31 28 31H33Q40 31 40.5 38L41 61H20Z" />
        <circle className="p" cx="31" cy="21" r="10" />
        <path className="f" d="M25.5 21Q28 18 30.5 21M33 21Q35.5 18 38 21" />
        <path className="k" d="M27 25Q31.5 31.5 36.5 25Z" />
        <Chapeu y={-5} />
      </>
    )}
    {pose === "escala" && (
      <>
        <path className="l" d="M26 59L15 68L20 82" />
        <path className="l" d="M36 59L43 74L39 91" />
        <path className="l" d="M23 38L11 25L14 7M39 38L52 34L50 20" />
        <path className="o" d="M20 38Q21 31 28 31H34Q41 31 41.5 38L42 61H20Z" />
        {/* De costas, a mochila é menor: a camisa laranja (você) continua aparecendo. */}
        <rect className="k" x="24.5" y="40" width="13" height="15" rx="4" />
        <rect className="p" x="24" y="36" width="14" height="5" rx="2.5" />
        <circle className="p" cx="31" cy="20" r="10" />
        <Chapeu />
      </>
    )}
  </svg>
);
