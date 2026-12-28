// App do técnico (Seu Instalador): envio de catálogo novo e das fotos/vídeos dele.
// POST { acao: "criar", tipo, maquina_tipo, maquina_marca, maquina_modelo, fabricante, modelo, titulo, descricao, tecnico }
// POST { acao: "url", catalogoId, nome, tipo, tamanho }      → endereço para enviar o arquivo direto ao armazenamento (PUT)
// POST { acao: "confirmar", catalogoId, path, nome, tipo }   → registra o anexo depois do envio
// POST { acao: "observar", catalogoId, arquivoId, texto, tecnico } → observação do técnico em um arquivo do catálogo
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/instalacao-catalogo-envio")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { chaveConfere } = await import("@/lib/seu-instalador-sync.server");
        if (!chaveConfere(request.headers.get("X-Integration-Key"), process.env["SEU_INSTALADOR_INTEGRATION_API_KEY"])) {
          return Response.json({ ok: false, error: "Chave inválida" }, { status: 401 });
        }
        const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
        if (!b || typeof b !== "object") return Response.json({ ok: false, error: "Corpo inválido" }, { status: 400 });
        const s = (v: unknown) => (typeof v === "string" ? v : "");
        const idOk = (v: unknown) => /^[0-9a-f-]{36}$/i.test(s(v));
        try {
          const m = await import("@/lib/instalacao-arquivos.server");
          if (b.acao === "criar") return Response.json({ ok: true, ...(await m.criarCatalogoDoApp(b)) });
          if (!idOk(b.catalogoId)) return Response.json({ ok: false, error: "Catálogo inválido" }, { status: 400 });
          if (b.acao === "url") return Response.json({ ok: true, ...(await m.urlEnvioArquivoApp(s(b.catalogoId), s(b.nome), s(b.tipo), Number(b.tamanho))) });
          if (b.acao === "confirmar") return Response.json({ ok: true, ...(await m.confirmarArquivoApp(s(b.catalogoId), s(b.path), s(b.nome), s(b.tipo) || null, s(b.tecnico) || null)) });
          if (b.acao === "observar") return Response.json({ ok: true, ...(await m.observarArquivoApp(s(b.catalogoId), s(b.arquivoId), b.texto, s(b.tecnico) || null)) });
          return Response.json({ ok: false, error: "Ação inválida" }, { status: 400 });
        } catch (e: any) {
          return Response.json({ ok: false, error: e?.message ?? "Falha no envio" }, { status: 400 });
        }
      },
    },
  },
});
