import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { soOnline } from "@/lib/relatorio-online";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ReportKpiCard } from "@/components/relatorios/report-kpi-card";
import { ROTULO_CES, resumoCes } from "@/lib/ces";
import { exportToCSV } from "@/components/relatorios/export-utils";
import { Loader2, Star, Download, MessageSquare, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

interface Props {
  dateFrom: string;
  dateTo: string;
  operatorFilter?: string;
}

/** Início do CES (migração 0141 aplicada em 10/12/2026): avaliações anteriores nunca tiveram a pergunta de esforço. */
const CES_INICIO = "2026-12-10T03:50:00Z";
type Respondeu = "todas" | "as_duas" | "so_ces" | "so_csat";
const respondeuDe = (r: any): Exclude<Respondeu, "todas"> | null =>
  r.score != null && r.ces_score != null ? "as_duas" : r.ces_score != null ? "so_ces" : r.score != null ? "so_csat" : null;

export function CsatReportTab({ dateFrom, dateTo, operatorFilter }: Props) {
  const [scoreFilter, setScoreFilter] = useState<number | null>(null);
  const [respondeu, setRespondeu] = useState<Respondeu>("todas");

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["csat-report", dateFrom, dateTo, operatorFilter],
    queryFn: async () => {
      let q = soOnline(supabase
        .from("csat_responses" as any)
        .select("*"), await buscarCanaisForaDaOnline())
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .order("created_at", { ascending: false });
      if (operatorFilter) q = q.eq("operator_user_id", operatorFilter);
      const { data, error } = await q;
      if (error) throw error;
      return (data as any[]) || [];
    },
  });

  const stats = useMemo(() => {
    // Com o CES primeiro, uma linha pode ter só o CES (cliente não respondeu o CSAT).
    const comNota = rows.filter((r: any) => r.score != null);
    const total = comNota.length;
    const counts = { 1: 0, 2: 0, 3: 0 } as Record<number, number>;
    let sum = 0;
    for (const r of comNota) {
      counts[r.score] = (counts[r.score] || 0) + 1;
      sum += Number(r.score) || 0;
    }
    const avg = total ? sum / total : 0;
    // Só as avaliações depois que o CES passou a ser perguntado entram na conta das "duas".
    const desdeCes = rows.filter((r: any) => r.created_at >= CES_INICIO);
    const asDuas = desdeCes.filter((r: any) => respondeuDe(r) === "as_duas").length;
    const soCes = desdeCes.filter((r: any) => respondeuDe(r) === "so_ces").length;
    const soCsat = desdeCes.filter((r: any) => respondeuDe(r) === "so_csat").length;
    return { total, counts, avg, ces: resumoCes(rows), duas: { base: desdeCes.length, asDuas, soCes, soCsat } };
  }, [rows]);

  const filteredRows = useMemo(
    () => rows
      .filter((r: any) => scoreFilter == null || Number(r.score) === scoreFilter)
      .filter((r: any) => respondeu === "todas" || respondeuDe(r) === respondeu),
    [rows, scoreFilter, respondeu],
  );

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "data", label: "Data", value: (r) => new Date(r.created_at).toLocaleString("pt-BR"), kind: "date", range: (r) => new Date(r.created_at).toLocaleDateString("sv-SE") },
    { id: "contato", label: "Contato", value: (r) => r.contact_name },
    { id: "telefone", label: "Telefone", value: (r) => r.phone },
    { id: "operador", label: "Operador", value: (r) => r.operator_name },
    { id: "protocolo", label: "Protocolo", value: (r) => r.protocol },
    { id: "avaliacao", label: "Avaliação", value: (r) => (r.score == null ? "Não respondeu" : ({ 1: "Ruim", 2: "Bom", 3: "Ótimo" } as Record<number, string>)[r.score] ?? String(r.score)) },
    { id: "ces", label: "CES", value: (r) => (r.ces_score ? `${r.ces_score} · ${ROTULO_CES[r.ces_score]}` : r.created_at < CES_INICIO ? "Antes do CES" : "Não respondeu") },
  ], []);
  const tabela = useTableColumns("relatorios-csat", colunas, filteredRows);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "relatorios-csat", resetKeys: [tabela.filters, scoreFilter, respondeu, dateFrom, dateTo, operatorFilter] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  const handleExport = () => {
    exportToCSV(
      tabela.filteredRows.map((r: any) => ({
        Data: new Date(r.created_at).toLocaleString("pt-BR"),
        Contato: r.contact_name || "",
        Telefone: r.phone || "",
        Operador: r.operator_name || "",
        Protocolo: r.protocol || "",
        Nota: r.score ?? "",
        Avaliação: r.score_label || (r.score == null ? "Não respondeu" : ""),
        "CES (1 a 7)": r.ces_score ?? (r.created_at < CES_INICIO ? "Antes do CES" : "Não respondeu"),
      })),
      `csat_${dateFrom}_${dateTo}`,
    );
  };

  const labelBadge = (score: number) => {
    const map: Record<number, { label: string; cls: string }> = {
      1: { label: "Ruim 😒", cls: "bg-red-500/15 text-red-600" },
      2: { label: "Bom 😊", cls: "bg-yellow-500/15 text-yellow-700" },
      3: { label: "Ótimo 😍", cls: "bg-green-500/15 text-green-600" },
    };
    const m = map[score] || { label: String(score), cls: "" };
    return <Badge variant="outline" className={m.cls}>{m.label}</Badge>;
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const toggleScore = (s: number) => setScoreFilter((prev) => (prev === s ? null : s));

  const kpiBtnClass = (active: boolean) =>
    cn(
      "text-left transition-all rounded-lg",
      "hover:ring-2 hover:ring-primary/40 cursor-pointer",
      active && "ring-2 ring-primary",
    );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div><ReportKpiCard title="CES — esforço médio (1 a 7)" value={stats.ces.media != null ? stats.ces.media.toFixed(2) : "—"} icon={Star} subtitle="7 = muito fácil para o cliente" /></div>
        <div><ReportKpiCard title="Respostas de CES" value={stats.ces.total} icon={Star} /></div>
        <div><ReportKpiCard title="Acharam fácil (5 a 7)" value={stats.ces.pctFacil != null ? `${Math.round(stats.ces.pctFacil * 100)}%` : "—"} icon={Star} /></div>
        <div><ReportKpiCard title="Acharam difícil (1 a 3)" value={stats.ces.pctDificil != null ? `${Math.round(stats.ces.pctDificil * 100)}%` : "—"} icon={Star} /></div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <button type="button" onClick={() => setRespondeu((x) => (x === "as_duas" ? "todas" : "as_duas"))} className={kpiBtnClass(respondeu === "as_duas")}>
          <ReportKpiCard title="Responderam as duas (CES + CSAT)" value={stats.duas.asDuas} icon={Star} subtitle={stats.duas.base ? `${Math.round((stats.duas.asDuas / stats.duas.base) * 100)}% desde 10/12` : "desde 10/12"} />
        </button>
        <button type="button" onClick={() => setRespondeu((x) => (x === "so_ces" ? "todas" : "so_ces"))} className={kpiBtnClass(respondeu === "so_ces")}>
          <ReportKpiCard title="Só o CES (não deram a nota do CSAT)" value={stats.duas.soCes} icon={Star} subtitle={stats.duas.base ? `${Math.round((stats.duas.soCes / stats.duas.base) * 100)}% desde 10/12` : "desde 10/12"} />
        </button>
        <button type="button" onClick={() => setRespondeu((x) => (x === "so_csat" ? "todas" : "so_csat"))} className={kpiBtnClass(respondeu === "so_csat")}>
          <ReportKpiCard title="Só o CSAT" value={stats.duas.soCsat} icon={Star} subtitle={stats.duas.base ? `${Math.round((stats.duas.soCsat / stats.duas.base) * 100)}% desde 10/12` : "desde 10/12"} />
        </button>
        <div><ReportKpiCard title="Avaliações desde o CES" value={stats.duas.base} icon={Star} subtitle="CES perguntado a partir de 10/12/2026" /></div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <div><ReportKpiCard title="Total respostas" value={stats.total} icon={Star} /></div>
        <div><ReportKpiCard title="Nota média" value={stats.avg.toFixed(2)} icon={Star} /></div>
        <button type="button" onClick={() => toggleScore(1)} className={kpiBtnClass(scoreFilter === 1)}>
          <ReportKpiCard title="Ruim 😒" value={stats.counts[1] || 0} icon={Star} subtitle="Clique para filtrar" />
        </button>
        <button type="button" onClick={() => toggleScore(2)} className={kpiBtnClass(scoreFilter === 2)}>
          <ReportKpiCard title="Bom 😊" value={stats.counts[2] || 0} icon={Star} subtitle="Clique para filtrar" />
        </button>
        <button type="button" onClick={() => toggleScore(3)} className={kpiBtnClass(scoreFilter === 3)}>
          <ReportKpiCard title="Ótimo 😍" value={stats.counts[3] || 0} icon={Star} subtitle="Clique para filtrar" />
        </button>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div className="flex items-center gap-2">
            <CardTitle className="text-base">Histórico de avaliações</CardTitle>
            {respondeu !== "todas" && (
              <Badge variant="outline" className="gap-1">
                {({ as_duas: "Responderam as duas", so_ces: "Só o CES", so_csat: "Só o CSAT" } as const)[respondeu]}
                <button onClick={() => setRespondeu("todas")} className="ml-1" aria-label="Limpar filtro"><X className="h-3 w-3" /></button>
              </Badge>
            )}
            {scoreFilter != null && (
              <Badge variant="outline" className="gap-1">
                Filtro: {labelBadge(scoreFilter)}
                <button onClick={() => setScoreFilter(null)} className="ml-1" aria-label="Limpar filtro">
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            )}
          </div>
          <Button size="sm" variant="outline" onClick={handleExport} disabled={!tabela.filteredRows.length}>
            <Download className="h-4 w-4 mr-1" /> Exportar CSV
          </Button>
        </CardHeader>
        <CardContent>
          {filteredRows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              Nenhuma avaliação registrada no período.
            </p>
          ) : (
            <div className="space-y-2">
            <TableToolbar state={tabela} fileName={`csat_${dateFrom}_${dateTo}`} semColunas count={tabela.filteredRows.length} />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{th("data")}</TableHead>
                  <TableHead>{th("contato")}</TableHead>
                  <TableHead>{th("telefone")}</TableHead>
                  <TableHead>{th("operador")}</TableHead>
                  <TableHead>{th("protocolo")}</TableHead>
                  <TableHead>{th("avaliacao")}</TableHead>
                  <TableHead>{th("ces")}</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tabela.filteredRows.length === 0 && (
                  <TableRow><TableCell colSpan={8} className="text-center py-6 text-sm text-muted-foreground">Nenhuma avaliação com esses filtros.</TableCell></TableRow>
                )}
                {paginacao.linhas.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs">{new Date(r.created_at).toLocaleString("pt-BR")}</TableCell>
                    <TableCell>{r.contact_name || "—"}</TableCell>
                    <TableCell className="text-xs">{r.phone || "—"}</TableCell>
                    <TableCell>{r.operator_name || "—"}</TableCell>
                    <TableCell className="text-xs font-mono">{r.protocol || "—"}</TableCell>
                    <TableCell>{r.score != null ? labelBadge(r.score) : <span className="text-xs text-muted-foreground">Não respondeu</span>}</TableCell>
                    <TableCell className="text-xs" title={r.ces_score ? ROTULO_CES[r.ces_score] : undefined}>
                      {r.ces_score
                        ? `${r.ces_score} · ${ROTULO_CES[r.ces_score]}`
                        : <span className="text-muted-foreground">{r.created_at < CES_INICIO ? "Antes do CES" : "Não respondeu"}</span>}
                    </TableCell>
                    <TableCell className="text-right">
                      {r.chat_id ? (
                        <Button asChild size="sm" variant="ghost" title="Abrir conversa">
                          <Link
                            to="/central"
                            search={{ chat: r.chat_id, channel: r.channel_id || undefined }}
                          >
                            <MessageSquare className="h-4 w-4" />
                          </Link>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination state={paginacao} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
