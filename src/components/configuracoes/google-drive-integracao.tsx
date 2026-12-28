import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, FileUp, KeyRound, Loader2, RefreshCw, XCircle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { salvarChaveGoogleDrive, statusGoogleDrive, testarGoogleDrive } from "@/lib/google-drive.functions";

import { DescricaoTela } from "@/components/descricao-tela";
/** Configurações › Integrações: conta de serviço Google usada para ler o Drive (catálogos e reuniões do tl;dv). */
export function GoogleDriveIntegracao() {
  const { hasRole } = useAuth();
  if (!hasRole("admin") && !hasRole("gestor")) return null;
  return <Cartao />;
}

function Cartao() {
  const status = useServerFn(statusGoogleDrive);
  const salvar = useServerFn(salvarChaveGoogleDrive);
  const testar = useServerFn(testarGoogleDrive);
  const q = useQuery({ queryKey: ["google-drive-integracao"], queryFn: () => status(), retry: false });
  const s = q.data;
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState<"" | "salvar" | "testar">("");
  const [erro, setErro] = useState<string | null>(null);
  const [teste, setTeste] = useState<{ nome: string; ok: boolean; detalhe: string }[] | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  const gravar = async (json: string) => {
    setErro(null);
    if (!json.trim()) { setErro("Escolha o arquivo .json ou cole o conteúdo dele."); return; }
    setOcupado("salvar");
    try {
      const r = await salvar({ data: { json } });
      toast.success(`Chave salva. O Drive será lido pela conta ${r.email}.`);
      setTexto(""); setAberto(false);
      await q.refetch();
      void doTestar();
    } catch (e: any) { setErro(e?.message ?? "Não foi possível salvar a chave."); }
    finally { setOcupado(""); }
  };
  const doTestar = async () => {
    setOcupado("testar");
    try { setTeste((await testar()).pastas); }
    catch (e: any) { toast.error(e?.message ?? "Falha no teste."); }
    finally { setOcupado(""); }
  };
  const lerArquivo = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20_000) { setErro("Esse arquivo é grande demais para ser a chave da conta de serviço (.json de uns 2 KB)."); return; }
    await gravar(await f.text());
    if (arquivo.current) arquivo.current.value = "";
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2"><KeyRound className="h-4 w-4" /> Google Drive<DescricaoTela chave="config.integracao.google-drive" padrao="Chave da conta de serviço Google que lê o Drive: catálogos (pasta Catalogo) e reuniões do tl;dv. Compartilhe as pastas com o e-mail da conta como Leitor." /></CardTitle>
        <CardDescription>Conta de serviço Google que o sistema usa para ler o Drive: catálogos de instalação (pasta Catalogo) e reuniões do tl;dv.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {q.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : q.error ? (
          <p className="text-destructive">{(q.error as Error).message}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {s?.modo === "conta_servico" ? (
                <><Badge className="bg-emerald-600 hover:bg-emerald-600">Configurado</Badge><span>Lido pela conta <b className="break-all">{s.email}</b>. Compartilhe as pastas com esse e-mail como Leitor.</span></>
              ) : s?.modo === "lovable" ? (
                <><Badge variant="secondary">Conector antigo</Badge><span>Lido pelo conector do Lovable.</span></>
              ) : (
                <><Badge variant="outline" className="border-amber-400 text-amber-700">Não configurado</Badge><span>Falta a chave da conta de serviço Google.</span></>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {s?.admin && (
                <>
                  <input ref={arquivo} type="file" accept=".json,application/json" className="hidden" onChange={(e) => lerArquivo(e.target.files?.[0])} />
                  <Button size="sm" onClick={() => arquivo.current?.click()} disabled={ocupado !== ""}>
                    {ocupado === "salvar" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <FileUp className="h-4 w-4 mr-1" />}
                    {s?.modo === "conta_servico" ? "Trocar chave (arquivo .json)" : "Enviar arquivo .json da chave"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAberto((v) => !v)} disabled={ocupado !== ""}>Colar o conteúdo</Button>
                </>
              )}
              {s?.modo !== "nenhum" && (
                <Button size="sm" variant="outline" onClick={doTestar} disabled={ocupado !== ""}>
                  {ocupado === "testar" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}Testar leitura
                </Button>
              )}
            </div>
            {aberto && s?.admin && (
              <div className="space-y-2">
                <Textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder='Cole aqui todo o conteúdo do arquivo .json, do { ao } ({"type": "service_account", ...})' />
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => gravar(texto)} disabled={ocupado !== ""}>{ocupado === "salvar" && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar chave</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setAberto(false); setTexto(""); setErro(null); }}>Cancelar</Button>
                </div>
              </div>
            )}
            {erro && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-2 text-destructive">{erro}</p>}
            {teste && (
              <ul className="space-y-1">
                {teste.map((t) => (
                  <li key={t.nome} className="flex items-start gap-1.5">
                    {t.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" /> : <XCircle className="h-4 w-4 text-destructive shrink-0 mt-0.5" />}
                    <span><b>{t.nome}:</b> {t.detalhe}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">Depois de salvar, apague o arquivo .json do computador: a chave fica guardada só no sistema.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
