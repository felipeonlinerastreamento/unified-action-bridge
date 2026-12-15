import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { semAcento } from "../../estoque-conector";
import { falha, resposta } from "./permissao";
import { clienteEstoque, textoFiltro } from "./estoque-shared";

export default defineTool({
  name: "estoque_entrada_acessorio",
  title: "Estoque: entrada de acessórios",
  description:
    "Registra a entrada (compra/recebimento) de unidades de um acessório e soma no saldo, com nota, fornecedor e custo quando o usuário disser. " +
    "Segue a regra da tela: quem tem o menu Estoque liberado registra entrada. Antes de gravar, repita o acessório e a quantidade e grave depois que o usuário confirmar.",
  inputSchema: {
    acessorio: z.string().trim().min(2).max(120).describe("Nome do acessório (como em estoque_acessorios)."),
    quantidade: z.number().int().min(1).max(100000),
    nota_fiscal: z.string().trim().max(60).optional(),
    fornecedor: z.string().trim().max(160).optional(),
    custo_unitario: z.number().min(0).max(1000000).optional(),
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Data da entrada (padrão: hoje)."),
    observacao: z.string().trim().max(500).optional(),
  },
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    const b = textoFiltro(input.acessorio);
    const { data: lista, error: e1 } = await c.supabase.from("accessory_catalog").select("id, name, saldo").eq("ativo", true).ilike("name", `%${b}%`).limit(10);
    if (e1) return falha(e1.message);
    const achados = (lista ?? []) as any[];
    const exato = achados.filter((a) => semAcento(a.name) === semAcento(input.acessorio));
    const escolhido = exato.length === 1 ? exato[0] : achados.length === 1 ? achados[0] : null;
    if (!escolhido) {
      return falha(achados.length ? `Qual acessório? ${achados.map((a) => a.name).join("; ")}. Nada foi gravado.` : "Acessório não encontrado. Nada foi gravado.");
    }
    const { data, error } = await c.supabase.rpc("registrar_entrada_acessorio", {
      _accessory: escolhido.id,
      _quantidade: input.quantidade,
      _data: input.data ?? null,
      _nota_fiscal: input.nota_fiscal ?? null,
      _fornecedor: input.fornecedor ?? null,
      _custo_unitario: input.custo_unitario ?? null,
      _observacao: input.observacao ?? null,
    });
    if (error) return falha(error.message);
    return resposta({ acessorio: escolhido.name, quantidade: input.quantidade, saldo_antes: data?.saldo_antes, saldo_depois: data?.saldo_depois });
  },
});
