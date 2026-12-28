-- Gamificação › Regras automáticas: quem tem falta injustificada no RH não recebe o lançamento
-- automático daquele dia (pedido do Felipe, 28/12/2026).
-- Vale para a falta com horário (parte do dia) e para cada dia do período lançado. A falta recusada não
-- conta, como nas contas do RH (src/lib/rh.ts). Os outros tipos de ausência não mudam nada.
-- Só decide na hora do lançamento (23h50): não apaga nem estorna ponto já lançado.
CREATE OR REPLACE FUNCTION public.gamif_apply_auto_rules(_day date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE n integer;
BEGIN
  INSERT INTO public.gamif_entries(user_id, metric_id, metric_name, entry_date, coins, xp, source, auto_rule_id, notes)
  SELECT usa.user_id, m.id, m.name, _day, m.coins, m.xp, 'auto', r.id, 'Regra automática do setor'
  FROM public.gamif_auto_rules r
  JOIN public.gamif_metrics m ON m.id = r.metric_id AND m.is_active
  JOIN public.user_sector_assignments usa ON usa.sector_id = r.sector_id
  JOIN public.profiles p ON p.user_id = usa.user_id AND coalesce(p.is_active, true)
  WHERE r.is_active AND extract(isodow FROM _day)::int = ANY(r.weekdays)
    AND NOT EXISTS (
      SELECT 1
      FROM public.rh_colaboradores c
      JOIN public.rh_ausencias a ON a.colaborador_id = c.id
      WHERE c.user_id = usa.user_id
        AND a.tipo = 'falta_injustificada'
        AND a.situacao <> 'recusada'
        AND _day BETWEEN a.data_inicio AND a.data_fim
    )
  ON CONFLICT (auto_rule_id, user_id, entry_date) WHERE auto_rule_id IS NOT NULL DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $function$;

REVOKE ALL ON FUNCTION public.gamif_apply_auto_rules(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.gamif_apply_auto_rules(date) TO service_role;
