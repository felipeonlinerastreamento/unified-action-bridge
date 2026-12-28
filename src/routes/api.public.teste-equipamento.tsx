// App do técnico (Seu Instalador): teste do equipamento com os dados da CAN (Systemsat/JR12 e Movias/Radar).
// Mesma chave da integração (X-Integration-Key). Só leitura: nada é gravado aqui.
import { createFileRoute } from "@tanstack/react-router";

const limpar = (v: unknown, max: number) => (typeof v === "string" ? v.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, max) : "") || null;

export const Route = createFileRoute("/api/public/teste-equipamento")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { chaveConfere } = await import("@/lib/seu-instalador-sync.server");
        if (!chaveConfere(request.headers.get("X-Integration-Key"), process.env["SEU_INSTALADOR_INTEGRATION_API_KEY"])) {
          return Response.json({ ok: false, error: "Chave inválida" }, { status: 401 });
        }
        const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        const placa = limpar(b?.placa, 10)?.replace(/-/g, "") ?? null;
        const equipamento = limpar(b?.equipamento, 32);
        if (!placa && !equipamento) return Response.json({ ok: false, error: "Informe a placa ou o ID do equipamento" }, { status: 400 });
        try {
          const { testeParaApp } = await import("@/lib/teste-instalacao.server");
          return Response.json({ ok: true, ...(await testeParaApp({ placa, equipamento })) });
        } catch (e: any) {
          console.error("[teste-equipamento]", e?.message);
          return Response.json({ ok: false, error: e?.message ?? "Falha no teste" }, { status: 500 });
        }
      },
    },
  },
});
