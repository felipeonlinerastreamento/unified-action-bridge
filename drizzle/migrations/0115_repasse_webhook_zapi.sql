-- Repasse dos eventos da Z-API para outro endereço (pedido do Felipe, 04/12/2026).
-- O número do Seu Instalador passa a mandar os eventos para o Gestão (Central de Agendamento); a Z-API
-- só aceita um endereço por evento, então o Gestão repassa o mesmo evento ao sistema do Seu Instalador.
-- Assim a mensagem respondida no Gestão chega lá também e a conversa fica marcada como respondida.
ALTER TABLE public.channels ADD COLUMN IF NOT EXISTS repassar_webhook_url text;
COMMENT ON COLUMN public.channels.repassar_webhook_url IS
  'Endereço https que recebe uma cópia de cada evento da Z-API deste canal (ex.: webhook do sistema do Seu Instalador).';
