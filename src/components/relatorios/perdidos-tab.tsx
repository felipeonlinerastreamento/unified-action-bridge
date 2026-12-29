import { ChartFrame } from "./chart-frame";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ehDaOnline } from "@/lib/relatorio-online";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ReportKpiCard } from "./report-kpi-card";
import { exportToCSV, exportToPDF } from "./export-utils";
import { formatBRL } from "@/hooks/use-perdidos";
import { formatTicketProtocol } from "@/lib/protocol-format";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import { Loader2, PackageX, Hash, DollarSign, Download, FileText } from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip,
} from "recharts";

interface Props {
  dateFrom: string;
  dateTo: string;
}

export function PerdidosReportTab({ dateFrom, dateTo }: Props) {
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["report-perdidos", dateFrom, dateTo],
    queryFn: async () => {
      const fromIso = new Date(`${dateFrom}T00:00:00`).toISOString();
      const toIso = new Date(`${dateTo}T23:59:59`).toISOString();
      const { data, error } = await supabase
        .from("ticket_perdidos_items" as any)
        .select(`
          id, ticket_id, item_id, item_name, quantity, unit_value, total_value, created_at,
          ticket:service_tickets(id, channel_id, attendance_id, protocol_number, contact_name, company:companies(name))
        `)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const fora = await buscarCanaisForaDaOnline();
      return ((data || []) as any[]).filter((r) => ehDaOnline(r.ticket?.channel_id, fora));
    },
  });

  const totals = useMemo(() => {
    const totalLines = rows.length;
    const totalQty = rows.reduce((acc, r) => acc + Number(r.quantity || 0), 0);
    const totalValue = rows.reduce((acc, r) => acc + Number(r.total_value || 0), 0);
    return { totalLines, totalQty, totalValue };
  }, [rows]);

  const byItem = useMemo(() => {
    const map = new Map<string, { name: string; quantity: number; total: number }>();
    rows.forEach((r) => {
      const cur = map.get(r.item_name) || { name: r.item_name, quantity: 0, total: 0 };
      cur.quantity += Number(r.quantity || 0);
      cur.total += Number(r.total_value || 0);
      map.set(r.item_name, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [rows]);

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "data", label: "Data", value: (r) => new Date(r.created_at).toLocaleString("pt-BR"), kind: "date", range: (r) => new Date(r.created_at).toLocaleDateString("en-CA") },
    { id: "protocolo", label: "Protocolo", value: (r) => formatTicketProtocol(r.ticket, r.ticket?.attendance_id) },
    { id: "empresa", label: "Empresa", value: (r) => r.ticket?.company?.name || "" },
    { id: "item", label: "Item", value: (r) => r.item_name },
    { id: "qtd", label: "Qtd", value: (r) => Number(r.quantity || 0), kind: "number" },
    { id: "unitario", label: "Valor unitário", value: (r) => Number(r.unit_value || 0), kind: "number" },
    { id: "total", label: "Valor total", value: (r) => Number(r.total_value || 0), kind: "number" },
  ], []);
  const tabela = useTableColumns("relatorios-perdidos", colunas, rows);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "relatorios-perdidos", resetKeys: [tabela.filters, rows] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  const handleExportCSV = () => {
    exportToCSV(
      rows.map((r) => ({
        Data: new Date(r.created_at).toLocaleString("pt-BR"),
        Protocolo: formatTicketProtocol(r.ticket, r.ticket?.attendance_id),
        Empresa: r.ticket?.company?.name || "—",
        Contato: r.ticket?.contact_name || "—",
        Item: r.item_name,
        Quantidade: r.quantity,
        "Valor unitário": Number(r.unit_value).toFixed(2).replace(".", ","),
        "Valor total": Number(r.total_value).toFixed(2).replace(".", ","),
      })),
      `itens-perdidos-${dateFrom}-a-${dateTo}`,
    );
  };

  return (
    <div className="space-y-4" id="perdidos-report">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <ReportKpiCard
          title="Itens registrados"
          value={totals.totalLines}
          icon={PackageX}
        />
        <ReportKpiCard
          title="Quantidade total"
          value={totals.totalQty}
          icon={Hash}
        />
        <ReportKpiCard
          title="Valor total"
          value={formatBRL(totals.totalValue)}
          icon={DollarSign}
        />
      </div>

      <ChartFrame
        title="Resumo por item"
        data={byItem as any}
        filename={`itens-perdidos-${dateFrom}-a-${dateTo}`}
        actions={
          <>
            <Button size="sm" variant="outline" onClick={handleExportCSV}>
              <Download className="h-4 w-4 mr-1" /> CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => exportToPDF("perdidos-report", "itens-perdidos")}>
              <FileText className="h-4 w-4 mr-1" /> PDF
            </Button>
          </>
        }
      >
        {byItem.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">Sem dados no período.</p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={byItem}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value: any) => formatBRL(Number(value))} />
                <Bar dataKey="total" name="Valor total" fill="hsl(var(--chart-1))" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartFrame>


      <Card>
        <CardHeader>
          <CardTitle className="text-base">Detalhamento</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">Sem itens registrados no período.</p>
          ) : (
            <div className="space-y-2">
            <TableToolbar state={tabela} fileName={`itens-perdidos-detalhe-${dateFrom}-a-${dateTo}`} count={tabela.filteredRows.length} semColunas />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{th("data")}</TableHead>
                  <TableHead>{th("protocolo")}</TableHead>
                  <TableHead>{th("empresa")}</TableHead>
                  <TableHead>{th("item")}</TableHead>
                  <TableHead className="text-right">{th("qtd")}</TableHead>
                  <TableHead className="text-right">{th("unitario")}</TableHead>
                  <TableHead className="text-right">{th("total")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tabela.filteredRows.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="text-center text-sm text-muted-foreground py-6">Nenhum item com esses filtros.</TableCell></TableRow>
                )}
                {paginacao.linhas.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs">
                      {new Date(r.created_at).toLocaleString("pt-BR")}
                    </TableCell>
                    <TableCell className="text-xs font-mono">
                      {formatTicketProtocol(r.ticket, r.ticket?.attendance_id)}
                    </TableCell>
                    <TableCell className="text-xs">{r.ticket?.company?.name || "—"}</TableCell>
                    <TableCell className="text-xs">{r.item_name}</TableCell>
                    <TableCell className="text-xs text-right">{r.quantity}</TableCell>
                    <TableCell className="text-xs text-right">{formatBRL(r.unit_value)}</TableCell>
                    <TableCell className="text-xs text-right font-semibold">
                      {formatBRL(r.total_value)}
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
