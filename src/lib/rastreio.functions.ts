import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { linhasReconnect, minutosDesde, resumoFrota, resumoHistorico, veredito, NOME_PLATAFORMA, type PosicaoRastreio } from "@/lib/rastreio";

const PLAT = z.enum(["systemsat", "yuv"]);

async function assertMenu(supabase: any, slug: string, nome: string) {
  const { data, error } = await supabase.rpc("menu_liberado", { _slug: slug });
  if (error || data !== true) throw new Error(`Você não tem acesso a ${nome}.`);
}

// ------------------------------------------------------------------ Reconnect

/** Placas sem comunicar há 24 h ou mais, no formato padrão da importação de planilhas. */
export const buscarPlacasReconnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ plataforma: PLAT }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    const { data: ok, error } = await supabase.rpc("reconnect_allowed");
    if (error || ok !== true) throw new Error("Você não tem acesso ao Reconnect.");
    const { posicoesDaPlataforma } = await import("@/lib/rastreio.server");
    const posicoes = await posicoesDaPlataforma(data.plataforma, true);
    return { nome: `Conexão ${NOME_PLATAFORMA[data.plataforma]}`, plataforma: NOME_PLATAFORMA[data.plataforma], ...linhasReconnect(posicoes) };
  });

// ------------------------------------------------------------------ Teste do técnico (finalização da Central)

/**
 * Mesmo teste que o robô faz com o técnico (executarTeste: plataforma do cadastro, ignição, CAN esperada,
 * câmera), devolvido para a tela; o texto vai para as notas do chamado e a consulta fica registrada.
 */
export const consultarTesteEquipamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    placa: z.string().trim().max(20).nullish(),
    equipamento: z.string().trim().max(40).nullish(),
    tecnico: z.string().max(160).nullish(),
    ticketId: z.string().uuid().nullish(),
    chatId: z.string().max(120).nullish(),
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    const { data: ativo } = await supabase.rpc("is_active_staff");
    if (ativo !== true) throw new Error("Usuário sem acesso.");
    const placa = data.placa ? data.placa.toUpperCase().replace(/[^A-Z0-9]/g, "") : null;
    const equipamento = data.equipamento?.trim() || null;
    if (!placa && !equipamento) throw new Error("Informe a placa ou o ID do equipamento.");
    const { executarTeste } = await import("@/lib/teste-instalacao.server");
    const { montarResposta } = await import("@/lib/teste-instalacao");
    const { resultado, faltaAcesso } = await executarTeste({ placa, equipamento, retirado: null });
    const ras = resultado.rastreador;
    const v = ras ? veredito({ ultimaComunicacao: ras.ultimaEm } as PosicaoRastreio) : { veredito: resultado.semPosicao && !resultado.naoIdentificado ? "sem_comunicacao" : "nao_encontrado", minutos: null };
    const texto = montarResposta(resultado).replace(/_\*Teste automático\*_\s*/g, "").trim();
    const { registrarTeste } = await import("@/lib/rastreio.server");
    await registrarTeste({
      origem: "finalizacao",
      consulta: [placa, equipamento].filter(Boolean).join(" / "), plataforma: ras?.plataforma === "YUV" ? "yuv" : ras?.plataforma === "Systemsat" ? "systemsat" : null,
      placa, equipamento: resultado.equipamento, veredito: ras ? v.veredito : resultado.naoIdentificado ? "nao_encontrado" : resultado.erroRastreador && !resultado.semPosicao ? "erro" : v.veredito,
      ultimaComunicacao: ras?.ultimaEm ?? null, minutos: ras ? minutosDesde(ras.ultimaEm, new Date()) : null, ignicao: ras?.ignicao ?? null,
      texto, tecnico: data.tecnico, ticketId: data.ticketId, chatId: data.chatId, criadoPor: userId,
    });
    return { texto, veredito: v.veredito, plataforma: ras?.plataforma ?? null, ultimaEm: ras?.ultimaEm ?? null, erro: resultado.erroRastreador, faltaAcesso };
  });

// ------------------------------------------------------------------ Relatórios

export const relatorioComunicacaoFrota = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ atualizar: z.boolean().default(false) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase, "relatorios", "Relatórios");
    const { todasPosicoes } = await import("@/lib/rastreio.server");
    const r = await todasPosicoes({ forcar: data.atualizar });
    const { linhas, totais } = resumoFrota(r.posicoes);
    const unidades = r.posicoes.filter((p) => p.ativo).map((p) => ({
      plataforma: p.plataforma, cliente: p.cliente, placa: p.placa || p.identificador, equipamento: p.equipamento,
      ultimaComunicacao: p.ultimaComunicacao, ignicao: p.ignicao, endereco: p.endereco,
    }));
    return { linhas, totais, unidades, erros: r.erros, configuradas: r.configuradas, geradoEm: new Date().toISOString() };
  });

export const historicoPosicoes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    placa: z.string().trim().min(5).max(20),
    inicio: z.string().min(10).max(40),
    fim: z.string().min(10).max(40),
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertMenu(supabase, "relatorios", "Relatórios");
    const ini = Date.parse(data.inicio), fim = Date.parse(data.fim);
    if (!Number.isFinite(ini) || !Number.isFinite(fim) || fim <= ini) throw new Error("Período inválido.");
    if (fim - ini > 7 * 86_400_000) throw new Error("Escolha um período de até 7 dias.");
    const placa = data.placa.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const { historicoDaPlaca } = await import("@/lib/rastreio.server");
    const h = await historicoDaPlaca(placa, new Date(ini), new Date(fim));
    return { placa, resumo: resumoHistorico(h.pontos), pontos: h.pontos.slice(0, 5000), brutos: h.brutos };
  });
