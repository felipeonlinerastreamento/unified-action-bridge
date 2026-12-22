import { useMemo, useState } from "react";
import { useMovimentacoesItem } from "@/components/estoque/movimentacoes-item-dialog";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Plus, Pencil, PackagePlus } from "lucide-react";
import { EntradaAcessorioDialog, RelatorioEntradasAcessorios, type AcessorioResumo } from "./entradas-acessorios";
import { toast } from "sonner";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

type Acc = { id?: string; name: string; tipo: string | null; modelo: string | null; saldo: number; estoque_minimo: number; ativo: boolean };
const empty: Acc = { name: "", tipo: "", modelo: "", saldo: 0, estoque_minimo: 0, ativo: true };

export function AccessoryCatalogTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: ["accessory-catalog"],
    queryFn: async () => (await supabase.from("accessory_catalog").select("*").order("name")).data ?? [],
  });
  const [edit, setEdit] = useState<Acc | null>(null);
  const mov = useMovimentacoesItem();
  const [entrada, setEntrada] = useState<AcessorioResumo | null>(null);
  const [aba, setAba] = useState<"cadastro" | "entradas">("cadastro");
  type LinhaA = (typeof data)[number];
  const colunas = useMemo<TableColumn<LinhaA>[]>(() => [
    { id: "nome", label: "Nome", value: (a) => a.name },
    { id: "tipo", label: "Tipo", value: (a) => a.tipo ?? null },
    { id: "modelo", label: "Modelo", value: (a) => a.modelo ?? null },
    { id: "saldo", label: "Saldo", value: (a) => a.saldo, kind: "number" },
    { id: "minimo", label: "Mínimo", value: (a) => a.estoque_minimo, kind: "number" },
    { id: "situacao", label: "Situação", value: (a) => (a.ativo ? "Ativo" : "Inativo") },
  ], []);
  const tabela = useTableColumns("estoque-acessorios-catalogo", colunas, data);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "estoque-acessorios-catalogo", resetKeys: [tabela.filters] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;
  const save = async () => {
    if (!edit?.name.trim()) return toast.error("Informe o nome.");
    const payload = { name: edit.name.trim(), tipo: edit.tipo || null, modelo: edit.modelo || null, saldo: Number(edit.saldo) || 0, estoque_minimo: Number(edit.estoque_minimo) || 0, ativo: edit.ativo };
    const { error } = edit.id
      ? await supabase.from("accessory_catalog").update(payload).eq("id", edit.id)
      : await supabase.from("accessory_catalog").insert(payload);
    if (error) return toast.error(error.message);
    toast.success("Acessório salvo.");
    setEdit(null);
    qc.invalidateQueries({ queryKey: ["accessory-catalog"] });
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist">
          {(["cadastro", "entradas"] as const).map((a) => (
            <button key={a} type="button" role="tab" aria-selected={aba === a} onClick={() => setAba(a)}
              className={`px-3 py-1 text-sm rounded ${aba === a ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}>
              {a === "cadastro" ? "Cadastro e saldo" : "Relatório de entradas"}
            </button>
          ))}
        </div>
        {aba === "cadastro" && canEdit && <Button onClick={() => setEdit({ ...empty })}><Plus className="h-4 w-4 mr-1" />Novo acessório</Button>}
      </div>
      {aba === "entradas" ? <RelatorioEntradasAcessorios /> : (<>
      <TableToolbar state={tabela} fileName="acessorios" semColunas count={tabela.filteredRows.length} />
      <Card><CardContent className="p-0">
        <Table>
          <TableHeader><TableRow>
            <TableHead>{th("nome")}</TableHead><TableHead>{th("tipo")}</TableHead><TableHead>{th("modelo")}</TableHead>
            <TableHead>{th("saldo")}</TableHead><TableHead>{th("minimo")}</TableHead><TableHead>{th("situacao")}</TableHead><TableHead />
          </TableRow></TableHeader>
          <TableBody>
            {tabela.filteredRows.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-8 text-muted-foreground">{data.length === 0 ? "Nenhum acessório cadastrado." : "Nenhum acessório com esses filtros."}</TableCell></TableRow>
            ) : paginacao.linhas.map((a) => (
              <TableRow key={a.id} {...mov.linha({ titulo: a.name, acessorioId: a.id, acessorioNome: a.name })}>
                <TableCell className="font-medium">{a.name}</TableCell>
                <TableCell>{a.tipo ?? "—"}</TableCell>
                <TableCell>{a.modelo ?? "—"}</TableCell>
                <TableCell>{a.saldo <= a.estoque_minimo ? <Badge variant="destructive">{a.saldo}</Badge> : a.saldo}</TableCell>
                <TableCell>{a.estoque_minimo}</TableCell>
                <TableCell>{a.ativo ? "Ativo" : <span className="text-muted-foreground">Inativo</span>}</TableCell>
                <TableCell className="whitespace-nowrap text-right">{canEdit && (<>
                  <Button size="sm" variant="outline" className="mr-1" title="Entrada de unidades" onClick={() => setEntrada({ id: a.id, name: a.name, tipo: a.tipo, modelo: a.modelo, saldo: a.saldo })}>
                    <PackagePlus className="h-4 w-4 mr-1" />Entrada
                  </Button>
                  <Button size="sm" variant="ghost" title="Editar" onClick={() => setEdit(a)}><Pencil className="h-4 w-4" /></Button>
                </>)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination state={paginacao} />
      </CardContent></Card>
      </>)}
      {entrada && <EntradaAcessorioDialog acessorio={entrada} onClose={() => setEntrada(null)} />}
      {edit && (
        <Dialog open onOpenChange={(o) => !o && setEdit(null)}>
          <DialogContent>
            <DialogHeader><DialogTitle>{edit.id ? "Editar acessório" : "Novo acessório"}</DialogTitle></DialogHeader>
            <div className="grid gap-3">
              <div><Label>Nome</Label><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Sensor de temperatura" /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><Label>Tipo</Label><Input value={edit.tipo ?? ""} onChange={(e) => setEdit({ ...edit, tipo: e.target.value })} placeholder="Sensor, Trava, Teclado..." /></div>
                <div><Label>Modelo</Label><Input value={edit.modelo ?? ""} onChange={(e) => setEdit({ ...edit, modelo: e.target.value })} /></div>
                <div><Label>{edit.id ? "Saldo (ajuste manual)" : "Saldo inicial"}</Label><Input type="number" value={edit.saldo} onChange={(e) => setEdit({ ...edit, saldo: Number(e.target.value) })} />{edit.id && <p className="text-[11px] text-muted-foreground mt-1">Para receber unidades, use o botão Entrada: fica no relatório.</p>}</div>
                <div><Label>Estoque mínimo</Label><Input type="number" value={edit.estoque_minimo} onChange={(e) => setEdit({ ...edit, estoque_minimo: Number(e.target.value) })} /></div>
              </div>
              <div className="flex items-center gap-2"><Switch checked={edit.ativo} onCheckedChange={(v) => setEdit({ ...edit, ativo: v })} /><Label>Ativo</Label></div>
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancelar</Button><Button onClick={save}>Salvar</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {mov.dialog}
    </div>
  );
}
