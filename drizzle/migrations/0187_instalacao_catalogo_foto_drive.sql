-- Aplicações › Catálogo: a foto do catálogo também pode ser um arquivo do Google Drive (sem duplicar).
-- foto_drive_id guarda o id do arquivo na pasta Catalogo; a foto é servida pelo Gestão com link assinado.
-- Um catálogo usa foto_path (enviada) ou foto_drive_id (do Drive), não os dois.
ALTER TABLE public.instalacao_catalogos ADD COLUMN IF NOT EXISTS foto_drive_id text;
