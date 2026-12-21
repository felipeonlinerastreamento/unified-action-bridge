import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { DOMINIO_PUBLICO } from "@/lib/public-url";
import { aplicarVariaveis, CLIENTE_AVULSO, comandoServeModelo, formatarTelefone, INTERVALO_PADRAO_S, intervaloValido, MAX_EQUIPAMENTOS_POR_ENVIO, mensagensDoComando, numeroParaSms, partesSms } from "@/lib/configurador";

async function assertConfigurador(supabase: any) {
  const { data, error } = await supabase.rpc("configurador_allowed");
  if (error) throw new Error(`Configurador ainda não está pronto no banco (${error.message}).`);
  if (data !== true) throw new Error("Você não tem acesso ao Configurador.");
}

async function ehGestor(supabase: any, userId: string) {
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  return (data ?? []).some((r: any) => r.role === "admin" || r.role === "gestor");
}

export interface EquipamentoConfigurador {
  equipamento: string;
  /** Código do equipamento no GSystem (usado para achar a placa do veículo). */
  codigo: string | null;
  serie: string | null;
  modelo: string | null;
  cliente: string | null;
  statusGsystem: string | null;
  numero: string | null;
  operadora: string | null;
  ultimoEnvio: { situacao: string; em: string } | null;
}

/** Equipamentos do estoque (espelho do GSystem) com o número do chip ligado (estoque_chips.equipamento_gsystem). */
async function carregarEquipamentos(): Promise<EquipamentoConfigurador[]> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as any;
  const pagina = async (tabela: string, campos: string, filtro?: (q: any) => any) => {
    const linhas: any[] = [];
    for (let de = 0; ; de += 1000) {
      let q = db.from(tabela).select(campos).range(de, de + 999);
      if (filtro) q = filtro(q);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      linhas.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    return linhas;
  };
  const [equips, chips] = await Promise.all([
    pagina("gsystem_equipamentos", "equipamento, serie, raw"),
    pagina("estoque_chips", "numero, operadora, equipamento_gsystem", (q) => q.not("equipamento_gsystem", "is", null)),
  ]);
  const chipPor = new Map<string, any>();
  for (const c of chips) if (c.equipamento_gsystem && c.numero) chipPor.set(String(c.equipamento_gsystem), c);
  return equips
    .filter((e) => e.equipamento)
    .map((e) => {
      const c = chipPor.get(String(e.equipamento));
      const raw = e.raw ?? {};
      return {
        equipamento: String(e.equipamento),
        codigo: raw.Codigo != null ? String(raw.Codigo) : null,
        serie: e.serie ?? null,
        modelo: raw.Modelo ?? null,
        cliente: raw.Cliente ?? null,
        statusGsystem: raw.Status ?? null,
        numero: c ? numeroParaSms(c.numero) : null,
        operadora: c?.operadora ?? null,
        ultimoEnvio: null,
      };
    });
}

export const acessoConfigurador = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    try {
      await assertConfigurador(supabase);
    } catch (e) {
      return { ok: false, erro: e instanceof Error ? e.message : String(e) };
    }
    return { ok: true, gestor: await ehGestor(supabase, userId) };
  });

/** Lista de equipamentos com filtros (busca por IMEI/série/cliente/número, modelo, status no GSystem). */
export const equipamentosConfigurador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    busca: z.string().max(200).optional(),
    modelos: z.array(z.string().max(80)).max(50).optional(),
    status: z.array(z.string().max(40)).max(10).optional(),
    soComNumero: z.boolean().optional(),
    limite: z.number().int().min(1).max(2000).optional(),
    /** Códigos/IMEIs/séries dos equipamentos cujas placas (veículos do GSystem) batem com a busca. */
    idsPorPlaca: z.array(z.string().max(80)).max(3000).optional(),
  }).parse)
  .handler(async ({ data, context }) => {
    const { supabase } = context as any;
    await assertConfigurador(supabase);
    const todos = await carregarEquipamentos();
    const n = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const termos = n(data.busca).split(/[\s,;]+/).filter(Boolean);
    const porPlaca = new Set((data.idsPorPlaca ?? []).map((x) => x.trim().toLowerCase()));
    const filtrados = todos.filter((e) => {
      if (data.soComNumero && !e.numero) return false;
      if (data.modelos?.length && !data.modelos.includes(e.modelo ?? "")) return false;
      if (data.status?.length && !data.status.includes(e.statusGsystem ?? "")) return false;
      if (!termos.length) return true;
      if (porPlaca.size && [e.codigo, e.equipamento, e.serie].some((x) => x && porPlaca.has(String(x).trim().toLowerCase()))) return true;
      const alvo = n([e.equipamento, e.serie, e.cliente, e.numero, e.modelo].join(" "));
      // Vários IMEIs/séries colados: basta um bater (permite colar uma lista).
      return termos.length > 1 && termos.every((t) => /^\d{5,}$/.test(t)) ? termos.some((t) => alvo.includes(t)) : termos.every((t) => alvo.includes(t));
    });
    const limite = data.limite ?? 500;
    const lista = filtrados.slice(0, limite);
    // Último envio de cada equipamento da página.
    if (lista.length) {
      const { data: ult } = await supabase.from("cfg_envios").select("equipamento, situacao, created_at")
        .in("equipamento", lista.map((e) => e.equipamento)).order("created_at", { ascending: false }).limit(5000);
      const vistos = new Map<string, { situacao: string; em: string }>();
      for (const u of (ult ?? []) as any[]) if (!vistos.has(u.equipamento)) vistos.set(u.equipamento, { situacao: u.situacao, em: u.created_at });
      for (const e of lista) e.ultimoEnvio = vistos.get(e.equipamento) ?? null;
    }
    const modelos = [...new Set(todos.map((e) => e.modelo).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b));
    const status = [...new Set(todos.map((e) => e.statusGsystem).filter(Boolean) as string[])].sort();
    return { equipamentos: lista, total: filtrados.length, comNumero: filtrados.filter((e) => e.numero).length, modelos, status };
  });

/** Situação da conta: configurada, saldo de SMS e (para admin/gestor) o endereço do webhook. */
export const situacaoConfigurador = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context as any;
    await assertConfigurador(supabase);
    const { credenciaisSms, testarConexao, historicoConexao, tokenWebhook } = await import("@/lib/configurador.server");
    const c = await credenciaisSms();
    const gestor = await ehGestor(supabase, userId);
    let saldo: number | null = null, validade: string | null = null, erroSaldo: string | null = null;
    if (c.usuario && c.senha) {
      const t = await testarConexao();
      ({ saldo, validade } = t);
      erroSaldo = t.erro;
    }
    const hist = await historicoConexao();
    const conexao = {
      estado: !(c.usuario && c.senha) ? "nao_configurado" : erroSaldo ? "erro" : "conectado",
      mensagem: erroSaldo,
      verificadoEm: new Date().toISOString(),
      ...hist,
    } as const;
    let webhook: string | null = null, tipoSms = 2;
    if (gestor) {
      const t = await tokenWebhook();
      webhook = t ? `${DOMINIO_PUBLICO}/api/public/hooks/configurador-sms?t=${t}` : null;
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { data } = await (supabaseAdmin as any).from("cfg_sms_config").select("tipo_sms").eq("id", 1).maybeSingle();
      tipoSms = Number(data?.tipo_sms ?? 2);
    }
    return {
      configurado: !!(c.usuario && c.senha), origem: c.origem, usuario: gestor ? c.usuario : null,
      saldo, validade, erroSaldo, gestor, webhook, tipoSms, conexao,
    };
  });

export const salvarAjustesConfigurador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ usuario: z.string().max(200), senha: z.string().max(200).optional(), tipoSms: z.number().int().min(0).max(2) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertConfigurador(supabase);
    if (!(await ehGestor(supabase, userId))) throw new Error("Só admin e gestor alteram a conta da SMSMarket.");
    const { salvarCredenciaisSms } = await import("@/lib/configurador.server");
    await salvarCredenciaisSms(data.usuario, data.senha ?? null, userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await (supabaseAdmin as any).from("cfg_sms_config").update({ tipo_sms: data.tipoSms, updated_by: userId, updated_at: new Date().toISOString() }).eq("id", 1);
    return { ok: true };
  });

const entradaEnvio = z.object({
  equipamentos: z.array(z.string().min(1).max(80)).max(MAX_EQUIPAMENTOS_POR_ENVIO).default([]),
  /** Telefones digitados (fora do cadastro do estoque), com DDD. */
  numeros: z.array(z.string().min(1).max(40)).max(MAX_EQUIPAMENTOS_POR_ENVIO).default([]),
  comandoId: z.string().uuid().optional(),
  texto: z.string().max(4000).optional(),
}).refine((d) => d.equipamentos.length + d.numeros.length > 0, { message: "Escolha os equipamentos ou digite os telefones." });

async function gravarEIniciar(supabase: any, linhas: any[]) {
  const ids: string[] = [];
  for (let i = 0; i < linhas.length; i += 500) {
    const { data: ins, error } = await supabase.from("cfg_envios").insert(linhas.slice(i, i + 500)).select("id, etapa");
    if (error) throw new Error(`Não foi possível registrar o envio (${error.message}).`);
    ids.push(...(ins ?? []).filter((r: any) => r.etapa === 1).map((r: any) => r.id));
  }
  const { processarFila, rodarFilaEmSegundoPlano } = await import("@/lib/configurador.server");
  // A primeira etapa sai agora (o usuário vê o resultado); as seguintes saem em segundo plano no intervalo.
  const r = await processarFila({ ids, limite: ids.length });
  rodarFilaEmSegundoPlano();
  return r;
}

/**
 * Envia um comando (pronto ou texto livre; uma linha = um SMS, em sequência com o intervalo) aos equipamentos
 * escolhidos. Número, modelo e cliente vêm do servidor (não do navegador). Equipamento sem número ou comando de
 * outro modelo fica de fora, com o motivo.
 */
export const enviarComandoConfigurador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(entradaEnvio.parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertConfigurador(supabase);
    let comando: any = null;
    if (data.comandoId) {
      comando = (await supabase.from("cfg_comandos").select("id, nome, modelo, conteudo, intervalo_segundos, ativo").eq("id", data.comandoId).maybeSingle()).data;
      if (!comando || !comando.ativo) throw new Error("Comando não encontrado ou desativado.");
    }
    const mensagens = mensagensDoComando(comando?.conteudo ?? data.texto ?? "");
    if (!mensagens.length) throw new Error("Escolha um comando ou digite o texto do SMS.");
    const intervalo = intervaloValido(comando?.intervalo_segundos ?? INTERVALO_PADRAO_S);
    const todos = await carregarEquipamentos();
    const por = new Map(todos.map((e) => [e.equipamento, e]));
    const { data: prof } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();
    const { modoTesteAtivo } = await import("@/lib/modo-teste.server");
    const modoTeste = modoTesteAtivo();
    const loteId = crypto.randomUUID();
    const agora = new Date().toISOString();
    const pulados: { equipamento: string; motivo: string }[] = [];
    const linhas: any[] = [];
    let equipamentos = 0;
    for (const id of [...new Set(data.equipamentos)]) {
      const e = por.get(id);
      if (!e) { pulados.push({ equipamento: id, motivo: "Equipamento não encontrado no estoque" }); continue; }
      if (!e.numero) { pulados.push({ equipamento: id, motivo: "Sem número do chip" }); continue; }
      if (comando && !comandoServeModelo(comando.modelo, e.modelo)) { pulados.push({ equipamento: id, motivo: `Comando é do modelo ${comando.modelo}` }); continue; }
      const sequenciaId = crypto.randomUUID();
      equipamentos++;
      mensagens.forEach((m, i) => linhas.push({
        lote_id: loteId, sequencia_id: sequenciaId, etapa: i + 1, etapas: mensagens.length, intervalo_segundos: intervalo,
        agendado_para: i === 0 ? agora : null, modo_teste: modoTeste,
        equipamento: e.equipamento, serie: e.serie, modelo: e.modelo, cliente: e.cliente, numero: e.numero,
        comando_id: comando?.id ?? null, comando_nome: comando?.nome ?? null, conteudo: aplicarVariaveis(m, e).slice(0, 1000),
        situacao: "pendente", created_by: userId, created_by_nome: prof?.name ?? null,
      }));
    }
    // Telefones digitados: sem equipamento do estoque; o número fica como identificação e o cliente "Fora do cadastro".
    for (const bruto of [...new Set(data.numeros)]) {
      const numero = numeroParaSms(bruto);
      if (!numero) { pulados.push({ equipamento: bruto, motivo: "Telefone inválido (use DDD + número)" }); continue; }
      if (linhas.some((l) => l.numero === numero)) continue;
      const id = formatarTelefone(numero);
      const sequenciaId = crypto.randomUUID();
      equipamentos++;
      mensagens.forEach((m, i) => linhas.push({
        lote_id: loteId, sequencia_id: sequenciaId, etapa: i + 1, etapas: mensagens.length, intervalo_segundos: intervalo,
        agendado_para: i === 0 ? agora : null, modo_teste: modoTeste,
        equipamento: id, serie: null, modelo: null, cliente: CLIENTE_AVULSO, numero,
        comando_id: comando?.id ?? null, comando_nome: comando?.nome ?? null,
        conteudo: aplicarVariaveis(m, { equipamento: id, serie: null, modelo: null, numero }).slice(0, 1000),
        situacao: "pendente", created_by: userId, created_by_nome: prof?.name ?? null,
      }));
    }
    const partes = linhas.reduce((t, l) => t + partesSms(l.conteudo).partes, 0);
    if (!linhas.length) return { loteId, enviados: 0, falhas: 0, pulados, erroGeral: null as string | null, partes, equipamentos, etapas: mensagens.length, intervalo };
    const r = await gravarEIniciar(supabase, linhas);
    return { loteId, ...r, pulados, partes, equipamentos, etapas: mensagens.length, intervalo };
  });

/**
 * Reenvia a sequência de cada equipamento escolhido: a partir da primeira etapa que falhou (ou inteira, se nenhuma
 * falhou), com o número atual do chip. Cria registros novos (o histórico fica).
 */
export const reenviarConfigurador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ sequencias: z.array(z.string().uuid()).min(1).max(MAX_EQUIPAMENTOS_POR_ENVIO) }).parse)
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context as any;
    await assertConfigurador(supabase);
    const { data: antigos, error } = await supabase.from("cfg_envios").select("*").in("sequencia_id", data.sequencias).order("etapa");
    if (error) throw new Error(error.message);
    const todos = await carregarEquipamentos();
    const por = new Map(todos.map((e) => [e.equipamento, e]));
    const { data: prof } = await supabase.from("profiles").select("name").eq("user_id", userId).maybeSingle();
    const { modoTesteAtivo } = await import("@/lib/modo-teste.server");
    const modoTeste = modoTesteAtivo();
    const loteId = crypto.randomUUID();
    const agora = new Date().toISOString();
    const porSeq = new Map<string, any[]>();
    for (const a of (antigos ?? []) as any[]) porSeq.set(a.sequencia_id, [...(porSeq.get(a.sequencia_id) ?? []), a]);
    const linhas: any[] = [];
    for (const etapas of porSeq.values()) {
      const primeiraFalha = etapas.findIndex((x) => x.situacao === "falha");
      const resto = primeiraFalha >= 0 ? etapas.slice(primeiraFalha) : etapas;
      const sequenciaId = crypto.randomUUID();
      resto.forEach((a, i) => linhas.push({
        lote_id: loteId, sequencia_id: sequenciaId, etapa: i + 1, etapas: resto.length, intervalo_segundos: a.intervalo_segundos,
        agendado_para: i === 0 ? agora : null, modo_teste: modoTeste,
        equipamento: a.equipamento, serie: a.serie, modelo: a.modelo, cliente: a.cliente,
        numero: por.get(a.equipamento)?.numero ?? a.numero, comando_id: a.comando_id, comando_nome: a.comando_nome,
        conteudo: a.conteudo, situacao: "pendente", reenvio_de: a.id, created_by: userId, created_by_nome: prof?.name ?? null,
      }));
    }
    if (!linhas.length) throw new Error("Nenhum envio encontrado para reenviar.");
    return { loteId, ...(await gravarEIniciar(supabase, linhas)), equipamentos: porSeq.size };
  });

/** Atualiza agora o status dos SMS que ainda esperam retorno (mesma consulta da rotina de 5 min). */
export const conferirAgoraConfigurador = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context as any;
    await assertConfigurador(supabase);
    const { conferirStatus, rodarFilaEmSegundoPlano } = await import("@/lib/configurador.server");
    rodarFilaEmSegundoPlano();
    return conferirStatus();
  });
