#!/usr/bin/env bash
# Aplica no banco (Supabase) as migrações de drizzle/migrations que ainda não foram aplicadas.
# Usado pela publicação automática (GitHub Actions). Precisa de SUPABASE_DB_URL (segredo do repositório).
# Cada arquivo roda numa transação; para no primeiro erro (e a publicação não segue).
set -euo pipefail
: "${SUPABASE_DB_URL:?Falta o segredo SUPABASE_DB_URL}"
# Aceita o endereço completo (postgresql://...) ou só a senha do banco.
SUPABASE_DB_URL="$(printf '%s' "$SUPABASE_DB_URL" | tr -d '\r\n' | sed -e 's/^[[:space:]"'\'']*//' -e 's/[[:space:]"'\'']*$//')"
case "$SUPABASE_DB_URL" in
  postgres://*|postgresql://*) ;;
  *)
    echo "SUPABASE_DB_URL não é um endereço; usando como senha do banco."
    SENHA_ENC=$(SENHA="$SUPABASE_DB_URL" python3 -c 'import os,urllib.parse;print(urllib.parse.quote(os.environ["SENHA"],safe=""))')
    SUPABASE_DB_URL="postgresql://postgres.vxnjegqyrjpowgakzrsv:${SENHA_ENC}@aws-0-sa-east-1.pooler.supabase.com:5432/postgres?sslmode=require"
    ;;
esac
export SUPABASE_DB_URL
echo "Conectando em: $(printf '%s' "$SUPABASE_DB_URL" | sed -E 's#(//[^:]*:)[^@]*@#\1****@#')"
export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql "$SUPABASE_DB_URL" -X -q -v ON_ERROR_STOP=1)

"${PSQL[@]}" <<'SQL'
CREATE TABLE IF NOT EXISTS public.migracoes_aplicadas (
  nome text PRIMARY KEY,
  aplicada_em timestamptz NOT NULL DEFAULT now(),
  origem text NOT NULL DEFAULT 'publicacao'
);
ALTER TABLE public.migracoes_aplicadas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.migracoes_aplicadas FROM anon, authenticated;
SQL

# Até a 0102 tudo já foi aplicado (restauração do backup do Lovable + script 9 do PC).
for f in drizzle/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  nome=$(basename "$f"); num=${nome%%_*}
  if [ "$((10#$num))" -le 102 ]; then
    "${PSQL[@]}" -c "INSERT INTO public.migracoes_aplicadas (nome, origem) VALUES ('$nome', 'anterior') ON CONFLICT DO NOTHING" >/dev/null
  fi
done

aplicadas=$("${PSQL[@]}" -At -c "SELECT nome FROM public.migracoes_aplicadas")
for f in drizzle/migrations/[0-9][0-9][0-9][0-9]_*.sql; do
  nome=$(basename "$f")
  if grep -qxF "$nome" <<<"$aplicadas"; then continue; fi
  echo "Aplicando $nome"
  "${PSQL[@]}" --single-transaction -f "$f"
  "${PSQL[@]}" -c "INSERT INTO public.migracoes_aplicadas (nome) VALUES ('$nome')" >/dev/null
  echo "OK $nome"
done
echo "Banco em dia."
"${PSQL[@]}" -f scripts/diagnostico-banco.sql || true
