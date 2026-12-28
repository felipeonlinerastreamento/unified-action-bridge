import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BookText, FolderKanban, History, Loader2, Lock, ScanEye, Send, Settings2, Upload } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SalaAberta, SalasRevisao, useSalas } from "@/components/revisao-materiais/salas";
import { AppLayout } from "@/components/app-layout";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";
import { acessoRevisao, iniciarRevisaoFn, salvarRegrasRevisaoFn, salvarContextoGeralRevisaoFn } from "@/lib/revisao-materiais.functions";
import {
  caminhoArquivo, ehVideo, erroArquivo, NOME_PROVEDOR, notaMedia, PROVEDORES, situacaoResposta, VERIFICACOES, VERIFICACOES_PADRAO,
  type Provedor,
} from "@/lib/revisao-materiais";
import { ResultadoRevisaoDialog, respostasLidas, SELECT_REVISAO, type RevisaoLinha } from "@/components/revisao-materiais/resultado-revisao";
import { copiaParaIa } from "@/components/revisao-materiais/arquivo";

// Aplicações › Revisão de materiais (migração 0190): a equipe envia uma arte e Claude, ChatGPT, Muse e Manus conferem
// a mesma peça (português, informações, marca, legibilidade, layout); as respostas ficam lado a lado e guardadas.
// Acesso pelo menu "revisao-materiais" (o banco confere o mesmo com menu_liberado). Chaves em Configurações › Integrações.
export const Route = createFileRoute("/revisao-materiais")({
  head: () => ({ meta: [{ title: "Revisão de materiais | Gestão Online" }] }),
  component: RevisaoPage,
});

const db = supabase as any;
const BUCKET = "revisao-materiais";

function RevisaoPage() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const acesso = useServerFn(acessoRevisao);
  const q = useQuery({ queryKey: ["revisao-acesso", user?.id], enabled: !!user?.id, staleTime: 60_000, queryFn: () => acesso() });
  if (isLoading || !isAuthenticated) return null;
  return (
    <AppLayout>
      {q.isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : q.data?.ok ? <Tela gestor={q.data.gestor} disponiveis={q.data.disponiveis} /> : (
        <div className="max-w-md mx-auto mt-16 text-center space-y-2">
          <Lock className="h-8 w-8 mx-auto text-muted-foreground" />
          <h1 className="text-lg font-semibold">Acesso restrito</h1>
          <p className="text-sm text-muted-foreground">A Revisão de materiais é liberada para gestores e para os setores com o menu "Revisão de materiais".</p>
        </div>
      )}
    </AppLayout>
  );
}

function Tela({ gestor, disponiveis }: { gestor: boolean; disponiveis: string[] }) {
  const [aba, setAba] = useState("nova");
  const [aberta, setAberta] = useState<string | null>(null);
  const [salaNova, setSalaNova] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Revisão de materiais</h1>
        <p className="text-sm text-muted-foreground">Envie uma arte e veja o que Claude, ChatGPT, Muse e Manus encontram, lado a lado, antes de imprimir ou publicar.</p>
      </div>
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          <TabsTrigger value="nova"><Upload className="h-4 w-4 mr-1" />Nova revisão</TabsTrigger>
          <TabsTrigger value="contexto"><BookText className="h-4 w-4 mr-1" />Contexto geral</TabsTrigger>
          <TabsTrigger value="salas"><FolderKanban className="h-4 w-4 mr-1" />Salas</TabsTrigger>
          <TabsTrigger value="historico"><History className="h-4 w-4 mr-1" />Histórico</TabsTrigger>
          <TabsTrigger value="regras"><Settings2 className="h-4 w-4 mr-1" />Regras da marca</TabsTrigger>
        </TabsList>
        <TabsContent value="nova" className="mt-4"><NovaRevisao disponiveis={disponiveis} gestor={gestor} salaInicial={salaNova} aoCriar={(id) => setAberta(id)} /></TabsContent>
        <TabsContent value="salas" className="mt-4">
          <SalasRevisao disponiveis={disponiveis} gestor={gestor} aoAbrirRevisao={setAberta} aoNovaRevisao={(id) => { setSalaNova(id); setAba("nova"); }} />
        </TabsContent>
        <TabsContent value="contexto" className="mt-4 space-y-6">
          <ContextoGeral gestor={gestor} />
          <ConversaGeral gestor={gestor} disponiveis={disponiveis} />
        </TabsContent>
        <TabsContent value="historico" className="mt-4"><Historico aoAbrir={setAberta} /></TabsContent>
        <TabsContent value="regras" className="mt-4"><Regras gestor={gestor} /></TabsContent>
      </Tabs>
      <ResultadoRevisaoDialog id={aberta} aoFechar={() => setAberta(null)} disponiveis={disponiveis} />
    </div>
  );
}

function NovaRevisao({ disponiveis, gestor, salaInicial, aoCriar }: { disponiveis: string[]; gestor: boolean; salaInicial: string | null; aoCriar: (id: string) => void }) {
  const salas = useSalas();
  const [sala, setSala] = useState<string>(salaInicial ?? "nenhuma");
  useEffect(() => { if (salaInicial) setSala(salaInicial); }, [salaInicial]);
  const qc = useQueryClient();
  const iniciar = useServerFn(iniciarRevisaoFn);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [titulo, setTitulo] = useState("");
  const [contexto, setContexto] = useState("");
  const [verif, setVerif] = useState<string[]>(VERIFICACOES_PADRAO);
  const [ias, setIas] = useState<string[]>(disponiveis);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!arquivo || !(arquivo.type.startsWith("image/") || ehVideo(arquivo))) { setPrevia(null); return; }
    const u = URL.createObjectURL(arquivo);
    setPrevia(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);

  const escolher = (f: File | null | undefined) => {
    if (!f) return;
    const e = erroArquivo(f);
    if (e) { toast.error(e); return; }
    setArquivo(f);
    if (!titulo.trim()) setTitulo(f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").slice(0, 120));
  };

  const marcar = (lista: string[], set: (v: string[]) => void, id: string, on: boolean) => set(on ? [...new Set([...lista, id])] : lista.filter((x) => x !== id));

  const enviar = async () => {
    if (!arquivo || !titulo.trim() || !ias.length) return;
    setEnviando(true);
    const id = crypto.randomUUID();
    const enviados: string[] = [];
    try {
      const copia = await copiaParaIa(arquivo);
      const original = caminhoArquivo(id, arquivo.name);
      const up1 = await db.storage.from(BUCKET).upload(original, arquivo, { contentType: arquivo.type || "application/octet-stream" });
      if (up1.error) throw new Error(`Não consegui enviar o arquivo (${up1.error.message}).`);
      enviados.push(original);
      let iaPath = original;
      if (!copia.mesma) {
        iaPath = caminhoArquivo(id, arquivo.name.replace(/\.[^.]+$/, "") + (copia.duracao != null ? "-quadros" : "") + ".jpg", "ia");
        const up2 = await db.storage.from(BUCKET).upload(iaPath, copia.blob, { contentType: copia.mime });
        if (up2.error) throw new Error(`Não consegui preparar a cópia para as IAs (${up2.error.message}).`);
        enviados.push(iaPath);
      }
      const { error } = await db.from("revisao_materiais").insert({
        id, titulo: titulo.trim(), contexto: contexto.trim() || null, verificacoes: verif, provedores: ias,
        arquivo_path: original, arquivo_nome: arquivo.name, arquivo_mime: arquivo.type || (ehVideo(arquivo) ? "video/mp4" : "application/octet-stream"), ia_path: iaPath, ia_mime: copia.mime,
        video_duracao: copia.duracao ?? null,
        sala_id: sala !== "nenhuma" ? sala : null,
      });
      if (error) throw new Error(error.message);
      const r: any = await iniciar({ data: { revisaoId: id, provedores: ias as Provedor[] } });
      if (r.semChave?.length) toast.warning(`Sem chave: ${r.semChave.map((p: Provedor) => NOME_PROVEDOR[p]).join(", ")}.`);
      toast.success("Enviado. As respostas chegam em instantes (o Manus leva alguns minutos).");
      setArquivo(null); setTitulo(""); setContexto("");
      qc.invalidateQueries({ queryKey: ["revisao-materiais-lista"] });
      qc.invalidateQueries({ queryKey: ["revisao-materiais-sala"] });
      aoCriar(id);
    } catch (e: any) {
      if (enviados.length) await db.storage.from(BUCKET).remove(enviados).catch(() => undefined);
      toast.error(e?.message ?? "Falha ao enviar.");
    } finally { setEnviando(false); }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,360px)_1fr]">
      <label
        className="rounded-md border-2 border-dashed p-4 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground cursor-pointer min-h-[240px] hover:bg-muted/40"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); escolher(e.dataTransfer.files?.[0]); }}
      >
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,video/mp4,video/webm,video/quicktime" className="hidden" onChange={(e) => { escolher(e.target.files?.[0]); e.target.value = ""; }} />
        {previa && arquivo && ehVideo(arquivo) ? <video src={previa} controls muted className="max-h-[320px] w-auto" onClick={(e) => e.preventDefault()} />
          : previa ? <img src={previa} alt="" className="max-h-[320px] w-auto object-contain" />
          : arquivo ? <span className="font-medium text-foreground">{arquivo.name}</span>
          : <><Upload className="h-8 w-8" /><span>Arraste a arte aqui ou clique para escolher</span><span className="text-xs">Imagem (PNG, JPG, WEBP), PDF ou vídeo (MP4, WEBM, MOV até 100 MB)</span></>}
        {arquivo && <span className="text-xs">{(arquivo.size / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB · clique para trocar</span>}
      </label>

      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Nome da peça</Label><Input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={200} placeholder="Ex.: Post Instagram — promoção de dezembro" /></div>
          <div><Label>Para que serve (opcional)</Label><Input value={contexto} onChange={(e) => setContexto(e.target.value)} maxLength={500} placeholder="Ex.: folheto impresso A5 para feira" /></div>
          <div className="sm:col-span-2">
            <Label>Sala (opcional)</Label>
            <Select value={sala} onValueChange={setSala}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="nenhuma">Sem sala</SelectItem>
                {(salas.data ?? []).filter((s) => !s.geral && (!s.arquivada || s.id === sala)).map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="text-[11px] text-muted-foreground mt-0.5">Numa sala, as IAs seguem também a descrição dela, e a revisão aparece na aba Salas.</p>
          </div>
        </div>
        <div>
          <Label>O que conferir</Label>
          <div className="grid gap-1.5 sm:grid-cols-2 mt-1">
            {VERIFICACOES.map((v) => (
              <label key={v.id} className="flex items-start gap-2 text-sm">
                <Checkbox checked={verif.includes(v.id)} onCheckedChange={(c) => marcar(verif, setVerif, v.id, !!c)} className="mt-0.5" />
                <span>{v.rotulo}</span>
              </label>
            ))}
          </div>
        </div>
        <div>
          <Label>Quais IAs</Label>
          <div className="flex flex-wrap gap-3 mt-1">
            {PROVEDORES.map((p) => {
              const ok = disponiveis.includes(p);
              return (
                <label key={p} className={`flex items-center gap-2 text-sm ${ok ? "" : "opacity-50"}`} title={ok ? undefined : "Sem chave em Configurações › Integrações"}>
                  <Checkbox disabled={!ok} checked={ok && ias.includes(p)} onCheckedChange={(c) => marcar(ias, setIas, p, !!c)} />
                  {NOME_PROVEDOR[p]}{!ok && <span className="text-xs">(sem chave)</span>}
                </label>
              );
            })}
          </div>
          {disponiveis.length < PROVEDORES.length && (
            <p className="text-xs text-muted-foreground mt-1">{gestor ? "As chaves que faltam são cadastradas por um administrador em Configurações › Integrações › Revisão de materiais." : "Peça a um administrador para cadastrar as chaves que faltam."}</p>
          )}
        </div>
        <Button onClick={enviar} disabled={enviando || !arquivo || !titulo.trim() || !ias.filter((p) => disponiveis.includes(p)).length}>
          {enviando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Send className="h-4 w-4 mr-1" />}Conferir com as IAs
        </Button>
      </div>
    </div>
  );
}

type LinhaHist = {
  id: string; data: string; criada: string; titulo: string; sala: string; autor: string; ias: string; verificacoes: string;
  nota: number | null; problemas: number; pendentes: number; situacao: string;
};
const diaIso = (v: string) => new Date(v).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
const diaBr = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);
const dataHora = (v: string) => new Date(v).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

const COLUNAS: TableColumn<LinhaHist>[] = [
  { id: "data", label: "Data", value: (r) => r.data, kind: "date", optionLabel: diaBr },
  { id: "titulo", label: "Peça", value: (r) => r.titulo },
  { id: "sala", label: "Sala", value: (r) => r.sala },
  { id: "autor", label: "Enviada por", value: (r) => r.autor },
  { id: "ias", label: "IAs", value: (r) => r.ias },
  { id: "verificacoes", label: "Conferido", value: (r) => r.verificacoes, defaultHidden: true },
  { id: "nota", label: "Nota média", value: (r) => r.nota, kind: "number" },
  { id: "problemas", label: "Problemas apontados", value: (r) => r.problemas, kind: "number" },
  { id: "pendentes", label: "Pendentes de conferência", value: (r) => r.pendentes, kind: "number" },
  { id: "situacao", label: "Situação", value: (r) => r.situacao },
];

function linhaHistorico(r: RevisaoLinha): LinhaHist {
  const resp = respostasLidas(r);
  const sits = resp.map((x) => situacaoResposta(x));
  return {
    id: r.id, data: diaIso(r.created_at), criada: r.created_at, titulo: r.titulo, sala: r.revisao_salas?.nome ?? "—", autor: r.autor_nome || "—",
    ias: resp.map((x) => NOME_PROVEDOR[x.provedor]).join(", "),
    verificacoes: VERIFICACOES.filter((v) => r.verificacoes?.includes(v.id)).map((v) => v.rotulo).join(", "),
    nota: notaMedia(resp.map((x) => x.lido)),
    problemas: resp.reduce((t, x) => t + (x.lido?.problemas.length ?? 0), 0),
    pendentes: (r.revisao_materiais_pendencias ?? []).filter((p) => p.status === "pendente").length,
    situacao: sits.includes("rodando") ? "Em andamento" : sits.some((s) => s === "erro" || s === "atrasada") ? (sits.includes("concluido") ? "Concluída com falhas" : "Falhou") : "Concluída",
  };
}

function Historico({ aoAbrir }: { aoAbrir: (id: string) => void }) {
  const q = useQuery({
    queryKey: ["revisao-materiais-lista"],
    queryFn: async () => {
      const { data, error } = await db.from("revisao_materiais").select(SELECT_REVISAO).order("created_at", { ascending: false }).limit(2000);
      if (error) throw error;
      return (data ?? []) as RevisaoLinha[];
    },
    refetchInterval: (query) => ((query.state.data as RevisaoLinha[] | undefined)?.some((r) => r.revisao_materiais_respostas.some((x) => situacaoResposta(x) === "rodando")) ? 10_000 : false),
  });
  const linhas = useMemo(() => (q.data ?? []).map(linhaHistorico), [q.data]);
  const tabela = useTableColumns("revisao-materiais", COLUNAS, linhas);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "revisao-materiais", resetKeys: [tabela.filters] });
  const n = tabela.visibleColumns.length;

  return (
    <div className="space-y-3">
      <TableToolbar state={tabela} fileName="revisao-de-materiais" count={tabela.filteredRows.length} />
      <Table>
        <TableHeader>
          <TableRow>{tabela.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}</TableRow>
        </TableHeader>
        <TableBody>
          {q.isLoading ? <TableRow><TableCell colSpan={n}><Loader2 className="h-4 w-4 animate-spin" /></TableCell></TableRow>
            : q.error ? <TableRow><TableCell colSpan={n} className="text-sm text-destructive">Não foi possível carregar. {(q.error as Error).message}</TableCell></TableRow>
            : paginacao.linhas.length === 0 ? <TableRow><TableCell colSpan={n} className="text-sm text-muted-foreground">Nenhuma revisão ainda.</TableCell></TableRow>
            : paginacao.linhas.map((r) => (
              <TableRow key={r.id} className="cursor-pointer" onClick={() => aoAbrir(r.id)}>
                {tabela.visibleColumns.map((c) => (
                  <TableCell key={c.id}>
                    {c.id === "data" ? dataHora(r.criada)
                      : c.id === "nota" ? (r.nota != null ? r.nota.toLocaleString("pt-BR") : "—")
                      : c.id === "situacao" ? <Badge variant={r.situacao === "Concluída" ? "default" : r.situacao === "Em andamento" ? "secondary" : "destructive"}>{r.situacao}</Badge>
                      : String(c.value(r) ?? "")}
                  </TableCell>
                ))}
              </TableRow>
            ))}
        </TableBody>
      </Table>
      <TablePagination state={paginacao} />
    </div>
  );
}

/** Conversa geral (sala "Geral", migração 0198): dúvidas de qualquer pessoa, só com o contexto geral; @sala chama um setor. */
function ConversaGeral({ gestor, disponiveis }: { gestor: boolean; disponiveis: string[] }) {
  const salas = useSalas();
  const geral = (salas.data ?? []).find((s) => s.geral);
  if (salas.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  if (!geral) return <p className="text-sm text-muted-foreground">A conversa geral ainda não foi criada no banco (migração 0198).</p>;
  return (
    <div className="space-y-2">
      <h2 className="text-base font-semibold">Conversa geral (dúvidas de todos)</h2>
      <p className="text-sm text-muted-foreground">Qualquer pessoa da equipe pergunta aqui; as IAs respondem com o contexto geral acima. Use @ para chamar o especialista de uma sala (ex.: @gestao-financeira).</p>
      <SalaAberta sala={geral} disponiveis={disponiveis} podeEditar={gestor} aoMudar={() => salas.refetch()} aoApagar={() => salas.refetch()} aoAbrirRevisao={() => {}} aoNovaRevisao={() => {}} />
    </div>
  );
}

/** Aba Contexto geral: o contexto da empresa que todas as salas recebem antes da descrição de cada sala. */
function ContextoGeral({ gestor }: { gestor: boolean }) {
  const salvar = useServerFn(salvarContextoGeralRevisaoFn);
  const q = useQuery({
    queryKey: ["revisao-materiais-contexto-geral"],
    queryFn: async () => ((await db.from("revisao_materiais_config").select("contexto_geral, updated_at").eq("id", 1).maybeSingle()).data ?? { contexto_geral: "", updated_at: null }),
  });
  const [texto, setTexto] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const t = texto ?? (q.data as any)?.contexto_geral ?? "";
  const enviar = async () => {
    setSalvando(true);
    try { await salvar({ data: { contexto_geral: t } }); toast.success("Contexto geral salvo: vale para as próximas mensagens de todas as salas."); await q.refetch(); setTexto(null); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(false); }
  };
  if (q.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  return (
    <div className="space-y-2 max-w-5xl">
      <p className="text-sm text-muted-foreground">
        Quem é a empresa, o que vende, sistemas, equipe e regras para as IAs. As quatro IAs recebem este texto <b>primeiro</b>, em todas as salas;
        depois vem a descrição de cada sala (aba Salas), com o assunto do setor.
      </p>
      <Textarea rows={24} value={t} onChange={(e) => setTexto(e.target.value)} disabled={!gestor} maxLength={20000} className="font-mono text-xs"
        placeholder={"Ex.:\n1. Quem decide\n2. Empresas do grupo\n3. O que vendemos\n4. Fornecedores e plataformas\n5. Sistemas\n6. Equipe e setores\n7. Como a operação funciona\n8. Desafios\n9. Regras para as IAs"} />
      <div className="flex flex-wrap items-center gap-3">
        {gestor ? <Button onClick={enviar} disabled={salvando || texto == null}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar contexto geral</Button>
          : <p className="text-sm text-muted-foreground">Só gestores alteram o contexto geral.</p>}
        <span className="text-xs text-muted-foreground">{t.length.toLocaleString("pt-BR")} de 20.000 caracteres{(q.data as any)?.updated_at ? ` · salvo em ${new Date((q.data as any).updated_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}` : ""}</span>
      </div>
    </div>
  );
}

function Regras({ gestor }: { gestor: boolean }) {
  const salvar = useServerFn(salvarRegrasRevisaoFn);
  const q = useQuery({
    queryKey: ["revisao-materiais-regras"],
    queryFn: async () => ((await db.from("revisao_materiais_config").select("regras_marca, dados_corretos, updated_at").eq("id", 1).maybeSingle()).data ?? { regras_marca: "", dados_corretos: "" }),
  });
  const [regras, setRegras] = useState<string | null>(null);
  const [dados, setDados] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const r = regras ?? q.data?.regras_marca ?? "";
  const d = dados ?? q.data?.dados_corretos ?? "";

  const enviar = async () => {
    setSalvando(true);
    try { await salvar({ data: { regras_marca: r, dados_corretos: d } }); toast.success("Regras salvas: valem para as próximas revisões."); q.refetch(); setRegras(null); setDados(null); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao salvar."); }
    finally { setSalvando(false); }
  };

  if (q.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  return (
    <div className="grid gap-4 lg:grid-cols-2 max-w-5xl">
      <div className="space-y-1">
        <Label>Dados corretos da empresa</Label>
        <p className="text-xs text-muted-foreground">Telefones, site, e-mail, endereço, CNPJ, nomes dos produtos e planos. O que estiver diferente na arte é apontado como erro de informação.</p>
        <Textarea rows={12} value={d} onChange={(e) => setDados(e.target.value)} disabled={!gestor} maxLength={8000}
          placeholder={"Ex.:\nTelefone/WhatsApp: (31) 0000-0000\nSite: www.onlinerastreamento.com.br\nInstagram: @onlinerastreamento\nProdutos: Online 360, Rastreamento veicular, Telemetria"} />
      </div>
      <div className="space-y-1">
        <Label>Regras da marca</Label>
        <p className="text-xs text-muted-foreground">Cores (com o código), fontes, uso do logo, tom de voz, palavras que não usamos. Quanto mais exato, melhor a conferência.</p>
        <Textarea rows={12} value={r} onChange={(e) => setRegras(e.target.value)} disabled={!gestor} maxLength={8000}
          placeholder={"Ex.:\nCores: azul #0000FF e laranja #FF8800, fundo branco\nFonte: Montserrat\nLogo sempre inteiro, sem distorcer, com respiro\nTom: direto e próximo, sem gírias"} />
      </div>
      <div className="lg:col-span-2 flex items-center gap-3">
        {gestor ? <Button onClick={enviar} disabled={salvando || (regras == null && dados == null)}>{salvando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Salvar regras</Button>
          : <p className="text-sm text-muted-foreground">Só gestores alteram as regras.</p>}
        <span className="text-xs text-muted-foreground flex items-center gap-1"><ScanEye className="h-3.5 w-3.5" />As quatro IAs recebem estes textos em toda revisão.</span>
      </div>
    </div>
  );
}
