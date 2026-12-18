import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { financeClient, fail, ok } from "./financeiro-shared";
import { caminhoLeitura, encurtarResposta, RECURSOS_GSYSTEM } from "@/lib/gsystem-leitura";

const recursos = Object.keys(RECURSOS_GSYSTEM) as [string, ...string[]];

export default defineTool({
  name: "gsystem_consultar",
  title: "GSystem: consultar (só leitura)",
  description:
    "Lê dados do GSystem pela integração do Gestão Online, só com GET (nada é criado, alterado ou apagado). Recursos: " +
    Object.entries(RECURSOS_GSYSTEM).map(([k, r]) => `${k} — ${r.descricao}${r.filtros ? ` Filtros: ${r.filtros.join(", ")}.` : ""}`).join(" ") +
    " Listas vêm em páginas (limite até 100; use o cursor devolvido para a próxima). Textos muito longos, como arquivos, vêm cortados. " +
    "Para mensalidade por placa de um cliente, prefira financeiro_mensalidades_placas.",
  inputSchema: {
    recurso: z.enum(recursos).describe("Qual leitura fazer."),
    chave: z.string().max(120).optional().describe("Código do registro (ou CPF/CNPJ em faturas e clientes)."),
    filtros: z.record(z.string().max(40), z.string().max(120)).optional().describe("Filtros aceitos pelo recurso (veja a descrição)."),
    cursor: z.string().max(500).optional().describe("Cursor da próxima página, devolvido pela consulta anterior."),
    limite: z.number().int().min(1).max(100).optional().describe("Itens por página (padrão 50)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  handler: async (input, ctx) => {
    const c = await financeClient(ctx);
    if ("error" in c) return fail(c.error);
    const pedido = caminhoLeitura(input);
    if ("erro" in pedido) return fail(pedido.erro);
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    try {
      const res: any = await gsystemApiFetch(pedido.caminho, "GET");
      const proximo = Array.isArray(res) ? null : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? null);
      return ok({ recurso: input.recurso, proximo_cursor: proximo, dados: encurtarResposta(res) });
    } catch (e: any) {
      return fail(`GSystem não respondeu a leitura: ${String(e?.message ?? e).slice(0, 300)}`);
    }
  },
});
