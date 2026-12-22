import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertCircle,
  TrendingUp,
  TrendingDown,
  Building2,
  Repeat,
  DollarSign,
  Loader2,
  FileSpreadsheet,
} from "lucide-react";
import { ReportKpiCard } from "./report-kpi-card";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";
import { exportToCSV } from "./export-utils";
import {
  usePurchaseFlowConfig,
  usePurchaseSuppliers,
  usePurchaseItems,
} from "@/hooks/use-purchase-requests";

interface Props {
  dateFrom: string;
  dateTo: string;
}

interface HistoryRow {
  id: string;
  ticket_id: string;
  item_id: string | null;
  item_name: string;
  quantity: number;
  unit_price: number;
  created_at: string;
  supplier_id: string | null;
  supplier_name: string | null;
}

function formatBRL(v: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v || 0);
}

export function PurchaseReportTab({ dateFrom, dateTo }: Props) {
  const { data: cfg } = usePurchaseFlowConfig();
  const { data: suppliers = [] } = usePurchaseSuppliers();
  const { data: catalog = [] } = usePurchaseItems(false);
  const [itemFilter, setItemFilter] = useState<string>("all");
  const [supplierFilter, setSupplierFilter] = useState<string>("all");
  const threshold = cfg?.price_variation_threshold ?? 10;

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["purchase-report", dateFrom, dateTo],
    queryFn: async (): Promise<HistoryRow[]> => {
      const { data, error } = await supabase
        .from("v_purchase_item_history" as any)
        .select("*")
        .gte("created_at", dateFrom)
        .lte("created_at", dateTo + "T23:59:59")
        .gt("unit_price", 0)
        .order("created_at", { ascending: false })
        .limit(5000);
      if (error) throw error;
      return (data || []) as any;
    },
  });

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (itemFilter !== "all" && r.item_name !== itemFilter) return false;
      if (supplierFilter !== "all" && r.supplier_id !== supplierFilter) return false;
      return true;
    });
  }, [rows, itemFilter, supplierFilter]);

  // Agregação por item
  const byItem = useMemo(() => {
    const map = new Map<string, {
      name: string;
      occurrences: number;
      qty: number;
      total: number;
      prices: number[];
      lastDate: string;
      lastPrice: number;
      lastSupplier: string;
      suppliers: Set<string>;
    }>();
    // sort by date asc to find first/last
    const sorted = [...filtered].sort(
      (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    );
    for (const r of sorted) {
      const key = r.item_name.toLowerCase();
      const e = map.get(key) || {
        name: r.item_name,
        occurrences: 0,
        qty: 0,
        total: 0,
        prices: [],
        lastDate: r.created_at,
        lastPrice: r.unit_price,
        lastSupplier: r.supplier_name || "Sem fornecedor",
        suppliers: new Set<string>(),
      };
      e.occurrences += 1;
      e.qty += Number(r.quantity);
      e.total += Number(r.unit_price) * Number(r.quantity);
      e.prices.push(Number(r.unit_price));
      e.lastDate = r.created_at;
      e.lastPrice = Number(r.unit_price);
      e.lastSupplier = r.supplier_name || "Sem fornecedor";
      e.suppliers.add(r.supplier_name || "Sem fornecedor");
      map.set(key, e);
    }
    return Array.from(map.values()).map((e) => {
      const min = Math.min(...e.prices);
      const max = Math.max(...e.prices);
      const avg = e.prices.reduce((a, b) => a + b, 0) / e.prices.length;
      const variation = avg > 0 ? ((e.lastPrice - avg) / avg) * 100 : 0;
      const saving = e.lastPrice < avg ? (avg - e.lastPrice) * e.qty : 0;
      const inflation = variation > threshold;
      return { ...e, min, max, avg, variation, saving, inflation };
    });
  }, [filtered, threshold]);

  // Frequência (últimos 30 dias)
  const frequency = useMemo(() => {
    const thirtyAgo = Date.now() - 30 * 24 * 3600 * 1000;
    const map = new Map<string, { name: string; count: number }>();
    for (const r of filtered) {
      if (new Date(r.created_at).getTime() < thirtyAgo) continue;
      const key = r.item_name.toLowerCase();
      const e = map.get(key) || { name: r.item_name, count: 0 };
      e.count += 1;
      map.set(key, e);
    }
    return Array.from(map.values())
      .filter((e) => e.count >= 3)
      .sort((a, b) => b.count - a.count);
  }, [filtered]);

  // Concentração de fornecedores
  const supplierConcentration = useMemo(() => {
    const map = new Map<string, { name: string; total: number }>();
    let grand = 0;
    for (const r of filtered) {
      const id = r.supplier_id || "__none__";
      const name = r.supplier_name || "Sem fornecedor";
      const v = Number(r.unit_price) * Number(r.quantity);
      const e = map.get(id) || { name, total: 0 };
      e.total += v;
      map.set(id, e);
      grand += v;
    }
    return Array.from(map.values())
      .map((e) => ({ ...e, share: grand > 0 ? (e.total / grand) * 100 : 0 }))
      .sort((a, b) => b.total - a.total);
  }, [filtered]);

  const totalSpend = useMemo(
    () => filtered.reduce((acc, r) => acc + Number(r.unit_price) * Number(r.quantity), 0),
    [filtered]
  );
  const totalSaving = useMemo(
    () => byItem.reduce((acc, e) => acc + e.saving, 0),
    [byItem]
  );
  const inflationCount = useMemo(
    () => byItem.filter((e) => e.inflation).length,
    [byItem]
  );

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString("pt-BR");
    } catch {
      return "—";
    }
  };

  const handleExportCSV = () => {
    const data = byItem.map((e) => ({
      Item: e.name,
      "Nº compras": e.occurrences,
      "Qtd. total": e.qty,
      "Última compra": formatDate(e.lastDate),
      "Fornecedor (última)": e.lastSupplier,
      "Fornecedores no período": Array.from(e.suppliers).join(" | "),
      "Último preço": e.lastPrice.toFixed(2),
      "Mín.": e.min.toFixed(2),
      "Máx.": e.max.toFixed(2),
      "Média": e.avg.toFixed(2),
      "Variação %": e.variation.toFixed(1),
      "Saving": e.saving.toFixed(2),
      "Alerta inflação": e.inflation ? "Sim" : "Não",
    }));
    exportToCSV(data, `compras-${dateFrom}-a-${dateTo}`);
  };

  // Filtros por coluna + páginas 50/100/Todos
  type LinhaItem = (typeof byItem)[number];
  const colunasItem = useMemo<TableColumn<LinhaItem>[]>(() => [
    { id: "item", label: "Item", value: (e) => e.name },
    { id: "compras", label: "Nº compras", value: (e) => e.occurrences, kind: "number" },
    { id: "qtd", label: "Qtd. total", value: (e) => e.qty, kind: "number" },
    { id: "ultima_compra", label: "Última compra", value: (e) => formatDate(e.lastDate), range: (e) => e.lastDate?.slice(0, 10), kind: "date" },
    { id: "fornecedor", label: "Fornecedor", value: (e) => e.lastSupplier },
    { id: "min", label: "Mín.", value: (e) => Number(e.min.toFixed(2)), kind: "number" },
    { id: "med", label: "Méd.", value: (e) => Number(e.avg.toFixed(2)), kind: "number" },
    { id: "max", label: "Máx.", value: (e) => Number(e.max.toFixed(2)), kind: "number" },
    { id: "ultima", label: "Última", value: (e) => Number(e.lastPrice.toFixed(2)), kind: "number" },
    { id: "variacao", label: "Variação (%)", value: (e) => Number(e.variation.toFixed(1)), kind: "number" },
  ], []);
  const tabelaItem = useTableColumns("relatorios-compras-variacao", colunasItem, byItem);
  const paginacaoItem = usePagination(tabelaItem.filteredRows, { storageKey: "relatorios-compras-variacao", resetKeys: [tabelaItem.filters, byItem] });
  const thItem = (id: string) => <ColumnFilterHeader column={colunasItem.find((c) => c.id === id)!} state={tabelaItem} />;

  type LinhaFreq = (typeof frequency)[number];
  const colunasFreq = useMemo<TableColumn<LinhaFreq>[]>(() => [
    { id: "item", label: "Item", value: (f) => f.name },
    { id: "compras", label: "Compras (30d)", value: (f) => f.count, kind: "number" },
    { id: "sugestao", label: "Sugestão", value: (f) => (f.count >= 5 ? "Considere comprar em volume maior — economia em frete e preço unitário." : "Frequência moderada.") },
  ], []);
  const tabelaFreq = useTableColumns("relatorios-compras-frequencia", colunasFreq, frequency);
  const paginacaoFreq = usePagination(tabelaFreq.filteredRows, { storageKey: "relatorios-compras-frequencia", resetKeys: [tabelaFreq.filters, frequency] });
  const thFreq = (id: string) => <ColumnFilterHeader column={colunasFreq.find((c) => c.id === id)!} state={tabelaFreq} />;

  type LinhaForn = (typeof supplierConcentration)[number];
  const colunasForn = useMemo<TableColumn<LinhaForn>[]>(() => [
    { id: "fornecedor", label: "Fornecedor", value: (f) => f.name },
    { id: "volume", label: "Volume (R$)", value: (f) => Number(f.total.toFixed(2)), kind: "number" },
    { id: "share", label: "% do total", value: (f) => Number(f.share.toFixed(1)), kind: "number" },
    { id: "risco", label: "Risco", value: (f) => (f.share > 70 ? "Alta dependência" : "OK") },
  ], []);
  const tabelaForn = useTableColumns("relatorios-compras-fornecedores", colunasForn, supplierConcentration);
  const paginacaoForn = usePagination(tabelaForn.filteredRows, { storageKey: "relatorios-compras-fornecedores", resetKeys: [tabelaForn.filters, supplierConcentration] });
  const thForn = (id: string) => <ColumnFilterHeader column={colunasForn.find((c) => c.id === id)!} state={tabelaForn} />;

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <ReportKpiCard
          title="Gasto total no período"
          value={formatBRL(totalSpend)}
          icon={DollarSign}
          subtitle={`${filtered.length} compras`}
        />
        <ReportKpiCard
          title="Saving acumulado"
          value={formatBRL(totalSaving)}
          icon={TrendingDown}
          subtitle="vs. média histórica do item"
        />
        <ReportKpiCard
          title="Itens com alerta de inflação"
          value={inflationCount}
          icon={AlertCircle}
          subtitle={`acima de +${threshold}%`}
        />
      </div>

      {/* Filtros */}
      <Card>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-xs">Item</Label>
              <Select value={itemFilter} onValueChange={setItemFilter}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os itens</SelectItem>
                  {catalog.map((c) => (
                    <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Fornecedor</Label>
              <Select value={supplierFilter} onValueChange={setSupplierFilter}>
                <SelectTrigger className="h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os fornecedores</SelectItem>
                  {suppliers.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end gap-2">
              <Button variant="outline" size="sm" onClick={handleExportCSV} className="gap-1">
                <FileSpreadsheet className="h-4 w-4" /> CSV
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {isLoading ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          {/* Variação de preço */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <TrendingUp className="h-4 w-4" /> Variação de preço por item
              </CardTitle>
            </CardHeader>
            <CardContent>
              {byItem.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Sem dados de compra no período.
                </p>
              ) : (<div className="space-y-2">
                <TableToolbar state={tabelaItem} fileName={`compras-variacao-${dateFrom}-a-${dateTo}`} semColunas count={tabelaItem.filteredRows.length} />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{thItem("item")}</TableHead>
                      <TableHead className="text-right">{thItem("compras")}</TableHead>
                      <TableHead className="text-right">{thItem("qtd")}</TableHead>
                      <TableHead>{thItem("ultima_compra")}</TableHead>
                      <TableHead>{thItem("fornecedor")}</TableHead>
                      <TableHead className="text-right">{thItem("min")}</TableHead>
                      <TableHead className="text-right">{thItem("med")}</TableHead>
                      <TableHead className="text-right">{thItem("max")}</TableHead>
                      <TableHead className="text-right">{thItem("ultima")}</TableHead>
                      <TableHead className="text-right">{thItem("variacao")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tabelaItem.filteredRows.length === 0 && (
                      <TableRow><TableCell colSpan={10} className="text-center text-sm text-muted-foreground py-4">Nenhum item com esses filtros.</TableCell></TableRow>
                    )}
                    {paginacaoItem.linhas.map((e) => {
                      const above = e.variation > 0;
                      const exceeds = Math.abs(e.variation) > threshold;
                      const cls = !exceeds
                        ? ""
                        : above
                        ? "bg-red-50"
                        : "bg-emerald-50";
                      return (
                        <TableRow key={e.name} className={cls}>
                          <TableCell className="font-medium">{e.name}</TableCell>
                          <TableCell className="text-right">{e.occurrences}</TableCell>
                          <TableCell className="text-right tabular-nums">{e.qty}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{formatDate(e.lastDate)}</TableCell>
                          <TableCell className="text-xs">
                            {e.lastSupplier}
                            {e.suppliers.size > 1 && (
                              <span className="text-muted-foreground ml-1">+{e.suppliers.size - 1}</span>
                            )}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{formatBRL(e.min)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatBRL(e.avg)}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatBRL(e.max)}</TableCell>
                          <TableCell className="text-right tabular-nums font-medium">{formatBRL(e.lastPrice)}</TableCell>
                          <TableCell className="text-right">
                            <Badge
                              variant="outline"
                              className={
                                exceeds
                                  ? above
                                    ? "bg-red-100 text-red-800 border-red-200"
                                    : "bg-emerald-100 text-emerald-800 border-emerald-200"
                                  : ""
                              }
                            >
                              {above ? "+" : ""}{e.variation.toFixed(1)}%
                            </Badge>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <TablePagination state={paginacaoItem} />
              </div>)}
            </CardContent>
          </Card>

          {/* Frequência */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Repeat className="h-4 w-4" /> Frequência de compra (últimos 30 dias)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {frequency.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Nenhum item com 3+ compras nos últimos 30 dias.
                </p>
              ) : (<div className="space-y-2">
                <TableToolbar state={tabelaFreq} fileName={`compras-frequencia-${dateFrom}-a-${dateTo}`} semColunas count={tabelaFreq.filteredRows.length} />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{thFreq("item")}</TableHead>
                      <TableHead className="text-right">{thFreq("compras")}</TableHead>
                      <TableHead>{thFreq("sugestao")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tabelaFreq.filteredRows.length === 0 && (
                      <TableRow><TableCell colSpan={3} className="text-center text-sm text-muted-foreground py-4">Nenhum item com esses filtros.</TableCell></TableRow>
                    )}
                    {paginacaoFreq.linhas.map((f) => (
                      <TableRow key={f.name} className={f.count >= 5 ? "bg-amber-50" : ""}>
                        <TableCell className="font-medium">{f.name}</TableCell>
                        <TableCell className="text-right">{f.count}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {f.count >= 5
                            ? "Considere comprar em volume maior — economia em frete e preço unitário."
                            : "Frequência moderada."}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <TablePagination state={paginacaoFreq} />
              </div>)}
            </CardContent>
          </Card>

          {/* Concentração de fornecedores */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="h-4 w-4" /> Concentração de fornecedores
              </CardTitle>
            </CardHeader>
            <CardContent>
              {supplierConcentration.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  Sem dados.
                </p>
              ) : (<div className="space-y-2">
                <TableToolbar state={tabelaForn} fileName={`compras-fornecedores-${dateFrom}-a-${dateTo}`} semColunas count={tabelaForn.filteredRows.length} />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{thForn("fornecedor")}</TableHead>
                      <TableHead className="text-right">{thForn("volume")}</TableHead>
                      <TableHead className="text-right">{thForn("share")}</TableHead>
                      <TableHead>{thForn("risco")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {tabelaForn.filteredRows.length === 0 && (
                      <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground py-4">Nenhum fornecedor com esses filtros.</TableCell></TableRow>
                    )}
                    {paginacaoForn.linhas.map((s) => {
                      const high = s.share > 70;
                      return (
                        <TableRow key={s.name} className={high ? "bg-red-50" : ""}>
                          <TableCell className="font-medium">{s.name}</TableCell>
                          <TableCell className="text-right tabular-nums">{formatBRL(s.total)}</TableCell>
                          <TableCell className="text-right tabular-nums">{s.share.toFixed(1)}%</TableCell>
                          <TableCell>
                            {high ? (
                              <Badge variant="outline" className="bg-red-100 text-red-800 border-red-200">
                                <AlertCircle className="h-3 w-3 mr-1" /> Alta dependência
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground">OK</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                <TablePagination state={paginacaoForn} />
              </div>)}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
