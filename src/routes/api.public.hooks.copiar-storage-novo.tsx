import { createFileRoute } from "@tanstack/react-router";
import { safeEqual, unauthorizedCronResponse } from "@/lib/cron-auth.server";

/**
 * TEMPORÁRIO (migração para o Supabase próprio): copia os arquivos do Storage atual para o
 * projeto novo, um lote por chamada. Só aceita quem envia, no cabeçalho x-copia-token, a mesma
 * chave service_role do projeto novo (secret NOVO_SUPABASE_SERVICE_ROLE_KEY). Remover depois da virada.
 * Corpo: { cursor?: CursorCopia | null, limite?: number, pular?: boolean, desde?: ISO } (pular: salta o item atual; desde: só arquivos novos/alterados a partir da data).
 */
export const Route = createFileRoute("/api/public/hooks/copiar-storage-novo")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { novoSupabase, rodadaCopiaStorage } = await import("@/lib/copia-storage.server");
        const { chave } = novoSupabase();
        if (!chave || !safeEqual(request.headers.get("x-copia-token") ?? "", chave)) return unauthorizedCronResponse();
        const body = (await request.json().catch(() => ({}))) as { cursor?: unknown; limite?: number; pular?: boolean; desde?: string };
        const limite = Math.max(1, Math.min(200, Number(body.limite) || 20));
        try {
          const r = await rodadaCopiaStorage((body.cursor as any) ?? null, limite, 20000, body.pular === true, typeof body.desde === "string" ? body.desde : null);
          return Response.json(r);
        } catch (e) {
          return Response.json({ ok: false, erro: e instanceof Error ? e.message : String(e) }, { status: 500 });
        }
      },
    },
  },
});
