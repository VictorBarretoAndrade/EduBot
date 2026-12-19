from peewee import *

from edubot.data.models.base import BaseModel


# Gasto de cada chamada paga à LLM (migration_030). Sem dado pessoal. Horários em UTC.
class AiUsage(BaseModel):
    usage_id = BigAutoField()
    created_at = DateTimeField(index=True)
    model_id = CharField(max_length=120, null=True)
    input_tokens = IntegerField(default=0)
    output_tokens = IntegerField(default=0)
    cost_usd = DoubleField(default=0)

    class Meta:
        table_name = "ai_usage"
