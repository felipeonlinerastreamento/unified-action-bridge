import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FlaskConical, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useTicketLiberacaoItems } from "@/hooks/use-liberacao-equipamento";
import { laboratorioCorresponsavel, podeConcluirParteLaboratorio } from "@/lib/laboratorio-itens";

/**
 * Linha "Corresponsável" do chamado: mostra o Laboratório enquanto o chamado de
 * outro setor (ex.: Agendamento) está na fila dele. Liberar o último item conclui
 * a parte do Laboratório sozinho (gatilho no banco, migração 0150); sem item
 * pendente (ex.: retorno previsto), o Laboratório conclui pelo botão. O chamado
 * continua aberto no setor dono.
 */
export function LaboratorioCorresponsavel({
  ticket,
  userId,
  onRefetch,
}: {
  ticket: any;
  userId: string | null;
  onRefetch: () => void;
}) {
  const qc = useQueryClient();
  const { data: itens = [] } = useTicketLiberacaoItems(ticket?.id);
  const t = { ...ticket, liberacao_items: itens };

  const concluir = useMutation({
    mutationFn: async () => {
      const agora = new Date().toISOString();
      const { error } = await supabase
        .from("service_tickets")
        .update({ laboratorio_concluido_at: agora, laboratorio_concluido_by: userId } as any)
        .eq("id", ticket.id);
      if (error) throw error;
      await supabase.from("ticket_comments").insert({
        ticket_id: ticket.id,
        user_id: userId,
        content: "Laboratório concluiu a parte dele. O chamado segue aberto com o setor responsável.",
        comment_type: "sistema",
      });
    },
    onSuccess: () => {
      toast.success("Parte do Laboratório concluída. O chamado segue aberto no setor responsável.");
      qc.invalidateQueries({ queryKey: ["service-tickets"] });
      qc.invalidateQueries({ queryKey: ["lab-liberacao"] });
      onRefetch();
    },
    onError: (e: any) => toast.error(e?.message || "Erro ao concluir a parte do Laboratório"),
  });

  if (!ticket || !laboratorioCorresponsavel(t)) return null;

  return (
    <div className="flex gap-2 text-sm items-start">
      <span className="font-medium text-muted-foreground min-w-[120px] pt-0.5">Corresponsável:</span>
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-2">
        <span className="font-medium flex items-center gap-1">
          <FlaskConical className="h-3.5 w-3.5" /> Laboratório
        </span>
        {podeConcluirParteLaboratorio(t) ? (
          <Button size="sm" variant="outline" className="h-7" disabled={concluir.isPending} onClick={() => concluir.mutate()}>
            {concluir.isPending && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}
            Concluir parte do Laboratório
          </Button>
        ) : (
          <span className="text-xs text-muted-foreground">sai sozinho ao liberar o último item</span>
        )}
      </div>
    </div>
  );
}
