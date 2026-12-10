import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { acharTecnico } from "../../estoque-conector";
import { tecnicosDoSeuInstalador } from "../../seu-instalador.functions";
import { falha, resposta } from "./permissao";
import { clienteEstoque, nomeDoUsuario } from "./estoque-shared";

/** Técnicos conhecidos: cadastro do Seu Instalador + nomes já usados no estoque. */
export async function nomesDeTecnicos(supabase: any, userName: string): Promise<{ nomes: string[]; aviso?: string }> {
  const nomes: string[] = [];
  let aviso: string | undefined;
  try {
    nomes.push(...(await tecnicosDoSeuInstalador(userName)));
  } catch (e: any) {
    aviso = `Lista do Seu Instalador indisponível: ${e?.message ?? "erro"}`;
  }
  const { data } = await supabase.from("estoque_disponibilidade").select("tecnico_nome").not("tecnico_nome", "is", null).limit(2000);
  for (const r of (data ?? []) as any[]) if (r.tecnico_nome) nomes.push(String(r.tecnico_nome));
  return { nomes: [...new Set(nomes.map((n) => n.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR")), aviso };
}

export default defineTool({
  name: "estoque_tecnicos",
  title: "Estoque: técnicos",
  description: "Lista os técnicos conhecidos (cadastro do Seu Instalador e nomes já usados no estoque). Com `nome`, diz qual técnico corresponde ao nome falado.",
  inputSchema: {
    nome: z.string().max(80).optional().describe("Nome falado pelo usuário, para achar o técnico certo."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    const { nomes, aviso } = await nomesDeTecnicos(c.supabase, await nomeDoUsuario(c.supabase, ctx.getUserId()));
    if (input.nome) {
      const r = acharTecnico(input.nome, nomes);
      return resposta({ procurado: input.nome, tecnico: r.nome, candidatos: r.candidatos, ...(aviso ? { aviso } : {}) });
    }
    return resposta({ tecnicos: nomes, ...(aviso ? { aviso } : {}) });
  },
});
