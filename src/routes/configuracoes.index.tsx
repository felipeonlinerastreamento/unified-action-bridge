import { createFileRoute } from "@tanstack/react-router";
import { AutentiqueIntegracao } from "@/components/configuracoes/autentique-integracao";
import { BomControleIntegracao } from "@/components/configuracoes/bomcontrole-integracao";
import { NceIntegracao } from "@/components/configuracoes/nce-integracao";
import { KoreIntegracao } from "@/components/configuracoes/kore-integracao";
import { RevisaoMateriaisIntegracao } from "@/components/configuracoes/revisao-materiais-integracao";
import { GoogleDriveIntegracao } from "@/components/configuracoes/google-drive-integracao";
import { TesteInstalacaoIntegracao } from "@/components/configuracoes/teste-instalacao-integracao";
import { EmailFinanceiroIntegracao } from "@/components/configuracoes/email-financeiro-integracao";
import { useState, useEffect, useMemo } from "react";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Plus, Wifi, WifiOff, Loader2, CheckCircle2, XCircle, RefreshCw, Clock, AlertTriangle, DatabaseZap, AlertCircle } from "lucide-react";
import { forceSyncGsystemClientes, testGsystemAuth } from "@/lib/gsystem-api.functions";
import { EmailChannelsConfig } from "@/components/configuracoes/email-channels-config";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";

import { DescricaoTela } from "@/components/descricao-tela";
type GsystemSyncStatusRow = {
  id: string;
  last_started_at: string | null;
  last_finished_at: string | null;
  last_success_at: string | null;
  items_count: number | null;
  last_error: string | null;
};

function GsystemRealStatusBanner() {
  const { data: status } = useQuery({
    queryKey: ["gsystem-sync-status", "equipamentos", "integracoes-card"],
    queryFn: async (): Promise<GsystemSyncStatusRow | null> => {
      const { data } = await supabase
        .from("gsystem_sync_status" as any)
        .select("*")
        .eq("id", "equipamentos")
        .maybeSingle();
      return (data as any) ?? null;
    },
    refetchInterval: 30_000,
  });

  const lastSuccess = status?.last_success_at ? new Date(status.last_success_at) : null;
  const running = status?.last_started_at && status?.last_finished_at
    ? new Date(status.last_started_at) > new Date(status.last_finished_at)
    : !!status?.last_started_at && !status?.last_finished_at;

  return (
    <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
      <div className="flex items-center gap-2 text-sm font-medium text-foreground">
        <DatabaseZap className="h-4 w-4 text-primary" />
        Status real da integração (banco)
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {running ? (
          <span className="flex items-center gap-1 text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Sincronizando agora...
          </span>
        ) : status?.last_error ? (
          <span className="flex items-center gap-1 text-destructive">
            <AlertCircle className="h-3.5 w-3.5" /> Falha na última sincronização
          </span>
        ) : lastSuccess ? (
          <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" /> Concluída com sucesso
          </span>
        ) : (
          <span className="flex items-center gap-1 text-muted-foreground">
            <Clock className="h-3.5 w-3.5" /> Nunca sincronizado
          </span>
        )}
        {lastSuccess && (
          <span className="text-muted-foreground">
            Última sincronização {formatDistanceToNow(lastSuccess, { addSuffix: true, locale: ptBR })}
            {typeof status?.items_count === "number" && ` — ${status.items_count} itens`}
          </span>
        )}
      </div>
      {status?.last_error && (
        <div className="flex items-start gap-2 rounded border border-destructive/30 bg-destructive/10 p-2 text-xs text-destructive">
          <XCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>{status.last_error}</span>
        </div>
      )}
    </div>
  );
}

export const Route = createFileRoute("/configuracoes/")({
  component: ConfiguracoesIndexPage,
});

function ConfiguracoesIndexPage() {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading || !isAuthenticated) return null;

  return (
    <AppLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">Integrações<DescricaoTela chave="config.integracoes" padrao="Conexões do Gestão com outros sistemas: GSystem, Google Drive, Autentique, e-mail, chips (1NCE, Kore), teste de instalação e canais de atendimento. Cada cartão mostra se a ligação está funcionando." /></h1>
          <p className="text-sm text-muted-foreground">Gerenciamento de canais e integrações com sistemas externos</p>
        </div>
        <GsystemConnectionTest />
        <GsystemForceSync />
        <GoogleDriveIntegracao />
        <AutentiqueIntegracao />
        <EmailFinanceiroIntegracao />
        <BomControleIntegracao />
        <NceIntegracao />
        <KoreIntegracao />
        <TesteInstalacaoIntegracao />
        <RevisaoMateriaisIntegracao />
        <ChannelsConfig />
        <EmailChannelsConfig />
      </div>
    </AppLayout>
  );
}

function GsystemConnectionTest() {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<any>(null);

  const handleTest = async () => {
    setTesting(true);
    setResult(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await testGsystemAuth({
        headers: { authorization: `Bearer ${session?.access_token}` },
      });
      setResult(res);
    } catch (err: any) {
      setResult({ success: false, message: err.message });
    }
    setTesting(false);
  };

  const statusColor = testing
    ? "border-muted bg-muted/30"
    : result?.success
      ? "border-emerald-200 bg-emerald-50"
      : result
        ? "border-destructive/30 bg-destructive/10"
        : "border-muted";

  const statusIcon = testing ? (
    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  ) : result?.success ? (
    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
  ) : result ? (
    <XCircle className="h-5 w-5 text-destructive" />
  ) : (
    <WifiOff className="h-5 w-5 text-muted-foreground" />
  );

  const statusLabel = testing
    ? "Verificando..."
    : result?.success
      ? "Conectado"
      : result
        ? "Falha na conexão"
        : "Não verificado";

  return (
    <Card className={`mb-6 transition-colors ${statusColor}`}>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {statusIcon}
          <div>
            <CardTitle className="text-base flex items-center gap-2">Integração GSystem API<DescricaoTela chave="config.integracao.gsystem" padrao="Ligação com a API do GSystem: clientes, veículos, equipamentos e contratos vêm de lá. O teste mostra se o login está funcionando." /></CardTitle>
            <p className="text-sm text-muted-foreground mt-0.5">
              {statusLabel}
              {result?.success && result?.workingField && (
                <> · Campo: <Badge variant="outline" className="ml-1 text-xs">{result.workingField}</Badge></>
              )}
            </p>
          </div>
        </div>
        <Button size="sm" variant="outline" onClick={handleTest} disabled={testing}>
          {testing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Wifi className="h-4 w-4 mr-1" />}
          {testing ? "Testando..." : "Testar Agora"}
        </Button>
      </CardHeader>
      {result && !result.success && (
        <CardContent>
          <div className="flex items-start gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
            <XCircle className="h-5 w-5 mt-0.5 shrink-0" />
            <div className="space-y-1 text-sm">
              <p className="font-medium">{result.message}</p>
              {result.attempts && (
                <div className="mt-2 space-y-1">
                  <p className="text-xs font-medium opacity-70">Tentativas:</p>
                  {result.attempts.map((a: any, i: number) => (
                    <p key={i} className="text-xs font-mono">
                      {a.success ? "✅" : "❌"} {a.field} → HTTP {a.status}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}

const SYNC_STATUS_KEY = "gsystem_sync_status_v1";

type SyncStatus = {
  lastRunAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  lastSummary: any | null;
  status: "idle" | "success" | "error";
};

function loadSyncStatus(): SyncStatus {
  if (typeof window === "undefined") return { lastRunAt: null, lastSuccessAt: null, lastError: null, lastSummary: null, status: "idle" };
  try {
    const raw = localStorage.getItem(SYNC_STATUS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { lastRunAt: null, lastSuccessAt: null, lastError: null, lastSummary: null, status: "idle" };
}

function saveSyncStatus(s: SyncStatus) {
  try { localStorage.setItem(SYNC_STATUS_KEY, JSON.stringify(s)); } catch {}
}

function formatRelative(iso: string | null): string {
  if (!iso) return "nunca";
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return `há ${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `há ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return `há ${d}d`;
}

function GsystemForceSync() {
  const [syncing, setSyncing] = useState(false);
  const [statusState, setStatusState] = useState<SyncStatus>(() => loadSyncStatus());
  const summary = statusState.lastSummary;

  useEffect(() => {
    const t = setInterval(() => setStatusState((s) => ({ ...s })), 30_000);
    return () => clearInterval(t);
  }, []);

  const handleForceSync = async () => {
    setSyncing(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await forceSyncGsystemClientes({
        headers: { authorization: `Bearer ${session?.access_token}` },
      });
      const now = new Date().toISOString();
      const next: SyncStatus = {
        lastRunAt: now,
        lastSuccessAt: now,
        lastError: null,
        lastSummary: res,
        status: "success",
      };
      setStatusState(next);
      saveSyncStatus(next);
      toast.success("Sincronização com GSystem concluída");
    } catch (err: any) {
      const now = new Date().toISOString();
      const next: SyncStatus = {
        ...statusState,
        lastRunAt: now,
        lastError: err?.message || "Erro desconhecido",
        status: "error",
      };
      setStatusState(next);
      saveSyncStatus(next);
      toast.error(err?.message || "Erro ao sincronizar com GSystem");
    } finally {
      setSyncing(false);
    }
  };

  const cardBorder = syncing
    ? "border-muted bg-muted/30"
    : statusState.status === "success"
      ? "border-emerald-200 bg-emerald-50/40"
      : statusState.status === "error"
        ? "border-destructive/30 bg-destructive/10"
        : "border-muted";

  const statusIcon = syncing ? (
    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
  ) : statusState.status === "success" ? (
    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
  ) : statusState.status === "error" ? (
    <AlertTriangle className="h-5 w-5 text-destructive" />
  ) : (
    <Clock className="h-5 w-5 text-muted-foreground" />
  );

  const statusLabel = syncing
    ? "Sincronizando..."
    : statusState.status === "success"
      ? "Sincronizado com sucesso"
      : statusState.status === "error"
        ? "Falha na última sincronização"
        : "Nunca sincronizado";

  return (
    <Card className={`transition-colors ${cardBorder}`}>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {statusIcon}
          <div>
            <CardTitle className="text-base flex items-center gap-2">Sincronização GSystem<DescricaoTela chave="config.integracao.gsystem-sync" padrao="Quando foi a última cópia dos dados do GSystem para o Gestão e o botão para forçar uma nova." /></CardTitle>
            <p className="text-sm text-muted-foreground mt-0.5">
              {statusLabel}
              {statusState.lastRunAt && (
                <> · Última execução {formatRelative(statusState.lastRunAt)}</>
              )}
            </p>
          </div>
        </div>
        <Button size="sm" onClick={handleForceSync} disabled={syncing}>
          {syncing ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}
          {syncing ? "Sincronizando..." : "Forçar sincronização"}
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <GsystemRealStatusBanner />
        <div className="grid gap-2 text-xs sm:grid-cols-2">
          <div className="flex items-center gap-2 text-muted-foreground">
            <Clock className="h-3.5 w-3.5" />
            Última execução: {statusState.lastRunAt ? new Date(statusState.lastRunAt).toLocaleString("pt-BR") : "nunca"}
          </div>
          <div className="flex items-center gap-2 text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Último sucesso: {statusState.lastSuccessAt ? new Date(statusState.lastSuccessAt).toLocaleString("pt-BR") : "nunca"}
          </div>
        </div>
        {statusState.lastError && (
          <div className="flex items-start gap-2 p-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm">
            <XCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{statusState.lastError}</span>
          </div>
        )}
        {summary && (
          <div className="grid gap-2 text-sm sm:grid-cols-5">
            <Badge variant="secondary">Lidos: {summary.total ?? 0}</Badge>
            <Badge variant="secondary">Criados: {summary.created ?? 0}</Badge>
            <Badge variant="secondary">Atualizados: {summary.updated ?? 0}</Badge>
            <Badge variant="secondary">Vinculados: {summary.linked ?? 0}</Badge>
            <Badge variant="secondary">Ignorados: {summary.skipped ?? 0}</Badge>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function ChannelsConfig() {
  const [channels, setChannels] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => { loadChannels(); }, []);

  const colunas = useMemo<TableColumn<any>[]>(() => [
    { id: "nome", label: "Nome", value: (ch) => ch.name },
    { id: "plataforma", label: "Plataforma", value: (ch) => ch.platform },
    { id: "status", label: "Status", value: (ch) => (ch.is_active ? "Ativo" : "Inativo") },
    {
      id: "criado", label: "Criado em", kind: "date",
      value: (ch) => (ch.created_at ? new Date(ch.created_at).toLocaleDateString("pt-BR") : ""),
      range: (ch) => (ch.created_at ? String(ch.created_at).slice(0, 10) : null),
    },
  ], []);
  const tabela = useTableColumns<any>("config-canais-gsystem", colunas, channels);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "config-canais-gsystem", resetKeys: [tabela.filters] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;

  async function loadChannels() {
    const { data } = await supabase.from("channels").select("id, name, platform, is_active, created_at");
    setChannels(data || []);
  }

  const handleAdd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    const fd = new FormData(e.currentTarget);
    const { error } = await supabase.from("channels").insert({
      name: fd.get("name") as string,
      token: fd.get("token") as string,
      platform: fd.get("platform") as string || "whatsapp",
    });
    if (error) toast.error(error.message);
    else { toast.success("Canal adicionado!"); setOpen(false); loadChannels(); }
    setSaving(false);
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base flex items-center gap-2">Canais GSystem<DescricaoTela chave="config.integracao.canais-gsystem" padrao="Canais de atendimento do GSystem ligados à Central do Gestão." /></CardTitle>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm"><Plus className="h-4 w-4 mr-1" /> Adicionar Canal</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Novo Canal</DialogTitle></DialogHeader>
            <form onSubmit={handleAdd} className="space-y-4">
              <div className="space-y-2">
                <Label>Nome do Canal</Label>
                <Input name="name" required />
              </div>
              <div className="space-y-2">
                <Label>Token de Acesso (access-token)</Label>
                <Input name="token" type="password" required />
              </div>
              <div className="space-y-2">
                <Label>Plataforma</Label>
                <Input name="platform" defaultValue="whatsapp" />
              </div>
              <Button type="submit" className="w-full" disabled={saving}>
                {saving ? "Salvando..." : "Adicionar"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </CardHeader>
      <CardContent>
        {channels.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">Nenhum canal configurado</p>
        ) : (
          <div className="space-y-2">
          <TableToolbar state={tabela} fileName="canais-gsystem" semColunas count={tabela.filteredRows.length} />
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{th("nome")}</TableHead>
                <TableHead>{th("plataforma")}</TableHead>
                <TableHead>{th("status")}</TableHead>
                <TableHead>{th("criado")}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tabela.filteredRows.length === 0 && (
                <TableRow><TableCell colSpan={4} className="text-center text-sm text-muted-foreground">Nenhum canal com esses filtros.</TableCell></TableRow>
              )}
              {paginacao.linhas.map((ch) => (
                <TableRow key={ch.id}>
                  <TableCell className="font-medium">{ch.name}</TableCell>
                  <TableCell>{ch.platform}</TableCell>
                  <TableCell>
                    <Badge variant={ch.is_active ? "default" : "secondary"} className={ch.is_active ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-100" : ""}>
                      {ch.is_active ? "Ativo" : "Inativo"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{new Date(ch.created_at).toLocaleDateString("pt-BR")}</TableCell>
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
