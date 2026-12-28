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
