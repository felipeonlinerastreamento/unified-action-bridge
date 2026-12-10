-- CES primeiro, CSAT depois (pedido do Felipe em 10/12/2026). A resposta do CES cria a linha em
-- csat_responses antes da nota do CSAT, então a nota do CSAT passa a poder ficar vazia
-- (cliente respondeu o CES e não respondeu o CSAT). Relatórios de CSAT ignoram linhas sem nota.
ALTER TABLE public.csat_responses ALTER COLUMN score DROP NOT NULL;
ALTER TABLE public.csat_responses ALTER COLUMN score_label DROP NOT NULL;

-- Texto padrão do CES vira a primeira pergunta (só troca se ainda for o texto padrão da 0140).
ALTER TABLE public.csat_settings ALTER COLUMN ces_message SET DEFAULT
  E'Seu atendimento foi finalizado, obrigado!\n\nDe 1 a 7, quão fácil foi resolver o que você precisava?\n\n1 = muito difícil\n7 = muito fácil\n\nResponda só com o número.';
UPDATE public.csat_settings
   SET ces_message = E'Seu atendimento foi finalizado, obrigado!\n\nDe 1 a 7, quão fácil foi resolver o que você precisava?\n\n1 = muito difícil\n7 = muito fácil\n\nResponda só com o número.'
 WHERE ces_message = E'Só mais uma pergunta: de 1 a 7, quão fácil foi resolver o que você precisava?\n\n1 = muito difícil\n7 = muito fácil\n\nResponda só com o número.';
