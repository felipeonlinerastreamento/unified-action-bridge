import { createFileRoute } from "@tanstack/react-router";
import { dispatchDueAutoReplies } from "@/lib/bot-auto-reply.server";
import { cronAutorizado, isAuthorizedCronRequest, unauthorizedCronResponse } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/bot-auto-reply-scanner")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const result = await dispatchDueAutoReplies();
          return new Response(JSON.stringify({ ok: true, ...result }), {
            headers: { "Content-Type": "application/json" },
          });
        } catch (e: any) {
          return new Response(JSON.stringify({ error: e?.message || String(e) }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          });
        }
      },
      GET: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        return new Response("ok");
      },
    },
  },
});
