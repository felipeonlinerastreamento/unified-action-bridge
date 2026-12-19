-- Aplicações › Instalação: o catálogo também pode ser de uma máquina (ex.: Caterpillar 320, onde fica o
-- ponto CAN dela), não só de um equipamento. A busca usa a marca/modelo da máquina para sugerir os
-- catálogos mais próximos quando não há o modelo exato (ex.: 320 → 313).
ALTER TABLE public.instalacao_catalogos
  ADD COLUMN IF NOT EXISTS maquina_marca text,
  ADD COLUMN IF NOT EXISTS maquina_modelo text;
