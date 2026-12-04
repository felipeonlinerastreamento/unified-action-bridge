import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/** Rotina (pg_cron, a cada 30 min): o robô aprende com as conversas finalizadas que ainda não leu. */
export const Route = createFileRoute("/api/public/hooks/robo-aprendizado")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { aprenderComConversas } = await import("@/lib/bot-aprendizado.functions");
          const r = await aprenderComConversas(3, 8);
          return Response.json({ ok: true, ...r });
        } catch (e: any) {
          return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
        }
      },
    },
  },
});
