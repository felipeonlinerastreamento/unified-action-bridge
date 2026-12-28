import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, KeyRound, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { integracaoRevisao, salvarChaveRevisaoFn } from "@/lib/revisao-materiais.functions";

type Qual = "chatgpt" | "muse" | "manus";
type St = { configurado: boolean; modelo: string; origem: "ambiente" | "integracoes" | null };

const INFO: Record<Qual, { titulo: string; onde: string; campoModelo: string; ajuda: string }> = {
  chatgpt: {
    titulo: "ChatGPT (OpenAI)",
    onde: "Crie a chave em platform.openai.com › API keys (conta com crédito).",
    campoModelo: "Modelo",
    ajuda: "Ex.: gpt-5. Precisa ler imagem.",
  },
  muse: {
    titulo: "Muse (Meta), pela OpenRouter",
    onde: "Crie a chave em openrouter.ai › Keys (conta com crédito). O Muse é usado pela OpenRouter.",
    campoModelo: "Modelo",
    ajuda: "Ex.: meta/muse-spark-1.3.",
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
  const q = useQuery({ queryKey: ["revisao-integracao"], queryFn: () => status(), retry: false });
  const s = q.data as { claude: boolean; chatgpt: St; muse: St; manus: St } | undefined;
  const ligadas = s ? [s.claude, s.chatgpt.configurado, s.muse.configurado, s.manus.configurado].filter(Boolean).length : 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Revisão de materiais (ChatGPT, Muse e Manus)
          {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : s && <Badge variant={ligadas > 1 ? "default" : "outline"}>{ligadas} de 4 IAs prontas</Badge>}
        </CardTitle>
        <CardDescription>
          Chaves das IAs que conferem as artes em Aplicações › Revisão de materiais. O Claude já usa a chave do sistema. As chaves ficam só no
          servidor; não mande por chat ou e-mail. O gasto do ChatGPT e do Muse entra em Relatórios › Custos do sistema; o do Manus é em créditos da conta dele.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {q.error && <p className="text-destructive">{(q.error as Error).message}</p>}
        {s && (
          <div className="flex items-center gap-2">
            <span className="font-medium">Claude</span>
            {s.claude ? <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />Pronto</Badge> : <Badge variant="outline">Sem a chave da Anthropic no servidor</Badge>}
          </div>
        )}
        {s && (["chatgpt", "muse", "manus"] as Qual[]).map((k) => (
          <BlocoChave key={k} qual={k} st={s[k]} admin={admin} aoSalvar={() => q.refetch()} />
        ))}
      </CardContent>
    </Card>
  );
}

function BlocoChave({ qual, st, admin, aoSalvar }: { qual: Qual; st: St; admin: boolean; aoSalvar: () => void }) {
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
        {st.configurado ? <Badge className="gap-1"><CheckCircle2 className="h-3.5 w-3.5" />Chave salva</Badge> : <Badge variant="outline">Sem chave</Badge>}
        {st.configurado && <span className="text-xs text-muted-foreground">{info.campoModelo}: {st.modelo}{st.origem === "ambiente" ? " · variável do servidor" : ""}</span>}
      </div>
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
