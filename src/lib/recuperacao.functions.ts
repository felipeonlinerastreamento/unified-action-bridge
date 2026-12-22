// "Tentar recuperar" placa sem comunicação: funções do servidor. Quem usa o Configurador ou o Reconnect pode tentar;
// a última tentativa de uma placa aparece para qualquer pessoa da equipe (na manutenção). Regras em recuperacao.ts.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function pode(supabase: any, rpc: "configurador_allowed" | "reconnect_allowed" | "is_active_staff") {
  const { data, error } = await supabase.rpc(rpc);
  return !error && data === true;
}

async function podeTentar(supabase: any) {
  return (await pode(supabase, "configurador_allowed")) || (await pode(supabase, "reconnect_allowed"));
}

async function assertTentar(supabase: any) {
  if (!(await podeTentar(supabase))) throw new Error("Você não tem acesso ao Configurador nem ao Reconnect.");
}

async function ehGestor(supabase: any, userId: string) {
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  return (data ?? []).some((r: any) => r.role === "admin" || r.role === "gestor");
}

async function nomeDe(supabase: any, userId: string): Promise<string | null> {
  const { data } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();
  return data?.name ?? null;
}

const placa = z.string().min(5).max(12);

export const acessoRecuperacao = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    return { pode: await podeTentar(supabase), gestor: await ehGestor(supabase, userId) };
  });

/** Botão "Tentar recuperar": manda o reinício padrão do modelo por SMS ao chip da placa. */
export const tentarRecuperarPlaca = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ placa }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertTentar(supabase);
    const { iniciarRecuperacao } = await import("@/lib/recuperacao.server");
    return iniciarRecuperacao({ placa: data.placa, origem: "botao", userId, userNome: await nomeDe(supabase, userId) });
  });

/** Última tentativa de cada placa (até 500), com a situação de agora. */
export const situacaoRecuperacoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ placas: z.array(placa).max(500) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    if (!(await pode(supabase, "is_active_staff"))) throw new Error("Sem acesso.");
    const { situacoesDasPlacas } = await import("@/lib/recuperacao.server");
    return Object.fromEntries(await situacoesDasPlacas(data.placas));
  });

/** "Voltou a comunicar": confirmado por quem olhou a plataforma. */
export const confirmarVoltouRecuperacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertTentar(supabase);
    const { confirmarVoltou } = await import("@/lib/recuperacao.server");
    await confirmarVoltou(data.id, userId);
    return { ok: true };
  });

/**
 * Depois de cada importação do Reconnect: com o envio automático ligado, as placas sem comunicação recebem o
 * reinício padrão (limite por dia, uma vez a cada 7 dias por placa). Desligado, só conta quantas iriam.
 */
export const recuperacaoAutomaticaReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    if (!(await pode(supabase, "reconnect_allowed"))) throw new Error("Você não tem acesso ao Reconnect.");
    const { recuperacaoAutomatica } = await import("@/lib/recuperacao.server");
    return recuperacaoAutomatica({ userId, userNome: await nomeDe(supabase, userId) });
  });

/** Ajustes do "Tentar recuperar" (Configurador › Ajustes) e quantas placas o automático mandaria agora. */
export const ajustesRecuperacaoFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    if (!(await pode(supabase, "configurador_allowed"))) throw new Error("Você não tem acesso ao Configurador.");
    const { ajustesRecuperacao, recuperacaoAutomatica } = await import("@/lib/recuperacao.server");
    const ajustes = await ajustesRecuperacao();
    let previa: { semComunicacao: number; candidatas: number; jaTentadas: number; foraDoLimite: number } | null = null;
    try {
      const r = await recuperacaoAutomatica({ userId: null, userNome: null, simular: true });
      previa = { semComunicacao: r.semComunicacao, candidatas: r.candidatas, jaTentadas: r.jaTentadas, foraDoLimite: r.foraDoLimite };
    } catch { /* prévia é só informação */ }
    return { ...ajustes, previa };
  });

export const salvarAjustesRecuperacaoFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ automatico: z.boolean(), esperaMin: z.number().int().min(5).max(240), maxDia: z.number().int().min(0).max(5000) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await ehGestor(supabase, userId))) throw new Error("Só admin ou gestor muda o envio automático.");
    const { salvarAjustesRecuperacao } = await import("@/lib/recuperacao.server");
    await salvarAjustesRecuperacao(data, userId);
    return { ok: true };
  });
