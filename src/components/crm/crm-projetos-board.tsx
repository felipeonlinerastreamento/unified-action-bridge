import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, CheckCircle2, Clock, Loader2, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { diasNaEtapa, foraDoPrazo } from "@/lib/crm-projetos";

const db = supabase as any;

type Etapa = { id: string; name: string; position: number; color: string | null; sla_days: number };
type Projeto = {
  id: string; opportunity_id: string | null; etapa_id: string | null; etapa_entered_at: string; title: string;
  produto: string | null; company_name: string | null; contact_name: string | null; contact_phone: string | null;
  owner_id: string | null; expected_value: number | null; notes: string | null; status: string; origem: string;
  created_at: string;
};

const VAZIO = { title: "", produto: "Online 360", company_name: "", contact_name: "", contact_phone: "", owner_id: "", notes: "", etapa_id: "" };

/** CRM › Pós-venda › Projetos: Kanban das oportunidades ganhas, no formato do funil de Oportunidades. */
export function CrmProjetosBoard() {
  const qc = useQueryClient();
  const [busca, setBusca] = useState("");
  const [mostrarConcluidos, setMostrarConcluidos] = useState(false);
  const [edit, setEdit] = useState<Projeto | null>(null);
  const [novo, setNovo] = useState(false);
  const [form, setForm] = useState<typeof VAZIO>(VAZIO);

  const etapasQ = useQuery({
    queryKey: ["crm-projeto-etapas"],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projeto_etapas").select("*").eq("is_active", true).order("position");
      if (error) throw error;
      return (data ?? []) as Etapa[];
    },
    retry: false,
  });
  const projetosQ = useQuery({
    queryKey: ["crm-projetos"],
    queryFn: async () => {
      const { data, error } = await db.from("crm_projetos").select("*").order("etapa_entered_at", { ascending: true });
      if (error) throw error;
      return (data ?? []) as Projeto[];
    },
    retry: false,
  });
  const { data: usuarios = [] } = useQuery({
    queryKey: ["crm-projetos-usuarios"],
    queryFn: async () => ((await supabase.from("profiles").select("user_id, name").eq("is_active", true).order("name")).data ?? []) as { user_id: string; name: string }[],
  });
  const nome = useMemo(() => new Map(usuarios.map((u) => [u.user_id, u.name])), [usuarios]);
  const etapas = etapasQ.data ?? [];
  const recarregar = () => qc.invalidateQueries({ queryKey: ["crm-projetos"] });

  const projetos = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (projetosQ.data ?? []).filter((p) => {
      if (!mostrarConcluidos && p.status !== "ativo") return false;
      if (!t) return true;
      return [p.title, p.company_name, p.contact_name, p.produto].some((x) => (x ?? "").toLowerCase().includes(t));
    });
  }, [projetosQ.data, busca, mostrarConcluidos]);

  const mover = useMutation({
    mutationFn: async ({ id, etapa_id }: { id: string; etapa_id: string }) => {
      const { error } = await db.from("crm_projetos").update({ etapa_id }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { recarregar(); toast.success("Projeto movido"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível mover."),
  });
  const atualizarStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const { error } = await db.from("crm_projetos").update({ status, concluido_em: status === "ativo" ? null : new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { recarregar(); toast.success("Projeto atualizado"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível atualizar."),
  });
  const excluir = useMutation({
    mutationFn: async (id: string) => { const { error } = await db.from("crm_projetos").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { recarregar(); toast.success("Projeto excluído"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível excluir."),
  });
  const salvar = useMutation({
    mutationFn: async () => {
      if (!form.title.trim()) throw new Error("Informe o nome do projeto.");
      const dados = {
        title: form.title.trim(), produto: form.produto.trim() || null, company_name: form.company_name.trim() || null,
        contact_name: form.contact_name.trim() || null, contact_phone: form.contact_phone.trim() || null,
        owner_id: form.owner_id || null, notes: form.notes.trim() || null, etapa_id: form.etapa_id || etapas[0]?.id || null,
      };
      const { error } = edit
        ? await db.from("crm_projetos").update(dados).eq("id", edit.id)
        : await db.from("crm_projetos").insert(dados);
      if (error) throw error;
    },
    onSuccess: () => { recarregar(); setEdit(null); setNovo(false); toast.success("Projeto salvo"); },
    onError: (e: any) => toast.error(e?.message ?? "Não foi possível salvar."),
  });

  const abrir = (p: Projeto | null) => {
    setEdit(p);
    setNovo(!p);
    setForm(p ? {
      title: p.title, produto: p.produto ?? "", company_name: p.company_name ?? "", contact_name: p.contact_name ?? "",
      contact_phone: p.contact_phone ?? "", owner_id: p.owner_id ?? "", notes: p.notes ?? "", etapa_id: p.etapa_id ?? "",
    } : { ...VAZIO, etapa_id: etapas[0]?.id ?? "" });
  };

  if (etapasQ.isLoading || projetosQ.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  if (etapasQ.error || projetosQ.error) {
    return (
      <Card className="border-amber-500"><CardContent className="pt-4 text-sm">
        Os Projetos ainda não estão no banco. Aplique a migração 0091 (crm_projetos) no Lovable.
        <div className="text-xs text-muted-foreground mt-1">{((etapasQ.error || projetosQ.error) as Error)?.message}</div>
      </CardContent></Card>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="h-4 w-4 absolute left-2 top-2.5 text-muted-foreground" />
          <Input className="pl-8 w-[260px]" placeholder="Buscar projeto, cliente, produto" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <Button size="sm" variant={mostrarConcluidos ? "default" : "outline"} onClick={() => setMostrarConcluidos((x) => !x)}>
          {mostrarConcluidos ? "Mostrando concluídos" : "Mostrar concluídos"}
        </Button>
        <p className="text-xs text-muted-foreground mr-auto">
          Oportunidades do Online 360 que chegam à etapa ganha entram sozinhas em "{etapas[0]?.name ?? "primeira etapa"}".
        </p>
        <Button size="sm" onClick={() => abrir(null)}><Plus className="h-4 w-4 mr-1" />Novo projeto</Button>
      </div>

      <div className="grid gap-3 overflow-x-auto" style={{ gridTemplateColumns: `repeat(${etapas.length}, minmax(220px, 1fr))` }}>
        {etapas.map((e) => {
          const lista = projetos.filter((p) => p.etapa_id === e.id);
          const atrasados = lista.filter((p) => foraDoPrazo(p.etapa_entered_at, e.sla_days)).length;
          return (
            <Card key={e.id} className="bg-muted/30">
              <CardHeader className="pb-2">
                <CardTitle className="text-xs flex items-center justify-between gap-1">
                  <span style={{ color: e.color ?? undefined }}>{e.name}</span>
                  <div className="flex items-center gap-1">
                    {atrasados > 0 && <Badge variant="destructive" className="text-[10px]">{atrasados} fora do prazo</Badge>}
                    <Badge variant="secondary" className="text-[10px]">{lista.length}</Badge>
                  </div>
                </CardTitle>
                {e.sla_days > 0 && <p className="text-xs text-muted-foreground">Prazo {e.sla_days}d</p>}
              </CardHeader>
              <CardContent className="p-2 space-y-2 max-h-[480px] overflow-y-auto">
                {lista.map((p) => {
                  const atrasado = foraDoPrazo(p.etapa_entered_at, e.sla_days);
                  return (
                    <div key={p.id}
                      className={`border rounded-md p-2.5 bg-card text-sm space-y-1.5 cursor-pointer hover:border-primary/50 hover:shadow-sm transition ${atrasado ? "border-destructive/60 ring-1 ring-destructive/30" : ""} ${p.status !== "ativo" ? "opacity-60" : ""}`}
                      onClick={() => abrir(p)}>
                      <div className="flex items-start justify-between gap-1">
                        <div className="font-medium leading-tight">{p.title}</div>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild onClick={(ev) => ev.stopPropagation()}>
                            <Button type="button" size="icon" variant="ghost" className="h-6 w-6 shrink-0 -mr-1 -mt-0.5"><MoreHorizontal className="h-4 w-4" /></Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56" onClick={(ev) => ev.stopPropagation()}>
                            <DropdownMenuItem onSelect={() => abrir(p)}><Pencil className="h-4 w-4 mr-2" />Abrir / editar</DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {etapas.filter((x) => x.id !== p.etapa_id).map((x) => (
                              <DropdownMenuItem key={x.id} onSelect={() => mover.mutate({ id: p.id, etapa_id: x.id })}>
                                <ArrowRightLeft className="h-4 w-4 mr-2" />Mover para {x.name}
                              </DropdownMenuItem>
                            ))}
                            <DropdownMenuSeparator />
                            {p.status === "ativo" ? (
                              <DropdownMenuItem onSelect={() => atualizarStatus.mutate({ id: p.id, status: "concluido" })}><CheckCircle2 className="h-4 w-4 mr-2" />Concluir projeto</DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => atualizarStatus.mutate({ id: p.id, status: "ativo" })}><CheckCircle2 className="h-4 w-4 mr-2" />Reabrir projeto</DropdownMenuItem>
                            )}
                            <DropdownMenuItem className="text-destructive" onSelect={() => { if (confirm("Excluir projeto?")) excluir.mutate(p.id); }}>
                              <Trash2 className="h-4 w-4 mr-2" />Excluir
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      {(p.company_name || p.contact_name) && <div className="text-xs text-muted-foreground truncate">{p.company_name || p.contact_name}</div>}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 flex-wrap">
                          {p.produto && <Badge variant="outline" className="text-[10px]">{p.produto}</Badge>}
                          {p.status === "concluido" && <Badge className="text-[10px]">Concluído</Badge>}
                        </div>
                        <span className={`text-[11px] flex items-center gap-1 ${atrasado ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                          <Clock className="h-3 w-3" /> {diasNaEtapa(p.etapa_entered_at)}d
                        </span>
                      </div>
                      {p.owner_id && <div className="text-[11px] text-muted-foreground">Responsável: {nome.get(p.owner_id) ?? "—"}</div>}
                    </div>
                  );
                })}
                {lista.length === 0 && <p className="text-[11px] text-muted-foreground p-2">Vazio</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Dialog open={novo || !!edit} onOpenChange={(o) => { if (!o) { setEdit(null); setNovo(false); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle>{edit ? "Projeto" : "Novo projeto"}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="col-span-2"><Label>Projeto</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="col-span-2"><Label>Cliente</Label><Input value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} /></div>
            <div><Label>Contato</Label><Input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} /></div>
            <div><Label>Telefone</Label><Input value={form.contact_phone} onChange={(e) => setForm({ ...form, contact_phone: e.target.value })} /></div>
            <div><Label>Produto</Label><Input value={form.produto} onChange={(e) => setForm({ ...form, produto: e.target.value })} /></div>
            <div>
              <Label>Etapa</Label>
              <Select value={form.etapa_id} onValueChange={(v) => setForm({ ...form, etapa_id: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{etapas.map((e) => <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="col-span-2">
              <Label>Responsável</Label>
              <Select value={form.owner_id || "none"} onValueChange={(v) => setForm({ ...form, owner_id: v === "none" ? "" : v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem responsável</SelectItem>
                  {usuarios.map((u) => <SelectItem key={u.user_id} value={u.user_id}>{u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="col-span-2"><Label>Anotações</Label><Textarea rows={4} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
            {edit && (
              <p className="col-span-2 text-xs text-muted-foreground">
                {edit.origem === "automatico" ? "Criado automaticamente pela oportunidade ganha" : "Criado manualmente"} em {new Date(edit.created_at).toLocaleDateString("pt-BR")}.
                {" "}Na etapa atual há {diasNaEtapa(edit.etapa_entered_at)} dia(s).
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setEdit(null); setNovo(false); }}>Cancelar</Button>
            <Button onClick={() => salvar.mutate()} disabled={salvar.isPending}>{salvar.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
