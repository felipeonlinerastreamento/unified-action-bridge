/**
 * CRM › Pós-venda › Histórico: gráfico dos valores das oportunidades geradas para os clientes da carteira,
 * por semana (mensal e ativação em barras separadas). Lido na hora pelo servidor (oportunidadesPorSemanaFn),
 * então cada oportunidade nova entra sozinha; regras em src/lib/posvenda-oportunidades-semana.ts.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Loader2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatBRL } from "@/lib/finance";
import { oportunidadesPorSemanaFn } from "@/lib/posvenda.functions";
import { rotuloSemana, type LinhaSemana } from "@/lib/posvenda-oportunidades-semana";

export const CHAVE_OPORTUNIDADES_SEMANA = "posvenda-oportunidades-semana";

const curto = (v: number) =>
  v >= 1000 ? `R$ ${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : `R$ ${v.toLocaleString("pt-BR", { maximumFractionDigits: 0 })}`;

function Dica({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const l = payload[0].payload as LinhaSemana;
  const fim = new Date(Date.parse(`${l.semana}T12:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
  return (
    <div className="rounded border bg-background p-2 text-xs shadow-sm space-y-0.5">
      <div className="font-medium">Semana de {rotuloSemana(l.semana)} a {rotuloSemana(fim)}</div>
      <div>{l.quantidade} oportunidade(s){l.ganhas ? ` · ${l.ganhas} ganha(s)` : ""}</div>
      <div>Mensal: {formatBRL(l.mensal)}/mês</div>
      <div>Ativação: {formatBRL(l.ativacao)}</div>
    </div>
  );
}

export function OportunidadesPorSemana() {
  const ler = useServerFn(oportunidadesPorSemanaFn);
  const [semanas, setSemanas] = useState("12");
  const q = useQuery({
    queryKey: [CHAVE_OPORTUNIDADES_SEMANA, semanas],
    queryFn: () => ler({ data: { semanas: Number(semanas) } }),
  });
  const linhas = q.data?.linhas ?? [];
  const atual = linhas[linhas.length - 1];
  const total = linhas.reduce(
    (s, l) => ({ quantidade: s.quantidade + l.quantidade, mensal: s.mensal + l.mensal, ativacao: s.ativacao + l.ativacao }),
    { quantidade: 0, mensal: 0, ativacao: 0 },
  );
  const dados = linhas.map((l) => ({ ...l, rotulo: rotuloSemana(l.semana) }));

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm">Oportunidades geradas por semana</CardTitle>
          <Select value={semanas} onValueChange={setSemanas}>
            <SelectTrigger className="h-8 w-[170px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="4">Últimas 4 semanas</SelectItem>
              <SelectItem value="12">Últimas 12 semanas</SelectItem>
              <SelectItem value="26">Últimas 26 semanas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isLoading && <p className="text-sm text-muted-foreground"><Loader2 className="inline h-4 w-4 mr-1 animate-spin" />Carregando…</p>}
        {q.error && <p className="text-sm text-destructive">{(q.error as Error).message}</p>}
        {q.data && (
          <>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-sm">
              <div className="rounded border p-2">
                <div className="text-xs text-muted-foreground">Esta semana</div>
                <div className="font-semibold">{formatBRL(atual?.mensal ?? 0)}/mês</div>
                <div className="text-xs text-muted-foreground">{atual?.quantidade ?? 0} oportunidade(s) · ativação {formatBRL(atual?.ativacao ?? 0)}</div>
              </div>
              <div className="rounded border p-2">
                <div className="text-xs text-muted-foreground">No período</div>
                <div className="font-semibold">{formatBRL(total.mensal)}/mês</div>
                <div className="text-xs text-muted-foreground">{total.quantidade} oportunidade(s) · ativação {formatBRL(total.ativacao)}</div>
              </div>
            </div>
            {total.quantidade === 0
              ? <p className="text-sm text-muted-foreground">Nenhuma oportunidade gerada para os clientes da carteira no período.</p>
              : (
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dados}>
                      <CartesianGrid strokeDasharray="3 3" />
                      <XAxis dataKey="rotulo" fontSize={11} />
                      <YAxis fontSize={11} tickFormatter={curto} width={80} />
                      <Tooltip content={<Dica />} />
                      <Legend />
                      <Bar dataKey="mensal" name="Mensal (R$/mês)" fill="#2563eb" />
                      <Bar dataKey="ativacao" name="Ativação (R$)" fill="#16a34a" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            <p className="text-xs text-muted-foreground">
              Oportunidades do funil ligadas aos clientes da carteira, pela semana em que foram criadas (segunda a domingo).
              Oportunidades antigas sem itens contam o valor esperado como mensal.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
