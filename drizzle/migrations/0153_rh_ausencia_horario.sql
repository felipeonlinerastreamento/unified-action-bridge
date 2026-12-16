-- 0153 — RH › Faltas: horário no lançamento (pedido do Felipe, 16/12/2026).
-- Opcional. Num dia só: das hora_inicio às hora_fim (falta de meio período, atraso, saída antecipada).
-- Com os dois horários, a falta parcial conta só essas horas no absenteísmo e o atraso/saída
-- antecipada calcula os minutos sozinho (src/lib/rh.ts).
ALTER TABLE public.rh_ausencias ADD COLUMN IF NOT EXISTS hora_inicio time;
ALTER TABLE public.rh_ausencias ADD COLUMN IF NOT EXISTS hora_fim time;
ALTER TABLE public.rh_ausencias DROP CONSTRAINT IF EXISTS rh_ausencias_horario_ok;
ALTER TABLE public.rh_ausencias ADD CONSTRAINT rh_ausencias_horario_ok
  CHECK (hora_inicio IS NULL OR hora_fim IS NULL OR hora_fim > hora_inicio);
