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
 * Navegação no Google Drive para vincular ao catálogo, sem cópia (migrações 0187 e 0188): abre uma pasta
 * (a do catálogo, ou a pasta Catalogo) com subpastas e arquivos, ou busca pelo nome em toda a pasta Catalogo.
 * Nunca sai da pasta Catalogo. `tipo` "foto" traz só imagem; "midia" traz foto, vídeo e PDF.
 * Cada arquivo vem com link assinado (6 h) para ver ou tocar pelo Gestão.
 */
export const navegarDriveCatalogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    catalogoId: z.string().uuid().nullable().optional(),
    pastaId: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/).nullable().optional(),
    termo: z.string().max(80).optional(),
    tipo: z.enum(["foto", "midia"]).default("foto"),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await exigirMenuCatalogo(supabase);
    const g = await import("@/lib/google-drive-leitura.server");
    if ((await g.modoDriveLeitura()).modo === "nenhum") {
      return { ok: false as const, motivo: "A leitura do Google Drive não está configurada (Configurações › Integrações › Google Drive).", caminho: [], itens: [], busca: false };
    }
    const { DRIVE_PASTA_CATALOGO } = await import("@/lib/instalacao");
    const { linkArquivoDrive } = await import("@/lib/instalacao-arquivos.server");
    const comLink = (lista: { id: string; nome: string; tipo: string; tamanho: number | null; pasta: boolean }[]) =>
      lista.map((f) => ({ ...f, url: f.pasta ? null : linkArquivoDrive(f.id) }));
    const termo = (data.termo ?? "").trim();
    if (termo) {
      const achados = await g.buscarArquivosDrive(DRIVE_PASTA_CATALOGO, termo, data.tipo);
      return { ok: true as const, motivo: null, caminho: [], itens: comLink(achados), busca: true };
    }
    let pasta = data.pastaId ?? null;
    if (!pasta && data.catalogoId) {
      const { data: c } = await supabase.from("instalacao_catalogos").select("drive_id").eq("id", data.catalogoId).maybeSingle();
      pasta = c?.drive_id ?? null;
    }
    pasta = pasta || DRIVE_PASTA_CATALOGO;
    const caminho = await g.caminhoAteRaiz(pasta, DRIVE_PASTA_CATALOGO);
    if (!caminho) throw new Error("Essa pasta não está dentro da pasta Catalogo do Drive.");
    const itens = await g.listarPastaDrive(pasta, data.tipo);
    return { ok: true as const, motivo: null, caminho, itens: comLink(itens), busca: false };
  });

/**
 * Vincula ao catálogo uma foto, vídeo ou PDF do Drive, sem cópia (migração 0188). Só aceita arquivo de dentro
 * da pasta Catalogo. Aparece em "Arquivos e fotos" do catálogo e no app do técnico.
 */
export const vincularArquivoDriveCatalogo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ catalogoId: z.string().uuid(), fileId: z.string().regex(/^[A-Za-z0-9_-]{10,200}$/) }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await exigirMenuCatalogo(supabase);
    const g = await import("@/lib/google-drive-leitura.server");
    const { DRIVE_PASTA_CATALOGO, caminhoAnexoDrive } = await import("@/lib/instalacao");
    const arq = await g.dadosArquivoDrive(data.fileId);
    if (!arq) throw new Error("Não encontrei esse arquivo no Drive.");
    if (!(arq.tipo.startsWith("image/") || arq.tipo.startsWith("video/") || arq.tipo === "application/pdf")) throw new Error("Escolha uma foto, um vídeo ou um PDF.");
    if (!(await g.arquivoDentroDaPasta(arq.id, DRIVE_PASTA_CATALOGO))) throw new Error("O arquivo precisa estar dentro da pasta Catalogo do Drive.");
    const { data: ja } = await supabase.from("instalacao_anexos").select("id").eq("catalogo_id", data.catalogoId).eq("drive_file_id", arq.id).maybeSingle();
    if (ja) return { ok: true as const, id: ja.id as string, nome: arq.nome, jaVinculado: true };
    // Grava com a sessão do usuário: a regra de acesso da tabela continua valendo.
    const { data: novo, error } = await supabase.from("instalacao_anexos")
      .insert({ catalogo_id: data.catalogoId, nome: arq.nome.slice(0, 200), path: caminhoAnexoDrive(data.catalogoId, arq.id), tipo: arq.tipo, drive_file_id: arq.id })
      .select("id").single();
    if (error) throw new Error(error.message);
    return { ok: true as const, id: novo.id as string, nome: arq.nome, jaVinculado: false };
  });

/** Link assinado (6 h) de um anexo vinculado do Drive, para abrir ou baixar pelo Gestão. */
export const linkAnexoDrive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ anexoId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await exigirMenuCatalogo(supabase);
    const { data: a, error } = await supabase.from("instalacao_anexos").select("drive_file_id").eq("id", data.anexoId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!a?.drive_file_id) throw new Error("Esse arquivo não é do Drive.");
    const { linkArquivoDrive } = await import("@/lib/instalacao-arquivos.server");
    return { url: linkArquivoDrive(a.drive_file_id) };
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
