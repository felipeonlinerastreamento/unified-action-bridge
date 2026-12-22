// Estoque › Chips: cadastro dos chips. Número, status, fornecedor, operadora e APN vêm do GSystem (GET /chips),
// sincronizados de hora em hora com os equipamentos; plano, observação e data de ativação são do Gestão.
// O vínculo com equipamento é gravado no GSystem.
import { useEffect, useMemo, useRef, useState } from "react";
import { useMovimentacoesItem } from "@/components/estoque/movimentacoes-item-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Cpu, FileSpreadsheet, Loader2, Pencil, Search, Signal, Upload } from "lucide-react";
import { Chip1nceDialog } from "@/components/chips/chip-1nce-dialog";
import { ChipKoreDialog } from "@/components/chips/chip-kore-dialog";
import { haQuantoTempo, rotuloConexaoKore, rotuloStatusKore } from "@/lib/kore";
import { rotuloQuota, rotuloStatusSim, situacaoFranquia, textoFranquia } from "@/lib/nce";
import { toast } from "sonner";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { equipamentoDoChip, lerPlanilhaChips, type ChipPlanilha } from "@/lib/estoque-chips";
import { fetchAll, LinkChipDialog, type Row as EquipRow, useEquipamentosCompletos, acharEquipamento, celulaPadrao } from "@/components/estoque/equip-chips-tab";
import { colunasEquipamento } from "@/lib/estoque-colunas";
import { hasChip } from "@/lib/estoque-kpis";
import { separarChip } from "@/lib/chip-fornecedor";

const db = supabase as any;
const PAGE = 100;

export type ChipEstoque = ChipPlanilha & { equipamento_codigo: number | null; updated_at: string; equip?: EquipRow | null;
  /** Preenchidos pela sincronização com o GSystem. */
  gsystem_status?: string | null; equipamento_gsystem?: string | null; valor_mensal?: number | null; empresa?: string | null;
  gsystem_synced_at?: string | null;
  /** Preenchidos pela rotina da 1NCE (chips-1nce, de hora em hora). */
  nce_iccid?: string | null; nce_status?: string | null; nce_ip?: string | null; nce_imei?: string | null; nce_label?: string | null;
  nce_quota_nivel?: number | null; nce_dados_restante_mb?: number | null; nce_dados_total_mb?: number | null; nce_validade?: string | null;
  nce_synced_at?: string | null;
  /** Preenchidos pela rotina da Kore (chips-kore, de hora em hora). */
  kore_msisdn?: string | null; kore_status?: string | null; kore_conexao?: string | null; kore_ultimo_acesso?: string | null;
  kore_suspenso?: boolean | null; kore_consumo_mb?: number | null; kore_tecnologia?: string | null; kore_synced_at?: string | null;
  /** Chip que só existe num equipamento do GSystem (não está na planilha de chips do Gestão). */
  soGsystem?: boolean };

export function useChipsEstoque() {
  return useQuery({
    queryKey: ["estoque-chips"],
    staleTime: 30_000,
    queryFn: async () => {
      const out: any[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await db.from("estoque_chips").select("*").order("iccid").range(de, de + 999);
        if (error) throw error;
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return out as ChipEstoque[];
    },
  });
}

const dataBR = (d: string | null) => (d ? d.split("-").reverse().join("/") : "");
const dataHoraBR = (d: string | null | undefined) => (d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "");
const reais = (v: number | null | undefined) => (v == null ? "" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
/** Status mostrado: o do GSystem quando o chip já foi sincronizado; senão, o da planilha/equipamento. */
const statusChip = (c: ChipEstoque) => (c.gsystem_status ? c.status : c.equip ? "Vinculado" : c.status);

const COLUNAS: TableColumn<ChipEstoque>[] = [
  { id: "iccid", label: "ICCID", value: (c) => c.iccid },
  { id: "numero", label: "Número", value: (c) => c.numero },
  { id: "status", label: "Status", value: (c) => statusChip(c) },
  { id: "equipamento", label: "Equipamento", value: (c) => (c.equip ? String(c.equip.equipamento ?? c.equip.serie ?? c.equip.codigo) : "") },
  { id: "fornecedor", label: "Fornecedor", value: (c) => c.fornecedor },
  { id: "operadora", label: "Operadora", value: (c) => c.operadora },
  { id: "apn", label: "APN", value: (c) => c.apn },
  { id: "plano", label: "Plano", value: (c) => c.plano },
  { id: "observacao", label: "Observação", value: (c) => c.observacao },
  { id: "data_ativacao", label: "Data de Ativação", value: (c) => dataBR(c.data_ativacao) },
  { id: "valor_mensal", label: "Valor mensal", value: (c) => reais(c.valor_mensal) },
  { id: "empresa", label: "Empresa", value: (c) => c.empresa },
  { id: "gsystem_synced_at", label: "Atualizado do GSystem", value: (c) => dataHoraBR(c.gsystem_synced_at) },
  { id: "nce_status", label: "1NCE", value: (c) => (c.nce_iccid ? rotuloStatusSim(c.nce_status) : "") },
  { id: "nce_franquia", label: "Franquia 1NCE", value: (c) => (c.nce_iccid ? `${textoFranquia(c.nce_dados_restante_mb, c.nce_dados_total_mb)}` : "") },
  { id: "nce_quota", label: "Situação da franquia", value: (c) => (c.nce_iccid ? rotuloQuota(({ ok: 0, baixa: 1, esgotada: 2 } as Record<string, number>)[situacaoFranquia(c) ?? ""] ?? null) : "") },
  { id: "nce_validade", label: "Validade 1NCE", value: (c) => (c.nce_validade ? dataBR(c.nce_validade.slice(0, 10)) : "") },
  { id: "nce_ip", label: "IP 1NCE", value: (c) => c.nce_ip },
  { id: "nce_imei", label: "IMEI (1NCE)", value: (c) => c.nce_imei },
  { id: "nce_label", label: "Rótulo 1NCE", value: (c) => c.nce_label },
  { id: "nce_synced_at", label: "Atualizado da 1NCE", value: (c) => dataHoraBR(c.nce_synced_at) },
  { id: "kore_conexao", label: "Kore", value: (c) => (c.kore_msisdn ? `${rotuloStatusKore(c.kore_status, c.kore_suspenso)} · ${rotuloConexaoKore(c.kore_conexao)}` : "") },
  { id: "kore_ultimo_acesso", label: "Último acesso Kore", kind: "date", value: (c) => (c.kore_ultimo_acesso ? c.kore_ultimo_acesso.slice(0, 10) : "") },
  { id: "kore_consumo_mb", label: "Consumo Kore (MB)", kind: "number", value: (c) => (c.kore_consumo_mb ?? "") as any },
  { id: "kore_tecnologia", label: "Tecnologia Kore", value: (c) => c.kore_tecnologia },
  { id: "kore_synced_at", label: "Atualizado da Kore", value: (c) => dataHoraBR(c.kore_synced_at) },
];

export function ChipsEstoqueTab() {
  const qc = useQueryClient();
  const { data: chips = [], isLoading } = useChipsEstoque();
  const { data: equipamentos = [] } = useQuery({ queryKey: ["estoque-equip-chips"], queryFn: fetchAll, staleTime: 60_000 });
  const [q, setQ] = useState("");
  const [fSit, setFSit] = useState("all");
  const [page, setPage] = useState(0);
  const [importar, setImportar] = useState(false);
  const [editar, setEditar] = useState<ChipEstoque | null>(null);
  const mov = useMovimentacoesItem();
  const [vincular, setVincular] = useState<ChipEstoque | null>(null);
  const [chip1nce, setChip1nce] = useState<string | null>(null);
  const [chipKore, setChipKore] = useState<string | null>(null);

  const [incluirGsystem, setIncluirGsystem] = useState(true);
  const [vincularLivre, setVincularLivre] = useState(false);
  const comEquip = useMemo(() => {
    const daPlanilha: ChipEstoque[] = chips.map((c) => ({ ...c, equip: equipamentoDoChip(c, equipamentos) }));
    if (!incluirGsystem) return daPlanilha;
    // Chips que estão em equipamentos do GSystem mas não foram importados pela planilha também aparecem.
    const usados = new Set(daPlanilha.map((c) => c.equip?.codigo).filter((x) => x != null));
    const conhecidos = new Set(daPlanilha.map((c) => c.iccid));
    const extras: ChipEstoque[] = [];
    for (const e of equipamentos as EquipRow[]) {
      if (!hasChip(e.raw ?? {}) || usados.has(e.codigo)) continue;
      const { iccid, numero } = separarChip(e.raw?.Chip);
      if (iccid && conhecidos.has(iccid)) continue;
      extras.push({
        iccid: iccid || String(e.raw?.Chip ?? ""), numero: numero || null, status: "No equipamento (GSystem)", fornecedor: null, operadora: null,
        apn: null, plano: null, observacao: null, data_ativacao: null, equipamento_codigo: e.codigo, updated_at: "", equip: e, soGsystem: true,
      });
    }
    return [...daPlanilha, ...extras];
  }, [chips, equipamentos, incluirGsystem]);
  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    const d = t.replace(/\D/g, "");
    return comEquip.filter((c) => {
      if (fSit === "livre" && c.equip) return false;
      if (fSit === "vinculado" && !c.equip) return false;
      if (!t) return true;
      const txt = `${c.iccid} ${c.numero ?? ""} ${c.fornecedor ?? ""} ${c.operadora ?? ""} ${c.plano ?? ""} ${c.observacao ?? ""} ${c.equip?.equipamento ?? ""}`.toLowerCase();
      return txt.includes(t) || (d.length >= 4 && `${c.iccid}${String(c.numero ?? "").replace(/\D/g, "")}`.includes(d));
    });
  }, [comEquip, q, fSit]);
  // Colunas do equipamento em que o chip está (as mesmas da aba Equipamentos e Chips).
  const { porChave } = useEquipamentosCompletos();
  const colunas = useMemo<TableColumn<ChipEstoque>[]>(() => [
    ...COLUNAS,
    ...colunasEquipamento<ChipEstoque>((c) => (c.equip ? acharEquipamento(porChave, [c.equip.codigo, c.equip.equipamento, c.equip.serie]) ?? c.equip : null), {
      sem: ["equipamento", "chip", "linha", "fornecedor_chip", "operadora", "status"],
      prefixo: "eq_",
      rotulos: { observacao: "Observação do equipamento" },
    }),
    { id: "acoes", label: "Ações", value: () => "", data: false },
  ], [porChave]);
  const table = useTableColumns("estoque-chips-v2", colunas, filtrados);
  const linhas = table.filteredRows;
  // Ao filtrar uma coluna volta para a 1ª página; antes a página atual ficava vazia e o filtro parecia não funcionar.
  useEffect(() => { setPage(0); }, [table.filters]);
  const paginas = Math.max(1, Math.ceil(linhas.length / PAGE));
  const pg = Math.min(page, paginas - 1);
  const pagina = linhas.slice(pg * PAGE, (pg + 1) * PAGE);
  const livres = comEquip.filter((c) => !c.equip).length;
  const n1nce = chips.filter((c) => c.nce_iccid).length;
  const nKore = chips.filter((c) => c.kore_msisdn).length;
  const offKore = chips.filter((c) => c.kore_msisdn && c.kore_conexao !== "online").length;
  const atencao1nce = chips.filter((c) => c.nce_iccid && c.nce_status !== "Disabled" && ["baixa", "esgotada"].includes(situacaoFranquia(c) ?? "")).length;
  const { data: syncChips } = useQuery({
    queryKey: ["gsystem-sync-status", "chips"],
    refetchInterval: 60_000,
    queryFn: async () => (await db.from("gsystem_sync_status").select("last_success_at, last_error, items_count").eq("id", "chips").maybeSingle()).data as
      { last_success_at: string | null; last_error: string | null; items_count: number | null } | null,
  });

  const { data: sync1nce } = useQuery({
    queryKey: ["gsystem-sync-status", "chips_1nce"],
    refetchInterval: 60_000,
    queryFn: async () => (await db.from("gsystem_sync_status").select("last_success_at, last_error").eq("id", "chips_1nce").maybeSingle()).data as
      { last_success_at: string | null; last_error: string | null } | null,
  });
  const { data: syncKore } = useQuery({
    queryKey: ["gsystem-sync-status", "chips_kore"],
    refetchInterval: 60_000,
    queryFn: async () => (await db.from("gsystem_sync_status").select("last_success_at, last_error").eq("id", "chips_kore").maybeSingle()).data as
      { last_success_at: string | null; last_error: string | null } | null,
  });

  return (
    <div className="space-y-3">
      <div className={`grid gap-2 ${n1nce && nKore ? "grid-cols-2 sm:grid-cols-5 max-w-4xl" : n1nce || nKore ? "grid-cols-2 sm:grid-cols-4 max-w-3xl" : "grid-cols-3 max-w-xl"}`}>
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">Chips</div><div className="text-xl font-semibold">{comEquip.length}</div></CardContent></Card>
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">Sem equipamento</div><div className="text-xl font-semibold">{livres}</div></CardContent></Card>
        <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">Vinculados</div><div className="text-xl font-semibold">{comEquip.length - livres}</div></CardContent></Card>
        {n1nce > 0 && (
          <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">1NCE</div>
            <div className="text-xl font-semibold">{n1nce}{atencao1nce > 0 && <span className="ml-2 text-sm font-normal text-amber-700" title="Menos de 20% ou franquia esgotada">{atencao1nce} com franquia baixa</span>}</div>
          </CardContent></Card>
        )}
        {nKore > 0 && (
          <Card><CardContent className="p-3"><div className="text-xs text-muted-foreground">Kore</div>
            <div className="text-xl font-semibold">{nKore}{offKore > 0 && <span className="ml-2 text-sm font-normal text-muted-foreground">{offKore} offline</span>}</div>
          </CardContent></Card>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 absolute left-2.5 top-2.5 text-muted-foreground" />
          <Input className="pl-8" placeholder="Pesquisar ICCID, número, fornecedor, operadora, plano..." value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
        </div>
        <Select value={fSit} onValueChange={(v) => { setFSit(v); setPage(0); }}>
          <SelectTrigger className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="livre">Sem equipamento</SelectItem>
            <SelectItem value="vinculado">Vinculados</SelectItem>
          </SelectContent>
        </Select>
        <label className="flex items-center gap-2 text-sm text-muted-foreground" title="Inclui os chips que estão em equipamentos do GSystem e não vieram na planilha de chips">
          <input type="checkbox" checked={incluirGsystem} onChange={(e) => { setIncluirGsystem(e.target.checked); setPage(0); }} />
          Incluir chips dos equipamentos (GSystem)
        </label>
        <Button variant="outline" onClick={() => setVincularLivre(true)}><Cpu className="h-4 w-4 mr-1" />Vincular equipamento</Button>
        <Button onClick={() => setImportar(true)}><Upload className="h-4 w-4 mr-1" />Importar planilha</Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {syncChips?.last_success_at
          ? `Status, número, operadora e fornecedor atualizados do GSystem em ${dataHoraBR(syncChips.last_success_at)} (${syncChips.items_count ?? 0} chips). Atualiza sozinho de hora em hora.`
          : "Os chips passam a ser atualizados do GSystem de hora em hora."}
        {syncChips?.last_error ? ` · ${syncChips.last_error}` : ""}
        {sync1nce?.last_success_at ? ` Chips 1NCE atualizados em ${dataHoraBR(sync1nce.last_success_at)}.` : ""}
        {sync1nce?.last_error ? ` · 1NCE: ${sync1nce.last_error}` : ""}
        {syncKore?.last_success_at ? ` Chips Kore atualizados em ${dataHoraBR(syncKore.last_success_at)}.` : ""}
        {syncKore?.last_error ? ` · Kore: ${syncKore.last_error}` : ""}
      </p>
      <TableToolbar state={table} fileName="estoque-chips" count={linhas.length} />
      <Card>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                {table.visibleColumns.map((c) => (
                  <TableHead key={c.id} className={c.id === "acoes" ? "text-right" : undefined}><ColumnFilterHeader column={c} state={table} /></TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow><TableCell colSpan={table.visibleColumns.length || 1} className="text-center py-8"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></TableCell></TableRow>
              ) : pagina.length === 0 ? (
                <TableRow><TableCell colSpan={table.visibleColumns.length || 1} className="text-center py-8 text-muted-foreground">
                  {chips.length ? "Nenhum chip encontrado." : "Nenhum chip ainda. Eles chegam do GSystem na próxima sincronização (de hora em hora)."}
                </TableCell></TableRow>
              ) : pagina.map((c) => {
                const cel: Record<string, React.ReactNode> = {
                  iccid: <TableCell key="iccid" className="font-mono text-xs">{c.iccid}</TableCell>,
                  numero: <TableCell key="numero" className="text-xs whitespace-nowrap">{c.numero ?? "—"}</TableCell>,
                  status: <TableCell key="status"><Badge variant={statusChip(c) === "Vinculado" ? "secondary" : statusChip(c) === "Bloqueado" || statusChip(c) === "Cancelado" ? "destructive" : "outline"}>{statusChip(c) ?? "—"}</Badge></TableCell>,
                  equipamento: <TableCell key="equipamento" className="font-mono text-xs">{c.equip ? `${c.equip.equipamento ?? c.equip.serie ?? c.equip.codigo}` : "—"}</TableCell>,
                  fornecedor: <TableCell key="fornecedor" className="text-xs">{c.fornecedor ?? "—"}</TableCell>,
                  operadora: <TableCell key="operadora" className="text-xs">{c.operadora ?? "—"}</TableCell>,
                  apn: <TableCell key="apn" className="text-xs">{c.apn ?? "—"}</TableCell>,
                  plano: <TableCell key="plano" className="text-xs">{c.plano ?? "—"}</TableCell>,
                  observacao: <TableCell key="observacao" className="text-xs max-w-[180px] truncate" title={c.observacao ?? ""}>{c.observacao ?? "—"}</TableCell>,
                  data_ativacao: <TableCell key="data_ativacao" className="text-xs">{dataBR(c.data_ativacao) || "—"}</TableCell>,
                  valor_mensal: <TableCell key="valor_mensal" className="text-xs whitespace-nowrap">{reais(c.valor_mensal) || "—"}</TableCell>,
                  empresa: <TableCell key="empresa" className="text-xs">{c.empresa ?? "—"}</TableCell>,
                  gsystem_synced_at: <TableCell key="gsystem_synced_at" className="text-xs whitespace-nowrap">{dataHoraBR(c.gsystem_synced_at) || "—"}</TableCell>,
                  nce_status: <TableCell key="nce_status">{c.nce_iccid ? <Badge variant={c.nce_status === "Disabled" ? "destructive" : "outline"}>{rotuloStatusSim(c.nce_status)}</Badge> : "—"}</TableCell>,
                  nce_franquia: <TableCell key="nce_franquia" className={`text-xs whitespace-nowrap ${["baixa", "esgotada"].includes(situacaoFranquia(c) ?? "") ? "text-amber-700 font-medium" : ""}`}>{c.nce_iccid ? textoFranquia(c.nce_dados_restante_mb, c.nce_dados_total_mb) : "—"}</TableCell>,
                  kore_conexao: <TableCell key="kore_conexao">{c.kore_msisdn ? <Badge variant={c.kore_status === "bloqueado" || c.kore_suspenso ? "destructive" : c.kore_conexao === "online" ? "default" : "outline"}>{c.kore_status === "bloqueado" || c.kore_suspenso ? rotuloStatusKore(c.kore_status, c.kore_suspenso) : rotuloConexaoKore(c.kore_conexao)}</Badge> : "—"}</TableCell>,
                  kore_ultimo_acesso: <TableCell key="kore_ultimo_acesso" className="text-xs whitespace-nowrap" title={dataHoraBR(c.kore_ultimo_acesso) || ""}>{c.kore_msisdn ? haQuantoTempo(c.kore_ultimo_acesso) : "—"}</TableCell>,
                  acoes: (
                    <TableCell key="acoes" className="text-right whitespace-nowrap">
                      {c.nce_iccid && <Button size="icon" variant="ghost" className="h-7 w-7" title="Diagnóstico 1NCE" onClick={() => setChip1nce(c.iccid)}><Signal className="h-3.5 w-3.5" /></Button>}
                      {c.kore_msisdn && <Button size="icon" variant="ghost" className="h-7 w-7" title="Diagnóstico Kore" onClick={() => setChipKore(c.iccid)}><Signal className="h-3.5 w-3.5" /></Button>}
                      {!c.equip && <Button size="sm" variant="outline" className="h-7 mr-1" onClick={() => setVincular(c)}><Cpu className="h-3.5 w-3.5 mr-1" />Vincular equipamento</Button>}
                      {!c.soGsystem && <Button size="icon" variant="ghost" className="h-7 w-7" title="Editar" onClick={() => setEditar(c)}><Pencil className="h-3.5 w-3.5" /></Button>}
                    </TableCell>
                  ),
                };
                return <TableRow key={c.soGsystem ? `gs-${c.equipamento_codigo}` : c.iccid} {...mov.linha({ titulo: `Chip ${c.iccid ?? c.numero ?? ""}`, subtitulo: c.numero ? `Linha ${c.numero}` : null, chip: [c.iccid, c.numero], codigo: c.equipamento_codigo })}>{table.visibleColumns.map((col) => cel[col.id] ?? celulaPadrao(col, c))}</TableRow>;
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      {paginas > 1 && (
        <div className="flex items-center justify-end gap-2 text-sm">
          <Button size="sm" variant="outline" disabled={pg === 0} onClick={() => setPage(pg - 1)}>Anterior</Button>
          <span>{pg + 1} / {paginas}</span>
          <Button size="sm" variant="outline" disabled={pg >= paginas - 1} onClick={() => setPage(pg + 1)}>Próxima</Button>
        </div>
      )}
      {importar && <ImportarChipsDialog onClose={() => setImportar(false)} existentes={chips} onDone={() => qc.invalidateQueries({ queryKey: ["estoque-chips"] })} />}
      {editar && <EditarChipDialog chip={editar} onClose={() => setEditar(null)} onDone={() => qc.invalidateQueries({ queryKey: ["estoque-chips"] })} />}
      {vincularLivre && (
        <LinkChipDialog
          row={null}
          chip={null}
          onClose={() => setVincularLivre(false)}
          onDone={() => {
            setVincularLivre(false);
            ["estoque-chips", "estoque-equip-chips", "estoque-historico"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
          }}
        />
      )}
      {vincular && (
        <LinkChipDialog
          row={null}
          chip={vincular.iccid}
          onClose={() => setVincular(null)}
          onDone={() => {
            setVincular(null);
            ["estoque-chips", "estoque-equip-chips", "estoque-historico"].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
          }}
        />
      )}
      {chipKore && <ChipKoreDialog iccid={chipKore} onClose={() => { setChipKore(null); qc.invalidateQueries({ queryKey: ["estoque-chips"] }); }} />}
      {chip1nce && <Chip1nceDialog iccid={chip1nce} onClose={() => { setChip1nce(null); qc.invalidateQueries({ queryKey: ["estoque-chips"] }); }} />}
      {mov.dialog}
    </div>
  );
}

function ImportarChipsDialog({ onClose, existentes, onDone }: { onClose: () => void; existentes: ChipEstoque[]; onDone: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [lido, setLido] = useState<{ nome: string; chips: ChipPlanilha[]; ignoradas: number } | null>(null);
  const [lendo, setLendo] = useState(false);
  const [gravando, setGravando] = useState(false);
  const jaExistem = useMemo(() => new Set(existentes.map((c) => c.iccid)), [existentes]);
  const novos = lido ? lido.chips.filter((c) => !jaExistem.has(c.iccid)).length : 0;

  const ler = async (f: File | undefined) => {
    if (!f) return;
    setLendo(true);
    try {
      const XLSX = await import("@/vendor/xlsx/xlsx.mjs");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const matriz = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: "", dateNF: "yyyy-mm-dd" }) as unknown[][];
      const r = lerPlanilhaChips(matriz);
      if (r.faltando.includes("iccid")) throw new Error("A planilha precisa da coluna ICCID.");
      setLido({ nome: f.name, chips: r.chips, ignoradas: r.ignoradas });
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível ler a planilha.");
    } finally {
      setLendo(false);
    }
  };

  const gravar = async () => {
    if (!lido) return;
    setGravando(true);
    try {
      const agora = new Date().toISOString();
      for (let i = 0; i < lido.chips.length; i += 500) {
        const lote = lido.chips.slice(i, i + 500).map((c) => ({ ...c, importado_em: agora, updated_at: agora }));
        const { error } = await db.from("estoque_chips").upsert(lote, { onConflict: "iccid" });
        if (error) throw new Error(error.message);
      }
      toast.success(`${lido.chips.length} chip(s) gravados (${novos} novos).`);
      onDone();
      onClose();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao gravar.");
    } finally {
      setGravando(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !gravando && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Importar planilha de chips</DialogTitle>
          <DialogDescription>
            Use a exportação de chips do GSystem (.xlsx ou .csv). Colunas lidas: ICCID, Número, Status, Fornecedor, Operadora, APN, Plano, Observação e Data de Ativação. Chip que já existe é atualizado pelo ICCID.
          </DialogDescription>
        </DialogHeader>
        <input ref={input} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => { void ler(e.target.files?.[0]); e.target.value = ""; }} />
        {!lido ? (
          <Button variant="outline" className="w-full h-20" onClick={() => input.current?.click()} disabled={lendo}>
            {lendo ? <Loader2 className="h-5 w-5 animate-spin" /> : <><FileSpreadsheet className="h-5 w-5 mr-2" />Escolher planilha</>}
          </Button>
        ) : (
          <div className="rounded-md border p-3 text-sm space-y-1">
            <div className="font-medium">{lido.nome}</div>
            <div>{lido.chips.length} chip(s) na planilha: <b>{novos} novos</b> e {lido.chips.length - novos} para atualizar.</div>
            {lido.ignoradas > 0 && <div className="text-amber-700">{lido.ignoradas} linha(s) sem ICCID válido serão ignoradas.</div>}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={gravando}>Cancelar</Button>
          <Button onClick={gravar} disabled={!lido || gravando || lido.chips.length === 0}>
            {gravando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Gravar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditarChipDialog({ chip, onClose, onDone }: { chip: ChipEstoque; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({
    numero: chip.numero ?? "", status: chip.status ?? "", fornecedor: chip.fornecedor ?? "", operadora: chip.operadora ?? "",
    apn: chip.apn ?? "", plano: chip.plano ?? "", observacao: chip.observacao ?? "", data_ativacao: chip.data_ativacao ?? "",
  });
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }));
  const salvar = async () => {
    setSalvando(true);
    const vazio = (v: string) => (v.trim() ? v.trim().slice(0, 200) : null);
    const { error } = await db.from("estoque_chips").update({
      numero: vazio(f.numero), status: vazio(f.status), fornecedor: vazio(f.fornecedor), operadora: vazio(f.operadora),
      apn: vazio(f.apn), plano: vazio(f.plano), observacao: vazio(f.observacao), data_ativacao: f.data_ativacao || null,
      updated_at: new Date().toISOString(),
    }).eq("iccid", chip.iccid);
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success("Chip salvo.");
    onDone();
    onClose();
  };
  const campo = (k: keyof typeof f, label: string, tipo = "text") => (
    <div><Label>{label}</Label><Input type={tipo} value={f[k]} onChange={(e) => set(k, e.target.value)} /></div>
  );
  return (
    <Dialog open onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>Chip {chip.iccid}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {campo("numero", "Número")}
          {campo("status", "Status")}
          {campo("fornecedor", "Fornecedor")}
          {campo("operadora", "Operadora")}
          {campo("apn", "APN")}
          {campo("plano", "Plano")}
          {campo("data_ativacao", "Data de Ativação", "date")}
          <div className="sm:col-span-2"><Label>Observação</Label><Textarea rows={2} value={f.observacao} onChange={(e) => set("observacao", e.target.value)} /></div>
        </div>
        <p className="text-xs text-muted-foreground">Número, status, fornecedor, operadora e APN são atualizados do GSystem de hora em hora: mudanças feitas aqui nesses campos são substituídas pelo que está no GSystem. Plano, data de ativação e observação ficam só no Gestão. O vínculo com equipamento é feito em Vincular equipamento e vai para o GSystem.</p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Cancelar</Button>
          <Button onClick={salvar} disabled={salvando}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
