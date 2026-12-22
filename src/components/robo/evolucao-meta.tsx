import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Target, ThumbsDown, ThumbsUp } from "lucide-react";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { META_PADRAO, coberturaPorAssunto, evolucaoSemanal, resumoAvaliacoes, type LogRobo } from "@/lib/bot-meta";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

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

  const semanasDesc = useMemo(() => [...semanas].reverse(), [semanas]);
  type LinhaSemana = (typeof semanas)[number];
  const colSemanas = useMemo<TableColumn<LinhaSemana>[]>(() => [
    { id: "semana", label: "Semana", kind: "date", value: (s) => s.semana.split("-").reverse().join("/"), range: (s) => s.semana },
    { id: "avaliadas", label: "Avaliadas", kind: "number", value: (s) => s.avaliadas },
    { id: "resolvidas", label: "Resolvidas", kind: "number", value: (s) => s.resolvidas },
    { id: "padrao", label: "Resp. padrão", kind: "number", value: (s) => s.padrao },
    { id: "semAssunto", label: "Não entendeu", kind: "number", value: (s) => s.semAssunto },
    { id: "chamou", label: "Chamou alguém", kind: "number", value: (s) => s.chamouOperador },
    { id: "pct", label: "%", kind: "number", value: (s) => s.pct },
  ], []);
  const tSemanas = useTableColumns("robo-meta-semanas", colSemanas, semanasDesc);
  const pSemanas = usePagination(tSemanas.filteredRows, { storageKey: "robo-meta-semanas", resetKeys: [tSemanas.filters] });
  const thS = (id: string) => <ColumnFilterHeader column={colSemanas.find((c) => c.id === id)!} state={tSemanas} />;
  type LinhaAssunto = (typeof ultimas4)[number];
  const colAssuntos = useMemo<TableColumn<LinhaAssunto>[]>(() => [
    { id: "assunto", label: "Assunto", value: (a) => a.assunto },
    { id: "qtd", label: "Mensagens", kind: "number", value: (a) => a.qtd },
    { id: "pct", label: "%", kind: "number", value: (a) => a.pct },
  ], []);
  const tAssuntos = useTableColumns("robo-meta-assuntos", colAssuntos, ultimas4);
  const pAssuntos = usePagination(tAssuntos.filteredRows, { storageKey: "robo-meta-assuntos", resetKeys: [tAssuntos.filters] });
  const thA = (id: string) => <ColumnFilterHeader column={colAssuntos.find((c) => c.id === id)!} state={tAssuntos} />;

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
          <CardContent className="space-y-2">
            <TableToolbar state={tSemanas} fileName="robo-meta-por-semana" semColunas count={tSemanas.filteredRows.length} />
            <Table>
              <TableHeader><TableRow><TableHead>{thS("semana")}</TableHead><TableHead className="text-right">{thS("avaliadas")}</TableHead><TableHead className="text-right">{thS("resolvidas")}</TableHead><TableHead className="text-right">{thS("padrao")}</TableHead><TableHead className="text-right">{thS("semAssunto")}</TableHead><TableHead className="text-right">{thS("chamou")}</TableHead><TableHead className="text-right">{thS("pct")}</TableHead></TableRow></TableHeader>
              <TableBody>
                {tSemanas.filteredRows.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-xs text-muted-foreground">Sem semanas para mostrar.</TableCell></TableRow>}
                {pSemanas.linhas.map((s) => (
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
            <TablePagination state={pSemanas} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm">O que o robô cobre (últimas 4 semanas)</CardTitle>
            <CardDescription>"Não entendeu" e "Resposta padrão" são o espaço para novos assuntos.</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            <TableToolbar state={tAssuntos} fileName="robo-cobertura-assuntos" semColunas count={tAssuntos.filteredRows.length} />
            <Table>
              <TableHeader><TableRow><TableHead>{thA("assunto")}</TableHead><TableHead className="text-right">{thA("qtd")}</TableHead><TableHead className="text-right">{thA("pct")}</TableHead></TableRow></TableHeader>
              <TableBody>
                {tAssuntos.filteredRows.length === 0 && <TableRow><TableCell colSpan={3} className="text-center text-xs text-muted-foreground">Sem mensagens nas últimas 4 semanas.</TableCell></TableRow>}
                {pAssuntos.linhas.map((a) => (
                <TableRow key={a.assunto}>
                  <TableCell className={`text-xs ${a.assunto === "Não entendeu" || a.assunto.startsWith("Dúvida") ? "text-amber-700" : ""}`}>{a.assunto}</TableCell>
                  <TableCell className="text-right text-xs">{a.qtd}</TableCell>
                  <TableCell className="text-right text-xs">{a.pct}%</TableCell>
                </TableRow>))}</TableBody>
            </Table>
            <TablePagination state={pAssuntos} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
