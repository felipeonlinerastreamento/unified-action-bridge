// Contatos › Empresas: atualizar agora a situação (ativa/inativa) das empresas pelo GSystem.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const sincronizarSituacaoEmpresas = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { atualizarClientesFinanceiro } = await import("@/lib/finance-inadimplencia.server");
    const r = await atualizarClientesFinanceiro();
    if (!r.ok) throw new Error(r.error || "Falha ao ler os clientes do GSystem.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { count } = await (supabaseAdmin as any).from("companies").select("id", { count: "exact", head: true }).eq("is_active", false);
    return { clientesGsystem: r.clientes, empresasInativas: count ?? 0 };
  });
