import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

import { DescricaoTela } from "@/components/descricao-tela";
export const Route = createFileRoute("/configuracoes/estoque")({
  component: EstoqueConfigPage,
});

function EstoqueConfigPage() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading || !isAuthenticated) return null;

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">Estoque<DescricaoTela chave="config.estoque" padrao="Regras do Estoque: estoque mínimo e categorias dos itens." /></h1>
          <p className="text-sm text-muted-foreground">Configurações de estoque mínimo e categorias</p>
        </div>
        <Tabs defaultValue="stock-rules">
          <TabsList>
            <TabsTrigger value="stock-rules">Estoque Mínimo</TabsTrigger>
            <TabsTrigger value="categories">Categorias</TabsTrigger>
          </TabsList>
          <TabsContent value="stock-rules" className="mt-4"><StockRulesConfig /></TabsContent>
          <TabsContent value="categories" className="mt-4"><CategoriesConfig /></TabsContent>
        </Tabs>
      </div>
    </AppLayout>
  );
}

function StockRulesConfig() {
  const [rules, setRules] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadRules(); }, []);

  async function loadRules() {
    const { data } = await supabase.from("inventory_min_rules").select("*");
    setRules(data || []);
  }

  const handleAdd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    const { error } = await supabase.from("inventory_min_rules").insert({
      item_name: fd.get("item_name") as string,
      min_quantity: Number(fd.get("min_quantity")),
      auto_ticket: true,
    });
    if (error) toast.error(error.message);
    else { toast.success("Regra criada!"); setOpen(false); loadRules(); }
    setSaving(false);
  };

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "item", label: "Item", value: (r) => r.item_name },
    { id: "minimo", label: "Qtd. Mínima", value: (r) => r.min_quantity, kind: "number" },
    { id: "auto", label: "Ticket Automático", value: (r) => (r.auto_ticket ? "Sim" : "Não") },
  ], []);
  const tabela = useTableColumns("config-estoque-minimo", colunas, rules);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "config-estoque-minimo", resetKeys: [tabela.filters] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Regras de Estoque Mínimo</CardTitle>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm"><Plus className="h-4 w-4 mr-1" /> Nova Regra</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Nova Regra de Mínimo</DialogTitle></DialogHeader>
            <form onSubmit={handleAdd} className="space-y-4">
              <div className="space-y-2"><Label>Nome do Item</Label><Input name="item_name" required /></div>
              <div className="space-y-2"><Label>Quantidade Mínima</Label><Input name="min_quantity" type="number" min={1} required /></div>
              <Button type="submit" className="w-full" disabled={saving}>{saving ? "Salvando..." : "Criar Regra"}</Button>
            </form>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {rules.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">Nenhuma regra configurada</p>
        ) : (
          <div className="space-y-2">
          <TableToolbar state={tabela} fileName="estoque-minimo" semColunas count={tabela.filteredRows.length} />
          <Table>
            <TableHeader><TableRow><TableHead>{th("item")}</TableHead><TableHead>{th("minimo")}</TableHead><TableHead>{th("auto")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {!tabela.filteredRows.length && <TableRow><TableCell colSpan={3} className="text-center text-sm text-muted-foreground py-4">Nenhuma regra com esses filtros</TableCell></TableRow>}
              {paginacao.linhas.map((rule) => (
                <TableRow key={rule.id}>
                  <TableCell className="font-medium">{rule.item_name}</TableCell>
                  <TableCell>{rule.min_quantity}</TableCell>
                  <TableCell>{rule.auto_ticket ? "Sim" : "Não"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function CategoriesConfig() {
  const [categories, setCategories] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadCategories(); }, []);

  async function loadCategories() {
    const { data } = await supabase.from("inventory_categories").select("*");
    setCategories(data || []);
  }

  const handleAdd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    const { error } = await supabase.from("inventory_categories").insert({
      name: fd.get("name") as string,
      description: (fd.get("description") as string) || null,
    });
    if (error) toast.error(error.message);
    else { toast.success("Categoria criada!"); setOpen(false); loadCategories(); }
    setSaving(false);
  };

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "nome", label: "Nome", value: (c) => c.name },
    { id: "descricao", label: "Descrição", value: (c) => c.description },
  ], []);
  const tabela = useTableColumns("config-estoque-categorias", colunas, categories);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "config-estoque-categorias", resetKeys: [tabela.filters] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Categorias de Estoque</CardTitle>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm"><Plus className="h-4 w-4 mr-1" /> Nova Categoria</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Nova Categoria</DialogTitle></DialogHeader>
            <form onSubmit={handleAdd} className="space-y-4">
              <div className="space-y-2"><Label>Nome</Label><Input name="name" required /></div>
              <div className="space-y-2"><Label>Descrição</Label><Input name="description" /></div>
              <Button type="submit" className="w-full" disabled={saving}>{saving ? "Salvando..." : "Criar"}</Button>
            </form>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {categories.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">Nenhuma categoria criada</p>
        ) : (
          <div className="space-y-2">
          <TableToolbar state={tabela} fileName="estoque-categorias" semColunas count={tabela.filteredRows.length} />
          <Table>
            <TableHeader><TableRow><TableHead>{th("nome")}</TableHead><TableHead>{th("descricao")}</TableHead></TableRow></TableHeader>
            <TableBody>
              {!tabela.filteredRows.length && <TableRow><TableCell colSpan={2} className="text-center text-sm text-muted-foreground py-4">Nenhuma categoria com esses filtros</TableCell></TableRow>}
              {paginacao.linhas.map((cat) => (
                <TableRow key={cat.id}>
                  <TableCell className="font-medium">{cat.name}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{cat.description || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination state={paginacao} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
