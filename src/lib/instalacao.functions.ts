// Aplicações › Instalação: sincronização dos catálogos com a pasta do Google Drive (migração 0180).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { arvorePastas, catalogoDaPastaDrive, DRIVE_PASTA_CATALOGO, linkPastaDrive } from "@/lib/instalacao";

const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

/**
 * Lê a pasta Catalogo do Drive e cria os catálogos das pastas novas (Tipo / Marca / Modelo).
 * Os que já existem só têm caminho e link atualizados; o que foi editado na tela fica como está.
 * Precisa da conta de serviço Google (CRM › Pós-venda › Reuniões) com acesso à pasta.
 */
export const sincronizarCatalogosDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    const { data: pode } = await supabase.rpc("menu_liberado", { _slug: "instalacao" });
    if (pode !== true) throw new Error("Você não tem acesso ao menu Instalação.");
    const { modoDriveLeitura, listarSubpastas } = await import("@/lib/google-drive-leitura.server");
    const modo = await modoDriveLeitura();
    if (modo.modo === "nenhum") {
      return { ok: false as const, motivo: "A leitura do Google Drive não está configurada. Um admin cadastra a conta de serviço Google em CRM › Pós-venda › Reuniões e compartilha a pasta Catalogo com o e-mail dela." };
    }
    const pastas = await listarSubpastas(DRIVE_PASTA_CATALOGO);
    const db = await adminDb();
    const { data: existentes, error } = await db.from("instalacao_catalogos").select("id, drive_id").not("drive_id", "is", null);
    if (error) throw new Error(error.message);
    const ja = new Set(((existentes ?? []) as { drive_id: string }[]).map((e) => e.drive_id));
    let novos = 0, atualizados = 0;
    for (const a of arvorePastas(pastas, DRIVE_PASTA_CATALOGO)) {
      const c = catalogoDaPastaDrive(a.partes, a.temSubpastas);
      if (!c) continue;
      const caminho = a.partes.join(" / ");
      if (ja.has(a.id)) {
        await db.from("instalacao_catalogos").update({ link: linkPastaDrive(a.id), drive_caminho: caminho }).eq("drive_id", a.id);
        atualizados++;
      } else {
        const { error: e } = await db.from("instalacao_catalogos").insert({ ...c, link: linkPastaDrive(a.id), drive_id: a.id, drive_caminho: caminho, origem: "drive", created_by: null });
        if (!e) novos++;
      }
    }
    return { ok: true as const, novos, atualizados, pastas: pastas.length };
  });

/**
 * Arquivos do catálogo: os da pasta do Google Drive (abrem pelo Gestão, sem precisar de acesso ao Drive) e os anexados aqui.
 */
export const arquivosCatalogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ catalogoId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: pode } = await supabase.rpc("menu_liberado", { _slug: "instalacao" });
    if (pode !== true) throw new Error("Você não tem acesso ao menu Catálogo.");
    const { arquivosDoCatalogo } = await import("@/lib/instalacao-arquivos.server");
    return arquivosDoCatalogo(data.catalogoId);
  });
