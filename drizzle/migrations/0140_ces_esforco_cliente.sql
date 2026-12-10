-- CES (Customer Effort Score, pontuação de esforço do cliente) junto com o CSAT.
-- Depois que o cliente responde a nota do CSAT, se o CES estiver ligado, enviamos a pergunta
-- "de 1 a 7, quão fácil foi resolver?" (1 = muito difícil, 7 = muito fácil) e gravamos a
-- resposta na mesma linha de csat_responses. Média mais alta = menos esforço = melhor.

ALTER TABLE public.csat_settings
  ADD COLUMN IF NOT EXISTS ces_ativo boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS ces_message text NOT NULL DEFAULT E'Só mais uma pergunta: de 1 a 7, quão fácil foi resolver o que você precisava?\n\n1 = muito difícil\n7 = muito fácil\n\nResponda só com o número.';

ALTER TABLE public.csat_pending
  ADD COLUMN IF NOT EXISTS etapa text NOT NULL DEFAULT 'csat' CHECK (etapa IN ('csat', 'ces')),
  ADD COLUMN IF NOT EXISTS csat_response_id uuid;

ALTER TABLE public.csat_responses
  ADD COLUMN IF NOT EXISTS ces_score smallint CHECK (ces_score BETWEEN 1 AND 7),
  ADD COLUMN IF NOT EXISTS ces_em timestamptz;
