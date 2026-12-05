import { createFileRoute, redirect } from "@tanstack/react-router";

// "Automação Sem Comunicação" foi retirada do menu (03/12/2026); estava desligada desde maio/2026.
export const Route = createFileRoute("/configuracoes/automacao-sem-comunicacao")({
  beforeLoad: () => {
    throw redirect({ to: "/configuracoes" });
  },
});
