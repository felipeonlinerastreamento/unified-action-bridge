import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { financeClient, fail, ok } from "./financeiro-shared";
import { chaveNome, linhaMensalidade, resumoMensalidades, veiculoDoCliente } from "@/lib/gsystem-mensalidades";

// Só leitura: faz apenas GET /veiculos no GSystem e lê fin_clientes com o cliente do usuário (RLS do Financeiro).
const TEMPO_MAX_MS = 25_000;

async function resolverCliente(sb: any, termo: string) {
  const digitos = termo.replace(/\D/g, "");
  let q = sb.from("fin_clientes").select("nome, documento, gsystem_key").limit(10);
  if (digitos.length === 11 || digitos.length === 14) q = q.eq("documento", digitos);
  else if (/^\d+$/.test(termo.trim())) q = q.eq("gsystem_key", termo.trim());
  else q = q.ilike("nome", `%${termo.trim()}%`);
  const { data, error } = await q;
  if (error) return { error: error.message };
  const lista = (data ?? []) as { nome: string | null; documento: string | null; gsystem_key: string | null }[];
  if (!lista.length) return { error: `Cliente "${termo}" não encontrado no Financeiro.` };
  const exato = lista.filter((c) => chaveNome(c.nome) === chaveNome(termo));
  const escolhidos = exato.length === 1 ? exato : lista;
  if (escolhidos.length > 1) return { error: "Mais de um cliente com esse nome.", candidatos: escolhidos };
  return { cliente: escolhidos[0] };
}

export default defineTool({
  name: "financeiro_mensalidades_placas",
  title: "Financeiro: mensalidade por placa (GSystem)",
  description:
    "Lê no GSystem o cadastro dos veículos e devolve, por placa, a mensalidade, plano, periodicidade, dia de vencimento e status, " +
    "com o total mensal das placas ativas. Informe o cliente (nome, CPF/CNPJ ou código do GSystem) e/ou uma lista de placas. Só leitura.",
  inputSchema: {
    cliente: z.string().max(120).optional().describe("Nome, CPF/CNPJ ou código do cliente no GSystem."),
    placas: z.array(z.string().max(10)).max(50).optional().describe("Placas a consultar (opcional se informar o cliente)."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  handler: async (input, ctx) => {
    const c = await financeClient(ctx);
    if ("error" in c) return fail(c.error);
    if (!input.cliente?.trim() && !input.placas?.length) return fail("Informe o cliente ou as placas.");
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    const { findVeiculoByPlaca, listFrom } = await import("@/lib/estoque-vinculos.server");
    const veiculos: any[] = [];
    const avisos: string[] = [];
    let cliente: { nome: string | null; documento: string | null; gsystem_key: string | null } | null = null;

    if (input.cliente?.trim()) {
      const r: any = await resolverCliente(c.supabase, input.cliente);
      if (r.error) return r.candidatos ? ok({ erro: r.error, candidatos: r.candidatos }) : fail(r.error);
      cliente = r.cliente;
      const alvo = { key: cliente!.gsystem_key, nome: cliente!.nome };
      // Lista paginada de veículos (Limit=100 + Cursor), filtrando os do cliente; com limite de tempo.
      const inicio = Date.now();
      let cursor: string | undefined;
      let completo = false;
      for (let pagina = 0; pagina < 300; pagina++) {
        if (Date.now() - inicio > TEMPO_MAX_MS) break;
        const qs = new URLSearchParams({ Limit: "100" });
        if (cursor) qs.set("Cursor", cursor);
        const res: any = await gsystemApiFetch(`/veiculos?${qs.toString()}`);
        const lista = listFrom(res);
        veiculos.push(...lista.filter((v) => veiculoDoCliente(v, alvo)));
        cursor = Array.isArray(res) ? undefined : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? undefined);
        if (!cursor || !lista.length) { completo = true; break; }
      }
      if (!completo) avisos.push("A leitura da lista de veículos do GSystem passou do tempo; pode faltar placa. Consulte informando as placas.");
    }

    for (const p of input.placas ?? []) {
      const v = await findVeiculoByPlaca(p);
      if (v) veiculos.push(v);
      else avisos.push(`Placa ${p} não encontrada no GSystem.`);
    }

    const resumo = resumoMensalidades(veiculos.map(linhaMensalidade));
    if (resumo.sem_valor.length) avisos.push(`Sem mensalidade no cadastro: ${resumo.sem_valor.join(", ")}.`);
    return ok({ cliente, ...resumo, avisos });
  },
});
