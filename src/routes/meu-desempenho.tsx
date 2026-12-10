import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gauge, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { AppLayout } from "@/components/app-layout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OperatorPerformanceTab } from "@/components/relatorios/operator-performance-tab";
import { GamifResumo } from "@/components/gamificacao/gamif-resumo";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { InfoTip } from "@/components/ui/info-tip";
import { periodoAnterior, type ValoresOperador } from "@/lib/operator-scorecard";

type Busca = { operador?: string; dias?: number };

export const Route = createFileRoute("/meu-desempenho")({
  validateSearch: (s: Record<string, unknown>): Busca => ({
    operador: typeof s.operador === "string" ? s.operador : undefined,
    dias: [1, 7, 30, 60, 90].includes(Number(s.dias)) ? Number(s.dias) : undefined,
  }),
  head: () => ({ meta: [{ title: "Meu Desempenho | Gestão Online" }] }),
  component: MeuDesempenho,
});

const hojeSP = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
const diasAtras = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

function MeuDesempenho() {
  const { user, hasRole } = useAuth();
  const { canSeeMenu, isLoading: carregandoPermissoes } = useUserPermissions();
  const busca = useSearch({ from: "/meu-desempenho" });
  const navigate = useNavigate({ from: "/meu-desempenho" });
  const gestor = hasRole("admin") || hasRole("gestor");
  const dias = busca.dias ?? 30;
  // Operador vê só o próprio; gestor pode escolher qualquer um (Configurações › Desempenho da equipe).
  const operadorId = gestor && busca.operador ? busca.operador : user?.id ?? "";
  const periodo = useMemo(() => ({ de: dias === 1 ? hojeSP() : diasAtras(dias - 1), ate: hojeSP() }), [dias]);
  const anterior = useMemo(() => periodoAnterior(periodo.de, periodo.ate), [periodo]);
  // Números do mesmo operador no período anterior (só para dizer se melhorou ou piorou).
  const [valoresAnteriores, setValoresAnteriores] = useState<{ v: ValoresOperador["valores"] | null; carregando: boolean }>({ v: null, carregando: true });
  const aoCalcularAnterior = useCallback((v: ValoresOperador["valores"] | null, carregando: boolean) => setValoresAnteriores({ v, carregando }), []);

  const { data: operadores = [] } = useQuery({
    queryKey: ["meu-desempenho-operadores"],
    enabled: gestor,
    queryFn: async () => ((await supabase.from("profiles").select("user_id, name").neq("is_active", false).order("name")).data ?? []) as any[],
  });

  const liberado = gestor || canSeeMenu("meu-desempenho");
  if (carregandoPermissoes) return <AppLayout><div className="p-6"><Loader2 className="h-5 w-5 animate-spin" /></div></AppLayout>;
  if (!liberado) return <AppLayout><div className="p-6 text-sm text-muted-foreground">Este menu não está liberado para o seu setor.</div></AppLayout>;

  return (
    <AppLayout>
      <div className="space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold"><Gauge className="h-6 w-6" />{gestor && busca.operador ? "Desempenho da equipe" : "Meu Desempenho"}</h1>
            <p className="text-sm text-muted-foreground">Seus números de atendimento e se estão melhorando ou piorando. A comparação é só com você mesmo, no período anterior.</p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {gestor && (
              <div className="min-w-[240px] space-y-1">
                <Label className="text-xs">Operador</Label>
                <Select value={operadorId} onValueChange={(v) => navigate({ search: (s: Busca) => ({ ...s, operador: v }) })}>
                  <SelectTrigger><SelectValue placeholder="Escolha" /></SelectTrigger>
                  <SelectContent>{operadores.map((o) => <SelectItem key={o.user_id} value={o.user_id}>{o.name || "Sem nome"}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1">
              <Label className="text-xs">Período</Label>
              <Select value={String(dias)} onValueChange={(v) => navigate({ search: (s: Busca) => ({ ...s, dias: Number(v) }) })}>
                <SelectTrigger className="w-[150px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Hoje</SelectItem>
                  <SelectItem value="7">Últimos 7 dias</SelectItem>
                  <SelectItem value="30">Últimos 30 dias</SelectItem>
                  <SelectItem value="60">Últimos 60 dias</SelectItem>
                  <SelectItem value="90">Últimos 90 dias</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {operadorId && (
          <OperatorPerformanceTab
            key={`${operadorId}-${dias}`}
            dateFrom={periodo.de}
            dateTo={periodo.ate}
            individual={{ operadorId, podeTrocar: false, anterior: valoresAnteriores.v, carregandoAnterior: valoresAnteriores.carregando, podeImprimir: gestor }}
          />
        )}
        {operadorId && (
          <OperatorPerformanceTab
            key={`anterior-${operadorId}-${dias}`}
            dateFrom={anterior.de}
            dateTo={anterior.ate}
            individual={{ operadorId, aoCalcular: aoCalcularAnterior }}
          />
        )}

        {operadorId && (
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm flex items-center gap-2">Gamificação<InfoTip titulo="Gamificação">Seu saldo de moedas, XP e nível no programa de gamificação, com os últimos lançamentos e as missões abertas.</InfoTip></CardTitle></CardHeader>
            <CardContent><GamifResumo userId={operadorId} limite={5} semRanking /></CardContent>
          </Card>
        )}
      </div>
    </AppLayout>
  );
}
