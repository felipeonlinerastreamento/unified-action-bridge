import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, Loader2, RefreshCw, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { integracaoRevisao, salvarChaveRevisaoFn } from "@/lib/revisao-materiais.functions";

import { DescricaoTela } from "@/components/descricao-tela";
type Qual = "chatgpt" | "muse" | "manus";
type St = { configurado: boolean; modelo: string; origem: "ambiente" | "integracoes" | null; conectado: boolean; erro: string | null; fonte?: string };

/** Conectado (a chave foi aceita agora), Desconectado (recusada ou serviço fora, com o motivo) ou Sem chave. */
function Situacao({ st, testando }: { st: St; testando: boolean }) {
  if (testando) return <Badge variant="outline" className="gap-1"><Loader2 className="h-3.5 w-3.5 animate-spin" />Testando…</Badge>;
  if (!st.configurado) return <Badge variant="outline">Sem chave</Badge>;
  if (st.conectado) return <Badge className="gap-1 bg-emerald-600 hover:bg-emerald-600"><CheckCircle2 className="h-3.5 w-3.5" />Conectado</Badge>;
  return <Badge variant="destructive" className="gap-1"><XCircle className="h-3.5 w-3.5" />Desconectado</Badge>;
}
const hora = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }) : "");

const INFO: Record<Qual, { titulo: string; onde: string; campoModelo: string; ajuda: string }> = {
  chatgpt: {
    titulo: "ChatGPT (OpenAI)",
    onde: "Crie a chave em platform.openai.com › API keys (conta com crédito).",
    campoModelo: "Modelo",
    ajuda: "Ex.: gpt-5. Precisa ler imagem.",
  },
  muse: {
    titulo: "Muse (Meta)",
    onde: "Use a chave da própria Meta (Meta Model API, começa com LLM_) ou uma da OpenRouter (começa com sk-or-): o Gestão reconhece qual é e chama o endereço certo. Com a chave da Meta, vídeo vai como quadros.",
    campoModelo: "Modelo",
    ajuda: "Ex.: muse-spark-1.3 (o prefixo meta/ é ajustado sozinho).",
  },
  manus: {
    titulo: "Manus",
    onde: "Crie a chave em manus.im › Configurações › API. O Manus gasta créditos da conta a cada revisão e demora alguns minutos.",
    campoModelo: "Perfil",
    ajuda: "lite gasta menos créditos; max analisa mais a fundo.",
  },
};

/** Configurações › Integrações: chaves do ChatGPT, do Muse (OpenRouter) e do Manus para a Revisão de materiais. */
export function RevisaoMateriaisIntegracao() {
  const { hasRole } = useAuth();
  if (!hasRole("admin") && !hasRole("gestor")) return null;
  return <Cartao admin={hasRole("admin")} />;
}

function Cartao({ admin }: { admin: boolean }) {
  const status = useServerFn(integracaoRevisao);
  const q = useQuery({ queryKey: ["revisao-integracao"], queryFn: () => status(), retry: false, staleTime: 60_000, refetchOnWindowFocus: false });
  const s = q.data as { testadoEm: string; claude: St; chatgpt: St; muse: St; manus: St } | undefined;
  const testando = q.isFetching;
  const conectadas = s ? [s.claude, s.chatgpt, s.muse, s.manus].filter((x) => x.conectado).length : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Revisão de materiais (ChatGPT, Muse e Manus)<DescricaoTela chave="config.integracao.revisao-materiais" padrao="Chaves das IAs usadas para revisar materiais." />
          {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : s && <Badge variant={conectadas === 4 ? "default" : "outline"}>{conectadas} de 4 conectadas</Badge>}
        </CardTitle>
        <CardDescription>
          Chaves das IAs que conferem as artes em Aplicações › Revisão de materiais. O Claude já usa a chave do sistema. As chaves ficam só no
          servidor; não mande por chat ou e-mail. O gasto do ChatGPT e do Muse entra em Relatórios › Custos do sistema; o do Manus é em créditos da conta dele.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {q.error && <p className="text-destructive">{(q.error as Error).message}</p>}
        {s && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Situação testada às {hora(s.testadoEm)}, direto em cada serviço.</span>
            <Button size="sm" variant="outline" onClick={() => q.refetch()} disabled={testando}>
              <RefreshCw className={`h-3.5 w-3.5 mr-1 ${testando ? "animate-spin" : ""}`} />Testar de novo
            </Button>
          </div>
        )}
        {s && (
          <div className="rounded-md border p-3 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">Claude (Anthropic)</span>
              <Situacao st={s.claude} testando={testando} />
            </div>
            {!testando && s.claude.erro && <p className="text-xs text-destructive">{s.claude.erro}</p>}
            {!s.claude.configurado && <p className="text-xs text-muted-foreground">Usa a chave ANTHROPIC_API_KEY do servidor (a mesma do robô e do assistente).</p>}
          </div>
        )}
        {s && (["chatgpt", "muse", "manus"] as Qual[]).map((k) => (
          <BlocoChave key={k} qual={k} st={s[k]} admin={admin} testando={testando} aoSalvar={() => q.refetch()} />
        ))}
      </CardContent>
    </Card>
  );
}

function BlocoChave({ qual, st, admin, testando, aoSalvar }: { qual: Qual; st: St; admin: boolean; testando: boolean; aoSalvar: () => void }) {
  const salvar = useServerFn(salvarChaveRevisaoFn);
  const info = INFO[qual];
  const [chave, setChave] = useState("");
  const [modelo, setModelo] = useState(st.modelo);
  const [salvando, setSalvando] = useState(false);

  const enviar = async (apagar = false) => {
    setSalvando(true);
    try {
      const r: any = await salvar({ data: { qual, chave: apagar ? "" : chave.trim(), modelo: apagar ? "" : modelo.trim(), apagar } });
      if (apagar) toast.success(`${info.titulo}: chave removida.`);
      else if (r.ok) toast.success(`${info.titulo}: conectado.`);
      else toast.error(`${info.titulo}: salvo, mas a chave foi recusada (${r.erro}).`);
      setChave("");
      aoSalvar();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(false); }
  };

  return (
    <div className="rounded-md border p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium flex items-center gap-1"><KeyRound className="h-4 w-4" />{info.titulo}</span>
        <Situacao st={st} testando={testando} />
        {st.configurado && <span className="text-xs text-muted-foreground">{info.campoModelo}: {st.modelo}{st.fonte ? ` · ${st.fonte}` : ""}{st.origem === "ambiente" ? " · variável do servidor" : ""}</span>}
      </div>
      {!testando && st.configurado && !st.conectado && st.erro && <p className="text-xs text-destructive">{st.erro}</p>}
      <p className="text-xs text-muted-foreground">{info.onde}</p>
      {admin ? (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <Label>Chave da API</Label>
              <Input type="password" value={chave} onChange={(e) => setChave(e.target.value)} autoComplete="off" placeholder={st.configurado ? "•••••••• (deixe vazio para manter)" : ""} />
            </div>
            <div>
              <Label>{info.campoModelo}</Label>
              {qual === "manus" ? (
                <Select value={modelo} onValueChange={setModelo}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="lite">lite</SelectItem>
                    <SelectItem value="standard">standard</SelectItem>
                    <SelectItem value="max">max</SelectItem>
                  </SelectContent>
                </Select>
              ) : <Input value={modelo} onChange={(e) => setModelo(e.target.value)} />}
              <p className="text-[11px] text-muted-foreground mt-0.5">{info.ajuda}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => enviar(false)} disabled={salvando || (!chave.trim() && !st.configurado)}>
              {salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar e testar
            </Button>
            {st.configurado && st.origem !== "ambiente" && <Button size="sm" variant="ghost" onClick={() => enviar(true)} disabled={salvando}>Remover</Button>}
          </div>
        </>
      ) : <p className="text-xs text-muted-foreground">Só administradores cadastram as chaves.</p>}
    </div>
  );
}
