import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/** Rotina (pg_cron "posvenda-reunioes-tldv", todo dia às 07:10): lê as reuniões do tl;dv salvas no Google Drive. */
export const Route = createFileRoute("/api/public/hooks/posvenda-reunioes")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { importarReunioesTldv } = await import("@/lib/posvenda-reunioes.server");
          const r = await importarReunioesTldv();
          return Response.json(r, { status: r.ok ? 200 : 500 });
        } catch (e: any) {
          return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
        }
      },
    },
  },
});
