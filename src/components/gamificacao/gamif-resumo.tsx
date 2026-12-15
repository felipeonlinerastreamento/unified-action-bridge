import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Coins, Sparkles, Trophy, Target } from "lucide-react";
import { levelFromXp } from "@/lib/gamif-rules";
import { InfoTip } from "@/components/ui/info-tip";
import { useMyUserId, useRanking, useGamifSettings, fmtDate } from "@/components/gamificacao/gamif-data";

/** Resumo da Gamificação de um usuário (o logado, se userId não vier): saldo, XP, nível, lançamentos e missões. */
export function GamifResumo({ userId, limite = 10, semRanking = false }: { userId?: string; limite?: number; /** Meu Desempenho: sem posição no ranking. */ semRanking?: boolean } = {}) {
  const { data: eu } = useMyUserId();
  const me = userId ?? eu;
  const { data: ranking = [] } = useRanking();
  const mine = ranking.find((r) => r.user_id === me);
  const pos = ranking.findIndex((r) => r.user_id === me) + 1;
  const { data: settings } = useGamifSettings();
  const { level, progress } = levelFromXp(mine?.xp ?? 0, settings?.xp_per_level);
  const { data: entries = [] } = useQuery({
    queryKey: ["gamif-my-entries", me, limite],
    enabled: !!me,
    queryFn: async () => (await supabase.from("gamif_entries").select("*").eq("user_id", me!).order("entry_date", { ascending: false }).limit(limite)).data ?? [],
  });
  const { data: missions = [] } = useQuery({
    queryKey: ["gamif-active-missions"],
    queryFn: async () => (await supabase.from("gamif_missions").select("*").eq("status", "ativa").order("expires_at").limit(5)).data ?? [],
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-4">
        <Stat icon={Coins} label={settings?.coin_name ?? "AtentaCoins"} value={mine?.coins ?? 0} legenda="Saldo de moedas ganhas nas metas, missões e lançamentos da gamificação, menos o que você já trocou na loja de prêmios." />
        <Stat icon={Sparkles} label="XP" value={mine?.xp ?? 0} legenda={semRanking ? "Pontos de experiência acumulados. Sobem junto com as moedas, mas não são gastos na loja: servem para o nível." : "Pontos de experiência acumulados. Sobem junto com as moedas, mas não são gastos na loja: servem para o nível e o ranking."} />
        {!semRanking && <Stat icon={Trophy} label="Posição no ranking" value={pos > 0 ? `${pos}º` : "—"} legenda="Sua colocação entre os colaboradores pela quantidade de XP." />}
        <Card><CardContent className="pt-6 space-y-2"><div className="flex items-center gap-1 text-sm text-muted-foreground">Nível {level}<InfoTip titulo="Nível">{`O nível sobe a cada ${settings?.xp_per_level ?? "certa quantidade de"} XP. A barra mostra quanto falta para o próximo nível.`}</InfoTip></div><Progress value={progress * 100} /></CardContent></Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2">Últimos lançamentos<InfoTip titulo="Últimos lançamentos">Moedas e XP mais recentes que você recebeu, com a data, o motivo (meta ou lançamento do gestor) e a observação do lançamento.</InfoTip></CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {entries.length === 0 && <p className="text-sm text-muted-foreground">Nenhum lançamento ainda.</p>}
            {entries.map((e) => (
              <div key={e.id} className="text-sm border-b pb-1">
                <div className="flex justify-between gap-2">
                  <span>{fmtDate(e.entry_date)} · {e.metric_name ?? "Lançamento"}</span>
                  <span className="font-medium whitespace-nowrap">{e.coins} moedas · {e.xp} XP</span>
                </div>
                {e.notes && <div className="text-xs text-muted-foreground">Observação: {e.notes}</div>}
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Target className="h-4 w-4" />Missões ativas<InfoTip titulo="Missões ativas">Desafios abertos no momento, com a recompensa em moedas e XP e o prazo para cumprir.</InfoTip></CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {missions.length === 0 && <p className="text-sm text-muted-foreground">Nenhuma missão ativa.</p>}
            {missions.map((m) => (
              <div key={m.id} className="text-sm border-b pb-1">
                <div className="font-medium">{m.title}</div>
                <div className="text-muted-foreground">{m.reward_coins} moedas · {m.reward_xp} XP · até {fmtDate(m.expires_at)}</div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ icon: Icon, label, value, legenda }: { icon: typeof Coins; label: string; value: number | string; legenda?: string }) {
  return (
    <Card><CardContent className="pt-6 flex items-center gap-3"><Icon className="h-8 w-8 text-primary" /><div><div className="flex items-center gap-1 text-sm text-muted-foreground">{label}{legenda && <InfoTip titulo={label}>{legenda}</InfoTip>}</div><div className="text-2xl font-bold">{value}</div></div></CardContent></Card>
  );
}
