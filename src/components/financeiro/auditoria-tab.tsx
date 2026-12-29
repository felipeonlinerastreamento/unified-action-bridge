import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, FileSpreadsheet, Loader2, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { TablePagination } from "@/components/data-table/table-pagination";
import { usePagination } from "@/components/data-table/use-pagination";
import type { TableColumn } from "@/lib/table-columns";
import { formatBRL, formatDataBR, hojeSP } from "@/lib/finance";
import { soDigitos } from "@/lib/finance-fornecedores";
import {
  IDENTIFICADOR_LABEL, PRORATA_LABEL, RESULTADO_LABEL, lerBaseCustos, lerItensMatriz, lerItensTexto, lerParametros, lerValor, pendenciasDoFornecedor,
  periodoDaCompetencia, sugerirColunas, type FornecedorAuditado, type FornecedorBase, type MapaColunas, type ParametrosAuditoria, type Pendencia, type Resultado, type ResumoConferencia, type Tarifa,
} from "@/lib/finance-auditoria";
import { conferirMedicaoFn, importarBaseCustosFn } from "@/lib/finance-auditoria.functions";
import { fin } from "./use-fin";
import { Conclusoes } from "./auditoria-conclusoes";
import { ConcluirPendencia, NovaPendencia, type PendenciaManual } from "./auditoria-pendencia";

type Medicao = { id: string; fornecedor_id: string; competencia: string; periodo_inicio: string; periodo_fim: string; valor_nota: number | null; valor_itens: number; arquivo_nome: string | null; base_cadastro: "historico" | "atual"; resumo: ResumoConferencia & { periodo_presumido?: boolean }; created_at: string };
type Item = { id: string; identificador: string; servico: string | null; valor: number; dias: number | null; resultado: Resultado; motivo: string | null; cadastro: { cliente?: string | null; modelo?: string | null; status?: string | null; alvo?: string | null } | null; tratativa: keyof typeof TRATATIVA; tratativa_obs: string | null };
const TRATATIVA = { pendente: "Pendente", contestar: "Contestar", aceito: "Aceito", resolvido: "Resolvido" } as const;

const mesBR = (d: string) => d.slice(0, 7).split("-").reverse().join("/");
const mesAnterior = () => { const [y, m] = hojeSP().split("-").map(Number); const t = y * 12 + m - 2; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
const faixa = (t: Tarifa) => (Number(t.valor_min) === Number(t.valor_max) ? formatBRL(Number(t.valor_min)) : `${formatBRL(Number(t.valor_min))} a ${formatBRL(Number(t.valor_max))}`);
async function lerPlanilha(f: File): Promise<{ nome: string; matriz: unknown[][] }[]> {
  const XLSX: any = await import("@/vendor/xlsx/xlsx.mjs");
  const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
  return wb.SheetNames.map((nome: string) => ({ nome, matriz: XLSX.utils.sheet_to_json(wb.Sheets[nome], { header: 1, raw: true, defval: null }) }));
}
export async function todas(tabela: string, filtro: (q: any) => any): Promise<any[]> {
  const out: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await filtro(fin.from(tabela).select("*")).range(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) return out;
  }
}

/** Tabela padrão: filtro em cada coluna, colunas à escolha, Excel e páginas de 50/100/Todos. */
export function Tabela<T extends { id: string }>({ chave, colunas, linhas, ordemPor, celulas = {}, vazio, acoes }: {
  chave: string; colunas: TableColumn<T>[]; linhas: T[]; /** Coluna do nome: a tabela abre em ordem alfabética por ela. */ ordemPor: string; celulas?: Record<string, (l: T) => React.ReactNode>; vazio: string; acoes?: (l: T) => React.ReactNode;
}) {
  const t = useTableColumns(chave, colunas, linhas, { ordemInicial: { coluna: ordemPor, direcao: "asc" } });
  const pag = usePagination(t.filteredRows, { storageKey: chave, resetKeys: [t.filters, t.ordem] });
  return (
    <div className="space-y-2">
      <TableToolbar state={t} fileName={chave} count={t.filteredRows.length} />
      <Card>
        <Table>
          <TableHeader><TableRow>{t.visibleColumns.map((c) => <TableHead key={c.id}><ColumnFilterHeader column={c} state={t} /></TableHead>)}{acoes && <TableHead />}</TableRow></TableHeader>
          <TableBody>
            {!pag.linhas.length && <TableRow><TableCell colSpan={t.visibleColumns.length + 1} className="py-8 text-center text-sm text-muted-foreground">{vazio}</TableCell></TableRow>}
            {pag.linhas.map((l) => (
              <TableRow key={l.id}>
                {t.visibleColumns.map((c) => <TableCell key={c.id} className="text-sm">{celulas[c.id] ? celulas[c.id](l) : String(c.value(l) ?? "") || "—"}</TableCell>)}
                {acoes && <TableCell className="whitespace-nowrap text-right">{acoes(l)}</TableCell>}
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <TablePagination state={pag} />
      </Card>
    </div>
  );
}

export function AuditoriaTab() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["fin-auditoria"], retry: false,
    queryFn: async () => {
      const [f, tarifas, medicoes, manuais] = await Promise.all([
        todas("fin_fornecedores", (x) => x.order("nome").order("id")), todas("fin_fornecedor_tarifas", (x) => x.order("servico").order("id")),
        todas("fin_fornecedor_medicoes", (x) => x.order("competencia", { ascending: false }).order("id")),
        todas("fin_fornecedor_pendencias", (x) => x.is("observacao", null).order("criado_em").order("id")),
      ]);
      return { fornecedores: f.map((x) => ({ ...x, auditoria: lerParametros(x.auditoria) })) as FornecedorAuditado[], tarifas: tarifas as Tarifa[], medicoes: medicoes as Medicao[], manuais: manuais as PendenciaManual[] };
    },
  });
  const [editar, setEditar] = useState<FornecedorAuditado | null>(null);
  const [base, setBase] = useState(false);
  const [conferir, setConferir] = useState<FornecedorAuditado | "novo" | null>(null);
  const [nova, setNova] = useState(false);
  const [concluir, setConcluir] = useState<PendenciaManual | null>(null);
  const [aberta, setAberta] = useState<Medicao | null>(null);
  const atualizar = () => { qc.invalidateQueries({ queryKey: ["fin-auditoria"] }); qc.invalidateQueries({ queryKey: ["fin-auditoria-conclusoes"] }); qc.invalidateQueries({ queryKey: ["fin-fornecedores"] }); };
  const mes = mesAnterior();

  const { fornecedores = [], tarifas = [], medicoes = [], manuais = [] } = q.data ?? {};
  const nome = (id?: string) => fornecedores.find((f) => f.id === id)?.nome ?? "—";
  // Só entra na auditoria quem tem preço ou parâmetro: o cadastro geral de fornecedores pode ter outros.
  const auditados = useMemo(() => fornecedores.filter((f) => f.ativo !== false && f.auditoria.tipo !== null), [fornecedores]);
  type LinhaP = Pendencia & { id: string; f: FornecedorAuditado; manual?: PendenciaManual };
  const pendencias = useMemo<LinhaP[]>(() => [
    // As escritas à mão vêm primeiro.
    ...manuais.flatMap((x): LinhaP[] => { const f = auditados.find((y) => y.id === x.fornecedor_id); return f ? [{ chave: `manual-${x.id}`, titulo: x.titulo, impede: x.detalhe ?? "", quem: x.quem, id: x.id, f, manual: x }] : []; }),
    ...auditados.flatMap((f) => pendenciasDoFornecedor(f, tarifas.filter((t) => t.fornecedor_id === f.id && !t.vigencia_fim), medicoes.find((m) => m.fornecedor_id === f.id)?.competencia ?? null, mes)
    .map((p) => ({ ...p, id: `${f.id}:${p.chave}`, f }))),
  ], [auditados, tarifas, medicoes, manuais, mes]);

  const dispensar = async (l: LinhaP) => {
    if (!confirm(`Marcar "${l.titulo}" como não se aplica para ${l.f.nome}?`)) return;
    const { error } = await fin.from("fin_fornecedores").update({ auditoria: { ...l.f.auditoria, dispensados: [...l.f.auditoria.dispensados, l.chave] } }).eq("id", l.f.id);
    if (error) toast.error(error.message); else atualizar();
  };
  const excluirMedicao = async (m: Medicao) => {
    if (!confirm(`Excluir a conferência de ${nome(m.fornecedor_id)} de ${mesBR(m.competencia)}?`)) return;
    const { error } = await fin.from("fin_fornecedor_medicoes").delete().eq("id", m.id);
    if (error) toast.error(error.message); else atualizar();
  };

  const colP = useMemo<TableColumn<LinhaP>[]>(() => [
    { id: "fornecedor", label: "Fornecedor", value: (l) => l.f.nome }, { id: "titulo", label: "O que falta", value: (l) => l.titulo },
    { id: "impede", label: "Para que serve", value: (l) => l.impede }, { id: "quem", label: "Quem informa", value: (l) => l.quem },
  ], []);
  const colF = useMemo<TableColumn<FornecedorAuditado>[]>(() => [
    { id: "nome", label: "Fornecedor", value: (f) => f.nome }, { id: "tipo", label: "Tipo", value: (f) => ({ plataforma: "Plataforma", chip: "Chip", outro: "Outro" })[f.auditoria.tipo ?? "outro"] },
    { id: "alvo", label: "Nome no GSystem", value: (f) => f.auditoria.alvo }, { id: "ciclo", label: "Ciclo", value: (f) => (f.auditoria.ciclo_inicio && f.auditoria.ciclo_fim ? `${f.auditoria.ciclo_inicio} a ${f.auditoria.ciclo_fim}` : "") },
    { id: "venc", label: "Vencimento", kind: "number", value: (f) => f.dia_vencimento }, { id: "prorata", label: "Pro-rata", value: (f) => (f.auditoria.prorata ? PRORATA_LABEL[f.auditoria.prorata] : "") },
    { id: "precos", label: "Preços", kind: "number", value: (f) => tarifas.filter((t) => t.fornecedor_id === f.id && !t.vigencia_fim).length }, { id: "pend", label: "Pendências", kind: "number", value: (f) => pendencias.filter((p) => p.f.id === f.id).length },
  ], [tarifas, pendencias]);
  const colM = useMemo<TableColumn<Medicao>[]>(() => [
    { id: "fornecedor", label: "Fornecedor", value: (m) => nome(m.fornecedor_id) }, { id: "mes", label: "Competência", value: (m) => mesBR(m.competencia), ordem: (m) => m.competencia },
    { id: "periodo", label: "Período", value: (m) => `${formatDataBR(m.periodo_inicio)} a ${formatDataBR(m.periodo_fim)}`, ordem: (m) => m.periodo_inicio },
    { id: "nota", label: "Valor integral da NF", kind: "number", value: (m) => (m.valor_nota == null ? null : Number(m.valor_nota)) }, { id: "itens", label: "Soma dos itens", kind: "number", value: (m) => Number(m.valor_itens) },
    { id: "cobrados", label: "Itens cobrados", kind: "number", value: (m) => m.resumo.cobrados }, { id: "aconferir", label: "A conferir", kind: "number", value: (m) => m.resumo.a_conferir },
    { id: "vconferir", label: "Valor a conferir", kind: "number", value: (m) => m.resumo.valor_a_conferir }, { id: "naocob", label: "Ativos não cobrados", kind: "number", value: (m) => m.resumo.nao_cobrados },
    { id: "base", label: "Cadastro usado", value: (m) => (m.base_cadastro === "historico" ? "Do período" : "O de quando conferiu") },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [fornecedores]);

  if (q.error) return <p className="text-sm text-destructive">Não foi possível carregar a auditoria: {(q.error as Error).message}. Confira se as migrações do Financeiro foram aplicadas.</p>;
  if (q.isLoading) return <Loader2 className="h-5 w-5 animate-spin" />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="min-w-[260px] flex-1 text-sm text-muted-foreground">Confere a medição de cada fornecedor com os preços e o cadastro do GSystem. O que falta informar fica em Pendências e não trava as conferências que já são possíveis.</p>
        <Button variant="outline" onClick={() => setBase(true)}><FileSpreadsheet className="mr-1 h-4 w-4" />Importar base de custos</Button>
        <Button onClick={() => setConferir("novo")} disabled={!auditados.length}><Upload className="mr-1 h-4 w-4" />Conferir medição</Button>
      </div>
      <Tabs defaultValue="conclusoes">
        <TabsList><TabsTrigger value="conclusoes">Conclusões</TabsTrigger><TabsTrigger value="pendencias">Pendências{pendencias.length > 0 && <Badge variant="destructive" className="ml-1 h-5 px-1.5">{pendencias.length}</Badge>}</TabsTrigger><TabsTrigger value="conferencias">Conferências</TabsTrigger><TabsTrigger value="fornecedores">Fornecedores e preços</TabsTrigger></TabsList>
        <TabsContent value="conclusoes" className="mt-3"><Conclusoes /></TabsContent>
        <TabsContent value="pendencias" className="mt-3 space-y-2">
          <div className="flex justify-end"><Button size="sm" variant="outline" onClick={() => setNova(true)} disabled={!auditados.length}><Plus className="mr-1 h-4 w-4" />Nova pendência</Button></div>
          <Tabela chave="fin-auditoria-pendencias" colunas={colP} linhas={pendencias} ordemPor="fornecedor" vazio={auditados.length ? "Nenhuma pendência." : "Comece importando a base de custos."}
            acoes={(l) => l.manual ? <Button size="sm" variant="outline" onClick={() => setConcluir(l.manual!)}>Concluir</Button> : <><Button size="sm" variant="outline" onClick={() => (l.chave.startsWith("medicao-") ? setConferir(l.f) : setEditar(l.f))}>{l.chave.startsWith("medicao-") ? "Conferir" : "Informar"}</Button><Button size="sm" variant="ghost" onClick={() => dispensar(l)}>Não se aplica</Button></>} />
        </TabsContent>
        <TabsContent value="conferencias" className="mt-3">
          <Tabela chave="fin-auditoria-conferencias" colunas={colM} linhas={medicoes} ordemPor="fornecedor" vazio="Nenhuma medição conferida."
            celulas={{ nota: (m) => (m.valor_nota == null ? "—" : formatBRL(Number(m.valor_nota))), itens: (m) => <>{formatBRL(Number(m.valor_itens))}{!!m.resumo.diferenca_nota && Math.abs(m.resumo.diferenca_nota) > 0.01 && <div className="text-xs text-amber-700">nota difere em {formatBRL(m.resumo.diferenca_nota)}</div>}</>, vconferir: (m) => formatBRL(m.resumo.valor_a_conferir) }}
            acoes={(m) => <><Button size="sm" variant="outline" onClick={() => setAberta(m)}>Ver itens</Button><Button size="icon" variant="ghost" className="h-8 w-8" aria-label="Excluir conferência" onClick={() => excluirMedicao(m)}><Trash2 className="h-4 w-4" /></Button></>} />
        </TabsContent>
        <TabsContent value="fornecedores" className="mt-3">
          <Tabela chave="fin-auditoria-fornecedores" colunas={colF} linhas={auditados} ordemPor="nome" vazio="Comece importando a base de custos."
            acoes={(f) => <Button size="sm" variant="outline" onClick={() => setEditar(f)}><Pencil className="mr-1 h-3 w-3" />Editar</Button>} />
        </TabsContent>
      </Tabs>
      {editar && <EditarFornecedor f={fornecedores.find((x) => x.id === editar.id) ?? editar} tarifas={tarifas.filter((t) => t.fornecedor_id === editar.id)} onClose={() => setEditar(null)} onSalvo={atualizar} />}
      {nova && <NovaPendencia fornecedores={auditados} onClose={() => setNova(false)} onSalvo={() => { setNova(false); atualizar(); }} />}
      {concluir && <ConcluirPendencia p={concluir} fornecedor={nome(concluir.fornecedor_id)} onClose={() => setConcluir(null)} onSalvo={() => { setConcluir(null); atualizar(); }} />}
      {base && <ImportarBase onClose={() => setBase(false)} onSalvo={atualizar} />}
      {conferir && <ConferirMedicao fornecedores={auditados} inicial={conferir === "novo" ? null : conferir} onClose={() => setConferir(null)} onFeito={() => { setConferir(null); atualizar(); }} />}
      {aberta && <ItensDaMedicao m={aberta} nome={nome(aberta.fornecedor_id)} onClose={() => setAberta(null)} />}
    </div>
  );
}

const Falta = () => <Badge variant="outline" className="ml-1 border-amber-500 text-[10px] text-amber-700">pendente</Badge>;

function EditarFornecedor({ f, tarifas, onClose, onSalvo }: { f: FornecedorAuditado; tarifas: Tarifa[]; onClose: () => void; onSalvo: () => void }) {
  const [a, setA] = useState<ParametrosAuditoria>(f.auditoria);
  const [doc, setDoc] = useState(f.documento ?? "");
  const [venc, setVenc] = useState<number | null>(f.dia_vencimento);
  const [novo, setNovo] = useState({ servico: "", min: "", max: "", ini: "" });
  const [desde, setDesde] = useState("");
  const [busy, setBusy] = useState(false);
  const alvos = useQuery({
    queryKey: ["fin-auditoria-alvos", a.tipo], enabled: a.tipo === "plataforma" || a.tipo === "chip",
    queryFn: async () => [...new Set((await todas("fin_cadastro_historico", (x) => x.eq("tipo", a.tipo === "chip" ? "chip" : "equipamento").is("valido_ate", null).order("id"))).map((l) => l.alvo).filter(Boolean))].sort() as string[],
  });
  const set = <K extends keyof ParametrosAuditoria>(k: K, v: ParametrosAuditoria[K]) => setA((o) => ({ ...o, [k]: v }));
  const diaDe = (v: string) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 31 ? n : null; };
  const simNao = (rotulo: string, k: "ativacao_cobra" | "cancelamento_cobra" | "manda_itens") => (
    <div><Label>{rotulo}{a[k] === null && <Falta />}</Label>
      <Select value={a[k] === null ? "nd" : a[k] ? "s" : "n"} onValueChange={(v) => set(k, v === "nd" ? null : v === "s")}><SelectTrigger><SelectValue /></SelectTrigger>
        <SelectContent><SelectItem value="nd">Não sei ainda</SelectItem><SelectItem value="s">Sim</SelectItem><SelectItem value="n">Não</SelectItem></SelectContent></Select></div>);

  const salvar = async () => {
    setBusy(true);
    const { error } = await fin.from("fin_fornecedores").update({ auditoria: a, dia_vencimento: venc, documento: soDigitos(doc) || null }).eq("id", f.id);
    setBusy(false);
    if (error) { toast.error(/duplicate|unique/i.test(error.message) ? "Já existe outro fornecedor com este CNPJ." : error.message); return; }
    toast.success("Salvo."); onSalvo(); onClose();
  };
  const gravarPreco = async (acao: PromiseLike<{ error: any }>) => { const { error } = await acao; if (error) toast.error(error.message); else onSalvo(); return !error; };
  const incluir = async () => {
    const min = lerValor(novo.min), max = novo.max ? lerValor(novo.max) : min;
    if (!novo.servico.trim() || min === null || max === null || max < min) { toast.error("Informe o serviço e o valor (o valor final não pode ser menor que o inicial)."); return; }
    if (await gravarPreco(fin.from("fin_fornecedor_tarifas").insert({ fornecedor_id: f.id, servico: novo.servico.trim(), valor_min: min, valor_max: max, vigencia_inicio: novo.ini || null }))) setNovo({ servico: "", min: "", max: "", ini: "" });
  };
  const semVigencia = tarifas.filter((t) => !t.vigencia_inicio);
  const colT = useMemo<TableColumn<Tarifa & { id: string }>[]>(() => [
    { id: "servico", label: "Serviço", value: (t) => t.servico }, { id: "valor", label: "Valor", kind: "number", value: (t) => Number(t.valor_max) },
    { id: "ini", label: "Vale desde", kind: "date", value: (t) => t.vigencia_inicio, optionLabel: (k) => formatDataBR(k) }, { id: "fim", label: "Até", kind: "date", value: (t) => t.vigencia_fim, optionLabel: (k) => formatDataBR(k) },
    { id: "obs", label: "Observação", value: (t) => t.observacao ?? "", defaultHidden: true },
  ], []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader><DialogTitle>{f.nome}: como cobra</DialogTitle></DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div><Label>Tipo</Label><Select value={a.tipo ?? "outro"} onValueChange={(v) => setA((o) => ({ ...o, tipo: v as any, alvo: null }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="plataforma">Plataforma</SelectItem><SelectItem value="chip">Chip</SelectItem><SelectItem value="outro">Outro (só preço e vencimento)</SelectItem></SelectContent></Select></div>
          <div><Label>CNPJ{!soDigitos(doc) && <Falta />}</Label><Input value={doc} onChange={(e) => setDoc(e.target.value)} /></div>
          <div><Label>Dia do vencimento{!venc && <Falta />}</Label><Input type="number" min={1} max={31} value={venc ?? ""} onChange={(e) => setVenc(diaDe(e.target.value))} /></div>
          <div><Label>Ciclo: dia inicial{!a.ciclo_inicio && <Falta />}</Label><Input type="number" min={1} max={31} value={a.ciclo_inicio ?? ""} onChange={(e) => set("ciclo_inicio", diaDe(e.target.value))} /></div>
          <div><Label>Ciclo: dia final{!a.ciclo_fim && <Falta />}</Label><Input type="number" min={1} max={31} value={a.ciclo_fim ?? ""} onChange={(e) => set("ciclo_fim", diaDe(e.target.value))} /></div>
          {a.tipo !== "outro" && <>
            <div><Label>Nome no GSystem{!a.alvo && <Falta />}</Label><Select value={a.alvo ?? "nd"} onValueChange={(v) => set("alvo", v === "nd" ? null : v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="nd">Não sei ainda</SelectItem>{[...new Set([...(a.alvo ? [a.alvo] : []), ...(alvos.data ?? [])])].map((x) => <SelectItem key={x} value={x}>{x}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Identifica o item por{!a.identificador && <Falta />}</Label><Select value={a.identificador ?? "nd"} onValueChange={(v) => set("identificador", v === "nd" ? null : (v as any))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="nd">Não sei ainda</SelectItem>{Object.entries(IDENTIFICADOR_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
            <div className="sm:col-span-2"><Label>Pro-rata{!a.prorata && <Falta />}</Label><Select value={a.prorata ?? "nd"} onValueChange={(v) => set("prorata", v === "nd" ? null : (v as any))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="nd">Não sei ainda</SelectItem>{Object.entries(PRORATA_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select></div>
            {a.prorata !== "sem_prorata" && <>{simNao("Cobra o dia da ativação?", "ativacao_cobra")}{simNao("Cobra o dia do cancelamento?", "cancelamento_cobra")}</>}
            {simNao("Manda medição item a item?", "manda_itens")}
          </>}
        </div>
        {a.dispensados.length > 0 && <p className="text-xs text-muted-foreground">{a.dispensados.length} pendência(s) marcada(s) como "não se aplica". <button type="button" className="underline" onClick={() => set("dispensados", [])}>Voltar a mostrar</button> (vale depois de salvar).</p>}
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-end gap-2">
            <b className="mr-auto text-sm">Preços</b>
            {semVigencia.length > 0 && <><div><Label className="text-xs">{semVigencia.length} sem início de vigência</Label><Input type="date" className="h-8" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
              <Button size="sm" variant="outline" disabled={!desde} onClick={() => gravarPreco(fin.from("fin_fornecedor_tarifas").update({ vigencia_inicio: desde }).eq("fornecedor_id", f.id).is("vigencia_inicio", null))}>Aplicar a todos</Button></>}
          </div>
          <Tabela chave="fin-auditoria-precos" colunas={colT} linhas={tarifas as (Tarifa & { id: string })[]} ordemPor="servico" vazio="Nenhum preço cadastrado."
            celulas={{ valor: faixa, ini: (t) => (t.vigencia_inicio ? formatDataBR(t.vigencia_inicio) : <Falta />), fim: (t) => (t.vigencia_fim ? formatDataBR(t.vigencia_fim) : "em vigor") }}
            acoes={(t) => <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Excluir preço" onClick={() => confirm(`Excluir o preço de ${t.servico}?`) && gravarPreco(fin.from("fin_fornecedor_tarifas").delete().eq("id", t.id))}><Trash2 className="h-4 w-4" /></Button>} />
          <div className="grid items-end gap-2 sm:grid-cols-5">
            <div><Label className="text-xs">Serviço</Label><Input className="h-8" value={novo.servico} onChange={(e) => setNovo({ ...novo, servico: e.target.value })} /></div>
            <div><Label className="text-xs">Valor (R$)</Label><Input className="h-8" value={novo.min} onChange={(e) => setNovo({ ...novo, min: e.target.value })} /></div>
            <div><Label className="text-xs">Até (se for faixa)</Label><Input className="h-8" value={novo.max} onChange={(e) => setNovo({ ...novo, max: e.target.value })} /></div>
            <div><Label className="text-xs">Vale desde</Label><Input type="date" className="h-8" value={novo.ini} onChange={(e) => setNovo({ ...novo, ini: e.target.value })} /></div>
            <Button size="sm" variant="outline" onClick={incluir}><Plus className="mr-1 h-4 w-4" />Incluir preço</Button>
          </div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Fechar</Button><Button onClick={salvar} disabled={busy}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Salvar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportarBase({ onClose, onSalvo }: { onClose: () => void; onSalvo: () => void }) {
  const importar = useServerFn(importarBaseCustosFn);
  const [base, setBase] = useState<FornecedorBase[] | null>(null);
  const [desde, setDesde] = useState("");
  const [busy, setBusy] = useState(false);
  const ler = async (f?: File) => {
    if (!f) return;
    try { const b = lerBaseCustos(await lerPlanilha(f)); if (!b.length) throw new Error('Não achei a linha de títulos com "Empresa" na primeira coluna.'); setBase(b); } catch (e: any) { setBase(null); toast.error(e?.message ?? "Não consegui ler a planilha."); }
  };
  const gravar = async () => {
    setBusy(true);
    try { const r = await importar({ data: { base: base!, valeDesde: desde || null } }); toast.success(`${r.criados} fornecedor(es) novo(s), ${r.precosNovos} preço(s) novo(s) e ${r.precosAlterados} alterado(s).`); onSalvo(); onClose(); }
    catch (e: any) { toast.error(e?.message ?? "Falha ao importar."); onSalvo(); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader><DialogTitle>Importar base de custos</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <Input type="file" accept=".xlsx,.xls" onChange={(e) => ler(e.target.files?.[0])} />
          {base && <div className="max-h-64 divide-y overflow-y-auto rounded border">{base.map((b, i) => <div key={i} className="flex justify-between gap-2 px-2 py-1"><span><b>{b.nome}</b> <span className="text-xs text-muted-foreground">{b.tipo === "chip" ? "chip" : "plataforma"}</span></span><span className="text-xs text-muted-foreground">{b.tarifas.length} preço(s) · ciclo {b.ciclo_inicio && b.ciclo_fim ? `${b.ciclo_inicio} a ${b.ciclo_fim}` : "pendente"} · vencimento {b.dia_vencimento ?? "pendente"}</span></div>)}</div>}
          <div><Label>Os preços valem desde (opcional)</Label><Input type="date" className="w-48" value={desde} onChange={(e) => setDesde(e.target.value)} /><p className="mt-1 text-xs text-muted-foreground">Sem data, a vigência fica como pendência. Para trocar um preço que já existe, a data é obrigatória: o preço antigo continua valendo até a véspera.</p></div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={gravar} disabled={!base || busy}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Importar</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ConferirMedicao({ fornecedores, inicial, onClose, onFeito }: { fornecedores: FornecedorAuditado[]; inicial: FornecedorAuditado | null; onClose: () => void; onFeito: () => void }) {
  const enviar = useServerFn(conferirMedicaoFn);
  const [fid, setFid] = useState(inicial?.id ?? "");
  const [mes, setMes] = useState(mesAnterior());
  const [nota, setNota] = useState("");
  const [texto, setTexto] = useState("");
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [abas, setAbas] = useState<{ nome: string; matriz: unknown[][] }[]>([]);
  const [aba, setAba] = useState(0);
  const [mapa, setMapa] = useState<MapaColunas | null>(null);
  const [busy, setBusy] = useState(false);
  const f = fornecedores.find((x) => x.id === fid);
  const matriz = abas[aba]?.matriz;
  const lido = useMemo(() => (matriz ? (mapa ? lerItensMatriz(matriz, mapa) : null) : texto.trim() ? lerItensTexto(texto) : null), [matriz, mapa, texto]);
  const soma = (lido?.itens ?? []).reduce((s, i) => s + i.valor, 0);
  const valorNota = nota.trim() ? lerValor(nota) : null;
  const periodo = f && /^\d{4}-\d{2}$/.test(mes) ? periodoDaCompetencia(mes, f.auditoria.ciclo_inicio, f.auditoria.ciclo_fim) : null;
  const ler = async (file?: File) => {
    if (!file) return;
    try {
      const l = await lerPlanilha(file);
      const i = Math.max(0, l.findIndex((x) => sugerirColunas(x.matriz)));
      setAbas(l); setAba(i); setArquivo(file.name); setMapa(sugerirColunas(l[i]?.matriz ?? []) ?? { cabecalho: 0, identificador: 0, valor: 1, servico: null, dias: null });
    } catch { toast.error("Não consegui ler a planilha."); }
  };
  const conferir = async (substituir = false) => {
    if (nota.trim() && valorNota === null) { toast.error("Valor da nota inválido."); return; }
    setBusy(true);
    try {
      const r = await enviar({ data: { fornecedorId: fid, mes, itens: lido!.itens, valorNota, arquivo, substituir } });
      if (r.jaExiste) { if (confirm("Este mês já foi conferido. Substituir? As tratativas marcadas nos itens serão perdidas (ficam só no histórico).")) await conferir(true); return; }
      toast.success(`${r.resumo.cobrados} item(ns) conferido(s): ${r.resumo.a_conferir} a conferir.`); onFeito();
    } catch (e: any) { toast.error(e?.message ?? "Falha ao conferir."); } finally { setBusy(false); }
  };
  const cab = (matriz?.[mapa?.cabecalho ?? 0] ?? []) as unknown[];
  const coluna = (rotulo: string, k: "identificador" | "valor" | "servico" | "dias", opcional = false) => (
    <div><Label className="text-xs">{rotulo}</Label><Select value={String(mapa?.[k] ?? "nd")} onValueChange={(v) => setMapa((m) => ({ ...m!, [k]: v === "nd" ? null : Number(v) }))}><SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
      <SelectContent>{opcional && <SelectItem value="nd">Não tem</SelectItem>}{Array.from({ length: Math.max(cab.length, 2) }, (_, i) => <SelectItem key={i} value={String(i)}>{String(cab[i] ?? "").trim() || `Coluna ${i + 1}`}</SelectItem>)}</SelectContent></Select></div>);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader><DialogTitle>Conferir medição</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <div className="grid gap-2 sm:grid-cols-3">
            <div><Label>Fornecedor</Label><Select value={fid} onValueChange={setFid}><SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger><SelectContent>{fornecedores.map((x) => <SelectItem key={x.id} value={x.id}>{x.nome}</SelectItem>)}</SelectContent></Select></div>
            <div><Label>Competência</Label><Input type="month" value={mes} onChange={(e) => setMes(e.target.value)} /></div>
            <div><Label>Valor integral da NF (R$)</Label><Input value={nota} onChange={(e) => setNota(e.target.value)} placeholder="sem descontar impostos" /></div>
          </div>
          {periodo && <p className="text-xs text-muted-foreground">Período: {formatDataBR(periodo.de)} a {formatDataBR(periodo.ate)}{periodo.presumido ? " (mês cheio, porque o ciclo está pendente)" : ""}.</p>}
          {f && (!f.auditoria.alvo || !f.auditoria.identificador || f.auditoria.identificador === "placa") && <p className="flex items-center gap-1 text-xs text-amber-700"><AlertTriangle className="h-4 w-4 shrink-0" />{f.auditoria.identificador === "placa" ? "Medição por placa: confere repetidos e preços, ainda não o cadastro." : "Falta informar o nome no GSystem e como o item é identificado: confere só repetidos e preços."}</p>}
          <div><Label>Planilha da medição</Label><Input type="file" accept=".xlsx,.xls,.csv" onChange={(e) => ler(e.target.files?.[0])} /></div>
          {matriz && mapa ? <div className="grid gap-2 rounded border p-2 sm:grid-cols-3">
            {abas.length > 1 && <div><Label className="text-xs">Aba</Label><Select value={String(aba)} onValueChange={(v) => { setAba(Number(v)); setMapa(sugerirColunas(abas[Number(v)].matriz) ?? { cabecalho: 0, identificador: 0, valor: 1, servico: null, dias: null }); }}><SelectTrigger className="h-8"><SelectValue /></SelectTrigger><SelectContent>{abas.map((x, i) => <SelectItem key={i} value={String(i)}>{x.nome}</SelectItem>)}</SelectContent></Select></div>}
            <div><Label className="text-xs">Linha dos títulos</Label><Input className="h-8" type="number" min={1} value={mapa.cabecalho + 1} onChange={(e) => setMapa({ ...mapa, cabecalho: Math.max(0, (Number(e.target.value) || 1) - 1) })} /></div>
            {coluna("Número do item", "identificador")}{coluna("Valor cobrado", "valor")}{coluna("Serviço", "servico", true)}{coluna("Dias cobrados", "dias", true)}
          </div> : <div><Label>Ou cole o texto da fatura em PDF</Label><Textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Abra o PDF, selecione tudo, copie e cole aqui" /></div>}
          {lido && <div className="rounded bg-muted p-2">{lido.itens.length} item(ns) lido(s), somando <b>{formatBRL(soma)}</b>{lido.ignoradas > 0 && `; ${lido.ignoradas} linha(s) não lida(s)`}.
            {valorNota !== null && Math.abs(valorNota - soma) > 0.01 && <span className="text-amber-700"> A nota difere em {formatBRL(valorNota - soma)}: confira se faltou linha.</span>}
            {lido.itens[0] && <div className="text-xs text-muted-foreground">Primeiro item: {lido.itens[0].identificador} · {lido.itens[0].servico ?? "sem serviço"} · {formatBRL(lido.itens[0].valor)}</div>}</div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancelar</Button><Button onClick={() => conferir()} disabled={busy || !f || !periodo || !lido?.itens.length}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Conferir</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ItensDaMedicao({ m, nome, onClose }: { m: Medicao; nome: string; onClose: () => void }) {
  const qc = useQueryClient();
  const chave = ["fin-auditoria-itens", m.id];
  const q = useQuery({ queryKey: chave, queryFn: async () => (await todas("fin_fornecedor_medicao_itens", (x) => x.eq("medicao_id", m.id).order("id"))) as Item[] });
  const [soDiv, setSoDiv] = useState(true);
  const linhas = useMemo(() => (q.data ?? []).filter((i) => !soDiv || i.resultado !== "ok"), [q.data, soDiv]);
  const tratar = async (i: Item, tratativa: Item["tratativa"]) => {
    const { error } = await fin.from("fin_fornecedor_medicao_itens").update({ tratativa }).eq("id", i.id);
    if (error) toast.error(error.message); else qc.setQueryData(chave, (o: Item[] | undefined) => o?.map((x) => (x.id === i.id ? { ...x, tratativa } : x)));
  };
  const col = useMemo<TableColumn<Item>[]>(() => [
    { id: "ident", label: "Item", value: (i) => i.identificador }, { id: "servico", label: "Serviço", value: (i) => i.servico }, { id: "valor", label: "Valor", kind: "number", value: (i) => Number(i.valor) }, { id: "dias", label: "Dias", kind: "number", value: (i) => i.dias, defaultHidden: true },
    { id: "resultado", label: "Resultado", value: (i) => RESULTADO_LABEL[i.resultado] ?? i.resultado }, { id: "motivo", label: "Motivo", value: (i) => i.motivo }, { id: "cliente", label: "Cliente", value: (i) => i.cadastro?.cliente },
    { id: "modelo", label: "Modelo", value: (i) => i.cadastro?.modelo, defaultHidden: true }, { id: "status", label: "Status no GSystem", value: (i) => i.cadastro?.status?.replace(/_/g, " "), defaultHidden: true }, { id: "tratativa", label: "Tratativa", value: (i) => TRATATIVA[i.tratativa] },
  ], []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-6xl overflow-y-auto">
        <DialogHeader><DialogTitle>{nome}: medição de {mesBR(m.competencia)}</DialogTitle></DialogHeader>
        {m.base_cadastro === "atual" && <p className="flex items-center gap-1 text-sm text-amber-700"><AlertTriangle className="h-4 w-4 shrink-0" />O histórico do cadastro não cobre este período. A comparação usou a situação do dia da conferência: confirme a data de retirada antes de contestar.</p>}
        <div className="grid gap-2 sm:grid-cols-4">
          {([["Soma dos itens", formatBRL(Number(m.valor_itens))], ["Conferidos", String(m.resumo.conferido)], ["A conferir", `${m.resumo.a_conferir} · ${formatBRL(m.resumo.valor_a_conferir)}`], ["Ativos não cobrados", String(m.resumo.nao_cobrados)]] as const).map(([r, v]) => <Card key={r}><CardContent className="p-3"><div className="text-xs text-muted-foreground">{r}</div><div className="text-lg font-semibold">{v}</div></CardContent></Card>)}
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={soDiv} onChange={(e) => setSoDiv(e.target.checked)} />Só o que precisa de atenção</label>
        {q.error ? <p className="text-sm text-destructive">{(q.error as Error).message}</p> : q.isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Tabela chave="fin-auditoria-itens" colunas={col} linhas={linhas} ordemPor="cliente" vazio="Nenhum item." celulas={{
          valor: (i) => (i.resultado === "nao_cobrado" ? "—" : formatBRL(Number(i.valor))), resultado: (i) => <Badge variant={i.resultado === "ok" ? "secondary" : i.resultado === "nao_verificado" || i.resultado === "nao_cobrado" ? "outline" : "destructive"}>{RESULTADO_LABEL[i.resultado] ?? i.resultado}</Badge>,
          tratativa: (i) => <Select value={i.tratativa} onValueChange={(v) => tratar(i, v as Item["tratativa"])}><SelectTrigger className="h-8 w-[120px]"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(TRATATIVA).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>,
        }} />}
      </DialogContent>
    </Dialog>
  );
}
