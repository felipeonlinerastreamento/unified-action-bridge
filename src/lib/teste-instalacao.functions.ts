// Teste de instalação pelo robô: status e credenciais das plataformas (Configurações › Integrações).
// Ver: admin/gestor. Salvar credenciais: só admin. Os valores ficam em integracoes_segredos (só o servidor lê).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

async function papel(supabase: any, userId: string) {
  const [{ data: a }, { data: g }] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_role", { _user_id: userId, _role: "gestor" }),
  ]);
  return { admin: a === true, gestor: a === true || g === true };
}

export const integracaoTesteInstalacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).gestor) throw new Error("Só administradores e gestores.");
    const { statusTesteInstalacao } = await import("@/lib/teste-instalacao.server");
    return statusTesteInstalacao();
  });

/** Grava as credenciais. Campo vazio mantém o que já existe; `apagar` remove as da plataforma. */
export const salvarCredenciaisTesteInstalacao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({
    plataforma: z.enum(["systemsat", "yuv"]),
    apagar: z.boolean().default(false),
    usuario: z.string().trim().max(300).default(""),
    senha: z.string().trim().max(500).default(""),
    hashAuth: z.string().trim().max(500).default(""),
    hashCode: z.string().trim().max(500).default(""),
    url: z.string().trim().max(300).default(""),
    token: z.string().trim().max(4000).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId)).admin) throw new Error("Só administradores podem alterar essas credenciais.");
    if (data.url && !/^https:\/\/[a-z0-9.-]+(\/[^\s]*)?$/i.test(data.url)) throw new Error("Endereço da API inválido (use https://…).");
    const db = await adminDb();
    const pares: [string, string][] = data.plataforma === "systemsat"
      ? [["SYSTEMSAT_USUARIO", data.usuario], ["SYSTEMSAT_SENHA", data.senha], ["SYSTEMSAT_HASH_AUTH", data.hashAuth], ["SYSTEMSAT_HASH_CODE", data.hashCode], ["SYSTEMSAT_URL", data.url]]
      : [["YUV_TOKEN", data.token]];
    if (data.apagar) {
      const { error } = await db.from("integracoes_segredos").delete().in("chave", pares.map(([k]) => k));
      if (error) throw new Error(`Não foi possível apagar (${error.message}).`);
    } else {
      const linhas = pares.filter(([, v]) => v).map(([chave, valor]) => ({ chave, valor, updated_by: userId, updated_at: new Date().toISOString() }));
      if (!linhas.length) throw new Error("Preencha ao menos um campo.");
      const { error } = await db.from("integracoes_segredos").upsert(linhas);
      if (error) throw new Error(`Não foi possível salvar (${error.message}).`);
    }
    const { limparCacheTesteInstalacao, statusTesteInstalacao } = await import("@/lib/teste-instalacao.server");
    limparCacheTesteInstalacao();
    return statusTesteInstalacao();
  });
