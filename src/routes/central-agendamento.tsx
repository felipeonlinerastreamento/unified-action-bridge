import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Lock } from "lucide-react";
import { AppLayout } from "@/components/app-layout";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { CentralAgendamentoTela } from "@/components/central-agendamento/central-agendamento-tela";

export const Route = createFileRoute("/central-agendamento")({
  head: () => ({ meta: [{ title: "Central de Agendamento | Gestão Online" }, { name: "robots", content: "noindex" }] }),
  component: CentralAgendamentoPage,
});

function CentralAgendamentoPage() {
  const { isAuthenticated, isLoading, user, hasRole } = useAuth();
  const gestor = hasRole("admin") || hasRole("gestor");
  const acesso = useQuery({
    queryKey: ["central-agendamento-acesso", user?.id],
    enabled: !!user?.id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await (supabase as any).rpc("central_agendamento_allowed");
      // Erro aqui quase sempre é a migração 0114 ainda não aplicada no banco.
      if (error) return { ok: false, erro: error.message as string };
      return { ok: data === true, erro: null };
    },
  });
  if (isLoading || !isAuthenticated) return null;
  return (
    <AppLayout>
      {acesso.isLoading ? (
        <Loader2 className="h-5 w-5 animate-spin" />
      ) : acesso.data?.erro ? (
        <div className="mx-auto mt-16 max-w-lg space-y-2 text-center">
          <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="text-lg font-semibold">Central de Agendamento ainda não está pronta no banco de dados</h1>
          <p className="text-sm text-muted-foreground">
            {gestor ? `O servidor respondeu: ${acesso.data.erro}. A migração 0114 precisa ser aplicada.` : "Fale com o administrador."}
          </p>
        </div>
      ) : acesso.data?.ok ? (
        <CentralAgendamentoTela />
      ) : (
        <div className="mx-auto mt-16 max-w-md space-y-2 text-center">
          <Lock className="mx-auto h-8 w-8 text-muted-foreground" />
          <h1 className="text-lg font-semibold">Acesso restrito</h1>
          <p className="text-sm text-muted-foreground">
            Peça ao administrador para liberar o menu "Central de Agendamento" no grupo do seu setor.
          </p>
        </div>
      )}
    </AppLayout>
  );
}
