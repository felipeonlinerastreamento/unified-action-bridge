// Estoque › Resumo: "Liberados hoje" — o que o Laboratório liberou no dia, por operador, com horário:
// itens liberados para chamados (Atendimentos › Liberação de Equipamento) e equipamentos que passaram
// para Disponível na Disponibilidade Física. Dá para navegar para outros dias.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Loader2, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  eventosDeChamado, liberadosPorOperador, limitesDiaSP, somarDias, totaisLiberados,
  type EventoLiberacao, type LiberacaoChamado,
} from "@/lib/disponibilidade";

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

/** Equipamentos que passaram para Disponível no dia (Disponibilidade Física). */
async function liberadosNoEstoque(de: string, ate: string): Promise<EventoLiberacao[]> {
  const { data, error } = await (supabase as any)
    .from("estoque_disponibilidade_eventos")
    .select("serie, created_at, user_nome, estoque_disponibilidade(modelo)")
    .eq("para", "disponivel")
    .gte("created_at", de)
    .lt("created_at", ate)
    .order("created_at")
    .limit(2000);
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => ({
    serie: r.serie, created_at: r.created_at, user_nome: r.user_nome,
    modelo: r.estoque_disponibilidade?.modelo ?? null, tipo: "estoque" as const,
  }));
}

/** Itens liberados para chamados no dia, com quem liberou, protocolo e séries reservadas. */
async function liberadosParaChamados(de: string, ate: string): Promise<EventoLiberacao[]> {
  const { data, error } = await (supabase as any)
    .from("ticket_liberacao_items")
    .select("id, item_name, quantity, liberado_at, liberado_by, service_tickets(protocol_number)")
    .eq("status", "liberado")
    .gte("liberado_at", de)
    .lt("liberado_at", ate)
    .order("liberado_at")
    .limit(2000);
  if (error) throw error;
  const rows = (data ?? []) as any[];
  if (!rows.length) return [];
  const usuarios = [...new Set(rows.map((r) => r.liberado_by).filter(Boolean))];
  const [{ data: perfis }, { data: reservados }] = await Promise.all([
    usuarios.length
      ? (supabase as any).from("profiles").select("user_id, name").in("user_id", usuarios)
      : Promise.resolve({ data: [] }),
    (supabase as any).from("estoque_disponibilidade").select("serie, liberacao_item_id").in("liberacao_item_id", rows.map((r) => r.id)),
  ]);
  const nome = new Map<string, string>(((perfis ?? []) as any[]).map((p) => [p.user_id, p.name]));
  const series = new Map<string, string[]>();
  for (const r of (reservados ?? []) as any[]) series.set(r.liberacao_item_id, [...(series.get(r.liberacao_item_id) ?? []), r.serie]);
  const itens: LiberacaoChamado[] = rows.map((r) => ({
    id: r.id,
    item_name: r.item_name,
    quantity: r.quantity,
    liberado_at: r.liberado_at,
    liberado_por: nome.get(r.liberado_by) ?? null,
    protocolo: r.service_tickets?.protocol_number ?? null,
    series: series.get(r.id) ?? [],
  }));
  return eventosDeChamado(itens);
}

export function LiberadosDoDia() {
  // null = acompanhar o dia de hoje (vira sozinho à meia-noite com a tela aberta).
  const [diaEscolhido, setDiaEscolhido] = useState<string | null>(null);
  const hoje = hojeSP();
  const dia = diaEscolhido && diaEscolhido < hoje ? diaEscolhido : hoje;
  const irPara = (d: string) => setDiaEscolhido(d >= hoje ? null : d);
  const { data = [], isLoading, error } = useQuery({
    // Fica sob "estoque-disponibilidade" para atualizar junto quando alguém libera ou reserva.
    queryKey: ["estoque-disponibilidade", "liberados-dia", dia],
    queryFn: async (): Promise<EventoLiberacao[]> => {
      const { de, ate } = limitesDiaSP(dia);
      const [estoque, chamados] = await Promise.all([liberadosNoEstoque(de, ate), liberadosParaChamados(de, ate)]);
      return [...chamados, ...estoque];
    },
    // Reserva: a tela já recarrega ao liberar/reservar aqui e ao voltar para a aba.
    refetchInterval: 5 * 60_000,
  });
  const grupos = liberadosPorOperador(data);
  const totais = totaisLiberados(data);
  const titulo = dia === hoje ? "Liberados hoje" : `Liberados em ${dia.split("-").reverse().join("/")}`;
  return (
    <Card className="mb-4">
      <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
        <div>
          <CardTitle className="text-base flex items-center gap-2"><PackageCheck className="h-4 w-4" /> {titulo} <span className="text-sm font-normal text-muted-foreground">({totais.total})</span></CardTitle>
          <p className="text-xs text-muted-foreground mt-0.5">{totais.chamados} para chamados · {totais.estoque} disponíveis no estoque</p>
        </div>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Dia anterior" onClick={() => irPara(somarDias(dia, -1))}><ChevronLeft className="h-4 w-4" /></Button>
          <Input type="date" value={dia} max={hoje} onChange={(e) => e.target.value && irPara(e.target.value)} className="h-8 w-40" />
          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Próximo dia" disabled={dia >= hoje} onClick={() => irPara(somarDias(dia, 1))}><ChevronRight className="h-4 w-4" /></Button>
          {dia !== hoje && <Button size="sm" variant="ghost" className="h-8" onClick={() => setDiaEscolhido(null)}>Hoje</Button>}
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? <Loader2 className="h-4 w-4 animate-spin" />
          : error ? <p className="text-sm text-destructive">Não consegui carregar: {String((error as any)?.message ?? error)}</p>
          : grupos.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum equipamento liberado neste dia.</p>
          : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {grupos.map((g) => (
                <div key={g.operador} className="rounded-md border p-3">
                  <p className="font-medium text-sm mb-1">{g.operador} <span className="text-muted-foreground font-normal">· {totaisLiberados(g.itens).total}</span></p>
                  <ul className="space-y-0.5 max-h-56 overflow-y-auto">
                    {g.itens.map((i) => (
                      <li key={`${i.tipo}-${i.protocolo ?? ""}-${i.serie}-${i.created_at}`} className="flex justify-between gap-2 text-xs">
                        {i.tipo === "chamado" ? (
                          <span>
                            {i.protocolo ? <span className="font-mono">#{i.protocolo}</span> : "Chamado"} · {i.quantidade ?? 1}x {i.modelo ?? "Item"}
                            {i.serie ? <span className="font-mono text-muted-foreground"> · {i.serie}</span> : null}
                          </span>
                        ) : (
                          <span><span className="font-mono">{i.serie}</span>{i.modelo ? ` · ${i.modelo}` : ""} <span className="text-muted-foreground">· estoque</span></span>
                        )}
                        <span className="text-muted-foreground">{hora(i.created_at)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
      </CardContent>
    </Card>
  );
}
