import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { supabase } from "@/integrations/supabase/client";
import { soOnline } from "@/lib/relatorio-online";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";
import { TicketAssignmentAlertsReport } from "@/components/relatorios/ticket-assignment-alerts-report";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ReportFilters } from "@/components/relatorios/report-filters";
import { ReportKpiCard } from "@/components/relatorios/report-kpi-card";
import { exportToCSV, exportToPDF, exportToXLSX } from "@/components/relatorios/export-utils";
import { ChartFrame } from "@/components/relatorios/chart-frame";

import {
  ChartContainer, ChartTooltip, ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, PieChart, Pie, Cell,
  LineChart, Line, AreaChart, Area, ResponsiveContainer,
} from "recharts";
import {
  MessageSquare, Clock, Users, Building2, Package, TrendingUp,
  Loader2, Sparkles, BarChart3, PieChart as PieChartIcon, Activity, Bell, Trophy, PackageX, AlertTriangle, Wrench,
  ServerCog, Satellite,
} from "lucide-react";
import { OperatorPerformanceTab } from "@/components/relatorios/operator-performance-tab";
import { RemindersTab } from "@/components/relatorios/reminders-tab";
import { InactivityAlertsTab } from "@/components/relatorios/inactivity-alerts-tab";
import { CsatReportTab } from "@/components/relatorios/csat-report-tab";
import { MessageTriggersTab } from "@/components/relatorios/message-triggers-tab";
import { PerdidosReportTab } from "@/components/relatorios/perdidos-tab";
import { ErrorsReportTab } from "@/components/relatorios/errors-report-tab";
import { PurchaseReportTab } from "@/components/relatorios/purchase-report-tab";
import { JourneyIdleTab } from "@/components/relatorios/journey-idle-tab";
import { CustosSistemaTab } from "@/components/relatorios/custos-sistema-tab";
import { UsoOnline360Tab } from "@/components/relatorios/uso-online360-tab";
import { useFinanceAccess } from "@/components/financeiro/use-fin";
import { PresenceSessionsTab } from "@/components/relatorios/presence-sessions-tab";
import { AiSummaryTab } from "@/components/relatorios/ai-summary-tab";
import { TicketsReportTab } from "@/components/relatorios/tickets-report-tab";
import { ServicesReportTab } from "@/components/relatorios/services-report-tab";
import { CustomerRetentionTab } from "@/components/relatorios/customer-retention-tab";
import { SystemHealthTab } from "@/components/relatorios/system-health-tab";
import { RastreamentoTab } from "@/components/relatorios/rastreamento-tab";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

/** Data local (aaaa-mm-dd) de um instante, para o filtro de/até das colunas. */
const diaLocal = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("sv-SE") : null);

export const Route = createFileRoute("/relatorios")({
  component: RelatoriosPage,
});

const COLORS = [
  "hsl(var(--chart-1))", "hsl(var(--chart-2))", "hsl(var(--chart-3))",
  "hsl(var(--chart-4))", "hsl(var(--chart-5))",
  "#6366f1", "#ec4899", "#14b8a6", "#f59e0b", "#8b5cf6",
];

function getDefaultDates() {
  const now = new Date();
  const from = new Date(now);
  from.setDate(from.getDate() - 30);
  return {
    from: from.toISOString().slice(0, 10),
    to: now.toISOString().slice(0, 10),
  };
}

function RelatoriosPage() {
  const { isAuthenticated, isLoading: authLoading, hasRole } = useAuth();
  const canSeeErrors = hasRole("admin") || hasRole("gestor");
  const defaults = getDefaultDates();
  const [dateFrom, setDateFrom] = useState(defaults.from);
  const [dateTo, setDateTo] = useState(defaults.to);
  const [period, setPeriod] = useState("30d");
  const [activeTab, setActiveTab] = useState("resumo");
  const { canAccess: podeVerCustos } = useFinanceAccess();
  // Link de notificação (ex.: /relatorios?tab=custos) abre direto na aba.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab) setActiveTab(tab);
  }, []);
  const [plateFilter, setPlateFilter] = useState("");
  const [protocolFilter, setProtocolFilter] = useState("");
  const [operatorFilter, setOperatorFilter] = useState("");

  // Operators list (profiles)
  const { data: operators = [] } = useQuery({
    queryKey: ["report-operators"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, name")
        .order("name", { ascending: true });
      if (error) throw error;
      return (data || []).map((p: any) => ({ id: p.user_id, name: p.name || "Sem nome" }));
    },
  });

  // Fetch tickets
  const { data: rawTickets = [], isLoading: ticketsLoading } = useQuery({
    queryKey: ["report-tickets", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await soOnline(supabase
        .from("service_tickets")
        .select("*, channels(name, platform), companies(name)"), await buscarCanaisForaDaOnline())
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  // Apply plate / protocol / operator filters
  const tickets = useMemo(() => {
    const p = plateFilter.trim().toUpperCase();
    const proto = protocolFilter.trim().toLowerCase();
    const op = operatorFilter.trim();
    return (rawTickets as any[]).filter((t) => {
      if (p && !(t.plate || "").toUpperCase().includes(p)) return false;
      if (proto && !(t.attendance_id || "").toLowerCase().includes(proto)) return false;
      if (op && t.assigned_to !== op) return false;
      return true;
    });
  }, [rawTickets, plateFilter, protocolFilter, operatorFilter]);

  // Fetch inventory
  const { data: inventoryItems = [] } = useQuery({
    queryKey: ["report-inventory"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_items")
        .select("*, inventory_categories(name)");
      if (error) throw error;
      return data || [];
    },
  });

  const { data: inventoryMovements = [] } = useQuery({
    queryKey: ["report-movements", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventory_movements")
        .select("*, inventory_items(name, inventory_categories(name))")
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
  });

  // Fetch flow instances
  const { data: flowInstances = [] } = useQuery({
    queryKey: ["report-flow-instances", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("attendance_flow_instances")
        .select("*, service_flows(name)")
        .gte("started_at", `${dateFrom}T00:00:00`)
        .lte("started_at", `${dateTo}T23:59:59`);
      if (error) throw error;
      return data || [];
    },
  });

  // Fetch contacts
  const { data: contacts = [] } = useQuery({
    queryKey: ["report-contacts", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("crm_contacts")
        .select("*, crm_categories(name), companies(name)")
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`);
      if (error) throw error;
      return data || [];
    },
  });

  // Fetch companies
  const { data: companies = [] } = useQuery({
    queryKey: ["report-companies"],
    queryFn: async () => {
      const { data, error } = await supabase.from("companies").select("*");
      if (error) throw error;
      return data || [];
    },
  });

  // ============ COMPUTED DATA ============

  // Atendimentos por período (daily)
  const ticketsByDay = useMemo(() => {
    const map: Record<string, { date: string; aberto: number; em_andamento: number; finalizado: number }> = {};
    tickets.forEach((t: any) => {
      const day = t.created_at?.slice(0, 10) || "";
      if (!map[day]) map[day] = { date: day, aberto: 0, em_andamento: 0, finalizado: 0 };
      const s = t.status as string;
      if (s === "aberto") map[day].aberto++;
      else if (s === "em_andamento") map[day].em_andamento++;
      else if (s === "finalizado") map[day].finalizado++;
    });
    return Object.values(map).sort((a, b) => a.date.localeCompare(b.date));
  }, [tickets]);

  // Atendimentos por status
  const ticketsByStatus = useMemo(() => {
    const map: Record<string, number> = {};
    tickets.forEach((t: any) => { map[t.status] = (map[t.status] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({ name: statusLabel(name), value }));
  }, [tickets]);

  // Volume por canal
  const ticketsByChannel = useMemo(() => {
    const map: Record<string, number> = {};
    tickets.forEach((t: any) => {
      const ch = (t.channels as any)?.name || "Sem canal";
      map[ch] = (map[ch] || 0) + 1;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [tickets]);

  // Volume por empresa
  const ticketsByCompany = useMemo(() => {
    const map: Record<string, number> = {};
    tickets.forEach((t: any) => {
      const c = (t.companies as any)?.name || "Sem empresa";
      map[c] = (map[c] || 0) + 1;
    });
    return Object.entries(map)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 15);
  }, [tickets]);

  // Horários de pico
  const ticketsByHour = useMemo(() => {
    const hours = Array.from({ length: 24 }, (_, i) => ({ hour: `${i.toString().padStart(2, "0")}:00`, count: 0 }));
    tickets.forEach((t: any) => {
      const h = new Date(t.created_at).getHours();
      hours[h].count++;
    });
    return hours;
  }, [tickets]);

  // Inventory by status
  const inventoryByStatus = useMemo(() => {
    const map: Record<string, number> = {};
    inventoryItems.forEach((i: any) => { map[i.status] = (map[i.status] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({
      name: name === "disponivel" ? "Disponível" : "Vinculado", value,
    }));
  }, [inventoryItems]);

  // Inventory by category
  const inventoryByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    inventoryItems.forEach((i: any) => {
      const cat = (i.inventory_categories as any)?.name || "Sem categoria";
      map[cat] = (map[cat] || 0) + 1;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [inventoryItems]);

  // Movements by day
  const movementsByDay = useMemo(() => {
    const map: Record<string, { date: string; entrada: number; saida: number }> = {};
    inventoryMovements.forEach((m: any) => {
      const day = m.created_at?.slice(0, 10) || "";
      if (!map[day]) map[day] = { date: day, entrada: 0, saida: 0 };
      if (m.type === "entrada") map[day].entrada += m.quantity;
      else map[day].saida += m.quantity;
    });
    return Object.values(map).sort((a, b) => a.date.localeCompare(b.date));
  }, [inventoryMovements]);

  // Flows by status
  const flowsByStatus = useMemo(() => {
    const map: Record<string, number> = {};
    flowInstances.forEach((f: any) => { map[f.status] = (map[f.status] || 0) + 1; });
    return Object.entries(map).map(([name, value]) => ({
      name: name === "em_andamento" ? "Em andamento" : name === "pausado" ? "Pausado" : "Finalizado",
      value,
    }));
  }, [flowInstances]);

  // Flows by type
  const flowsByType = useMemo(() => {
    const map: Record<string, number> = {};
    flowInstances.forEach((f: any) => {
      const n = (f.service_flows as any)?.name || "Sem fluxo";
      map[n] = (map[n] || 0) + 1;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [flowInstances]);

  // Contacts by category
  const contactsByCategory = useMemo(() => {
    const map: Record<string, number> = {};
    contacts.forEach((c: any) => {
      const cat = (c.crm_categories as any)?.name || "Sem categoria";
      map[cat] = (map[cat] || 0) + 1;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [contacts]);

  const contactsByCompany = useMemo(() => {
    const map: Record<string, number> = {};
    contacts.forEach((c: any) => {
      const co = (c.companies as any)?.name || "Sem empresa";
      map[co] = (map[co] || 0) + 1;
    });
    return Object.entries(map)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [contacts]);



  const handleExport = (format: "csv" | "xlsx" | "pdf") => {
    if (format === "pdf") {
      exportToPDF("report-content", `relatorio-${activeTab}`);
      return;
    }
    let data: Record<string, unknown>[] = [];
    if (activeTab === "atendimentos") {
      data = tickets.map((t: any) => ({
        ID: t.attendance_id, Status: t.status, Empresa: (t.companies as any)?.name || "",
        Canal: (t.channels as any)?.name || "", Contato: t.contact_name || "",
        Telefone: t.contact_phone || "", Placa: t.plate || "",
        Criado: t.created_at, Fechado: t.closed_at || "",
      }));
    } else if (activeTab === "estoque") {
      data = inventoryItems.map((i: any) => ({
        Nome: i.name, Modelo: i.model || "", Serial: i.serial_number || "",
        Status: i.status, Categoria: (i.inventory_categories as any)?.name || "",
        Vinculado: i.linked_to || "",
      }));
    } else if (activeTab === "contatos") {
      data = contacts.map((c: any) => ({
        Nome: c.name, Telefone: c.phone, Email: c.email || "",
        Empresa: (c.companies as any)?.name || "", Categoria: (c.crm_categories as any)?.name || "",
      }));
    } else if (activeTab === "horarios") {
      data = ticketsByHour.map((h: any) => ({ Hora: h.hour, Atendimentos: h.count }));
    } else if (activeTab === "fluxos") {
      data = flowInstances.map((f: any) => ({
        ID: f.id, Status: f.status, Tipo: (f.service_flows as any)?.name || f.flow_id || "",
        Criado: f.created_at, Atualizado: f.updated_at || "",
      }));
    }
    if (!data.length) {
      // fallback: exporta os dados dos gráficos visíveis
      data = ticketsByDay as any;
    }
    if (format === "xlsx") { exportToXLSX(data, `relatorio-${activeTab}`); return; }
    exportToCSV(data, `relatorio-${activeTab}`);
  };


  // ============ Filtros por coluna + páginas 50/100/Todos (hooks antes do retorno antecipado) ============
  const colunasTickets = useMemo<TableColumn<any>[]>(() => [
    { id: "id", label: "ID", value: (t) => t.attendance_id?.slice(0, 8) ?? null },
    { id: "contato", label: "Contato", value: (t) => t.contact_name || null },
    { id: "empresa", label: "Empresa", value: (t) => t.companies?.name || null },
    { id: "canal", label: "Canal", value: (t) => t.channels?.name || null },
    { id: "placa", label: "Placa", value: (t) => t.plate || null },
    { id: "status", label: "Status", value: (t) => statusLabel(t.status) },
    { id: "data", label: "Data", value: (t) => new Date(t.created_at).toLocaleDateString("pt-BR"), range: (t) => diaLocal(t.created_at), kind: "date" },
  ], []);
  const tabelaTickets = useTableColumns("relatorios-atendimentos-detalhe", colunasTickets, tickets as any[]);
  const paginacaoTickets = usePagination(tabelaTickets.filteredRows, { storageKey: "relatorios-atendimentos-detalhe", resetKeys: [tabelaTickets.filters, tickets] });
  const thTickets = (id: string) => <ColumnFilterHeader column={colunasTickets.find((c) => c.id === id)!} state={tabelaTickets} />;

  const colunasMov = useMemo<TableColumn<any>[]>(() => [
    { id: "item", label: "Item", value: (m) => m.inventory_items?.name || null },
    { id: "tipo", label: "Tipo", value: (m) => (m.type === "entrada" ? "Entrada" : "Saída") },
    { id: "qtd", label: "Qtd", value: (m) => m.quantity, kind: "number" },
    { id: "data", label: "Data", value: (m) => new Date(m.created_at).toLocaleDateString("pt-BR"), range: (m) => diaLocal(m.created_at), kind: "date" },
    { id: "obs", label: "Obs", value: (m) => m.notes || null },
  ], []);
  const tabelaMov = useTableColumns("relatorios-movimentacoes-detalhe", colunasMov, inventoryMovements as any[]);
  const paginacaoMov = usePagination(tabelaMov.filteredRows, { storageKey: "relatorios-movimentacoes-detalhe", resetKeys: [tabelaMov.filters, dateFrom, dateTo] });
  const thMov = (id: string) => <ColumnFilterHeader column={colunasMov.find((c) => c.id === id)!} state={tabelaMov} />;

  const colunasContatos = useMemo<TableColumn<any>[]>(() => [
    { id: "nome", label: "Nome", value: (c) => c.name || null },
    { id: "telefone", label: "Telefone", value: (c) => c.phone || null },
    { id: "email", label: "E-mail", value: (c) => c.email || null },
    { id: "empresa", label: "Empresa", value: (c) => c.companies?.name || null },
    { id: "categoria", label: "Categoria", value: (c) => c.crm_categories?.name || null },
    { id: "data", label: "Data", value: (c) => new Date(c.created_at).toLocaleDateString("pt-BR"), range: (c) => diaLocal(c.created_at), kind: "date" },
  ], []);
  const tabelaContatos = useTableColumns("relatorios-contatos-lista", colunasContatos, contacts as any[]);
  const paginacaoContatos = usePagination(tabelaContatos.filteredRows, { storageKey: "relatorios-contatos-lista", resetKeys: [tabelaContatos.filters, dateFrom, dateTo] });
  const thContatos = (id: string) => <ColumnFilterHeader column={colunasContatos.find((c) => c.id === id)!} state={tabelaContatos} />;

  if (authLoading || !isAuthenticated) return null;

  const isLoading = ticketsLoading;

  const chartConfigBar: ChartConfig = {
    aberto: { label: "Aberto", color: "hsl(var(--chart-1))" },
    em_andamento: { label: "Em andamento", color: "hsl(var(--chart-2))" },
    finalizado: { label: "Finalizado", color: "hsl(var(--chart-3))" },
  };

  const chartConfigMovements: ChartConfig = {
    entrada: { label: "Entrada", color: "hsl(var(--chart-1))" },
    saida: { label: "Saída", color: "hsl(var(--chart-4))" },
  };

  return (
    <AppLayout>
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <BarChart3 className="h-6 w-6" /> Relatórios
          </h1>
          <p className="text-sm text-muted-foreground">Dashboards, gráficos e exportação de dados gerenciais. Atendimento conta só a Online; o número do Seu Instalador fica fora.</p>
        </div>

        <ReportFilters
          dateFrom={dateFrom} dateTo={dateTo}
          onDateFromChange={setDateFrom} onDateToChange={setDateTo}
          period={period} onPeriodChange={setPeriod}
          onExport={handleExport}
          plate={plateFilter}
          onPlateChange={setPlateFilter}
          protocol={protocolFilter}
          onProtocolChange={setProtocolFilter}
          operatorId={operatorFilter}
          onOperatorChange={setOperatorFilter}
          operators={operators}
        />

        <div id="report-content">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="flex flex-wrap h-auto w-full">
              <TabsTrigger value="resumo" className="gap-1 text-xs">
                <Sparkles className="h-3.5 w-3.5" /> Resumo IA
              </TabsTrigger>
              <TabsTrigger value="gatilhos" className="gap-1 text-xs">
                <Bell className="h-3.5 w-3.5" /> Gatilhos
              </TabsTrigger>
              <TabsTrigger value="chamados" className="gap-1 text-xs">
                <MessageSquare className="h-3.5 w-3.5" /> Chamados
              </TabsTrigger>
              <TabsTrigger value="servicos" className="gap-1 text-xs">
                <Wrench className="h-3.5 w-3.5" /> Serviços Técnicos
              </TabsTrigger>
              <TabsTrigger value="rastreamento" className="gap-1 text-xs">
                <Satellite className="h-3.5 w-3.5" /> Rastreamento
              </TabsTrigger>
              <TabsTrigger value="retencao" className="gap-1 text-xs">
                <Users className="h-3.5 w-3.5" /> Retenção de Clientes
              </TabsTrigger>
              <TabsTrigger value="desempenho" className="gap-1 text-xs">
                <Trophy className="h-3.5 w-3.5" /> Desempenho
              </TabsTrigger>
              <TabsTrigger value="jornada" className="gap-1 text-xs">
                <Clock className="h-3.5 w-3.5" /> Jornada & Ociosidade
              </TabsTrigger>
              <TabsTrigger value="sessoes" className="gap-1 text-xs">
                <Clock className="h-3.5 w-3.5" /> Online / Offline
              </TabsTrigger>
              <TabsTrigger value="contatos" className="gap-1 text-xs">
                <Users className="h-3.5 w-3.5" /> CRM / Contatos
              </TabsTrigger>
              <TabsTrigger value="notificacoes" className="gap-1 text-xs">
                <Bell className="h-3.5 w-3.5" /> Notificações
              </TabsTrigger>
              <TabsTrigger value="lembretes" className="gap-1 text-xs">
                <Bell className="h-3.5 w-3.5" /> Lembretes
              </TabsTrigger>
              <TabsTrigger value="inatividade" className="gap-1 text-xs">
                <Bell className="h-3.5 w-3.5" /> Inatividade
              </TabsTrigger>
              <TabsTrigger value="csat" className="gap-1 text-xs">
                <Trophy className="h-3.5 w-3.5" /> CSAT
              </TabsTrigger>
              <TabsTrigger value="perdidos" className="gap-1 text-xs">
                <PackageX className="h-3.5 w-3.5" /> Perdidos
              </TabsTrigger>
              <TabsTrigger value="compras" className="gap-1 text-xs">
                <Package className="h-3.5 w-3.5" /> Compras
              </TabsTrigger>
              {canSeeErrors && (
                <TabsTrigger value="erros" className="gap-1 text-xs">
                  <AlertTriangle className="h-3.5 w-3.5" /> Erros & Valores
                </TabsTrigger>
              )}
              {podeVerCustos && (
                <TabsTrigger value="custos" className="gap-1 text-xs">
                  <TrendingUp className="h-3.5 w-3.5" /> Custos do sistema
                </TabsTrigger>
              )}
              {podeVerCustos && (
                <TabsTrigger value="uso-online360" className="gap-1 text-xs">
                  <TrendingUp className="h-3.5 w-3.5" /> Uso do Online 360
                </TabsTrigger>
              )}
              {canSeeErrors && (
                <TabsTrigger value="sistema" className="gap-1 text-xs">
                  <ServerCog className="h-3.5 w-3.5" /> Sistema
                </TabsTrigger>
              )}
            </TabsList>

            {/* ========== JORNADA & OCIOSIDADE ========== */}
            <TabsContent value="jornada" className="space-y-4">
              <JourneyIdleTab dateFrom={dateFrom} dateTo={dateTo} operatorFilter={operatorFilter} />
            </TabsContent>

            {/* ========== SESSÕES ONLINE / OFFLINE ========== */}
            <TabsContent value="sessoes" className="space-y-4">
              <PresenceSessionsTab dateFrom={dateFrom} dateTo={dateTo} operatorFilter={operatorFilter} />
            </TabsContent>


            {/* ========== DESEMPENHO ========== */}
            <TabsContent value="desempenho" className="space-y-4">
              <OperatorPerformanceTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            {/* ========== CHAMADOS ========== */}
            <TabsContent value="chamados" className="space-y-4">
              <TicketsReportTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            {/* ========== SERVIÇOS TÉCNICOS ========== */}
            <TabsContent value="servicos" className="space-y-4">
              <ServicesReportTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            {/* ========== RASTREAMENTO (Systemsat / YUV) ========== */}
            <TabsContent value="rastreamento" className="space-y-4">
              <RastreamentoTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            {/* ========== RETENÇÃO DE CLIENTES ========== */}
            <TabsContent value="retencao" className="space-y-4">
              <CustomerRetentionTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            {/* ========== ATENDIMENTOS ========== */}
            <TabsContent value="atendimentos" className="space-y-4">
              {isLoading ? <LoadingState /> : (
                <>
                  {plateFilter && (
                    <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs flex items-center justify-between">
                      <span>
                        Filtrando por placa: <strong className="font-mono">{plateFilter.toUpperCase()}</strong> — {tickets.length} atendimento(s) encontrado(s)
                      </span>
                      <button
                        onClick={() => setPlateFilter("")}
                        className="text-primary hover:underline"
                      >Limpar filtro</button>
                    </div>
                  )}
                  <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                    <ReportKpiCard title="Total de Atendimentos" value={tickets.length} icon={MessageSquare} subtitle={`${dateFrom} a ${dateTo}`} />
                    <ReportKpiCard title="Abertos" value={tickets.filter((t: any) => t.status === "aberto").length} icon={Clock} trend={0} trendLabel="no período" />
                    <ReportKpiCard title="Em Andamento" value={tickets.filter((t: any) => t.status === "em_andamento").length} icon={Activity} />
                    <ReportKpiCard title="Finalizados" value={tickets.filter((t: any) => t.status === "finalizado").length} icon={TrendingUp} />
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    <ChartFrame title="Atendimentos por Dia" data={ticketsByDay as any} filename="atendimentos-por-dia">
                      {ticketsByDay.length > 0 ? (
                        <ChartContainer config={chartConfigBar} className="h-[280px] w-full">
                          <BarChart data={ticketsByDay}>
                            <CartesianGrid strokeDasharray="3 3" />
                            <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} />
                            <ChartTooltip content={<ChartTooltipContent />} />

                            <Bar dataKey="aberto" fill="var(--color-aberto)" radius={[2, 2, 0, 0]} />
                            <Bar dataKey="em_andamento" fill="var(--color-em_andamento)" radius={[2, 2, 0, 0]} />
                            <Bar dataKey="finalizado" fill="var(--color-finalizado)" radius={[2, 2, 0, 0]} />
                          </BarChart>
                        </ChartContainer>
                      ) : <EmptyChart />}
                    </ChartFrame>

                    <ChartFrame title="Distribuição por Status" data={ticketsByStatus as any} filename="distribuicao-status" zoomable={false}>
                      {ticketsByStatus.length > 0 ? (
                        <ChartContainer config={{}} className="h-[280px] w-full">
                          <PieChart>
                            <Pie data={ticketsByStatus} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label={({ name, percent }: any) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}>
                              {ticketsByStatus.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                            </Pie>
                            <ChartTooltip content={<ChartTooltipContent />} />
                          </PieChart>
                        </ChartContainer>
                      ) : <EmptyChart />}
                    </ChartFrame>

                    <ChartFrame title="Volume por Canal" data={ticketsByChannel as any} filename="volume-por-canal" zoomable={false}>
                      {ticketsByChannel.length > 0 ? (
                        <ChartContainer config={{}} className="h-[280px] w-full">
                          <PieChart>
                            <Pie data={ticketsByChannel} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={100} label>
                              {ticketsByChannel.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                            </Pie>
                            <ChartTooltip content={<ChartTooltipContent />} />
                          </PieChart>
                        </ChartContainer>
                      ) : <EmptyChart />}
                    </ChartFrame>

                    <ChartFrame title="Top Empresas por Volume" data={ticketsByCompany as any} filename="top-empresas">
                      {ticketsByCompany.length > 0 ? (
                        <ChartContainer config={{ value: { label: "Atendimentos", color: "hsl(var(--chart-1))" } }} className="h-[280px] w-full">
                          <BarChart data={ticketsByCompany} layout="vertical">
                            <CartesianGrid strokeDasharray="3 3" />
                            <XAxis type="number" tick={{ fontSize: 10 }} />
                            <YAxis type="category" dataKey="name" tick={{ fontSize: 9 }} width={120} />
                            <ChartTooltip content={<ChartTooltipContent />} />
                            <Bar dataKey="value" fill="hsl(var(--chart-2))" radius={[0, 4, 4, 0]} />
                          </BarChart>
                        </ChartContainer>
                      ) : <EmptyChart />}
                    </ChartFrame>

                  </div>

                  {/* Tabela detalhada */}
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">Detalhamento de Atendimentos</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <TableToolbar state={tabelaTickets} fileName={`atendimentos-${dateFrom}_${dateTo}`} semColunas count={tabelaTickets.filteredRows.length} />
                      <div className="max-h-[400px] overflow-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="text-xs">{thTickets("id")}</TableHead>
                              <TableHead className="text-xs">{thTickets("contato")}</TableHead>
                              <TableHead className="text-xs">{thTickets("empresa")}</TableHead>
                              <TableHead className="text-xs">{thTickets("canal")}</TableHead>
                              <TableHead className="text-xs">{thTickets("placa")}</TableHead>
                              <TableHead className="text-xs">{thTickets("status")}</TableHead>
                              <TableHead className="text-xs">{thTickets("data")}</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {tabelaTickets.filteredRows.length === 0 && (
                              <TableRow><TableCell colSpan={7} className="text-center text-xs text-muted-foreground py-6">Nenhum atendimento com esses filtros.</TableCell></TableRow>
                            )}
                            {paginacaoTickets.linhas.map((t: any) => (
                              <TableRow key={t.id}>
                                <TableCell className="text-xs font-mono">{t.attendance_id?.slice(0, 8)}</TableCell>
                                <TableCell className="text-xs">{t.contact_name || "—"}</TableCell>
                                <TableCell className="text-xs">{(t.companies as any)?.name || "—"}</TableCell>
                                <TableCell className="text-xs">{(t.channels as any)?.name || "—"}</TableCell>
                                <TableCell className="text-xs font-mono">{t.plate || "—"}</TableCell>
                                <TableCell>
                                  <Badge variant={t.status === "finalizado" ? "default" : "secondary"} className="text-[10px]">
                                    {statusLabel(t.status)}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-xs">{new Date(t.created_at).toLocaleDateString("pt-BR")}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                      <TablePagination state={paginacaoTickets} />
                    </CardContent>
                  </Card>
                </>
              )}
            </TabsContent>

            {/* ========== HORÁRIOS DE PICO ========== */}
            <TabsContent value="horarios" className="space-y-4">
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                <ReportKpiCard title="Horário de Pico" value={getTopHour(ticketsByHour)} icon={Clock} subtitle="Maior volume" />
                <ReportKpiCard title="Horário mais calmo" value={getLowestHour(ticketsByHour)} icon={Clock} subtitle="Menor volume" />
                <ReportKpiCard title="Média/hora" value={(tickets.length / 24).toFixed(1)} icon={Activity} />
                <ReportKpiCard title="Total no Período" value={tickets.length} icon={MessageSquare} />
              </div>
              <ChartFrame title="Distribuição por Hora do Dia" data={ticketsByHour as any} filename="distribuicao-por-hora">
                {tickets.length > 0 ? (
                  <ChartContainer config={{ count: { label: "Atendimentos", color: "hsl(var(--chart-1))" } }} className="h-[320px] w-full">
                    <AreaChart data={ticketsByHour}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="hour" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Area type="monotone" dataKey="count" fill="hsl(var(--chart-1))" fillOpacity={0.3} stroke="hsl(var(--chart-1))" strokeWidth={2} />
                    </AreaChart>
                  </ChartContainer>
                ) : <EmptyChart />}
              </ChartFrame>


              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Detalhamento por Hora</CardTitle></CardHeader>
                <CardContent>
                  <div className="grid grid-cols-6 md:grid-cols-8 lg:grid-cols-12 gap-2">
                    {ticketsByHour.map((h) => {
                      const max = Math.max(...ticketsByHour.map((x) => x.count), 1);
                      const intensity = h.count / max;
                      return (
                        <div key={h.hour} className="text-center p-2 rounded-md border" style={{ backgroundColor: `hsl(var(--chart-1) / ${0.1 + intensity * 0.5})` }}>
                          <p className="text-xs font-medium">{h.hour}</p>
                          <p className="text-lg font-bold">{h.count}</p>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ========== ESTOQUE ========== */}
            <TabsContent value="estoque" className="space-y-4">
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                <ReportKpiCard title="Total de Itens" value={inventoryItems.length} icon={Package} />
                <ReportKpiCard title="Disponíveis" value={inventoryItems.filter((i: any) => i.status === "disponivel").length} icon={Package} />
                <ReportKpiCard title="Vinculados" value={inventoryItems.filter((i: any) => i.status === "vinculado").length} icon={Building2} />
                <ReportKpiCard title="Movimentações" value={inventoryMovements.length} icon={Activity} subtitle="no período" />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartFrame title="Status do Estoque" data={inventoryByStatus as any} filename="status-estoque" zoomable={false}>
                  {inventoryByStatus.length > 0 ? (
                    <ChartContainer config={{}} className="h-[280px] w-full">
                      <PieChart>
                        <Pie data={inventoryByStatus} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label={({ name, percent }: any) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}>
                          {inventoryByStatus.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <ChartTooltip content={<ChartTooltipContent />} />
                      </PieChart>
                    </ChartContainer>
                  ) : <EmptyChart />}
                </ChartFrame>

                <ChartFrame title="Itens por Categoria" data={inventoryByCategory as any} filename="itens-por-categoria">
                  {inventoryByCategory.length > 0 ? (
                    <ChartContainer config={{ value: { label: "Itens", color: "hsl(var(--chart-2))" } }} className="h-[280px] w-full">
                      <BarChart data={inventoryByCategory}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="value" fill="hsl(var(--chart-2))" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  ) : <EmptyChart />}
                </ChartFrame>
              </div>

              <ChartFrame title="Movimentações por Dia" data={movementsByDay as any} filename="movimentacoes-por-dia">
                {movementsByDay.length > 0 ? (
                  <ChartContainer config={chartConfigMovements} className="h-[280px] w-full">
                    <BarChart data={movementsByDay}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 10 }} />
                      <ChartTooltip content={<ChartTooltipContent />} />

                      <Bar dataKey="entrada" fill="var(--color-entrada)" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="saida" fill="var(--color-saida)" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ChartContainer>
                ) : <EmptyChart />}
              </ChartFrame>


              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Detalhamento de Movimentações</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  <TableToolbar state={tabelaMov} fileName={`movimentacoes-${dateFrom}_${dateTo}`} semColunas count={tabelaMov.filteredRows.length} />
                  <div className="max-h-[300px] overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">{thMov("item")}</TableHead>
                          <TableHead className="text-xs">{thMov("tipo")}</TableHead>
                          <TableHead className="text-xs">{thMov("qtd")}</TableHead>
                          <TableHead className="text-xs">{thMov("data")}</TableHead>
                          <TableHead className="text-xs">{thMov("obs")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tabelaMov.filteredRows.length === 0 && (
                          <TableRow><TableCell colSpan={5} className="text-center text-xs text-muted-foreground py-6">Nenhuma movimentação{inventoryMovements.length ? " com esses filtros" : " no período"}.</TableCell></TableRow>
                        )}
                        {paginacaoMov.linhas.map((m: any) => (
                          <TableRow key={m.id}>
                            <TableCell className="text-xs">{(m.inventory_items as any)?.name || "—"}</TableCell>
                            <TableCell>
                              <Badge variant={m.type === "entrada" ? "default" : "secondary"} className="text-[10px]">
                                {m.type === "entrada" ? "Entrada" : "Saída"}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">{m.quantity}</TableCell>
                            <TableCell className="text-xs">{new Date(m.created_at).toLocaleDateString("pt-BR")}</TableCell>
                            <TableCell className="text-xs max-w-[200px] truncate">{m.notes || "—"}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <TablePagination state={paginacaoMov} />
                </CardContent>
              </Card>
            </TabsContent>

            {/* ========== FLUXOS ========== */}
            <TabsContent value="fluxos" className="space-y-4">
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                <ReportKpiCard title="Total de Instâncias" value={flowInstances.length} icon={Activity} />
                <ReportKpiCard title="Em Andamento" value={flowInstances.filter((f: any) => f.status === "em_andamento").length} icon={Clock} />
                <ReportKpiCard title="Finalizados" value={flowInstances.filter((f: any) => f.status === "finalizado").length} icon={TrendingUp} />
                <ReportKpiCard title="Pausados" value={flowInstances.filter((f: any) => f.status === "pausado").length} icon={Activity} />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartFrame title="Status dos Fluxos" data={flowsByStatus as any} filename="status-fluxos" zoomable={false}>
                  {flowsByStatus.length > 0 ? (
                    <ChartContainer config={{}} className="h-[280px] w-full">
                      <PieChart>
                        <Pie data={flowsByStatus} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label={({ name, percent }: any) => `${name} ${((percent ?? 0) * 100).toFixed(0)}%`}>
                          {flowsByStatus.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <ChartTooltip content={<ChartTooltipContent />} />
                      </PieChart>
                    </ChartContainer>
                  ) : <EmptyChart />}
                </ChartFrame>

                <ChartFrame title="Volume por Tipo de Fluxo" data={flowsByType as any} filename="volume-tipo-fluxo">
                  {flowsByType.length > 0 ? (
                    <ChartContainer config={{ value: { label: "Instâncias", color: "hsl(var(--chart-3))" } }} className="h-[280px] w-full">
                      <BarChart data={flowsByType}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="value" fill="hsl(var(--chart-3))" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  ) : <EmptyChart />}
                </ChartFrame>

              </div>
            </TabsContent>

            {/* ========== CRM / CONTATOS ========== */}
            <TabsContent value="contatos" className="space-y-4">
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                <ReportKpiCard title="Contatos no Período" value={contacts.length} icon={Users} />
                <ReportKpiCard title="Total de Empresas" value={companies.length} icon={Building2} />
                <ReportKpiCard title="Categorias" value={contactsByCategory.length} icon={PieChartIcon} />
                <ReportKpiCard title="Com E-mail" value={contacts.filter((c: any) => c.email).length} icon={Users} />
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ChartFrame title="Contatos por Categoria" data={contactsByCategory as any} filename="contatos-por-categoria" zoomable={false}>
                  {contactsByCategory.length > 0 ? (
                    <ChartContainer config={{}} className="h-[280px] w-full">
                      <PieChart>
                        <Pie data={contactsByCategory} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={100} label>
                          {contactsByCategory.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                        </Pie>
                        <ChartTooltip content={<ChartTooltipContent />} />
                      </PieChart>
                    </ChartContainer>
                  ) : <EmptyChart />}
                </ChartFrame>

                <ChartFrame title="Contatos por Empresa" data={contactsByCompany as any} filename="contatos-por-empresa">
                  {contacts.length > 0 ? (
                    <ChartContainer config={{ value: { label: "Contatos", color: "hsl(var(--chart-5))" } }} className="h-[280px] w-full">
                      <BarChart data={contactsByCompany}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" tick={{ fontSize: 9 }} />
                        <YAxis tick={{ fontSize: 10 }} />
                        <ChartTooltip content={<ChartTooltipContent />} />
                        <Bar dataKey="value" fill="hsl(var(--chart-5))" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ChartContainer>
                  ) : <EmptyChart />}
                </ChartFrame>

              </div>

              <Card>
                <CardHeader className="pb-2"><CardTitle className="text-sm">Lista de Contatos</CardTitle></CardHeader>
                <CardContent className="space-y-2">
                  <TableToolbar state={tabelaContatos} fileName={`contatos-${dateFrom}_${dateTo}`} semColunas count={tabelaContatos.filteredRows.length} />
                  <div className="max-h-[300px] overflow-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-xs">{thContatos("nome")}</TableHead>
                          <TableHead className="text-xs">{thContatos("telefone")}</TableHead>
                          <TableHead className="text-xs">{thContatos("email")}</TableHead>
                          <TableHead className="text-xs">{thContatos("empresa")}</TableHead>
                          <TableHead className="text-xs">{thContatos("categoria")}</TableHead>
                          <TableHead className="text-xs">{thContatos("data")}</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {tabelaContatos.filteredRows.length === 0 && (
                          <TableRow><TableCell colSpan={6} className="text-center text-xs text-muted-foreground py-6">Nenhum contato{contacts.length ? " com esses filtros" : " no período"}.</TableCell></TableRow>
                        )}
                        {paginacaoContatos.linhas.map((c: any) => (
                          <TableRow key={c.id}>
                            <TableCell className="text-xs">{c.name}</TableCell>
                            <TableCell className="text-xs">{c.phone}</TableCell>
                            <TableCell className="text-xs">{c.email || "—"}</TableCell>
                            <TableCell className="text-xs">{(c.companies as any)?.name || "—"}</TableCell>
                            <TableCell className="text-xs">{(c.crm_categories as any)?.name || "—"}</TableCell>
                            <TableCell className="text-xs">{new Date(c.created_at).toLocaleDateString("pt-BR")}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  <TablePagination state={paginacaoContatos} />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="notificacoes" className="space-y-4">
              <NotificationsReadReport dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            <TabsContent value="lembretes" className="space-y-4">
              <RemindersTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            <TabsContent value="inatividade" className="space-y-4">
              <InactivityAlertsTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            <TabsContent value="csat" className="space-y-4">
              <CsatReportTab dateFrom={dateFrom} dateTo={dateTo} operatorFilter={operatorFilter} />
            </TabsContent>

            <TabsContent value="gatilhos" className="space-y-4">
              <MessageTriggersTab dateFrom={dateFrom} dateTo={dateTo} />
              <TicketAssignmentAlertsReport dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            <TabsContent value="resumo" className="space-y-4">
              <AiSummaryTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            <TabsContent value="perdidos" className="space-y-4">
              <PerdidosReportTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            <TabsContent value="compras" className="space-y-4">
              <PurchaseReportTab dateFrom={dateFrom} dateTo={dateTo} />
            </TabsContent>

            {canSeeErrors && (
              <TabsContent value="erros" className="space-y-4">
                <ErrorsReportTab dateFrom={dateFrom} dateTo={dateTo} />
              </TabsContent>
            )}

            {podeVerCustos && (
              <TabsContent value="custos" className="space-y-4">
                <CustosSistemaTab />
              </TabsContent>
            )}

            {podeVerCustos && (
              <TabsContent value="uso-online360" className="space-y-4">
                <UsoOnline360Tab />
              </TabsContent>
            )}

            {canSeeErrors && (
              <TabsContent value="sistema" className="space-y-4">
                <SystemHealthTab isAdmin={hasRole("admin")} />
              </TabsContent>
            )}
          </Tabs>
        </div>
      </div>
    </AppLayout>
  );
}

// Helpers
function statusLabel(s: string) {
  if (s === "aberto") return "Aberto";
  if (s === "em_andamento") return "Em andamento";
  if (s === "finalizado") return "Finalizado";
  return s;
}

function getTopHour(data: { hour: string; count: number }[]) {
  const top = data.reduce((a, b) => (a.count > b.count ? a : b), { hour: "—", count: 0 });
  return top.hour;
}

function getLowestHour(data: { hour: string; count: number }[]) {
  const filtered = data.filter((h) => h.count > 0);
  if (!filtered.length) return "—";
  return filtered.reduce((a, b) => (a.count < b.count ? a : b)).hour;
}

function LoadingState() {
  return (
    <div className="flex justify-center items-center py-16">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

function EmptyChart() {
  return (
    <div className="flex items-center justify-center h-[280px] text-sm text-muted-foreground">
      Sem dados para o período selecionado
    </div>
  );
}

function NotificationsReadReport({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const { data: notifications = [], isLoading } = useQuery({
    queryKey: ["report-notifications-read", dateFrom, dateTo],
    queryFn: async () => {
      const { data } = await supabase
        .from("notifications")
        .select("id, title, message, type, user_id, is_read, read_at, created_at, campaign_id, show_as_popup")
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .order("read_at", { ascending: false, nullsFirst: false });
      return data || [];
    },
  });

  const { data: profiles = [] } = useQuery({
    queryKey: ["report-notif-profiles"],
    queryFn: async () => {
      const { data } = await supabase.from("profiles").select("user_id, name");
      return data || [];
    },
  });

  const nameMap = useMemo(() => {
    const m: Record<string, string> = {};
    profiles.forEach((p: any) => { m[p.user_id] = p.name || p.user_id.slice(0, 8); });
    return m;
  }, [profiles]);

  const total = notifications.length;
  const read = notifications.filter((n: any) => n.is_read).length;
  const unread = total - read;
  const popups = notifications.filter((n: any) => n.show_as_popup).length;

  // Filtros por coluna + páginas 50/100/Todos
  const lidas = useMemo(() => notifications.filter((n: any) => n.is_read), [notifications]);
  const naoLidas = useMemo(() => notifications.filter((n: any) => !n.is_read), [notifications]);
  const minutosAteLer = (n: any) => (n.read_at ? Math.round((new Date(n.read_at).getTime() - new Date(n.created_at).getTime()) / 60000) : null);
  const colunasLidas = useMemo<TableColumn<any>[]>(() => [
    { id: "titulo", label: "Título", value: (n) => n.title || null },
    { id: "usuario", label: "Usuário", value: (n) => nameMap[n.user_id] || n.user_id?.slice(0, 8) || null },
    { id: "enviada", label: "Enviada em", value: (n) => new Date(n.created_at).toLocaleString("pt-BR"), range: (n) => diaLocal(n.created_at), kind: "date" },
    { id: "lida", label: "Lida em", value: (n) => (n.read_at ? new Date(n.read_at).toLocaleString("pt-BR") : null), range: (n) => diaLocal(n.read_at), kind: "date" },
    {
      id: "tempo", label: "Tempo até leitura (min)", kind: "number",
      value: (n) => {
        const d = minutosAteLer(n);
        return d === null ? null : d < 60 ? `${d} min` : `${Math.floor(d / 60)}h ${d % 60}m`;
      },
      range: (n) => minutosAteLer(n),
    },
    { id: "tipo", label: "Tipo", value: (n) => (n.show_as_popup ? "Pop-up" : n.type) },
  ], [nameMap]);
  const tabelaLidas = useTableColumns("relatorios-notificacoes-lidas", colunasLidas, lidas);
  const paginacaoLidas = usePagination(tabelaLidas.filteredRows, { storageKey: "relatorios-notificacoes-lidas", resetKeys: [tabelaLidas.filters, dateFrom, dateTo] });
  const thLidas = (id: string) => <ColumnFilterHeader column={colunasLidas.find((c) => c.id === id)!} state={tabelaLidas} />;

  const colunasNaoLidas = useMemo<TableColumn<any>[]>(() => [
    { id: "titulo", label: "Título", value: (n) => n.title || null },
    { id: "usuario", label: "Usuário", value: (n) => nameMap[n.user_id] || n.user_id?.slice(0, 8) || null },
    { id: "enviada", label: "Enviada em", value: (n) => new Date(n.created_at).toLocaleString("pt-BR"), range: (n) => diaLocal(n.created_at), kind: "date" },
  ], [nameMap]);
  const tabelaNaoLidas = useTableColumns("relatorios-notificacoes-nao-lidas", colunasNaoLidas, naoLidas);
  const paginacaoNaoLidas = usePagination(tabelaNaoLidas.filteredRows, { storageKey: "relatorios-notificacoes-nao-lidas", resetKeys: [tabelaNaoLidas.filters, dateFrom, dateTo] });
  const thNaoLidas = (id: string) => <ColumnFilterHeader column={colunasNaoLidas.find((c) => c.id === id)!} state={tabelaNaoLidas} />;

  if (isLoading) return <LoadingState />;

  return (
    <>
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <ReportKpiCard title="Total enviadas" value={total} icon={Bell} subtitle={`${dateFrom} a ${dateTo}`} />
        <ReportKpiCard title="Lidas" value={read} icon={Activity} subtitle={total ? `${Math.round((read/total)*100)}%` : "0%"} />
        <ReportKpiCard title="Não lidas" value={unread} icon={Clock} />
        <ReportKpiCard title="Pop-ups" value={popups} icon={MessageSquare} />
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Notificações lidas no período</CardTitle>
        </CardHeader>
        <CardContent>
          {notifications.filter((n: any) => n.is_read).length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">Nenhuma notificação lida no período.</p>
          ) : (
            <div className="overflow-x-auto space-y-2">
              <TableToolbar state={tabelaLidas} fileName={`notificacoes-lidas-${dateFrom}_${dateTo}`} semColunas count={tabelaLidas.filteredRows.length} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{thLidas("titulo")}</TableHead>
                    <TableHead>{thLidas("usuario")}</TableHead>
                    <TableHead>{thLidas("enviada")}</TableHead>
                    <TableHead>{thLidas("lida")}</TableHead>
                    <TableHead>{thLidas("tempo")}</TableHead>
                    <TableHead>{thLidas("tipo")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tabelaLidas.filteredRows.length === 0 && (
                    <TableRow><TableCell colSpan={6} className="text-center text-sm text-muted-foreground py-6">Nenhuma notificação com esses filtros.</TableCell></TableRow>
                  )}
                  {paginacaoLidas.linhas.map((n: any) => {
                    const sent = new Date(n.created_at);
                    const readAt = n.read_at ? new Date(n.read_at) : null;
                    const diffMin = readAt ? Math.round((readAt.getTime() - sent.getTime()) / 60000) : null;
                    return (
                      <TableRow key={n.id}>
                        <TableCell className="font-medium">{n.title}</TableCell>
                        <TableCell className="text-xs">{nameMap[n.user_id] || n.user_id?.slice(0, 8)}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">{sent.toLocaleString("pt-BR")}</TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {readAt ? readAt.toLocaleString("pt-BR") : "-"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {diffMin === null ? "-" : diffMin < 60 ? `${diffMin} min` : `${Math.floor(diffMin/60)}h ${diffMin%60}m`}
                        </TableCell>
                        <TableCell>
                          <Badge variant={n.show_as_popup ? "default" : "secondary"} className="text-[10px]">
                            {n.show_as_popup ? "Pop-up" : n.type}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <TablePagination state={paginacaoLidas} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Não lidas</CardTitle>
        </CardHeader>
        <CardContent>
          {notifications.filter((n: any) => !n.is_read).length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">Todas foram lidas!</p>
          ) : (<div className="space-y-2">
            <TableToolbar state={tabelaNaoLidas} fileName={`notificacoes-nao-lidas-${dateFrom}_${dateTo}`} semColunas count={tabelaNaoLidas.filteredRows.length} />
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{thNaoLidas("titulo")}</TableHead>
                  <TableHead>{thNaoLidas("usuario")}</TableHead>
                  <TableHead>{thNaoLidas("enviada")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tabelaNaoLidas.filteredRows.length === 0 && (
                  <TableRow><TableCell colSpan={3} className="text-center text-sm text-muted-foreground py-6">Nenhuma notificação com esses filtros.</TableCell></TableRow>
                )}
                {paginacaoNaoLidas.linhas.map((n: any) => (
                  <TableRow key={n.id}>
                    <TableCell className="font-medium">{n.title}</TableCell>
                    <TableCell className="text-xs">{nameMap[n.user_id] || n.user_id?.slice(0, 8)}</TableCell>
                    <TableCell className="text-xs whitespace-nowrap">{new Date(n.created_at).toLocaleString("pt-BR")}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination state={paginacaoNaoLidas} />
          </div>)}
        </CardContent>
      </Card>
    </>
  );
}
