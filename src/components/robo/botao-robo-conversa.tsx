import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { definirRoboDaConversaFn, roboDaConversaFn } from "@/lib/robo-conversa.functions";

/**
 * "Habilitar robô" no topo da conversa: fase de testes, o robô responde de verdade só nesta conversa.
 * Só aparece quando a gestão liga "Permitir teste manual" em Configurações › Robô de atendimento.
 */
export function BotaoRoboConversa({ chatId }: { chatId: string }) {
  const qc = useQueryClient();
  const ler = useServerFn(roboDaConversaFn);
  const definir = useServerFn(definirRoboDaConversaFn);
  const { data, isFetching } = useQuery({
    queryKey: ["robo-conversa", chatId],
    enabled: !!chatId,
    staleTime: 30_000,
    retry: false,
    queryFn: () => ler({ data: { chatId } }),
  });
  if (!data || data.geral) return null;
  if (!data.permitido && !data.ativo) {
    // Desligado na configuração: mostra o botão apagado, explicando onde ligar.
    return (
      <Button variant="outline" size="sm" className="h-8 gap-1 opacity-50" disabled
        title="Para usar, a gestão liga 'Fase de testes: habilitar o robô por conversa' em Configurações › Robô de atendimento.">
        <Bot className="h-4 w-4" />
        <span className="hidden sm:inline">Habilitar robô</span>
      </Button>
    );
  }
  const alternar = async () => {
    try {
      await definir({ data: { chatId, ativo: !data.ativo } });
      toast.success(data.ativo ? "Robô desligado nesta conversa." : "Robô ligado nesta conversa: ele responde as próximas mensagens do cliente.");
      qc.invalidateQueries({ queryKey: ["robo-conversa", chatId] });
    } catch (e: any) { toast.error(e?.message ?? "Falha."); }
  };
  return (
    <Button
      variant={data.ativo ? "default" : "outline"}
      size="sm"
      className={`h-8 gap-1 ${data.ativo ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
      onClick={alternar}
      disabled={isFetching}
      title={data.ativo ? "Robô respondendo nesta conversa (teste). Clique para desligar." : "Ligar o robô só nesta conversa (fase de testes)"}
    >
      {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
      <span className="hidden sm:inline">{data.ativo ? "Robô ligado" : "Habilitar robô"}</span>
    </Button>
  );
}
