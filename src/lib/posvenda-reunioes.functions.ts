import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { idPastaDrive, type Pendencia } from "@/lib/posvenda-reunioes";

async function assertPosVenda(supabase: any) {
  const { data, error } = await supabase.rpc("crm_tab_allowed", { _tab: "posvenda" });
  if (error || data !== true) throw new Error("Você não tem acesso ao Pós-venda.");
}

async function papel(supabase: any, userId: string, role: "admin" | "gestor") {
  const { data } = await supabase.rpc("has_role", { _user_id: userId, _role: role });
  return data === true;
}

const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

/** Estado da integração: pasta, ligada/desligada, última leitura e como o Drive é lido. */
export const statusReunioesTldv = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertPosVenda(supabase);
    const { data: cfg } = await supabase.from("crm_posvenda_reunioes_config").select("*").eq("id", 1).maybeSingle();
    const { modoDriveLeitura } = await import("@/lib/google-drive-leitura.server");
    const drive = await modoDriveLeitura();
    return {
      pastaId: (cfg?.drive_pasta_id as string | null) ?? null,
      ativo: !!cfg?.ativo,
      ultimaLeitura: (cfg?.ultima_leitura_em as string | null) ?? null,
      ultimoResultado: cfg?.ultimo_resultado ?? null,
      ultimoErro: (cfg?.ultimo_erro as string | null) ?? null,
      driveModo: drive.modo,
      contaServicoEmail: drive.email,
      podeConfigurar: (await papel(supabase, userId, "admin")) || (await papel(supabase, userId, "gestor")),
      ehAdmin: await papel(supabase, userId, "admin"),
    };
  });

/** Pasta do Drive e liga/desliga a leitura automática. Admin ou gestor. */
export const salvarConfigReunioesTldv = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ pasta: z.string().trim().max(500), ativo: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertPosVenda(supabase);
    if (!(await papel(supabase, userId, "admin")) && !(await papel(supabase, userId, "gestor"))) throw new Error("Só admin ou gestor configuram as reuniões.");
    const pastaId = data.pasta ? idPastaDrive(data.pasta) : null;
    if (data.pasta && !pastaId) throw new Error("Não reconheci o link da pasta. Cole o link da pasta do Google Drive.");
    let nome: string | null = null;
    if (pastaId) {
      const { nomeDaPasta } = await import("@/lib/google-drive-leitura.server");
      nome = await nomeDaPasta(pastaId); // confere acesso antes de salvar
    }
    const db = await adminDb();
    const { error } = await db.from("crm_posvenda_reunioes_config").upsert({
      id: 1, drive_pasta_id: pastaId, ativo: !!pastaId && data.ativo, updated_by: userId, updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(`Não foi possível salvar (${error.message}). Confira se a migração 0144 foi aplicada.`);
    return { ok: true, pastaNome: nome };
  });

/** Chave JSON da conta de serviço Google (leitura do Drive fora do Lovable). Só admin. */
export const salvarChaveGoogleReunioes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ json: z.string().max(20_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    if (!(await papel(supabase, userId, "admin"))) throw new Error("Só administradores podem alterar a chave do Google.");
    const { salvarContaServico } = await import("@/lib/google-drive-leitura.server");
    return salvarContaServico(data.json, userId);
  });

/** Lê a pasta agora (mesma rotina do agendamento). */
export const importarReunioesAgora = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    await assertPosVenda(supabase);
    const { importarReunioesTldv } = await import("@/lib/posvenda-reunioes.server");
    return importarReunioesTldv();
  });

/** Liga manualmente uma reunião "a vincular" a um cliente da carteira e registra o contato. */
export const vincularReuniaoManual = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ reuniaoId: z.string().uuid(), carteiraId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertPosVenda(supabase);
    const { data: r, error } = await supabase.from("crm_posvenda_reunioes")
      .select("id, titulo, resumo, pendencias, realizada_em, contato_id").eq("id", data.reuniaoId).maybeSingle();
    if (error || !r) throw new Error(error?.message ?? "Reunião não encontrada.");
    const { error: e2 } = await supabase.from("crm_posvenda_reunioes").update({
      carteira_id: data.carteiraId, status: "vinculada", vinculo: "manual", vinculo_detalhe: null,
      vinculada_por: userId, vinculada_em: new Date().toISOString(),
    }).eq("id", data.reuniaoId);
    if (e2) throw new Error(e2.message);
    if (r.contato_id) await supabase.from("crm_posvenda_contatos").update({ carteira_id: data.carteiraId }).eq("id", r.contato_id);
    else {
      const { registrarContatoDaReuniao } = await import("@/lib/posvenda-reunioes.server");
      await registrarContatoDaReuniao(supabase, { ...r, carteira_id: data.carteiraId, pendencias: (r.pendencias ?? []) as Pendencia[] }, userId);
    }
    return { ok: true };
  });
