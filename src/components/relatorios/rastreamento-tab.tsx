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
import { Activity, AlertTriangle, CheckCircle2, Download, Gauge, Loader2, MapPin, RefreshCw, Route, Satellite, Wrench, XCircle } from "lucide-react";
import { ReportKpiCard } from "./report-kpi-card";
import { exportToXLSX } from "./export-utils";
import { historicoPosicoes, relatorioComunicacaoFrota } from "@/lib/rastreio.functions";
import {
  dataHoraBR, faixaComunicacao, linkMapa, resumoTestes, serieEvolucao, textoAtraso, minutosDesde,
  FAIXA_LABEL, FAIXAS, NOME_PLATAFORMA, VEREDITO_LABEL, type FaixaComunicacao, type FotoDia, type Plataforma, type Veredito,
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

// ------------------------------------------------------------------ comunicação da frota

function ComunicacaoFrota() {
  const buscar = useServerFn(relatorioComunicacaoFrota);
  const [atualizar, setAtualizar] = useState(0);
  const { data, isFetching, error } = useQuery({
    queryKey: ["rastreio-frota", atualizar],
    queryFn: () => buscar({ data: { atualizar: atualizar > 0 } }),
    staleTime: 60_000,
  });
  const [plataforma, setPlataforma] = useState<string>(TODAS);
  const [faixa, setFaixa] = useState<string>(TODAS);
  const [texto, setTexto] = useState("");
  const [verUnidades, setVerUnidades] = useState(false);

  const agora = useMemo(() => new Date(data?.geradoEm ?? Date.now()), [data?.geradoEm]);
  const t = texto.trim().toLowerCase();
  const linhas = (data?.linhas ?? []).filter((l) =>
    (plataforma === TODAS || l.plataforma === plataforma) && (!t || l.cliente.toLowerCase().includes(t)) && (faixa === TODAS || l[faixa as FaixaComunicacao] > 0));
  const unidades = (data?.unidades ?? []).map((u) => ({ ...u, faixa: faixaComunicacao(u.ultimaComunicacao, agora) })).filter((u) =>
    (plataforma === TODAS || u.plataforma === plataforma) && (faixa === TODAS || u.faixa === faixa)
    && (!t || u.cliente.toLowerCase().includes(t) || u.placa.toLowerCase().includes(t) || u.equipamento.toLowerCase().includes(t)));
  const tot = data?.totais;

  const exportar = () => verUnidades
    ? exportToXLSX(unidades.map((u) => ({
      Plataforma: NOME_PLATAFORMA[u.plataforma as Plataforma], Cliente: u.cliente, Placa: u.placa, Equipamento: u.equipamento,
      "Última comunicação": dataHoraBR(u.ultimaComunicacao), Faixa: FAIXA_LABEL[u.faixa], Ignição: u.ignicao == null ? "" : u.ignicao ? "Ligada" : "Desligada", Endereço: u.endereco ?? "",
    })), "comunicacao-frota-unidades")
    : exportToXLSX(linhas.map((l) => ({
      Plataforma: NOME_PLATAFORMA[l.plataforma], Cliente: l.cliente, Total: l.total, "% comunicando (24 h)": l.percentualComunicando,
      ...Object.fromEntries(FAIXAS.map((f) => [FAIXA_LABEL[f], l[f]])),
    })), "comunicacao-frota-clientes");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label className="text-xs">Plataforma</Label>
          <Select value={plataforma} onValueChange={setPlataforma}>
            <SelectTrigger className="h-8 w-[140px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas</SelectItem>
              <SelectItem value="systemsat">Systemsat</SelectItem>
              <SelectItem value="yuv">YUV</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Situação</Label>
          <Select value={faixa} onValueChange={setFaixa}>
            <SelectTrigger className="h-8 w-[190px] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>Todas</SelectItem>
              {FAIXAS.map((f) => <SelectItem key={f} value={f}>{FAIXA_LABEL[f]}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Cliente, placa ou equipamento</Label>
          <Input className="h-8 w-[220px] text-xs" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </div>
        <Button size="sm" variant={verUnidades ? "default" : "outline"} className="h-8" onClick={() => setVerUnidades((v) => !v)}>{verUnidades ? "Ver por cliente" : "Ver unidades"}</Button>
        <Button size="sm" variant="outline" className="h-8" onClick={exportar}><Download className="h-3.5 w-3.5 mr-1" />Exportar .xlsx</Button>
        <Button size="sm" variant="outline" className="h-8 ml-auto" onClick={() => setAtualizar((n) => n + 1)} disabled={isFetching}>
          {isFetching ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5 mr-1" />}Atualizar das plataformas
        </Button>
      </div>
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {data && !data.configuradas.length && <p className="text-sm text-muted-foreground">Nenhuma plataforma configurada. Cadastre a Systemsat e a YUV em Configurações › Integrações.</p>}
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
        <Card>
          <CardContent className="p-0 max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Cliente</TableHead><TableHead>Plataforma</TableHead><TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">% comunicando</TableHead>
                {FAIXAS.map((f) => <TableHead key={f} className="text-right">{FAIXA_LABEL[f]}</TableHead>)}
              </TableRow></TableHeader>
              <TableBody>
                {linhas.slice(0, 500).map((l) => (
                  <TableRow key={`${l.plataforma}-${l.cliente}`}>
                    <TableCell className="text-xs">{l.cliente}</TableCell>
                    <TableCell className="text-xs">{NOME_PLATAFORMA[l.plataforma]}</TableCell>
                    <TableCell className="text-right text-xs">{l.total}</TableCell>
                    <TableCell className="text-right text-xs">{l.percentualComunicando}%</TableCell>
                    {FAIXAS.map((f) => <TableCell key={f} className={`text-right text-xs ${l[f] && f !== "ate_1h" && f !== "ate_24h" ? "font-semibold text-destructive" : ""}`}>{l[f] || ""}</TableCell>)}
                  </TableRow>
                ))}
                {!linhas.length && <TableRow><TableCell colSpan={10} className="text-center text-xs text-muted-foreground">Nada com esses filtros.</TableCell></TableRow>}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      {data && verUnidades && (
        <Card>
          <CardContent className="p-0 max-h-[60vh] overflow-auto">
            <Table>
              <TableHeader><TableRow>
                <TableHead>Placa</TableHead><TableHead>Cliente</TableHead><TableHead>Plataforma</TableHead><TableHead>Equipamento</TableHead>
                <TableHead>Última comunicação</TableHead><TableHead>Situação</TableHead><TableHead>Ignição</TableHead>
              </TableRow></TableHeader>
              <TableBody>
                {unidades.slice(0, 1000).map((u) => (
                  <TableRow key={`${u.plataforma}-${u.equipamento}-${u.placa}`}>
                    <TableCell className="text-xs font-mono">{u.placa}</TableCell>
                    <TableCell className="text-xs">{u.cliente}</TableCell>
                    <TableCell className="text-xs">{NOME_PLATAFORMA[u.plataforma as Plataforma]}</TableCell>
                    <TableCell className="text-xs font-mono">{u.equipamento}</TableCell>
                    <TableCell className="text-xs">{dataHoraBR(u.ultimaComunicacao)} <span className="text-muted-foreground">({textoAtraso(minutosDesde(u.ultimaComunicacao, agora))})</span></TableCell>
                    <TableCell className="text-xs">{FAIXA_LABEL[u.faixa]}</TableCell>
                    <TableCell className="text-xs">{u.ignicao == null ? "—" : u.ignicao ? "Ligada" : "Desligada"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {unidades.length > 1000 && <p className="p-2 text-xs text-muted-foreground">Mostrando 1000 de {unidades.length}; a exportação leva todas.</p>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ evolução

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
        Uma foto por dia e plataforma é guardada sempre que alguém consulta as plataformas (Reconnect, Comunicação da frota, teste do técnico).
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
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => exportToXLSX(serie.map((d) => ({ Dia: d.dia, "Unidades ativas": d.total, "Sem comunicar > 24 h": d.semComunicar, "Mais de 7 dias": d.mais7d, Recuperadas: d.recuperadas })), "evolucao-sem-comunicacao")}>
            <Download className="h-3.5 w-3.5 mr-1" />Exportar .xlsx
          </Button>
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ testes do técnico

const ORIGEM_LABEL: Record<string, string> = { finalizacao: "Finalização", robo: "Robô", manual: "Manual" };

function Testes({ dateFrom, dateTo }: { dateFrom: string; dateTo: string }) {
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["rastreio-testes", dateFrom, dateTo],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("rastreio_testes")
        .select("id, created_at, consulta, plataforma, placa, equipamento, cliente, veredito, origem, tecnico, texto, ultima_comunicacao")
        .gte("created_at", inicioDoDia(dateFrom)).lte("created_at", fimDoDia(dateTo))
        .order("created_at", { ascending: false }).limit(5000);
      if (error) throw new Error(error.message);
      return (data ?? []) as any[];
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
        <Button size="sm" variant="outline" className="h-8 ml-auto" onClick={() => exportToXLSX(lista.map((t) => ({
          Data: dataHoraBR(t.created_at), Origem: ORIGEM_LABEL[t.origem] ?? t.origem, Técnico: t.tecnico ?? "", Consulta: t.consulta, Placa: t.placa ?? "",
          Equipamento: t.equipamento ?? "", Cliente: t.cliente ?? "", Plataforma: t.plataforma ? NOME_PLATAFORMA[t.plataforma as Plataforma] : "",
          Resultado: VEREDITO_LABEL[t.veredito as Veredito] ?? t.veredito, "Última comunicação": dataHoraBR(t.ultima_comunicacao),
        })), "testes-do-tecnico")}><Download className="h-3.5 w-3.5 mr-1" />Exportar .xlsx</Button>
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
            <CardContent className="p-0">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Técnico</TableHead><TableHead className="text-right">Testes</TableHead><TableHead className="text-right">Comunicando</TableHead>
                  <TableHead className="text-right">Falharam</TableHead><TableHead className="text-right">% sucesso</TableHead><TableHead className="text-right">Pelo robô</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {r.linhas.map((l) => (
                    <TableRow key={l.tecnico}>
                      <TableCell className="text-xs">{l.tecnico}</TableCell>
                      <TableCell className="text-right text-xs">{l.total}</TableCell>
                      <TableCell className="text-right text-xs">{l.comunicando}</TableCell>
                      <TableCell className="text-right text-xs">{l.falhas}</TableCell>
                      <TableCell className="text-right text-xs">{l.taxa}%</TableCell>
                      <TableCell className="text-right text-xs">{l.robo}</TableCell>
                    </TableRow>
                  ))}
                  {!r.linhas.length && <TableRow><TableCell colSpan={6} className="text-center text-xs text-muted-foreground">Nenhum teste no período.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">Testes</CardTitle></CardHeader>
            <CardContent className="p-0 max-h-[50vh] overflow-auto">
              <Table>
                <TableHeader><TableRow>
                  <TableHead>Data</TableHead><TableHead>Origem</TableHead><TableHead>Técnico</TableHead><TableHead>Placa / IMEI</TableHead><TableHead>Resultado</TableHead><TableHead>Detalhe</TableHead>
                </TableRow></TableHeader>
                <TableBody>
                  {lista.slice(0, 500).map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="text-xs whitespace-nowrap">{dataHoraBR(t.created_at)}</TableCell>
                      <TableCell className="text-xs">{ORIGEM_LABEL[t.origem] ?? t.origem}</TableCell>
                      <TableCell className="text-xs">{t.tecnico ?? "—"}</TableCell>
                      <TableCell className="text-xs font-mono">{t.placa || t.consulta}</TableCell>
                      <TableCell className="text-xs"><Badge variant={t.veredito === "comunicando" ? "default" : "destructive"}>{VEREDITO_LABEL[t.veredito as Veredito] ?? t.veredito}</Badge></TableCell>
                      <TableCell className="text-xs text-muted-foreground max-w-[420px] truncate" title={t.texto ?? ""}>{t.texto}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ histórico de posições

const paraInput = (d: Date) => new Date(d.getTime() - 3 * 3600_000).toISOString().slice(0, 16); // horário de Brasília no datetime-local

function Historico() {
  const buscar = useServerFn(historicoPosicoes);
  const [consulta, setConsulta] = useState("");
  const [inicio, setInicio] = useState(() => `${todaySP()}T00:00`);
  const [fim, setFim] = useState(() => paraInput(new Date()));
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [res, setRes] = useState<Awaited<ReturnType<typeof historicoPosicoes>> | null>(null);

  const gerar = async () => {
    setCarregando(true); setErro(null); setRes(null);
    try { setRes(await buscar({ data: { consulta, inicio: `${inicio}:00-03:00`, fim: `${fim}:00-03:00` } })); }
    catch (e: any) { setErro(e?.message ?? "Não foi possível ler o histórico."); }
    finally { setCarregando(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1"><Label className="text-xs">Placa ou IMEI</Label><Input className="h-8 w-[160px] text-xs" value={consulta} onChange={(e) => setConsulta(e.target.value)} /></div>
        <div className="space-y-1"><Label className="text-xs">De</Label><Input type="datetime-local" className="h-8 text-xs" value={inicio} onChange={(e) => setInicio(e.target.value)} /></div>
        <div className="space-y-1"><Label className="text-xs">Até</Label><Input type="datetime-local" className="h-8 text-xs" value={fim} onChange={(e) => setFim(e.target.value)} /></div>
        <Button size="sm" className="h-8" onClick={gerar} disabled={carregando || consulta.trim().length < 3}>
          {carregando ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Route className="h-3.5 w-3.5 mr-1" />}Gerar
        </Button>
        {res && res.pontos.length > 0 && (
          <Button size="sm" variant="outline" className="h-8" onClick={() => exportToXLSX(res.pontos.map((p) => ({
            "Data/hora": dataHoraBR(p.quando), Latitude: p.lat, Longitude: p.lng, Ignição: p.ignicao == null ? "" : p.ignicao ? "Ligada" : "Desligada",
            Velocidade: p.velocidade ?? "", Endereço: p.endereco ?? "",
          })), `historico-${res.placa}`)}><Download className="h-3.5 w-3.5 mr-1" />Exportar .xlsx</Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">Até 7 dias por consulta. O histórico é lido na hora da plataforma onde a placa está.</p>
      {erro && <p className="text-sm text-destructive">{erro}</p>}
      {res && (
        <>
          <p className="text-sm"><b>{res.placa}</b> · {NOME_PLATAFORMA[res.plataforma]} · equip. {res.equipamento || "—"} · {res.cliente || "—"}</p>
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
              <Card>
                <CardContent className="p-0 max-h-[50vh] overflow-auto">
                  <Table>
                    <TableHeader><TableRow><TableHead>Data/hora</TableHead><TableHead>Ignição</TableHead><TableHead className="text-right">Velocidade</TableHead><TableHead>Endereço</TableHead><TableHead /></TableRow></TableHeader>
                    <TableBody>
                      {res.pontos.slice(0, 1000).map((p, i) => {
                        const mapa = linkMapa(p);
                        return (
                          <TableRow key={i}>
                            <TableCell className="text-xs whitespace-nowrap">{dataHoraBR(p.quando)}</TableCell>
                            <TableCell className="text-xs">{p.ignicao == null ? "—" : p.ignicao ? "Ligada" : "Desligada"}</TableCell>
                            <TableCell className="text-right text-xs">{p.velocidade ?? "—"}</TableCell>
                            <TableCell className="text-xs">{p.endereco ?? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`}</TableCell>
                            <TableCell className="text-xs">{mapa && <a href={mapa} target="_blank" rel="noreferrer" className="text-primary underline">mapa</a>}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
