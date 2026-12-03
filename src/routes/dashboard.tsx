import { createFileRoute, redirect } from "@tanstack/react-router";

// O menu Dashboard foi retirado (pedido do Felipe, 03/12/2026): a entrada do sistema é o Chat.
// A rota fica só para links salvos.
export const Route = createFileRoute("/dashboard")({
  beforeLoad: () => {
    throw redirect({ to: "/central" });
  },
});
