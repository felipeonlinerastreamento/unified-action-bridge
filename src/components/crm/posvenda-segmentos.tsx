/**
 * CRM › Pós-venda: segmento das empresas.
 * - PreencherSegmentos (Carteira): busca pelo CNPJ e preenche SÓ o segmento das empresas sem segmento.
 * - EvolucaoSegmentos (Histórico): gráfico de quantas atualizações de segmento cada pessoa fez,
 *   ranking e lista, a partir de empresas_segmento_historico (migração 0152).
 * Regras em src/lib/segmento-cnae.ts.
 */
import { useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Loader2, Wand2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { preencherSegmentosCnpjFn, type ResultadoPreenchimento } from "@/lib/segmento-cnpj.functions";
import { diaSP, SEGMENTO_A_DEFINIR, serieSegmentoPorPessoa, type Agrupamento, type EventoSegmento } from "@/lib/segmento-cnae";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import type { TableColumn } from "@/lib/table-columns";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import { usePagination } from "@/components/data-table/use-pagination";
import { TablePagination } from "@/components/data-table/table-pagination";

const db = supabase as any;
const CORES = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#475569"];

// ------------------------------------------------------------------ Carteira: preencher pelo CNPJ
export function PreencherSegmentos() {
  const preencher = useServerFn(preencherSegmentosCnpjFn);
  const qc = useQueryClient();
  const [aberto, setAberto] = useState(false);
  const [rodando, setRodando] = useState(false);
  const [resultados, setResultados] = useState<ResultadoPreenchimento[]>([]);
  const [restantes, setRestantes] = useState<number | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const parar = useRef(false);
  const colunasRes = useMemo<TableColumn<ResultadoPreenchimento>[]>(() => [
    { id: "empresa", label: "Empresa", value: (r) => r.nome },
    { id: "segmento", label: "Segmento", value: (r) => r.segmento },
    { id: "motivo", label: "Atividade na Receita / motivo", value: (r) => r.erro ?? r.cnaeDescricao ?? "" },
  ], []);
  const tabelaRes = useTableColumns("crm-preencher-segmentos", colunasRes, resultados);
  const paginacaoRes = usePagination(tabelaRes.filteredRows, { storageKey: "crm-preencher-segmentos", resetKeys: [tabelaRes.filters] });
  const thRes = (id: string) => <ColumnFilterHeader column={colunasRes.find((c) => c.id === id)!} state={tabelaRes} />;

  const iniciar = async () => {
    setRodando(true);
    setAviso(null);
    parar.current = false;
    // As já gravadas deixam de estar sem segmento; as que deram erro voltam a ser tentadas ao Continuar.
    const tentadas = new Set<string>();
    try {
      for (let volta = 0; volta < 5000 && !parar.current; volta++) {
        const r = await preencher({ data: { pular: [...tentadas], limite: 6 } });
        r.resultados.forEach((x) => tentadas.add(x.id));
        setResultados((ant) => [...r.resultados, ...ant]);
        setRestantes(r.restantes);
        if (r.resultados.some((x) => /permissão/.test(x.erro ?? ""))) { setAviso("Seu usuário não pode alterar empresas."); break; }
        if (r.limitado) { setAviso("A consulta da Receita pediu uma pausa. Aguardando 1 minuto…"); await new Promise((ok) => setTimeout(ok, 60_000)); setAviso(null); continue; }
        if (r.restantes === 0 || r.resultados.length === 0) break;
      }
    } catch (e: any) {
      setAviso(e?.message ?? String(e));
    } finally {
      setRodando(false);
      qc.invalidateQueries({ queryKey: ["posvenda-carteira-extras"] });
      qc.invalidateQueries({ queryKey: ["segmento-historico"] });
    }
  };

  const preenchidas = resultados.filter((r) => r.segmento && r.segmento !== SEGMENTO_A_DEFINIR).length;
  const aDefinir = resultados.filter((r) => r.segmento === SEGMENTO_A_DEFINIR).length;
  const comErro = resultados.filter((r) => !r.segmento).length;

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setAberto(true)}>
        <Wand2 className="h-4 w-4 mr-1" /> Preencher segmentos pelo CNPJ
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => { if (!rodando) setAberto(v); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Preencher segmentos pelo CNPJ</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            Preenche <strong>só o campo Segmento</strong> das empresas que estão sem segmento: com CNPJ, pela atividade principal
            (CNAE) na Receita; sem CNPJ, CPF, CNPJ não encontrado ou atividade sem correspondência, fica <strong>"{SEGMENTO_A_DEFINIR}"</strong>.
            Quem já tem segmento não muda. Cada empresa fica registrada no Histórico com o seu nome.
          </p>
          <div className="flex flex-wrap gap-2 text-sm">
            <Badge variant="outline">Segmento encontrado: {preenchidas}</Badge>
            <Badge variant="outline">{SEGMENTO_A_DEFINIR}: {aDefinir}</Badge>
            {comErro > 0 && <Badge variant="outline" className="text-destructive">Não gravadas (tentar de novo): {comErro}</Badge>}
            {restantes !== null && <Badge variant="outline">Faltam: {restantes}</Badge>}
          </div>
          {aviso && <p className="text-sm text-amber-600">{aviso}</p>}
          <TableToolbar state={tabelaRes} fileName="preencher-segmentos" count={tabelaRes.filteredRows.length} semColunas />
          <div className="max-h-72 overflow-auto border rounded">
            <Table>
              <TableHeader><TableRow><TableHead>{thRes("empresa")}</TableHead><TableHead>{thRes("segmento")}</TableHead><TableHead>{thRes("motivo")}</TableHead></TableRow></TableHeader>
              <TableBody>
                {resultados.length === 0 && <TableRow><TableCell colSpan={3} className="text-center text-sm text-muted-foreground py-6">Clique em Iniciar.</TableCell></TableRow>}
                {resultados.length > 0 && tabelaRes.filteredRows.length === 0 && <TableRow><TableCell colSpan={3} className="text-center text-sm text-muted-foreground py-6">Nenhuma empresa com esses filtros.</TableCell></TableRow>}
                {paginacaoRes.linhas.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="text-xs font-medium">{r.nome}</TableCell>
                    <TableCell className="text-xs">{r.segmento ?? "—"}</TableCell>
                    <TableCell className={`text-xs ${r.erro ? "text-destructive" : "text-muted-foreground"}`}>{r.erro ?? r.cnaeDescricao ?? ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination state={paginacaoRes} />
          </div>
          <DialogFooter>
            {rodando
              ? <Button variant="outline" onClick={() => { parar.current = true; }}><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Parar</Button>
              : <Button variant="outline" onClick={() => setAberto(false)}>Fechar</Button>}
            <Button onClick={() => void iniciar()} disabled={rodando || restantes === 0}>{resultados.length ? "Continuar" : "Iniciar"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ Histórico: evolução por pessoa
type Periodo = "7" | "30" | "mes" | "90";

function intervalo(p: Periodo): { de: string; ate: string; agrupar: Agrupamento } {
  const ate = diaSP(new Date().toISOString());
  const menos = (n: number) => new Date(Date.parse(`${ate}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  if (p === "mes") return { de: `${ate.slice(0, 7)}-01`, ate, agrupar: "dia" };
  if (p === "7") return { de: menos(6), ate, agrupar: "dia" };
  if (p === "30") return { de: menos(29), ate, agrupar: "dia" };
  return { de: menos(89), ate, agrupar: "semana" };
}

const dataBR = (d: string) => (d.length === 10 ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : d);
const horaBR = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });

export function EvolucaoSegmentos() {
  const [periodo, setPeriodo] = useState<Periodo>("30");
  const [pessoa, setPessoa] = useState<string>("todas");
  const { de, ate, agrupar } = intervalo(periodo);

  const q = useQuery({
    queryKey: ["segmento-historico", de],
    queryFn: async () => {
      const desde = new Date(Date.parse(`${de}T00:00:00-03:00`)).toISOString();
      const out: EventoSegmento[] = [];
      for (let i = 0; i < 20_000; i += 1000) {
        const { data, error } = await db.from("empresas_segmento_historico").select("*").gte("created_at", desde).order("created_at", { ascending: false }).range(i, i + 999);
        if (error) throw new Error(/does not exist|schema cache/.test(error.message) ? "Falta aplicar a migração 0152 no banco." : error.message);
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      const ids = [...new Set(out.map((e) => e.alterado_por).filter(Boolean))] as string[];
      const nomes = new Map<string, string>();
      if (ids.length) {
        const { data } = await db.from("profiles").select("user_id, name").in("user_id", ids);
        for (const p of data || []) nomes.set(p.user_id, p.name || "Sem nome");
      }
      return { eventos: out, nomes };
    },
  });

  const serie = useMemo(() => (q.data ? serieSegmentoPorPessoa(q.data.eventos, q.data.nomes, de, ate, agrupar) : null), [q.data, de, ate, agrupar]);
  const nomeDe = (id: string | null) => (id ? q.data?.nomes.get(id) ?? "Usuário removido" : "Sistema / sem usuário");
  const lista = useMemo(
    () => (q.data?.eventos ?? []).filter((e) => {
      const d = diaSP(e.created_at);
      return d >= de && d <= ate && (pessoa === "todas" || nomeDe(e.alterado_por) === pessoa);
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [q.data, de, ate, pessoa],
  );
  const colunas = useMemo<TableColumn<EventoSegmento>[]>(() => [
    { id: "data", label: "Data", value: (e) => horaBR(e.created_at), kind: "date", range: (e) => diaSP(e.created_at) },
    { id: "quem", label: "Quem atualizou", value: (e) => nomeDe(e.alterado_por) },
    { id: "empresa", label: "Empresa", value: (e) => e.company_name },
    { id: "de", label: "De", value: (e) => e.segmento_anterior ?? "(vazio)" },
    { id: "para", label: "Para", value: (e) => e.segmento_novo ?? "(vazio)" },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [q.data]);
  const tabela = useTableColumns("crm-segmento-historico", colunas, lista);
  const paginacao = usePagination(tabela.filteredRows, { storageKey: "crm-segmento-historico", resetKeys: [tabela.filters, periodo, pessoa] });
  const th = (id: string) => <ColumnFilterHeader column={colunas.find((c) => c.id === id)!} state={tabela} />;
  const pessoasGrafico = serie ? (pessoa === "todas" ? serie.pessoas : serie.pessoas.filter((p) => p === pessoa)) : [];

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Atualizações de segmento por pessoa</CardTitle>
          <div className="flex flex-wrap gap-2">
            <Select value={periodo} onValueChange={(v) => setPeriodo(v as Periodo)}>
              <SelectTrigger className="h-8 w-[160px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Últimos 7 dias</SelectItem>
                <SelectItem value="30">Últimos 30 dias</SelectItem>
                <SelectItem value="mes">Mês atual</SelectItem>
                <SelectItem value="90">Últimos 90 dias (por semana)</SelectItem>
              </SelectContent>
            </Select>
            <Select value={pessoa} onValueChange={setPessoa}>
              <SelectTrigger className="h-8 w-[180px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas as pessoas</SelectItem>
                {(serie?.pessoas ?? []).map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {q.isLoading && <p className="text-sm text-muted-foreground"><Loader2 className="inline h-4 w-4 mr-1 animate-spin" />Carregando…</p>}
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {serie && serie.total === 0 && <p className="text-sm text-muted-foreground">Nenhuma atualização de segmento no período. O registro começa a contar a partir desta versão.</p>}
        {serie && serie.total > 0 && (
          <>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={serie.linhas}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="periodo" tickFormatter={dataBR} tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip labelFormatter={(l) => (agrupar === "semana" ? `Semana de ${dataBR(String(l))}` : dataBR(String(l)))} />
                  <Legend />
                  {pessoasGrafico.map((p, i) => <Bar key={p} dataKey={p} stackId="a" fill={CORES[serie.pessoas.indexOf(p) % CORES.length] ?? CORES[i % CORES.length]} />)}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-2">
              {serie.ranking.map((r) => (
                <Badge key={r.pessoa} variant="outline" className="text-xs cursor-pointer" onClick={() => setPessoa(pessoa === r.pessoa ? "todas" : r.pessoa)}>
                  {r.pessoa}: {r.total} atualização(ões) · {r.empresas} empresa(s)
                </Badge>
              ))}
            </div>
            <TableToolbar state={tabela} fileName="historico-segmentos" count={tabela.filteredRows.length} semColunas />
            <div className="max-h-80 overflow-auto border rounded">
              <Table>
                <TableHeader><TableRow><TableHead>{th("data")}</TableHead><TableHead>{th("quem")}</TableHead><TableHead>{th("empresa")}</TableHead><TableHead>{th("de")}</TableHead><TableHead>{th("para")}</TableHead></TableRow></TableHeader>
                <TableBody>
                  {tabela.filteredRows.length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-sm text-muted-foreground py-6">Nenhuma atualização com esses filtros.</TableCell></TableRow>}
                  {paginacao.linhas.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell className="text-xs whitespace-nowrap">{horaBR(e.created_at)}</TableCell>
                      <TableCell className="text-xs">{nomeDe(e.alterado_por)}</TableCell>
                      <TableCell className="text-xs font-medium">{e.company_name ?? "—"}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{e.segmento_anterior ?? "(vazio)"}</TableCell>
                      <TableCell className="text-xs">{e.segmento_novo ?? "(vazio)"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <TablePagination state={paginacao} />
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
