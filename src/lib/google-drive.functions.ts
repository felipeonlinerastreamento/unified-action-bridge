// Configurações › Integrações › Google Drive: chave da conta de serviço Google que o sistema usa para ler o Drive
// (catálogos de instalação, reuniões do tl;dv). Ver e testar: admin e gestor; trocar a chave: só admin.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function papel(supabase: any, userId: string, role: "admin" | "gestor") {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: role });
  return data === true;
}

export const statusGoogleDrive = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    const admin = await papel(supabase, userId, "admin");
    if (!admin && !(await papel(supabase, userId, "gestor"))) throw new Error("Só administradores e gestores.");
    const { modoDriveLeitura } = await import("@/lib/google-drive-leitura.server");
    const m = await modoDriveLeitura();
    return { modo: m.modo, email: m.email, admin };
  });

/** Confere se a conta de serviço lê a pasta Catalogo (e a do tl;dv, se configurada). */
export const testarGoogleDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId, "admin")) && !(await papel(supabase, userId, "gestor"))) throw new Error("Só administradores e gestores.");
    const { listarSubpastas, listarArquivosPasta } = await import("@/lib/google-drive-leitura.server");
    const { DRIVE_PASTA_CATALOGO } = await import("@/lib/instalacao");
    const pastas: { nome: string; ok: boolean; detalhe: string }[] = [];
    try {
      const sub = await listarSubpastas(DRIVE_PASTA_CATALOGO, 50);
      pastas.push({ nome: "Catalogo (catálogos de instalação)", ok: true, detalhe: sub.length ? "lida com sucesso" : "acessível, sem subpastas" });
    } catch (e: any) { pastas.push({ nome: "Catalogo (catálogos de instalação)", ok: false, detalhe: e?.message ?? "não consegui ler" }); }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: cfg } = await (supabaseAdmin as any).from("crm_posvenda_reunioes_config").select("drive_pasta_id").eq("id", 1).maybeSingle();
    if (cfg?.drive_pasta_id) {
      try {
        const a = await listarArquivosPasta(cfg.drive_pasta_id, 5);
        pastas.push({ nome: "Reuniões do tl;dv", ok: true, detalhe: a.length ? "lida com sucesso" : "acessível, vazia" });
      } catch (e: any) { pastas.push({ nome: "Reuniões do tl;dv", ok: false, detalhe: e?.message ?? "não consegui ler" }); }
    }
    return { pastas };
  });

export const salvarChaveGoogleDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ json: z.string().max(20_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId, "admin"))) throw new Error("Só administradores podem alterar a chave do Google.");
    const { salvarContaServico } = await import("@/lib/google-drive-leitura.server");
    return salvarContaServico(data.json, userId);
  });
