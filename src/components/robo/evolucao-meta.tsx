import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Target, ThumbsDown, ThumbsUp } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { META_PADRAO, coberturaPorAssunto, evolucaoSemanal, resumoAvaliacoes, type LogRobo } from "@/lib/bot-meta";

const db = supabase as any;
const SEMANAS = 12;

/** Aba "Evolução da meta": % de mensagens que o robô resolveria/resolveu, semana a semana, contra a meta. */
export function EvolucaoMeta() {
  const desde = useMemo(() => new Date(Date.now() - SEMANAS * 7 * 86_400_000).toISOString(), []);
  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["bot-meta-logs", desde],
    queryFn: async () => {
      const out: LogRobo[] = [];
      for (let de = 0; de < 40_000; de += 1000) {
        const { data, error } = await db.from("bot_auto_reply_log").select("created_at, outcome, rule_name, detected_intent")
          .gte("created_at", desde).order("created_at", { ascending: true }).range(de, de + 999);
        if (error) throw error;
        out.push(...(data ?? []));
        if (!data || data.length < 1000) break;
      }
      return out;
    },
  });
  const { data: avaliacoes = [] } = useQuery({
    queryKey: ["bot-meta-avaliacoes", desde],
    retry: false,
    queryFn: async () => {
      const r = await db.from("bot_avaliacoes").select("voto, validacao, criado_em").gte("criado_em", desde).limit(10000);
      return r.error ? [] : (r.data as any[]);
    },
  });

  const semanas = useMemo(() => evolucaoSemanal(logs), [logs]);
  const ultimas4 = useMemo(() => {
    const corte = Date.now() - 28 * 86_400_000;
    return coberturaPorAssunto(logs.filter((l) => Date.parse(l.created_at) >= corte));
  }, [logs]);
  const av = resumoAvaliacoes(avaliacoes);
  const atual = semanas[semanas.length - 1];
  const anterior = semanas[semanas.length - 2];
  const cfg: ChartConfig = { pct: { label: "Robô resolveu (%)", color: "hsl(var(--primary))" } };

  if (isLoading) return <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Calculando…</div>;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-4">
        <Card><CardContent className="p-4">
          <div className="flex items-center gap-1 text-xs text-muted-foreground"><Target className="h-3.5 w-3.5" />Esta semana</div>
          <div className="text-3xl font-bold">{atual ? `${atual.pct}%` : "—"}</div>
          <div className="text-xs text-muted-foreground">meta {META_PADRAO}% {anterior && atual ? `· semana anterior ${anterior.pct}%` : ""}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-xs text-muted-foreground">Falta para a meta</div>
          <div className="text-3xl font-bold">{atual ? `${Math.max(0, Math.round((META_PADRAO - atual.pct) * 10) / 10)} p.p.` : "—"}</div>
          <div className="text-xs text-muted-foreground">{atual ? `${atual.resolvidas} de ${atual.avaliadas} mensagens` : ""}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-xs text-muted-foreground">Avaliação dos operadores</div>
          <div className="text-3xl font-bold">{av.pctPositiva != null ? `${av.pctPositiva}%` : "—"}</div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><ThumbsUp className="h-3 w-3" />{av.positivas}<ThumbsDown className="h-3 w-3" />{av.negativas}</div>
        </CardContent></Card>
        <Card><CardContent className="p-4">
          <div className="text-xs text-muted-foreground">Avaliações a validar</div>
          <div className="text-3xl font-bold">{av.pendentes}</div>
          <div className="text-xs text-muted-foreground">na aba Avaliações</div>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Evolução semana a semana</CardTitle>
          <CardDescription>Mensagens de clientes que o robô respondeu (ou responderia, no modo observação) com um assunto conhecido, sobre todas as que ele avaliou. Resposta padrão e "não entendeu" não contam como resolvidas.</CardDescription></CardHeader>
        <CardContent>
          {semanas.length ? (
            <ChartContainer config={cfg} className="h-[260px] w-full">
              <LineChart data={semanas.map((s) => ({ semana: s.semana.split("-").reverse().slice(0, 2).join("/"), pct: s.pct }))}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="semana" fontSize={11} />
                <YAxis domain={[0, 100]} fontSize={11} unit="%" />
                <ChartTooltip content={<ChartTooltipContent />} />
                <ReferenceLine y={META_PADRAO} stroke="hsl(var(--destructive))" strokeDasharray="6 4" label={{ value: `Meta ${META_PADRAO}%`, fontSize: 11, position: "insideTopRight" }} />
                <Line type="monotone" dataKey="pct" stroke="var(--color-pct)" strokeWidth={2} dot />
              </LineChart>
            </ChartContainer>
          ) : <p className="text-sm text-muted-foreground">Sem registros do robô no período.</p>}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">Por semana</CardTitle></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Semana</TableHead><TableHead className="text-right">Avaliadas</TableHead><TableHead className="text-right">Resolvidas</TableHead><TableHead className="text-right">Resp. padrão</TableHead><TableHead className="text-right">Não entendeu</TableHead><TableHead className="text-right">Chamou alguém</TableHead><TableHead className="text-right">%</TableHead></TableRow></TableHeader>
              <TableBody>{[...semanas].reverse().map((s) => (
                <TableRow key={s.semana}>
                  <TableCell className="text-xs">{s.semana.split("-").reverse().join("/")}</TableCell>
                  <TableCell className="text-right text-xs">{s.avaliadas}</TableCell>
                  <TableCell className="text-right text-xs">{s.resolvidas}</TableCell>
                  <TableCell className="text-right text-xs">{s.padrao}</TableCell>
                  <TableCell className="text-right text-xs">{s.semAssunto}</TableCell>
                  <TableCell className="text-right text-xs">{s.chamouOperador}</TableCell>
                  <TableCell className={`text-right text-xs font-semibold ${s.pct >= META_PADRAO ? "text-emerald-600" : ""}`}>{s.pct}%</TableCell>
                </TableRow>))}</TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">O que o robô cobre (últimas 4 semanas)</CardTitle>
            <CardDescription>"Não entendeu" e "Resposta padrão" são o espaço para novos assuntos.</CardDescription></CardHeader>
          <CardContent>
            <Table>
              <TableHeader><TableRow><TableHead>Assunto</TableHead><TableHead className="text-right">Mensagens</TableHead><TableHead className="text-right">%</TableHead></TableRow></TableHeader>
              <TableBody>{ultimas4.map((a) => (
                <TableRow key={a.assunto}>
                  <TableCell className={`text-xs ${a.assunto === "Não entendeu" || a.assunto.startsWith("Dúvida") ? "text-amber-700" : ""}`}>{a.assunto}</TableCell>
                  <TableCell className="text-right text-xs">{a.qtd}</TableCell>
                  <TableCell className="text-right text-xs">{a.pct}%</TableCell>
                </TableRow>))}</TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
