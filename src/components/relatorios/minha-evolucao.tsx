import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { CartesianGrid, Line, LineChart, XAxis, YAxis, Tooltip } from "recharts";
import { AlertTriangle, Wrench, ArrowDownRight, ArrowUpRight, Lightbulb, Minus, Printer, ThumbsUp, TrendingDown, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { InfoTip } from "@/components/ui/info-tip";
import { formatDuration } from "@/lib/operator-metrics";
import { METRICAS, formatarValor, periodoAnterior, sugestoesEvolucao, tendenciaPeriodo, type MetricaId, type Tendencia, type ValoresOperador } from "@/lib/operator-scorecard";
import type { PorCategoria, PorHora, Semana } from "./operator-scorecard-views";
import { TIPOS_CONTRIBUICAO, contarContribuicoes, sugestoesContribuicoes, type Contribuicao } from "@/lib/contribuicoes-operador";

type Valores = ValoresOperador["valores"];

/** Métricas que entram no "melhorando ou piorando" (as de foto do momento ficam de fora). */
const NA_TENDENCIA: MetricaId[] = ["resolvidos", "tma", "tmpr", "inicio", "csat", "reabertura", "porHora", "mensagens", "ociosidade", "oportunidades", "posvenda", "horas"];

const COR = {
  melhorando: "text-green-600",
  piorando: "text-destructive",
  estavel: "text-muted-foreground",
  sem_dados: "text-muted-foreground",
} as const;

function Selo({ t }: { t: Tendencia }) {
  if (t.situacao === "sem_dados") return <span className="text-[11px] text-muted-foreground">Sem dado para comparar</span>;
  const pct = t.variacao != null ? ` ${t.variacao > 0 ? "+" : ""}${(t.variacao * 100).toFixed(0)}%` : "";
  const Icone = t.situacao === "melhorando" ? ArrowUpRight : t.situacao === "piorando" ? ArrowDownRight : Minus;
  const texto = t.situacao === "melhorando" ? "Melhorando" : t.situacao === "piorando" ? "Piorando" : "Estável";
  return <span className={`inline-flex items-center gap-1 text-[11px] font-medium ${COR[t.situacao]}`}><Icone className="h-3.5 w-3.5" />{texto}{pct}</span>;
}

function nomeAnterior(de: string, ate: string) {
  const dias = Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 86_400_000) + 1;
  return dias === 1 ? "ontem" : `os ${dias} dias anteriores`;
}

const fmtRotulo = (k: string) => k.split("-").reverse().slice(0, 2).join("/");

export function MinhaEvolucao({ operadorId, valores, anterior, carregandoAnterior, detalhe, dateFrom, dateTo, podeImprimir = false }: {
  operadorId: string;
  valores: Valores | null;
  anterior: Valores | null;
  carregandoAnterior: boolean;
  detalhe: { semanas: Semana[]; dias: Semana[]; categorias: PorCategoria[]; horas: PorHora[] };
  dateFrom: string;
  dateTo: string;
  /** Imprimir / salvar PDF só para gestor. */
  podeImprimir?: boolean;
}) {
  const hoje = dateFrom === dateTo;
  const ref = nomeAnterior(dateFrom, dateTo);
  const dias = Math.round((Date.parse(`${dateTo}T12:00:00Z`) - Date.parse(`${dateFrom}T12:00:00Z`)) / 86_400_000) + 1;
  const serie = dias <= 31 ? detalhe.dias : detalhe.semanas;
  const metricas = METRICAS.filter((m) => NA_TENDENCIA.includes(m.id));
  const tendencias = metricas.map((m) => ({ m, t: tendenciaPeriodo(valores?.[m.id], anterior?.[m.id], m.sentido) }));
  const melhorando = tendencias.filter((x) => x.t.situacao === "melhorando");
  const piorando = tendencias.filter((x) => x.t.situacao === "piorando");
  const ant = periodoAnterior(dateFrom, dateTo);
  // Ajustes no robô, no cadastro de clientes e no assistente de IA (migração 0138).
  const { data: contribuicoes = [], isLoading: carregandoContrib } = useQuery({
    queryKey: ["minhas-contribuicoes", operadorId, ant.de, dateTo],
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("contribuicoes_operador")
        .select("tipo, acao, descricao, dia, criado_em").eq("user_id", operadorId)
        .gte("dia", ant.de).lte("dia", dateTo).order("criado_em", { ascending: false }).limit(2000);
      if (error) return [] as Contribuicao[];
      return (data ?? []) as Contribuicao[];
    },
  });
  const contribAtual = contarContribuicoes(contribuicoes, dateFrom, dateTo);
  const contribAnterior = contarContribuicoes(contribuicoes, ant.de, ant.ate);
  const ordem = { foco: 0, atencao: 1, manter: 2 } as const;
  const sugestoes = [...sugestoesEvolucao(valores, anterior), ...(carregandoContrib ? [] : sugestoesContribuicoes(contribAtual, contribAnterior))]
    .sort((a, b) => ordem[a.tipo] - ordem[b.tipo]);
  const recentes = contribuicoes.filter((c) => c.dia >= dateFrom && c.dia <= dateTo).slice(0, 8);

  if (!valores) {
    return <p className="text-sm text-muted-foreground">Ainda não há atendimentos seus {hoje ? "hoje" : "no período"} para montar o desempenho.</p>;
  }

  const resumo = carregandoAnterior
    ? "Comparando com o período anterior…"
    : !anterior
      ? `Sem atendimentos seus em ${ref} para comparar.`
      : melhorando.length > piorando.length
        ? `No geral, você está melhorando em relação a ${ref}.`
        : piorando.length > melhorando.length
          ? `No geral, alguns números pioraram em relação a ${ref}. Veja as sugestões abaixo.`
          : `No geral, você está estável em relação a ${ref}.`;
  const IconeResumo = melhorando.length > piorando.length ? TrendingUp : piorando.length > melhorando.length ? TrendingDown : Minus;
  const corResumo = melhorando.length > piorando.length ? "text-green-600" : piorando.length > melhorando.length ? "text-destructive" : "text-muted-foreground";

  const graficos: { chave: "resolvidos" | "tma" | "tmpr" | "csat"; titulo: string; valor: (s: Semana) => number | null; id: MetricaId }[] = [
    { chave: "resolvidos", titulo: "Finalizados", valor: (s) => s.resolvidos, id: "resolvidos" },
    { chave: "tma", titulo: "Tempo médio de atendimento (h)", valor: (s) => (s.tmaMs != null ? +(s.tmaMs / 3_600_000).toFixed(1) : null), id: "tma" },
    { chave: "tmpr", titulo: "Primeira resposta (min)", valor: (s) => (s.tmprMs != null ? +(s.tmprMs / 60_000).toFixed(1) : null), id: "tmpr" },
    { chave: "csat", titulo: "Satisfação (CSAT)", valor: (s) => (s.csat != null ? +s.csat.toFixed(2) : null), id: "csat" },
  ];
  const cfg: ChartConfig = { v: { label: "Valor", color: "hsl(var(--chart-1))" } };

  return (
    <div className="space-y-4 print:space-y-2">
      <Card>
        <CardContent className="pt-4 flex flex-wrap items-center gap-4">
          <IconeResumo className={`h-8 w-8 ${corResumo}`} />
          <div className="flex-1 min-w-[240px]">
            <div className="font-semibold">{resumo}</div>
            <div className="text-xs text-muted-foreground">
              Comparação só com você mesmo: {hoje ? "hoje" : "este período"} × {ref}. {!carregandoAnterior && anterior ? `${melhorando.length} melhoraram, ${piorando.length} pioraram.` : ""}
            </div>
          </div>
          {podeImprimir && <Button variant="outline" size="sm" className="print:hidden" onClick={() => window.print()}><Printer className="h-4 w-4 mr-1" />Imprimir / salvar PDF</Button>}
        </CardContent>
      </Card>

      <div className="grid gap-3 grid-cols-2 md:grid-cols-4 lg:grid-cols-6">
        {tendencias.map(({ m, t }) => (
          <Card key={m.id}>
            <CardContent className="p-3 space-y-1">
              <div className="flex items-start justify-between gap-1 text-[11px] text-muted-foreground leading-tight"><span>{m.rotulo}</span><InfoTip titulo={m.rotulo}>{m.legenda}</InfoTip></div>
              <div className="text-lg font-semibold">{formatarValor(valores[m.id], m.formato)}</div>
              <div className="text-[11px] text-muted-foreground">{hoje ? "Ontem" : "Antes"}: {carregandoAnterior ? "…" : formatarValor(anterior?.[m.id], m.formato)}</div>
              {!carregandoAnterior && m.sentido !== "neutra" && <Selo t={t} />}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Wrench className="h-4 w-4" />Suas contribuições para melhorar o atendimento<InfoTip titulo="Suas contribuições">Ajustes que você faz e que deixam o atendimento melhor para todos: no robô de atendimento, no cadastro dos clientes e no assistente de IA. Comparados com {hoje ? "ontem" : "o período anterior"}.</InfoTip></CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 md:grid-cols-3">
            {TIPOS_CONTRIBUICAO.map((t) => {
              const tend = tendenciaPeriodo(contribAtual[t.id], contribAnterior[t.id], "maior");
              return (
                <div key={t.id} className="rounded-md border p-3 space-y-1">
                  <div className="flex items-start justify-between gap-1 text-[11px] text-muted-foreground leading-tight"><span>{t.rotulo}</span><InfoTip titulo={t.rotulo}>{t.legenda}</InfoTip></div>
                  <div className="text-lg font-semibold">{carregandoContrib ? "…" : contribAtual[t.id]}</div>
                  <div className="text-[11px] text-muted-foreground">{hoje ? "Ontem" : "Antes"}: {carregandoContrib ? "…" : contribAnterior[t.id]}</div>
                  {!carregandoContrib && (contribAtual[t.id] > 0 || contribAnterior[t.id] > 0) && <Selo t={tend} />}
                </div>
              );
            })}
          </div>
          {recentes.length > 0 && (
            <div className="space-y-1">
              <div className="text-xs font-medium text-muted-foreground">Últimas</div>
              {recentes.map((c, i) => (
                <div key={i} className="flex justify-between gap-2 text-xs border-b py-1">
                  <span><b>{c.acao}</b>{c.descricao ? ` · ${c.descricao.slice(0, 80)}` : ""}</span>
                  <span className="text-muted-foreground whitespace-nowrap">{new Date(c.criado_em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2"><Lightbulb className="h-4 w-4 text-amber-600" />Sugestões para sua evolução<InfoTip titulo="Sugestões para sua evolução">Primeiro o que piorou em relação ao período anterior, depois o que passou de um limite de qualidade (ex.: primeira resposta acima de 5 minutos) ou ficou sem nenhuma contribuição (robô, cadastro de clientes, assistente de IA) e, por fim, o que melhorou, para manter. Nada aqui compara você com outras pessoas.</InfoTip></CardTitle></CardHeader>
        <CardContent className="text-sm space-y-2">
          {carregandoAnterior ? <p className="text-xs text-muted-foreground">Preparando as sugestões…</p>
            : sugestoes.length === 0 ? <p className="text-xs text-muted-foreground">Nada a ajustar por enquanto: seus números estão estáveis e dentro dos limites. Continue assim.</p>
            : sugestoes.map((x) => (
              <div key={x.id} className="flex items-start gap-2">
                {x.tipo === "foco" ? <TrendingDown className="h-4 w-4 mt-0.5 shrink-0 text-destructive" /> : x.tipo === "atencao" ? <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" /> : <ThumbsUp className="h-4 w-4 mt-0.5 shrink-0 text-green-600" />}
                <div><b>{x.titulo}</b> <span className="text-muted-foreground">{x.texto}</span></div>
              </div>
            ))}
        </CardContent>
      </Card>

      {!hoje && (
        <div className="grid gap-4 md:grid-cols-2">
          {graficos.map((g) => {
            const dados = serie.map((s) => ({ x: fmtRotulo(s.semana), v: g.valor(s) }));
            const def = METRICAS.find((m) => m.id === g.id)!;
            const t = tendencias.find((x) => x.m.id === g.id)?.t;
            return (
              <Card key={g.chave}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm flex items-center justify-between gap-2">
                    <span>{g.titulo} — {dias <= 31 ? "por dia" : "por semana"}</span>
                    {t && !carregandoAnterior && <Selo t={t} />}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {dados.some((d) => d.v != null) ? (
                    <ChartContainer config={cfg} className="h-[200px] w-full">
                      <LineChart data={dados}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="x" fontSize={11} />
                        <YAxis fontSize={11} />
                        <Tooltip formatter={(v: any) => [v, def.rotulo]} />
                        <Line type="monotone" dataKey="v" name={def.rotulo} stroke="hsl(var(--chart-1))" strokeWidth={2} dot connectNulls />
                      </LineChart>
                    </ChartContainer>
                  ) : <p className="text-xs text-muted-foreground">Sem dados no período.</p>}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-sm">Por categoria de chamado</CardTitle></CardHeader>
        <CardContent className="text-sm">
          {detalhe.categorias.length ? (
            <div className="space-y-1">
              {detalhe.categorias.map((c) => (
                <div key={c.categoria} className="flex justify-between gap-2 text-xs border-b py-1">
                  <span>{c.categoria}</span>
                  <span className="text-muted-foreground">{c.qtd} finalizados · TMA {c.tmaMs != null ? formatDuration(c.tmaMs) : "—"}</span>
                </div>
              ))}
            </div>
          ) : <p className="text-xs text-muted-foreground">Sem chamados finalizados no período.</p>}
        </CardContent>
      </Card>
    </div>
  );
}
