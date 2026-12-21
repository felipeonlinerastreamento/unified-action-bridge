import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Loader2, Satellite, PlugZap } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuth } from "@/hooks/use-auth";
import { salvarIntegracaoRastreio, situacaoIntegracoesRastreio, testarIntegracaoRastreio } from "@/lib/rastreio.functions";
import { dataHoraBR } from "@/lib/rastreio";

type Situacao = Awaited<ReturnType<typeof situacaoIntegracoesRastreio>>;
type Teste = Awaited<ReturnType<typeof testarIntegracaoRastreio>>;

/**
 * Configurações › Integrações: credenciais da Systemsat (SSX Tracking Integration App) e da YUV,
 * com "Testar conexão" mostrando um registro de exemplo (para conferir os campos lidos).
 * Só admin/gestor veem; só admin salva.
 */
export function RastreioIntegracao() {
  const { hasRole } = useAuth();
  if (!hasRole("admin") && !hasRole("gestor")) return null;
  return <Cartao />;
}

function Cartao() {
  const situacao = useServerFn(situacaoIntegracoesRastreio);
  const { data, isLoading, error } = useQuery({ queryKey: ["rastreio-integracoes"], queryFn: () => situacao() });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Satellite className="h-5 w-5" /> Plataformas de rastreamento (Systemsat e YUV)</CardTitle>
        <CardDescription>
          Usadas no Reconnect (buscar placas sem comunicação), no teste do técnico (finalização e robô) e em Relatórios › Rastreamento.
          Só leitura: nada é alterado nas plataformas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading && <Loader2 className="h-4 w-4 animate-spin" />}
        {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
        {data?.plataformas.map((p) => <Plataforma key={p.plataforma} p={p} podeEditar={data.podeEditar} />)}
      </CardContent>
    </Card>
  );
}

function Plataforma({ p, podeEditar }: { p: Situacao["plataformas"][number]; podeEditar: boolean }) {
  const qc = useQueryClient();
  const salvar = useServerFn(salvarIntegracaoRastreio);
  const testar = useServerFn(testarIntegracaoRastreio);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [teste, setTeste] = useState<Teste | null>(null);

  const gravar = async () => {
    setSalvando(true);
    try {
      await salvar({ data: { plataforma: p.plataforma, campos } });
      toast.success(`${p.nome}: credenciais salvas.`);
      setCampos({});
      await qc.invalidateQueries({ queryKey: ["rastreio-integracoes"] });
    } catch (e: any) { toast.error(e?.message ?? "Não foi possível salvar."); }
    finally { setSalvando(false); }
  };
  const rodarTeste = async () => {
    setTestando(true);
    setTeste(null);
    try { setTeste(await testar({ data: { plataforma: p.plataforma } })); }
    catch (e: any) { setTeste({ ok: false, erro: e?.message ?? "Falha no teste." } as Teste); }
    finally { setTestando(false); }
  };

  return (
    <div className="rounded-md border p-3 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{p.nome}</span>
        {p.configurada ? <Badge className="bg-emerald-600">Configurada</Badge> : <Badge variant="outline">Não configurada</Badge>}
        <Button size="sm" variant="outline" className="ml-auto h-7" onClick={rodarTeste} disabled={!p.configurada || testando}>
          {testando ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <PlugZap className="h-3.5 w-3.5 mr-1" />}Testar conexão
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {p.campos.map((c) => (
          <div key={c.chave} className="space-y-1">
            <Label className="text-xs">{c.rotulo}{!c.opcional && " *"}</Label>
            <Input
              className="h-8 text-xs"
              type={c.segredo ? "password" : "text"}
              disabled={!podeEditar || c.origem === "ambiente"}
              placeholder={c.origem === "ambiente" ? "definido no servidor" : c.preenchido ? (c.segredo ? "•••••• (salvo; digite para trocar)" : String(c.valor ?? "")) : c.padrao ?? ""}
              value={campos[c.chave] ?? ""}
              onChange={(e) => setCampos((x) => ({ ...x, [c.chave]: e.target.value }))}
            />
          </div>
        ))}
      </div>
      {podeEditar && (
        <div className="flex justify-end">
          <Button size="sm" className="h-7" onClick={gravar} disabled={salvando || !Object.values(campos).some((v) => v.trim())}>
            {salvando && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />}Salvar
          </Button>
        </div>
      )}
      {p.plataforma === "systemsat" && (
        <p className="text-[11px] text-muted-foreground">
          Use o usuário da integração "SSX Tracking Integration App" criada no portal SSX (cobrança adicional da Systemsat). A lista de todas as unidades só funciona com o usuário de integração da central.
        </p>
      )}
      {teste && (teste.ok ? (
        <div className="space-y-2 text-xs">
          <p className="flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Conectou: {teste.total} registro(s) em {(teste.ms / 1000).toFixed(1)} s.</p>
          {teste.avisoCampos && <p className="text-amber-700">{teste.avisoCampos}</p>}
          {teste.normalizado && (
            <p>
              Lido do primeiro registro: placa <b>{teste.normalizado.placa || "—"}</b>, equipamento <b>{teste.normalizado.equipamento || "—"}</b>,
              cliente <b>{teste.normalizado.cliente || "—"}</b>, última comunicação <b>{dataHoraBR(teste.normalizado.ultimaComunicacao)}</b>,
              ignição <b>{teste.normalizado.ignicao === null ? "—" : teste.normalizado.ignicao ? "ligada" : "desligada"}</b>.
            </p>
          )}
          {teste.exemplo && (
            <details>
              <summary className="cursor-pointer text-muted-foreground">Registro bruto de exemplo</summary>
              <pre className="mt-1 max-h-64 overflow-auto rounded bg-muted p-2 text-[10px]">{teste.exemplo}</pre>
            </details>
          )}
        </div>
      ) : (
        <p className="flex items-center gap-1 text-xs text-destructive"><XCircle className="h-4 w-4" /> {(teste as any).erro}</p>
      ))}
    </div>
  );
}
