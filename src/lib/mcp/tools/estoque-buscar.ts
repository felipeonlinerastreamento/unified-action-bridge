import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { chaveSerie, rotuloSituacao, SITUACOES } from "../../disponibilidade";
import { nomeTecnico } from "../../estoque-conector";
import { falha, resposta } from "./permissao";
import { clienteEstoque, textoFiltro } from "./estoque-shared";

export default defineTool({
  name: "estoque_buscar",
  title: "Estoque: buscar equipamentos",
  description:
    "Procura equipamentos na Disponibilidade Física por série/IMEI, modelo, técnico, cliente ou observação, com filtro de situação. Se a série não estiver lá, procura no espelho do GSystem e avisa que ainda não foi liberada.",
  inputSchema: {
    texto: z.string().max(80).optional().describe("Série/IMEI, modelo, técnico, cliente ou trecho da observação."),
    situacao: z.enum(SITUACOES.map((s) => s.key) as [string, ...string[]]).optional().describe("Situação atual."),
    tecnico: z.string().max(80).optional().describe("Nome do técnico (busca parcial)."),
    limit: z.number().int().min(1).max(100).default(30),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    const t = textoFiltro(input.texto);
    const k = chaveSerie(t);
    let q = c.supabase
      .from("estoque_disponibilidade")
      .select("serie, modelo, chip, situacao, situacao_desde, tecnico_nome, cliente_nome, observacao, origem, liberado_por_nome")
      .order("situacao_desde", { ascending: false })
      .limit(input.limit ?? 30);
    if (input.situacao) q = q.eq("situacao", input.situacao);
    const tec = textoFiltro(input.tecnico);
    if (tec) q = q.ilike("tecnico_nome", `%${tec}%`);
    if (t) {
      const termos = [`serie.ilike.%${t}%`, `modelo.ilike.%${t}%`, `tecnico_nome.ilike.%${t}%`, `cliente_nome.ilike.%${t}%`, `observacao.ilike.%${t}%`];
      if (k && k !== t) termos.push(`serie.ilike.%${k}%`);
      q = q.or(termos.join(","));
    }
    const { data, error } = await q;
    if (error) return falha(error.message);
    const itens = ((data ?? []) as any[]).map((r) => ({ ...r, situacao_rotulo: rotuloSituacao(r.situacao) }));

    let no_gsystem: any[] = [];
    if (!itens.length && k.length >= 5) {
      const { data: g } = await c.supabase
        .from("gsystem_equipamentos")
        .select("codigo, equipamento, serie, raw")
        .or(`equipamento.ilike.%${k}%,serie.ilike.%${k}%`)
        .limit(10);
      no_gsystem = ((g ?? []) as any[]).map((e) => ({
        serie: e.equipamento ?? e.serie,
        modelo: e.raw?.Modelo ?? null,
        chip: e.raw?.Chip ?? null,
        status_gsystem: e.raw?.Status ?? null,
        placa: e.raw?.Placa ?? null,
        tecnico_gsystem: nomeTecnico(e.raw?.Tecnico) || null,
        aviso: "Fora da Disponibilidade Física: para usar, primeiro libere como Disponível (precisa de chip e não pode estar em placa).",
      }));
    }
    return resposta({ quantidade: itens.length, itens, ...(no_gsystem.length ? { no_gsystem } : {}) });
  },
});
