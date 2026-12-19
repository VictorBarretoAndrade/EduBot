"""Mostra quanto a IA já gastou e quanto falta para o teto total. Só lê.

    docker exec ova_back_end python tools/gasto_ia.py

A segunda parte soma o que a trilha de decisões guardou (agent_decisions). Serve para
conferir o valor de EDUBOT_AI_SPENT_BEFORE_USD ao ligar o teto.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from peewee import fn  # noqa: E402

from edubot.data.models.agent_decisions import AgentDecisions as D  # noqa: E402
from edubot.data.models.ai_usage import AiUsage  # noqa: E402
from edubot.services import ai_budget, decisions  # noqa: E402


def main():
    limit = ai_budget._env_usd("EDUBOT_AI_TOTAL_BUDGET_USD")
    spent = ai_budget.spent_usd()
    print(f"gasto total: US$ {spent:.2f} ({AiUsage.select().count()} chamadas registradas)")
    if limit > 0:
        print(f"teto: US$ {limit:.2f} | falta: US$ {max(limit - spent, 0):.2f} | "
              f"IA {'PAUSADA' if ai_budget.paused() else 'ligada'}")
    else:
        print("teto: desligado")

    print("trilha de decisoes (dia, modelo, entrada, saida, US$ regional):")
    day = fn.DATE(D.created_at)
    rows = (D.select(day.alias("day"), D.model_id, fn.SUM(D.input_tokens).alias("i"),
                     fn.SUM(D.output_tokens).alias("o"))
            .where(D.mock == False)  # noqa: E712
            .group_by(day, D.model_id).order_by(day).dicts())
    total = 0.0
    for r in rows:
        cost = ai_budget.BEDROCK_REGIONAL * float(decisions.estimate_cost(
            r["model_id"], float(r["i"] or 0), float(r["o"] or 0)))
        total += cost
        print(r["day"], r["model_id"], int(r["i"] or 0), int(r["o"] or 0), f"{cost:.2f}")
    print(f"soma da trilha: US$ {total:.2f}")


if __name__ == "__main__":
    main()
