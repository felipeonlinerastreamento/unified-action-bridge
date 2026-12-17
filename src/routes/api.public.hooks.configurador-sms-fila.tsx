import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/** Rotina (pg_cron "configurador-sms-fila", a cada minuto enquanto há etapa atrasada): retoma a fila de SMS das sequências. */
export const Route = createFileRoute("/api/public/hooks/configurador-sms-fila")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { processarFila, rodarFilaEmSegundoPlano } = await import("@/lib/configurador.server");
          const r = await processarFila();
          rodarFilaEmSegundoPlano();
          return Response.json({ ok: true, ...r });
        } catch (e: any) {
          return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
        }
      },
    },
  },
});
