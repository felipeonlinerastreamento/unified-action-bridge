// Aviso do sistema do Seu Instalador: conversa finalizada lá → finaliza na Central de Agendamento.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

const Corpo = z.object({ telefone: z.string().trim().min(8).max(60), isGroup: z.boolean().default(false) });

export const Route = createFileRoute("/api/public/seu-instalador-conversa-finalizada")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { chaveConfere, finalizarPeloSeuInstalador } = await import("@/lib/seu-instalador-sync.server");
        if (!chaveConfere(request.headers.get("X-Integration-Key"), process.env["SEU_INSTALADOR_INTEGRATION_API_KEY"])) {
          return Response.json({ ok: false, error: "Chave inválida" }, { status: 401 });
        }
        let corpo: unknown = null;
        try { corpo = await request.json(); } catch { /* corpo inválido */ }
        const p = Corpo.safeParse(corpo);
        if (!p.success) return Response.json({ ok: false, error: "Dados inválidos" }, { status: 400 });
        try {
          return Response.json({ ok: true, ...(await finalizarPeloSeuInstalador(p.data)) });
        } catch (e: any) {
          console.error("[seu-instalador-conversa-finalizada]", e?.message);
          return Response.json({ ok: false, error: "Falha ao finalizar" }, { status: 500 });
        }
      },
    },
  },
});
