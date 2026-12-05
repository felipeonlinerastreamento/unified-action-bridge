-- Diagnóstico só de leitura, impresso no log da publicação (GitHub Actions).
\pset pager off
\echo '== pg_net: pedidos na fila =='
SELECT count(*) AS na_fila FROM net.http_request_queue;
\echo '== pg_net: respostas das últimas 2 horas, por resultado =='
SELECT coalesce(status_code::text, 'sem status') AS status, timed_out, left(coalesce(error_msg, ''), 90) AS erro, count(*)
  FROM net._http_response WHERE created > now() - interval '2 hours' GROUP BY 1, 2, 3 ORDER BY 4 DESC LIMIT 15;
\echo '== pg_net: última resposta =='
SELECT max(created) AS ultima FROM net._http_response;
\echo '== consultas mais lentas agora =='
SELECT pid, now() - query_start AS duracao, state, left(query, 120) AS consulta
  FROM pg_stat_activity WHERE state <> 'idle' AND query_start < now() - interval '5 seconds' ORDER BY 2 DESC LIMIT 10;
