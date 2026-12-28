// App do técnico (Seu Instalador): arquivos de um catálogo (Drive + anexos), com links que abrem sem login.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/instalacao-catalogo-arquivos")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { chaveConfere } = await import("@/lib/seu-instalador-sync.server");
        if (!chaveConfere(request.headers.get("X-Integration-Key"), process.env["SEU_INSTALADOR_INTEGRATION_API_KEY"])) {
          return Response.json({ ok: false, error: "Chave inválida" }, { status: 401 });
        }
        const id = new URL(request.url).searchParams.get("id") ?? "";
        if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ ok: false, error: "Catálogo inválido" }, { status: 400 });
        try {
          const { arquivosDoCatalogo } = await import("@/lib/instalacao-arquivos.server");
          const r = await arquivosDoCatalogo(id);
          return Response.json({ ok: true, ...r });
        } catch (e: any) {
          return Response.json({ ok: false, error: e?.message ?? "Falha ao ler os arquivos" }, { status: 500 });
        }
      },
    },
  },
});
