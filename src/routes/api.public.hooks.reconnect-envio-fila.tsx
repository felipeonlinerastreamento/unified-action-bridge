import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/** Rotina (pg_cron "reconnect-envio-fila", a cada minuto enquanto há item vencido): retoma o envio em massa em lotes do Reconnect. */
export const Route = createFileRoute("/api/public/hooks/reconnect-envio-fila")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { processarFilaReconnect, rodarFilaReconnectEmSegundoPlano } = await import("@/lib/reconnect-envio.server");
          const r = await processarFilaReconnect();
          rodarFilaReconnectEmSegundoPlano();
          return Response.json({ ok: true, ...r });
        } catch (e: any) {
          return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
        }
      },
    },
  },
});
