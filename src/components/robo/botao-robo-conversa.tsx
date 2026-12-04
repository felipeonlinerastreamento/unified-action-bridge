import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, CalendarClock, Loader2, PauseCircle, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EnsinarRobo } from "@/components/robo/ensinar-robo";
import { assumirConversaFn, definirRoboDaConversaFn, devolverAoRoboFn, roboDaConversaFn } from "@/lib/robo-conversa.functions";

/**
 * "Habilitar robô" no topo da conversa: fase de testes, o robô responde de verdade só nesta conversa.
 * Só aparece quando a gestão liga "Permitir teste manual" em Configurações › Robô de atendimento.
 */
export function BotaoRoboConversa({ chatId }: { chatId: string }) {
  const qc = useQueryClient();
  const ler = useServerFn(roboDaConversaFn);
  const definir = useServerFn(definirRoboDaConversaFn);
  const devolver = useServerFn(devolverAoRoboFn);
  const assumir = useServerFn(assumirConversaFn);
  const { data, isFetching } = useQuery({
    queryKey: ["robo-conversa", chatId],
    enabled: !!chatId,
    staleTime: 10_000,
    refetchInterval: 15_000,
    retry: false,
    queryFn: () => ler({ data: { chatId } }),
  });
  if (!data) return null;
  const atualizar = () => qc.invalidateQueries({ queryKey: ["robo-conversa", chatId] });
  // Modo conversa: robô pausado (chamou o operador ou alguém da equipe escreveu).
  if (data.modoAgente && data.pausado && (data.ativo || data.geral)) {
    const assumida = data.motivoPausa === "Operador assumiu a conversa";
    return (
      <div className="flex items-center gap-1">
        <span className="hidden items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 lg:inline-flex dark:bg-amber-950/30 dark:text-amber-200"
          title={[data.motivoPausa, data.resumoPausa].filter(Boolean).join("\n\n")}>
          <PauseCircle className="h-3.5 w-3.5" /> Robô pausado{data.motivoPausa ? `: ${data.motivoPausa}` : ""}
        </span>
        <Button size="sm" className="h-8 gap-1 bg-emerald-600 text-white hover:bg-emerald-700" disabled={isFetching}
          title="O robô segue a conversa a partir daqui (lê o que você escreveu). O cliente não percebe a troca."
          onClick={async () => {
            try { await devolver({ data: { chatId } }); toast.success("Conversa devolvida ao robô."); atualizar(); }
            catch (e: any) { toast.error(e?.message ?? "Falha."); }
          }}>
          <Bot className="h-4 w-4" /> <span className="hidden sm:inline">Devolver ao robô</span>
        </Button>
        {data.motivoPausa && data.motivoPausa !== "Operador entrou na conversa" && !assumida && (
          <EnsinarRobo chatId={chatId} situacao={data.motivoPausa} compacto />
        )}
        {!assumida && (
          <Button size="sm" variant="outline" className="h-8 gap-1" disabled={isFetching}
            title="Você fica com a conversa; o robô continua pausado nela."
            onClick={async () => {
              try { await assumir({ data: { chatId } }); toast.success("Você está com a conversa. O robô fica pausado nela."); atualizar(); }
              catch (e: any) { toast.error(e?.message ?? "Falha."); }
            }}>
            <UserCheck className="h-4 w-4" /> <span className="hidden sm:inline">Eu sigo</span>
          </Button>
        )}
      </div>
    );
  }
  if (data.geral) return null;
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
  const alternar = async (modo?: "atendimento" | "agendamento") => {
    try {
      await definir({ data: { chatId, ativo: !data.ativo, modo } });
      toast.success(data.ativo ? "Robô desligado nesta conversa." : modo === "agendamento"
        ? "Robô de agendamento ligado: ele coleta os dados, calcula o deslocamento e entrega a ficha ao Agendamento."
        : data.modoAgente
        ? "Robô ligado: ele conduz a conversa a partir daqui e chama você se precisar."
        : "Robô ligado nesta conversa: ele responde as próximas mensagens do cliente.");
      atualizar();
    } catch (e: any) { toast.error(e?.message ?? "Falha."); }
  };
  const agendando = data.ativo && data.modo === "agendamento";
  return (
    <div className="flex items-center gap-1">
    {!data.ativo && data.agendamentoAtivo && (
      <Button variant="outline" size="sm" className="h-8 gap-1" disabled={isFetching} onClick={() => alternar("agendamento")}
        title="Ligar o robô para agendar instalação, manutenção ou retirada nesta conversa">
        <CalendarClock className="h-4 w-4" />
        <span className="hidden sm:inline">Robô agendamento</span>
      </Button>
    )}
    <Button
      variant={data.ativo ? "default" : "outline"}
      size="sm"
      className={`h-8 gap-1 ${data.ativo ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
      onClick={() => alternar("atendimento")}
      disabled={isFetching}
      title={data.ativo ? "Robô respondendo nesta conversa (teste). Clique para desligar." : "Ligar o robô só nesta conversa (fase de testes)"}
    >
      {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
      <span className="hidden sm:inline">{data.ativo ? (agendando ? "Robô agendando" : "Robô ligado") : "Habilitar robô"}</span>
    </Button>
    </div>
  );
}
