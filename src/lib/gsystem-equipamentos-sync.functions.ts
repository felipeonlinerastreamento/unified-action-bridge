import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const triggerGsystemEquipamentosSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Só admin/gestor podem disparar manualmente
    const { data: isAdmin } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    const { data: isGestor } = await context.supabase.rpc("has_role", {
      _user_id: context.userId,
      _role: "gestor",
    });
    if (!isAdmin && !isGestor) {
      throw new Error("Sem permissão");
    }
    const { syncGsystemEquipamentos } = await import(
      "@/lib/gsystem-equipamentos-sync.server"
    );
    const res = await syncGsystemEquipamentos();
    const { syncGsystemChips } = await import("@/lib/gsystem-chips-sync.server");
    const chips = await syncGsystemChips();
    // Vínculos de chip feitos no Gestão que o GSystem não guardou: reenvia uma vez e confere.
    const { replicarVinculosChipPendentes } = await import("@/lib/estoque-vinculos.server");
    const replicacao = await replicarVinculosChipPendentes().catch((e: any) => ({ tentados: 0, ok: 0, falhas: [String(e?.message ?? e)] }));
    return { ...res, chips, replicacao };
  });
