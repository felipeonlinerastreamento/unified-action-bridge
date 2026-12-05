import { createFileRoute, redirect } from "@tanstack/react-router";

// O menu Processos da Gamificação foi retirado (pedido do Felipe, 03/12/2026).
// A rota fica só para quem tinha o link salvo: leva ao painel da Gamificação.
export const Route = createFileRoute("/gamificacao/processos")({
  beforeLoad: () => {
    throw redirect({ to: "/gamificacao" });
  },
});
