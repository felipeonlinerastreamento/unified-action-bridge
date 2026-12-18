import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

// Rotina de hora em hora (pg_cron `chips-1nce`, migração 0162): SIMs da 1NCE → Estoque › Chips,
// franquia/validade aos poucos e alertas. Sem credenciais da 1NCE salvas, não faz nada.
export const Route = createFileRoute("/api/public/hooks/chips-1nce")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        const { sincronizarChips1nce } = await import("@/lib/nce-sync.server");
        const r = await sincronizarChips1nce({ tempoMs: 240_000 });
        return new Response(JSON.stringify(r), { status: r.ok ? 200 : 500, headers: { "Content-Type": "application/json" } });
      },
    },
  },
});
