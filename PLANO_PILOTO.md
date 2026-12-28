# Plano: o que falta para um piloto com uma turma real

Ramo `feat/piloto-turma-real`. **Nada daqui está em produção.** Parte da avaliação de 28/12/2026 com cinco perfis simulados
(empresa, escola, faculdade, professor individual, TI).

Objetivo do piloto: um professor cadastra a turma, publica um módulo com prazo, vê quem fez, age com quem travou e leva o
resultado numa planilha, sem ninguém mexer no banco.

## Ordem e motivo

| Etapa | O quê | Situação |
|---|---|---|
| 0 | Consertos rápidos de texto, risco explicado, consentimentos da demonstração | Feito |
| 1 | Editar, retirar do ar e duplicar módulo publicado | Feito |
| 2 | Atividade com prazo por turma | Feito |
| 3 | Registrar a ação com o aluno | Feito |
| 4 | Cadastro por planilha, turmas e desativação | Feito |
| 5 | Relatório em planilha | Feito |

Primeiro o que protege o conteúdo (1), depois o que cria a rotina do professor (2 e 3), depois a porta de entrada (4), que é a
maior e depende de decisões do Victor.

## 1. Editar módulo publicado (migration 033)
- Editar reabre o rascunho. Os alunos continuam vendo a versão no ar até o professor publicar as mudanças.
- Republicar cria uma versão nova do conteúdo no mesmo módulo. Progresso e respostas ficam.
- Questão com o mesmo gabarito é a mesma questão. **Gabarito trocado vira questão nova**, e a antiga sai do quiz com o histórico
  guardado: a tentativa não registra a letra marcada, então não dá para recorrigir com segurança.
- Vídeo retirado do módulo leva junto o tempo assistido dele. A tela avisa.
- Fora do ar: ninguém vê o módulo, e o progresso fica guardado.

## 2. Atividade com prazo (migration 034)
- Tabela `assignments`: módulo, turma, prazo, recado e quem passou. Uma atividade por módulo e turma.
- "Feita" = leitura concluída e ao menos uma questão certa (se houver quiz), a mesma regra da bandeira do aluno. Guarda o momento em que ficou pronta, para separar "no prazo"
  de "depois do prazo".
- Professor: na página da turma, "Passar atividade" e a lista com quantos fizeram, e quem ainda não.
- Aluno: o que vence primeiro aparece no início, com a data por extenso.
- Fora desta etapa: aviso por e-mail, nota mínima, prazo individual.

## 3. Ação com o aluno (migration 035)
- Tabela `student_actions`: aluno, quem fez, quando, tipo (mensagem, conversa, outro), texto e resultado.
- Botão "Mandar mensagem" na ficha: chega ao aluno como recado do professor. "Registrar conversa": fica só para a equipe.
- Alerta tratado e recado aprovado passam a gravar quem e quando.

## 4. Cadastro (migration 036)
- Na página da turma, colar ou escolher um CSV com nome e matrícula. Mostra o que vai acontecer antes de gravar; repetir a mesma planilha não duplica.
- Criar turma e escolher as matérias dela. Desativar aluno sem apagar o histórico.
- Só a coordenação. Curso real e demonstração, com limite na demonstração.
- Conta nova recebe senha temporária, mostrada uma vez, e a pessoa cria a dela no primeiro acesso. Depois pode trocar em
  "Privacidade e dados".
- Na demonstração a matrícula ganha um prefixo (`d2-1234`), para um visitante não ocupar a de um aluno de verdade.
- A coluna da matrícula passa de 10 para 50 caracteres.
- **Falta decidir (Victor):** senha entregue pelo professor ou login Google da instituição; se o professor só vê as turmas dele.

## 5. Relatório
- CSV da turma: aluno, situação, leitura, acerto, domínio e atividades. Abre direto no Excel em português.
- Proteção contra fórmula em célula (nome começando com `=`, `+`, `-`, `@`).

## Fica para depois
Nota mínima e certificado (empresa), LTI e login institucional (faculdade), página da família e BNCC (escola), outros tipos de
questão e exportação do módulo (professor), exclusão de dados com fila própria e responsável por menor de idade (antes de aluno real).

## Para publicar um dia
**Antes de tudo: as migrations 033 a 036 ainda não rodaram num MySQL de verdade** (nesta máquina não há Docker nem MySQL; os testes
usam SQLite). Ensaie numa cópia do banco, duas vezes, como foi feito com a 032.

Migrations 033 em diante **antes** de recriar o Flask (`bash deploy.sh migrar <arquivo>`), depois `imagens`, `trocar` e `front`.
