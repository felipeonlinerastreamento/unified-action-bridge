import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { LineChart, Line, XAxis, YAxis, CartesianGrid } from "recharts";
import { Activity, AlertTriangle, CheckCircle2, Gauge, Loader2, MapPin, RefreshCw, Route, Satellite, Wrench, XCircle } from "lucide-react";
import { ReportKpiCard } from "./report-kpi-card";
import { useTableColumns } from "@/components/data-table/use-table-columns";
import { ColumnFilterHeader } from "@/components/data-table/column-filter-header";
import { TableToolbar } from "@/components/data-table/table-toolbar";
import type { TableColumn } from "@/lib/table-columns";
import { historicoPosicoes, relatorioComunicacaoFrota } from "@/lib/rastreio.functions";
import {
  dataHoraBR, faixaComunicacao, linkMapa, resumoTestes, serieEvolucao, textoAtraso, minutosDesde,
  FAIXA_LABEL, FAIXAS, NOME_PLATAFORMA, VEREDITO_LABEL, type FaixaComunicacao, type FotoDia, type Plataforma, type PontoHistorico, type Veredito,
} from "@/lib/rastreio";
import { todaySP } from "@/lib/reconnect";

/** Relatórios › Rastreamento: comunicação da frota, evolução, testes do técnico e histórico de posições (Systemsat/YUV). */
export function RastreamentoTab({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  return (
    <Tabs defaultValue="frota" className="space-y-4">
      <TabsList>
        <TabsTrigger value="frota" className="gap-1 text-xs"><Satellite className="h-3.5 w-3.5" /> Comunicação da frota</TabsTrigger>
        <TabsTrigger value="evolucao" className="gap-1 text-xs"><Activity className="h-3.5 w-3.5" /> Evolução sem comunicação</TabsTrigger>
        <TabsTrigger value="testes" className="gap-1 text-xs"><Wrench className="h-3.5 w-3.5" /> Testes do técnico</TabsTrigger>
        <TabsTrigger value="historico" className="gap-1 text-xs"><Route className="h-3.5 w-3.5" /> Histórico de posições</TabsTrigger>
      </TabsList>
      <TabsContent value="frota"><ComunicacaoFrota /></TabsContent>
      <TabsContent value="evolucao"><Evolucao dateFrom={dateFrom} dateTo={dateTo} /></TabsContent>
      <TabsContent value="testes"><Testes dateFrom={dateFrom} dateTo={dateTo} /></TabsContent>
      <TabsContent value="historico"><Historico /></TabsContent>
    </Tabs>
  );
}

const TODAS = "__todas__";
const inicioDoDia = (d: string) => new Date(`${d}T00:00:00-03:00`).toISOString();
const fimDoDia = (d: string) => new Date(`${d}T23:59:59-03:00`).toISOString();


const diaIso = (iso: string | null | undefined) => (iso ? todaySP(new Date(iso)) : null);
const diaBR = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(k) ? k.split("-").reverse().join("/") : k);
const simNao = (v: boolean | null | undefined) => (v == null ? "" : v ? "Ligada" : "Desligada");

/** Tabela padrão: filtro em todas as colunas, escolha de colunas e exportação .xlsx. */
function TabelaFiltrada<T>({ chave, colunas, linhas, arquivo, celula, vazio, max = 1000 }: {
  chave: string; colunas: TableColumn<T>[]; linhas: T[]; arquivo: string;
  celula?: (c: TableColumn<T>, l: T) => React.ReactNode; vazio: string; max?: number;
}) {
  const tabela = useTableColumns(chave, colunas, linhas);
  const mostrar = tabela.filteredRows.slice(0, max);
  return (
    <div className="space-y-2">
      <TableToolbar state={tabela} fileName={arquivo} count={tabela.filteredRows.length} />
      <div className="max-h-[60vh] overflow-auto rounded border">
        <Table>
          <TableHeader><TableRow>
            {tabela.visibleColumns.map((c) => <TableHead key={c.id} className="text-xs whitespace-nowrap"><ColumnFilterHeader column={c} state={tabela} /></TableHead>)}
          </TableRow></TableHeader>
          <TableBody>
            {mostrar.map((l, i) => (
              <TableRow key={i}>
                {tabela.visibleColumns.map((c) => <TableCell key={c.id} className="text-xs p-1.5">{celula?.(c, l) ?? String(c.value(l) ?? "")}</TableCell>)}
              </TableRow>
            ))}
            {!mostrar.length && <TableRow><TableCell colSpan={tabela.visibleColumns.length} className="text-center text-xs text-muted-foreground py-4">{vazio}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>
      {tabela.filteredRows.length > max && <p className="text-xs text-muted-foreground">Mostrando {max} de {tabela.filteredRows.length}; a exportação leva todas.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ comunicação da frota

type Frota = Awaited<ReturnType<typeof relatorioComunicacaoFrota>>;
type LinhaCliente = Frota["linhas"][number];
type Unidade = Frota["unidades"][number] & { faixa: FaixaComunicacao };

const COLUNAS_CLIENTE: TableColumn<LinhaCliente>[] = [
  { id: "cliente", label: "Cliente", value: (l) => l.cliente },
  { id: "plataforma", label: "Plataforma", value: (l) => NOME_PLATAFORMA[l.plataforma] },
  { id: "total", label: "Total", value: (l) => l.total, kind: "number" },
  { id: "pct", label: "% comunicando", value: (l) => l.percentualComunicando, kind: "number" },
  ...FAIXAS.map((f): TableColumn<LinhaCliente> => ({ id: f, label: FAIXA_LABEL[f], value: (l) => l[f], kind: "number" })),
];

function colunasUnidade(agora: Date): TableColumn<Unidade>[] {
  return [
    { id: "placa", label: "Placa", value: (u) => u.placa },
    { id: "cliente", label: "Cliente", value: (u) => u.cliente },
    { id: "plataforma", label: "Plataforma", value: (u) => NOME_PLATAFORMA[u.plataforma as Plataforma] },
    { id: "equipamento", label: "Equipamento", value: (u) => u.equipamento },
    { id: "ultima", label: "Última comunicação", value: (u) => diaIso(u.ultimaComunicacao), kind: "date", optionLabel: diaBR },
    { id: "atraso", label: "Há quanto tempo", value: (u) => textoAtraso(minutosDesde(u.ultimaComunicacao, agora)) },
    { id: "faixa", label: "Situação", value: (u) => FAIXA_LABEL[u.faixa] },
    { id: "ignicao", label: "Ignição", value: (u) => simNao(u.ignicao) },
    { id: "endereco", label: "Endereço", value: (u) => u.endereco ?? "", defaultHidden: true },
  ];
}

function ComunicacaoFrota() {
  const buscar = useServerFn(relatorioComunicacaoFrota);
  const [atualizar, setAtualizar] = useState(0);
  const { data, isFetching, error } = useQuery({
    queryKey: ["rastreio-frota", atualizar],
    queryFn: () => buscar({ data: { atualizar: atualizar > 0 } }),
    staleTime: 60_000,
  });
  const [verUnidades, setVerUnidades] = useState(false);
  const agora = useMemo(() => new Date(data?.geradoEm ?? Date.now()), [data?.geradoEm]);
  const unidades = useMemo<Unidade[]>(() => (data?.unidades ?? []).map((u) => ({ ...u, faixa: faixaComunicacao(u.ultimaComunicacao, agora) })), [data, agora]);
  const colunas = useMemo(() => colunasUnidade(agora), [agora]);
  const tot = data?.totais;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={verUnidades ? "default" : "outline"} className="h-8" onClick={() => setVerUnidades((v) => !v)}>{verUnidades ? "Ver por cliente" : "Ver unidades"}</Button>
        <Button size="sm" variant="outline" className="h-8 ml-auto" onClick={() => setAtualizar((n) => n + 1)} disabled={isFetching}>
          {isFetching ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}Atualizar das plataformas
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {data && !data.configuradas.length && <p className="text-sm text-muted-foreground">Nenhuma plataforma configurada. Cadastre os acessos da Systemsat e da YUV em Configurações › Integrações (os mesmos do teste de instalação).</p>}
      {data?.erros.map((e) => <p key={e.plataforma} className="text-sm text-amber-700">{NOME_PLATAFORMA[e.plataforma]}: {e.erro}</p>)}
      {isFetching && !data && <Loader2 className="h-5 w-5 animate-spin" />}
      {tot && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-6">
          <ReportKpiCard title="Unidades ativas" value={tot.total} icon={Satellite} subtitle={data ? `consultado ${dataHoraBR(data.geradoEm)}` : undefined} />
          <ReportKpiCard title="Comunicando (24 h)" value={tot.ate_1h + tot.ate_24h} icon={CheckCircle2} subtitle={tot.total ? `${Math.round(((tot.ate_1h + tot.ate_24h) / tot.total) * 100)}%` : undefined} />
          <ReportKpiCard title="1 a 3 dias" value={tot.de_1_3d} icon={AlertTriangle} />
          <ReportKpiCard title="3 a 7 dias" value={tot.de_3_7d} icon={AlertTriangle} />
          <ReportKpiCard title="Mais de 7 dias" value={tot.mais_7d} icon={XCircle} />
          <ReportKpiCard title="Nunca comunicou" value={tot.nunca} icon={XCircle} />
        </div>
      )}
      {data && !verUnidades && (
        <TabelaFiltrada chave="rastreio-frota-clientes" colunas={COLUNAS_CLIENTE} linhas={data.linhas} arquivo="comunicacao-frota-clientes" vazio="Nenhuma unidade."
          celula={(c, l) => (c.id === "pct" ? `${l.percentualComunicando}%` : undefined)} />
      )}
      {data && verUnidades && (
        <TabelaFiltrada chave="rastreio-frota-unidades" colunas={colunas} linhas={unidades} arquivo="comunicacao-frota-unidades" vazio="Nenhuma unidade."
          celula={(c, u) => (c.id === "ultima" ? dataHoraBR(u.ultimaComunicacao) : undefined)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ evolução

type DiaEvolucao = ReturnType<typeof serieEvolucao>[number];
const COLUNAS_EVOLUCAO: TableColumn<DiaEvolucao>[] = [
  { id: "dia", label: "Dia", value: (d) => d.dia, kind: "date", optionLabel: diaBR },
  { id: "total", label: "Unidades ativas", value: (d) => d.total, kind: "number" },
  { id: "semComunicar", label: "Sem comunicar > 24 h", value: (d) => d.semComunicar, kind: "number" },
  { id: "mais7d", label: "Mais de 7 dias", value: (d) => d.mais7d, kind: "number" },
  { id: "recuperadas", label: "Recuperadas", value: (d) => d.recuperadas, kind: "number" },
];

function Evolucao({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ["rastreio-evolucao", dateFrom, dateTo],
    queryFn: async () => {
      const [{ data: fotos, error }, { data: recs }] = await Promise.all([
        (supabase as any).from("rastreio_fotos").select("*").gte("dia", dateFrom).lte("dia", dateTo).order("dia"),
        (supabase as any).from("rc_recovered_vehicles").select("recovered_at").gte("recovered_at", inicioDoDia(dateFrom)).lte("recovered_at", fimDoDia(dateTo)).limit(20000),
      ]);
      if (error) throw new Error(error.message);
      return serieEvolucao((fotos ?? []) as FotoDia[], (recs ?? []) as { recovered_at: string }[], (iso) => todaySP(new Date(iso)));
    },
  });
  const serie = (data ?? []).map((d) => ({ ...d, diaBR: d.dia.split("-").reverse().slice(0, 2).join("/") }));
  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Uma foto por dia e plataforma é guardada sempre que alguém consulta a frota inteira (Reconnect › Buscar da YUV/Systemsat ou Comunicação da frota).
        Recuperadas = placas que saíram do Reconnect na primeira importação do dia.
      </p>
      {isLoading && <Loader2 className="h-5 w-5 animate-spin" />}
      {!isLoading && !serie.length && <p className="text-sm text-muted-foreground">Ainda não há fotos no período.</p>}
      {serie.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Placas sem comunicar (mais de 24 h) por dia</CardTitle></CardHeader>
          <CardContent>
            <ChartContainer config={{ semComunicar: { label: "Sem comunicar > 24 h", color: "hsl(var(--chart-1))" }, mais7d: { label: "Mais de 7 dias", color: "hsl(var(--chart-2))" }, recuperadas: { label: "Recuperadas", color: "hsl(var(--chart-3))" } }} className="h-[300px] w-full">
              <LineChart data={serie}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="diaBR" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 10 }} />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Line dataKey="semComunicar" stroke="var(--color-semComunicar)" strokeWidth={2} dot={false} />
                <Line dataKey="mais7d" stroke="var(--color-mais7d)" strokeWidth={2} dot={false} />
                <Line dataKey="recuperadas" stroke="var(--color-recuperadas)" strokeWidth={2} dot={false} />
              </LineChart>
            </ChartContainer>
          </CardContent>
        </Card>
      )}
      {serie.length > 0 && (
        <TabelaFiltrada chave="rastreio-evolucao" colunas={COLUNAS_EVOLUCAO} linhas={serie} arquivo="evolucao-sem-comunicacao" vazio="Sem dados."
          celula={(c, d) => (c.id === "dia" ? diaBR(d.dia) : undefined)} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ testes do técnico

const ORIGEM_LABEL: Record<string, string> = { finalizacao: "Finalização", robo: "Robô", manual: "Manual" };

type LinhaTecnico = ReturnType<typeof resumoTestes>["linhas"][number];
const COLUNAS_TECNICO: TableColumn<LinhaTecnico>[] = [
  { id: "tecnico", label: "Técnico", value: (l) => l.tecnico },
  { id: "total", label: "Testes", value: (l) => l.total, kind: "number" },
  { id: "comunicando", label: "Comunicando", value: (l) => l.comunicando, kind: "number" },
  { id: "falhas", label: "Falharam", value: (l) => l.falhas, kind: "number" },
  { id: "taxa", label: "% sucesso", value: (l) => l.taxa, kind: "number" },
  { id: "robo", label: "Pelo robô", value: (l) => l.robo, kind: "number" },
];

type TesteLinha = { id: string; created_at: string; consulta: string; plataforma: string | null; placa: string | null; equipamento: string | null; cliente: string | null; veredito: string; origem: string; tecnico: string | null; texto: string | null; ultima_comunicacao: string | null };
const COLUNAS_TESTE: TableColumn<TesteLinha>[] = [
  { id: "data", label: "Data", value: (t) => diaIso(t.created_at), kind: "date", optionLabel: diaBR },
  { id: "origem", label: "Origem", value: (t) => ORIGEM_LABEL[t.origem] ?? t.origem },
  { id: "tecnico", label: "Técnico", value: (t) => t.tecnico ?? "" },
  { id: "placa", label: "Placa / ID", value: (t) => t.placa || t.consulta },
  { id: "equipamento", label: "Equipamento", value: (t) => t.equipamento ?? "", defaultHidden: true },
  { id: "plataforma", label: "Plataforma", value: (t) => (t.plataforma ? NOME_PLATAFORMA[t.plataforma as Plataforma] : "") },
  { id: "resultado", label: "Resultado", value: (t) => VEREDITO_LABEL[t.veredito as Veredito] ?? t.veredito },
  { id: "ultima", label: "Última comunicação", value: (t) => diaIso(t.ultima_comunicacao), kind: "date", optionLabel: diaBR, defaultHidden: true },
  { id: "texto", label: "Detalhe", value: (t) => t.texto ?? "" },
];

function Testes({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["rastreio-testes", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("rastreio_testes")
        .select("id, created_at, consulta, plataforma, placa, equipamento, cliente, veredito, origem, tecnico, texto, ultima_comunicacao")
        .gte("created_at", inicioDoDia(dateFrom)).lte("created_at", fimDoDia(dateTo))
        .order("created_at", { ascending: false }).limit(5000);
      if (error) throw new Error(error.message);
      return (data ?? []) as TesteLinha[];
    },
  });
  const [origem, setOrigem] = useState(TODAS);
  const lista = data.filter((t) => origem === TODAS || t.origem === origem);
  const r = resumoTestes(lista);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Origem</Label>
          <Select value={origem} onValueChange={setOrigem}>
            <SelectTrigger className="h-8 w-[160px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas</SelectItem>
              <SelectItem value="finalizacao">Finalização (equipe)</SelectItem>
              <SelectItem value="robo">Robô</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <ReportKpiCard title="Testes" value={r.total} icon={Wrench} subtitle={`${dateFrom} a ${dateTo}`} />
            <ReportKpiCard title="Comunicando" value={r.comunicando} icon={CheckCircle2} subtitle={`${r.taxa}%`} />
            <ReportKpiCard title="Falharam" value={r.falhas} icon={XCircle} />
            <ReportKpiCard title="Pelo robô" value={lista.filter((t) => t.origem === "robo").length} icon={Gauge} />
          </div>
          <Card>
            <CardHeader><CardTitle className="text-sm">Por técnico</CardTitle></CardHeader>
            <CardContent>
              <TabelaFiltrada chave="rastreio-testes-tecnico" colunas={COLUNAS_TECNICO} linhas={r.linhas} arquivo="testes-por-tecnico" vazio="Nenhum teste no período."
                celula={(c, l) => (c.id === "taxa" ? `${l.taxa}%` : undefined)} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Testes</CardTitle></CardHeader>
            <CardContent>
              <TabelaFiltrada chave="rastreio-testes-lista" colunas={COLUNAS_TESTE} linhas={lista} arquivo="testes-do-tecnico" vazio="Nenhum teste no período." max={500}
                celula={(c, t) => c.id === "data" ? dataHoraBR(t.created_at)
                  : c.id === "resultado" ? <Badge variant={t.veredito === "comunicando" ? "default" : "destructive"}>{VEREDITO_LABEL[t.veredito as Veredito] ?? t.veredito}</Badge>
                  : c.id === "texto" ? <span className="block max-w-[420px] truncate text-muted-foreground" title={t.texto ?? ""}>{t.texto}</span>
                  : undefined} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ histórico de posições

const COLUNAS_PONTO: TableColumn<PontoHistorico>[] = [
  { id: "quando", label: "Data/hora", value: (p) => diaIso(p.quando), kind: "date", optionLabel: diaBR },
  { id: "ignicao", label: "Ignição", value: (p) => simNao(p.ignicao) },
  { id: "velocidade", label: "Velocidade", value: (p) => p.velocidade, kind: "number" },
  { id: "endereco", label: "Endereço", value: (p) => p.endereco ?? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` },
  { id: "lat", label: "Latitude", value: (p) => p.lat, kind: "number", defaultHidden: true },
  { id: "lng", label: "Longitude", value: (p) => p.lng, kind: "number", defaultHidden: true },
  { id: "mapa", label: "Mapa", value: (p) => linkMapa(p), data: false },
];

const paraInput = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 16); // horário de Brasília no datetime-local

function Historico() {
  const buscar = useServerFn(historicoPosicoes);
  const [placa, setPlaca] = useState("");
  const [inicio, setInicio] = useState(() => `${todaySP()}T00:00`);
  const [fim, setFim] = useState(() => paraInput(new Date()));
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [res, setRes] = useState<Awaited<ReturnType<typeof historicoPosicoes>> | null>(null);

  const gerar = async () => {
    setCarregando(true); setErro(null); setRes(null);
    try { setRes(await buscar({ data: { placa, inicio: `${inicio}:00-03:00`, fim: `${fim}:00-03:00` } })); }
    catch (e: any) { setErro(e?.message ?? "Não foi possível ler o histórico."); }
    finally { setCarregando(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1"><Label className="text-xs">Placa</Label><Input className="h-8 w-[140px] text-xs" value={placa} onChange={(e) => setPlaca(e.target.value)} /></div>
        <div className="space-y-1"><Label className="text-xs">De</Label><Input type="datetime-local" className="h-8 text-xs" value={inicio} onChange={(e) => setInicio(e.target.value)} /></div>
        <div className="space-y-1"><Label className="text-xs">Até</Label><Input type="datetime-local" className="h-8 text-xs" value={fim} onChange={(e) => setFim(e.target.value)} /></div>
        <Button size="sm" className="h-8" onClick={gerar} disabled={carregando || placa.trim().length < 6}>
          {carregando ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Route className="h-3.5 w-3.5 mr-1" />}Gerar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Até 7 dias por consulta, lido na hora da Systemsat (a API da YUV usada hoje não tem histórico de posições).</p>
      {erro && <p className="text-sm text-destructive">{erro}</p>}
      {res && (
        <>
          <p className="text-sm"><b>{res.placa}</b> · Systemsat</p>
          {!res.pontos.length && <p className="text-sm text-muted-foreground">Nenhuma posição no período{res.brutos ? ` (${res.brutos} registro(s) vieram sem data ou coordenada reconhecida)` : ""}.</p>}
          {res.pontos.length > 0 && (
            <>
              <div className="grid gap-3 grid-cols-2 lg:grid-cols-5">
                <ReportKpiCard title="Posições" value={res.resumo.pontos} icon={MapPin} />
                <ReportKpiCard title="Distância" value={`${res.resumo.km.toLocaleString("pt-BR")} km`} icon={Route} subtitle="aproximada, entre posições" />
                <ReportKpiCard title="Ignição ligada" value={`${res.resumo.horasIgnicao.toLocaleString("pt-BR")} h`} icon={Gauge} />
                <ReportKpiCard title="Velocidade máxima" value={`${res.resumo.velocidadeMaxima} km/h`} icon={Activity} />
                <ReportKpiCard title="Paradas" value={res.resumo.paradas} icon={AlertTriangle} subtitle="ignição desligada" />
              </div>
              <TabelaFiltrada chave="rastreio-historico" colunas={COLUNAS_PONTO} linhas={res.pontos} arquivo={`historico-${res.placa}`} vazio="Nenhuma posição."
                celula={(c, p) => {
                  if (c.id === "quando") return dataHoraBR(p.quando);
                  if (c.id === "mapa") { const m = linkMapa(p); return m ? <a href={m} target="_blank" rel="noreferrer" className="text-primary underline">mapa</a> : null; }
                  return undefined;
                }} />
            </>
          )}
        </>
      )}
    </div>
  );
}
