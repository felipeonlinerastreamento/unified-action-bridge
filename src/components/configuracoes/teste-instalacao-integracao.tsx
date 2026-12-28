import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Loader2, KeyRound } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { integracaoTesteInstalacao, salvarCredenciaisTesteInstalacao } from "@/lib/teste-instalacao.functions";

import { DescricaoTela } from "@/components/descricao-tela";
type Status = { configurado: boolean; ok: boolean | null; erro: string | null };

function Selo({ s }: { s?: Status }) {
  if (!s) return null;
  if (!s.configurado) return <Badge variant="outline">Não configurado</Badge>;
  if (s.ok) return <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />Conectado</Badge>;
  return <Badge variant="destructive" className="gap-1"><XCircle className="h-3.5 w-3.5" />Erro</Badge>;
}

/** Configurações › Integrações: acesso às APIs da Systemsat e da YUV para o teste de instalação pelo robô. */
export function TesteInstalacaoIntegracao() {
  const { hasRole } = useAuth();
  if (!hasRole("admin") && !hasRole("gestor")) return null;
  return <Cartao admin={hasRole("admin")} />;
}

function Cartao({ admin }: { admin: boolean }) {
  const status = useServerFn(integracaoTesteInstalacao);
  const salvar = useServerFn(salvarCredenciaisTesteInstalacao);
  const q = useQuery({ queryKey: ["teste-instalacao-integracao"], queryFn: () => status(), retry: false });
  const s = q.data as { systemsat: Status; yuv: Status; movias: Status; origem: string } | undefined;
  const [ssx, setSsx] = useState({ usuario: "", senha: "", hashAuth: "", hashCode: "", url: "" });
  const [token, setToken] = useState("");
  const [mov, setMov] = useState({ usuario: "", senha: "" });
  const [salvando, setSalvando] = useState<string | null>(null);

  const doSalvar = async (plataforma: "systemsat" | "yuv" | "movias", apagar = false) => {
    setSalvando(plataforma);
    try {
      const r: any = await salvar({ data: plataforma === "systemsat" ? { plataforma, apagar, ...ssx } : plataforma === "movias" ? { plataforma, apagar, ...mov } : { plataforma, apagar, token } });
      const st: Status = r?.[plataforma];
      if (apagar) toast.success("Credenciais removidas.");
      else if (st?.ok) toast.success("Conectado.");
      else toast.error(`Salvo, mas a plataforma recusou: ${st?.erro ?? "sem resposta"}`);
      setSsx({ usuario: "", senha: "", hashAuth: "", hashCode: "", url: "" });
      setToken("");
      setMov({ usuario: "", senha: "" });
      q.refetch();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(null); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Teste de instalação pelo robô<DescricaoTela chave="config.integracao.teste-instalacao" padrao="Logins das plataformas (Systemsat, Movias, YUV) que o teste de instalação usa no WhatsApp e no app do técnico para ler o equipamento e a CAN." />
          {q.isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
        </CardTitle>
        <CardDescription>
          Nas conversas do WhatsApp da Online em que alguém ligou "Teste de instalação" (botão no topo da conversa na Central), quando o
          técnico manda a placa e o ID do equipamento ("iniciar teste", "ignição ligada"), o robô lê a última posição na plataforma, confere ignição, o que sobe da CAN (comparando com a instalação
          registrada em Aplicações › Instalação para a placa ou o modelo) e se a câmera está online, e responde ao técnico. Sem acesso às
          plataformas ele não responde e deixa só uma nota interna na conversa.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {q.error && <p className="text-destructive">{(q.error as Error).message}</p>}
        {s && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">Systemsat <Selo s={s.systemsat} />{s.systemsat.erro && <span className="text-destructive">{s.systemsat.erro}</span>}</div>
            <div className="flex items-center gap-2">YUV <Selo s={s.yuv} />{s.yuv.erro && <span className="text-destructive">{s.yuv.erro}</span>}</div>
            <div className="flex items-center gap-2">Movias <Selo s={s.movias} />{s.movias?.erro && <span className="text-destructive">{s.movias.erro}</span>}</div>
            {s.origem === "ambiente" && <div className="text-xs text-muted-foreground">Variáveis do servidor têm prioridade sobre o que for salvo aqui.</div>}
          </div>
        )}
        {admin && (
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-md border p-3 space-y-2">
              <div className="font-medium flex items-center gap-1"><KeyRound className="h-4 w-4" />Systemsat (API de integração)</div>
              <p className="text-xs text-muted-foreground">Login de API que enxergue os veículos dos clientes. Campo vazio mantém o valor salvo.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div><Label>Usuário</Label><Input value={ssx.usuario} onChange={(e) => setSsx({ ...ssx, usuario: e.target.value })} autoComplete="off" /></div>
                <div><Label>Senha</Label><Input type="password" value={ssx.senha} onChange={(e) => setSsx({ ...ssx, senha: e.target.value })} autoComplete="new-password" /></div>
                <div><Label>HashAuth (se houver)</Label><Input type="password" value={ssx.hashAuth} onChange={(e) => setSsx({ ...ssx, hashAuth: e.target.value })} autoComplete="new-password" /></div>
                <div><Label>Hashcode (se houver)</Label><Input type="password" value={ssx.hashCode} onChange={(e) => setSsx({ ...ssx, hashCode: e.target.value })} autoComplete="new-password" /></div>
                <div className="sm:col-span-2"><Label>Endereço da API (opcional)</Label><Input placeholder="https://integration.systemsatx.com.br" value={ssx.url} onChange={(e) => setSsx({ ...ssx, url: e.target.value })} /></div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => doSalvar("systemsat")} disabled={!!salvando || !(ssx.usuario || ssx.senha || ssx.hashAuth || ssx.hashCode || ssx.url)}>
                  {salvando === "systemsat" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar e testar
                </Button>
                {s?.systemsat.configurado && <Button size="sm" variant="ghost" onClick={() => doSalvar("systemsat", true)} disabled={!!salvando}>Remover</Button>}
              </div>
            </div>
            <div className="rounded-md border p-3 space-y-2">
              <div className="font-medium flex items-center gap-1"><KeyRound className="h-4 w-4" />YUV (token da API da revenda)</div>
              <p className="text-xs text-muted-foreground">Token Bearer da API cloud-services da YUV, o mesmo usado no Online 360.</p>
              <div><Label>Token</Label><Input type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="new-password" /></div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => doSalvar("yuv")} disabled={!!salvando || !token.trim()}>
                  {salvando === "yuv" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar e testar
                </Button>
                {s?.yuv.configurado && <Button size="sm" variant="ghost" onClick={() => doSalvar("yuv", true)} disabled={!!salvando}>Remover</Button>}
              </div>
            </div>
            <div className="rounded-md border p-3 space-y-2">
              <div className="font-medium flex items-center gap-1"><KeyRound className="h-4 w-4" />Movias (telemetria)</div>
              <p className="text-xs text-muted-foreground">Usuário e senha da API da Movias. O teste usa o evento mais recente do equipamento na lista de eventos recebidos pela conta.</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <div><Label>Usuário</Label><Input value={mov.usuario} onChange={(e) => setMov({ ...mov, usuario: e.target.value })} autoComplete="off" /></div>
                <div><Label>Senha</Label><Input type="password" value={mov.senha} onChange={(e) => setMov({ ...mov, senha: e.target.value })} autoComplete="new-password" /></div>
              </div>
              <div className="flex gap-2">
                <Button size="sm" onClick={() => doSalvar("movias")} disabled={!!salvando || !(mov.usuario || mov.senha)}>
                  {salvando === "movias" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar e testar
                </Button>
                {s?.movias?.configurado && <Button size="sm" variant="ghost" onClick={() => doSalvar("movias", true)} disabled={!!salvando}>Remover</Button>}
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
