/*
Ficha do aluno para o professor (#/aluno/:id): o que faço com este aluno? A situação em uma
frase com o motivo e o próximo passo; depois o que ele já fez, o que já sabe e a atividade
por módulo, com os mesmos componentes que o próprio aluno vê em "Meu progresso".

O perfil vem de GET /tutor/student/<id> (mesmo formato de /student/me), que não traz o
risco; ele vem da lista da turma (GET /tutor/turma, sem matéria = todas). Se só essa
segunda consulta falhar, a ficha abre sem a frase.

Segurança: o front libera a rota só para professor e coordenação, mas quem garante o
escopo (aluno do mesmo curso) é o backend (404 fora dele).
*/
import { useEffect, useRef, useState } from "react";
import { StudentProfile, TurmaStudent, getAtividadeDoAluno, getTurma, getTutorStudent } from "../services/api";
import { useLanguage, useT } from "../i18n";
import { AtividadePorModulo, DominioPorMateria } from "./DominioPorMateria";
import { OndeOTempoFoi } from "./OndeOTempoFoi";
import { classLabel } from "./SubjectBlock";
import { RelevoLoader } from "./brand/RelevoLoader";
import { ErroDeCarga, Numeros } from "./professor/comum";
import { ContaDoAluno } from "./professor/ContaDoAluno";
import { Contato } from "./professor/Contato";
import { maiuscula, motivoDe, partesDoRisco, proximoPassoDe, situacaoDe, ultimoAcesso } from "./professor/situacao";
import { IconeEstado, kindOf } from "./ui/Dominio";
import { StatusIcon } from "./ui/Relevo";
import { Voltar } from "./ui/Voltar";

interface TutorStudentDetailProps {
  studentId: number;
  onBack: () => void;
}

const Situacao = ({ aluno }: { aluno: TurmaStudent }) => {
  const t = useT();
  const { lang } = useLanguage();
  const situacao = situacaoDe(aluno);
  const emDia = situacao === "em_dia";
  const partes = partesDoRisco(aluno, t);
  const num = (n: number) => n.toLocaleString(t("pt-BR", "en-US"), { maximumFractionDigits: 1 });
  return (
    <div className="flex gap-3">
      <span className={`mt-0.5 h-[22px] w-[22px] shrink-0 [&>svg]:h-full [&>svg]:w-full ${emDia ? "text-mata" : "text-ink"}`}>
        <StatusIcon kind={emDia ? "ok" : situacao === "atencao" ? "low" : "mid"} />
      </span>
      <div className="min-w-0">
        <p className="text-lg font-semibold text-ink">
          {emDia ? t("Em dia", "On track") : situacao === "atencao" ? t("Precisa de atenção", "Needs attention") : t("Para acompanhar", "Keep an eye on")}
        </p>
        <p className="text-ink">{emDia ? maiuscula(ultimoAcesso(aluno.dias_sem_acesso, t)) : motivoDe(aluno, aluno.alertas_abertos, t, lang)}.</p>
        {!emDia && <p className="text-ink"><span className="text-muted">{t("Próximo passo: ", "Next step: ")}</span>{proximoPassoDe(aluno, t)}.</p>}
        {partes.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm text-ink underline underline-offset-4">{t(`Como o risco foi calculado: ${aluno.risco?.score} de 100`, `How risk was calculated: ${aluno.risco?.score} out of 100`)}</summary>
            <ul className="mt-2 max-w-[44ch] divide-y divide-line border-y border-line text-sm">
              {partes.map((p) => (
                <li key={p.nome} className="flex justify-between gap-4 py-2">
                  <span className="text-ink">{p.nome}</span>
                  <span className="text-muted">{t(`${num(p.pontos)}${p.teto ? ` de ${p.teto}` : ""} pontos`, `${num(p.pontos)}${p.teto ? ` of ${p.teto}` : ""} points`)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 max-w-[60ch] text-sm text-muted">{t("A partir de 40 pontos, o aluno precisa de atenção. É um sinal para conversar, não uma previsão.", "At 40 points or more, the student needs attention. It's a cue to talk, not a prediction.")}</p>
          </details>
        )}
      </div>
    </div>
  );
};

export const TutorStudentDetail = ({ studentId, onBack }: TutorStudentDetailProps) => {
  const t = useT();
  const { lang } = useLanguage();
  const [profile, setProfile] = useState<StudentProfile | null>(null);
  const [naTurma, setNaTurma] = useState<TurmaStudent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let vivo = true;
    setProfile(null);
    setNaTurma(null);
    setError(null);
    Promise.all([getTutorStudent(studentId), getTurma().catch(() => null)])
      .then(([p, turma]) => {
        if (!vivo) return;
        setNaTurma(turma?.alunos.find((a) => a.student_id === studentId) ?? null);
        setProfile(p);
      })
      .catch((err) => {
        if (!vivo) return;
        setError((err as { status?: number }).status === 404 ? "nao_encontrado" : "falha");
      });
    return () => { vivo = false; };
  }, [studentId, lang, tentativa]);

  // A11y: leva o foco ao título quando o aluno carrega (o professor "entrou" numa
  // nova tela lógica, mesmo sem recarregar a página).
  useEffect(() => {
    if (profile) headingRef.current?.focus();
  }, [profile]);

  const voltar = <Voltar onClick={onBack}>{t("Voltar para a turma", "Back to class")}</Voltar>;

  if (error) {
    return (
      <section>
        {voltar}
        <div className="mt-4">
          {error === "nao_encontrado"
            ? <ErroDeCarga>{t("Este aluno não está nas suas turmas.", "This student isn't in your classes.")}</ErroDeCarga>
            : <ErroDeCarga tentar={() => setTentativa((n) => n + 1)}>{t("Não foi possível carregar os dados deste aluno.", "Couldn't load this student's data.")}</ErroDeCarga>}
        </div>
      </section>
    );
  }

  if (!profile) {
    return (
      <section>
        {voltar}
        <div className="flex min-h-[40vh] items-center justify-center">
          <RelevoLoader size={44} hint={t("Carregando", "Loading")} />
        </div>
      </section>
    );
  }

  const est = profile.estudante;
  // Matéria em que nenhuma competência começou vira uma linha: uma lista de barras vazias não
  // diz mais do que "ainda não começou".
  const comecadas = new Set(profile.competencias.filter((c) => kindOf(c)).map((c) => c.subject_id ?? 0));
  const comResposta = profile.competencias.filter((c) => comecadas.has(c.subject_id ?? 0));
  const naoComecadas = [...new Map(profile.competencias.filter((c) => !comecadas.has(c.subject_id ?? 0)).map((c) => [c.subject_id ?? 0, c.subject_nome || t("Competências", "Learning outcomes")]))];
  const turma = est.turma ? classLabel(est.turma.nome, est.turma.periodo) : est.curso;
  const minutos = Math.round(profile.ovas.reduce((s, o) => s + (o.read_time || 0), 0) / 60);
  const atividades = profile.ovas.flatMap((o) => o.recursos).filter((r) => r.tipo === "atividade" || r.tipo === "curso_externo");
  const feitas = atividades.filter((r) => r.concluido).length;
  const acerto = profile.quiz.taxa_erro != null ? `${Math.round((1 - profile.quiz.taxa_erro) * 100)}%` : t("Sem respostas", "No answers");

  return (
    <div className="space-y-10">
      <header data-guia="aluno-resumo" className="space-y-6">
        <div>
          {voltar}
          <h1 ref={headingRef} tabIndex={-1} className="h-display text-ink outline-none">{est.nome}</h1>
          <p className="mt-2 text-muted">{[turma, `${t("RA", "ID")} ${est.ra}`].filter(Boolean).join(", ")}</p>
        </div>
        {naTurma && <Situacao aluno={naTurma} />}
        <Numeros
          itens={[
            { valor: minutos < 60 ? `${minutos} min` : `${Math.floor(minutos / 60)} h ${minutos % 60} min`, rotulo: t("de leitura", "of reading") },
            atividades.length > 0 && { valor: t(`${feitas} de ${atividades.length}`, `${feitas} of ${atividades.length}`), rotulo: t("atividades feitas", "activities done") },
            { valor: acerto, rotulo: t("de acerto nos quizzes", "quiz accuracy") }
          ]}
        />
      </header>

      <Contato key={studentId} alunoId={studentId} nome={est.nome} />

      <section aria-labelledby="sabe">
        <h2 id="sabe" className="h-sec mb-4 text-ink">{t("O que já sabe", "What they already know")}</h2>
        {(comResposta.length > 0 || naoComecadas.length === 0) && <DominioPorMateria competencias={comResposta} />}
        {naoComecadas.length > 0 && (
          <ul className={`divide-y divide-line border-y border-line ${comResposta.length > 0 ? "mt-8" : ""}`}>
            {naoComecadas.map(([id, nome]) => (
              <li key={id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                <h3 className="text-lg font-semibold text-ink">{nome}</h3>
                <span className="inline-flex items-center gap-1.5 text-sm text-muted"><IconeEstado estado="nao" />{t("Ainda não começou", "Not started yet")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="fez">
        <h2 id="fez" className="h-sec mb-4 text-ink">{t("O que já fez", "What they've done")}</h2>
        <AtividadePorModulo ovas={profile.ovas} />
      </section>

      <section aria-labelledby="tempo">
        <h2 id="tempo" className="h-sec mb-4 text-ink">{t("Onde o tempo foi", "Where the time went")}</h2>
        <OndeOTempoFoi key={studentId} carrega={() => getAtividadeDoAluno(studentId)} ovas={profile.ovas} />
      </section>

      <ContaDoAluno alunoId={studentId} nome={est.nome} desativado={onBack} />
    </div>
  );
};
