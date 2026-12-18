import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Placas do cliente com plano e mensalidade, lidas no GSystem (só GET). Só para quem tem acesso ao Financeiro
 * (can_access_finance); para os demais devolve permitido = false e a ficha não mostra o bloco.
 */
export const placasDoClienteFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ gsystemKey: z.string().max(40).nullable().optional(), nome: z.string().max(200) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: pode, error } = await supabase.rpc("can_access_finance");
    if (error || pode !== true) return { permitido: false as const };
    const { placasDoClienteGsystem } = await import("@/lib/gsystem-placas-cliente.server");
    const r = await placasDoClienteGsystem({ key: data.gsystemKey ?? null, nome: data.nome }, 20_000);
    return { permitido: true as const, ...r };
  });
