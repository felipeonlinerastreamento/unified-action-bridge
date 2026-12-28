-- Aplicações › Instalação › Catálogos: foto do catálogo (ex.: foto do ponto CAN da máquina), enviada junto do
-- link ou vídeo do manual e mostrada na lista e nas sugestões da busca. Arquivo no bucket privado "instalacao",
-- pasta catalogos/<id>/ (mesmas regras de acesso da migração 0163).
ALTER TABLE public.instalacao_catalogos ADD COLUMN IF NOT EXISTS foto_path text;
