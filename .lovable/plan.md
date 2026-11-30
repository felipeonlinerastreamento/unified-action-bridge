# Filtro "Veículo sem comunicação" no Envio em massa (Reconnect)

## O que muda para o usuário
Em Reconnect › Notificações › Envio em massa, ao lado das faixas de dias (1-10, 11-20, 21-30, 31+), entra a caixa **"Veículo sem comunicação"**, já marcada por padrão junto com 21-30 e 31+.
- Marcada: toda placa da última importação sem data de comunicação entra no envio do cliente, seja qual for a faixa de dias.
- Desmarcada: essas placas só entram se a faixa de dias delas estiver marcada (comportamento atual).
- Na lista de placas do cliente e na confirmação, essas placas aparecem com a etiqueta "Sem comunicação" em vez de "0d".

Nada muda no Painel, na importação, no histórico nem nas mensagens.

## Detalhes técnicos
- `src/components/reconnect/outras-abas.tsx`: novo estado `semCom` (padrão true); no `useMemo` de `todos`, uma placa entra se `crits.includes(getCriticality(days_offline))` OU (`semCom` e `status === STATUS_SEM_COMUNICACAO`). `AlvoPlaca` ganha `semComunicacao: boolean` para exibir a etiqueta.
- Regra de inclusão extraída para função pura `placaEntraNoEnvio` em `src/lib/reconnect.ts`, com testes em `reconnect.test.ts` (sem comunicação incluída com filtro marcado; excluída com filtro desmarcado e faixa desmarcada; placa normal segue a faixa).
