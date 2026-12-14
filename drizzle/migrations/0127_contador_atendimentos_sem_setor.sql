-- 0127 — Número vermelho do menu Atendimentos: todos os chamados não finalizados do operador.
-- Antes contava só os chamados do setor do usuário (chamado sem setor ficava de fora para quem
-- tem setor), e um agente vinculado só contava quando o chamado já tinha outro operador.
-- Agora conta todo chamado não finalizado em que ele é o operador ou está vinculado como agente,
-- sem filtro de setor, como o número no título da aba. Os demais contadores não mudam.

CREATE OR REPLACE FUNCTION public.sidebar_counters()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  WITH me AS (SELECT auth.uid() AS uid),
  my_op_chats AS (
    SELECT oc.id
      FROM public.operator_chats oc
     WHERE oc.closed_at IS NULL
       AND (
         oc.created_by = (SELECT uid FROM me)
         OR oc.recipient_user_id = (SELECT uid FROM me)
         OR oc.id IN (SELECT p.chat_id FROM public.operator_chat_participants p WHERE p.user_id = (SELECT uid FROM me))
       )
  )
  SELECT CASE WHEN (SELECT uid FROM me) IS NULL THEN
    jsonb_build_object('assigned_chats', 0, 'open_tickets', 0, 'unread_operator_msgs', 0, 'my_open_tickets', 0)
  ELSE jsonb_build_object(
    'assigned_chats', (
      SELECT count(*) FROM public.zapi_chats z
       WHERE z.assigned_to = (SELECT uid FROM me)
         AND z.status NOT IN ('finalizado', 'aguardando_retorno')
    ),
    'open_tickets', (
      SELECT count(*) FROM public.service_tickets t
       WHERE t.status <> 'finalizado'
         AND (
           t.assigned_to = (SELECT uid FROM me)
           OR t.id IN (SELECT ta.ticket_id FROM public.ticket_agents ta WHERE ta.user_id = (SELECT uid FROM me))
         )
    ),
    'unread_operator_msgs', (
      SELECT count(*) FROM public.operator_chat_messages m
       WHERE m.chat_id IN (SELECT id FROM my_op_chats)
         AND m.read_at IS NULL
         AND m.sender_user_id <> (SELECT uid FROM me)
    ),
    'my_open_tickets', (
      SELECT count(*) FROM public.service_tickets t2
       WHERE t2.assigned_to = (SELECT uid FROM me)
         AND t2.status IN ('aberto', 'em_andamento', 'reaberto')
    )
  ) END
$function$;

REVOKE ALL ON FUNCTION public.sidebar_counters() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sidebar_counters() TO authenticated;
