/*
A aparência de um personagem da sala. O Sanval é fixo; o do aluno vem do avatar que ele montou
(services/avatar.ts).

Sanval: estilizado a partir do avatar "San" do site dele (careca, óculos pretos grossos, jaqueta
jeans, camiseta clara), com o cavanhaque das fotos dele.
*/
export interface Visual {
  corpo: string;
  pele: string;
  labio: string;
  /** Sobrancelha e barba. */
  pelo: string;
  corCabelo: string;
  olho: string;
  cabelo: string;
  corLenco: string;
  sobrancelhas: string;
  cilios: string;
  barba: string;
  oculos: string;
  acessorio: string;
  roupa: string;
  corRoupa: string;
  corDetalhe: string;
  camiseta: string;
}

export const SANVAL: Visual = {
  corpo: "masculino", pele: "#f0c4a9", labio: "#d98876", pelo: "#5c4638", corCabelo: "#5c4638", olho: "#4a2f20",
  cabelo: "careca", corLenco: "#5b7690", sobrancelhas: "medias", cilios: "discretos", barba: "cavanhaque",
  oculos: "retangular", acessorio: "nenhum", roupa: "jaqueta", corRoupa: "#5b7690", corDetalhe: "#b87333", camiseta: "#f1e9d8"
};
