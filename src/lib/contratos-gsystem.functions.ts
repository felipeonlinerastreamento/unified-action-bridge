/**
 * Contratos › GSystem: server fns da aba que traz os contratos anexados nos clientes do GSystem.
 * Ler e ver o resumo: quem tem Contratos (contratos_allowed()). Importar: só admin/gestor.
 * A leitura no GSystem é só GET; nada é gravado lá.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function assertContratos(supabase: any) {
  const { data, error } = await supabase.rpc("contratos_allowed");
  if (error) throw new Error(`Não foi possível conferir o acesso a Contratos: ${error.message}`);
  if (data !== true) throw new Error("Você não tem acesso a Contratos.");
}

async function assertGestor(supabase: any, userId: string) {
  const [{ data: admin }, { data: gestor }] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_role", { _user_id: userId, _role: "gestor" }),
  ]);
  if (admin !== true && gestor !== true) throw new Error("Só administradores e gestores importam contratos do GSystem.");
}

/** Uma rodada (~20 s) de leitura: lista do GSystem (quando pedido) + arquivos ainda não lidos. */
export const lerContratosGsystemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ atualizarLista: z.boolean().default(false) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertContratos((context as any).supabase);
    const { rodadaContratosGsystem } = await import("@/lib/contratos-gsystem.server");
    return rodadaContratosGsystem({ atualizarLista: data.atualizarLista });
  });

export const resumoContratosGsystemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertContratos((context as any).supabase);
    const { resumoContratosGsystem } = await import("@/lib/contratos-gsystem.server");
    return resumoContratosGsystem();
  });

export const importarContratosGsystemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ escaneadoComoAssinado: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    await assertGestor(supabase, userId);
    const { importarContratosGsystem } = await import("@/lib/contratos-gsystem.server");
    return importarContratosGsystem({ escaneadoComoAssinado: data.escaneadoComoAssinado, userId });
  });

export const marcarAssinaturaGsystemFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid(), assinado: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const { marcarAssinaturaGsystem } = await import("@/lib/contratos-gsystem.server");
    return marcarAssinaturaGsystem(data.id, data.assinado, userId);
  });

/** Documento do GSystem que é o mesmo de um contrato do Autentique (ou desfaz com autentiqueId null). */
export const marcarMesmoContratoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ gsystemId: z.string().uuid(), autentiqueId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertContratos(supabase);
    const { marcarMesmoContrato } = await import("@/lib/contratos-gsystem.server");
    return marcarMesmoContrato(data.gsystemId, data.autentiqueId, userId);
  });
