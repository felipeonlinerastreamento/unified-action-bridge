-- Revisão de materiais: áudio como anexo no chat (28/12/2026).
-- O navegador sobe o áudio (anexo_path, sem cópia para as IAs); o servidor transcreve na hora de responder
-- e guarda o texto aqui, para as IAs lerem e para a equipe ver embaixo do player. Só o servidor grava.
ALTER TABLE public.revisao_materiais_mensagens ADD COLUMN IF NOT EXISTS anexo_transcricao text;
