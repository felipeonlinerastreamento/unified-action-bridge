// Central de Agendamento: a mesma tela da Central (chat, respostas, transferir, finalizar etc.),
// mostrando só as conversas do setor Agendamento da Online e todas as do WhatsApp de outra empresa
// (canal com "Empresa" preenchida, ex.: Seu Instalador). O número é escolhido no seletor de canal.
import { createFileRoute } from "@tanstack/react-router";
import { FloatingChatsProvider } from "@/components/central/floating-chats-context";
import { CentralPage } from "./central";

export const Route = createFileRoute("/central-agendamento")({
  component: CentralAgendamentoPage,
  validateSearch: (s: Record<string, unknown>) => ({
    chat: typeof s.chat === "string" ? s.chat : undefined,
    channel: typeof s.channel === "string" ? s.channel : undefined,
  }),
});

function CentralAgendamentoPage() {
  return (
    <FloatingChatsProvider>
      <CentralPage modo="agendamento" />
    </FloatingChatsProvider>
  );
}
