import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/** Rotina (pg_cron, a cada 15 min): data do serviço definida/alterada no Seu Instalador → comentário no chamado. */
export const Route = createFileRoute("/api/public/hooks/si-datas-servico")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { sincronizarDatasSeuInstalador } = await import("@/lib/si-datas.server");
          return Response.json({ ok: true, ...(await sincronizarDatasSeuInstalador()) });
        } catch (e: any) {
          return Response.json({ ok: false, error: String(e?.message ?? e) }, { status: 500 });
        }
      },
    },
  },
});
