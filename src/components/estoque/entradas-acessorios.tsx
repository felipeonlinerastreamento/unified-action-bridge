// Estoque › Acessórios: entrada de unidades (com nota fiscal, fornecedor e custo) e relatório das entradas.
// O saldo só muda pela função registrar_entrada_acessorio (atômica; guarda saldo antes e depois).
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

const db = supabase as any;
const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const dataBr = (d: string) => d.split("-").reverse().join("/");
const reais = (v: number | null | undefined) => (v == null ? "" : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));

export type AcessorioResumo = { id: string; name: string; tipo: string | null; modelo: string | null; saldo: number };

/** Janela "Entrada de unidades" de um acessório. */
export function EntradaAcessorioDialog({ acessorio, onClose }: { acessorio: AcessorioResumo; onClose: () => void }) {
  const qc = useQueryClient();
  const [qtd, setQtd] = useState("");
  const [data, setData] = useState(hojeSP());
  const [nf, setNf] = useState("");
  const [fornecedor, setFornecedor] = useState("");
  const [custo, setCusto] = useState("");
  const [obs, setObs] = useState("");
  const [salvando, setSalvando] = useState(false);
  const n = Math.floor(Number(qtd));
  const salvar = async () => {
    if (!Number.isFinite(n) || n <= 0) return toast.error("Informe a quantidade (maior que zero).");
    const c = custo.trim() ? Number(custo.replace(/\./g, "").replace(",", ".")) : null;
    if (c != null && (!Number.isFinite(c) || c < 0)) return toast.error("Custo unitário inválido.");
    setSalvando(true);
    const { error } = await db.rpc("registrar_entrada_acessorio", {
      _accessory: acessorio.id, _quantidade: n, _data: data || null, _nota_fiscal: nf || null,
      _fornecedor: fornecedor || null, _custo_unitario: c, _observacao: obs || null,
    });
    setSalvando(false);
    if (error) return toast.error(error.message);
    toast.success(`Entrada de ${n} ${acessorio.name} registrada. Saldo: ${acessorio.saldo + n}.`);
    qc.invalidateQueries({ queryKey: ["accessory-catalog"] });
    qc.invalidateQueries({ queryKey: ["accessory-entradas"] });
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Entrada de unidades — {acessorio.name}</DialogTitle>
          <DialogDescription>Saldo atual: {acessorio.saldo}. A entrada soma ao saldo e fica no relatório de entradas.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <div><Label>Quantidade</Label><Input type="number" min={1} value={qtd} onChange={(e) => setQtd(e.target.value)} autoFocus /></div>
            <div><Label>Data da entrada</Label><Input type="date" value={data} onChange={(e) => setData(e.target.value)} /></div>
            <div><Label>Nota fiscal (opcional)</Label><Input value={nf} onChange={(e) => setNf(e.target.value)} maxLength={60} /></div>
            <div><Label>Custo unitário (opcional)</Label><Input inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} placeholder="0,00" /></div>
          </div>
          <div><Label>Fornecedor (opcional)</Label><Input value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} maxLength={120} /></div>
          <div><Label>Observação (opcional)</Label><Textarea rows={2} value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} /></div>
          {n > 0 && <p className="text-sm text-muted-foreground">Saldo depois da entrada: <strong>{acessorio.saldo + n}</strong></p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={salvando}>Cancelar</Button>
          <Button onClick={() => void salvar()} disabled={salvando}>{salvando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Registrar entrada"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Entrada = {
  id: string; accessory_id: string; quantidade: number; data_entrada: string; nota_fiscal: string | null; fornecedor: string | null;
  custo_unitario: number | null; observacao: string | null; saldo_antes: number; saldo_depois: number; criado_por_nome: string | null; criado_em: string;
  accessory_catalog?: { name: string; tipo: string | null; modelo: string | null } | null;
};

const COLUNAS: TableColumn<Entrada>[] = [
  { id: "data", label: "Data", value: (r) => dataBr(r.data_entrada) },
  { id: "acessorio", label: "Acessório", value: (r) => r.accessory_catalog?.name ?? "" },
  { id: "tipo", label: "Tipo", value: (r) => r.accessory_catalog?.tipo ?? "" },
  { id: "modelo", label: "Modelo", value: (r) => r.accessory_catalog?.modelo ?? "", defaultHidden: true },
  { id: "quantidade", label: "Quantidade", value: (r) => r.quantidade },
  { id: "custo", label: "Custo unitário", value: (r) => (r.custo_unitario == null ? "" : Number(r.custo_unitario)) },
  { id: "total", label: "Total", value: (r) => (r.custo_unitario == null ? "" : Number(r.custo_unitario) * r.quantidade) },
  { id: "nf", label: "Nota fiscal", value: (r) => r.nota_fiscal ?? "" },
  { id: "fornecedor", label: "Fornecedor", value: (r) => r.fornecedor ?? "" },
  { id: "saldo", label: "Saldo antes → depois", value: (r) => `${r.saldo_antes} → ${r.saldo_depois}` },
  { id: "usuario", label: "Registrado por", value: (r) => r.criado_por_nome ?? "" },
  { id: "registrado", label: "Registrado em", value: (r) => new Date(r.criado_em).toLocaleString("pt-BR"), defaultHidden: true },
  { id: "obs", label: "Observação", value: (r) => r.observacao ?? "", defaultHidden: true },
];

/** Relatório das entradas de acessórios, por período, com filtros por coluna e Excel. */
export function RelatorioEntradasAcessorios() {
  const inicioMes = hojeSP().slice(0, 8) + "01";
  const [de, setDe] = useState(inicioMes);
  const [ate, setAte] = useState(hojeSP());
  const { data = [], isLoading } = useQuery({
    queryKey: ["accessory-entradas", de, ate],
    queryFn: async () => {
      let q = db.from("accessory_entradas").select("*, accessory_catalog(name, tipo, modelo)").order("data_entrada", { ascending: false }).order("criado_em", { ascending: false }).limit(2000);
      if (de) q = q.gte("data_entrada", de);
      if (ate) q = q.lte("data_entrada", ate);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Entrada[];
    },
  });
  const table = useTableColumns("estoque-acessorios-entradas", COLUNAS, data);
  const rows = table.filteredRows;
  const paginacao = usePagination(rows, { storageKey: "estoque-acessorios-entradas", resetKeys: [table.filters, data] });
  const totais = useMemo(() => ({
    unidades: rows.reduce((s, r) => s + r.quantidade, 0),
    valor: rows.reduce((s, r) => s + (r.custo_unitario == null ? 0 : Number(r.custo_unitario) * r.quantidade), 0),
  }), [rows]);
  return (
    <div className="space-y-3">
      <TableToolbar state={table} fileName={`entradas-acessorios-${de}-a-${ate}`} count={rows.length}>
        <div className="flex flex-wrap items-end gap-2 mr-auto">
          <div><Label className="text-xs">De</Label><Input type="date" value={de} onChange={(e) => setDe(e.target.value)} className="h-9" /></div>
          <div><Label className="text-xs">Até</Label><Input type="date" value={ate} onChange={(e) => setAte(e.target.value)} className="h-9" /></div>
          <p className="text-sm text-muted-foreground pb-2">
            {totais.unidades} unidade(s){totais.valor ? ` · ${reais(totais.valor)}` : ""}
          </p>
        </div>
      </TableToolbar>
      <Card><CardContent className="p-0 overflow-x-auto">
        <Table>
          <TableHeader><TableRow>
            {table.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={table} /></TableHead>)}
          </TableRow></TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow><TableCell colSpan={table.visibleColumns.length || 1} className="text-center py-8"><Loader2 className="h-4 w-4 animate-spin inline" /></TableCell></TableRow>
            ) : rows.length === 0 ? (
              <TableRow><TableCell colSpan={table.visibleColumns.length || 1} className="text-center py-8 text-muted-foreground">Nenhuma entrada no período.</TableCell></TableRow>
            ) : paginacao.linhas.map((r) => (
              <TableRow key={r.id}>
                {table.visibleColumns.map((c) => {
                  const v = c.value(r);
                  const txt = c.id === "custo" || c.id === "total" ? reais(v as number | null) : String(v ?? "");
                  return <TableCell key={c.id} className="text-sm whitespace-nowrap">{txt || "—"}</TableCell>;
                })}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination state={paginacao} />
      </CardContent></Card>
    </div>
  );
}
