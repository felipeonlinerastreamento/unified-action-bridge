-- Aplicações › Catálogo: vincular ao catálogo uma foto, vídeo ou PDF que já está no Google Drive, sem cópia.
-- O anexo guarda o id do arquivo do Drive (drive_file_id); path fica "drive/<catalogo>/<arquivo>" só para
-- manter a coluna única. O arquivo abre pelo Gestão com link assinado, também no app do técnico.
ALTER TABLE public.instalacao_anexos ADD COLUMN IF NOT EXISTS drive_file_id text;
CREATE UNIQUE INDEX IF NOT EXISTS instalacao_anexos_drive_idx
  ON public.instalacao_anexos (catalogo_id, drive_file_id) WHERE drive_file_id IS NOT NULL;
