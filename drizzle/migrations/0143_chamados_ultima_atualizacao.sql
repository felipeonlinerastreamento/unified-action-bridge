-- Conector do Claude (MCP): última atualização de cada atendimento, para achar chamados parados.
-- service_tickets.updated_at só muda quando a linha do chamado muda; comentários, encaminhamentos,
-- mudanças de status registradas, e-mails e atividades ficam em tabelas filhas. Esta visão junta tudo:
--   ultima_atualizacao = a mais recente entre a linha do chamado, o último comentário e a última atividade.
-- A última mensagem da conversa do WhatsApp ligada ao chamado vem à parte (a conversa pode tratar de outro
-- assunto), com quem mandou por último.
-- security_invoker: a visão roda com as permissões de quem consulta, então valem as mesmas regras (RLS)
-- da tela, inclusive setores restritos (0098) e conversas da Central.
CREATE OR REPLACE VIEW public.service_tickets_movimento
WITH (security_invoker = true) AS
SELECT
  t.id, t.protocol_number, t.status, t.priority, t.sector, t.category, t.subcategory_name, t.plate,
  t.contact_name, t.contact_phone, t.assigned_to, t.created_at, t.updated_at, t.closed_at, t.notes,
  c.ultimo_comentario_em,
  c.ultimo_comentario_tipo,
  a.ultima_atividade_em,
  z.conversa_ultima_mensagem_em,
  z.conversa_ultima_mensagem_nossa,
  GREATEST(t.updated_at, c.ultimo_comentario_em, a.ultima_atividade_em) AS ultima_atualizacao
FROM public.service_tickets t
LEFT JOIN LATERAL (
  SELECT tc.created_at AS ultimo_comentario_em, tc.comment_type AS ultimo_comentario_tipo
  FROM public.ticket_comments tc
  WHERE tc.ticket_id = t.id
  ORDER BY tc.created_at DESC
  LIMIT 1
) c ON true
LEFT JOIN LATERAL (
  SELECT max(GREATEST(ta.created_at, ta.completed_at)) AS ultima_atividade_em
  FROM public.ticket_activities ta
  WHERE ta.ticket_id = t.id
) a ON true
LEFT JOIN LATERAL (
  SELECT zc.last_message_at AS conversa_ultima_mensagem_em, zc.last_message_from_me AS conversa_ultima_mensagem_nossa
  FROM public.zapi_chats zc
  WHERE zc.id = CASE
    WHEN t.attendance_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN t.attendance_id::uuid
  END
) z ON true;

REVOKE ALL ON public.service_tickets_movimento FROM PUBLIC, anon;
GRANT SELECT ON public.service_tickets_movimento TO authenticated;
