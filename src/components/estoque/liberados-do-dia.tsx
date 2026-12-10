// Estoque › Resumo: "Liberados hoje" — equipamentos que o Laboratório passou para Disponível no dia,
// por operador, com horário. Dá para navegar para outros dias.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Loader2, PackageCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { liberadosPorOperador, limitesDiaSP, somarDias, type EventoLiberacao } from "@/lib/disponibilidade";

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const hora = (iso: string) => new Date(iso).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

export function LiberadosDoDia() {
  const [dia, setDia] = useState(hojeSP());
  const hoje = hojeSP();
  const { data = [], isLoading, error } = useQuery({
    queryKey: ["estoque-liberados-dia", dia],
    queryFn: async (): Promise<EventoLiberacao[]> => {
      const { de, ate } = limitesDiaSP(dia);
      const { data, error } = await (supabase as any)
        .from("estoque_disponibilidade_eventos")
        .select("serie, created_at, user_nome, estoque_disponibilidade(modelo)")
        .eq("para", "disponivel")
        .gte("created_at", de)
        .lt("created_at", ate)
        .order("created_at")
        .limit(2000);
      if (error) throw error;
      return ((data ?? []) as any[]).map((r) => ({ serie: r.serie, created_at: r.created_at, user_nome: r.user_nome, modelo: r.estoque_disponibilidade?.modelo ?? null }));
    },
  });
  const grupos = liberadosPorOperador(data);
  const titulo = dia === hoje ? "Liberados hoje" : `Liberados em ${dia.split("-").reverse().join("/")}`;
  return (
    <Card className="mb-4">
      <CardHeader className="pb-2 flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base flex items-center gap-2"><PackageCheck className="h-4 w-4" /> {titulo} <span className="text-sm font-normal text-muted-foreground">({data.length})</span></CardTitle>
        <div className="flex items-center gap-1">
          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Dia anterior" onClick={() => setDia(somarDias(dia, -1))}><ChevronLeft className="h-4 w-4" /></Button>
          <Input type="date" value={dia} max={hoje} onChange={(e) => e.target.value && setDia(e.target.value)} className="h-8 w-40" />
          <Button size="icon" variant="outline" className="h-8 w-8" aria-label="Próximo dia" disabled={dia >= hoje} onClick={() => setDia(somarDias(dia, 1))}><ChevronRight className="h-4 w-4" /></Button>
          {dia !== hoje && <Button size="sm" variant="ghost" className="h-8" onClick={() => setDia(hoje)}>Hoje</Button>}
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
                  <p className="font-medium text-sm mb-1">{g.operador} <span className="text-muted-foreground font-normal">· {g.itens.length}</span></p>
                  <ul className="space-y-0.5 max-h-56 overflow-y-auto">
                    {g.itens.map((i) => (
                      <li key={`${i.serie}-${i.created_at}`} className="flex justify-between gap-2 text-xs">
                        <span><span className="font-mono">{i.serie}</span>{i.modelo ? ` · ${i.modelo}` : ""}</span>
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
