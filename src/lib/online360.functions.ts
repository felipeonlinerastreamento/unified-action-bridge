import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assinarPasseOnline360, montarPasseOnline360, urlEntradaOnline360, urlTelaOnline360 } from "@/lib/online360-sso";

/** Endereço do Online 360 para quem não é da equipe (clientes da antiga Gestão de eventos). */
export const enderecoOnline360 = createServerFn({ method: "GET" }).handler(async () => ({ base: baseOnline360() }));

/** Endereço do Online 360 (app próprio). ONLINE360_URL no servidor troca quando o domínio próprio estiver no ar. */
export function baseOnline360(): string {
  return (process.env.ONLINE360_URL || "https://online360-rastreamento.fly.dev").trim();
}

/**
 * Aplicações › Online 360: confere a permissão do menu (online360_allowed) e devolve o link de entrada
 * já logado no Online 360 (passe assinado de 60 s e uso único). Sem ONLINE360_SSO_SEGREDO no servidor,
 * devolve o endereço comum (a pessoa entra com e-mail e senha do Online 360).
 */
export const linkEntradaOnline360 = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => {
    const ir = (input as { ir?: unknown } | undefined)?.ir;
    return { ir: typeof ir === "string" ? ir : undefined };
  })
  .handler(async ({ context, data }) => {
    const { supabase, userId, claims } = context as any;
    const { data: permitido, error } = await supabase.rpc("online360_allowed");
    if (error || permitido !== true) throw new Error("Você não tem acesso ao Online 360. Peça a liberação do menu ao seu gestor.");

    const base = baseOnline360();
    const segredo = (process.env.ONLINE360_SSO_SEGREDO || "").trim();
    if (!segredo) return { url: data.ir ? urlTelaOnline360(base, data.ir) : base, semLoginUnico: true };

    const { data: perfil } = await supabase.from("profiles").select("full_name, email").eq("user_id", userId).maybeSingle();
    const email = (perfil?.email || claims?.email || "").trim();
    if (!email) throw new Error("Seu usuário não tem e-mail cadastrado.");
    const passe = montarPasseOnline360({ userId, email, nome: perfil?.full_name });
    return { url: urlEntradaOnline360(base, assinarPasseOnline360(passe, segredo), data.ir), semLoginUnico: false };
  });
