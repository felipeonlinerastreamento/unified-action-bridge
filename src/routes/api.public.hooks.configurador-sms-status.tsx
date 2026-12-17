import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/** Rotina (pg_cron "configurador-sms-status", a cada 5 min enquanto há SMS aguardando): consulta status e respostas na SMSMarket. */
export const Route = createFileRoute("/api/public/hooks/configurador-sms-status")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { conferirStatus } = await import("@/lib/configurador.server");
          return Response.json({ ok: true, ...(await conferirStatus()) });
        } catch (e: any) {
          return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
        }
      },
    },
  },
});
