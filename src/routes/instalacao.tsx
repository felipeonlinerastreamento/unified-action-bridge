import { createFileRoute, redirect } from "@tanstack/react-router";

// Endereço antigo do menu (Aplicações › Instalação): agora é /catalogo.
export const Route = createFileRoute("/instalacao")({
  beforeLoad: () => {
    throw redirect({ to: "/catalogo" });
  },
});
