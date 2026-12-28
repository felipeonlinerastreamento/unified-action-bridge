// Arquivo da pasta do Google Drive de um catálogo, servido pelo Gestão com link assinado (6 h).
// Aceita Range (pedaços), para o vídeo tocar e avançar sem baixar tudo.
// Assim abre para a equipe e para o app do técnico sem acesso à pasta no Drive.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/instalacao-arquivo")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const u = new URL(request.url);
        const f = u.searchParams.get("f") ?? "";
        const { linkConfere } = await import("@/lib/instalacao-arquivos.server");
        if (!linkConfere(f, u.searchParams.get("e"), u.searchParams.get("t"))) {
          return new Response("Link vencido ou inválido. Abra o arquivo de novo pelo catálogo.", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        try {
          const { baixarArquivoDrive } = await import("@/lib/google-drive-leitura.server");
          const a = await baixarArquivoDrive(f, request.headers.get("range"));
          const nome = a.nome.replace(/["\r\n]/g, "");
          const headers: Record<string, string> = {
            "Content-Type": a.tipo,
            "Content-Disposition": `${u.searchParams.get("baixar") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(nome)}`,
            "Cache-Control": "private, max-age=3600",
            "X-Content-Type-Options": "nosniff",
            // Vídeo: o navegador pede pedaços e começa a tocar sem baixar o arquivo inteiro.
            "Accept-Ranges": "bytes",
          };
          if (a.tamanho) headers["Content-Length"] = a.tamanho;
          if (a.faixa) headers["Content-Range"] = a.faixa;
          return new Response(a.corpo, { status: a.status, headers });
        } catch (e: any) {
          console.error("[instalacao-arquivo]", e?.message);
          return new Response(`Não foi possível abrir o arquivo: ${e?.message ?? "erro"}`, { status: 502, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
      },
    },
  },
});
