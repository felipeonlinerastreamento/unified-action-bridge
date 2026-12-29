import { useMemo, useState } from "react";
import { ROBO_NOME, ROBO_USUARIO_ID } from "@/lib/robo-usuario";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { soOnline } from "@/lib/relatorio-online";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ReportKpiCard } from "./report-kpi-card";
import { ChartFrame } from "./chart-frame";
import { formatTicketProtocol } from "@/lib/protocol-format";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";
import {
  Loader2, Ticket as TicketIcon, CheckCircle2, Clock, RotateCcw, Users, Search,
} from "lucide-react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, ResponsiveContainer, Tooltip, Legend,
  PieChart, Pie, Cell, LineChart, Line,
} from "recharts";

interface Props {
  dateFrom: string;
  dateTo: string;
}

const COLORS = [
  "hsl(var(--primary))", "#22c55e", "#f59e0b", "#ef4444", "#6366f1",
  "#14b8a6", "#ec4899", "#8b5cf6", "#0ea5e9", "#84cc16",
];

const OPEN_STATUSES = ["aberto", "em_andamento", "reaberto"];

function hoursBetween(a?: string | null, b?: string | null) {
  if (!a || !b) return null;
  const diff = new Date(b).getTime() - new Date(a).getTime();
  if (!isFinite(diff) || diff < 0) return null;
  return diff / 3_600_000;
}

function fmtHours(h: number | null) {
  if (h === null || !isFinite(h)) return "—";
  if (h < 1) return `${Math.round(h * 60)}min`;
  if (h < 48) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

export function TicketsReportTab({ dateFrom, dateTo }: Props) {
  const [category, setCategory] = useState("todos");
  const [sector, setSector] = useState("todos");
  const [status, setStatus] = useState("todos");
  const [priority, setPriority] = useState("todos");
  const [operator, setOperator] = useState("todos");
  const [search, setSearch] = useState("");

  const { data: profiles = [] } = useQuery({
    queryKey: ["report-tickets-profiles"],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("user_id, name");
      if (error) throw error;
      return data || [];
    },
    staleTime: 5 * 60_000,
  });

  const nameOf = useMemo(() => {
    const m = new Map<string, string>();
    profiles.forEach((p: any) => m.set(p.user_id, p.name || p.user_id));
    m.set(ROBO_USUARIO_ID, ROBO_NOME); // atendimentos que o robô encerrou sozinho
    return (id?: string | null) => (id ? m.get(id) || "—" : "—");
  }, [profiles]);

  const { data: tickets = [], isLoading } = useQuery({
    queryKey: ["report-tickets", dateFrom, dateTo],
    queryFn: async () => {
      const fromIso = new Date(`${dateFrom}T00:00:00`).toISOString();
      const toIso = new Date(`${dateTo}T23:59:59`).toISOString();
      const { data, error } = await soOnline(supabase
        .from("service_tickets")
        .select("id, attendance_id, protocol_number, category, subcategory_name, sector, status, priority, contact_name, assigned_to, closed_by, opened_by, created_at, closed_at, reopened_at, companies:company_id(name)"), await buscarCanaisForaDaOnline())
        .or(`and(created_at.gte.${fromIso},created_at.lte.${toIso}),and(closed_at.gte.${fromIso},closed_at.lte.${toIso})`)
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return (data || []) as any[];
    },
  });

  const categories = useMemo(
    () => Array.from(new Set(tickets.map((t) => t.category).filter(Boolean))).sort() as string[],
    [tickets],
  );
  const sectors = useMemo(
    () => Array.from(new Set(tickets.map((t) => t.sector).filter(Boolean))).sort() as string[],
    [tickets],
  );
  const operators = useMemo(() => {
    const ids = new Set<string>();
    tickets.forEach((t) => { if (t.assigned_to) ids.add(t.assigned_to); if (t.closed_by) ids.add(t.closed_by); });
    return Array.from(ids).map((id) => ({ id, name: nameOf(id) })).sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  }, [tickets, nameOf]);

  const rows = useMemo(() => {
    const term = search.trim().toLowerCase();
    return tickets.filter((t) => {
      if (category !== "todos" && t.category !== category) return false;
      if (sector !== "todos" && t.sector !== sector) return false;
      if (priority !== "todos" && (t.priority || "media") !== priority) return false;
      if (status === "abertos" ? !OPEN_STATUSES.includes(t.status) : status !== "todos" && t.status !== status) return false;
      if (operator !== "todos" && t.assigned_to !== operator && t.closed_by !== operator) return false;
      if (term) {
        const hay = [
          formatTicketProtocol(t.protocol_number ?? t.attendance_id) || "",
          String(t.protocol_number ?? ""),
          t.contact_name, t.companies?.name, t.category, t.subcategory_name, t.sector,
        ].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [tickets, category, sector, status, priority, operator, search]);

  const kpis = useMemo(() => {
    const total = rows.length;
    const finished = rows.filter((t) => t.status === "finalizado");
    const open = rows.filter((t) => OPEN_STATUSES.includes(t.status));
    const reopened = rows.filter((t) => !!t.reopened_at || t.status === "reaberto");
    const durations = finished
      .map((t) => hoursBetween(t.created_at, t.closed_at))
      .filter((v): v is number => v !== null)
      .sort((a, b) => a - b);
    const avg = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;
    const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;
    const now = Date.now();
    const aging = open
      .map((t) => (now - new Date(t.created_at).getTime()) / 3_600_000)
      .sort((a, b) => b - a);
    return {
      total,
      finished: finished.length,
      open: open.length,
      reopened: reopened.length,
      resolutionRate: total ? (finished.length / total) * 100 : 0,
      reopenRate: total ? (reopened.length / total) * 100 : 0,
      avg, median,
      oldestOpen: aging[0] ?? null,
      avgAging: aging.length ? aging.reduce((a, b) => a + b, 0) / aging.length : null,
      over24h: open.filter((t) => (now - new Date(t.created_at).getTime()) / 3_600_000 > 24).length,
    };
  }, [rows]);

  const byCategory = useMemo(() => {
    const map = new Map<string, { name: string; total: number; finalizados: number; abertos: number; horas: number[] }>();
    for (const t of rows) {
      const key = t.category || "Sem categoria";
      const cur = map.get(key) || { name: key, total: 0, finalizados: 0, abertos: 0, horas: [] as number[] };
      cur.total++;
      if (t.status === "finalizado") {
        cur.finalizados++;
        const h = hoursBetween(t.created_at, t.closed_at);
        if (h !== null) cur.horas.push(h);
      }
      if (OPEN_STATUSES.includes(t.status)) cur.abertos++;
      map.set(key, cur);
    }
    return Array.from(map.values())
      .map((c) => ({
        ...c,
        tmr: c.horas.length ? c.horas.reduce((a, b) => a + b, 0) / c.horas.length : null,
      }))
      .sort((a, b) => b.total - a.total);
  }, [rows]);

  const bySubcategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of rows) {
      if (!t.subcategory_name) continue;
      map.set(t.subcategory_name, (map.get(t.subcategory_name) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total).slice(0, 12);
  }, [rows]);

  const bySector = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of rows) map.set(t.sector || "Sem setor", (map.get(t.sector || "Sem setor") || 0) + 1);
    return Array.from(map.entries()).map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
  }, [rows]);

  const byOperator = useMemo(() => {
    const map = new Map<string, { id: string; name: string; atribuidos: number; finalizados: number; abertos: number; horas: number[]; reaberturas: number }>();
    const ensure = (id: string) => {
      const cur = map.get(id) || { id, name: nameOf(id), atribuidos: 0, finalizados: 0, abertos: 0, horas: [] as number[], reaberturas: 0 };
      map.set(id, cur);
      return cur;
    };
    for (const t of rows) {
      if (t.assigned_to) {
        const a = ensure(t.assigned_to);
        a.atribuidos++;
        if (OPEN_STATUSES.includes(t.status)) a.abertos++;
        if (t.reopened_at) a.reaberturas++;
      }
      if (t.status === "finalizado" && t.closed_by) {
        const c = ensure(t.closed_by);
        c.finalizados++;
        const h = hoursBetween(t.created_at, t.closed_at);
        if (h !== null) c.horas.push(h);
      }
    }
    return Array.from(map.values())
      .map((o) => ({
        ...o,
        tmr: o.horas.length ? o.horas.reduce((a, b) => a + b, 0) / o.horas.length : null,
        taxa: o.atribuidos ? (o.finalizados / o.atribuidos) * 100 : null,
      }))
      .sort((a, b) => b.finalizados - a.finalizados);
  }, [rows, nameOf]);

  const byDay = useMemo(() => {
    const map = new Map<string, { day: string; criados: number; finalizados: number }>();
    const key = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const ensure = (d: string) => {
      const cur = map.get(d) || { day: d, criados: 0, finalizados: 0 };
      map.set(d, cur);
      return cur;
    };
    for (const t of rows) {
      ensure(key(t.created_at)).criados++;
      if (t.status === "finalizado" && t.closed_at) ensure(key(t.closed_at)).finalizados++;
    }
    return Array.from(map.values()).sort((a, b) => {
      const [da, ma, ya] = a.day.split("/").map(Number);
      const [db, mb, yb] = b.day.split("/").map(Number);
      return new Date(ya, ma - 1, da).getTime() - new Date(yb, mb - 1, db).getTime();
    });
  }, [rows]);

  const byCompany = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of rows) {
      const name = t.companies?.name || t.contact_name || "—";
      map.set(name, (map.get(name) || 0) + 1);
    }
    return Array.from(map.entries()).map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total).slice(0, 10);
  }, [rows]);

  const byPriority = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of rows) map.set(t.priority || "media", (map.get(t.priority || "media") || 0) + 1);
    return Array.from(map.entries()).map(([name, total]) => ({ name, total }));
  }, [rows]);

  // Filtros por coluna + páginas 50/100/Todos (antes do retorno de carregamento: hooks sempre chamados)
  type LinhaCat = (typeof byCategory)[number];
  const colunasCat = useMemo<TableColumn<LinhaCat>[]>(() => [
    { id: "categoria", label: "Categoria", value: (c) => c.name },
    { id: "total", label: "Total", value: (c) => c.total, kind: "number" },
    { id: "finalizados", label: "Finalizados", value: (c) => c.finalizados, kind: "number" },
    { id: "abertos", label: "Em aberto", value: (c) => c.abertos, kind: "number" },
    { id: "pct", label: "% do total", value: (c) => Number((kpis.total ? (c.total / kpis.total) * 100 : 0).toFixed(1)), kind: "number" },
    { id: "tmr", label: "TMR médio (h)", value: (c) => fmtHours(c.tmr), range: (c) => c.tmr, kind: "number" },
  ], [kpis.total]);
  const tabelaCat = useTableColumns("relatorios-chamados-categorias", colunasCat, byCategory);
  const paginacaoCat = usePagination(tabelaCat.filteredRows, { storageKey: "relatorios-chamados-categorias", resetKeys: [tabelaCat.filters, byCategory] });
  const thCat = (id: string) => <ColumnFilterHeader column={colunasCat.find((c) => c.id === id)!} state={tabelaCat} />;

  type LinhaOp = (typeof byOperator)[number];
  const colunasOp = useMemo<TableColumn<LinhaOp>[]>(() => [
    { id: "operador", label: "Operador", value: (o) => o.name },
    { id: "atribuidos", label: "Atribuídos", value: (o) => o.atribuidos, kind: "number" },
    { id: "finalizados", label: "Finalizados", value: (o) => o.finalizados, kind: "number" },
    { id: "abertos", label: "Em aberto", value: (o) => o.abertos, kind: "number" },
    { id: "taxa", label: "Taxa de resolução (%)", value: (o) => (o.taxa === null ? null : Number(o.taxa.toFixed(0))), kind: "number" },
    { id: "tmr", label: "TMR médio (h)", value: (o) => fmtHours(o.tmr), range: (o) => o.tmr, kind: "number" },
    { id: "reaberturas", label: "Reaberturas", value: (o) => o.reaberturas, kind: "number" },
  ], []);
  const tabelaOp = useTableColumns("relatorios-chamados-operadores", colunasOp, byOperator);
  const paginacaoOp = usePagination(tabelaOp.filteredRows, { storageKey: "relatorios-chamados-operadores", resetKeys: [tabelaOp.filters, byOperator] });
  const thOp = (id: string) => <ColumnFilterHeader column={colunasOp.find((c) => c.id === id)!} state={tabelaOp} />;

  type LinhaChamado = (typeof rows)[number];
  const duracaoHoras = (t: LinhaChamado) => (t.status === "finalizado"
    ? hoursBetween(t.created_at, t.closed_at)
    : (Date.now() - new Date(t.created_at).getTime()) / 3_600_000);
  const colunasDet = useMemo<TableColumn<LinhaChamado>[]>(() => [
    { id: "protocolo", label: "Protocolo", value: (t) => `#${formatTicketProtocol(t.protocol_number ?? t.attendance_id)}` },
    { id: "cliente", label: "Cliente", value: (t) => t.companies?.name || t.contact_name || null },
    { id: "categoria", label: "Categoria", value: (t) => t.category || null },
    { id: "setor", label: "Setor", value: (t) => t.sector || null },
    { id: "responsavel", label: "Responsável", value: (t) => nameOf(t.assigned_to) },
    { id: "status", label: "Status", value: (t) => t.status },
    {
      id: "abertura", label: "Abertura", kind: "date",
      value: (t) => new Date(t.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }),
      range: (t) => new Date(t.created_at).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }),
    },
    { id: "duracao", label: "Duração (h)", value: (t) => fmtHours(duracaoHoras(t)), range: (t) => duracaoHoras(t), kind: "number" },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [nameOf]);
  const tabelaDet = useTableColumns("relatorios-chamados-detalhe", colunasDet, rows);
  const paginacaoDet = usePagination(tabelaDet.filteredRows, { storageKey: "relatorios-chamados-detalhe", resetKeys: [tabelaDet.filters, rows] });
  const thDet = (id: string) => <ColumnFilterHeader column={colunasDet.find((c) => c.id === id)!} state={tabelaDet} />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-16 text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando chamados...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filtros */}
      <Card>
        <CardContent className="pt-4 flex flex-wrap items-end gap-3">
          <div>
            <Label className="text-xs">Categoria</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="w-[170px] h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas</SelectItem>
                {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Setor</Label>
            <Select value={sector} onValueChange={setSector}>
              <SelectTrigger className="w-[150px] h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {sectors.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Status</Label>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="w-[150px] h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="abertos">Em aberto</SelectItem>
                <SelectItem value="aberto">Aberto</SelectItem>
                <SelectItem value="em_andamento">Em andamento</SelectItem>
                <SelectItem value="reaberto">Reaberto</SelectItem>
                <SelectItem value="finalizado">Finalizado</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Prioridade</Label>
            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger className="w-[130px] h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas</SelectItem>
                <SelectItem value="baixa">Baixa</SelectItem>
                <SelectItem value="media">Média</SelectItem>
                <SelectItem value="alta">Alta</SelectItem>
                <SelectItem value="urgente">Urgente</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-xs">Operador</Label>
            <Select value={operator} onValueChange={setOperator}>
              <SelectTrigger className="w-[180px] h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                {operators.map((o) => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex-1 min-w-[180px]">
            <Label className="text-xs">Busca</Label>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Protocolo, cliente, categoria..."
                className="h-8 text-xs pl-7"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* KPIs */}
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <ReportKpiCard title="Chamados no período" value={kpis.total} icon={TicketIcon} subtitle={`${dateFrom} a ${dateTo}`} />
        <ReportKpiCard title="Finalizados" value={kpis.finished} icon={CheckCircle2} subtitle={`${kpis.resolutionRate.toFixed(1)}% de resolução`} />
        <ReportKpiCard title="Em aberto" value={kpis.open} icon={Clock} subtitle={`${kpis.over24h} há mais de 24h`} />
        <ReportKpiCard title="Reaberturas" value={kpis.reopened} icon={RotateCcw} subtitle={`${kpis.reopenRate.toFixed(1)}% do total`} />
        <ReportKpiCard title="TMR médio" value={fmtHours(kpis.avg)} icon={Clock} subtitle="Abertura → finalização" />
        <ReportKpiCard title="TMR mediano" value={fmtHours(kpis.median)} icon={Clock} subtitle="Menos sensível a outliers" />
        <ReportKpiCard title="Idade média do backlog" value={fmtHours(kpis.avgAging)} icon={Clock} subtitle="Chamados ainda abertos" />
        <ReportKpiCard title="Mais antigo em aberto" value={fmtHours(kpis.oldestOpen)} icon={Clock} subtitle="Maior tempo sem conclusão" />
      </div>

      {/* Categoria */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartFrame title="Chamados por categoria" data={byCategory.map((c) => ({ Categoria: c.name, Total: c.total, Finalizados: c.finalizados, Abertos: c.abertos, TMR: fmtHours(c.tmr) }))} filename="chamados-por-categoria">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={byCategory.slice(0, 12)} layout="vertical" margin={{ left: 24 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis type="number" tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend />
              <Bar dataKey="finalizados" name="Finalizados" stackId="a" fill="#22c55e" />
              <Bar dataKey="abertos" name="Em aberto" stackId="a" fill="#f59e0b" />
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>

        <ChartFrame title="Distribuição por prioridade" zoomable={false} data={byPriority.map((p) => ({ Prioridade: p.name, Total: p.total }))} filename="chamados-por-prioridade">
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie data={byPriority} dataKey="total" nameKey="name" outerRadius={100} label>
                {byPriority.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartFrame>
      </div>

      {/* Evolução */}
      <ChartFrame title="Evolução diária (criados x finalizados)" data={byDay} filename="chamados-evolucao">
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={byDay}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis dataKey="day" tick={{ fontSize: 11 }} />
            <YAxis tick={{ fontSize: 11 }} />
            <Tooltip />
            <Legend />
            <Line type="monotone" dataKey="criados" name="Criados" stroke="hsl(var(--primary))" strokeWidth={2} />
            <Line type="monotone" dataKey="finalizados" name="Finalizados" stroke="#22c55e" strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </ChartFrame>

      {/* Tabela categorias */}
      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Quantitativo por categoria</CardTitle></CardHeader>
        <CardContent className="p-0">
          <div className="px-4 pb-2"><TableToolbar state={tabelaCat} fileName={`chamados-por-categoria-${dateFrom}_${dateTo}`} semColunas count={tabelaCat.filteredRows.length} /></div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{thCat("categoria")}</TableHead>
                <TableHead className="text-right">{thCat("total")}</TableHead>
                <TableHead className="text-right">{thCat("finalizados")}</TableHead>
                <TableHead className="text-right">{thCat("abertos")}</TableHead>
                <TableHead className="text-right">{thCat("pct")}</TableHead>
                <TableHead className="text-right">{thCat("tmr")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginacaoCat.linhas.map((c) => (
                <TableRow key={c.name}>
                  <TableCell className="font-medium">{c.name}</TableCell>
                  <TableCell className="text-right">{c.total}</TableCell>
                  <TableCell className="text-right">{c.finalizados}</TableCell>
                  <TableCell className="text-right">{c.abertos}</TableCell>
                  <TableCell className="text-right">{kpis.total ? ((c.total / kpis.total) * 100).toFixed(1) : "0"}%</TableCell>
                  <TableCell className="text-right">{fmtHours(c.tmr)}</TableCell>
                </TableRow>
              ))}
              {tabelaCat.filteredRows.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground py-6">{byCategory.length === 0 ? "Sem dados no período" : "Nenhuma categoria com esses filtros"}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          <TablePagination state={paginacaoCat} />
        </CardContent>
      </Card>

      {/* Resolução por operador */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2"><Users className="h-4 w-4" /> Resolução por operador</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="px-4 pb-2"><TableToolbar state={tabelaOp} fileName={`chamados-por-operador-${dateFrom}_${dateTo}`} semColunas count={tabelaOp.filteredRows.length} /></div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{thOp("operador")}</TableHead>
                <TableHead className="text-right">{thOp("atribuidos")}</TableHead>
                <TableHead className="text-right">{thOp("finalizados")}</TableHead>
                <TableHead className="text-right">{thOp("abertos")}</TableHead>
                <TableHead className="text-right">{thOp("taxa")}</TableHead>
                <TableHead className="text-right">{thOp("tmr")}</TableHead>
                <TableHead className="text-right">{thOp("reaberturas")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginacaoOp.linhas.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium">{o.name}</TableCell>
                  <TableCell className="text-right">{o.atribuidos}</TableCell>
                  <TableCell className="text-right">{o.finalizados}</TableCell>
                  <TableCell className="text-right">{o.abertos}</TableCell>
                  <TableCell className="text-right">
                    {o.taxa === null ? "—" : (
                      <Badge variant={o.taxa >= 80 ? "default" : o.taxa >= 50 ? "secondary" : "destructive"}>
                        {o.taxa.toFixed(0)}%
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{fmtHours(o.tmr)}</TableCell>
                  <TableCell className="text-right">{o.reaberturas}</TableCell>
                </TableRow>
              ))}
              {tabelaOp.filteredRows.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-6">{byOperator.length === 0 ? "Sem dados no período" : "Nenhum operador com esses filtros"}</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          <TablePagination state={paginacaoOp} />
        </CardContent>
      </Card>

      {/* Setor / Subcategoria / Clientes */}
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartFrame title="Chamados por setor" data={bySector.map((s) => ({ Setor: s.name, Total: s.total }))} filename="chamados-por-setor">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={bySector}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-20} textAnchor="end" height={60} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip />
              <Bar dataKey="total" name="Chamados" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>

        <ChartFrame title="Top subcategorias" data={bySubcategory.map((s) => ({ Subcategoria: s.name, Total: s.total }))} filename="chamados-por-subcategoria">
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={bySubcategory} layout="vertical" margin={{ left: 24 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis type="number" tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Bar dataKey="total" name="Chamados" fill="#6366f1" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartFrame>
      </div>

      <ChartFrame title="Top 10 clientes por volume de chamados" data={byCompany.map((c) => ({ Cliente: c.name, Total: c.total }))} filename="chamados-por-cliente">
        <ResponsiveContainer width="100%" height={300}>
          <BarChart data={byCompany} layout="vertical" margin={{ left: 24 }}>
            <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
            <XAxis type="number" tick={{ fontSize: 11 }} />
            <YAxis type="category" dataKey="name" width={180} tick={{ fontSize: 10 }} />
            <Tooltip />
            <Bar dataKey="total" name="Chamados" fill="#14b8a6" radius={[0, 4, 4, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </ChartFrame>

      {/* Detalhamento */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Detalhamento ({rows.length} chamados)</CardTitle>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <div className="px-4 pb-2"><TableToolbar state={tabelaDet} fileName={`chamados-detalhe-${dateFrom}_${dateTo}`} semColunas count={tabelaDet.filteredRows.length} /></div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{thDet("protocolo")}</TableHead>
                <TableHead>{thDet("cliente")}</TableHead>
                <TableHead>{thDet("categoria")}</TableHead>
                <TableHead>{thDet("setor")}</TableHead>
                <TableHead>{thDet("responsavel")}</TableHead>
                <TableHead>{thDet("status")}</TableHead>
                <TableHead>{thDet("abertura")}</TableHead>
                <TableHead className="text-right">{thDet("duracao")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginacaoDet.linhas.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="font-mono text-xs">#{formatTicketProtocol(t.protocol_number ?? t.attendance_id)}</TableCell>
                  <TableCell className="text-xs">{t.companies?.name || t.contact_name || "—"}</TableCell>
                  <TableCell className="text-xs">{t.category || "—"}</TableCell>
                  <TableCell className="text-xs">{t.sector || "—"}</TableCell>
                  <TableCell className="text-xs">{nameOf(t.assigned_to)}</TableCell>
                  <TableCell className="text-xs">
                    <Badge variant={t.status === "finalizado" ? "default" : t.status === "reaberto" ? "destructive" : "secondary"}>
                      {t.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{new Date(t.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}</TableCell>
                  <TableCell className="text-xs text-right">
                    {t.status === "finalizado"
                      ? fmtHours(hoursBetween(t.created_at, t.closed_at))
                      : fmtHours((Date.now() - new Date(t.created_at).getTime()) / 3_600_000)}
                  </TableCell>
                </TableRow>
              ))}
              {tabelaDet.filteredRows.length === 0 && (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground py-6">Nenhum chamado encontrado</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
          <TablePagination state={paginacaoDet} />
        </CardContent>
      </Card>
    </div>
  );
}
