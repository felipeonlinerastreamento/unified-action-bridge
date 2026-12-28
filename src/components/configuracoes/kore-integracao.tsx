import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Loader2, RefreshCw, KeyRound, Search } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { ChipKoreDialog } from "@/components/chips/chip-kore-dialog";
import { integracaoKore, salvarConfigKore, salvarCredenciaisKore, sincronizarKoreAgora } from "@/lib/kore.functions";

import { DescricaoTela } from "@/components/descricao-tela";
const dh = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "nunca");

/** Configurações › Integrações: acesso à API GSIM da Kore (Saitro), sincronização dos chips e alertas. */
export function KoreIntegracao() {
  const { hasRole } = useAuth();
  if (!hasRole("admin") && !hasRole("gestor")) return null;
  return <Cartao admin={hasRole("admin")} />;
}

function Cartao({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const status = useServerFn(integracaoKore);
  const salvarCred = useServerFn(salvarCredenciaisKore);
  const salvarCfg = useServerFn(salvarConfigKore);
  const sincronizar = useServerFn(sincronizarKoreAgora);
  const q = useQuery({ queryKey: ["kore-integracao"], queryFn: () => status(), retry: false });
  const s = q.data as any;
  const setores = useQuery({
    queryKey: ["setores-nome"],
    queryFn: async () => ((await supabase.from("sectors").select("id,name").order("name")).data ?? []) as { id: string; name: string }[],
  });
  const [usuario, setUsuario] = useState("");
  const [senha, setSenha] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [consultar, setConsultar] = useState(false);
  const [iccid, setIccid] = useState("");
  const [cfg, setCfg] = useState<{ alertas_ativos: boolean; horas_sem_conexao: number; avisar_setores: string[] } | null>(null);
  useEffect(() => {
    if (s?.config && !cfg) setCfg({ ...s.config, avisar_setores: s.config.avisar_setores ?? [] });
  }, [s?.config, cfg]);

  const doSalvarCred = async (apagar = false) => {
    setSalvando(true);
    try {
      const r = await salvarCred({ data: apagar ? { usuario: "", senha: "" } : { usuario: usuario.trim(), senha } });
      if (apagar) toast.success("Acesso da Kore removido.");
      else if (r.ok) toast.success("Kore conectada.");
      else toast.error(`Salvo, mas a Kore recusou: ${r.erro}`);
      setUsuario(""); setSenha("");
      q.refetch();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(false); }
  };

  const doSalvarCfg = async () => {
    if (!cfg) return;
    try { await salvarCfg({ data: cfg }); toast.success("Alertas dos chips Kore salvos."); q.refetch(); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
  };

  const doSincronizar = async () => {
    setSincronizando(true);
    try {
      const r: any = await sincronizar();
      if (r.pulado) toast.info(r.motivo);
      else if (r.ok) toast.success(`${r.sims} chip(s) lidos da Kore: ${r.atualizados} atualizados, ${r.novos} novos no Estoque${r.alertas ? `, ${r.alertas} alerta(s)` : ""}.`);
      else toast.error(r.erro);
      q.refetch();
      qc.invalidateQueries({ queryKey: ["estoque-chips"] });
    } catch (e: any) { toast.error(e?.message ?? "Falha ao sincronizar."); }
    finally { setSincronizando(false); }
  };

  const marcarSetor = (id: string, on: boolean) => setCfg((c) => c && ({ ...c, avisar_setores: on ? [...c.avisar_setores, id] : c.avisar_setores.filter((x) => x !== id) }));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Chips Kore (Saitro)<DescricaoTela chave="config.integracao.kore" padrao="Consulta os chips Kore pela API GSIM da Saitro para o Estoque › Chips." />
          {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
            : s?.configurado && !s?.erro ? <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />Conectado</Badge>
            : s?.configurado ? <Badge variant="destructive" className="gap-1"><XCircle className="h-3.5 w-3.5" />Erro</Badge>
            : <Badge variant="outline">Não configurado</Badge>}
        </CardTitle>
        <CardDescription>
          Lê os chips da conta Kore de hora em hora para Estoque › Chips (conexão, último acesso, bloqueio, consumo do mês), avisa quando um chip
          instalado fica sem conexão e permite consultar, bloquear e desbloquear a linha pelo Gestão.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {q.error && <p className="text-destructive">{(q.error as Error).message}</p>}
        {s && (
          <div className="space-y-1">
            {s.configurado && <div>Usuário da API: {s.usuario} {s.origem === "ambiente" ? "(variável do servidor)" : "(salvo nesta tela)"}</div>}
            {s.erro && <div className="text-destructive">{s.erro}</div>}
            {s.totalNaConta != null && <div>{s.totalNaConta} chip(s) na conta Kore · {s.chipsNoEstoque} ligados ao Estoque</div>}
            <div className="text-muted-foreground">
              Última sincronização: {dh(s.sync?.last_success_at)}{s.sync?.last_error ? ` · ${s.sync.last_error}` : ""}
            </div>
            <div className="text-xs text-muted-foreground">A Saitro só responde para IP liberado: o Gestão sai pelo IP fixo <b>{s.ip}</b>.</div>
          </div>
        )}

        {admin && (
          <div className="rounded-md border p-3 space-y-2">
            <div className="font-medium flex items-center gap-1"><KeyRound className="h-4 w-4" />Acesso à API</div>
            <p className="text-xs text-muted-foreground">
              Usuário e senha da API GSIM fornecidos pela Saitro. Ficam guardados só no servidor; não mande a senha por chat ou e-mail.
              {s?.origem === "ambiente" ? " As variáveis KORE_USUARIO/KORE_SENHA do servidor têm prioridade sobre o que for salvo aqui." : ""}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div><Label>Usuário</Label><Input value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="off" /></div>
              <div><Label>Senha</Label><Input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" /></div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => doSalvarCred()} disabled={salvando || !usuario.trim() || !senha}>
                {salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar e testar
              </Button>
              {s?.configurado && s?.origem === "tela" && <Button size="sm" variant="ghost" onClick={() => doSalvarCred(true)} disabled={salvando}>Remover</Button>}
            </div>
          </div>
        )}

        {s?.configurado && (
          <div className="flex flex-wrap items-end gap-2">
            <Button size="sm" variant="outline" onClick={doSincronizar} disabled={sincronizando}>
              {sincronizando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}Sincronizar agora
            </Button>
            <Input className="w-56 h-9" placeholder="ICCID para consultar" value={iccid} onChange={(e) => setIccid(e.target.value.replace(/\D/g, ""))} />
            <Button size="sm" variant="outline" disabled={iccid.length < 15} onClick={() => setConsultar(true)}><Search className="h-4 w-4 mr-1" />Consultar chip</Button>
          </div>
        )}

        {cfg && (
          <div className="rounded-md border p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-medium">Alertas de chip instalado</div>
              <Switch checked={cfg.alertas_ativos} onCheckedChange={(v) => setCfg({ ...cfg, alertas_ativos: v })} />
            </div>
            <p className="text-xs text-muted-foreground">
              Só chips em equipamento: sem conexão há mais do tempo abaixo, nunca conectou, ou bloqueado/suspenso na Kore. Um aviso por chip e situação; se o chip voltar e cair de novo, avisa outra vez.
            </p>
            <div className="flex items-center gap-2">
              <Label>Avisar depois de</Label>
              <Input type="number" min={1} max={720} className="w-20" value={cfg.horas_sem_conexao}
                onChange={(e) => setCfg({ ...cfg, horas_sem_conexao: Math.max(1, Math.min(720, Number(e.target.value) || 24)) })} />
              <span>horas sem conexão</span>
            </div>
            <div>
              <Label>Quem recebe (vazio = administradores e gestores)</Label>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {(setores.data ?? []).map((st) => (
                  <label key={st.id} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={cfg.avisar_setores.includes(st.id)} onChange={(e) => marcarSetor(st.id, e.target.checked)} />
                    {st.name}
                  </label>
                ))}
              </div>
            </div>
            <Button size="sm" onClick={doSalvarCfg}>Salvar alertas</Button>
          </div>
        )}
        {consultar && <ChipKoreDialog iccid={iccid} onClose={() => setConsultar(false)} />}
      </CardContent>
    </Card>
  );
}
