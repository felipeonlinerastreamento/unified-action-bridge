import { createFileRoute } from "@tanstack/react-router";
import { refreshAllPending } from "@/lib/tracking.server";
import { cronAutorizado, isAuthorizedCronRequest, unauthorizedCronResponse } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/hooks/refresh-tracking")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        // Antes aceitava qualquer "Bearer ...". Agora exige o CRON_SECRET (x-cron-secret ou Bearer),
        // como os demais ganchos chamados pelo pg_cron (supabase/virada/rotinas-cron.sql).
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const result = await refreshAllPending();
          return new Response(JSON.stringify({ success: true, ...result }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        } catch (e: any) {
          return new Response(
            JSON.stringify({ success: false, error: e?.message || "fail" }),
            { status: 500, headers: { "Content-Type": "application/json" } }
          );
        }
      },
    },
  },
});
