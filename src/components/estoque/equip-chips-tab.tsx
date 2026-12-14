import { useEffect, useMemo, useState } from "react";
import { useMovimentacoesItem } from "@/components/estoque/movimentacoes-item-dialog";
import { ChipFornecedoresDialog, useFornecedoresChip } from "@/components/estoque/chip-fornecedores-dialog";
import { fornecedorDoChip, iccidDe, separarChip } from "@/lib/chip-fornecedor";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Link2, Unlink, Package, X, Search, Wifi, Pencil, Cpu, PackageCheck, UserMinus } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { sincronizarComSeuInstalador } from "@/lib/disponibilidade-sync";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { chaveSerie, tecnicoNoEstoque } from "@/lib/disponibilidade";
import { sincronizarDevolucoesSeuInstalador } from "@/lib/seu-instalador.functions";
import { computeKpis, summaryByModel, isReady, hasTecnico, hasChip, normStatus } from "@/lib/estoque-kpis";
import { vincularPlaca, desvincularChip, vincularChip, mapaPlacasEquipamentos } from "@/lib/estoque.functions";
import { cellText, type TableColumn } from "@/lib/table-columns";
import { colunasEquipamento, nomeTecnico } from "@/lib/estoque-colunas";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";

export type Row = { codigo: number; serie: string | null; equipamento: string | null; raw: any; placa?: string | null; clienteVeiculo?: string | null; fornecedorChip?: string; operadoraChip?: string; acessorios?: string };

export type PlacaInfo = { placa: string; cliente: string | null; secundario: boolean };

/** Placa de cada equipamento, lida dos veículos do GSystem (chave: código, série ou IMEI em minúsculas). */
export function usePlacaMap() {
  const fn = useServerFn(mapaPlacasEquipamentos);
  const { data, isLoading } = useQuery({
    queryKey: ["estoque-placas"],
    queryFn: async () => (await fn()) as { equip: string; placa: string; cliente: string | null; secundario: boolean }[],
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const map = useMemo(() => {
    const m = new Map<string, PlacaInfo>();
    for (const it of data ?? []) {
      const k = it.equip.trim().toLowerCase();
      if (k && !m.has(k)) m.set(k, { placa: it.placa, cliente: it.cliente, secundario: it.secundario });
    }
    return m;
  }, [data]);
  return { map, isLoading };
}

export function placaOf(map: Map<string, PlacaInfo>, ids: unknown[]): PlacaInfo | null {
  for (const id of ids) {
    const k = String(id ?? "").trim().toLowerCase();
    if (k && map.has(k)) return map.get(k)!;
  }
  return null;
}

const PAGE = 100;

function tecName(t: unknown): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  const o = t as any;
  return String(o.DisplayName ?? o.Nome ?? o.Name ?? "");
}

const COLUMNS: TableColumn<Row>[] = [
  ...colunasEquipamento<Row>((r) => r),
  { id: "acoes", label: "Ações", value: () => "", data: false },
];

/** Texto único de busca: ID, série/IMEI, chip, placa, cliente, técnico, modelo, status, plataforma e observação. */
export function searchText(r: Row): string {
  const x = r.raw ?? {};
  const parts = [r.codigo, r.serie, r.equipamento, x.Chip, r.placa, x.Placa, r.clienteVeiculo, x.Cliente, x.Empresa, tecName(x.Tecnico), x.Modelo, x.Status, x.Plataforma, x.Observacao];
  const base = parts.filter((p) => p != null && p !== "").map((p) => (typeof p === "object" ? JSON.stringify(p) : String(p))).join(" ");
  return `${base} ${base.replace(/[^0-9a-z]/gi, "")}`.toLowerCase();
}

export function matchesSearch(r: Row, q: string): boolean {
  const t = q.trim().toLowerCase();
  if (!t) return true;
  const hay = searchText(r);
  const compact = t.replace(/[^0-9a-z]/gi, "");
  return t.split(/\s+/).every((w) => hay.includes(w)) || (compact.length >= 3 && hay.includes(compact));
}

export async function fetchAll(): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("gsystem_equipamentos")
      .select("codigo, serie, equipamento, raw")
      .order("codigo", { ascending: false })
      .range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export type FiltroEquipChips = { status?: string; modelo?: string; tec?: string; n: number };

/**
 * Equipamentos do espelho do GSystem completados pelo Gestão (placa, fornecedor/operadora do chip, acessórios,
 * técnico escondido quando devolvido na base). Usado por todas as abas do Estoque.
 */
export function useEquipamentosCompletos() {
  const qc = useQueryClient();
  const { data: mirror = [], isLoading } = useQuery({ queryKey: ["estoque-equip-chips"], queryFn: fetchAll, staleTime: 60_000 });
  const { map: placaMap, isLoading: placasLoading } = usePlacaMap();
  const { data: mapaFornecedor = {} } = useFornecedoresChip();
  // Fornecedor gravado no cadastro de chips (planilha) vale mais que a regra por faixa de ICCID.
  // Também traz a operadora do chip (Vivo, Claro…), gravada no cadastro de chips.
  const { data: chipsPorIccid = { fornecedor: {}, operadora: {} } } = useQuery({
    queryKey: ["estoque-chips-fornecedor-operadora"],
    staleTime: 60_000,
    queryFn: async () => {
      const fornecedor: Record<string, string> = {};
      const operadora: Record<string, string> = {};
      for (let de = 0; ; de += 1000) {
        const { data } = await (supabase as any).from("estoque_chips").select("iccid, fornecedor, operadora").or("fornecedor.not.is.null,operadora.not.is.null").range(de, de + 999);
        for (const c of (data || []) as any[]) {
          if (c.fornecedor) fornecedor[c.iccid] = c.fornecedor;
          if (c.operadora) operadora[c.iccid] = c.operadora;
        }
        if (!data || data.length < 1000) break;
      }
      return { fornecedor, operadora };
    },
  });
  const fornecedorPorIccid = chipsPorIccid.fornecedor;
  const { data: kitPorEquip = {} } = useKitPorEquipamento();
  // Situação física (Disponibilidade): devolvido na base = sem técnico, mesmo que o GSystem ainda mostre.
  const { data: situacaoPorSerie = new Map<string, string>() } = useQuery({
    queryKey: ["estoque-disponibilidade-situacao"],
    staleTime: 60_000,
    queryFn: async () => {
      const m = new Map<string, string>();
      for (let de = 0; ; de += 1000) {
        const { data } = await (supabase as any).from("estoque_disponibilidade").select("serie, situacao").range(de, de + 999);
        for (const d of (data || []) as any[]) m.set(chaveSerie(d.serie), d.situacao);
        if (!data || data.length < 1000) break;
      }
      return m;
    },
  });
  // Ao abrir, traz as devoluções já aceitas no Seu Instalador (mesma rotina da Disponibilidade Física).
  const sincronizarDevolucoes = useServerFn(sincronizarDevolucoesSeuInstalador);
  useEffect(() => {
    sincronizarDevolucoes()
      .then((r) => { if (r?.novas) qc.invalidateQueries({ queryKey: ["estoque-disponibilidade-situacao"] }); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const rows = useMemo<Row[]>(() => mirror.map((r) => {
    const p = placaOf(placaMap, [r.codigo, r.equipamento, r.serie]);
    const situacao = situacaoPorSerie.get(chaveSerie(r.equipamento ?? r.serie)) ?? situacaoPorSerie.get(chaveSerie(r.serie));
    const tecnico = tecnicoNoEstoque(r.raw?.Tecnico, situacao);
    const raw = tecnico === (r.raw?.Tecnico ?? null) ? r.raw : { ...r.raw, Tecnico: null, TecnicoGsystem: r.raw?.Tecnico };
    return { ...r, raw, placa: p?.placa ?? r.raw?.Placa ?? null, clienteVeiculo: p?.cliente ?? null, fornecedorChip: fornecedorPorIccid[iccidDe(r.raw?.Chip)] || fornecedorDoChip(r.raw?.Chip, mapaFornecedor), operadoraChip: chipsPorIccid.operadora[iccidDe(r.raw?.Chip)] || r.raw?.Operadora || "", acessorios: textoKit(kitPorEquip[String(r.codigo)]) };
  }), [mirror, placaMap, mapaFornecedor, chipsPorIccid, kitPorEquip, situacaoPorSerie]);
  const porChave = useMemo(() => {
    const m = new Map<string, Row>();
    for (const r of rows) for (const v of [r.codigo, r.equipamento, r.serie]) {
      const k = chaveSerie(String(v ?? ""));
      if (k && !m.has(k)) m.set(k, r);
    }
    return m;
  }, [rows]);
  return { rows, porChave, isLoading, placasLoading, mapaFornecedor };
}

/** Equipamento completo por código, série ou IMEI. */
export function acharEquipamento(porChave: Map<string, Row>, ids: unknown[]): Row | null {
  for (const id of ids) {
    const k = chaveSerie(String(id ?? ""));
    if (k && porChave.has(k)) return porChave.get(k)!;
  }
  return null;
}

/** Célula padrão para colunas sem desenho próprio (texto do valor da coluna). */
export function celulaPadrao<T>(c: TableColumn<T>, linha: T): React.ReactNode {
  const t = cellText(c.value(linha));
  return <TableCell key={c.id} className="text-xs max-w-[220px] truncate" title={t}>{t || "—"}</TableCell>;
}

/**
 * modo "tabela": só a tabela (aba Equipamentos e Chips). modo "resumo": só os números e o resumo por modelo
 * (aba Resumo); clicar num número abre a tabela já filtrada (onFiltro).
 */
export function EquipChipsTab({ modo = "tabela", filtro, onFiltro }: {
  modo?: "tabela" | "resumo"; filtro?: FiltroEquipChips | null; onFiltro?: (f: Omit<FiltroEquipChips, "n">) => void;
} = {}) {
  const qc = useQueryClient();
  const { rows, isLoading, placasLoading, mapaFornecedor } = useEquipamentosCompletos();
  const [editarFornecedores, setEditarFornecedores] = useState(false);
  const mov = useMovimentacoesItem();
  const [q, setQ] = useState("");
  const [fStatus, setFStatus] = useState("all");
  const [fModelo, setFModelo] = useState("all");
  const [fTec, setFTec] = useState("all");
  const [page, setPage] = useState(0);

  // Esta aba mostra só equipamentos com chip; equipamento sem chip fica na aba Equipamentos e chip solto na aba Chips.
  const pairs = useMemo(() => rows.filter((r) => hasChip(r.raw ?? {})), [rows]);
  const raws = useMemo(() => pairs.map((r) => r.raw ?? {}), [pairs]);
  const kpis = useMemo(() => computeKpis(raws), [raws]);
  const summary = useMemo(() => summaryByModel(raws), [raws]);
  const statuses = useMemo(() => [...new Set(raws.map((r: any) => r.Status).filter(Boolean))].sort(), [raws]);
  const modelos = useMemo(() => [...new Set(raws.map((r: any) => r.Modelo).filter(Boolean))].sort(), [raws]);

  const filtered = useMemo(() => {
    return pairs.filter((r) => {
      const x = r.raw ?? {};
      if (!matchesSearch(r, q)) return false;
      if (fStatus === "pronto" && !isReady(x)) return false;
      if (fStatus !== "all" && fStatus !== "pronto" && x.Status !== fStatus) return false;
      if (fModelo !== "all" && x.Modelo !== fModelo) return false;
      if (fTec === "com" && !hasTecnico(x)) return false;
      if (fTec === "sem" && hasTecnico(x)) return false;
      return true;
    });
  }, [pairs, q, fStatus, fModelo, fTec]);

  const table = useTableColumns("estoque-equip-chips-v7", COLUMNS, filtered);
  const finalRows = table.filteredRows;
  useEffect(() => { setPage(0); }, [table.filters]);

  const pageRows = finalRows.slice(page * PAGE, (page + 1) * PAGE);
  const pages = Math.max(1, Math.ceil(finalRows.length / PAGE));
  const reset = () => setPage(0);
  useEffect(() => {
    if (!filtro) return;
    setQ(""); setFStatus(filtro.status ?? "all"); setFModelo(filtro.modelo ?? "all"); setFTec(filtro.tec ?? "all"); setPage(0);
  }, [filtro?.n]);
  const abrir = (f: Omit<FiltroEquipChips, "n">) => {
    if (modo === "resumo" && onFiltro) { onFiltro(f); return; }
    setFStatus(f.status ?? "all"); setFModelo(f.modelo ?? "all"); setFTec(f.tec ?? "all"); reset();
  };

  return (
    <div className="space-y-4">
      {modo === "resumo" && (<>
      <p className="text-sm text-muted-foreground">Equipamentos com chip no GSystem. Clique num número ou num modelo para abrir a lista em Equipamentos e Chips.</p>
      <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
        <Kpi label="Prontos para instalação" hint="Equipamento + chip" value={kpis.ready} onClick={() => abrir({ status: "pronto" })} />
        <Kpi label="Equipamentos com chip" value={pairs.length} onClick={() => abrir({})} />
        <Kpi label="Com técnicos" value={kpis.tecnico} onClick={() => abrir({ tec: "com" })} />
        <Kpi label="Vinculados em veículos" value={kpis.linked} onClick={() => abrir({ status: "Vinculado" })} />
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Disponíveis por modelo</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {summary.map((s) => (
            <button key={s.modelo} onClick={() => abrir({ modelo: s.modelo })}
              className="rounded-md border px-3 py-1.5 text-left text-xs hover:bg-muted">
              <div className="font-semibold">{s.modelo}</div>
              <div className="text-muted-foreground">{s.ready} prontos com chip</div>
            </button>
          ))}
          {!summary.length && !isLoading && <p className="text-sm text-muted-foreground">Nenhum equipamento disponível.</p>}
        </CardContent>
      </Card>
      </>)}
      {modo === "tabela" && (<>

      <Card>
        <CardContent className="p-3 grid gap-2 md:grid-cols-4 lg:grid-cols-8">
          <div className="relative md:col-span-2 lg:col-span-4">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Pesquisar ID, equipamento, número de série, chip, placa, cliente, técnico, modelo..." value={q} onChange={(e) => { setQ(e.target.value); reset(); }} />
          </div>
          <Select value={fStatus} onValueChange={(v) => { setFStatus(v); reset(); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              <SelectItem value="pronto">Prontos p/ instalação</SelectItem>
              {statuses.map((s: any) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={fModelo} onValueChange={(v) => { setFModelo(v); reset(); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos modelos</SelectItem>
              {modelos.map((s: any) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={fTec} onValueChange={(v) => { setFTec(v); reset(); }}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Técnico: todos</SelectItem>
              <SelectItem value="com">Com técnico</SelectItem>
              <SelectItem value="sem">Sem técnico</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="ghost" onClick={() => { setQ(""); setFStatus("all"); setFModelo("all"); setFTec("all"); reset(); }}>
            <X className="h-4 w-4 mr-1" /> Limpar
          </Button>
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={() => setEditarFornecedores(true)}>Fornecedores dos chips</Button>
      </div>
      <ChipFornecedoresDialog aberto={editarFornecedores} onFechar={() => setEditarFornecedores(false)} chips={raws.map((x: any) => x.Chip)} mapa={mapaFornecedor} />
      <TableToolbar state={table} fileName="estoque-equipamentos-chips" count={finalRows.length} />
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {table.visibleColumns.map((c) => (
                  <TableHead key={c.id} className={c.id === "acoes" ? "text-right" : undefined}>
                    <ColumnFilterHeader column={c} state={table} />
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={table.visibleColumns.length || 1} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow><TableCell colSpan={table.visibleColumns.length || 1} className="text-center py-8 text-muted-foreground">Nenhum equipamento encontrado.</TableCell></TableRow>
              ) : pageRows.map((r) => {
                const x = r.raw ?? {};
                const linked = !!r.placa || normStatus(x.Status) === "vinculado";
                const cells: Record<string, React.ReactNode> = {
                  equipamento: <TableCell key="equipamento" className="font-mono text-xs">{r.equipamento ?? r.raw?.Equipamento ?? "—"}</TableCell>,
                  serie: <TableCell key="serie" className="font-mono text-xs">{r.serie ?? r.raw?.Serie ?? "—"}</TableCell>,
                  modelo: <TableCell key="modelo" className="text-xs">{x.Modelo ?? "—"}</TableCell>,
                  acessorios: <TableCell key="acessorios" className="text-xs max-w-[200px] truncate" title={r.acessorios ?? ""}>{r.acessorios || "—"}</TableCell>,
                  chip: <TableCell key="chip" className="text-xs font-mono whitespace-nowrap" title={x.Chip ?? ""}>{separarChip(x.Chip).iccid || "—"}</TableCell>,
                  linha: <TableCell key="linha" className="text-xs whitespace-nowrap">{separarChip(x.Chip).numero || "—"}</TableCell>,
                  fornecedor_chip: <TableCell key="fornecedor_chip" className="text-xs">{r.fornecedorChip || "—"}</TableCell>,
                  operadora: <TableCell key="operadora" className="text-xs">{r.operadoraChip || "—"}</TableCell>,
                  status: <TableCell key="status"><Badge variant={linked ? "secondary" : "outline"}>{x.Status ?? "—"}</Badge></TableCell>,
                  placa: <TableCell key="placa" className="text-xs font-mono font-semibold">{r.placa ?? (placasLoading ? "…" : "—")}</TableCell>,
                  cliente: <TableCell key="cliente" className="text-xs max-w-[180px] truncate" title={x.Cliente ?? r.clienteVeiculo ?? ""}>{x.Cliente ?? r.clienteVeiculo ?? x.Empresa ?? "—"}</TableCell>,
                  tecnico: <TableCell key="tecnico" className="text-xs" title={x.TecnicoGsystem ? `Devolvido na base (o GSystem ainda mostra ${tecName(x.TecnicoGsystem)})` : undefined}>{tecName(x.Tecnico) || (x.TecnicoGsystem ? "Devolvido na base" : "—")}</TableCell>,
                  plataforma: <TableCell key="plataforma" className="text-xs">{x.Plataforma ?? "—"}</TableCell>,
                  acoes: (
                    <TableCell key="acoes" className="text-right whitespace-nowrap">
                      <EditMenu row={r} />
                    </TableCell>
                  ),
                };
                return <TableRow key={r.codigo} {...mov.linha({ titulo: String(r.equipamento ?? r.serie ?? r.codigo), subtitulo: r.raw?.Modelo ?? null, codigo: r.codigo, serie: r.equipamento ?? r.serie, chip: [r.raw?.Chip, r.serie], placa: r.placa ?? r.raw?.Placa })}>{table.visibleColumns.map((c) => cells[c.id] ?? celulaPadrao(c, r))}</TableRow>;
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>{finalRows.length} equipamentos com chip</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(page - 1)}>Anterior</Button>
          <span>{page + 1} / {pages}</span>
          <Button size="sm" variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Próxima</Button>
        </div>
      </div>

      </>)}
      {mov.dialog}
    </div>
  );
}

function Kpi({ label, value, hint, onClick }: { label: string; value: number; hint?: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="text-left">
      <Card className="hover:bg-muted/50 transition-colors">
        <CardContent className="p-4">
          <p className="text-xs text-muted-foreground">{label}{hint ? ` (${hint})` : ""}</p>
          <p className="text-2xl font-bold">{value.toLocaleString("pt-BR")}</p>
        </CardContent>
      </Card>
    </button>
  );
}

export function LinkDialog({ row, op, onClose, onDone }: { row: Row; op: "vincular" | "desvincular"; onClose: () => void; onDone: () => void }) {
  const fn = useServerFn(vincularPlaca);
  const [placa, setPlaca] = useState(String(row.placa ?? row.raw?.Placa ?? ""));
  const [sec, setSec] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await fn({ data: { codigo: String(row.codigo), placa, operacao: op, secundario: sec } });
      toast.success(op === "vincular" ? "Equipamento vinculado no GSystem." : "Equipamento desvinculado no GSystem.");
      onDone();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha na operação.");
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{op === "vincular" ? "Vincular à placa" : "Desvincular da placa"}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <p>Equipamento <b>{row.codigo}</b> · {row.equipamento ?? row.serie} · {row.raw?.Modelo}</p>
          <p className="text-muted-foreground">Chip: {row.raw?.Chip ?? "sem chip"}</p>
          <div><Label>Placa</Label><Input value={placa} onChange={(e) => setPlaca(e.target.value.toUpperCase())} placeholder="ABC1D23" /></div>
          <div className="flex items-center gap-2"><Checkbox id="sec" checked={sec} onCheckedChange={(v) => setSec(!!v)} /><Label htmlFor="sec">Equipamento secundário</Label></div>
          <p className="text-xs text-muted-foreground">A alteração é gravada no GSystem e registrada no histórico com seu usuário e data/hora.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} disabled={busy || placa.replace(/[^A-Z0-9]/gi, "").length < 5}>
            {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Confirmar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function KitDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const qc = useQueryClient();
  const codigo = String(row.codigo);
  const { data: catalog = [] } = useQuery({
    queryKey: ["accessory-catalog"],
    queryFn: async () => (await supabase.from("accessory_catalog").select("*").order("name")).data ?? [],
  });
  const { data: items = [] } = useQuery({
    queryKey: ["kit", codigo],
    queryFn: async () => (await supabase.from("equipment_kit_items").select("accessory_id, quantidade").eq("equipamento_codigo", codigo)).data ?? [],
  });
  const [busy, setBusy] = useState<string | null>(null);
  const setQty = async (accessoryId: string, qtd: number) => {
    setBusy(accessoryId);
    const { error } = await supabase.rpc("set_equipment_kit_item", { _codigo: codigo, _accessory: accessoryId, _qtd: qtd });
    setBusy(null);
    if (error) return toast.error(error.message);
    qc.invalidateQueries({ queryKey: ["kit", codigo] });
    qc.invalidateQueries({ queryKey: ["kit-por-equipamento"] });
    qc.invalidateQueries({ queryKey: ["accessory-catalog"] });
    qc.invalidateQueries({ queryKey: ["estoque-historico"] });
  };
  const qtyOf = (id: string) => items.find((i) => i.accessory_id === id)?.quantidade ?? 0;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Acessórios do kit · {row.codigo} ({row.raw?.Modelo})</DialogTitle></DialogHeader>
        <div className="space-y-2 max-h-[60vh] overflow-auto">
          {catalog.filter((c) => c.ativo || qtyOf(c.id) > 0).map((c) => {
            const q = qtyOf(c.id);
            return (
              <div key={c.id} className="flex items-center justify-between rounded border p-2 text-sm">
                <div>
                  <div className="font-medium">{c.name}{c.modelo ? ` · ${c.modelo}` : ""}</div>
                  <div className="text-xs text-muted-foreground">Saldo: {c.saldo}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" disabled={q === 0 || busy === c.id} onClick={() => setQty(c.id, q - 1)}>−</Button>
                  <span className="w-6 text-center font-semibold">{q}</span>
                  <Button size="sm" variant="outline" disabled={c.saldo <= 0 || busy === c.id} onClick={() => setQty(c.id, q + 1)}>+</Button>
                </div>
              </div>
            );
          })}
          {!catalog.length && <p className="text-sm text-muted-foreground">Cadastre acessórios na aba "Catálogo de Acessórios".</p>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UnlinkChipDialog({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const fn = useServerFn(desvincularChip);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await fn({ data: { codigo: String(row.codigo) } });
      toast.success("Chip desvinculado no GSystem. Equipamento e chip agora aparecem nas abas Equipamentos e Chips.");
      onDone();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao desvincular o chip.");
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Desvincular chip do equipamento</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm">
          <p>Equipamento <b>{row.equipamento ?? row.serie}</b> · {row.raw?.Modelo}</p>
          <p>Chip: <b>{row.raw?.Chip}</b></p>
          <p className="text-xs text-muted-foreground">A alteração é gravada no GSystem e registrada no histórico com seu usuário e data/hora.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} disabled={busy}>{busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Desvincular</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Menu "Editar" único de vínculos do estoque.
 * - Equipamento com chip: placa, desvincular chip e acessório.
 * - Equipamento sem chip: vincular chip, placa e acessório.
 * - Chip solto (sem row, com chip): vincular a um equipamento.
 */
export function EditMenu({ row, chip }: { row?: Row | null; chip?: string | null }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<null | "vincular-placa" | "desvincular-placa" | "desvincular-chip" | "vincular-chip" | "acessorio" | "desvincular-acessorio">(null);
  const { data: kitPorEquip = {} } = useKitPorEquipamento();
  const { user, profile, hasRole } = useAuth();
  const podeRetirarTecnico = hasRole("admin") || hasRole("gestor");
  // Admin/gestor: tira o equipamento do técnico (volta para a base como "Entregue na base").
  // Na tela o técnico some (a Disponibilidade Física manda); o GSystem e o Seu Instalador não são alterados.
  const retirarDoTecnico = async () => {
    if (!row) return;
    const tecnico = tecName(row.raw?.Tecnico ?? row.raw?.TecnicoGsystem);
    const serie = String(row.equipamento ?? row.serie ?? row.codigo);
    if (!confirm(`Retirar ${serie} (${row.raw?.Modelo ?? "equipamento"}) do técnico ${tecnico || ""}?\n\nEle volta para a base como "Entregue na base" e passa pela manutenção antes de ser liberado.`)) return;
    const agora = new Date().toISOString();
    const { error } = await (supabase as any).from("estoque_disponibilidade").upsert({
      serie, equipamento_codigo: row.codigo, modelo: row.raw?.Modelo ?? null, chip: row.raw?.Chip ?? null,
      situacao: "entregue_base", origem: "laboratorio", chamado_id: null, liberacao_item_id: null,
      tecnico_nome: tecnico || null,
      observacao: `Retirado do técnico ${tecnico || "(sem nome)"} por ${profile?.name ?? "gestão"} em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      updated_at: agora,
    }, { onConflict: "serie" });
    if (error) return toast.error(error.message);
    toast.success(`${serie} retirado do técnico: agora está como "Entregue na base".`);
    ["estoque-disponibilidade", "estoque-disponibilidade-situacao"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  };
  const comTecnico = !!row && !!tecName(row.raw?.Tecnico);
  // Estoque › Disponibilidade Física: libera este equipamento (com chip) para qualquer atividade.
  const liberarDisponibilidade = async () => {
    if (!row) return;
    const serie = String(row.equipamento ?? row.serie ?? row.codigo);
    if (!confirm(`Liberar ${serie} (${row.raw?.Modelo ?? "equipamento"}) na Disponibilidade Física?`)) return;
    const { data: atual } = await (supabase as any).from("estoque_disponibilidade").select("situacao").eq("serie", serie).maybeSingle();
    if (atual?.situacao === "disponivel") return toast.info("Este equipamento já está disponível.");
    if (atual && atual.situacao !== "instalado") {
      return toast.error(`Na Disponibilidade Física ele está como "${String(atual.situacao).replace("_", " ")}". Mude por lá (o que volta do campo passa pela manutenção).`);
    }
    const agora = new Date().toISOString();
    const { error } = await (supabase as any).from("estoque_disponibilidade").upsert({
      serie, equipamento_codigo: row.codigo, modelo: row.raw?.Modelo ?? null, chip: row.raw?.Chip ?? null,
      situacao: "disponivel", origem: "laboratorio", chamado_id: null, liberacao_item_id: null,
      liberado_por: user?.id ?? null, liberado_por_nome: profile?.name ?? null, liberado_em: agora, updated_at: agora,
    }, { onConflict: "serie" });
    if (error) return toast.error(error.message);
    toast.success(`${serie} liberado na Disponibilidade Física.`);
    void sincronizarComSeuInstalador([serie], "disponivel");
    qc.invalidateQueries({ queryKey: ["estoque-disponibilidade"] });
  };
  const done = () => {
    setOpen(null);
    ["estoque-equip-chips", "estoque-historico", "estoque-placas", "gsystem-equipamentos", "gsystem-chips", "estoque-chips", "estoque-chips-livres"].forEach((k) =>
      qc.invalidateQueries({ queryKey: [k] }));
  };
  const temChip = !!row && hasChip(row.raw ?? {});
  const linked = !!row && (!!row.placa || normStatus(row.raw?.Status) === "vinculado");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline"><Pencil className="h-3.5 w-3.5 mr-1" />Editar</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Vínculos</DropdownMenuLabel>
          {row ? (
            <>
              {linked ? (
                <DropdownMenuItem onSelect={() => setOpen("desvincular-placa")}><Unlink className="h-4 w-4 mr-2" />Desvincular placa</DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => setOpen("vincular-placa")}><Link2 className="h-4 w-4 mr-2" />Vincular placa</DropdownMenuItem>
              )}
              {temChip ? (
                <DropdownMenuItem disabled={linked} onSelect={() => setOpen("desvincular-chip")}>
                  <Wifi className="h-4 w-4 mr-2" />Desvincular chip{linked && <span className="ml-auto text-[10px] text-muted-foreground">tire a placa</span>}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onSelect={() => setOpen("vincular-chip")}><Wifi className="h-4 w-4 mr-2" />Vincular chip</DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setOpen("acessorio")}><Package className="h-4 w-4 mr-2" />Vincular acessório</DropdownMenuItem>
              <DropdownMenuItem disabled={!(kitPorEquip[String(row.codigo)]?.length)} onSelect={() => setOpen("desvincular-acessorio")}><Unlink className="h-4 w-4 mr-2" />Desvincular acessório</DropdownMenuItem>
              <DropdownMenuSeparator />
              {podeRetirarTecnico && (
                <DropdownMenuItem disabled={!comTecnico} onSelect={() => void retirarDoTecnico()}>
                  <UserMinus className="h-4 w-4 mr-2" />Retirar do técnico
                  {!comTecnico && <span className="ml-auto text-[10px] text-muted-foreground">sem técnico</span>}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={!temChip || linked} onSelect={() => void liberarDisponibilidade()}>
                <PackageCheck className="h-4 w-4 mr-2" />Liberar para disponibilidade
                {!temChip && <span className="ml-auto text-[10px] text-muted-foreground">sem chip</span>}
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem disabled={!chip} onSelect={() => setOpen("vincular-chip")}><Cpu className="h-4 w-4 mr-2" />Vincular equipamento</DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {row && open === "vincular-placa" && <LinkDialog row={row} op="vincular" onClose={() => setOpen(null)} onDone={done} />}
      {row && open === "desvincular-placa" && <LinkDialog row={row} op="desvincular" onClose={() => setOpen(null)} onDone={done} />}
      {row && open === "desvincular-chip" && <UnlinkChipDialog row={row} onClose={() => setOpen(null)} onDone={done} />}
      {row && open === "acessorio" && <KitDialog row={row} onClose={() => setOpen(null)} />}
      {row && open === "desvincular-acessorio" && <DesvincularAcessorioDialog row={row} onClose={() => setOpen(null)} />}
      {open === "vincular-chip" && <LinkChipDialog row={row ?? null} chip={chip ?? null} onClose={() => setOpen(null)} onDone={done} />}
    </>
  );
}

export function LinkChipDialog({ row, chip, onClose, onDone }: { row: Row | null; chip: string | null; onClose: () => void; onDone: () => void }) {
  const qc = useQueryClient();
  const fn = useServerFn(vincularChip);
  const { data: mirror = [] } = useQuery({ queryKey: ["estoque-equip-chips"], queryFn: fetchAll, staleTime: 60_000, enabled: !row });
  const [chipNum, setChipNum] = useState(chip ?? "");
  const [busca, setBusca] = useState("");
  // Chips cadastrados em Estoque › Chips, sem equipamento, para escolher em vez de digitar.
  const { data: chipsLivres = [] } = useQuery({
    queryKey: ["estoque-chips-livres"],
    enabled: !chip,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await (supabase as any).from("estoque_chips").select("iccid, numero, fornecedor, operadora, plano").is("equipamento_codigo", null).order("iccid").limit(5000);
      return (data || []) as { iccid: string; numero: string | null; fornecedor: string | null; operadora: string | null; plano: string | null }[];
    },
  });
  const sugestoesChip = useMemo(() => {
    if (chip) return [];
    const t = chipNum.trim().toLowerCase();
    const d = t.replace(/\D/g, "");
    if (t.length < 3) return chipsLivres.slice(0, 8);
    return chipsLivres.filter((c) => c.iccid.includes(d || "§") || String(c.numero ?? "").replace(/\D/g, "").includes(d || "§") || `${c.fornecedor ?? ""} ${c.operadora ?? ""}`.toLowerCase().includes(t)).slice(0, 8);
  }, [chipsLivres, chipNum, chip]);
  const [equip, setEquip] = useState<Row | null>(row);
  const [busy, setBusy] = useState(false);
  const candidatos = useMemo(() => {
    if (row) return [];
    const t = busca.trim().toLowerCase();
    return mirror.filter((r) => !hasChip(r.raw ?? {}) && (!t || matchesSearch(r, t))).slice(0, 15);
  }, [mirror, busca, row]);
  const submit = async () => {
    if (!equip) return;
    setBusy(true);
    try {
      await fn({ data: { codigo: String(equip.codigo), chip: chipNum } });
      toast.success("Chip vinculado ao equipamento no GSystem.");
      ["estoque-chips", "estoque-chips-livres"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onDone();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao vincular o chip.");
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{row ? "Vincular chip ao equipamento" : "Vincular chip a um equipamento"}</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          {row ? (
            <p>Equipamento <b>{row.equipamento ?? row.serie}</b> · {row.raw?.Modelo}</p>
          ) : (
            <div className="space-y-2">
              <Label>Equipamento (sem chip)</Label>
              {equip ? (
                <div className="flex items-center justify-between rounded border px-2 py-1.5">
                  <span><b>{equip.equipamento ?? equip.serie}</b> · {equip.raw?.Modelo}</span>
                  <Button size="sm" variant="ghost" onClick={() => setEquip(null)}><X className="h-3.5 w-3.5" /></Button>
                </div>
              ) : (
                <>
                  <Input placeholder="Pesquisar série/IMEI, modelo..." value={busca} onChange={(e) => setBusca(e.target.value)} />
                  <div className="max-h-48 overflow-y-auto rounded border divide-y">
                    {candidatos.length === 0 ? (
                      <p className="p-2 text-xs text-muted-foreground">Nenhum equipamento sem chip encontrado.</p>
                    ) : candidatos.map((c) => (
                      <button key={c.codigo} type="button" className="w-full text-left px-2 py-1.5 hover:bg-accent text-xs" onClick={() => setEquip(c)}>
                        <span className="font-mono">{c.equipamento ?? c.serie}</span> · {c.raw?.Modelo ?? "—"} · {c.raw?.Status ?? ""}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
          <div>
            <Label>Chip (ICCID ou número da linha)</Label>
            <Input value={chipNum} disabled={!!chip} onChange={(e) => setChipNum(e.target.value)} placeholder="8955... ou escolha abaixo" />
            {!chip && sugestoesChip.length > 0 && !sugestoesChip.some((c) => c.iccid === chipNum.replace(/\D/g, "")) && (
              <div className="mt-1 max-h-44 overflow-y-auto rounded border divide-y">
                <p className="px-2 py-1 text-[11px] text-muted-foreground">Chips sem equipamento (Estoque › Chips)</p>
                {sugestoesChip.map((c) => (
                  <button key={c.iccid} type="button" className="w-full text-left px-2 py-1.5 hover:bg-accent text-xs" onClick={() => setChipNum(c.iccid)}>
                    <span className="font-mono">{c.iccid}</span> · {c.numero ?? "—"} · {[c.fornecedor, c.operadora, c.plano].filter(Boolean).join(" · ")}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">A alteração é gravada no GSystem e registrada no histórico com seu usuário e data/hora.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button onClick={submit} disabled={busy || !equip || chipNum.replace(/\D/g, "").length < 8}>
            {busy && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Vincular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


type KitItem = { accessory_id: string; nome: string; quantidade: number };

/** Acessórios vinculados por equipamento (código do GSystem). */
export function useKitPorEquipamento() {
  return useQuery({
    queryKey: ["kit-por-equipamento"],
    staleTime: 30_000,
    queryFn: async () => {
      const [{ data: itens }, { data: catalogo }] = await Promise.all([
        supabase.from("equipment_kit_items").select("equipamento_codigo, accessory_id, quantidade").gt("quantidade", 0),
        supabase.from("accessory_catalog").select("id, name, modelo"),
      ]);
      const nomes = new Map(((catalogo ?? []) as any[]).map((c) => [c.id, c.modelo ? `${c.name} · ${c.modelo}` : c.name]));
      const out: Record<string, KitItem[]> = {};
      for (const i of (itens ?? []) as any[]) {
        (out[String(i.equipamento_codigo)] ??= []).push({ accessory_id: i.accessory_id, nome: nomes.get(i.accessory_id) ?? "Acessório", quantidade: i.quantidade });
      }
      return out;
    },
  });
}

export function textoKit(itens?: KitItem[]): string {
  return (itens ?? []).map((i) => (i.quantidade > 1 ? `${i.nome} (${i.quantidade})` : i.nome)).join(", ");
}

export function DesvincularAcessorioDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const qc = useQueryClient();
  const codigo = String(row.codigo);
  const { data: kit = {} } = useKitPorEquipamento();
  const itens = kit[codigo] ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const tirar = async (ids: string[]) => {
    const nomes = itens.filter((i) => ids.includes(i.accessory_id)).map((i) => i.nome).join(", ");
    if (!confirm(`Desvincular ${nomes} do equipamento ${row.equipamento ?? row.serie}?`)) return;
    setBusy(ids.length > 1 ? "todos" : ids[0]);
    for (const id of ids) {
      const { error } = await supabase.rpc("set_equipment_kit_item", { _codigo: codigo, _accessory: id, _qtd: 0 });
      if (error) { setBusy(null); return toast.error(error.message); }
    }
    setBusy(null);
    toast.success(ids.length > 1 ? "Acessórios desvinculados." : "Acessório desvinculado.");
    ["kit-por-equipamento", "accessory-catalog", "estoque-historico"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    qc.invalidateQueries({ queryKey: ["kit", codigo] });
    if (ids.length === itens.length) onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader><DialogTitle>Desvincular acessório · {row.equipamento ?? row.serie}</DialogTitle></DialogHeader>
        <div className="space-y-2">
          {itens.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum acessório vinculado.</p> : itens.map((i) => (
            <div key={i.accessory_id} className="flex items-center justify-between rounded border p-2 text-sm">
              <span>{i.nome}{i.quantidade > 1 ? ` (${i.quantidade})` : ""}</span>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={() => tirar([i.accessory_id])}>
                {busy === i.accessory_id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Desvincular"}
              </Button>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">O acessório volta para o saldo do Catálogo de Acessórios.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={!!busy}>Fechar</Button>
          {itens.length > 1 && <Button onClick={() => tirar(itens.map((i) => i.accessory_id))} disabled={!!busy}>{busy === "todos" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Desvincular todos</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
