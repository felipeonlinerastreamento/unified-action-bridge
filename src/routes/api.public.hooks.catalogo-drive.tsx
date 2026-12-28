import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, unauthorizedCronResponse } from "@/lib/cron-auth.server";

// Rotina de hora em hora (pg_cron `catalogo-drive`, migração 0184): pastas novas da pasta Catalogo do Google Drive
// viram catálogos (Aplicações › Catálogo e app do técnico). Sem a conta de serviço Google, não faz nada.
export const Route = createFileRoute("/api/public/hooks/catalogo-drive")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        try {
          const { sincronizarCatalogosDoDrive } = await import("@/lib/instalacao-drive.server");
          const r = await sincronizarCatalogosDoDrive();
          if (r.ok && r.novos) console.log(`[catalogo-drive] ${r.novos} catálogo(s) novo(s) do Drive`);
          return Response.json(r, { status: 200 });
        } catch (e: any) {
          console.error("[catalogo-drive]", e?.message);
          return Response.json({ ok: false, motivo: e?.message ?? "Falha ao ler o Drive" }, { status: 500 });
        }
      },
    },
  },
});
