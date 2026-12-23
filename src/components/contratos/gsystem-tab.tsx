// Contratos × GSystem (dentro da aba Contratos, que juntou a antiga aba "Contratos no GSystem"):
// `GsystemNaLista` é a barra no topo da lista — "Atualizar do GSystem" lê os anexos dos clientes e traz os
// documentos novos para a lista de uma vez — e abre a "Situação por cliente" (quem tem contrato assinado,
// sem assinatura ou nenhum), que é a tabela de `ContratosGsystemTab` com `apenasSituacao`.
// Servidor em src/lib/contratos-gsystem.server.ts; regras em src/lib/contratos-gsystem.ts.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, RefreshCw, Download, ExternalLink, CheckCircle2, XCircle, Link2, Unlink } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";
import type { TableColumn } from "@/lib/table-columns";
import { formatarDoc } from "@/lib/contratos";
import { ASSINATURA_LABEL, SITUACAO_CLIENTE_LABEL, TIPO_LABEL, type Assinatura, type ClienteResumo, type DocResumo, type SituacaoCliente } from "@/lib/contratos-gsystem";
import { importarContratosGsystemFn, lerContratosGsystemFn, marcarAssinaturaGsystemFn, marcarMesmoContratoFn, resumoContratosGsystemFn } from "@/lib/contratos-gsystem.functions";
import { sugerirMesmo } from "@/lib/contratos-duplicados";
import { supabase } from "@/integrations/supabase/client";

const dia = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");
const ORDEM: SituacaoCliente[] = ["assinado", "escaneado", "sem_assinatura", "a_ler", "sem_contrato"];
const COR: Record<SituacaoCliente, string> = {
  assinado: "bg-emerald-600 text-white hover:bg-emerald-600", escaneado: "border-amber-500 text-amber-700",
  sem_assinatura: "border-red-500/60 text-red-700", a_ler: "", sem_contrato: "",
};

function melhorDoc(l: ClienteResumo): DocResumo | null {
  const peso = (a: Assinatura | null) => (a === "digital" || a === "plataforma" || a === "nome" ? 3 : a === "escaneado" ? 2 : a ? 1 : 0);
  return [...l.documentos].sort((a, b) => peso(b.assinatura) - peso(a.assinatura) || String(b.data).localeCompare(String(a.data)))[0] ?? null;
}

const COLUNAS: TableColumn<ClienteResumo>[] = [
  { id: "nome", label: "Cliente", value: (l) => l.nome },
  { id: "documento", label: "CPF/CNPJ", value: (l) => formatarDoc(l.documento) },
  { id: "situacao", label: "Situação", value: (l) => SITUACAO_CLIENTE_LABEL[l.situacao] },
  { id: "docs", label: "Documentos de contrato", value: (l) => l.documentos.length, kind: "number" },
  { id: "melhor", label: "Melhor documento", value: (l) => melhorDoc(l)?.nome ?? "" },
  { id: "evidencia", label: "Assinatura encontrada", value: (l) => { const d = melhorDoc(l); return d?.assinatura ? ASSINATURA_LABEL[d.assinatura] : ""; } },
  { id: "data", label: "Anexado em", value: (l) => melhorDoc(l)?.data?.slice(0, 10) ?? "", kind: "date", optionLabel: (k) => (k.length === 10 ? k.split("-").reverse().join("/") : k) },
  { id: "cadastro", label: "\"Contrato\" no cadastro do GSystem", value: (l) => l.contrato_cadastro ?? "" },
  { id: "carteira", label: "Na carteira do Pós-venda", value: (l) => l.na_carteira },
  { id: "importado", label: "Já na lista de Contratos", value: (l) => l.documentos.length > 0 && l.documentos.every((d) => !!d.contrato_id), defaultHidden: true },
  { id: "codigo", label: "Código no GSystem", value: (l) => l.cliente_key, defaultHidden: true },
];

export function ContratosGsystemTab({ gestor, apenasSituacao = false }: { gestor: boolean; apenasSituacao?: boolean }) {
  const qc = useQueryClient();
  const resumoFn = useServerFn(resumoContratosGsystemFn);
  const lerFn = useServerFn(lerContratosGsystemFn);
  const importarFn = useServerFn(importarContratosGsystemFn);
  const q = useQuery({ queryKey: ["contratos-gsystem"], queryFn: () => resumoFn(), staleTime: 60_000, retry: false });
  const [lendo, setLendo] = useState<string | null>(null);
  const [importando, setImportando] = useState<string | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [escaneadoAssinado, setEscaneadoAssinado] = useState(true);
  const [situacao, setSituacao] = useState<SituacaoCliente | null>(null);
  const [aberto, setAberto] = useState<ClienteResumo | null>(null);
  const r = q.data;
  const linhas = useMemo(() => (r?.linhas ?? []).filter((l) => !situacao || l.situacao === situacao), [r, situacao]);
  const tabela = useTableColumns("contratos-gsystem-clientes", COLUNAS, linhas);

  const ler = async () => {
    setLendo("Buscando a lista no GSystem…");
    try {
      let primeira = true;
      for (let i = 0; i < 120; i++) {
        const x = await lerFn({ data: { atualizarLista: primeira } });
        primeira = false;
        setLendo(`Lendo os arquivos… faltam ${x.faltam}`);
        if (!x.faltam) break;
      }
      toast.success("Contratos do GSystem lidos.");
    } catch (e: any) { toast.error(e?.message ?? "Falha ao ler o GSystem."); }
    finally { setLendo(null); qc.invalidateQueries({ queryKey: ["contratos-gsystem"] }); }
  };

  const importar = async () => {
    setConfirmar(false);
    setImportando("Importando…");
    let total = 0, assinados = 0, sem = 0;
    try {
      for (let i = 0; i < 50; i++) {
        const x = await importarFn({ data: { escaneadoComoAssinado: escaneadoAssinado } });
        total += x.importados; assinados += x.assinados; sem += x.naoAssinados;
        setImportando(`Importando… ${total} até agora`);
        if (!x.faltam || !x.importados) break;
      }
      toast.success(`${total} documento(s) na lista de Contratos: ${assinados} assinado(s) e ${sem} sem assinatura.`);
    } catch (e: any) { toast.error(e?.message ?? "Falha ao importar."); }
    finally {
      setImportando(null);
      qc.invalidateQueries({ queryKey: ["contratos-gsystem"] });
      qc.invalidateQueries({ queryKey: ["contratos"] });
    }
  };

  if (q.isLoading) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (q.error) return <p className="text-sm text-destructive py-6">{(q.error as Error).message}</p>;
  const vazio = !r || r.anexosClientes === 0;

  return (
    <div className="space-y-3">
      {apenasSituacao && vazio && <p className="text-sm text-muted-foreground">Ainda não lemos os anexos dos clientes no GSystem. Use "Atualizar do GSystem" na lista de Contratos.</p>}
      {!apenasSituacao && <Card><CardContent className="p-3 flex flex-wrap items-center gap-3 text-sm">
        <span className="flex-1 min-w-[260px] text-muted-foreground">
          {vazio
            ? "Ainda não lemos os anexos dos clientes no GSystem. A leitura só consulta o GSystem; nada é alterado lá."
            : `${r!.documentosDeContrato} documentos de contrato em ${r!.anexosClientes} anexos de clientes · última leitura ${dia(r!.ultimaLeitura)}${r!.faltamLer ? ` · faltam ler ${r!.faltamLer}` : ""}`}
        </span>
        <Button variant="outline" onClick={ler} disabled={!!lendo || !!importando}>
          {lendo ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}{lendo ?? (vazio ? "Ler contratos do GSystem" : "Ler de novo")}
        </Button>
        {gestor && !vazio && (
          <Button onClick={() => setConfirmar(true)} disabled={!!lendo || !!importando || !r!.paraImportar}>
            {importando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Download className="h-4 w-4 mr-1" />}
            {importando ?? (r!.paraImportar ? `Trazer ${r!.paraImportar} para a lista de Contratos` : `Todos já estão na lista (${r!.jaImportados})`)}
          </Button>
        )}
      </CardContent></Card>}

      {!vazio && (
        <>
          <div className="grid gap-2 grid-cols-2 sm:grid-cols-5">
            {ORDEM.map((s) => (
              <Card key={s} className={`cursor-pointer ${situacao === s ? "ring-2 ring-primary" : ""}`} onClick={() => setSituacao(situacao === s ? null : s)}>
                <CardContent className="p-3"><div className="text-xs text-muted-foreground">{SITUACAO_CLIENTE_LABEL[s]}</div><div className="text-2xl font-semibold">{r!.totaisCarteira[s]}</div></CardContent>
              </Card>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Números dos {r!.clientesCarteira} clientes ativos da carteira do Pós-venda. A tabela também mostra {r!.clientesForaDaCarteiraComContrato} cliente(s) do GSystem fora da carteira que têm contrato anexado.
            Assinado = assinatura digital no PDF, página de plataforma de assinatura ou "assinado" no nome do arquivo. Escaneado = PDF só com imagem ou foto (normalmente a via assinada em papel; confira).
          </p>
          <TableToolbar state={tabela} fileName="contratos-gsystem-clientes" count={tabela.filteredRows.length} />
          <div className="overflow-x-auto rounded border">
            <Table>
              <TableHeader><TableRow>
                {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
              </TableRow></TableHeader>
              <TableBody>
                {tabela.filteredRows.map((l) => (
                  <TableRow key={`${l.cliente_key}-${l.nome}`} className="cursor-pointer" onClick={() => setAberto(l)}>
                    {tabela.visibleColumns.map((c) => (
                      <TableCell key={c.id} className="text-xs p-1.5">
                        {c.id === "situacao" ? <Badge variant={l.situacao === "assinado" ? "default" : "outline"} className={COR[l.situacao]}>{SITUACAO_CLIENTE_LABEL[l.situacao]}</Badge>
                          : c.id === "data" ? dia(melhorDoc(l)?.data)
                          : c.id === "carteira" || c.id === "importado" ? (c.value(l) ? "Sim" : "Não")
                          : String(c.value(l) ?? "")}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                {tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-xs text-center text-muted-foreground py-4">Nenhum cliente.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {aberto && (
        <Dialog open onOpenChange={(o) => !o && setAberto(null)}>
          <DialogContent className="max-w-2xl">
            <DialogHeader><DialogTitle>{aberto.nome}</DialogTitle></DialogHeader>
            <p className="text-sm text-muted-foreground">{formatarDoc(aberto.documento)} · código {aberto.cliente_key || "—"} no GSystem · {SITUACAO_CLIENTE_LABEL[aberto.situacao]}</p>
            {aberto.documentos.length === 0 ? <p className="text-sm">Nenhum documento de contrato anexado no cadastro do cliente no GSystem.</p> : (
              <div className="space-y-2">
                {aberto.documentos.map((d) => (
                  <div key={d.codigo} className="text-sm border rounded p-2 flex flex-wrap items-center gap-2">
                    <span className="font-medium">{d.nome}</span>
                    <Badge variant="outline" className="text-[10px]">{TIPO_LABEL[d.tipo]}</Badge>
                    <span className="text-xs text-muted-foreground">{dia(d.data)}</span>
                    <span className="text-xs w-full">{d.assinatura ? `${ASSINATURA_LABEL[d.assinatura]}${d.evidencia && d.evidencia !== ASSINATURA_LABEL[d.assinatura] ? ` · ${d.evidencia}` : ""}` : "Ainda não lido"}{d.contrato_id ? " · já na lista de Contratos" : ""}</span>
                    {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs underline"><ExternalLink className="h-3.5 w-3.5" />Abrir arquivo</a>}
                  </div>
                ))}
              </div>
            )}
            <DialogFooter><Button onClick={() => setAberto(null)}>Fechar</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {confirmar && r && (
        <Dialog open onOpenChange={(o) => !o && setConfirmar(false)}>
          <DialogContent>
            <DialogHeader><DialogTitle>Trazer {r.paraImportar} documento(s) do GSystem</DialogTitle></DialogHeader>
            <div className="space-y-2 text-sm">
              <p>Cada contrato, termo de adesão, aditivo ou termo anexado no cliente vira um item da lista de Contratos, na pasta "GSystem", com o arquivo do GSystem.</p>
              <p>Os assinados entram como "Assinado"; os outros como "Sem assinatura". Eles não recebem lembretes, avisos de vencimento nem reajuste. Dá para corrigir um por um depois (Marcar como assinado / sem assinatura).</p>
              <label className="flex items-center gap-2"><Checkbox checked={escaneadoAssinado} onCheckedChange={(v) => setEscaneadoAssinado(v === true)} />Contar PDFs escaneados e fotos como assinados</label>
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setConfirmar(false)}>Voltar</Button>
              <Button onClick={importar}>Trazer para Contratos</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

/** Quadro do contrato trazido do GSystem: arquivo, o que foi encontrado e a marcação manual. */
export function ArquivoGsystem({ c, onMudou }: { c: { id: string; status: string; arquivo_assinado_url: string | null; dados: any }; onMudou: () => void }) {
  const marcar = useServerFn(marcarAssinaturaGsystemFn);
  const [ocupado, setOcupado] = useState(false);
  const d = c.dados ?? {};
  const doMarcar = async (assinado: boolean) => {
    setOcupado(true);
    try { await marcar({ data: { id: c.id, assinado } }); toast.success(assinado ? "Marcado como assinado." : "Marcado como sem assinatura."); onMudou(); }
    catch (e: any) { toast.error(e?.message ?? "Falha."); } finally { setOcupado(false); }
  };
  return (
    <Card><CardContent className="p-3 flex flex-wrap items-center gap-3 text-sm">
      <span className="font-medium">Arquivo do GSystem:</span>
      {c.arquivo_assinado_url ? <a href={c.arquivo_assinado_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline"><ExternalLink className="h-4 w-4" />{d.arquivo || "abrir"}</a> : <span>{d.arquivo || "—"}</span>}
      {d.tipo_gsystem && <Badge variant="outline" className="text-[10px]">{TIPO_LABEL[d.tipo_gsystem as keyof typeof TIPO_LABEL] ?? d.tipo_gsystem}</Badge>}
      <span className="text-xs text-muted-foreground w-full">{d.evidencia || "—"}{d.anexado_por ? ` · anexado por ${d.anexado_por}` : ""}</span>
      {c.status === "nao_assinado" && <Button size="sm" variant="outline" onClick={() => doMarcar(true)} disabled={ocupado}><CheckCircle2 className="h-4 w-4 mr-1" />Marcar como assinado</Button>}
      {c.status === "assinado" && <Button size="sm" variant="outline" onClick={() => doMarcar(false)} disabled={ocupado}><XCircle className="h-4 w-4 mr-1" />Marcar como sem assinatura</Button>}
    </CardContent></Card>
  );
}

/**
 * Barra do GSystem no topo da lista de Contratos: resumo, "Atualizar do GSystem" (admin/gestor: lê a lista
 * e os arquivos e traz os documentos novos para a lista; PDF escaneado/foto conta como assinado, dá para
 * corrigir um por um) e "Situação por cliente".
 */
export function GsystemNaLista({ gestor }: { gestor: boolean }) {
  const qc = useQueryClient();
  const resumoFn = useServerFn(resumoContratosGsystemFn);
  const lerFn = useServerFn(lerContratosGsystemFn);
  const importarFn = useServerFn(importarContratosGsystemFn);
  const q = useQuery({ queryKey: ["contratos-gsystem"], queryFn: () => resumoFn(), staleTime: 60_000, retry: false });
  const [andamento, setAndamento] = useState<string | null>(null);
  const [situacaoAberta, setSituacaoAberta] = useState(false);
  const r = q.data;
  const semAssinatura = r ? r.totaisCarteira.sem_assinatura + r.totaisCarteira.sem_contrato : 0;

  const atualizar = async () => {
    setAndamento("Buscando a lista no GSystem…");
    let total = 0, assinados = 0, sem = 0;
    try {
      let primeira = true;
      for (let i = 0; i < 120; i++) {
        const x = await lerFn({ data: { atualizarLista: primeira } });
        primeira = false;
        setAndamento(`Lendo os arquivos… faltam ${x.faltam}`);
        if (!x.faltam) break;
      }
      for (let i = 0; i < 50; i++) {
        const x = await importarFn({ data: { escaneadoComoAssinado: true } });
        total += x.importados; assinados += x.assinados; sem += x.naoAssinados;
        setAndamento(`Trazendo para a lista… ${total}`);
        if (!x.faltam || !x.importados) break;
      }
      toast.success(total ? `${total} documento(s) novo(s) do GSystem na lista: ${assinados} assinado(s) e ${sem} sem assinatura.` : "GSystem conferido: nenhum documento novo.");
    } catch (e: any) { toast.error(e?.message ?? "Falha ao atualizar do GSystem."); }
    finally {
      setAndamento(null);
      qc.invalidateQueries({ queryKey: ["contratos-gsystem"] });
      qc.invalidateQueries({ queryKey: ["contratos"] });
    }
  };

  // Fica na mesma linha dos botões da lista (sem barra própria): o resumo vai no texto de ajuda do botão.
  const resumo = q.isLoading ? "carregando…" : q.error ? (q.error as Error).message : !r || r.anexosClientes === 0
    ? "os contratos anexados nos clientes ainda não foram lidos."
    : `${r.jaImportados} documento(s) já na lista · última leitura ${dia(r.ultimaLeitura)}${r.paraImportar ? ` · ${r.paraImportar} novo(s) para trazer` : ""}${r.faltamLer ? ` · ${r.faltamLer} arquivo(s) por ler` : ""}`;
  return (
    <>
      {r && r.anexosClientes > 0 && (
        <Button variant="outline" onClick={() => setSituacaoAberta(true)} title={`GSystem: ${resumo}`}>
          Situação por cliente{semAssinatura ? ` (${semAssinatura} sem contrato assinado)` : ""}
        </Button>
      )}
      {gestor && (
        <Button variant="outline" onClick={atualizar} disabled={!!andamento} title={`GSystem: ${resumo}`}>
          {andamento ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-1" />}{andamento ?? "Atualizar do GSystem"}
        </Button>
      )}
      {situacaoAberta && (
        <Dialog open onOpenChange={(o) => !o && setSituacaoAberta(false)}>
          <DialogContent className="max-w-6xl max-h-[90vh] overflow-y-auto">
            <DialogHeader><DialogTitle>Situação dos contratos por cliente (GSystem)</DialogTitle></DialogHeader>
            <ContratosGsystemTab gestor={gestor} apenasSituacao />
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

type ContratoMin = { id: string; numero: number; provedor: string | null; status: string; cliente_nome: string | null; modelo_termo_nome?: string | null; dados?: any; provedor_signatarios?: any[] | null };

/**
 * Documento do GSystem que é o mesmo de um contrato do Autentique: sugere pelo nome e, ao confirmar, deixa só
 * uma linha na lista (a do Autentique, que guarda o arquivo do GSystem e recebe o cliente se ainda não tiver).
 */
export function MesmoQueAutentique({ c, onMudou }: { c: ContratoMin; onMudou: () => void }) {
  const ligar = useServerFn(marcarMesmoContratoFn);
  const [ocupado, setOcupado] = useState(false);
  const [verTodos, setVerTodos] = useState(false);
  const { data: aut = [] } = useQuery({
    queryKey: ["contratos-autentique-min"],
    queryFn: async () => ((await (supabase as any).from("contratos").select("id, numero, provedor, status, cliente_nome, modelo_termo_nome, dados, provedor_signatarios")
      .eq("provedor", "autentique").neq("status", "cancelado").order("numero", { ascending: false })).data || []) as ContratoMin[],
    staleTime: 60_000,
  });
  const sugeridos = useMemo(() => sugerirMesmo(c, aut), [c, aut]);
  const ligadoA = c.dados?.mesmo_que ? aut.find((a) => a.id === c.dados.mesmo_que) : null;
  const opcoes = verTodos ? aut : sugeridos;
  const doLigar = async (autentiqueId: string | null) => {
    setOcupado(true);
    try {
      await ligar({ data: { gsystemId: c.id, autentiqueId } });
      toast.success(autentiqueId ? "Ligado: fica só a linha do Autentique na lista." : "Desligado: o documento do GSystem volta para a lista.");
      onMudou();
    } catch (e: any) { toast.error(e?.message ?? "Falha."); } finally { setOcupado(false); }
  };
  return (
    <Card><CardContent className="p-3 text-sm space-y-2">
      {c.dados?.mesmo_que ? (
        <div className="flex flex-wrap items-center gap-2">
          <Link2 className="h-4 w-4" />É o mesmo contrato do Autentique{ligadoA ? ` nº ${ligadoA.numero} (${ligadoA.cliente_nome})` : ""}; na lista aparece só aquele.
          <Button size="sm" variant="ghost" onClick={() => doLigar(null)} disabled={ocupado}><Unlink className="h-4 w-4 mr-1" />Desfazer</Button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Já está no Autentique?</span>
            <span className="text-xs text-muted-foreground">{sugeridos.length ? "Pelo nome, pode ser um destes:" : "Nenhum contrato do Autentique com nome parecido."}</span>
            <Button size="sm" variant="ghost" onClick={() => setVerTodos(!verTodos)}>{verTodos ? "Só os parecidos" : `Ver todos do Autentique (${aut.length})`}</Button>
          </div>
          {opcoes.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 border rounded px-2 py-1">
              <span>nº {a.numero} · {a.cliente_nome}{a.modelo_termo_nome ? ` · ${a.modelo_termo_nome}` : ""}</span>
              <Badge variant="outline" className="text-[10px]">{a.status === "assinado" ? "Assinado" : a.status === "enviado" ? "Aguardando assinatura" : a.status}</Badge>
              <Button size="sm" variant="outline" className="ml-auto" onClick={() => doLigar(a.id)} disabled={ocupado}><Link2 className="h-4 w-4 mr-1" />É o mesmo</Button>
            </div>
          ))}
        </>
      )}
    </CardContent></Card>
  );
}

/** No contrato do Autentique: a via que está no GSystem, quando ligada. */
export function ViaNoGsystem({ c }: { c: { dados?: any } }) {
  const g = c.dados?.gsystem;
  if (!g) return null;
  return (
    <Card><CardContent className="p-3 flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">Também no GSystem:</span>
      {g.url ? <a href={g.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline"><ExternalLink className="h-4 w-4" />{g.arquivo || "arquivo"}</a> : <span>{g.arquivo || "—"}</span>}
      <span className="text-xs text-muted-foreground">(documento nº {g.numero}, fora da lista para não repetir)</span>
    </CardContent></Card>
  );
}

const COLUNAS_SEM_CONTRATO: TableColumn<ClienteResumo>[] = [
  { id: "nome", label: "Cliente", value: (l) => l.nome },
  { id: "documento", label: "CPF/CNPJ", value: (l) => formatarDoc(l.documento) },
  { id: "contrato_cliente", label: "Contrato do cliente", value: () => "Sem contrato" },
  { id: "cadastro", label: "\"Contrato\" no cadastro do GSystem", value: (l) => l.contrato_cadastro ?? "" },
  { id: "codigo", label: "Código no GSystem", value: (l) => l.cliente_key },
];

/** Pendentes: clientes ativos da carteira sem nenhum contrato (lista abaixo dos contratos pendentes). */
export function ClientesSemContratoTabela({ linhas, onNovo }: { linhas: ClienteResumo[]; onNovo: () => void }) {
  const tabela = useTableColumns("contratos-clientes-sem-contrato", COLUNAS_SEM_CONTRATO, linhas);
  const filtradas = tabela.filteredRows as ClienteResumo[];
  const pag = usePagination(filtradas, { storageKey: "contratos-clientes-sem-contrato", resetKeys: [tabela.filters] });
  return (
    <Card><CardContent className="p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Clientes ativos sem nenhum contrato ({linhas.length})</span>
        <span className="text-xs text-muted-foreground">Da carteira do Pós-venda, sem contrato no GSystem, no Autentique nem na assinatura própria.</span>
        <Button size="sm" variant="outline" className="ml-auto" onClick={onNovo}>Novo contrato</Button>
      </div>
      <TableToolbar state={tabela} fileName="clientes-sem-contrato" count={filtradas.length} />
      <Table>
        <TableHeader><TableRow>
          {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="whitespace-nowrap text-xs"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
        </TableRow></TableHeader>
        <TableBody>
          {filtradas.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-center text-xs text-muted-foreground py-4">Nenhum cliente.</TableCell></TableRow>}
          {pag.linhas.map((l) => (
            <TableRow key={`${l.cliente_key}-${l.documento}`}>
              {tabela.visibleColumns.map((c) => <TableCell key={c.id} className="text-xs p-1.5">{String(c.value(l) ?? "")}</TableCell>)}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePagination state={pag} />
    </CardContent></Card>
  );
}

type ClienteAtivo = ClienteResumo & { contrato: "Assinado" | "Pendente" | "Sem contrato"; numeros: number[] };

const COLUNAS_ATIVOS: TableColumn<ClienteAtivo>[] = [
  { id: "nome", label: "Cliente", value: (l) => l.nome },
  { id: "documento", label: "CPF/CNPJ", value: (l) => formatarDoc(l.documento) },
  { id: "contrato", label: "Contrato do cliente", value: (l) => l.contrato },
  { id: "numeros", label: "Contratos no Gestão", value: (l) => l.numeros.map((n) => `nº ${n}`).join(", ") },
  { id: "cadastro", label: "\"Contrato\" no cadastro do GSystem", value: (l) => l.contrato_cadastro ?? "", defaultVisible: false },
  { id: "codigo", label: "Código no GSystem", value: (l) => l.cliente_key },
];

/** Todos os clientes ativos no GSystem (com rastreador vinculado), com a situação do contrato de cada um. */
export function ClientesAtivosTabela({ linhas, carregando, onNovo }: { linhas: ClienteAtivo[]; carregando: boolean; onNovo: () => void }) {
  const tabela = useTableColumns("contratos-clientes-ativos", COLUNAS_ATIVOS, linhas);
  const filtradas = tabela.filteredRows as ClienteAtivo[];
  const pag = usePagination(filtradas, { storageKey: "contratos-clientes-ativos", resetKeys: [tabela.filters] });
  const n = (c: ClienteAtivo["contrato"]) => linhas.filter((l) => l.contrato === c).length;
  const cor = (c: ClienteAtivo["contrato"]) => c === "Assinado" ? "border-emerald-500/60 text-emerald-700" : c === "Pendente" ? "border-amber-500/60 text-amber-700" : "border-red-500/60 text-red-700";
  return (
    <Card><CardContent className="p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium">Clientes ativos no GSystem ({linhas.length})</span>
        <span className="text-xs text-muted-foreground">Com rastreador vinculado: {n("Assinado")} assinado(s), {n("Pendente")} pendente(s), {n("Sem contrato")} sem contrato.</span>
        <Button size="sm" variant="outline" className="ml-auto" onClick={onNovo}>Novo contrato</Button>
      </div>
      <TableToolbar state={tabela} fileName="clientes-ativos-contratos" count={filtradas.length} />
      <div className="overflow-x-auto">
      <Table>
        <TableHeader><TableRow>
          {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="whitespace-nowrap text-xs"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
        </TableRow></TableHeader>
        <TableBody>
          {filtradas.length === 0 && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-center text-xs text-muted-foreground py-4">{carregando ? "Carregando…" : "Nenhum cliente."}</TableCell></TableRow>}
          {pag.linhas.map((l) => (
            <TableRow key={`${l.cliente_key}-${l.documento}`}>
              {tabela.visibleColumns.map((c) => (
                <TableCell key={c.id} className="text-xs p-1.5 whitespace-nowrap">
                  {c.id === "contrato" ? <Badge variant="outline" className={cor(l.contrato)}>{l.contrato}</Badge> : String(c.value(l) ?? "")}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
      <TablePagination state={pag} />
    </CardContent></Card>
  );
}
