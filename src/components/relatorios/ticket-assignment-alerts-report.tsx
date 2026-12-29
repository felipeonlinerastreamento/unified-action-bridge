import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { BellRing } from "lucide-react";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

const db = supabase as any;
const LABEL: Record<string, string> = { created: "Novo Chamado Manual", reassigned: "Chamado Atribuído", email: "Entrada via E-mail" };

function fmtDur(ms: number) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}min ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}min`;
}

const msCiencia = (r: any) => (r.acknowledged_at ? new Date(r.acknowledged_at).getTime() - new Date(r.created_at).getTime() : null);
const diaLocal = (ts?: string | null) => (ts ? new Date(ts).toLocaleDateString("sv-SE") : null);

const COLUNAS: TableColumn<any>[] = [
  { id: "tipo", label: "Tipo", value: (r) => LABEL[r.event_type] || r.event_type },
  { id: "protocolo", label: "Protocolo", value: (r) => r.protocol },
  { id: "cliente", label: "Cliente", value: (r) => r.client_name },
  { id: "atendente", label: "Atendente", value: (r) => r.target_name },
  { id: "gerado", label: "Gerado por", value: (r) => r.triggered_by_name },
  { id: "disparo", label: "Disparo", value: (r) => new Date(r.created_at).toLocaleString("pt-BR"), kind: "date", range: (r) => diaLocal(r.created_at) },
  { id: "ok", label: "OK", value: (r) => (r.acknowledged_at ? new Date(r.acknowledged_at).toLocaleString("pt-BR") : "Pendente"), kind: "date", range: (r) => diaLocal(r.acknowledged_at) },
  { id: "tempo", label: "Tempo de ciência", value: (r) => { const ms = msCiencia(r); return ms !== null ? fmtDur(ms) : ""; }, kind: "number", range: (r) => { const ms = msCiencia(r); return ms !== null ? Math.round(ms / 1000) : null; } },
];

export function TicketAssignmentAlertsReport({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const [type, setType] = useState("all");
  const { data = [] } = useQuery({
    queryKey: ["ticket-assignment-alerts-report", dateFrom, dateTo],
    queryFn: async () => {
      const from = new Date(`${dateFrom}T00:00:00`).toISOString();
      const to = new Date(`${dateTo}T23:59:59`).toISOString();
      const { data: todos } = await db.from("ticket_assignment_alerts").select("*")
        .gte("created_at", from).lte("created_at", to).order("created_at", { ascending: false }).limit(500);
      // Alerta de chamado que entrou pelo número de outra empresa (Seu Instalador) fica fora.
      const canais = await buscarCanaisForaDaOnline();
      const { data: deOutra, error } = canais.length
        ? await db.from("service_tickets").select("id").in("channel_id", canais).limit(5000) : { data: [], error: null };
      if (error) throw error;
      const fora = new Set((deOutra || []).map((t: any) => t.id));
      const rows = (todos || []).filter((r: any) => !fora.has(r.ticket_id));
      const ids = [...new Set(rows.map((r: any) => r.target_user_id))];
      const { data: profs } = ids.length
        ? await db.from("profiles").select("user_id,name").in("user_id", ids) : { data: [] };
      const names = new Map((profs || []).map((p: any) => [p.user_id, p.name]));
      return rows.map((r: any) => ({ ...r, target_name: names.get(r.target_user_id) || "—" }));
    },
  });
  const rows = type === "all" ? data : data.filter((r: any) => r.event_type === type);
  const tabela = useTableColumns<any>("relatorio-alertas-atribuicao", COLUNAS, rows);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "relatorio-alertas-atribuicao", resetKeys: [tabela.filters, type, dateFrom, dateTo] });
  const th = (id: string) => <ColumnFilterHeader column={COLUNAS.find((c) => c.id === id)!} state={tabela} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base flex items-center gap-2"><BellRing className="h-4 w-4" /> Alertas de atribuição de chamados</CardTitle>
        <Select value={type} onValueChange={setType}>
          <SelectTrigger className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos os tipos</SelectItem>
            {Object.entries(LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="overflow-auto space-y-2">
        <TableToolbar state={tabela} fileName="alertas-atribuicao-chamados" count={tabela.filteredRows.length} semColunas />
        <Table>
          <TableHeader><TableRow>
            <TableHead>{th("tipo")}</TableHead><TableHead>{th("protocolo")}</TableHead><TableHead>{th("cliente")}</TableHead>
            <TableHead>{th("atendente")}</TableHead><TableHead>{th("gerado")}</TableHead><TableHead>{th("disparo")}</TableHead>
            <TableHead>{th("ok")}</TableHead><TableHead>{th("tempo")}</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">Nenhum alerta no período</TableCell></TableRow>}
            {paginacao.linhas.map((r: any) => (
              <TableRow key={r.id}>
                <TableCell><Badge variant="secondary">{LABEL[r.event_type] || r.event_type}</Badge></TableCell>
                <TableCell>{r.protocol}</TableCell>
                <TableCell>{r.client_name || "—"}</TableCell>
                <TableCell>{r.target_name}</TableCell>
                <TableCell>{r.triggered_by_name || "—"}</TableCell>
                <TableCell>{new Date(r.created_at).toLocaleString("pt-BR")}</TableCell>
                <TableCell>{r.acknowledged_at ? new Date(r.acknowledged_at).toLocaleString("pt-BR") : <Badge variant="destructive">Pendente</Badge>}</TableCell>
                <TableCell>{r.acknowledged_at ? fmtDur(new Date(r.acknowledged_at).getTime() - new Date(r.created_at).getTime()) : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination state={paginacao} />
      </CardContent>
    </Card>
  );
}
