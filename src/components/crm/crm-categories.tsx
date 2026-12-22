import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { Plus, Edit, Trash2, Loader2, Tag, Search } from "lucide-react";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

const brl = (v: any) => Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** CRM › Parâmetros: produtos (categorias das oportunidades e projetos) com valor mínimo e ideal. */
export function CrmCategories() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState({ name: "", description: "", valor_minimo: "", valor_ideal: "", ativo: true });
  const [searchTerm, setSearchTerm] = useState("");

  const { data: categories = [], isLoading } = useQuery({
    queryKey: ["crm-categories"],
    queryFn: async () => {
      const { data } = await supabase
        .from("crm_categories")
        .select("*")
        .order("name");
      return data || [];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!form.name.trim()) throw new Error("Nome é obrigatório");
      const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\./g, "").replace(",", ".")));
      const minimo = num(form.valor_minimo), ideal = num(form.valor_ideal);
      if ((minimo != null && Number.isNaN(minimo)) || (ideal != null && Number.isNaN(ideal))) throw new Error("Valor inválido");
      if (minimo != null && ideal != null && ideal < minimo) throw new Error("O valor ideal não pode ser menor que o mínimo");
      const extras = { valor_minimo: minimo, valor_ideal: ideal, ativo: form.ativo };
      if (editing) {
        const { error } = await supabase
          .from("crm_categories")
          .update({ name: form.name.trim(), description: form.description.trim(), ...extras } as any)
          .eq("id", editing.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("crm_categories")
          .insert({ name: form.name.trim(), description: form.description.trim(), ...extras } as any);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editing ? "Produto atualizado" : "Produto criado");
      setDialogOpen(false);
      resetForm();
      queryClient.invalidateQueries({ queryKey: ["crm-categories"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao salvar"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("crm_categories").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Categoria removida");
      queryClient.invalidateQueries({ queryKey: ["crm-categories"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao remover"),
  });

  const resetForm = () => {
    setForm({ name: "", description: "", valor_minimo: "", valor_ideal: "", ativo: true });
    setEditing(null);
  };

  const openEdit = (cat: any) => {
    setEditing(cat);
    const fmt = (v: any) => (v == null ? "" : String(v).replace(".", ","));
    setForm({ name: cat.name, description: cat.description || "", valor_minimo: fmt(cat.valor_minimo), valor_ideal: fmt(cat.valor_ideal), ativo: cat.ativo !== false });
    setDialogOpen(true);
  };

  const openNew = () => {
    resetForm();
    setDialogOpen(true);
  };

  const filteredCategories = categories.filter((cat: any) =>
    cat.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
    cat.description?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "produto", label: "Produto", value: (c) => c.name },
    { id: "descricao", label: "Descrição", value: (c) => c.description },
    { id: "minimo", label: "Valor mínimo", value: (c) => (c.valor_minimo != null ? Number(c.valor_minimo) : null), kind: "number" },
    { id: "ideal", label: "Valor ideal", value: (c) => (c.valor_ideal != null ? Number(c.valor_ideal) : null), kind: "number" },
    { id: "situacao", label: "Situação", value: (c) => (c.ativo === false ? "Inativo" : "Ativo") },
  ], []);
  const tabela = useTableColumns("crm-produtos", colunas, filteredCategories);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "crm-produtos", resetKeys: [tabela.filters, searchTerm] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="relative flex-1 max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Buscar produto..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-8"
          />
        </div>
        <p className="text-sm text-muted-foreground">
          {tabela.filteredRows.length} produto(s)
        </p>
        <Button onClick={openNew} size="sm">
          <Plus className="h-4 w-4 mr-1" /> Novo produto
        </Button>
      </div>

      <TableToolbar state={tabela} fileName="crm-produtos" semColunas />
      <Card>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{th("produto")}</TableHead>
                <TableHead>{th("descricao")}</TableHead>
                <TableHead className="text-right">{th("minimo")}</TableHead>
                <TableHead className="text-right">{th("ideal")}</TableHead>
                <TableHead>{th("situacao")}</TableHead>
                <TableHead className="w-24">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin mx-auto" />
                  </TableCell>
                </TableRow>
              ) : tabela.filteredRows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                    <Tag className="h-8 w-8 mx-auto mb-2 opacity-50" />
                    {searchTerm ? "Nenhum produto encontrado." : "Nenhum produto cadastrado."}
                  </TableCell>
                </TableRow>
              ) : (
                paginacao.linhas.map((cat: any) => (
                  <TableRow key={cat.id}>
                    <TableCell className="font-medium">{cat.name}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{cat.description || "—"}</TableCell>
                    <TableCell className="text-right text-sm">{cat.valor_minimo != null ? brl(cat.valor_minimo) : "—"}</TableCell>
                    <TableCell className="text-right text-sm font-medium">{cat.valor_ideal != null ? brl(cat.valor_ideal) : "—"}</TableCell>
                    <TableCell className="text-xs">{cat.ativo === false ? "Inativo" : "Ativo"}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Button variant="ghost" size="icon" onClick={() => openEdit(cat)}>
                          <Edit className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => {
                            if (confirm("Remover este produto? Oportunidades e projetos ficam sem produto.")) deleteMutation.mutate(cat.id);
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) resetForm(); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{editing ? "Editar produto" : "Novo produto"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Nome *</Label>
              <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div>
              <Label>Descrição</Label>
              <Input value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Valor mínimo (R$)</Label>
                <Input inputMode="decimal" placeholder="0,00" value={form.valor_minimo} onChange={(e) => setForm((f) => ({ ...f, valor_minimo: e.target.value }))} />
              </div>
              <div>
                <Label>Valor ideal (R$)</Label>
                <Input inputMode="decimal" placeholder="0,00" value={form.valor_ideal} onChange={(e) => setForm((f) => ({ ...f, valor_ideal: e.target.value }))} />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.ativo} onChange={(e) => setForm((f) => ({ ...f, ativo: e.target.checked }))} />
              Ativo (aparece para escolher nas oportunidades e projetos)
            </label>
            <Button
              className="w-full"
              onClick={() => saveMutation.mutate()}
              disabled={!form.name.trim() || saveMutation.isPending}
            >
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editing ? "Salvar" : "Criar produto"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
