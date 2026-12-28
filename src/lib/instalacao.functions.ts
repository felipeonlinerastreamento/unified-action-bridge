// Aplicações › Instalação: sincronização dos catálogos com a pasta do Google Drive (migração 0180).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";


/**
 * Lê a pasta Catalogo do Drive e cria os catálogos das pastas novas (Tipo / Marca / Modelo).
 * Os que já existem só têm caminho e link atualizados; o que foi editado na tela fica como está.
 * Precisa da conta de serviço Google (Configurações › Integrações › Google Drive) com acesso à pasta.
 */
export const sincronizarCatalogosDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    const { data: pode } = await supabase.rpc("menu_liberado", { _slug: "instalacao" });
    if (pode !== true) throw new Error("Você não tem acesso ao menu Instalação.");
    const { sincronizarCatalogosDoDrive } = await import("@/lib/instalacao-drive.server");
    return sincronizarCatalogosDoDrive();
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

async function exigirMenuCatalogo(supabase: any) {
  const { data: pode } = await supabase.rpc("menu_liberado", { _slug: "instalacao" });
  if (pode !== true) throw new Error("Você não tem acesso ao menu Catálogo.");
}

/**
 * Fotos do Google Drive para escolher como foto do catálogo (migração 0186): as imagens da pasta do catálogo
 * ou, com `termo`, as que têm o termo no nome em toda a pasta Catalogo. Cada uma vem com link assinado (6 h).
 */
export const imagensDriveParaFoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ catalogoId: z.string().uuid().nullable().optional(), termo: z.string().max(80).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await exigirMenuCatalogo(supabase);
    const { modoDriveLeitura, buscarImagensDrive } = await import("@/lib/google-drive-leitura.server");
    if ((await modoDriveLeitura()).modo === "nenhum") {
      return { ok: false as const, motivo: "A leitura do Google Drive não está configurada (Configurações › Integrações › Google Drive).", imagens: [] };
    }
    const { DRIVE_PASTA_CATALOGO } = await import("@/lib/instalacao");
    let pastaId: string | null = null;
    if (data.catalogoId) {
      const { data: c } = await supabase.from("instalacao_catalogos").select("drive_id").eq("id", data.catalogoId).maybeSingle();
      pastaId = c?.drive_id ?? null;
    }
    const lista = await buscarImagensDrive({ raizId: DRIVE_PASTA_CATALOGO, pastaId, termo: data.termo ?? null });
    const { linkArquivoDrive } = await import("@/lib/instalacao-arquivos.server");
    return { ok: true as const, motivo: null, daPasta: !data.termo && !!pastaId, imagens: lista.map((f) => ({ ...f, url: linkArquivoDrive(f.id) })) };
  });

/** Grava a foto do catálogo como um arquivo do Drive (sem copiar). Só aceita imagem de dentro da pasta Catalogo. */
export const definirFotoDriveCatalogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ catalogoId: z.string().uuid(), fileId: z.string().min(10).max(200).regex(/^[A-Za-z0-9_-]+$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await exigirMenuCatalogo(supabase);
    const { dadosArquivoDrive, arquivoDentroDaPasta } = await import("@/lib/google-drive-leitura.server");
    const { DRIVE_PASTA_CATALOGO, ehImagemDrive, camposFotoCatalogo } = await import("@/lib/instalacao");
    const arq = await dadosArquivoDrive(data.fileId);
    if (!arq) throw new Error("Não encontrei esse arquivo no Drive.");
    if (!ehImagemDrive(arq.tipo)) throw new Error("Escolha uma imagem (foto).");
    if (!(await arquivoDentroDaPasta(arq.id, DRIVE_PASTA_CATALOGO))) throw new Error("A foto precisa estar dentro da pasta Catalogo do Drive.");
    // Grava com a sessão do usuário: a regra de acesso da tabela continua valendo.
    const { error } = await supabase.from("instalacao_catalogos").update(camposFotoCatalogo({ driveId: arq.id })).eq("id", data.catalogoId);
    if (error) throw new Error(error.message);
    return { ok: true as const, nome: arq.nome };
  });

/** Links assinados (6 h) das fotos do Drive que estão em catálogos, para a lista e a busca. */
export const linksFotosDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ ids: z.array(z.string().max(200)).max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await exigirMenuCatalogo(supabase);
    if (!data.ids.length) return {} as Record<string, string>;
    // Só assina o que de fato é foto de algum catálogo.
    const { data: linhas, error } = await supabase.from("instalacao_catalogos").select("foto_drive_id").in("foto_drive_id", data.ids);
    if (error) throw new Error(error.message);
    const { linkArquivoDrive } = await import("@/lib/instalacao-arquivos.server");
    const mapa: Record<string, string> = {};
    for (const l of (linhas ?? []) as { foto_drive_id: string }[]) mapa[l.foto_drive_id] = linkArquivoDrive(l.foto_drive_id);
    return mapa;
  });
