import { createFileRoute } from "@tanstack/react-router";
import { cronAutorizado, isAuthorizedCronRequest, unauthorizedCronResponse } from "@/lib/cron-auth.server";

export const Route = createFileRoute("/api/public/hooks/sync-gsystem-equipamentos")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!(await cronAutorizado(request))) return unauthorizedCronResponse();
        const { syncGsystemEquipamentos } = await import(
          "@/lib/gsystem-equipamentos-sync.server"
        );
        const res = await syncGsystemEquipamentos();
        // Chips vêm na mesma rotina (de hora em hora): GET /chips do GSystem → estoque_chips.
        const { syncGsystemChips } = await import("@/lib/gsystem-chips-sync.server");
        const chips = await syncGsystemChips();
        // Vínculos de chip feitos no Gestão que o GSystem não guardou: reenvia uma vez e confere.
        const { replicarVinculosChipPendentes } = await import("@/lib/estoque-vinculos.server");
        const replicacao = await replicarVinculosChipPendentes().catch((e: any) => ({ tentados: 0, ok: 0, falhas: [String(e?.message ?? e)] }));
        return new Response(JSON.stringify({ ...res, chips, replicacao }), {
          status: res.ok && chips.ok ? 200 : 500,
          headers: { "Content-Type": "application/json" },
        });
      },
    },
  },
});
