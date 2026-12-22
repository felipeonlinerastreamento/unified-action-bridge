import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser } from "../supabase";
import { falha, resposta } from "./permissao";
import { SITUACAO_CLIENTE_LABEL, type SituacaoCliente } from "@/lib/contratos-gsystem";

const SITUACOES = ["assinado", "escaneado", "sem_assinatura", "a_ler", "sem_contrato"] as const;

/**
 * Contratos anexados nos clientes do GSystem (mesmos dados da barra GSystem na aba Contratos).
 * acao "ler": uma rodada de leitura (só GET no GSystem; grava apenas o espelho de leitura, não cria contratos).
 * acao "resumo": quantos clientes têm contrato assinado, sem assinatura ou nenhum, e a lista de uma situação.
 * Não importa para a lista de Contratos: isso fica no botão da tela (admin/gestor).
 */
export default defineTool({
  name: "contratos_gsystem",
  title: "Contratos: anexos de contrato no GSystem",
  description:
    "Lê os contratos anexados no cadastro dos clientes do GSystem e diz quais clientes têm contrato assinado, escaneado (conferir), sem assinatura, " +
    "ainda não lido ou nenhum contrato. acao=ler faz uma rodada de leitura (~25 s; repita enquanto faltam > 0; atualizar_lista=true na primeira para buscar a lista nova no GSystem). " +
    "acao=resumo devolve os totais dos clientes ativos da carteira do Pós-venda e, com situacao, a lista desses clientes. Não cria nem altera contratos.",
  inputSchema: {
    acao: z.enum(["ler", "resumo"]).describe("ler = rodada de leitura; resumo = totais e lista."),
    atualizar_lista: z.boolean().optional().describe("Só em acao=ler: busca de novo a lista de anexos e clientes no GSystem."),
    situacao: z.enum(SITUACOES).optional().describe("Só em acao=resumo: lista os clientes desta situação."),
    limite: z.number().int().min(1).max(500).optional().describe("Máximo de clientes na lista (padrão 100)."),
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  handler: async (input, ctx) => {
    if (!ctx.isAuthenticated()) return falha("Não autenticado");
    const supabase: any = supabaseForUser(ctx);
    const { data: ok, error } = await supabase.rpc("contratos_allowed");
    if (error || ok !== true) return falha("Sem acesso a Contratos no Gestão Online.");
    const srv = await import("@/lib/contratos-gsystem.server");
    try {
      if (input.acao === "ler") return resposta(await srv.rodadaContratosGsystem({ atualizarLista: !!input.atualizar_lista, limiteMs: 25_000 }));
      const r = await srv.resumoContratosGsystem();
      const lista = input.situacao
        ? r.linhas.filter((l) => l.situacao === input.situacao).slice(0, input.limite ?? 100).map((l) => ({
          cliente: l.nome, documento: l.documento, codigo_gsystem: l.cliente_key, na_carteira: l.na_carteira, contrato_no_cadastro: l.contrato_cadastro,
          documentos: l.documentos.map((d) => ({ nome: d.nome, tipo: d.tipo, assinatura: d.assinatura, evidencia: d.evidencia, anexado_em: d.data })),
        }))
        : undefined;
      const { linhas: _l, ...totais } = r;
      return resposta({
        ...totais,
        rotulos: Object.fromEntries(SITUACOES.map((s) => [s, SITUACAO_CLIENTE_LABEL[s as SituacaoCliente]])),
        ...(lista ? { situacao: input.situacao, total_na_situacao: r.linhas.filter((l) => l.situacao === input.situacao).length, clientes: lista } : {}),
      });
    } catch (e: any) {
      return falha(`Não consegui ler os contratos do GSystem: ${String(e?.message ?? e).slice(0, 300)}`);
    }
  },
});
