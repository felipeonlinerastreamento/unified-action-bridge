import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Collapsible, CollapsibleContent, CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Plus, Pencil, Trash2, FolderTree, Loader2, ChevronDown, ChevronRight, Building2, ShieldCheck } from "lucide-react";
import { MENU_CATALOG, MENU_SECTION_LABELS, menuSectionOf, DEFAULT_OPERATOR_MENUS } from "@/lib/menu-catalog";

interface SectorGroup {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  allowed_menus: string[] | null;
  can_finalize_without_message: boolean;
}

interface Sector {
  id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  group_id: string | null;
  restringir_atendimentos?: boolean | null;
}

export function SectorGroupsManagement() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editing, setEditing] = useState<SectorGroup | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [restrictMenus, setRestrictMenus] = useState(false);
  const [allowedMenus, setAllowedMenus] = useState<string[]>([]);
  const [canFinalizeWithoutMessage, setCanFinalizeWithoutMessage] = useState(false);

  // Sector dialog state
  const [sectorDialogOpen, setSectorDialogOpen] = useState(false);
  const [editingSector, setEditingSector] = useState<Sector | null>(null);
  const [sectorName, setSectorName] = useState("");
  const [sectorDescription, setSectorDescription] = useState("");
  const [sectorGroupId, setSectorGroupId] = useState<string>("none");
  const [sectorIsActive, setSectorIsActive] = useState(true);
  const [deleteSectorId, setDeleteSectorId] = useState<string | null>(null);

  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  // Janela única do setor: nome, ativo, atendimentos restritos e menus (o grupo fica por trás, um por setor).
  const [setorAtual, setSetorAtual] = useState<Sector | null>(null);
  const [restringir, setRestringir] = useState(false);

  const { data: groups = [], isLoading } = useQuery({
    queryKey: ["sector-groups"],
    queryFn: async () => {
      const { data, error } = await supabase.from("sector_groups").select("*").order("name");
      if (error) throw error;
      return data as SectorGroup[];
    },
  });

  const { data: sectors = [] } = useQuery({
    queryKey: ["local-sectors"],
    queryFn: async () => {
      const { data, error } = await supabase.from("sectors").select("*").order("name");
      if (error) throw error;
      return data as Sector[];
    },
  });

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Group CRUD
  const resetForm = () => {
    setName(""); setDescription(""); setIsActive(true);
    setRestrictMenus(false); setAllowedMenus([]); setCanFinalizeWithoutMessage(false);
    setEditing(null); setSetorAtual(null); setRestringir(false);
  };
  /** Novo setor: já com os menus padrão de operador. */
  const openCreate = () => {
    resetForm();
    setRestrictMenus(true); setAllowedMenus(DEFAULT_OPERATOR_MENUS);
    setDialogOpen(true);
  };
  const openEdit = (g: SectorGroup) => {
    setEditing(g);
    setName(g.name); setDescription(g.description || ""); setIsActive(g.is_active);
    setRestrictMenus(Array.isArray(g.allowed_menus));
    setAllowedMenus(Array.isArray(g.allowed_menus) ? g.allowed_menus : []);
    setCanFinalizeWithoutMessage(!!g.can_finalize_without_message);
    setDialogOpen(true);
  };

  /** Grava o setor ligado à janela (nome, descrição, ativo, restrição); tolera banco sem a coluna nova (migração 0098). */
  const gravarSetor = async (groupId: string) => {
    const base: any = { name: name.trim(), description: description.trim(), is_active: isActive, group_id: groupId };
    const comRestricao = { ...base, restringir_atendimentos: restringir };
    const tentar = async (payload: any) =>
      setorAtual
        ? supabase.from("sectors").update(payload).eq("id", setorAtual.id)
        : supabase.from("sectors").insert(payload);
    let { error } = await tentar(comRestricao);
    if (error && /restringir_atendimentos/.test(error.message || "")) {
      ({ error } = await tentar(base));
      if (!error) toast.warning("Setor salvo. A opção de atendimentos restritos passa a valer depois da atualização do banco (script 9).");
    }
    if (error) throw error;
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Nome é obrigatório");
      const payload = {
        name: name.trim(),
        description: description.trim(),
        is_active: isActive,
        allowed_menus: restrictMenus ? allowedMenus : null,
        can_finalize_without_message: canFinalizeWithoutMessage,
      };
      let groupId = editing?.id || null;
      if (editing) {
        const { error } = await supabase.from("sector_groups").update(payload).eq("id", editing.id);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from("sector_groups").insert(payload).select("id").single();
        if (error) throw error;
        groupId = (data as any).id;
      }
      await gravarSetor(groupId!);
    },
    onSuccess: () => {
      toast.success(setorAtual ? "Setor atualizado" : "Setor criado");
      queryClient.invalidateQueries({ queryKey: ["sector-groups"] });
      queryClient.invalidateQueries({ queryKey: ["local-sectors"] });
      queryClient.invalidateQueries({ queryKey: ["local-sectors-active"] });
      queryClient.invalidateQueries({ queryKey: ["user-permissions"] });
      setDialogOpen(false); resetForm();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao salvar"),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("sector_groups").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Grupo excluído");
      queryClient.invalidateQueries({ queryKey: ["sector-groups"] });
      queryClient.invalidateQueries({ queryKey: ["local-sectors"] });
      setDeleteId(null);
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao excluir"),
  });

  const toggleGroupMutation = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("sector_groups").update({ is_active: active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["sector-groups"] }),
  });

  // Sector CRUD
  /** Menus são do grupo do setor. Setor sem grupo ganha um grupo próprio (mesmo nome) para liberar menus. */
  const menusDoSetor = async (s: Sector) => {
    try {
      let g = groups.find((x) => x.id === s.group_id);
      if (!g) {
        const { data, error } = await supabase.from("sector_groups")
          .insert({ name: s.name, description: `Acessos do setor ${s.name}`, is_active: true, allowed_menus: DEFAULT_OPERATOR_MENUS } as any)
          .select("*").single();
        if (error) throw error;
        const { error: e2 } = await supabase.from("sectors").update({ group_id: (data as any).id }).eq("id", s.id);
        if (e2) throw e2;
        g = data as any;
        queryClient.invalidateQueries({ queryKey: ["sector-groups"] });
        queryClient.invalidateQueries({ queryKey: ["local-sectors"] });
      } else {
        const outros = sectors.filter((x) => x.group_id === g!.id && x.id !== s.id).length;
        if (outros > 0) toast.info(`Os menus deste setor valem também para outros ${outros} setor(es) que dividem as mesmas permissões.`);
      }
      openEdit(g!);
      setSetorAtual(s);
      setName(s.name); setDescription(s.description || ""); setIsActive(s.is_active);
      setRestringir(!!s.restringir_atendimentos);
    } catch (e: any) {
      toast.error(e?.message || "Não foi possível abrir o setor.");
    }
  };

  const resetSectorForm = () => { setSectorName(""); setSectorDescription(""); setSectorGroupId("none"); setSectorIsActive(true); setEditingSector(null); };
  
  const openCreateSector = (groupId: string) => {
    resetSectorForm();
    setSectorGroupId(groupId || "none");
    setSectorDialogOpen(true);
  };

  const openEditSector = (s: Sector) => {
    setEditingSector(s);
    setSectorName(s.name);
    setSectorDescription(s.description || "");
    setSectorGroupId(s.group_id || "none");
    setSectorIsActive(s.is_active);
    setSectorDialogOpen(true);
  };

  const saveSectorMutation = useMutation({
    mutationFn: async () => {
      if (!sectorName.trim()) throw new Error("Nome é obrigatório");
      const payload = {
        name: sectorName.trim(),
        description: sectorDescription.trim(),
        group_id: sectorGroupId && sectorGroupId !== "none" ? sectorGroupId : null,
        is_active: sectorIsActive,
      };
      if (editingSector) {
        const { error } = await supabase.from("sectors").update(payload).eq("id", editingSector.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("sectors").insert(payload);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success(editingSector ? "Setor atualizado" : "Setor criado");
      queryClient.invalidateQueries({ queryKey: ["local-sectors"] });
      queryClient.invalidateQueries({ queryKey: ["local-sectors-active"] });
      setSectorDialogOpen(false); resetSectorForm();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao salvar"),
  });

  const deleteSectorMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("sectors").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Setor excluído");
      queryClient.invalidateQueries({ queryKey: ["local-sectors"] });
      queryClient.invalidateQueries({ queryKey: ["local-sectors-active"] });
      setDeleteSectorId(null);
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao excluir"),
  });

  const toggleSectorMutation = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("sectors").update({ is_active: active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["local-sectors"] });
      queryClient.invalidateQueries({ queryKey: ["local-sectors-active"] });
    },
  });

  const ungroupedSectors = sectors.filter((s) => !s.group_id);

  return (
    <>
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FolderTree className="h-5 w-5" />
                Setores
              </CardTitle>
              <CardDescription>
                Cada setor tem os menus liberados e as permissões dos operadores dele. Clique no lápis para editar.
              </CardDescription>
            </div>
            <Button onClick={openCreate} size="sm">
              <Plus className="h-4 w-4 mr-2" /> Novo setor
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : sectors.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">Nenhum setor cadastrado. Clique em "Novo setor" para começar.</div>
          ) : (
            <div className="divide-y rounded-lg border border-border">
              {sectors.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-2 p-2.5">
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => menusDoSetor(s)}>
                    <Building2 className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate text-sm font-medium">{s.name}</span>
                    {s.restringir_atendimentos && <Badge variant="secondary" className="shrink-0 text-xs">Atendimentos restritos</Badge>}
                    {!s.is_active && <Badge variant="outline" className="shrink-0 text-xs text-muted-foreground">Inativo</Badge>}
                    {s.description && <span className="hidden truncate text-xs text-muted-foreground sm:inline">— {s.description}</span>}
                  </button>
                  <div className="flex shrink-0 items-center gap-1">
                    <Switch
                      checked={s.is_active}
                      onCheckedChange={(checked) => toggleSectorMutation.mutate({ id: s.id, active: checked })}
                      aria-label={`Setor ${s.name} ativo`}
                    />
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Editar setor ${s.name}`} onClick={() => menusDoSetor(s)}>
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Excluir setor ${s.name}`} onClick={() => setDeleteSectorId(s.id)}>
                      <Trash2 className="h-3 w-3 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Group Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(open) => { if (!open) { setDialogOpen(false); resetForm(); } else setDialogOpen(true); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{setorAtual ? "Editar setor" : editing ? "Editar permissões" : "Novo setor"}</DialogTitle>
            <DialogDescription>Nome, atendimentos e menus liberados para os operadores deste setor.</DialogDescription>
          </DialogHeader>
          <div className="space-y-5 py-2">
            <div className="space-y-2">
              <Label>Nome do setor</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Financeiro" />
            </div>
            <div className="space-y-2">
              <Label>Descrição (opcional)</Label>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Descrição do setor..." />
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={isActive} onCheckedChange={setIsActive} />
              <Label>Setor ativo</Label>
            </div>
            <div className="flex items-start gap-3 rounded-md border border-border p-3">
              <Switch id="restringir-atendimentos" checked={restringir} onCheckedChange={setRestringir} />
              <div>
                <Label htmlFor="restringir-atendimentos" className="cursor-pointer text-sm">Atendimentos visíveis só para este setor</Label>
                <p className="text-xs text-muted-foreground">
                  Operadores de outros setores não veem os atendimentos deste setor (nem buscando pelo número), a não ser os que eles abriram ou de que são responsáveis. Administradores e gestores veem tudo.
                </p>
              </div>
            </div>

            {/* Permissões */}
            <div className="rounded-lg border border-border p-4 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary" />
                <h3 className="text-sm font-semibold">Permissões do setor</h3>
              </div>
              <p className="text-xs text-muted-foreground">
                Vale para os operadores deste setor. Administradores e gestores ignoram restrições.
              </p>

              {/* Finalização */}
              <div className="flex items-start gap-3 rounded-md bg-muted/30 p-3">
                <Switch
                  id="can-finalize-without-message"
                  checked={canFinalizeWithoutMessage}
                  onCheckedChange={setCanFinalizeWithoutMessage}
                />
                <div className="space-y-0.5">
                  <Label htmlFor="can-finalize-without-message" className="text-sm cursor-pointer">
                    Permitir finalizar chat sem enviar mensagem ao cliente
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Habilita a opção de encerramento silencioso na tela do chat.
                  </p>
                </div>
              </div>

              {/* Restrição de menus */}
              <div className="space-y-3">
                <div className="flex items-start gap-3 rounded-md bg-muted/30 p-3">
                  <Switch
                    id="restrict-menus"
                    checked={restrictMenus}
                    onCheckedChange={(c) => {
                      setRestrictMenus(c);
                      setAllowedMenus(c ? (allowedMenus.length ? allowedMenus : DEFAULT_OPERATOR_MENUS) : []);
                    }}
                  />
                  <div className="space-y-0.5">
                    <Label htmlFor="restrict-menus" className="text-sm cursor-pointer">
                      Restringir menus do sistema
                    </Label>
                    <p className="text-[11px] text-muted-foreground">
                      Quando desligado, o setor usa o conjunto padrão de menus para operadores (marcados abaixo). Marcar ou desmarcar qualquer menu já liga a restrição.
                    </p>
                  </div>
                </div>

                  <div className="space-y-4">
                    {(["main", "gestao", "crm", "apps", "agenda", "config"] as const).map((cat) => {
                      const items = MENU_CATALOG.filter((m) => menuSectionOf(m) === cat);
                      const catLabel = MENU_SECTION_LABELS[cat];
                      const catSlugs = items.map((i) => i.slug);
                      const allChecked = catSlugs.every((s) => allowedMenus.includes(s));
                      const toggleAll = () => {
                        if (allChecked) {
                          setAllowedMenus((prev) => prev.filter((s) => !catSlugs.includes(s)));
                        } else {
                          setAllowedMenus((prev) => Array.from(new Set([...prev, ...catSlugs])));
                        }
                      };
                      return (
                        <div key={cat} className="rounded-md border border-border">
                          <div className="flex items-center justify-between bg-muted/20 px-3 py-2">
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{catLabel}</span>
                            <Button type="button" variant="ghost" size="sm" className="h-6 text-xs" onClick={() => { if (!restrictMenus) { setRestrictMenus(true); setAllowedMenus(DEFAULT_OPERATOR_MENUS); } toggleAll(); }} aria-label={`${allChecked ? "Desmarcar" : "Marcar"} todos de ${catLabel}`}>
                              {allChecked ? "Desmarcar todos" : "Marcar todos"}
                            </Button>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3">
                            {items.map((m) => {
                              const checked = allowedMenus.includes(m.slug);
                              return (
                                <label key={m.slug} className="flex items-center gap-2 text-sm cursor-pointer hover:bg-muted/40 rounded px-2 py-1">
                                  <Checkbox
                                    checked={restrictMenus ? checked : DEFAULT_OPERATOR_MENUS.includes(m.slug)}
                                    onCheckedChange={(c) => {
                                      // Marcar/desmarcar já liga a restrição, partindo do conjunto padrão.
                                      const base = restrictMenus ? allowedMenus : DEFAULT_OPERATOR_MENUS;
                                      if (!restrictMenus) setRestrictMenus(true);
                                      setAllowedMenus(c === true ? Array.from(new Set([...base, m.slug])) : base.filter((s) => s !== m.slug));
                                    }}
                                  />
                                  <span>{cat === "agenda" ? m.label.replace("Agenda — ", "") : cat === "crm" ? m.label.replace("CRM — ", "") : m.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDialogOpen(false); resetForm(); }}>Cancelar</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!name.trim() || saveMutation.isPending}>
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editing || setorAtual ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Sector Dialog */}
      <Dialog open={sectorDialogOpen} onOpenChange={(open) => { if (!open) { setSectorDialogOpen(false); resetSectorForm(); } else setSectorDialogOpen(true); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingSector ? "Editar Setor" : "Novo Setor"}</DialogTitle>
            <DialogDescription>Preencha as informações do setor.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Nome do Setor</Label>
              <Input value={sectorName} onChange={(e) => setSectorName(e.target.value)} placeholder="Ex: Financeiro" />
            </div>
            <div className="space-y-2">
              <Label>Grupo</Label>
              <Select value={sectorGroupId} onValueChange={setSectorGroupId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um grupo..." />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem grupo</SelectItem>
                  {groups.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Descrição (opcional)</Label>
              <Textarea value={sectorDescription} onChange={(e) => setSectorDescription(e.target.value)} placeholder="Descrição do setor..." />
            </div>
            <div className="flex items-center gap-3">
              <Switch checked={sectorIsActive} onCheckedChange={setSectorIsActive} />
              <Label>Setor ativo</Label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setSectorDialogOpen(false); resetSectorForm(); }}>Cancelar</Button>
            <Button onClick={() => saveSectorMutation.mutate()} disabled={!sectorName.trim() || saveSectorMutation.isPending}>
              {saveSectorMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editingSector ? "Salvar" : "Criar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Group Dialog */}
      <AlertDialog open={!!deleteId} onOpenChange={(open) => !open && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir grupo?</AlertDialogTitle>
            <AlertDialogDescription>Os setores deste grupo ficarão sem grupo. Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteId && deleteMutation.mutate(deleteId)}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Sector Dialog */}
      <AlertDialog open={!!deleteSectorId} onOpenChange={(open) => !open && setDeleteSectorId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir setor?</AlertDialogTitle>
            <AlertDialogDescription>Esta ação não pode ser desfeita.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteSectorId && deleteSectorMutation.mutate(deleteSectorId)}>Excluir</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
