import { ChartFrame } from "./chart-frame";
import { BoletimIndividual, ComparativoOperadores, usePesos, type PorCategoria, type PorHora, type Semana } from "./operator-scorecard-views";
import { diaDe, horasLogadas, montarBoletins, semanaDe, type ValoresOperador } from "@/lib/operator-scorecard";
import { MinhaEvolucao } from "@/components/relatorios/minha-evolucao";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { soOnline } from "@/lib/relatorio-online";
import { buscarCanaisForaDaOnline } from "@/lib/relatorio-online-canais";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig,
} from "@/components/ui/chart";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";
import {
  Trophy, Clock, TrendingUp, AlertTriangle, Target, Loader2, ListChecks,
  Volume2, CalendarClock, Star, Users,
} from "lucide-react";
import {
  computeFirstResponseTimes, computeIdleness, computeProductivity,
  computeSectorBottlenecks, suggestActions, formatDuration, formatPct,
  computeStartDelay, computeOpenSilence, computeClosingPattern,
  computeQuality, computeTeamDiagnostic,
  type DataSource, type TmprRow, type IdlenessRow, type ProductivityRow, type BottleneckRow,
  type StartDelayRow, type OpenSilenceItem, type OpenSilenceSummary, type QualityRow,
  type TeamDiagnosticRow, type TeamDiagnosticSummary,
} from "@/lib/operator-metrics";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

// ----- Filtros por coluna + paginação das tabelas desta aba -----
const pct1 = (v: number) => Math.round(v * 1000) / 10;
const COL_TMPR: TableColumn<TmprRow>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "tmpr", label: "TMPR", value: (r) => formatDuration(r.avgMs) },
  { id: "chats", label: "Chats analisados", kind: "number", value: (r) => r.chatsAnalyzed },
];
const COL_OCIO: TableColumn<IdlenessRow>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "total", label: "Chats atendidos", kind: "number", value: (r) => r.totalChats },
  { id: "ociosos", label: "Chats ociosos", kind: "number", value: (r) => r.idleChats },
  { id: "taxa", label: "Taxa (%)", kind: "number", value: (r) => pct1(r.idleRate) },
  { id: "espera", label: "Espera média", value: (r) => formatDuration(r.avgIdleMs) },
];
const COL_PROD: TableColumn<ProductivityRow>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "volume", label: "Volume concluído", kind: "number", value: (r) => r.resolved },
  { id: "tma", label: "TMA", value: (r) => formatDuration(r.tmaMs) },
];
const COL_GARG: TableColumn<BottleneckRow>[] = [
  { id: "setor", label: "Setor", value: (b) => b.sector },
  { id: "categoria", label: "Categoria", value: (b) => (b.isBottleneck ? `${b.category} (gargalo)` : b.category) },
  { id: "volume", label: "Volume", kind: "number", value: (b) => b.total },
  { id: "aberto", label: "Em aberto", kind: "number", value: (b) => b.open },
  { id: "finalizados", label: "Finalizados", kind: "number", value: (b) => b.finalized },
  { id: "tma", label: "TMA", value: (b) => formatDuration(b.tmaMs) },
];
const COL_ATRASO: TableColumn<StartDelayRow>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "medio", label: "Médio", value: (r) => formatDuration(r.avgMs) },
  { id: "p90", label: "p90", value: (r) => formatDuration(r.p90Ms) },
  { id: "itens", label: "Itens", kind: "number", value: (r) => r.itemsAnalyzed },
];
const COL_SILENCIO: TableColumn<OpenSilenceSummary["byOperator"][number]>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "parados", label: "Parados", kind: "number", value: (r) => r.silentCount },
  { id: "medio", label: "Silêncio médio", value: (r) => formatDuration(r.avgSilenceMs) },
];
const COL_TOP_SILENCIO: TableColumn<OpenSilenceItem>[] = [
  { id: "tipo", label: "Tipo", value: (it) => (it.kind === "chat" ? "Chat" : "Atend.") },
  { id: "setor", label: "Setor", value: (it) => it.sector || "" },
  { id: "operador", label: "Operador", value: (it) => it.operatorName },
  { id: "parado", label: "Parado há", value: (it) => formatDuration(it.silenceMs) },
];
const COL_QUALIDADE: TableColumn<QualityRow>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "finalizados", label: "Finalizados", kind: "number", value: (r) => r.resolved },
  { id: "reabertos", label: "Reabertos", kind: "number", value: (r) => r.reopened },
  { id: "taxa", label: "Taxa reabertura (%)", kind: "number", value: (r) => pct1(r.reopenRate) },
  { id: "csat", label: "CSAT", kind: "number", value: (r) => (r.csatCount > 0 ? Number(r.csatAvg.toFixed(2)) : null) },
  { id: "respostas", label: "Respostas", kind: "number", value: (r) => r.csatCount },
];
const COL_DIAG: TableColumn<TeamDiagnosticRow>[] = [
  { id: "operador", label: "Operador", value: (r) => r.operatorName },
  { id: "resolvidos", label: "Resolvidos", kind: "number", value: (r) => r.resolved },
  { id: "atraso", label: "Atraso médio", value: (r) => (r.startDelayMs ? formatDuration(r.startDelayMs) : "") },
  { id: "parados", label: "Parados agora", kind: "number", value: (r) => r.silentOpen },
  { id: "csat", label: "CSAT", kind: "number", value: (r) => (r.csatAvg > 0 ? Number(r.csatAvg.toFixed(2)) : null) },
  { id: "rotulo", label: "Rótulo", value: (r) => r.label },
];
const COL_THROUGHPUT: TableColumn<TeamDiagnosticSummary["sectorThroughput"][number]>[] = [
  { id: "setor", label: "Setor", value: (r) => r.sector },
  { id: "finalizados", label: "Finalizados", kind: "number", value: (r) => r.resolved },
  { id: "headcount", label: "Headcount", kind: "number", value: (r) => r.headcount || null },
  { id: "porOperador", label: "Por operador", kind: "number", value: (r) => (r.perHead > 0 ? Number(r.perHead.toFixed(1)) : null) },
];
type LinhaSetor = { setor: string; operadores: number; resolvidos: number; tma: number | null; csat: number | null };
const COL_SETOR: TableColumn<LinhaSetor>[] = [
  { id: "setor", label: "Setor", value: (r) => r.setor },
  { id: "operadores", label: "Operadores", kind: "number", value: (r) => r.operadores },
  { id: "resolvidos", label: "Resolvidos", kind: "number", value: (r) => r.resolvidos },
  { id: "porOperador", label: "Por operador", kind: "number", value: (r) => (r.operadores ? Math.round(r.resolvidos / r.operadores) : 0) },
  { id: "tma", label: "TMA médio", value: (r) => (r.tma != null ? formatDuration(r.tma) : "") },
  { id: "csat", label: "CSAT médio", kind: "number", value: (r) => (r.csat != null ? Number(r.csat.toFixed(1)) : null) },
];

/** Filtros por coluna + páginas de 50/100/Todos de uma tabela (contagens e totais seguem a lista inteira). */
function useTabela<T>(chave: string, colunas: TableColumn<T>[], linhas: T[], resetKeys: unknown[]) {
  const tabela = useTableColumns(chave, colunas, linhas);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: chave, resetKeys: [tabela.filters, ...resetKeys] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;
  return { tabela, paginacao, th };
}

interface Props {
  dateFrom: string;
  dateTo: string;
  /** Modo "Meu Desempenho": mostra só o boletim deste operador, comparado ao setor dele. */
  individual?: {
    operadorId: string; podeTrocar?: boolean; onOperador?: (id: string) => void;
    /** Só calcula os números do operador e devolve (período anterior do Meu Desempenho); não desenha nada. */
    aoCalcular?: (valores: ValoresOperador["valores"] | null, carregando: boolean) => void;
    /** Números do mesmo operador no período anterior, para mostrar se está melhorando ou piorando. */
    anterior?: ValoresOperador["valores"] | null;
    carregandoAnterior?: boolean;
    /** Botão de imprimir (só gestor). */
    podeImprimir?: boolean;
  };
}

export function OperatorPerformanceTab({ dateFrom, dateTo, individual }: Props) {
  const [source, setSource] = useState<DataSource>("ambos");
  const [sector, setSector] = useState<string>("__all__");
  const [category, setCategory] = useState<string>("__all__");
  const [idleThresholdMin, setIdleThresholdMin] = useState<number>(10);

  // Operators
  const { data: todosOperadores = [] } = useQuery({
    queryKey: ["perf-operators"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, name, is_active")
        .order("name");
      if (error) throw error;
      // Usuário inativado não entra no desempenho (mesmo com atendimentos antigos no período).
      return (data || []).filter((p: any) => p.is_active !== false).map((p: any) => ({ id: p.user_id, name: p.name || "Sem nome" }));
    },
  });

  // Sectors
  const { data: sectors = [] } = useQuery({
    queryKey: ["perf-sectors"],
    queryFn: async () => {
      const { data, error } = await supabase.from("sectors").select("id,name").order("name");
      if (error) throw error;
      return data || [];
    },
  });

  // Tickets in range
  const { data: tickets = [], isLoading: ticketsLoading } = useQuery({
    queryKey: ["perf-tickets", dateFrom, dateTo],
    refetchInterval: individual ? false : 10_000,
    queryFn: async () => {
      const { data, error } = await soOnline(supabase
        .from("service_tickets")
        .select("id,assigned_to,sector,category,status,created_at,closed_at"), await buscarCanaisForaDaOnline())
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .limit(5000);
      if (error) throw error;
      return data || [];
    },
  });

  // Chats in range
  const { data: chats = [], isLoading: chatsLoading } = useQuery({
    queryKey: ["perf-chats", dateFrom, dateTo],
    refetchInterval: individual ? false : 10_000,
    queryFn: async () => {
      const { data, error } = await soOnline(supabase
        .from("zapi_chats")
        .select("id,assigned_to,sector_name,status,created_at,last_message_at"), await buscarCanaisForaDaOnline())
        .eq("interno", false) // conversas internas (equipe, técnicos) ficam fora dos números
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .limit(5000);
      if (error) throw error;
      return data || [];
    },
  });

  // Messages for the chats above (only what we need)
  const chatIds = useMemo(() => chats.map((c: any) => c.id), [chats]);
  const { data: messages = [], isLoading: msgsLoading } = useQuery({
    queryKey: ["perf-messages", chatIds.length, dateFrom, dateTo],
    enabled: chatIds.length > 0,
    refetchInterval: individual ? false : 10_000,
    queryFn: async () => {
      // Chunk to avoid URL length limits
      const out: any[] = [];
      const chunkSize = 100;
      for (let i = 0; i < chatIds.length; i += chunkSize) {
        const slice = chatIds.slice(i, i + chunkSize);
        const { data, error } = await supabase
          .from("zapi_messages")
          .select("id,chat_id,from_me,is_whisper,sent_by_user_id,created_at")
          .in("chat_id", slice)
          .order("created_at", { ascending: true })
          .limit(20000);
        if (error) throw error;
        out.push(...(data || []));
      }
      return out;
    },
  });

  // CSAT responses in range
  const { data: csat = [] } = useQuery({
    queryKey: ["perf-csat", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await soOnline(supabase
        .from("csat_responses")
        .select("*"), await buscarCanaisForaDaOnline()) // inclui ces_score (migração 0140) quando existir
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .limit(10000);
      if (error) throw error;
      return data || [];
    },
  });

  // Open chats snapshot (status != finalizado) — para tempo sem interação atual
  const { data: openChats = [] } = useQuery({
    queryKey: ["perf-open-chats"],
    refetchInterval: individual ? false : 30_000,
    queryFn: async () => {
      const { data, error } = await soOnline(supabase
        .from("zapi_chats")
        .select("id,assigned_to,sector_name,status,created_at,last_message_at"), await buscarCanaisForaDaOnline())
        .eq("interno", false) // conversas internas (equipe, técnicos) ficam fora dos números
        .neq("status", "finalizado")
        .limit(2000);
      if (error) throw error;
      return data || [];
    },
  });

  // Open tickets snapshot
  const { data: openTickets = [] } = useQuery({
    queryKey: ["perf-open-tickets"],
    refetchInterval: individual ? false : 30_000,
    queryFn: async () => {
      const { data, error } = await soOnline(supabase
        .from("service_tickets")
        .select("id,assigned_to,sector,category,status,created_at,closed_at"), await buscarCanaisForaDaOnline())
        .neq("status", "finalizado")
        .limit(2000);
      if (error) throw error;
      return data || [];
    },
  });

  // Headcount por setor (operadores atribuídos)
  const { data: sectorHeadcountRows = [] } = useQuery({
    queryKey: ["perf-sector-headcount"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_sector_assignments")
        .select("user_id, sectors:sector_id(name)");
      if (error) throw error;
      return data || [];
    },
  });

  // Setor de cada operador (pela atribuição em Configurações › Usuários).
  const setoresDoOperador = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const r of sectorHeadcountRows as any[]) {
      const nome = r?.sectors?.name;
      if (!r?.user_id || !nome) continue;
      m.set(r.user_id, [...(m.get(r.user_id) ?? []), nome]);
    }
    return m;
  }, [sectorHeadcountRows]);
  // Meu Desempenho: compara com a média do setor do próprio operador.
  const setorAlvo = individual ? (setoresDoOperador.get(individual.operadorId) ?? [])[0] : undefined;
  useEffect(() => { if (individual) setSector(setorAlvo ?? "__all__"); }, [individual?.operadorId, setorAlvo]);
  const setorDe = (id: string) => (setoresDoOperador.get(id) ?? []).join(", ") || "Sem setor";
  // O filtro de setor vale para o setor do OPERADOR: só entra quem é do setor escolhido.
  // Com "Todos", o nome sai com o setor ao lado, para comparar por setor.
  const operators = useMemo(() => (todosOperadores as any[])
    .filter((o) => sector === "__all__" || (setoresDoOperador.get(o.id) ?? []).includes(sector))
    .map((o) => ({ ...o, name: sector === "__all__" ? `${o.name} · ${setorDe(o.id)}` : o.name })),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [todosOperadores, sector, setoresDoOperador]);

  // Horas logadas (sessões de presença), oportunidades do CRM e contatos de pós-venda no período
  const { data: sessoes = [] } = useQuery({
    queryKey: ["perf-sessoes", dateFrom, dateTo],
    queryFn: async () => {
      const { data } = await supabase
        .from("user_presence_sessions")
        .select("user_id, started_at, last_ping_at, ended_at")
        .gte("started_at", `${dateFrom}T00:00:00`)
        .lte("started_at", `${dateTo}T23:59:59`)
        .limit(10000);
      return (data || []) as any[];
    },
  });
  const { data: oportunidades = [] } = useQuery({
    queryKey: ["perf-oportunidades", dateFrom, dateTo],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("crm_opportunities")
        .select("created_by, owner_id")
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .limit(10000);
      return (data || []) as any[];
    },
  });
  const { data: contatosPosVenda = [] } = useQuery({
    queryKey: ["perf-posvenda", dateFrom, dateTo],
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("crm_posvenda_contatos")
        .select("user_id")
        .gte("created_at", `${dateFrom}T00:00:00`)
        .lte("created_at", `${dateTo}T23:59:59`)
        .limit(10000);
      return (data || []) as any[];
    },
  });

  // Available categories from tickets in period
  const availableCategories = useMemo(() => {
    const set = new Set<string>();
    (tickets as any[]).forEach((t) => { if (t.category) set.add(t.category); });
    return Array.from(set).sort();
  }, [tickets]);

  // Filtered datasets
  const filteredTickets = useMemo(() => {
    return (tickets as any[]).filter((t) => {
      if (sector !== "__all__" && !(t.assigned_to && (setoresDoOperador.get(t.assigned_to) ?? []).includes(sector))) return false;
      if (category !== "__all__" && (t.category || "") !== category) return false;
      return true;
    });
  }, [tickets, sector, category, setoresDoOperador]);

  const filteredChats = useMemo(() => {
    return (chats as any[]).filter((c) => {
      if (sector !== "__all__" && !(c.assigned_to && (setoresDoOperador.get(c.assigned_to) ?? []).includes(sector))) return false;
      // Chats don't have category — when category filter is set, skip chats
      if (category !== "__all__") return false;
      return true;
    });
  }, [chats, sector, category, setoresDoOperador]);

  const filteredChatIds = useMemo(
    () => new Set(filteredChats.map((c: any) => c.id)),
    [filteredChats]
  );
  const filteredMessages = useMemo(
    () => (messages as any[]).filter((m) => filteredChatIds.has(m.chat_id)),
    [messages, filteredChatIds]
  );

  // Compute metrics
  const tmpr = useMemo(
    () => computeFirstResponseTimes(filteredChats as any, filteredMessages as any, operators as any),
    [filteredChats, filteredMessages, operators]
  );
  const idleness = useMemo(
    () => computeIdleness(filteredChats as any, filteredMessages as any, operators as any, idleThresholdMin * 60_000),
    [filteredChats, filteredMessages, operators, idleThresholdMin]
  );
  const productivity = useMemo(
    () => computeProductivity(source, filteredChats as any, filteredTickets as any, operators as any),
    [source, filteredChats, filteredTickets, operators]
  );
  const bottlenecks = useMemo(
    () => computeSectorBottlenecks(filteredTickets as any),
    [filteredTickets]
  );
  const plans = useMemo(
    () => suggestActions(idleness, tmpr, productivity),
    [idleness, tmpr, productivity]
  );

  // === Novas métricas ===
  const startDelay = useMemo(
    () => computeStartDelay(filteredChats as any, filteredTickets as any, filteredMessages as any, operators as any),
    [filteredChats, filteredTickets, filteredMessages, operators]
  );

  const silence = useMemo(
    () => computeOpenSilence(
      (openChats as any[]).filter((c) => sector === "__all__" || (setoresDoOperador.get(c.assigned_to) ?? []).includes(sector)),
      (openTickets as any[]).filter((t) => sector === "__all__" || (setoresDoOperador.get(t.assigned_to) ?? []).includes(sector)),
      operators as any,
      idleThresholdMin * 60_000
    ),
    [openChats, openTickets, operators, idleThresholdMin, sector, setoresDoOperador]
  );

  const closing = useMemo(
    () => computeClosingPattern(filteredChats as any, filteredTickets as any, null, 30),
    [filteredChats, filteredTickets]
  );

  const quality = useMemo(
    () => computeQuality(source, filteredChats as any, filteredTickets as any, csat as any, operators as any),
    [source, filteredChats, filteredTickets, csat, operators]
  );

  const diagnostic = useMemo(() => {
    const sectorTotals = new Map<string, number>();
    for (const t of filteredTickets as any[]) {
      if (t.status !== "finalizado") continue;
      const s = t.sector || "Sem setor";
      sectorTotals.set(s, (sectorTotals.get(s) || 0) + 1);
    }
    for (const c of filteredChats as any[]) {
      if (c.status !== "finalizado") continue;
      const s = c.sector_name || "Sem setor";
      sectorTotals.set(s, (sectorTotals.get(s) || 0) + 1);
    }
    const headcount = new Map<string, number>();
    for (const row of sectorHeadcountRows as any[]) {
      const name = row?.sectors?.name;
      if (!name) continue;
      headcount.set(name, (headcount.get(name) || 0) + 1);
    }
    return computeTeamDiagnostic(productivity, startDelay, silence, quality, operators as any, sectorTotals, headcount);
  }, [filteredTickets, filteredChats, sectorHeadcountRows, productivity, startDelay, silence, quality, operators]);

  const isLoading = ticketsLoading || chatsLoading || msgsLoading;

  // === Boletim individual e comparativo ===
  const [pesos, setPesos] = usePesos();
  const [operadorBoletim, setOperadorBoletim] = useState("");
  const valoresOperadores = useMemo<ValoresOperador[]>(() => {
    const nomes = new Map((operators as any[]).map((o) => [o.id, o.name]));
    const v = new Map<string, ValoresOperador["valores"]>();
    const get = (id: string) => { if (!v.has(id)) v.set(id, {}); return v.get(id)!; };
    for (const r of productivity) { get(r.operatorId).resolvidos = r.resolved; get(r.operatorId).tma = r.resolved ? r.tmaMs : null; }
    for (const r of tmpr) if (r.chatsAnalyzed > 0) get(r.operatorId).tmpr = r.avgMs;
    for (const r of startDelay) if (r.itemsAnalyzed > 0) get(r.operatorId).inicio = r.avgMs;
    for (const r of idleness) if (r.totalChats > 0) get(r.operatorId).ociosidade = r.idleRate;
    // CES (1 a 7), perguntado depois do CSAT.
    const ces = new Map<string, { soma: number; n: number }>();
    for (const c of csat as any[]) {
      if (!c.operator_user_id || typeof c.ces_score !== "number") continue;
      const x = ces.get(c.operator_user_id) ?? { soma: 0, n: 0 };
      x.soma += c.ces_score; x.n++; ces.set(c.operator_user_id, x);
    }
    for (const [id, x] of ces) if (x.n > 0 && nomes.has(id)) get(id).ces = x.soma / x.n;
    for (const r of quality) {
      if (r.csatCount > 0) get(r.operatorId).csat = r.csatAvg;
      if (r.resolved + r.reopened > 0) get(r.operatorId).reabertura = r.reopenRate;
    }
    const msgs = new Map<string, number>();
    for (const m of filteredMessages as any[]) if (m.from_me && !m.is_whisper && m.sent_by_user_id) msgs.set(m.sent_by_user_id, (msgs.get(m.sent_by_user_id) ?? 0) + 1);
    for (const [id, n] of msgs) get(id).mensagens = n;
    const ativos = new Set(v.keys());
    for (const r of silence.byOperator) if (r.operatorId && ativos.has(r.operatorId)) get(r.operatorId).silencio = r.silentCount;
    for (const id of ativos) if (get(id).silencio == null) get(id).silencio = 0;
    const horas = horasLogadas(sessoes as any);
    const opps = new Map<string, number>();
    for (const o of oportunidades as any[]) { const id = o.created_by || o.owner_id; if (id) opps.set(id, (opps.get(id) ?? 0) + 1); }
    const pv = new Map<string, number>();
    for (const c of contatosPosVenda as any[]) if (c.user_id) pv.set(c.user_id, (pv.get(c.user_id) ?? 0) + 1);
    for (const id of new Set([...opps.keys(), ...pv.keys()])) if (nomes.has(id)) ativos.add(id);
    for (const id of ativos) {
      const x = get(id);
      x.oportunidades = opps.get(id) ?? 0;
      x.posvenda = pv.get(id) ?? 0;
      const h = horas.get(id);
      if (h && h > 0.25) { x.horas = h; if (x.resolvidos != null) x.porHora = x.resolvidos / h; }
    }
    return [...ativos].filter((id) => nomes.has(id)).map((id) => ({ operatorId: id, operatorName: nomes.get(id)!, valores: v.get(id)! }));
  }, [operators, productivity, tmpr, startDelay, idleness, quality, filteredMessages, silence, sessoes, oportunidades, contatosPosVenda, csat]);
  const boletins = useMemo(() => montarBoletins(valoresOperadores, pesos), [valoresOperadores, pesos]);
  const setoresPorOperador = useMemo(() => {
    const m: Record<string, string[]> = {};
    for (const row of sectorHeadcountRows as any[]) {
      const nome = row?.sectors?.name;
      if (!row?.user_id || !nome) continue;
      (m[row.user_id] ??= []).includes(nome) || m[row.user_id].push(nome);
    }
    return m;
  }, [sectorHeadcountRows]);

  const detalheOperador = useMemo(() => (id: string) => {
    const meusTickets = (filteredTickets as any[]).filter((t) => t.assigned_to === id);
    const meusChats = (filteredChats as any[]).filter((c) => c.assigned_to === id);
    const fim = (x: any) => x.closed_at || x.last_message_at;
    const finalizados = [
      ...(source !== "chat" ? meusTickets.filter((t) => t.status === "finalizado" && t.closed_at) : []),
      ...(source !== "atendimento" ? meusChats.filter((c) => c.status === "finalizado") : []),
    ];
    const serie = (chave: (iso: string) => string): Semana[] => {
      const grupos = new Map<string, { n: number; soma: number; csat: number[]; tmpr: number[] }>();
      const g = (k: string) => { if (!grupos.has(k)) grupos.set(k, { n: 0, soma: 0, csat: [], tmpr: [] }); return grupos.get(k)!; };
      for (const x of finalizados) {
        const s = g(chave(fim(x) || x.created_at));
        s.n++; s.soma += Math.max(0, Date.parse(fim(x) || x.created_at) - Date.parse(x.created_at));
      }
      for (const c of csat as any[]) if (c.operator_user_id === id && c.score != null && c.created_at) g(chave(c.created_at)).csat.push(c.score);
      const porGrupoChats = new Map<string, any[]>();
      for (const c of meusChats) { const k = chave(c.created_at); porGrupoChats.set(k, [...(porGrupoChats.get(k) ?? []), c]); }
      for (const [k, cs] of porGrupoChats) {
        const ids = new Set(cs.map((c) => c.id));
        const r = computeFirstResponseTimes(cs, (filteredMessages as any[]).filter((m) => ids.has(m.chat_id)), operators as any).find((x) => x.operatorId === id);
        if (r && r.chatsAnalyzed) g(k).tmpr.push(r.avgMs);
      }
      return [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([semana, s]) => ({
        semana, resolvidos: s.n, tmaMs: s.n ? s.soma / s.n : null,
        tmprMs: s.tmpr.length ? s.tmpr[0] : null,
        csat: s.csat.length ? s.csat.reduce((a, b) => a + b, 0) / s.csat.length : null,
      }));
    };
    const semanasOut = serie(semanaDe);
    const diasOut = serie(diaDe);
    // Categorias (chamados finalizados), comparando com a equipe na mesma categoria
    const tma = (lista: any[]) => lista.length ? lista.reduce((a, t) => a + Math.max(0, Date.parse(t.closed_at) - Date.parse(t.created_at)), 0) / lista.length : null;
    const equipeFin = (filteredTickets as any[]).filter((t) => t.status === "finalizado" && t.closed_at);
    const cats = new Map<string, any[]>();
    for (const t of meusTickets.filter((t) => t.status === "finalizado" && t.closed_at)) { const k = t.category || "Sem categoria"; cats.set(k, [...(cats.get(k) ?? []), t]); }
    const categorias: PorCategoria[] = [...cats.entries()].map(([categoria, lista]) => ({
      categoria, qtd: lista.length, tmaMs: tma(lista),
      tmaEquipeMs: tma(equipeFin.filter((t) => (t.category || "Sem categoria") === categoria)),
    })).sort((a, b) => b.qtd - a.qtd);
    // Horários (início dos atendimentos dele)
    const horas: PorHora[] = Array.from({ length: 24 }, (_, hora) => ({ hora, qtd: 0 }));
    for (const x of [...meusTickets, ...meusChats]) {
      const h = Number(new Date(x.created_at).toLocaleString("en-US", { timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false })) % 24;
      horas[h].qtd++;
    }
    return { semanas: semanasOut, dias: diasOut, categorias, horas };
  }, [filteredTickets, filteredChats, filteredMessages, csat, operators, source]);

  const tmprChart = tmpr.slice(0, 15).map((r) => ({
    name: r.operatorName,
    minutes: +(r.avgMs / 60000).toFixed(2),
  }));
  const bottleneckChart = bottlenecks
    .filter((b) => b.tmaMs > 0)
    .slice(0, 10)
    .map((b) => ({ name: b.category, hours: +(b.tmaMs / 3600000).toFixed(2) }));

  const chartConfig: ChartConfig = {
    minutes: { label: "Minutos", color: "hsl(var(--chart-1))" },
    hours: { label: "Horas", color: "hsl(var(--chart-2))" },
  };

  async function registerPlan(plan: typeof plans[number]) {
    const { error } = await supabase.from("audit_logs").insert({
      action: "register_action_plan",
      entity_type: "operator_action_plan",
      entity_id: plan.operatorId,
      details: {
        operator_name: plan.operatorName,
        metrics: plan.metrics,
        actions: plan.actions,
        period: { from: dateFrom, to: dateTo },
        source,
      },
    } as any);
    if (error) toast.error("Erro ao registrar plano: " + error.message);
    else toast.success(`Plano de ação registrado para ${plan.operatorName}`);
  }

  // Resumo por setor do operador (usa os mesmos números do boletim).
  const porSetor = useMemo(() => {
    const m = new Map<string, { setor: string; operadores: number; resolvidos: number; tmaSoma: number; tmaN: number; csatSoma: number; csatN: number }>();
    for (const o of valoresOperadores) {
      for (const st of setoresDoOperador.get(o.operatorId) ?? ["Sem setor"]) {
        const r = m.get(st) ?? { setor: st, operadores: 0, resolvidos: 0, tmaSoma: 0, tmaN: 0, csatSoma: 0, csatN: 0 };
        r.operadores++;
        r.resolvidos += Number(o.valores.resolvidos ?? 0);
        if (typeof o.valores.tma === "number") { r.tmaSoma += o.valores.tma; r.tmaN++; }
        if (typeof o.valores.csat === "number") { r.csatSoma += o.valores.csat; r.csatN++; }
        m.set(st, r);
      }
    }
    return [...m.values()]
      .map((r) => ({ setor: r.setor, operadores: r.operadores, resolvidos: r.resolvidos, tma: r.tmaN ? r.tmaSoma / r.tmaN : null, csat: r.csatN ? r.csatSoma / r.csatN : null }))
      .sort((a, b) => b.resolvidos - a.resolvidos);
  }, [valoresOperadores, setoresDoOperador]);

  const meusValores = individual ? (valoresOperadores.find((v) => v.operatorId === individual.operadorId)?.valores ?? null) : null;
  const aoCalcular = individual?.aoCalcular;
  useEffect(() => { if (aoCalcular) aoCalcular(meusValores, isLoading); }, [aoCalcular, meusValores, isLoading]);

  const reset = [dateFrom, dateTo, source, sector, category, idleThresholdMin];
  const tSetor = useTabela("operadores-por-setor", COL_SETOR, porSetor, reset);
  const tTmpr = useTabela("operadores-tmpr", COL_TMPR, tmpr, reset);
  const tOcio = useTabela("operadores-ociosidade", COL_OCIO, idleness, reset);
  const tProd = useTabela("operadores-produtividade", COL_PROD, productivity, reset);
  const tGarg = useTabela("operadores-gargalos", COL_GARG, bottlenecks, reset);
  const tAtraso = useTabela("operadores-atraso-inicio", COL_ATRASO, startDelay, reset);
  const tSilencio = useTabela("operadores-silencio", COL_SILENCIO, silence.byOperator, reset);
  const tTopSilencio = useTabela("operadores-mais-silenciosos", COL_TOP_SILENCIO, silence.topSilent, reset);
  const tQualidade = useTabela("operadores-qualidade", COL_QUALIDADE, quality, reset);
  const tDiag = useTabela("operadores-diagnostico", COL_DIAG, diagnostic.operators, reset);
  const tThroughput = useTabela("operadores-throughput-setor", COL_THROUGHPUT, diagnostic.sectorThroughput, reset);

  if (individual?.aoCalcular) return null;
  if (individual && !individual.podeTrocar) {
    return isLoading ? (
      <div className="flex items-center justify-center py-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando seus números...</div>
    ) : (
      <MinhaEvolucao
        operadorId={individual.operadorId}
        valores={meusValores} anterior={individual.anterior ?? null} carregandoAnterior={!!individual.carregandoAnterior}
        detalhe={detalheOperador(individual.operadorId)} dateFrom={dateFrom} dateTo={dateTo} podeImprimir={!!individual.podeImprimir}
      />
    );
  }
  if (individual) {
    return isLoading ? (
      <div className="flex items-center justify-center py-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando seus números...</div>
    ) : (
      <BoletimIndividual
        boletins={boletins} valores={valoresOperadores} detalhe={detalheOperador}
        operadorId={individual.operadorId} onOperador={individual.onOperador ?? (() => {})}
        fixo={!individual.podeTrocar}
        rotuloEquipe={setorAlvo ? `setor ${setorAlvo}` : "equipe"}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Filtros locais */}
      <Card>
        <CardContent className="pt-4 grid gap-3 md:grid-cols-4">
          <div className="space-y-1">
            <Label className="text-xs">Origem dos dados</Label>
            <Select value={source} onValueChange={(v) => setSource(v as DataSource)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="chat">Chat</SelectItem>
                <SelectItem value="atendimento">Atendimento</SelectItem>
                <SelectItem value="ambos">Ambos (consolidado)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Setor do operador</Label>
            <Select value={sector} onValueChange={setSector}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todos os setores</SelectItem>
                {(sectors as any[]).map((s) => (
                  <SelectItem key={s.id} value={s.name}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Categoria de chamado</Label>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Todas as categorias</SelectItem>
                {availableCategories.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Limite de ociosidade (min)</Label>
            <Input
              type="number"
              min={1}
              max={120}
              value={idleThresholdMin}
              onChange={(e) => setIdleThresholdMin(Math.max(1, Number(e.target.value) || 10))}
            />
          </div>
        </CardContent>
      </Card>

      {sector === "__all__" && porSetor.length > 0 && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Users className="h-4 w-4" /> Desempenho por setor</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            <TableToolbar state={tSetor.tabela} fileName="desempenho-por-setor" semColunas count={tSetor.tabela.filteredRows.length} />
            <Table>
              <TableHeader><TableRow>
                <TableHead>{tSetor.th("setor")}</TableHead><TableHead className="text-right">{tSetor.th("operadores")}</TableHead><TableHead className="text-right">{tSetor.th("resolvidos")}</TableHead>
                <TableHead className="text-right">{tSetor.th("porOperador")}</TableHead><TableHead className="text-right">{tSetor.th("tma")}</TableHead><TableHead className="text-right">{tSetor.th("csat")}</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {tSetor.tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>}
                {tSetor.paginacao.linhas.map((r) => (
                  <TableRow key={r.setor} className="cursor-pointer hover:bg-muted/50" onClick={() => setSector(r.setor)} title="Ver só este setor">
                    <TableCell className="font-medium">{r.setor}</TableCell>
                    <TableCell className="text-right">{r.operadores}</TableCell>
                    <TableCell className="text-right">{r.resolvidos}</TableCell>
                    <TableCell className="text-right">{r.operadores ? Math.round(r.resolvidos / r.operadores) : 0}</TableCell>
                    <TableCell className="text-right">{r.tma != null ? formatDuration(r.tma) : "—"}</TableCell>
                    <TableCell className="text-right">{r.csat != null ? r.csat.toFixed(1) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination state={tSetor.paginacao} />
            <p className="mt-2 text-xs text-muted-foreground">Setor do operador em Configurações › Usuários. Clique num setor para ver só ele.</p>
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue="equipe">
        <TabsList className="print:hidden">
          <TabsTrigger value="equipe">Equipe</TabsTrigger>
          <TabsTrigger value="individual">Individual</TabsTrigger>
          <TabsTrigger value="comparativo">Comparativo</TabsTrigger>
        </TabsList>
        <TabsContent value="individual" className="mt-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando métricas...</div>
          ) : (
            <BoletimIndividual boletins={boletins} valores={valoresOperadores} detalhe={detalheOperador} operadorId={operadorBoletim} onOperador={setOperadorBoletim} />
          )}
        </TabsContent>
        <TabsContent value="comparativo" className="mt-4">
          {isLoading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando métricas...</div>
          ) : (
            <ComparativoOperadores boletins={boletins} valores={valoresOperadores} pesos={pesos} onPesos={setPesos} setoresPorOperador={setoresPorOperador} />
          )}
        </TabsContent>
        <TabsContent value="equipe" className="mt-4 space-y-4">
      {isLoading ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin mr-2" /> Carregando métricas...
        </div>
      ) : (
        <>
          {/* 1. Ranking TMPR */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-500" />
                Ranking de Operadores — Tempo Médio de Primeira Resposta (TMPR)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {tmprChart.length > 0 && (
                <ChartFrame bare title="Ranking TMPR" data={tmprChart as any} filename="ranking-tmpr">
                  <ChartContainer config={chartConfig} className="h-[280px] w-full">
                    <BarChart data={tmprChart} layout="vertical" margin={{ left: 80 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: 10 }} width={120} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="minutes" fill="var(--color-minutes)" radius={[0, 2, 2, 0]} />
                    </BarChart>
                  </ChartContainer>
                </ChartFrame>
              )}

              <TableToolbar state={tTmpr.tabela} fileName="ranking-tmpr" semColunas count={tTmpr.tabela.filteredRows.length} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>{tTmpr.th("operador")}</TableHead>
                    <TableHead>{tTmpr.th("tmpr")}</TableHead>
                    <TableHead>{tTmpr.th("chats")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tTmpr.tabela.filteredRows.length === 0 ? (
                    <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                  ) : tTmpr.paginacao.linhas.map((r) => (
                    <TableRow key={r.operatorId}>
                      <TableCell className="font-mono">{tmpr.indexOf(r) + 1}</TableCell>
                      <TableCell>{r.operatorName}</TableCell>
                      <TableCell>{formatDuration(r.avgMs)}</TableCell>
                      <TableCell>{r.chatsAnalyzed}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination state={tTmpr.paginacao} />
            </CardContent>
          </Card>

          {/* 2. Ociosidade */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Clock className="h-4 w-4 text-orange-500" />
                Análise de Ociosidade (espera &gt; {idleThresholdMin} min)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <TableToolbar state={tOcio.tabela} fileName="ociosidade-operadores" semColunas count={tOcio.tabela.filteredRows.length} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tOcio.th("operador")}</TableHead>
                    <TableHead>{tOcio.th("total")}</TableHead>
                    <TableHead>{tOcio.th("ociosos")}</TableHead>
                    <TableHead>{tOcio.th("taxa")}</TableHead>
                    <TableHead>{tOcio.th("espera")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tOcio.tabela.filteredRows.length === 0 ? (
                    <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                  ) : tOcio.paginacao.linhas.map((r) => (
                    <TableRow key={r.operatorId}>
                      <TableCell>{r.operatorName}</TableCell>
                      <TableCell>{r.totalChats}</TableCell>
                      <TableCell>{r.idleChats}</TableCell>
                      <TableCell>
                        <Badge variant={r.idleRate > 0.3 ? "destructive" : r.idleRate > 0.1 ? "secondary" : "outline"}>
                          {formatPct(r.idleRate)}
                        </Badge>
                      </TableCell>
                      <TableCell>{formatDuration(r.avgIdleMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination state={tOcio.paginacao} />
            </CardContent>
          </Card>

          {/* 3. Produtividade */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-500" />
                Produtividade — Volume Concluído & TMA
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <TableToolbar state={tProd.tabela} fileName="produtividade-operadores" semColunas count={tProd.tabela.filteredRows.length} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tProd.th("operador")}</TableHead>
                    <TableHead>{tProd.th("volume")}</TableHead>
                    <TableHead>{tProd.th("tma")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tProd.tabela.filteredRows.length === 0 ? (
                    <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                  ) : tProd.paginacao.linhas.map((r) => (
                    <TableRow key={r.operatorId}>
                      <TableCell>{r.operatorName}</TableCell>
                      <TableCell>{r.resolved}</TableCell>
                      <TableCell>{formatDuration(r.tmaMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination state={tProd.paginacao} />
            </CardContent>
          </Card>

          {/* 4. Gargalos */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-500" />
                Gargalos por Setor / Categoria
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {bottleneckChart.length > 0 && (
                <ChartFrame bare title="Gargalos por setor/categoria" data={bottleneckChart as any} filename="gargalos">
                  <ChartContainer config={chartConfig} className="h-[280px] w-full">
                    <BarChart data={bottleneckChart} layout="vertical" margin={{ left: 120 }}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: 10 }} width={160} />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="hours" fill="var(--color-hours)" radius={[0, 2, 2, 0]} />
                    </BarChart>
                  </ChartContainer>
                </ChartFrame>
              )}

              <TableToolbar state={tGarg.tabela} fileName="gargalos-setor-categoria" semColunas count={tGarg.tabela.filteredRows.length} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tGarg.th("setor")}</TableHead>
                    <TableHead>{tGarg.th("categoria")}</TableHead>
                    <TableHead>{tGarg.th("volume")}</TableHead>
                    <TableHead>{tGarg.th("aberto")}</TableHead>
                    <TableHead>{tGarg.th("finalizados")}</TableHead>
                    <TableHead>{tGarg.th("tma")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tGarg.tabela.filteredRows.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                  ) : tGarg.paginacao.linhas.map((b, i) => (
                    <TableRow key={i}>
                      <TableCell>{b.sector}</TableCell>
                      <TableCell className="flex items-center gap-2">
                        {b.category}
                        {b.isBottleneck && <Badge variant="destructive">Gargalo</Badge>}
                      </TableCell>
                      <TableCell>{b.total}</TableCell>
                      <TableCell>{b.open}</TableCell>
                      <TableCell>{b.finalized}</TableCell>
                      <TableCell>{formatDuration(b.tmaMs)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination state={tGarg.paginacao} />
            </CardContent>
          </Card>

          {/* 5. Planos de Ação */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Target className="h-4 w-4 text-primary" />
                Plano de Ação Individual — Top 3 com pior taxa de ociosidade
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              {plans.length === 0 ? (
                <div className="col-span-full text-center text-muted-foreground py-6">
                  Sem dados suficientes para gerar planos.
                </div>
              ) : plans.map((p) => (
                <Card key={p.operatorId} className="border-primary/20">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">{p.operatorName}</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="destructive">Ociosidade {formatPct(p.metrics.idleRate)}</Badge>
                      <Badge variant="secondary">TMPR {formatDuration(p.metrics.tmprMs)}</Badge>
                      <Badge variant="secondary">TMA {formatDuration(p.metrics.tmaMs)}</Badge>
                    </div>
                    <ul className="space-y-2">
                      {p.actions.map((a, idx) => (
                        <li key={idx} className="flex gap-2">
                          <ListChecks className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
                          <span>{a}</span>
                        </li>
                      ))}
                    </ul>
                    <Button size="sm" className="w-full" onClick={() => registerPlan(p)}>
                      Registrar plano
                    </Button>
                  </CardContent>
                </Card>
              ))}
            </CardContent>
          </Card>

          {/* 6. Atraso & Silêncio */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Volume2 className="h-4 w-4 text-amber-600" />
                Atraso de Início & Silêncio em Abertos
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Abertos parados (&gt; {idleThresholdMin} min)</p>
                  <p className="text-2xl font-bold">{silence.silentCount} <span className="text-xs text-muted-foreground font-normal">/ {silence.totalOpen}</span></p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Silêncio médio</p>
                  <p className="text-2xl font-bold">{formatDuration(silence.avgSilenceMs)}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Silêncio p90</p>
                  <p className="text-2xl font-bold">{formatDuration(silence.p90SilenceMs)}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Atraso médio (1ª ação)</p>
                  <p className="text-2xl font-bold">
                    {startDelay.length ? formatDuration(startDelay.reduce((s, r) => s + r.avgMs, 0) / startDelay.length) : "—"}
                  </p>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <p className="text-xs font-medium mb-2">Atraso de início por operador</p>
                  <TableToolbar state={tAtraso.tabela} fileName="atraso-inicio-operadores" semColunas count={tAtraso.tabela.filteredRows.length} />
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tAtraso.th("operador")}</TableHead>
                        <TableHead>{tAtraso.th("medio")}</TableHead>
                        <TableHead>{tAtraso.th("p90")}</TableHead>
                        <TableHead>{tAtraso.th("itens")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {tAtraso.tabela.filteredRows.length === 0 ? (
                        <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                      ) : tAtraso.paginacao.linhas.map((r) => (
                        <TableRow key={r.operatorId}>
                          <TableCell>{r.operatorName}</TableCell>
                          <TableCell>{formatDuration(r.avgMs)}</TableCell>
                          <TableCell>{formatDuration(r.p90Ms)}</TableCell>
                          <TableCell>{r.itemsAnalyzed}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePagination state={tAtraso.paginacao} />
                </div>

                <div>
                  <p className="text-xs font-medium mb-2">Silêncio em abertos por operador</p>
                  <TableToolbar state={tSilencio.tabela} fileName="silencio-abertos-operadores" semColunas count={tSilencio.tabela.filteredRows.length} />
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tSilencio.th("operador")}</TableHead>
                        <TableHead>{tSilencio.th("parados")}</TableHead>
                        <TableHead>{tSilencio.th("medio")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {tSilencio.tabela.filteredRows.length === 0 ? (
                        <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                      ) : tSilencio.paginacao.linhas.map((r) => (
                        <TableRow key={r.operatorId || "none"}>
                          <TableCell>{r.operatorName}</TableCell>
                          <TableCell>
                            <Badge variant={r.silentCount > 3 ? "destructive" : "secondary"}>{r.silentCount}</Badge>
                          </TableCell>
                          <TableCell>{formatDuration(r.avgSilenceMs)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePagination state={tSilencio.paginacao} />
                </div>
              </div>

              {silence.topSilent.length > 0 && (
                <div>
                  <p className="text-xs font-medium mb-2">Chamados mais silenciosos agora</p>
                  <TableToolbar state={tTopSilencio.tabela} fileName="chamados-mais-silenciosos" semColunas count={tTopSilencio.tabela.filteredRows.length} />
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tTopSilencio.th("tipo")}</TableHead>
                        <TableHead>{tTopSilencio.th("setor")}</TableHead>
                        <TableHead>{tTopSilencio.th("operador")}</TableHead>
                        <TableHead>{tTopSilencio.th("parado")}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {tTopSilencio.tabela.filteredRows.length === 0 && (
                        <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                      )}
                      {tTopSilencio.paginacao.linhas.map((it) => (
                        <TableRow key={it.kind + it.id}>
                          <TableCell><Badge variant="outline">{it.kind === "chat" ? "Chat" : "Atend."}</Badge></TableCell>
                          <TableCell>{it.sector || "—"}</TableCell>
                          <TableCell>{it.operatorName}</TableCell>
                          <TableCell className="font-medium">{formatDuration(it.silenceMs)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <TablePagination state={tTopSilencio.paginacao} />
                </div>
              )}
            </CardContent>
          </Card>

          {/* 7. Padrão de finalização */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-blue-500" />
                Padrão de Finalização (hora do dia)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Total finalizado</p>
                  <p className="text-2xl font-bold">{closing.totalClosed}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">% nos últimos 30 min do expediente</p>
                  <p className="text-2xl font-bold">
                    <Badge variant={closing.lastWindowPct > 0.2 ? "destructive" : closing.lastWindowPct > 0.1 ? "secondary" : "outline"}>
                      {formatPct(closing.lastWindowPct)}
                    </Badge>
                  </p>
                </div>
              </div>
              <ChartFrame
                bare
                title="Fechamentos por hora"
                data={closing.buckets.map((b) => ({ Hora: `${b.hour.toString().padStart(2, "0")}h`, Quantidade: b.count })) as any}
                filename="fechamentos-por-hora"
              >
                <ChartContainer config={chartConfig} className="h-[240px] w-full">
                  <BarChart data={closing.buckets.map((b) => ({ name: `${b.hour.toString().padStart(2, "0")}h`, qtd: b.count }))}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Bar dataKey="qtd" fill="hsl(var(--chart-3))" radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ChartContainer>
              </ChartFrame>

            </CardContent>
          </Card>

          {/* 8. Qualidade */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Star className="h-4 w-4 text-yellow-500" />
                Qualidade — CSAT & Reabertura
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <TableToolbar state={tQualidade.tabela} fileName="qualidade-operadores" semColunas count={tQualidade.tabela.filteredRows.length} />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{tQualidade.th("operador")}</TableHead>
                    <TableHead>{tQualidade.th("finalizados")}</TableHead>
                    <TableHead>{tQualidade.th("reabertos")}</TableHead>
                    <TableHead>{tQualidade.th("taxa")}</TableHead>
                    <TableHead>{tQualidade.th("csat")}</TableHead>
                    <TableHead>{tQualidade.th("respostas")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tQualidade.tabela.filteredRows.length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                  ) : tQualidade.paginacao.linhas.map((r) => (
                    <TableRow key={r.operatorId}>
                      <TableCell>{r.operatorName}</TableCell>
                      <TableCell>{r.resolved}</TableCell>
                      <TableCell>{r.reopened}</TableCell>
                      <TableCell>
                        <Badge variant={r.reopenRate > 0.15 ? "destructive" : r.reopenRate > 0.05 ? "secondary" : "outline"}>
                          {formatPct(r.reopenRate)}
                        </Badge>
                      </TableCell>
                      <TableCell>{r.csatCount > 0 ? r.csatAvg.toFixed(2) : "—"}</TableCell>
                      <TableCell>{r.csatCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination state={tQualidade.paginacao} />
            </CardContent>
          </Card>

          {/* 9. Diagnóstico de Equipe */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                Diagnóstico de Equipe — “Preciso desta equipe?”
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Total resolvido no período</p>
                  <p className="text-2xl font-bold">{diagnostic.totalResolved}</p>
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Concentração top‑3</p>
                  <p className="text-2xl font-bold">
                    <Badge variant={diagnostic.top3Share > 0.7 ? "destructive" : "secondary"}>
                      {formatPct(diagnostic.top3Share)}
                    </Badge>
                  </p>
                  {diagnostic.top3Share > 0.7 && (
                    <p className="text-[10px] text-muted-foreground mt-1">Top‑3 fazem &gt; 70% do volume — possível overstaffing.</p>
                  )}
                </div>
                <div className="rounded-lg border p-3">
                  <p className="text-xs text-muted-foreground">Concentração top‑5</p>
                  <p className="text-2xl font-bold">{formatPct(diagnostic.top5Share)}</p>
                </div>
              </div>

              <div>
                <p className="text-xs font-medium mb-2">Rótulo por operador</p>
                <TableToolbar state={tDiag.tabela} fileName="diagnostico-equipe" semColunas count={tDiag.tabela.filteredRows.length} />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tDiag.th("operador")}</TableHead>
                      <TableHead>{tDiag.th("resolvidos")}</TableHead>
                      <TableHead>{tDiag.th("atraso")}</TableHead>
                      <TableHead>{tDiag.th("parados")}</TableHead>
                      <TableHead>{tDiag.th("csat")}</TableHead>
                      <TableHead>{tDiag.th("rotulo")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tDiag.tabela.filteredRows.length === 0 ? (
                      <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                    ) : tDiag.paginacao.linhas.map((r) => {
                      const variant: "default" | "destructive" | "secondary" | "outline" =
                        r.label === "Alto desempenho" ? "default" :
                        r.label === "Sobrecarregado" ? "destructive" :
                        r.label === "Subutilizado" ? "secondary" :
                        r.label === "Atenção" ? "destructive" : "outline";
                      return (
                        <TableRow key={r.operatorId}>
                          <TableCell>{r.operatorName}</TableCell>
                          <TableCell>{r.resolved}</TableCell>
                          <TableCell>{r.startDelayMs ? formatDuration(r.startDelayMs) : "—"}</TableCell>
                          <TableCell>{r.silentOpen}</TableCell>
                          <TableCell>{r.csatAvg > 0 ? r.csatAvg.toFixed(2) : "—"}</TableCell>
                          <TableCell><Badge variant={variant}>{r.label}</Badge></TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <TablePagination state={tDiag.paginacao} />
              </div>

              <div>
                <p className="text-xs font-medium mb-2">Throughput por setor (finalizados ÷ headcount)</p>
                <TableToolbar state={tThroughput.tabela} fileName="throughput-por-setor" semColunas count={tThroughput.tabela.filteredRows.length} />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tThroughput.th("setor")}</TableHead>
                      <TableHead>{tThroughput.th("finalizados")}</TableHead>
                      <TableHead>{tThroughput.th("headcount")}</TableHead>
                      <TableHead>{tThroughput.th("porOperador")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tThroughput.tabela.filteredRows.length === 0 ? (
                      <TableRow><TableCell colSpan={4} className="text-center text-muted-foreground">Sem dados</TableCell></TableRow>
                    ) : tThroughput.paginacao.linhas.map((r) => (
                      <TableRow key={r.sector}>
                        <TableCell>{r.sector}</TableCell>
                        <TableCell>{r.resolved}</TableCell>
                        <TableCell>{r.headcount || "—"}</TableCell>
                        <TableCell className="font-medium">{r.perHead > 0 ? r.perHead.toFixed(1) : "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <TablePagination state={tThroughput.paginacao} />
              </div>
            </CardContent>
          </Card>
        </>
      )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
