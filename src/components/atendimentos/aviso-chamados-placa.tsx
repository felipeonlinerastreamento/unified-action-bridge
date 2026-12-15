import { useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { classificarChamadosPlaca, DIAS_CHAMADO_RECENTE, variantesBuscaPlaca, type ChamadoPlaca } from "@/lib/chamados-placa";
import { normalizarPlaca, placaValida } from "@/lib/placas-chamado";

const NOME_STATUS: Record<string, string> = { aberto: "aberto", em_andamento: "em andamento", finalizado: "finalizado" };
const dataCurta = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "");

/** Chamados abertos ou recentes da(s) placa(s). */
export function useChamadosDaPlaca(placas: (string | null | undefined)[], excluirIds: (string | null | undefined)[] = []) {
  const validas = [...new Set(placas.map((p) => normalizarPlaca(p || "")).filter(placaValida))];
  const variantes = [...new Set(validas.flatMap(variantesBuscaPlaca))];
  return useQuery({
    queryKey: ["chamados-da-placa", variantes.join(","), excluirIds.filter(Boolean).join(",")],
    enabled: variantes.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const desde = new Date(Date.now() - DIAS_CHAMADO_RECENTE * 86_400_000).toISOString();
      const { data, error } = await supabase
        .from("service_tickets")
        .select("id, protocol_number, plate, category, sector, status, created_at, closed_at")
        .in("plate", variantes)
        .or(`status.neq.finalizado,closed_at.gte.${desde}`)
        .order("created_at", { ascending: false })
        .limit(30);
      if (error) throw error;
      return classificarChamadosPlaca((data ?? []) as ChamadoPlaca[], { excluirIds });
    },
  });
}

/** Aviso em destaque quando a placa já tem chamado aberto ou chamado recente. */
export function AvisoChamadosPlaca({ placas, excluirIds }: { placas: (string | null | undefined)[]; excluirIds?: (string | null | undefined)[] }) {
  const { data } = useChamadosDaPlaca(placas, excluirIds);
  if (!data || (!data.abertos.length && !data.recentes.length)) return null;
  const linha = (c: ChamadoPlaca) =>
    `#${String(c.protocol_number ?? "").padStart(5, "0")} · ${normalizarPlaca(c.plate || "")} · ${c.category || "sem categoria"}${c.sector ? ` · ${c.sector}` : ""} · ${NOME_STATUS[c.status] ?? c.status} ${c.status === "finalizado" ? `em ${dataCurta(c.closed_at || c.created_at)}` : `desde ${dataCurta(c.created_at)}`}`;
  return (
    <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <p className="flex items-center gap-1.5 font-semibold">
        <AlertTriangle className="h-4 w-4" />
        {data.abertos.length ? "Esta placa já tem chamado aberto" : `Esta placa teve chamado nos últimos ${DIAS_CHAMADO_RECENTE} dias`}
      </p>
      {data.abertos.length > 0 && (
        <ul className="mt-1 space-y-0.5">{data.abertos.slice(0, 5).map((c) => <li key={c.id}>{linha(c)}</li>)}</ul>
      )}
      {data.recentes.length > 0 && (
        <>
          {data.abertos.length > 0 && <p className="mt-1 font-medium">Recentes ({DIAS_CHAMADO_RECENTE} dias):</p>}
          <ul className="mt-1 space-y-0.5">{data.recentes.slice(0, 5).map((c) => <li key={c.id}>{linha(c)}</li>)}</ul>
        </>
      )}
      <p className="mt-1 opacity-80">Confira se não é o mesmo problema antes de abrir outro chamado (ou vincule ao protocolo aberto).</p>
    </div>
  );
}
