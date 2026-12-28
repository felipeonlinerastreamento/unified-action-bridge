// Catálogos de instalação para o app do técnico do Seu Instalador (somente leitura).
// Mesma chave da integração com o Seu Instalador (X-Integration-Key). Só catálogos ativos; nada das
// instalações feitas (cliente, placa) sai daqui.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/instalacao-catalogos")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { chaveConfere } = await import("@/lib/seu-instalador-sync.server");
        if (!chaveConfere(request.headers.get("X-Integration-Key"), process.env["SEU_INSTALADOR_INTEGRATION_API_KEY"])) {
          return Response.json({ ok: false, error: "Chave inválida" }, { status: 401 });
        }
        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          const { data, error } = await (supabaseAdmin as any).from("instalacao_catalogos")
            .select("id, tipo, maquina_tipo, maquina_marca, maquina_modelo, fabricante, modelo, titulo, descricao, link, updated_at, padrao, origem, enviado_por")
            .eq("ativo", true).order("titulo", { ascending: true }).limit(5000);
          if (error) throw error;
          return Response.json({ ok: true, catalogos: data ?? [] }, { headers: { "Cache-Control": "private, max-age=60" } });
        } catch (e: any) {
          console.error("[instalacao-catalogos]", e?.message);
          return Response.json({ ok: false, error: "Falha ao ler os catálogos" }, { status: 500 });
        }
      },
    },
  },
});
