# Reconnect › Notificações › Histórico: detalhes ao clicar

## O que muda para o usuário
- Clicar em uma linha do Histórico abre uma janela com os detalhes do envio:
  - Cliente, data/hora, modelo, quem enviou, status e erro (se houver).
  - **Placas notificadas**: lista completa, uma por linha, com botão copiar.
  - **Contatos notificados**: nome, telefone (WhatsApp) e/ou e-mail de cada contato que recebeu, com o resultado por canal.
- Envios antigos não guardaram os contatos: nesses a janela mostra as placas normalmente e avisa "Contatos não registrados (envio anterior a esta atualização)".

## Detalhes técnicos
- Hoje `rc_notification_logs` guarda apenas placas, canais e status — não os destinatários.
- Nova migration: coluna `recipients jsonb not null default '[]'` em `rc_notification_logs` (sem mudança de RLS).
- `enviarNotificacaoReconnect` (`src/lib/reconnect.functions.ts`) passa a gravar `recipients`: `[{ nome, telefone?, email?, canal, ok, erro? }]`, a partir dos contatos `sem_comunicacao` resolvidos por `destinatariosPorNotificacao`.
- `historico-notificacoes.tsx`: linhas clicáveis (cursor pointer) abrindo um `Dialog`; tipo `LogNotificacao` ganha `recipients`; consulta inclui a coluna.
- Placas exibidas via `extrairPlaca` (deduplicadas), como no envio.
