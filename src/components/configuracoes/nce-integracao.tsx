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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Chip1nceDialog } from "@/components/chips/chip-1nce-dialog";
import { integracao1nce, salvarConfig1nce, salvarCredenciais1nce, sincronizar1nceAgora } from "@/lib/nce.functions";
import { FORMAS_PAGAMENTO, ROTULO_PAGAMENTO, type FormaPagamento } from "@/lib/nce";

import { DescricaoTela } from "@/components/descricao-tela";
const dh = (iso?: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : "nunca");

/** Configurações › Integrações: credenciais da API da 1NCE, sincronização dos chips e alertas. */
export function NceIntegracao() {
  const { hasRole } = useAuth();
  if (!hasRole("admin") && !hasRole("gestor")) return null;
  return <Cartao admin={hasRole("admin")} />;
}

function Cartao({ admin }: { admin: boolean }) {
  const qc = useQueryClient();
  const status = useServerFn(integracao1nce);
  const salvarCred = useServerFn(salvarCredenciais1nce);
  const salvarCfg = useServerFn(salvarConfig1nce);
  const sincronizar = useServerFn(sincronizar1nceAgora);
  const q = useQuery({ queryKey: ["nce-integracao"], queryFn: () => status(), retry: false });
  const s = q.data as any;
  const setores = useQuery({
    queryKey: ["setores-nome"],
    queryFn: async () => ((await supabase.from("sectors").select("id,name").order("name")).data ?? []) as { id: string; name: string }[],
  });
  const [clientId, setClientId] = useState("");
  const [segredo, setSegredo] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [testar, setTestar] = useState(false);
  const [cfg, setCfg] = useState<{ alertas_ativos: boolean; dias_validade: number; avisar_setores: string[]; forma_pagamento: FormaPagamento } | null>(null);
  useEffect(() => {
    if (s?.config && !cfg) setCfg({ ...s.config, avisar_setores: s.config.avisar_setores ?? [] });
  }, [s?.config, cfg]);

  const doSalvarCred = async (apagar = false) => {
    setSalvando(true);
    try {
      const r = await salvarCred({ data: apagar ? { clientId: "", clientSecret: "" } : { clientId: clientId.trim(), clientSecret: segredo.trim() } });
      if (apagar) toast.success("Credenciais removidas.");
      else if (r.ok) toast.success("1NCE conectada.");
      else toast.error(`Salvo, mas a 1NCE recusou: ${r.erro}`);
      setClientId(""); setSegredo("");
      q.refetch();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(false); }
  };

  const doSalvarCfg = async () => {
    if (!cfg) return;
    try { await salvarCfg({ data: cfg }); toast.success("Configuração dos chips 1NCE salva."); q.refetch(); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
  };

  const doSincronizar = async () => {
    setSincronizando(true);
    try {
      const r: any = await sincronizar();
      if (r.pulado) toast.info(r.motivo);
      else if (r.ok) toast.success(`${r.sims} chip(s) lidos da 1NCE: ${r.atualizados} atualizados, ${r.novos} novos no Estoque, ${r.cotas} franquias lidas${r.alertas ? `, ${r.alertas} alerta(s)` : ""}.`);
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
          Chips 1NCE<DescricaoTela chave="config.integracao.1nce" padrao="Consulta os chips da operadora 1NCE (conexão, consumo) para o Estoque › Chips." />
          {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
            : s?.configurado && !s?.erro ? <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />Conectado</Badge>
            : s?.configurado ? <Badge variant="destructive" className="gap-1"><XCircle className="h-3.5 w-3.5" />Erro</Badge>
            : <Badge variant="outline">Não configurado</Badge>}
        </CardTitle>
        <CardDescription>
          Lê os chips da conta 1NCE de hora em hora para Estoque › Chips (status, IP, IMEI, franquia e validade), avisa quando a franquia ou a validade
          precisam de atenção e permite diagnosticar, resetar, ativar/desativar e recarregar um chip pelo Gestão.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {q.error && <p className="text-destructive">{(q.error as Error).message}</p>}
        {s && (
          <div className="space-y-1">
            {s.configurado && <div>Usuário da API: …{s.clientIdFinal} {s.origem === "ambiente" ? "(variável do servidor)" : "(salvo nesta tela)"}</div>}
            {s.erro && <div className="text-destructive">{s.erro}</div>}
            {s.totalNaConta != null && <div>{s.totalNaConta} chip(s) na conta 1NCE · {s.chipsNoEstoque} ligados ao Estoque</div>}
            <div className="text-muted-foreground">
              Última sincronização: {dh(s.sync?.last_success_at)}{s.sync?.last_error ? ` · ${s.sync.last_error}` : ""}
            </div>
          </div>
        )}

        {admin && (
          <div className="rounded-md border p-3 space-y-2">
            <div className="font-medium flex items-center gap-1"><KeyRound className="h-4 w-4" />Usuário e senha da API</div>
            <p className="text-xs text-muted-foreground">
              Coloque aqui o usuário e a senha de API que a 1NCE enviou (no portal da 1NCE: Configurações da organização › Usuários de API). Para a 1NCE, o usuário é o Client ID e a senha é o Client Secret.
              {s?.origem === "ambiente" ? " As variáveis NCE_CLIENT_ID/NCE_CLIENT_SECRET do servidor têm prioridade sobre o que for salvo aqui." : ""}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div><Label>Usuário da API (Client ID)</Label><Input value={clientId} onChange={(e) => setClientId(e.target.value)} autoComplete="off" /></div>
              <div><Label>Senha da API (Client Secret)</Label><Input type="password" value={segredo} onChange={(e) => setSegredo(e.target.value)} autoComplete="new-password" /></div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => doSalvarCred()} disabled={salvando || !clientId.trim() || !segredo.trim()}>
                {salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar e testar
              </Button>
              {s?.configurado && s?.origem === "tela" && <Button size="sm" variant="ghost" onClick={() => doSalvarCred(true)} disabled={salvando}>Remover</Button>}
            </div>
          </div>
        )}

        {s?.configurado && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={doSincronizar} disabled={sincronizando}>
              {sincronizando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}Sincronizar agora
            </Button>
            <Button size="sm" variant="outline" onClick={() => setTestar(true)}><Search className="h-4 w-4 mr-1" />Consultar um chip</Button>
          </div>
        )}

        {cfg && (
          <div className="rounded-md border p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-medium">Alertas de franquia e validade</div>
              <Switch checked={cfg.alertas_ativos} onCheckedChange={(v) => setCfg({ ...cfg, alertas_ativos: v })} />
            </div>
            <p className="text-xs text-muted-foreground">
              Um aviso por chip e situação (menos de 20% da franquia, franquia esgotada, validade perto do fim). Depois de uma recarga ou renovação, avisa de novo se voltar a acontecer.
            </p>
            <div className="flex items-center gap-2">
              <Label>Avisar a validade com</Label>
              <Input type="number" min={1} max={365} className="w-20" value={cfg.dias_validade}
                onChange={(e) => setCfg({ ...cfg, dias_validade: Math.max(1, Math.min(365, Number(e.target.value) || 30)) })} />
              <span>dias de antecedência</span>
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
            <div className="flex items-center gap-2">
              <Label>Pagamento das recargas</Label>
              <Select value={cfg.forma_pagamento} onValueChange={(v) => setCfg({ ...cfg, forma_pagamento: v as FormaPagamento })}>
                <SelectTrigger className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>{FORMAS_PAGAMENTO.map((f) => <SelectItem key={f} value={f}>{ROTULO_PAGAMENTO[f]}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <Button size="sm" onClick={doSalvarCfg}>Salvar alertas</Button>
          </div>
        )}
        {testar && <Chip1nceDialog onClose={() => setTestar(false)} />}
      </CardContent>
    </Card>
  );
}
