import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Separator } from "@/components/ui/separator";
import { supabase } from "@/integrations/supabase/client";
import { listGSystemUsers, listAllOpenChats } from "@/lib/gsystem.functions";
import { getGSystemColaboradores } from "@/lib/gsystem-api.functions";
import { createUser, updateUserRole, updateUserName, deleteUser, resetUserPassword, updateUserGroup, setUserActive, getUserEmail, updateUserEmail, diagnosticoAcessoUsuario } from "@/lib/user-admin.functions";
import { toast } from "sonner";
import {
  Users, Link as LinkIcon, Unlink, Loader2, Bot, Clock, Headphones,
  Moon, FolderTree, RefreshCw, UserPlus, Pencil, Trash2, KeyRound, Building2,
  UserCheck, UserX,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { SectorGroupsManagement } from "@/components/configuracoes/sector-groups-management";
import { SignatureUpload } from "@/components/configuracoes/signature-upload";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

import { DescricaoTela } from "@/components/descricao-tela";
export const Route = createFileRoute("/configuracoes/usuarios")({
  component: UsuariosConfigPage,
});

type GSystemAgent = { id: string; name: string; status?: string; currentAttendanceId?: string };

const ROLE_LABEL: Record<string, string> = { admin: "Admin", gestor: "Gestor", atendente: "Atendente" };
const ROLE_VARIANT = (role: string) => {
  if (role === "admin") return "destructive" as const;
  if (role === "gestor") return "default" as const;
  return "secondary" as const;
};

function UsuariosConfigPage() {
  const { isAuthenticated, isLoading, hasRole, user: currentUser } = useAuth();
  const isAdmin = hasRole("admin");
  const queryClient = useQueryClient();

  // Dialog states
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState("");

  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "gestor" | "atendente">("atendente");
  const [newGroupId, setNewGroupId] = useState<string>("none");

  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editUserId, setEditUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editEmailOriginal, setEditEmailOriginal] = useState("");
  const [editRole, setEditRole] = useState<"admin" | "gestor" | "atendente">("atendente");
  const [editTargetMinutes, setEditTargetMinutes] = useState<string>("");
  const [editCanAccessAiManager, setEditCanAccessAiManager] = useState<boolean>(true);
  const [editPanelOnly, setEditPanelOnly] = useState<boolean>(false);
  const [editChatAvailable, setEditChatAvailable] = useState<boolean>(true);

  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteUserId, setDeleteUserId] = useState<string | null>(null);
  const [deleteUserName, setDeleteUserName] = useState("");

  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetUserId, setResetUserId] = useState<string | null>(null);
  const [resetUserNameLabel, setResetUserNameLabel] = useState("");
  const [resetPassword, setResetPassword] = useState("");

  const [userTab, setUserTab] = useState<"ativos" | "inativos">("ativos");
  const [sectorDialogOpen, setSectorDialogOpen] = useState(false);
  const [sectorUserId, setSectorUserId] = useState<string | null>(null);
  const [sectorUserName, setSectorUserName] = useState("");
  const [selectedSectorIds, setSelectedSectorIds] = useState<string[]>([]);

  // ========== Data queries ==========
  const { data: profiles = [], isLoading: profilesLoading } = useQuery({
    queryKey: ["admin-profiles"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, name, avatar_url, group_id, attendance_target_minutes, can_access_ai_manager, is_active, panel_only, is_chat_available, last_seen_at")
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
    // Atualiza o status online/offline da lista a cada minuto.
    refetchInterval: 60_000,
  });

  const { data: userRoles = [] } = useQuery({
    queryKey: ["admin-user-roles"],
    queryFn: async () => {
      const { data, error } = await supabase.from("user_roles").select("user_id, role");
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
  });

  const { data: gsystemLinks = [] } = useQuery({
    queryKey: ["admin-gsystem-links"],
    queryFn: async () => {
      const { data, error } = await supabase.from("user_gsystem_links").select("*");
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
  });

  const { data: channels = [] } = useQuery({
    queryKey: ["admin-channels"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("channels")
        .select("id, name")
        .eq("is_active", true);
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
  });

  // Local sectors and assignments
  const { data: localSectors = [] } = useQuery({
    queryKey: ["local-sectors-active"],
    queryFn: async () => {
      const { data, error } = await supabase.from("sectors").select("id, name, group_id").eq("is_active", true).order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
  });

  const { data: sectorGroups = [] } = useQuery({
    queryKey: ["sector-groups"],
    queryFn: async () => {
      const { data, error } = await supabase.from("sector_groups").select("id, name").eq("is_active", true).order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
  });

  const { data: userSectorAssignments = [] } = useQuery({
    queryKey: ["user-sector-assignments"],
    queryFn: async () => {
      const { data, error } = await supabase.from("user_sector_assignments").select("*");
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated && isAdmin,
  });

  const firstChannelId = channels[0]?.id;

  const { data: gsystemAgents = [] } = useQuery({
    queryKey: ["gsystem-agents", firstChannelId],
    queryFn: async () => {
      try {
        const result = await getGSystemColaboradores();
        return Array.isArray(result) ? (result as GSystemAgent[]) : [];
      } catch { return []; }
    },
    enabled: isAuthenticated && isAdmin,
  });

  const { data: chatsData, isLoading: chatsLoading, refetch: refetchChats } = useQuery({
    queryKey: ["gsystem-chats-tree", firstChannelId],
    queryFn: async () => {
      if (!firstChannelId) return { chats: [], users: [] };
      try {
        const result = await listAllOpenChats({ data: { channelId: firstChannelId } });
        const data = result as { chats: any[]; users: any[]; total?: number };
        return { chats: Array.isArray(data?.chats) ? data.chats : [], users: Array.isArray(data?.users) ? data.users : [] };
      } catch { return { chats: [], users: [] }; }
    },
    enabled: !!firstChannelId,
    staleTime: 30000,
  });

  const allChats = chatsData?.chats || [];
  const automaticChats = allChats.filter((c) => c.status === 0 || c.status === "AUTOMATIC");
  const waitingChats = allChats.filter((c) => c.status === 1 || c.status === "WAITING" || c.status === "PENDING");
  const attendingChats = allChats.filter((c) => c.status === 2 || c.status === "OPEN");
  const outOfHourChats = allChats.filter((c) => (c.timeInOutOfHour && c.timeInOutOfHour > 0) || c.status === "OUT_OF_HOUR");

  // ========== Mutations ==========
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-profiles"] });
    queryClient.invalidateQueries({ queryKey: ["admin-user-roles"] });
    queryClient.invalidateQueries({ queryKey: ["admin-gsystem-links"] });
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      // "newGroupId" guarda o SETOR escolhido: as permissões vêm dos setores do usuário.
      const result = await createUser({ data: { email: newEmail, password: newPassword, name: newName, role: newRole, groupId: null } });
      if (newGroupId !== "none" && (result as any)?.userId) {
        const { error } = await supabase.from("user_sector_assignments").insert({ user_id: (result as any).userId, sector_id: newGroupId });
        if (error) toast.warning(`Usuário criado, mas não consegui ligar ao setor: ${error.message}`);
        queryClient.invalidateQueries({ queryKey: ["user-sector-assignments"] });
      }
      return result;
    },
    onSuccess: () => {
      toast.success("Usuário criado com sucesso");
      invalidateAll();
      setCreateDialogOpen(false);
      setNewEmail(""); setNewPassword(""); setNewName(""); setNewRole("atendente"); setNewGroupId("none");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const editMutation = useMutation({
    mutationFn: async () => {
      if (!editUserId) return;
      await updateUserName({ data: { targetUserId: editUserId, name: editName } });
      const novoEmail = editEmail.trim().toLowerCase();
      if (editEmailOriginal && novoEmail && novoEmail !== editEmailOriginal.toLowerCase()) {
        await updateUserEmail({ data: { targetUserId: editUserId, email: novoEmail } });
        setEditEmailOriginal(novoEmail);
      }
      // O próprio papel não pode ser alterado; ao editar a si mesmo, mantém o papel atual.
      if (editUserId !== currentUser?.id) {
        await updateUserRole({ data: { targetUserId: editUserId, role: editRole } });
      }
      const parsed = editTargetMinutes.trim() === "" ? null : Math.max(0, Number(editTargetMinutes));
      const { error: profErr } = await supabase
        .from("profiles")
        .update({
          attendance_target_minutes: Number.isFinite(parsed as number) ? parsed : null,
          can_access_ai_manager: editCanAccessAiManager,
          panel_only: editPanelOnly,
          // Usuário somente-painel não pode receber chats
          // Status manual Online/Offline (recebe conversas). Somente-painel fica sempre offline.
          is_chat_available: editPanelOnly ? false : editChatAvailable,
        } as any)
        .eq("user_id", editUserId);
      if (profErr) throw profErr;
      // Setores
      await supabase.from("user_sector_assignments").delete().eq("user_id", editUserId);
      if (selectedSectorIds.length > 0) {
        const { error: secErr } = await supabase
          .from("user_sector_assignments")
          .insert(selectedSectorIds.map((sid) => ({ user_id: editUserId, sector_id: sid })));
        if (secErr) throw secErr;
      }
      // Vínculo GSystem
      const existing = gsystemLinks.find((l) => l.user_id === editUserId);
      if (selectedAgentId && selectedAgentId !== existing?.gsystem_user_id) {
        const agent = gsystemAgents.find((a) => a.id === selectedAgentId);
        const { error: linkErr } = await supabase.from("user_gsystem_links").upsert(
          { user_id: editUserId, gsystem_user_id: selectedAgentId, gsystem_user_name: agent?.name || selectedAgentId, channel_id: firstChannelId || null },
          { onConflict: "user_id,channel_id" }
        );
        if (linkErr) throw linkErr;
      } else if (!selectedAgentId && existing) {
        const { error: unErr } = await supabase.from("user_gsystem_links").delete().eq("id", existing.id);
        if (unErr) throw unErr;
      }
    },
    onSuccess: () => {
      toast.success("Usuário atualizado");
      queryClient.invalidateQueries({ queryKey: ["user-sector-assignments"] });
      invalidateAll();
      setEditDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!deleteUserId) return;
      return deleteUser({ data: { targetUserId: deleteUserId } });
    },
    onSuccess: () => {
      toast.success("Usuário excluído");
      invalidateAll();
      setDeleteDialogOpen(false);
      setEditDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [diagAcesso, setDiagAcesso] = useState<Awaited<ReturnType<typeof diagnosticoAcessoUsuario>> | null>(null);
  // Redefinir = grava a senha, confirma o e-mail, tira bloqueio indevido e TESTA o login de verdade.
  const resetMutation = useMutation({
    mutationFn: async () => {
      const target = editDialogOpen ? editUserId : resetUserId;
      if (!target || !resetPassword) return null;
      return diagnosticoAcessoUsuario({ data: { targetUserId: target, senha: resetPassword, corrigir: true } });
    },
    onSuccess: (r) => {
      if (!r) return;
      setDiagAcesso(r);
      if (r.teste?.ok) toast.success(`Senha redefinida e testada: o login com ${r.emailConta} funcionou.`);
      else toast.error(`Senha gravada, mas o teste de login falhou: ${r.teste?.mensagem ?? "sem detalhe"}`);
      setResetDialogOpen(false);
      setResetPassword("");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  useEffect(() => { setDiagAcesso(null); }, [editUserId]);
  const diagMutation = useMutation({
    mutationFn: async (target: string) => diagnosticoAcessoUsuario({ data: { targetUserId: target, corrigir: false } }),
    onSuccess: (r) => setDiagAcesso(r),
    onError: (e: Error) => toast.error(e.message),
  });

  const linkMutation = useMutation({
    mutationFn: async ({ userId, agentId, agentName }: { userId: string; agentId: string; agentName: string }) => {
      const { error } = await supabase.from("user_gsystem_links").upsert(
        { user_id: userId, gsystem_user_id: agentId, gsystem_user_name: agentName, channel_id: firstChannelId || null },
        { onConflict: "user_id,channel_id" }
      );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Agente vinculado com sucesso");
      queryClient.invalidateQueries({ queryKey: ["admin-gsystem-links"] });
      setLinkDialogOpen(false);
    },
    onError: (e: Error) => toast.error(`Erro ao vincular: ${e.message}`),
  });

  const unlinkMutation = useMutation({
    mutationFn: async (linkId: string) => {
      const { error } = await supabase.from("user_gsystem_links").delete().eq("id", linkId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Vínculo removido");
      queryClient.invalidateQueries({ queryKey: ["admin-gsystem-links"] });
    },
    onError: (e: Error) => toast.error(`Erro ao desvincular: ${e.message}`),
  });

  const sectorAssignMutation = useMutation({
    mutationFn: async ({ userId, sectorIds }: { userId: string; sectorIds: string[] }) => {
      // Remove all existing assignments
      await supabase.from("user_sector_assignments").delete().eq("user_id", userId);
      // Insert new ones
      if (sectorIds.length > 0) {
        const rows = sectorIds.map((sid) => ({ user_id: userId, sector_id: sid }));
        const { error } = await supabase.from("user_sector_assignments").insert(rows);
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success("Setores do usuário atualizados");
      queryClient.invalidateQueries({ queryKey: ["user-sector-assignments"] });
      setSectorDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const groupAssignMutation = useMutation({
    mutationFn: async ({ userId, groupId }: { userId: string; groupId: string | null }) => {
      await updateUserGroup({ data: { targetUserId: userId, groupId } });
    },
    onSuccess: () => {
      toast.success("Grupo do usuário atualizado");
      queryClient.invalidateQueries({ queryKey: ["admin-profiles"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const quickRoleMutation = useMutation({
    mutationFn: async ({ userId, role }: { userId: string; role: "admin" | "gestor" | "atendente" }) => {
      await updateUserRole({ data: { targetUserId: userId, role } });
    },
    onSuccess: (_d, vars) => {
      toast.success(`Papel alterado para ${ROLE_LABEL[vars.role]}`);
      queryClient.invalidateQueries({ queryKey: ["admin-user-roles"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const activeMutation = useMutation({
    mutationFn: async ({ userId, active }: { userId: string; active: boolean }) => {
      await setUserActive({ data: { targetUserId: userId, active } });
    },
    onSuccess: (_d, vars) => {
      toast.success(vars.active ? "Usuário reativado" : "Usuário inativado — acesso suspenso e fora da fila de chats");
      queryClient.invalidateQueries({ queryKey: ["admin-profiles"] });
      setEditDialogOpen(false);
      setUserTab(vars.active ? "ativos" : "inativos");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // ========== Helpers ==========
  const getRolesForUser = (userId: string) => userRoles.filter((r) => r.user_id === userId).map((r) => r.role);
  const getLinkForUser = (userId: string) => gsystemLinks.find((l) => l.user_id === userId);
  const getSectorsForUser = (userId: string) => userSectorAssignments.filter((a) => a.user_id === userId).map((a) => a.sector_id);

  const handleOpenLink = (userId: string) => {
    setSelectedUserId(userId);
    const existing = getLinkForUser(userId);
    setSelectedAgentId(existing?.gsystem_user_id || "");
    setLinkDialogOpen(true);
  };

  const handleSaveLink = () => {
    if (!selectedUserId || !selectedAgentId) return;
    const agent = gsystemAgents.find((a) => a.id === selectedAgentId);
    linkMutation.mutate({ userId: selectedUserId, agentId: selectedAgentId, agentName: agent?.name || selectedAgentId });
  };

  const handleOpenSectors = (profile: { user_id: string; name: string }) => {
    setSectorUserId(profile.user_id);
    setSectorUserName(profile.name || "Sem nome");
    setSelectedSectorIds(getSectorsForUser(profile.user_id));
    setSectorDialogOpen(true);
  };

  const handleOpenEdit = (profile: { user_id: string; name: string; attendance_target_minutes?: number | null; can_access_ai_manager?: boolean | null; panel_only?: boolean | null }) => {
    setEditUserId(profile.user_id);
    setEditName(profile.name || "");
    setEditEmail("");
    setEditEmailOriginal("");
    getUserEmail({ data: { targetUserId: profile.user_id } })
      .then((r) => { setEditEmail(r?.email || ""); setEditEmailOriginal(r?.email || ""); })
      .catch(() => { setEditEmail(""); setEditEmailOriginal(""); });
    const roles = getRolesForUser(profile.user_id);
    setEditRole((roles[0] as any) || "atendente");
    setEditTargetMinutes(
      profile.attendance_target_minutes != null ? String(profile.attendance_target_minutes) : ""
    );
    setEditCanAccessAiManager(profile.can_access_ai_manager ?? true);
    setEditPanelOnly(profile.panel_only ?? false);
    setEditChatAvailable((profile as any).is_chat_available ?? true);
    setSelectedSectorIds(getSectorsForUser(profile.user_id));
    setSelectedAgentId(getLinkForUser(profile.user_id)?.gsystem_user_id || "");
    setResetPassword("");
    setEditDialogOpen(true);
  };

  const handleOpenReset = (profile: { user_id: string; name: string }) => {
    setResetUserId(profile.user_id);
    setResetUserNameLabel(profile.name || "Sem nome");
    setResetPassword("");
    setResetDialogOpen(true);
  };

  const handleOpenDelete = (profile: { user_id: string; name: string }) => {
    setDeleteUserId(profile.user_id);
    setDeleteUserName(profile.name || "Sem nome");
    setDeleteDialogOpen(true);
  };

  const visibleProfiles = profiles.filter((p) => (userTab === "ativos" ? p.is_active !== false : p.is_active === false));
  const colunasUsuarios = useMemo<TableColumn<(typeof profiles)[number]>[]>(() => [
    { id: "nome", label: "Nome", value: (p) => p.name || "Sem nome" },
    {
      id: "papeis", label: "Papéis",
      value: (p) => { const r = userRoles.find((x) => x.user_id === p.user_id)?.role; return r ? ROLE_LABEL[r] || r : ""; },
    },
    {
      id: "setores", label: "Setores",
      value: (p) => userSectorAssignments
        .filter((a) => a.user_id === p.user_id)
        .map((a) => localSectors.find((s) => s.id === a.sector_id)?.name || "?")
        .join(", "),
    },
    { id: "agente", label: "Agente GSystem", value: (p) => gsystemLinks.find((l) => l.user_id === p.user_id)?.gsystem_user_name || "Não vinculado" },
  ], [userRoles, userSectorAssignments, localSectors, gsystemLinks]);
  const tabelaUsuarios = useTableColumns("config-usuarios", colunasUsuarios, visibleProfiles);
  const paginacaoUsuarios = usePagination(tabelaUsuarios.filteredRows, { storageKey: "config-usuarios", resetKeys: [tabelaUsuarios.filters, userTab] });
  const thU = (id: string) => <ColumnFilterHeader column={colunasUsuarios.find((c) => c.id === id)!} state={tabelaUsuarios} />;

  if (isLoading || !isAuthenticated) return null;
  if (!isAdmin) {
    return (
      <AppLayout>
        <div className="flex items-center justify-center h-64">
          <p className="text-muted-foreground">Acesso restrito a administradores.</p>
        </div>
      </AppLayout>
    );
  }

  const categories = [
    { label: "Automático", icon: Bot, color: "text-blue-600 bg-blue-50 border-blue-200", count: automaticChats.length },
    { label: "Aguardando", icon: Clock, color: "text-amber-600 bg-amber-50 border-amber-200", count: waitingChats.length },
    { label: "Em atendimento", icon: Headphones, color: "text-emerald-600 bg-emerald-50 border-emerald-200", count: attendingChats.length },
    { label: "Fora de hora", icon: Moon, color: "text-purple-600 bg-purple-50 border-purple-200", count: outOfHourChats.length },
  ];

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">Usuários<DescricaoTela chave="config.usuarios" padrao="Usuários do Gestão: papéis, menus liberados e vínculo com os agentes do GSystem." /></h1>
          <p className="text-sm text-muted-foreground">
            Gestão de usuários, papéis e vinculação com agentes do GSystem
          </p>
        </div>

        {/* ========== Árvore de Atendimento ========== */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <FolderTree className="h-4 w-4" /> Árvore de Atendimento — GSystem
            </CardTitle>
            <Button size="sm" variant="ghost" onClick={() => refetchChats()} disabled={chatsLoading}>
              <RefreshCw className={`h-3.5 w-3.5 ${chatsLoading ? "animate-spin" : ""}`} />
            </Button>
          </CardHeader>
          <CardContent>
            {!firstChannelId ? (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhum canal ativo configurado.</p>
            ) : chatsLoading ? (
              <div className="flex items-center justify-center py-6">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Categorias</p>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {categories.map((cat) => (
                      <div key={cat.label} className={`flex items-center gap-2 rounded-lg border p-3 ${cat.color}`}>
                        <cat.icon className="h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-medium truncate">{cat.label}</p>
                          <p className="text-lg font-bold leading-tight">{cat.count}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <Separator />

                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Agentes Online</p>
                  {gsystemAgents.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum agente encontrado.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {gsystemAgents.map((agent) => {
                        const isOnline = agent.status === "ONLINE" || agent.status === "online";
                        const isBusy = !!agent.currentAttendanceId;
                        const link = gsystemLinks.find((l) => l.gsystem_user_id === agent.id);
                        return (
                          <div key={agent.id} className="flex items-center gap-2 rounded-md border border-border bg-card p-2.5">
                            <span className={`h-2 w-2 rounded-full shrink-0 ${isOnline ? (isBusy ? "bg-amber-500" : "bg-emerald-500") : "bg-muted-foreground"}`} />
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium truncate">{agent.name}</p>
                              {link && (
                                <p className="text-xs text-muted-foreground truncate flex items-center gap-1">
                                  <LinkIcon className="h-2.5 w-2.5" />
                                  {profiles.find((p) => p.user_id === link.user_id)?.name || "Vinculado"}
                                </p>
                              )}
                            </div>
                            <Badge variant="outline" className="text-[10px] shrink-0">
                              {isOnline ? (isBusy ? "Ocupado" : "Online") : "Offline"}
                            </Badge>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ========== Tabela de Usuários ========== */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4" /> Usuários do Sistema
            </CardTitle>
            <Button size="sm" onClick={() => setCreateDialogOpen(true)}>
              <UserPlus className="h-4 w-4 mr-1" /> Novo Usuário
            </Button>
          </CardHeader>
          <CardContent>
            {profilesLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : (
              <div className="flex gap-2 mb-3">
                <Button size="sm" variant={userTab === "ativos" ? "default" : "outline"} onClick={() => setUserTab("ativos")}>
                  Ativos ({profiles.filter((p) => p.is_active !== false).length})
                </Button>
                <Button size="sm" variant={userTab === "inativos" ? "default" : "outline"} onClick={() => setUserTab("inativos")}>
                  Inativos ({profiles.filter((p) => p.is_active === false).length})
                </Button>
              </div>
            )}
            {profilesLoading ? null : visibleProfiles.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">{userTab === "ativos" ? "Nenhum usuário ativo." : "Nenhum usuário inativo."}</p>
            ) : (
              <div className="space-y-2">
              <TableToolbar state={tabelaUsuarios} fileName={`usuarios-${userTab}`} count={tabelaUsuarios.filteredRows.length} semColunas />
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{thU("nome")}</TableHead>
                    <TableHead>{thU("papeis")}</TableHead>
                    <TableHead>{thU("setores")}</TableHead>
                    <TableHead>{thU("agente")}</TableHead>
                    <TableHead className="w-[80px]">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tabelaUsuarios.filteredRows.length === 0 && (
                    <TableRow><TableCell colSpan={5} className="text-sm text-muted-foreground text-center py-4">Nenhum usuário com esses filtros.</TableCell></TableRow>
                  )}
                  {paginacaoUsuarios.linhas.map((profile) => {
                    const roles = getRolesForUser(profile.user_id);
                    const link = getLinkForUser(profile.user_id);
                    const userSectors = getSectorsForUser(profile.user_id);
                    const isSelf = profile.user_id === currentUser?.id;
                    return (
                      <TableRow key={profile.user_id} className={profile.is_active === false ? "opacity-60" : undefined}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-2">
                            <UserStatusDot available={(profile as any).is_chat_available} lastSeen={(profile as any).last_seen_at} />
                            <span>{profile.name || "Sem nome"}</span>
                            {profile.is_active === false && (
                              <Badge variant="outline" className="text-[10px] border-destructive text-destructive">Inativo</Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            {roles.length > 0 && (
                              <Badge variant={ROLE_VARIANT(roles[0])} className="text-xs shrink-0">
                                {ROLE_LABEL[roles[0]] || roles[0]}
                              </Badge>
                            )}
                            {isSelf && <span className="text-xs text-muted-foreground">(você)</span>}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1 flex-wrap">
                            {userSectors.length > 0 ? userSectors.map((sid) => {
                              const sec = localSectors.find((s) => s.id === sid);
                              return <Badge key={sid} variant="outline" className="text-xs">{sec?.name || "?"}</Badge>;
                            }) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          {link ? (
                            <div className="flex items-center gap-1.5">
                              <LinkIcon className="h-3.5 w-3.5 text-primary" />
                              <span className="text-sm">{link.gsystem_user_name}</span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Não vinculado</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex gap-1">
                            <Button size="sm" variant="outline" onClick={() => handleOpenEdit(profile)} title="Editar">
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <TablePagination state={paginacaoUsuarios} />
              </div>
            )}
          </CardContent>
        </Card>

        <SectorGroupsManagement />
      </div>

      {/* ========== Create User Dialog ========== */}
      <Dialog open={createDialogOpen} onOpenChange={setCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo Usuário</DialogTitle>
            <DialogDescription>Crie um novo usuário de acesso ao sistema. Ele já poderá fazer login imediatamente.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome completo" />
            </div>
            <div className="space-y-2">
              <Label>E-mail</Label>
              <Input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="email@exemplo.com" />
            </div>
            <div className="space-y-2">
              <Label>Senha</Label>
              <Input type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Mínimo 6 caracteres" />
            </div>
            <div className="space-y-2">
              <Label>Papel</Label>
              <Select value={newRole} onValueChange={(v) => setNewRole(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="atendente">Atendente</SelectItem>
                  <SelectItem value="gestor">Gestor</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Setor</Label>
              <Select value={newGroupId} onValueChange={setNewGroupId}>
                <SelectTrigger><SelectValue placeholder="Selecionar setor" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sem setor (definir depois)</SelectItem>
                  {localSectors.map((g) => (
                    <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setCreateDialogOpen(false)}>Cancelar</Button>
              <Button onClick={() => createMutation.mutate()} disabled={createMutation.isPending || !newEmail || !newPassword || !newName}>
                {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Criar Usuário
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ========== Edit User Dialog ========== */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar Usuário</DialogTitle>
            <DialogDescription>Papel, setores, vínculo GSystem, senha e status do usuário.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label>E-mail de acesso</Label>
              <Input
                type="email"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                disabled={!editEmailOriginal}
                placeholder={editEmailOriginal ? undefined : "Carregando..."}
              />
              <p className="text-xs text-muted-foreground">
                {editEmailOriginal && editEmail.trim().toLowerCase() !== editEmailOriginal.toLowerCase()
                  ? "Ao salvar, o login passa a ser feito com o novo e-mail; o antigo deixa de funcionar. A senha continua a mesma."
                  : "E-mail usado para login."}
              </p>
            </div>
            <div className="space-y-2">
              <Label>Nome</Label>
              <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Papel</Label>
              <Select value={editRole} onValueChange={(v) => setEditRole(v as any)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="atendente">Atendente</SelectItem>
                  <SelectItem value="gestor">Gestor</SelectItem>
                  <SelectItem value="admin">Admin</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Meta de tempo de atendimento (minutos)</Label>
              <Input
                type="number"
                min={0}
                placeholder="Ex.: 15"
                value={editTargetMinutes}
                onChange={(e) => setEditTargetMinutes(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Tempo médio alvo para finalizar um atendimento. Aparece como meta na Central de Atendimento.
              </p>
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Acesso ao Relatório do Gerente IA</Label>
                <p className="text-xs text-muted-foreground">
                  Libera a aba "Relatório IA" em Configurações &gt; Assistente IA para este gestor.
                </p>
              </div>
              <Switch
                checked={editCanAccessAiManager}
                onCheckedChange={setEditCanAccessAiManager}
              />
            </div>
            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Apenas Painel TV</Label>
                <p className="text-xs text-muted-foreground">
                  O usuário terá acesso somente ao menu Painel TV e não aparecerá em filas de atendimento, transferências ou distribuição de conversas.
                </p>
              </div>
              <Switch
                checked={editPanelOnly}
                onCheckedChange={setEditPanelOnly}
              />
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div className="space-y-0.5">
                <Label className="text-sm font-medium">Status: {editPanelOnly ? "Offline" : editChatAvailable ? "Online" : "Offline"}</Label>
                <p className="text-xs text-muted-foreground">
                  Online: o usuário pode receber conversas e aparece disponível para transferências. Offline: não recebe conversas novas.
                  {editPanelOnly && " Usuário somente Painel TV fica sempre offline."}
                </p>
              </div>
              <Switch checked={!editPanelOnly && editChatAvailable} disabled={editPanelOnly} onCheckedChange={setEditChatAvailable} />
            </div>
            {editUserId && <SignatureUpload userId={editUserId} />}

            <div className="space-y-2 rounded-lg border p-3">
              <Label className="text-sm font-medium flex items-center gap-1"><Building2 className="h-3.5 w-3.5" /> Setores</Label>
              {localSectors.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhum setor cadastrado.</p>
              ) : (
                <div className="grid grid-cols-2 gap-1.5">
                  {localSectors.map((sector) => (
                    <label key={sector.id} className="flex items-center gap-2 cursor-pointer text-sm">
                      <Checkbox
                        checked={selectedSectorIds.includes(sector.id)}
                        onCheckedChange={(checked) =>
                          setSelectedSectorIds((prev) => (checked ? [...prev, sector.id] : prev.filter((id) => id !== sector.id)))
                        }
                      />
                      {sector.name}
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 rounded-lg border p-3">
              <Label className="text-sm font-medium flex items-center gap-1"><LinkIcon className="h-3.5 w-3.5" /> Agente GSystem</Label>
              <div className="flex gap-2">
                <Select value={selectedAgentId || "none"} onValueChange={(v) => setSelectedAgentId(v === "none" ? "" : v)}>
                  <SelectTrigger><SelectValue placeholder="Não vinculado" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Não vinculado</SelectItem>
                    {gsystemAgents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {editUserId && editUserId !== currentUser?.id && (
              <>
                <div className="space-y-2 rounded-lg border p-3">
                  <Label className="text-sm font-medium flex items-center gap-1"><KeyRound className="h-3.5 w-3.5" /> Redefinir senha</Label>
                  <div className="flex gap-2">
                    <Input type="password" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} placeholder="Nova senha (mín. 6)" />
                    <Button
                      variant="outline"
                      disabled={resetMutation.isPending || resetPassword.length < 6}
                      onClick={() => resetMutation.mutate()}
                    >
                      {resetMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                      Redefinir
                    </Button>
                    <Button variant="ghost" disabled={diagMutation.isPending} onClick={() => diagMutation.mutate(editUserId)}>
                      {diagMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}Diagnosticar acesso
                    </Button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">Ao redefinir, o sistema também confirma o e-mail, tira bloqueio indevido e testa o login com a nova senha.</p>
                  {diagAcesso && (
                    <div className="text-xs rounded bg-muted p-2 space-y-0.5">
                      <div>E-mail de login: <b>{diagAcesso.emailConta}</b></div>
                      <div>Ativo: {diagAcesso.ativo ? "sim" : "não"} · E-mail confirmado: {diagAcesso.confirmado ? "sim" : "não"} · Bloqueado: {diagAcesso.banidoAte ? "sim" : "não"}</div>
                      <div>Último login: {diagAcesso.ultimoLogin ? new Date(diagAcesso.ultimoLogin).toLocaleString("pt-BR") : "nunca"}</div>
                      {diagAcesso.problemas.length > 0 && <div className="text-destructive">Problemas: {diagAcesso.problemas.join(" ")}</div>}
                      {diagAcesso.corrigido.length > 0 && <div>Corrigido: {diagAcesso.corrigido.join(", ")}</div>}
                      {diagAcesso.teste && <div className={diagAcesso.teste.ok ? "text-emerald-700" : "text-destructive"}>Teste de login: {diagAcesso.teste.mensagem}</div>}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2 rounded-lg border border-destructive/40 p-3">
                  {(() => {
                    const prof = profiles.find((p) => p.user_id === editUserId);
                    const isInactive = prof?.is_active === false;
                    return (
                      <>
                        <Button
                          variant="outline"
                          disabled={activeMutation.isPending}
                          onClick={() => {
                            const msg = isInactive
                              ? `Reativar "${editName}"?`
                              : `Inativar "${editName}"? Ele perderá acesso ao sistema e deixará de receber novas conversas.`;
                            if (confirm(msg)) activeMutation.mutate({ userId: editUserId, active: isInactive });
                          }}
                        >
                          {isInactive ? <UserCheck className="h-4 w-4 mr-1" /> : <UserX className="h-4 w-4 mr-1" />}
                          {isInactive ? "Reativar usuário" : "Inativar usuário"}
                        </Button>
                        <Button
                          variant="ghost"
                          className="text-destructive"
                          onClick={() => { setDeleteUserId(editUserId); setDeleteUserName(editName); setDeleteDialogOpen(true); }}
                        >
                          <Trash2 className="h-4 w-4 mr-1" /> Excluir usuário
                        </Button>
                      </>
                    );
                  })()}
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditDialogOpen(false)}>Cancelar</Button>
              <Button onClick={() => editMutation.mutate()} disabled={editMutation.isPending || !editName}>
                {editMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Salvar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ========== Delete Confirm Dialog ========== */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir Usuário</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir <strong>{deleteUserName}</strong>? Esta ação é irreversível e removerá o acesso deste usuário ao sistema.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ========== Reset Password Dialog ========== */}
      <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Redefinir Senha</DialogTitle>
            <DialogDescription>Defina uma nova senha para <strong>{resetUserNameLabel}</strong>.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div className="space-y-2">
              <Label>Nova Senha</Label>
              <Input type="password" value={resetPassword} onChange={(e) => setResetPassword(e.target.value)} placeholder="Mínimo 6 caracteres" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setResetDialogOpen(false)}>Cancelar</Button>
              <Button onClick={() => resetMutation.mutate()} disabled={resetMutation.isPending || resetPassword.length < 6}>
                {resetMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Redefinir Senha
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ========== Link GSystem Dialog ========== */}
      <Dialog open={linkDialogOpen} onOpenChange={setLinkDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Vincular Agente GSystem</DialogTitle>
            <DialogDescription>Selecione o agente do GSystem para vincular a este usuário. Isso garante que as interações no chat e chamados sejam exibidas com o nome correto.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            <div>
              <p className="text-sm font-medium mb-1">Usuário</p>
              <p className="text-sm text-muted-foreground">
                {profiles.find((p) => p.user_id === selectedUserId)?.name || "—"}
              </p>
            </div>
            <div>
              <p className="text-sm font-medium mb-1">Agente GSystem</p>
              {gsystemAgents.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum canal ativo ou agentes encontrados.</p>
              ) : (
                <Select value={selectedAgentId} onValueChange={setSelectedAgentId}>
                  <SelectTrigger><SelectValue placeholder="Selecione um agente" /></SelectTrigger>
                  <SelectContent>
                    {gsystemAgents.map((agent) => (
                      <SelectItem key={agent.id} value={agent.id}>{agent.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setLinkDialogOpen(false)}>Cancelar</Button>
              <Button onClick={handleSaveLink} disabled={!selectedAgentId || linkMutation.isPending}>
                {linkMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Vincular
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ========== Sector Assignment Dialog ========== */}
      <Dialog open={sectorDialogOpen} onOpenChange={setSectorDialogOpen}>
        <DialogContent className="max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Setores de {sectorUserName}</DialogTitle>
            <DialogDescription>Selecione os setores que este usuário pode atender.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 pt-2">
            {localSectors.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum setor cadastrado. Cadastre setores em Configurações &gt; Encaminhamento.</p>
            ) : (
              <>
                <div className="space-y-1.5">
                  {localSectors.map((sector) => (
                    <label key={sector.id} className="flex items-center gap-2 cursor-pointer rounded-md border border-border p-2 hover:bg-accent/50">
                      <Checkbox
                        checked={selectedSectorIds.includes(sector.id)}
                        onCheckedChange={(checked) => {
                          setSelectedSectorIds((prev) =>
                            checked ? [...prev, sector.id] : prev.filter((id) => id !== sector.id)
                          );
                        }}
                      />
                      <span className="text-sm">{sector.name}</span>
                    </label>
                  ))}
                </div>
              </>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setSectorDialogOpen(false)}>Cancelar</Button>
              <Button
                onClick={() => sectorUserId && sectorAssignMutation.mutate({ userId: sectorUserId, sectorIds: selectedSectorIds })}
                disabled={sectorAssignMutation.isPending}
              >
                {sectorAssignMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Salvar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </AppLayout>
  );
}

/** Bolinha de status: Online = marcado como online e com o sistema aberto nos últimos 2 minutos. */
function UserStatusDot({ available, lastSeen }: { available?: boolean | null; lastSeen?: string | null }) {
  const logado = !!lastSeen && Date.now() - new Date(lastSeen).getTime() < 2 * 60 * 1000;
  const online = logado && available !== false;
  const visto = lastSeen ? new Date(lastSeen).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "nunca";
  const title = online
    ? "Online"
    : available === false
      ? `Offline (marcado manualmente) · visto por último: ${visto}`
      : `Offline · visto por último: ${visto}`;
  return (
    <span className="flex items-center gap-1 shrink-0" title={title}>
      <span className={`h-2.5 w-2.5 rounded-full ${online ? "bg-emerald-500" : "bg-muted-foreground/40"}`} />
      <span className={`text-[10px] ${online ? "text-emerald-600" : "text-muted-foreground"}`}>{online ? "Online" : "Offline"}</span>
    </span>
  );
}
