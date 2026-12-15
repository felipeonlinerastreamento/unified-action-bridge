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
  .handler(async ({ data, context }) => {
    const { findVeiculoByPlaca, equipId } = await import("@/lib/estoque-vinculos.server");
    if (!placaValida(data.placa)) throw new Error("Placa inválida.");
    let v = await findVeiculoByPlaca(data.placa, { completarPelaLista: true });
    if (!v) return { existe: false as const, placa: placaNormal(data.placa) };
    // A lista do GSystem pode vir sem o equipamento: busca o detalhe do veículo pelo código.
    const cod = v.Codigo ?? v.Key ?? v.Id;
    if (!v.Equipamento && cod != null) {
      try {
        const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
        const det: any = await gsystemApiFetch(`/veiculos/${encodeURIComponent(String(cod))}`);
        const d = Array.isArray(det) ? det[0] : det?.Data ?? det?.data ?? det;
        if (d && typeof d === "object") v = { ...v, ...d };
      } catch { /* fica com o que a lista trouxe */ }
    }
    // O equipamento pode vir como código interno, série ou objeto: acha a série no espelho do Estoque.
    const resolver = async (e: any): Promise<string | null> => {
      if (e == null || e === "") return null;
      const ids = (typeof e === "object" ? [e.Equipamento, e.Serie, e.DisplayName, e.Codigo] : [e])
        .map((x) => String(x ?? "").trim()).filter(Boolean);
      const limpos = ids.map((x) => x.replace(/[^0-9A-Za-z-]/g, "")).filter(Boolean);
      const ors = limpos.flatMap((x) => [`equipamento.eq.${x}`, `serie.eq.${x}`, ...(/^\d{1,12}$/.test(x) ? [`codigo.eq.${x}`] : [])]);
      if (ors.length) {
        const { data: r } = await (context.supabase as any).from("gsystem_equipamentos").select("equipamento, serie").or(ors.join(",")).limit(1);
        const achado = r?.[0];
        if (achado) return String(achado.equipamento ?? achado.serie ?? "") || null;
      }
      return equipId(e) || null;
    };
    return {
      existe: true as const,
      placa: placaNormal(v.Placa ?? data.placa),
      codigo: String(cod ?? ""),
      situacao: v.Status ? String(v.Status) : null,
      cliente: nomeCliente(v.Cliente),
      equipamento: await resolver(v.Equipamento),
      secundario: await resolver(v.EquipamentoSecundario),
      modelo: [v.Marca, v.Modelo].filter(Boolean).map((x: any) => (typeof x === "object" ? x.DisplayName ?? x.Nome ?? "" : x)).filter(Boolean).join(" ") || null,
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
      const ors = data.series.flatMap((s) => { const v = s.replace(/[^0-9A-Za-z-]/g, ""); return v ? [`equipamento.eq.${v}`, `serie.eq.${v}`, ...(/^\d{1,12}$/.test(v) ? [`codigo.eq.${v}`] : [])] : []; }).join(",");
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
      // Placa nova: o operador informa só marca/modelo; o cadastro fica pendente para Atendimentos completar.
      marcaModelo: z.string().max(120).default(""),
      clienteDoc: z.string().max(20).default(""),
      clienteNome: z.string().max(200).default(""),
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
      // Instalação é sempre placa nova: não consulta o GSystem; vai para o cadastro pendente.
      let veiculo = data.tipo === "instalacao" ? null : await findVeiculoByPlaca(placa);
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
        // Placa nova: não grava no GSystem agora. Fica pendente; ao finalizar a conversa o protocolo fica
        // "A resolver" e, em Atendimentos, alguém completa os dados comerciais e envia (enviarCadastroPendente).
        if (!data.marcaModelo.trim()) throw new Error(`Placa ${placa} não existe no GSystem: informe a marca e o modelo do veículo.`);
        if (!novo.chip && !data.chip) throw new Error("Equipamento sem chip: escolha um chip para vincular.");
        const { error: insErr } = await sb.from("cadastros_veiculo_pendentes").insert({
          chat_id: data.chatId ?? null, placa, marca_modelo: data.marcaModelo.trim(), equipamento_codigo: novo.codigo,
          equipamento_serie: novo.serie, chip: novo.chip ? null : data.chip.replace(/\D/g, ""),
          cliente_doc: data.clienteDoc.replace(/\D/g, "") || null, cliente_nome: data.clienteNome.trim() || null,
          observacao: data.descricao.trim() || null, criado_por: context.userId,
        });
        if (insErr) {
          if (/duplicate|unique/i.test(insErr.message)) throw new Error(`Já existe um cadastro pendente para a placa ${placa}.`);
          throw new Error(insErr.message);
        }
        feito.push(`Cadastro da placa ${placa} (${data.marcaModelo.trim()}) com o equipamento ${novo.serie} ficou pendente.`);
        feito.push('Ao finalizar esta conversa, o protocolo fica "A resolver"; em Atendimentos, complete os dados e envie ao GSystem.');
        await nota([
          `🔧 Instalação em placa nova — registrado por ${autor}`,
          `Placa: ${placa} · ${data.marcaModelo.trim()}${data.clienteNome ? ` · ${data.clienteNome}` : ""}`,
          `Equipamento: ${novo.serie}${novo.chip ? ` · chip ${novo.chip}` : data.chip ? ` · chip ${data.chip}` : ""}`,
          data.descricao.trim() ? `Obs.: ${data.descricao.trim()}` : "",
          'Cadastro pendente: ao finalizar, o protocolo fica "A resolver" para completar os dados e enviar ao GSystem.',
        ].filter(Boolean).join("\n"));
        return { ok: true, feito };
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


/** Cadastro de veículo pendente ligado ao protocolo (para o bloco em Atendimentos). */
export const cadastroPendenteDoTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ ticketId: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const { data: rows, error } = await sb.from("cadastros_veiculo_pendentes").select("*").eq("ticket_id", data.ticketId).order("criado_em", { ascending: false });
    if (error) throw new Error(error.message);
    return rows ?? [];
  });

/**
 * Completa o cadastro pendente e envia ao GSystem: cria o veículo (plano, periodicidade, mensalidade…),
 * vincula o chip (se faltava) e o equipamento à placa, marca "Instalado" no Estoque e comenta no protocolo.
 */
export const enviarCadastroPendente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), form: veiculoNovoSchema }).parse)
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
    const { vincularPlacaCore, vincularChipCore, findVeiculoByPlaca } = await import("@/lib/estoque-vinculos.server");
    const { data: p, error } = await sb.from("cadastros_veiculo_pendentes").select("*").eq("id", data.id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!p) throw new Error("Cadastro pendente não encontrado.");
    if (p.status !== "pendente") throw new Error("Esse cadastro já foi enviado ou cancelado.");
    const { data: prof } = await sb.from("profiles").select("name").eq("user_id", context.userId).maybeSingle();
    const autor = prof?.name ?? "Equipe";
    const feito: string[] = [];
    const v = validarVeiculoNovo({ ...(data.form as VeiculoNovoForm), placa: p.placa });
    if (!v.ok) throw new Error(`Confira: ${v.erros.join(", ")}.`);
    try {
      let veiculo = await findVeiculoByPlaca(p.placa);
      if (!veiculo) {
        let cli: any = null;
        try {
          const r = await gsystemApiFetch(`/clientes/${encodeURIComponent(v.doc)}`);
          cli = Array.isArray(r) ? r[0] : lista(r)[0] ?? r;
        } catch { /* não encontrado */ }
        const codCliente = Number(cli?.Codigo);
        if (!Number.isInteger(codCliente) || codCliente < 1) throw new Error(`Cliente com CPF/CNPJ ${v.doc} não encontrado no GSystem. Cadastre o cliente lá antes.`);
        await gsystemApiFetch("/veiculos", "POST", { ...v.corpo, Cliente: codCliente });
        feito.push(`Veículo ${p.placa} cadastrado no GSystem.`);
        veiculo = await findVeiculoByPlaca(p.placa);
        if (!veiculo) throw new Error("O GSystem criou o veículo, mas ele ainda não aparece na busca. Tente enviar de novo em instantes.");
      } else {
        feito.push(`Veículo ${p.placa} já existia no GSystem.`);
      }
      const { data: eq } = await sb.from("gsystem_equipamentos").select("codigo, equipamento, serie, raw").eq("codigo", p.equipamento_codigo).maybeSingle();
      const chipAtual = eq?.raw?.Chip && String(eq.raw.Chip).trim() ? String(eq.raw.Chip) : null;
      let chip = chipAtual;
      if (!chipAtual) {
        if (!p.chip) throw new Error("Equipamento sem chip e nenhum chip informado.");
        await vincularChipCore(sb, context.userId, { codigo: String(p.equipamento_codigo), chip: p.chip });
        chip = p.chip;
        feito.push(`Chip ${p.chip} vinculado ao equipamento ${p.equipamento_serie}.`);
      }
      const atual = String(veiculo.Equipamento?.Equipamento ?? veiculo.Equipamento?.Serie ?? veiculo.Equipamento ?? "");
      if (atual !== p.equipamento_serie) {
        await vincularPlacaCore(sb, context.userId, { codigo: String(p.equipamento_codigo), placa: p.placa, operacao: "vincular" });
      }
      feito.push(`${p.equipamento_serie} vinculado à placa ${p.placa}.`);
      await (supabaseAdmin as any).from("estoque_disponibilidade").upsert({
        serie: p.equipamento_serie, equipamento_codigo: p.equipamento_codigo, modelo: eq?.raw?.Modelo ?? null, chip, situacao: "instalado",
        cliente_nome: nomeCliente(veiculo.Cliente), observacao: `Instalado na placa ${p.placa} (cadastro completado por ${autor})`,
        updated_by: context.userId, updated_at: new Date().toISOString(),
      }, { onConflict: "serie" });
      await sb.from("cadastros_veiculo_pendentes").update({
        status: "enviado", dados: data.form, erro: null, enviado_por: context.userId, enviado_em: new Date().toISOString(),
      }).eq("id", p.id);
      if (p.ticket_id) {
        await sb.from("ticket_comments").insert({
          ticket_id: p.ticket_id, user_id: context.userId, comment_type: "comentario",
          content: `Cadastro enviado ao GSystem por ${autor}: ${feito.join(" ")}`,
        });
      }
      return { ok: true, feito };
    } catch (e: any) {
      const msg = String(e?.message ?? e).slice(0, 500);
      await sb.from("cadastros_veiculo_pendentes").update({ erro: msg, dados: data.form }).eq("id", p.id);
      throw new Error(feito.length ? `${msg}\n\nJá ficou feito: ${feito.join(" ")}` : msg);
    }
  });

/** Cancela um cadastro pendente (não mexe no GSystem). */
export const cancelarCadastroPendente = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }).parse)
  .handler(async ({ data, context }) => {
    const sb = context.supabase as any;
    const { error } = await sb.from("cadastros_veiculo_pendentes").update({ status: "cancelado" }).eq("id", data.id).eq("status", "pendente");
    if (error) throw new Error(error.message);
    return { ok: true };
  });
