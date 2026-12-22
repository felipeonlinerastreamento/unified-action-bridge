import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

// Rotina de hora em hora (pg_cron `chips-kore`, migração 0173): SIM Cards da Kore → Estoque › Chips
// e alertas de chip instalado sem conexão. Sem usuário/senha da Kore salvos, não faz nada.
export const Route = createFileRoute("/api/public/hooks/chips-kore")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        const { sincronizarChipsKore } = await import("@/lib/kore-sync.server");
        const r = await sincronizarChipsKore({ tempoMs: 240_000 });
        return new Response(JSON.stringify(r), { status: r.ok ? 200 : 500, headers: { "Content-Type": "application/json" } });
      },
    },
  },
});
