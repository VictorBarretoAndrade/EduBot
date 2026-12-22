/* A barra da Rota dentro do módulo: some quando não há rota em andamento. */
import type { StudentProfile } from "../../services/api";
import { RotaBarra } from "./Rota";
import { useRota } from "./rotaDados";
import { useTrilhas } from "./useTrilhas";

interface Props {
  profile: StudentProfile;
  ovaId: number;
  onNavigate: (hash: string) => void;
  onHome: () => void;
}

const Barra = ({ profile, ovaId, onNavigate, onHome }: Props) => {
  const { trilhas, revisoes } = useTrilhas(profile);
  if (revisoes === "carregando") return null;
  return <RotaBarra trilhas={trilhas} alunoId={profile.estudante.student_id} ovaId={ovaId} revisoesOk={revisoes === "ok"} onAbrir={onNavigate} onHome={onHome} />;
};

export const RotaNoModulo = (props: Props) => {
  const rota = useRota(props.profile.estudante.student_id);
  return rota.emAndamento === null ? null : <Barra {...props} />;
};
