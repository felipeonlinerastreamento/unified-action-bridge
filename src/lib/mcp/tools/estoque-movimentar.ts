import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { rotuloSituacao } from "../../disponibilidade";
import { acharTecnico, camposDoMovimento, conferirMovimento, destinoDe, DESTINOS_CONECTOR } from "../../estoque-conector";
import { normStatus } from "../../estoque-kpis";
import { statusEstoqueNoSeuInstalador } from "../../seu-instalador.functions";
import { falha, resposta } from "./permissao";
import { clienteEstoque, equipamentoNoGsystem, itemDaDisponibilidade, nomeDoUsuario } from "./estoque-shared";
import { nomesDeTecnicos } from "./estoque-tecnicos";

export default defineTool({
  name: "estoque_movimentar",
  title: "Estoque: movimentar equipamento",
  description:
    "Muda a situação física de um ou mais equipamentos (série/IMEI) na Disponibilidade Física e grava o histórico com o nome de quem está conectado. " +
    "Situações: com_tecnico (enviado ao técnico; exige o técnico), entregue_base (técnico devolveu), em_manutencao, disponivel (liberado; exige chip) e descarte. " +
    "O que volta do campo passa por em_manutencao antes de ficar disponivel. Reservado e Instalado continuam só pela tela (chamado / menu Ações). " +
    "Antes de gravar, repita para o usuário as séries, a situação nova e o técnico, e grave depois que ele confirmar.",
  inputSchema: {
    series: z.array(z.string().trim().min(3).max(80)).min(1).max(20).describe("Séries/IMEIs dos equipamentos."),
    situacao: z.enum(DESTINOS_CONECTOR).describe("Situação nova."),
    tecnico: z.string().trim().max(120).optional().describe("Técnico que recebeu (obrigatório para com_tecnico)."),
    tecnico_confirmado: z
      .boolean()
      .optional()
      .describe("true só quando o usuário confirmou um nome de técnico que não está na lista de estoque_tecnicos."),
    cliente: z.string().trim().max(160).optional().describe("Cliente, quando o usuário disser."),
    observacao: z.string().trim().max(500).optional().describe("Observação do usuário (vai para o histórico)."),
  },
  annotations: { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false },
  handler: async (input, ctx) => {
    const c = await clienteEstoque(ctx);
    if ("error" in c) return falha(c.error);
    const para = destinoDe(input.situacao);
    if (!para) return falha(`Situação "${input.situacao}" não pode ser gravada pelo Claude.`);
    const userId = ctx.getUserId();
    const userNome = await nomeDoUsuario(c.supabase, userId);

    let tecnico = input.tecnico?.trim() || null;
    if (para === "com_tecnico") {
      if (!tecnico) return falha("Diga para qual técnico o equipamento foi enviado.");
      if (!input.tecnico_confirmado) {
        const { nomes } = await nomesDeTecnicos(c.supabase, userNome);
        const r = acharTecnico(tecnico, nomes);
        if (r.nome) tecnico = r.nome;
        else if (r.candidatos.length) return falha(`Qual destes técnicos? ${r.candidatos.join("; ")}. Nada foi gravado.`);
        else return falha(`Não achei o técnico "${tecnico}" na lista. Confirme o nome com o usuário e chame de novo com tecnico_confirmado = true. Nada foi gravado.`);
      }
    }

    const resultados: { serie: string; ok: boolean; de?: string; para?: string; motivo?: string }[] = [];
    const sincronizar: string[] = [];
    for (const serieFalada of [...new Set(input.series)]) {
      const atual = await itemDaDisponibilidade(c.supabase, serieFalada);
      const equip = !atual || (para === "disponivel" && !atual.chip) ? await equipamentoNoGsystem(c.supabase, serieFalada) : null;
      const chip = atual?.chip || equip?.raw?.Chip || null;
      const vinculado = !!equip && (normStatus(equip.raw?.Status) === "vinculado" || !!String(equip.raw?.Placa ?? "").trim());
      const motivo = conferirMovimento(atual, para, { tecnico, chip, noGsystem: !!equip, vinculadoPlaca: vinculado });
      if (motivo) {
        resultados.push({ serie: atual?.serie ?? serieFalada, ok: false, motivo });
        continue;
      }
      const campos = camposDoMovimento(para, { tecnico, cliente: input.cliente, observacao: input.observacao, userId, userNome, chip });
      let erro: string | null = null;
      if (atual) {
        const { data, error } = await c.supabase
          .from("estoque_disponibilidade")
          .update(campos)
          .eq("serie", atual.serie)
          .eq("situacao", atual.situacao)
          .select("serie");
        if (error) erro = error.message;
        else if (!data?.length) erro = "Mudou enquanto gravava; consulte de novo.";
      } else {
        const serie = String(equip.equipamento ?? equip.serie);
        const { error } = await c.supabase.from("estoque_disponibilidade").upsert(
          { serie, equipamento_codigo: equip.codigo, modelo: equip.raw?.Modelo ?? null, origem: "laboratorio", ...campos },
          { onConflict: "serie" },
        );
        if (error) erro = error.message;
      }
      const serie = atual?.serie ?? String(equip?.equipamento ?? equip?.serie ?? serieFalada);
      if (erro) resultados.push({ serie, ok: false, motivo: erro });
      else {
        resultados.push({ serie, ok: true, de: atual ? rotuloSituacao(atual.situacao) : "fora da disponibilidade", para: rotuloSituacao(para) });
        sincronizar.push(serie);
      }
    }

    // Mesmo comportamento da tela (SITUACOES_SINCRONIZADAS em disponibilidade-sync.ts): as situações da base
    // também vão para o estoque do Seu Instalador; técnico e entregue na base ele mesmo controla.
    let seu_instalador: unknown = undefined;
    if (sincronizar.length && ["em_manutencao", "disponivel", "descarte"].includes(para)) {
      try {
        seu_instalador = await statusEstoqueNoSeuInstalador(sincronizar, rotuloSituacao(para), input.observacao ?? null, userNome);
      } catch (e: any) {
        seu_instalador = `Gravado no Gestão, mas não no Seu Instalador: ${e?.message ?? "falha"}`;
      }
    }
    return resposta({
      gravados: resultados.filter((r) => r.ok).length,
      tecnico: para === "com_tecnico" ? tecnico : undefined,
      resultados,
      ...(seu_instalador !== undefined ? { seu_instalador } : {}),
    });
  },
});
