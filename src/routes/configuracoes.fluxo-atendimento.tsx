import { createFileRoute, redirect } from "@tanstack/react-router";

// Configuração "Fluxo de Atendimento" foi retirada do sistema (03/12/2026). Link antigo volta para Integrações.
export const Route = createFileRoute("/configuracoes/fluxo-atendimento")({
  beforeLoad: () => {
    throw redirect({ to: "/configuracoes" });
  },
});
