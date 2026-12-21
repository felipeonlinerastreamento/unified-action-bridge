-- 0154 — Integrações com as plataformas de rastreamento Systemsat (SSX Tracking Integration App) e YUV.
-- As credenciais ficam em integracoes_segredos (chaves RASTREIO_SSX_* e RASTREIO_YUV_*), salvas por
-- admins em Configurações › Integrações. Aqui ficam só os registros que os relatórios leem:
--   rastreio_testes: cada consulta de teste do técnico (finalização da Central ou robô);
--   rastreio_fotos:  contagem por faixa de comunicação, uma linha por dia e plataforma
--                    (gravada sempre que alguém consulta as plataformas), para a evolução diária.
-- Só leitura das plataformas: nenhuma chamada altera nada na Systemsat ou na YUV.

CREATE TABLE IF NOT EXISTS public.rastreio_testes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consulta text NOT NULL CHECK (length(consulta) BETWEEN 1 AND 80),
  plataforma text CHECK (plataforma IN ('systemsat', 'yuv')),
  placa text,
  equipamento text,
  cliente text,
  veredito text NOT NULL CHECK (veredito IN ('comunicando', 'atrasado', 'sem_comunicacao', 'nunca_comunicou', 'nao_encontrado', 'erro')),
  ultima_comunicacao timestamptz,
  minutos_atraso int,
  ignicao boolean,
  lat double precision,
  lng double precision,
  endereco text,
  texto text,
  -- finalizacao = consulta no diálogo de teste da Central; robo = robô respondendo o técnico; manual = botão avulso.
  origem text NOT NULL DEFAULT 'manual' CHECK (origem IN ('finalizacao', 'robo', 'manual')),
  tecnico text,
  ticket_id uuid REFERENCES public.service_tickets(id) ON DELETE SET NULL,
  chat_id text,
  criado_por uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rastreio_testes_criado_idx ON public.rastreio_testes (created_at DESC);
CREATE INDEX IF NOT EXISTS rastreio_testes_placa_idx ON public.rastreio_testes (placa);

ALTER TABLE public.rastreio_testes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rastreio_testes_ler" ON public.rastreio_testes;
CREATE POLICY "rastreio_testes_ler" ON public.rastreio_testes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Only active staff" ON public.rastreio_testes;
CREATE POLICY "Only active staff" ON public.rastreio_testes AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
-- Gravação só pelo servidor (service role), depois da consulta à plataforma.
GRANT SELECT ON public.rastreio_testes TO authenticated;
GRANT ALL ON public.rastreio_testes TO service_role;

CREATE TABLE IF NOT EXISTS public.rastreio_fotos (
  dia date NOT NULL,
  plataforma text NOT NULL CHECK (plataforma IN ('systemsat', 'yuv')),
  total int NOT NULL DEFAULT 0,
  comunicando int NOT NULL DEFAULT 0,
  atraso_24h int NOT NULL DEFAULT 0,  -- 1 a 3 dias sem comunicar
  atraso_72h int NOT NULL DEFAULT 0,  -- 3 a 7 dias
  atraso_7d int NOT NULL DEFAULT 0,   -- mais de 7 dias
  nunca int NOT NULL DEFAULT 0,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dia, plataforma)
);
ALTER TABLE public.rastreio_fotos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rastreio_fotos_ler" ON public.rastreio_fotos;
CREATE POLICY "rastreio_fotos_ler" ON public.rastreio_fotos FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Only active staff" ON public.rastreio_fotos;
CREATE POLICY "Only active staff" ON public.rastreio_fotos AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_active_staff()) WITH CHECK (public.is_active_staff());
GRANT SELECT ON public.rastreio_fotos TO authenticated;
GRANT ALL ON public.rastreio_fotos TO service_role;
