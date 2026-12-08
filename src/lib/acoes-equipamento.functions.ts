// Ações de equipamento na conversa (menu Ações da Central): instalação, retirada e manutenção.
// Grava no GSystem (veículo novo, placa, chip) e no Estoque do Gestão (espelho, histórico de vínculos,
// Disponibilidade Física) e deixa uma nota interna na conversa. Seu Instalador: ainda não (sem OS ligada).
// Regras puras em acoes-equipamento.ts.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  SITUACAO_APOS, notaDaAcao, placaNormal, placaValida, validarVeiculoNovo, type EquipamentoResumo, type VeiculoNovoForm,
} from "@/lib/acoes-equipamento";

function lista(res: any): any[] {
  if (Array.isArray(res)) return res;
  return res?.Items ?? res?.items ?? res?.Data ?? res?.data ?? [];
}

function nomeCliente(c: any): string | null {
  if (!c) return null;
  if (typeof c === "object") return String(c.DisplayName ?? c.Nome ?? "") || null;
  return String(c);
}

/** Placa no GSystem: existe? de qual cliente? quais equipamentos já estão nela? */
export const consultarPlacaAcao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ placa: z.string().min(5).max(12) }).parse)
  .handler(async ({ data }) => {
    const { findVeiculoByPlaca, equipId } = await import("@/lib/estoque-vinculos.server");
    if (!placaValida(data.placa)) throw new Error("Placa inválida.");
    const v = await findVeiculoByPlaca(data.placa);
    if (!v) return { existe: false as const, placa: placaNormal(data.placa) };
    return {
      existe: true as const,
      placa: placaNormal(v.Placa ?? data.placa),
      codigo: String(v.Codigo ?? v.Key ?? v.Id ?? ""),
      cliente: nomeCliente(v.Cliente),
      equipamento: equipId(v.Equipamento) || null,
      secundario: equipId(v.EquipamentoSecundario) || null,
      modelo: [v.Marca, v.Modelo].filter(Boolean).join(" ") || null,
    };
  });

/** Busca equipamentos no espelho do GSystem pela série, com a situação da Disponibilidade Física. */
export const buscarEquipamentosAcao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ texto: z.string().max(60).default(""), series: z.array(z.string().max(60)).max(12).optional() }).parse)
  .handler(async ({ data, context }): Promise<EquipamentoResumo[]> => {
    const sb = context.supabase as any;
    let q = sb.from("gsystem_equipamentos").select("codigo, serie, equipamento, raw").limit(20);
    if (data.series?.length) {
      const ors = data.series.flatMap((s) => { const v = s.replace(/[^0-9A-Za-z-]/g, ""); return v ? [`equipamento.eq.${v}`, `serie.eq.${v}`] : []; }).join(",");
      if (!ors) return [];
      q = q.or(ors);
    } else {
      const t = data.texto.replace(/[^0-9A-Za-z-]/g, "");
      if (t.length < 3) return [];
      q = q.or(`equipamento.ilike.%${t}%,serie.ilike.%${t}%`);
    }
    const { data: eqs, error } = await q;
    if (error) throw new Error(error.message);
    const series = (eqs ?? []).map((e: any) => String(e.equipamento ?? e.serie ?? ""));
    const { data: disp } = series.length
      ? await sb.from("estoque_disponibilidade").select("serie, situacao").in("serie", series)
      : { data: [] };
    const sit = new Map<string, string>((disp ?? []).map((d: any) => [String(d.serie), String(d.situacao)]));
    return (eqs ?? []).map((e: any) => {
      const serie = String(e.equipamento ?? e.serie ?? "");
      const chip = e.raw?.Chip && String(e.raw.Chip).trim() ? String(e.raw.Chip) : null;
      return { codigo: Number(e.codigo), serie, modelo: e.raw?.Modelo ?? null, chip, placa: e.raw?.Placa ?? null, situacao: sit.get(serie) ?? null };
    });
  });

/** Chips livres em Estoque › Chips (para vincular a um equipamento sem chip ou trocar o chip). */
export const chipsLivresAcao = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ texto: z.string().max(30).default("") }).parse)
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    let q = sb.from("estoque_chips").select("iccid, numero, operadora, fornecedor, status").is("equipamento_codigo", null).limit(30);
    const t = data.texto.replace(/\D/g, "");
    if (t.length >= 3) q = q.or(`iccid.ilike.%${t}%,numero.ilike.%${t}%`);
    const { data: chips, error } = await q;
    if (error) throw new Error(error.message);
    return (chips ?? []).filter((c: any) => !/cancel|bloque|vincul/i.test(String(c.status ?? "")));
  });

/** Listas do cadastro de veículo do GSystem: planos e tipos. */
export const opcoesVeiculoNovo = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    const [planos, tipos] = await Promise.all([
      gsystemApiFetch("/planos").catch(() => []),
      gsystemApiFetch("/veiculos/tipos").catch(() => []),
    ]);
    return {
      planos: lista(planos)
        .filter((p: any) => p?.Status !== false)
        .map((p: any) => ({ codigo: Number(p.Codigo), nome: String(p.DisplayName ?? p.Nome ?? p.Codigo) }))
        .filter((p) => Number.isInteger(p.codigo)),
      tipos: lista(tipos).map((t: any) => String(typeof t === "object" ? t.Nome ?? t.DisplayName ?? "" : t)).filter(Boolean),
    };
  });

const veiculoNovoSchema = z.object({
  clienteDoc: z.string().max(20), plano: z.string().max(10), periodicidade: z.string().max(3), diaVencimento: z.string().max(3),
  mensalidade: z.string().max(15), tipo: z.string().max(60), placa: z.string().max(12), marca: z.string().max(60),
  modelo: z.string().max(80), cor: z.string().max(40), anoFabricacao: z.string().max(4), anoModelo: z.string().max(4),
  renavam: z.string().max(20), chassi: z.string().max(25),
});

/**
 * Grava a ação. Ordem: veículo novo (se precisar) → chip → placa. Se uma etapa falhar depois de outra já
 * gravada no GSystem, a resposta diz o que já ficou feito (nada é desfeito sozinho).
 */
export const executarAcaoEquipamento = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      tipo: z.enum(["instalacao", "retirada", "troca_equipamento", "troca_chip", "reparo"]),
      chatId: z.string().uuid().nullable().optional(),
      placa: z.string().max(12).default(""),
      codigo: z.number().int().positive().nullable().optional(),
      codigoAntigo: z.number().int().positive().nullable().optional(),
      chip: z.string().max(30).default(""),
      veiculoNovo: veiculoNovoSchema.nullable().optional(),
      descricao: z.string().max(1000).default(""),
    }).parse,
  )
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    const { vincularPlacaCore, vincularChipCore, findVeiculoByPlaca } = await import("@/lib/estoque-vinculos.server");
    const { data: prof } = await sb.from("profiles").select("name").eq("user_id", context.userId).maybeSingle();
    const autor = prof?.name ?? "Equipe";
    const feito: string[] = [];
    const placa = placaNormal(data.placa);

    const equipamento = async (codigo: number | null | undefined, rotulo: string) => {
      if (!codigo) throw new Error(`Escolha o ${rotulo}.`);
      const { data: eq } = await sb.from("gsystem_equipamentos").select("codigo, serie, equipamento, raw").eq("codigo", codigo).maybeSingle();
      if (!eq) throw new Error(`${rotulo[0].toUpperCase()}${rotulo.slice(1)} não encontrado no espelho do GSystem.`);
      const raw = eq.raw ?? {};
      return { codigo, serie: String(eq.equipamento ?? eq.serie ?? ""), modelo: raw.Modelo ?? null, chip: raw.Chip && String(raw.Chip).trim() ? String(raw.Chip) : null };
    };
    const disponibilidade = async (e: { codigo: number; serie: string; modelo: string | null }, situacao: string, cliente: string | null, chip: string | null) => {
      await (supabaseAdmin as any).from("estoque_disponibilidade").upsert({
        serie: e.serie, equipamento_codigo: e.codigo, modelo: e.modelo, chip, situacao,
        cliente_nome: cliente, observacao: `${situacao === "instalado" ? "Instalado" : "Retirado"} na placa ${placa} pela conversa (${autor})`,
        updated_by: context.userId, updated_at: new Date().toISOString(),
      }, { onConflict: "serie" });
    };
    const nota = async (texto: string) => {
      if (!data.chatId) return;
      await sb.from("zapi_messages").insert({
        chat_id: data.chatId, from_me: true, is_whisper: true, whisper_author: context.userId, sent_by_user_id: context.userId, text: texto, status: "sent",
      });
    };

    try {
      if (data.tipo === "reparo") {
        if (!data.descricao.trim()) throw new Error("Descreva o reparo.");
        await nota(notaDaAcao({ tipo: "reparo", placa: placa || null, descricao: data.descricao, autor }));
        return { ok: true, feito: ["Reparo registrado na conversa."] };
      }

      if (data.tipo === "troca_chip") {
        const e = await equipamento(data.codigo, "equipamento");
        if (!data.chip) throw new Error("Escolha o chip novo.");
        await vincularChipCore(sb, context.userId, { codigo: String(e.codigo), chip: data.chip, substituir: true });
        feito.push(`Chip trocado no equipamento ${e.serie}.`);
        await nota(notaDaAcao({ tipo: "troca_chip", placa: placa || null, serie: e.serie, chip: data.chip, chipAntigo: e.chip, descricao: data.descricao, autor }));
        return { ok: true, feito };
      }

      if (!placaValida(placa)) throw new Error("Placa inválida.");
      let veiculo = await findVeiculoByPlaca(placa);
      let veiculoCriado = false;

      // Retirada (e a parte "sai" da troca): só desvincula o equipamento da placa; o chip continua nele.
      let antigo: Awaited<ReturnType<typeof equipamento>> | null = null;
      if (data.tipo === "retirada" || data.tipo === "troca_equipamento") {
        if (!veiculo) throw new Error(`Placa ${placa} não encontrada no GSystem.`);
        antigo = await equipamento(data.codigoAntigo, "equipamento que sai");
        await vincularPlacaCore(sb, context.userId, { codigo: String(antigo.codigo), placa, operacao: "desvincular" });
        feito.push(`${antigo.serie} desvinculado da placa ${placa} no GSystem.`);
        await disponibilidade(antigo, SITUACAO_APOS.retirado, nomeCliente(veiculo.Cliente), antigo.chip);
        feito.push(`${antigo.serie} ficou como "Com o técnico" no Estoque.`);
      }

      if (data.tipo === "retirada") {
        await nota(notaDaAcao({ tipo: "retirada", placa, cliente: nomeCliente(veiculo!.Cliente), serie: antigo!.serie, chip: antigo!.chip, descricao: data.descricao, autor }));
        return { ok: true, feito };
      }

      // Instalação (e a parte "entra" da troca).
      const novo = await equipamento(data.codigo, "equipamento");
      if (!novo.chip && !data.chip) throw new Error("Equipamento sem chip: escolha um chip para vincular.");
      if (!veiculo) {
        if (!data.veiculoNovo) throw new Error(`Placa ${placa} não existe no GSystem: preencha o cadastro do veículo.`);
        const v = validarVeiculoNovo({ ...(data.veiculoNovo as VeiculoNovoForm), placa });
        if (!v.ok) throw new Error(`Cadastro do veículo: confira ${v.erros.join(", ")}.`);
        let cli: any = null;
        try {
          const r = await gsystemApiFetch(`/clientes/${encodeURIComponent(v.doc)}`);
          cli = Array.isArray(r) ? r[0] : lista(r)[0] ?? r;
        } catch { /* não encontrado */ }
        const codCliente = Number(cli?.Codigo);
        if (!Number.isInteger(codCliente) || codCliente < 1) {
          throw new Error(`Cliente com CPF/CNPJ ${v.doc} não encontrado no GSystem. Cadastre o cliente lá antes.`);
        }
        await gsystemApiFetch("/veiculos", "POST", { ...v.corpo, Cliente: codCliente });
        veiculoCriado = true;
        feito.push(`Veículo ${placa} cadastrado no GSystem (${nomeCliente(cli) ?? "cliente " + codCliente}).`);
        veiculo = await findVeiculoByPlaca(placa);
        if (!veiculo) throw new Error("O GSystem criou o veículo, mas ele ainda não aparece na busca. Tente vincular de novo em instantes.");
      }
      let chip = novo.chip;
      if (!chip) {
        await vincularChipCore(sb, context.userId, { codigo: String(novo.codigo), chip: data.chip });
        chip = data.chip.replace(/\D/g, "");
        feito.push(`Chip ${chip} vinculado ao equipamento ${novo.serie}.`);
      }
      await vincularPlacaCore(sb, context.userId, { codigo: String(novo.codigo), placa, operacao: "vincular" });
      feito.push(`${novo.serie} vinculado à placa ${placa} no GSystem.`);
      const cliente = nomeCliente(veiculo.Cliente);
      await disponibilidade(novo, SITUACAO_APOS.instalado, cliente, chip);
      feito.push(`${novo.serie} ficou como "Instalado" no Estoque.`);
      await nota(notaDaAcao({
        tipo: data.tipo, placa, cliente, serie: novo.serie, serieAntiga: antigo?.serie ?? null, chip, descricao: data.descricao, veiculoCriado, autor,
      }));
      return { ok: true, feito };
    } catch (e: any) {
      const msg = String(e?.message ?? e).slice(0, 500);
      if (feito.length) throw new Error(`${msg}\n\nJá ficou feito: ${feito.join(" ")}`);
      throw new Error(msg);
    }
  });
