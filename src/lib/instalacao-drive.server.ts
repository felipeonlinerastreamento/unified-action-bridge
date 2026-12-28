// Catálogo × Google Drive: lê a pasta Catalogo e cria os catálogos das pastas novas (Tipo / Marca / Modelo).
// Chamado pelo botão "Atualizar do Drive" e pela rotina de hora em hora (pg_cron `catalogo-drive`, migração 0184).
import { arvorePastas, catalogoDaPastaDrive, DRIVE_PASTA_CATALOGO, linkPastaDrive } from "@/lib/instalacao";

const adminDb = async (): Promise<any> => (await import("@/integrations/supabase/client.server")).supabaseAdmin;

/** Os que já existem só têm caminho e link atualizados; o que foi editado na tela fica como está. */
export async function sincronizarCatalogosDoDrive(): Promise<{ ok: true; novos: number; atualizados: number; pastas: number } | { ok: false; motivo: string }> {
  const { modoDriveLeitura, listarSubpastas } = await import("@/lib/google-drive-leitura.server");
  const modo = await modoDriveLeitura();
  if (modo.modo === "nenhum") {
    return { ok: false as const, motivo: "A leitura do Google Drive não está configurada. Um admin cadastra a conta de serviço Google em Configurações › Integrações › Google Drive e compartilha a pasta Catalogo com o e-mail dela." };
  }
  const pastas = await listarSubpastas(DRIVE_PASTA_CATALOGO);
  const db = await adminDb();
  const { data: existentes, error } = await db.from("instalacao_catalogos").select("id, drive_id, link, drive_caminho").not("drive_id", "is", null);
  if (error) throw new Error(error.message);
  const ja = new Map(((existentes ?? []) as { drive_id: string; link: string | null; drive_caminho: string | null }[]).map((e) => [e.drive_id, e]));
  let novos = 0, atualizados = 0;
  for (const a of arvorePastas(pastas, DRIVE_PASTA_CATALOGO)) {
    const c = catalogoDaPastaDrive(a.partes, a.temSubpastas);
    if (!c) continue;
    const caminho = a.partes.join(" / ");
    const atual = ja.get(a.id);
    if (atual) {
      if (atual.link === linkPastaDrive(a.id) && atual.drive_caminho === caminho) continue;
      await db.from("instalacao_catalogos").update({ link: linkPastaDrive(a.id), drive_caminho: caminho }).eq("drive_id", a.id);
      atualizados++;
    } else {
      const { error: e } = await db.from("instalacao_catalogos").insert({ ...c, link: linkPastaDrive(a.id), drive_id: a.id, drive_caminho: caminho, origem: "drive", created_by: null });
      if (!e) novos++;
    }
  }
  return { ok: true as const, novos, atualizados, pastas: pastas.length };
}
