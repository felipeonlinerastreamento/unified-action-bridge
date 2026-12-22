// "Tentar recuperar" placa sem comunicação: lado do servidor (service role). Regras puras em recuperacao.ts.
// Placa → equipamento pelo GSystem; modelo e chip pelo espelho do Estoque; SMS pela fila do Configurador (SMSMarket).

import { aplicarVariaveis, intervaloValido, INTERVALO_PADRAO_S, mensagensDoComando, numeroParaSms, situacaoDaSequencia, type Situacao } from "./configurador";
import {
  chavePlacaRecuperacao, emAndamento, escolherComandoRecuperacao, esperaValida, INTERVALO_AUTOMATICO_DIAS, MAX_AUTOMATICO_DIA_PADRAO,
  minutosRestantes, selecionarAutomaticos, situacaoTentativa, tentativaValeParaManutencao, textoTentativa, type SituacaoTentativa,
} from "./recuperacao";

async function adminDb(): Promise<any> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

export interface AjustesRecuperacao { automatico: boolean; esperaMin: number; maxDia: number }

export async function ajustesRecuperacao(): Promise<AjustesRecuperacao> {
  const db = await adminDb();
  const { data } = await db.from("cfg_sms_config").select("recuperacao_auto, recuperacao_espera_min, recuperacao_max_dia").eq("id", 1).maybeSingle();
  return {
    automatico: data?.recuperacao_auto === true,
    esperaMin: esperaValida(data?.recuperacao_espera_min),
    maxDia: Number.isFinite(Number(data?.recuperacao_max_dia)) ? Number(data.recuperacao_max_dia) : MAX_AUTOMATICO_DIA_PADRAO,
  };
}

export async function salvarAjustesRecuperacao(a: AjustesRecuperacao, userId: string) {
  const db = await adminDb();
  const { error } = await db.from("cfg_sms_config").upsert({
    id: 1, recuperacao_auto: a.automatico, recuperacao_espera_min: esperaValida(a.esperaMin),
    recuperacao_max_dia: Math.min(5000, Math.max(0, Math.round(a.maxDia))), updated_by: userId, updated_at: new Date().toISOString(),
  }, { onConflict: "id" });
  if (error) throw new Error(error.message);
}

const texto = (x: any) => (x == null ? null : typeof x === "object" ? String(x.DisplayName ?? x.Nome ?? x.Codigo ?? "") || null : String(x));

/** Ids do equipamento principal de um veículo do GSystem (vem como código, série ou objeto). */
function idsDoEquipamento(e: any): string[] {
  if (e == null || e === "") return [];
  const brutos = typeof e === "object" ? [e.Equipamento, e.Serie, e.DisplayName, e.Codigo] : [e];
  return brutos.map((x) => String(x ?? "").trim().replace(/[^0-9A-Za-z-]/g, "")).filter(Boolean);
}

export interface EquipamentoDaPlaca { placa: string; equipamento: string; serie: string | null; modelo: string | null; cliente: string | null; numero: string | null }

/** Acha no espelho do Estoque o equipamento (e o chip ligado) a partir dos ids que o GSystem deu. */
async function equipamentoPorIds(db: any, ids: string[], placa: string, clienteGs: string | null): Promise<EquipamentoDaPlaca | null> {
  if (!ids.length) return null;
  const ors = ids.flatMap((x) => [`equipamento.eq.${x}`, `serie.eq.${x}`, ...(/^\d{1,12}$/.test(x) ? [`codigo.eq.${x}`] : [])]);
  const { data } = await db.from("gsystem_equipamentos").select("equipamento, serie, raw").or(ors.join(",")).limit(1);
  const e = data?.[0];
  if (!e?.equipamento) return null;
  const { data: chip } = await db.from("estoque_chips").select("numero").eq("equipamento_gsystem", String(e.equipamento)).limit(1).maybeSingle();
  return {
    placa, equipamento: String(e.equipamento), serie: e.serie ?? null, modelo: e.raw?.Modelo ?? null,
    cliente: e.raw?.Cliente ?? clienteGs, numero: chip?.numero ? numeroParaSms(chip.numero) : null,
  };
}

/** Uma placa (botão): consulta o GSystem pela placa. */
export async function equipamentoDaPlaca(placa: string): Promise<EquipamentoDaPlaca | null> {
  const { findVeiculoByPlaca } = await import("@/lib/estoque-vinculos.server");
  const v = await findVeiculoByPlaca(placa, { completarPelaLista: true });
  if (!v) return null;
  return equipamentoPorIds(await adminDb(), idsDoEquipamento(v.Equipamento), chavePlacaRecuperacao(v.Placa ?? placa), texto(v.Cliente));
}

/** Muitas placas (envio automático): percorre os veículos do GSystem uma vez só. */
async function equipamentosDasPlacas(placas: string[]): Promise<Map<string, EquipamentoDaPlaca>> {
  const { gsystemApiFetch } = await import("@/lib/gsystem-api.server");
  const { listFrom } = await import("@/lib/estoque-vinculos.server");
  const queridas = new Set(placas.map(chavePlacaRecuperacao));
  const achados = new Map<string, { ids: string[]; cliente: string | null }>();
  let cursor: string | undefined;
  for (let pagina = 0; pagina < 200 && achados.size < queridas.size; pagina++) {
    const qs = new URLSearchParams({ Limit: "100" });
    if (cursor) qs.set("Cursor", cursor);
    const res: any = await gsystemApiFetch(`/veiculos?${qs.toString()}`);
    const lista = listFrom(res);
    for (const v of lista) {
      const p = chavePlacaRecuperacao(v?.Placa);
      if (!queridas.has(p) || !v?.Equipamento) continue;
      if (!achados.has(p)) achados.set(p, { ids: idsDoEquipamento(v.Equipamento), cliente: texto(v.Cliente) });
    }
    cursor = Array.isArray(res) ? undefined : (res?.Pagination?.NextCursor ?? res?.pagination?.nextCursor ?? undefined);
    if (!cursor || !lista.length) break;
  }
  const db = await adminDb();
  const out = new Map<string, EquipamentoDaPlaca>();
  for (const [p, a] of achados) {
    const e = await equipamentoPorIds(db, a.ids, p, a.cliente);
    if (e) out.set(p, e);
  }
  return out;
}

async function comandosDeRecuperacao(db: any) {
  const { data } = await db.from("cfg_comandos").select("id, nome, modelo, conteudo, intervalo_segundos, ativo, recuperacao").eq("recuperacao", true).eq("ativo", true);
  return (data ?? []) as any[];
}

export interface Pedido { placa: string; origem: "botao" | "reconnect"; userId: string | null; userNome: string | null }

/** Grava a tentativa e põe o reinício na fila do Configurador. Lança erro com o motivo quando não dá. */
async function registrarTentativa(db: any, e: EquipamentoDaPlaca, comando: any, p: Pedido, esperaMin: number, modoTeste: boolean, loteId: string) {
  const mensagens = mensagensDoComando(comando.conteudo);
  const intervalo = intervaloValido(comando.intervalo_segundos ?? INTERVALO_PADRAO_S);
  const sequenciaId = crypto.randomUUID();
  const agora = new Date().toISOString();
  const linhas = mensagens.map((m, i) => ({
    lote_id: loteId, sequencia_id: sequenciaId, etapa: i + 1, etapas: mensagens.length, intervalo_segundos: intervalo,
    agendado_para: i === 0 ? agora : null, modo_teste: modoTeste,
    equipamento: e.equipamento, serie: e.serie, modelo: e.modelo, cliente: e.cliente, numero: e.numero,
    comando_id: comando.id, comando_nome: comando.nome, conteudo: aplicarVariaveis(m, e).slice(0, 1000),
    situacao: "pendente", created_by: p.userId, created_by_nome: p.userNome ?? (p.origem === "reconnect" ? "Reconnect (automático)" : null),
  }));
  const { data: ins, error } = await db.from("cfg_envios").insert(linhas).select("id, etapa");
  if (error) throw new Error(`Não foi possível registrar o SMS (${error.message}).`);
  const { data: t, error: e2 } = await db.from("cfg_recuperacoes").insert({
    placa: e.placa, equipamento: e.equipamento, modelo: e.modelo, cliente: e.cliente, numero: e.numero,
    comando_id: comando.id, comando_nome: comando.nome, sequencia_id: sequenciaId, origem: p.origem, espera_min: esperaMin,
    modo_teste: modoTeste, created_by: p.userId, created_by_nome: p.userNome,
  }).select("id").single();
  if (e2) throw new Error(`Não foi possível registrar a tentativa (${e2.message}).`);
  return { id: t.id as string, primeiraEtapa: (ins ?? []).filter((r: any) => r.etapa === 1).map((r: any) => r.id as string) };
}

/** Botão "Tentar recuperar" de uma placa. */
export async function iniciarRecuperacao(p: Pedido & { esperaMin?: number }) {
  const db = await adminDb();
  const placa = chavePlacaRecuperacao(p.placa);
  const [atual] = (await situacoesDasPlacas([placa])).values();
  if (atual && emAndamento(atual.situacao)) throw new Error(`Já tem uma tentativa em andamento nesta placa (${atual.minutosRestantes} min para fechar).`);
  const e = await equipamentoDaPlaca(placa);
  if (!e) throw new Error("Não achei o equipamento desta placa no GSystem.");
  if (!e.numero) throw new Error(`O equipamento ${e.equipamento} está sem chip ligado no Estoque.`);
  const comando = escolherComandoRecuperacao(await comandosDeRecuperacao(db), e.modelo);
  if (!comando) throw new Error(`Não há comando de reinício para o modelo ${e.modelo ?? "deste equipamento"}. Cadastre em Configurador › Comandos e marque "Reinício padrão".`);
  const ajustes = await ajustesRecuperacao();
  const { modoTesteAtivo } = await import("@/lib/modo-teste.server");
  const modoTeste = modoTesteAtivo();
  const t = await registrarTentativa(db, e, comando, { ...p, placa }, esperaValida(p.esperaMin ?? ajustes.esperaMin), modoTeste, crypto.randomUUID());
  const { processarFila, rodarFilaEmSegundoPlano } = await import("@/lib/configurador.server");
  const r = await processarFila({ ids: t.primeiraEtapa, limite: t.primeiraEtapa.length });
  rodarFilaEmSegundoPlano();
  return { id: t.id, equipamento: e.equipamento, modelo: e.modelo, comando: comando.nome, enviado: r.enviados > 0, erro: r.erroGeral, modoTeste };
}

export interface SituacaoDaPlaca {
  id: string; placa: string; situacao: SituacaoTentativa; rotulo?: string; criadaEm: string; minutosRestantes: number;
  comandoNome: string | null; equipamento: string | null; respondeu: boolean; resposta: string | null; voltouPor: string | null;
  origem: string; modoTeste: boolean; valeParaManutencao: boolean; texto: string;
}

/** Última tentativa de cada placa, com a situação de agora. Volta confirmada no Reconnect depois do SMS conta como "voltou". */
export async function situacoesDasPlacas(placas: string[]): Promise<Map<string, SituacaoDaPlaca>> {
  const db = await adminDb();
  const chaves = [...new Set(placas.map(chavePlacaRecuperacao).filter(Boolean))];
  const out = new Map<string, SituacaoDaPlaca>();
  if (!chaves.length) return out;
  const { data: ts } = await db.from("cfg_recuperacoes").select("*").in("placa", chaves).order("created_at", { ascending: false }).limit(chaves.length * 5);
  const ultimas = new Map<string, any>();
  for (const t of (ts ?? []) as any[]) if (!ultimas.has(t.placa)) ultimas.set(t.placa, t);
  if (!ultimas.size) return out;
  const seqs = [...ultimas.values()].map((t) => t.sequencia_id).filter(Boolean);
  const { data: envios } = seqs.length
    ? await db.from("cfg_envios").select("sequencia_id, etapa, etapas, situacao, resposta").in("sequencia_id", seqs)
    : { data: [] };
  const porSeq = new Map<string, any[]>();
  for (const e of (envios ?? []) as any[]) porSeq.set(e.sequencia_id, [...(porSeq.get(e.sequencia_id) ?? []), e]);
  // Recuperada no Reconnect (placa saiu da lista de sem comunicação) depois da tentativa.
  const pendentes = [...ultimas.values()].filter((t) => !t.voltou_em);
  if (pendentes.length) {
    const { data: rec } = await db.from("rc_recovered_vehicles").select("plate, recovered_at")
      .gte("recovered_at", pendentes.reduce((m, t) => (t.created_at < m ? t.created_at : m), pendentes[0].created_at)).limit(20000);
    for (const r of (rec ?? []) as any[]) {
      const t = ultimas.get(chavePlacaRecuperacao(r.plate));
      if (t && !t.voltou_em && r.recovered_at >= t.created_at) {
        t.voltou_em = r.recovered_at;
        t.voltou_por = "reconnect";
        await db.from("cfg_recuperacoes").update({ voltou_em: r.recovered_at, voltou_por: "reconnect" }).eq("id", t.id).is("voltou_em", null);
      }
    }
  }
  for (const [placa, t] of ultimas) {
    const etapas = porSeq.get(t.sequencia_id) ?? [];
    const sms: Situacao = etapas.length ? situacaoDaSequencia(etapas) : "falha";
    const situacao = situacaoTentativa({ sms, criadaEm: t.created_at, esperaMin: t.espera_min, voltouEm: t.voltou_em });
    const resposta = etapas.map((e) => e.resposta).filter(Boolean).pop() ?? null;
    const respondeu = etapas.some((e) => e.situacao === "respondido");
    out.set(placa, {
      id: t.id, placa, situacao, criadaEm: t.created_at, minutosRestantes: minutosRestantes(t.created_at, t.espera_min),
      comandoNome: t.comando_nome, equipamento: t.equipamento, respondeu, resposta, voltouPor: t.voltou_por, origem: t.origem,
      modoTeste: t.modo_teste === true, valeParaManutencao: tentativaValeParaManutencao({ situacao, criadaEm: t.created_at }),
      texto: textoTentativa({ situacao, criadaEm: t.created_at, comandoNome: t.comando_nome, respondeu }),
    });
  }
  return out;
}

export async function confirmarVoltou(id: string, userId: string) {
  const db = await adminDb();
  const { error } = await db.from("cfg_recuperacoes").update({ voltou_em: new Date().toISOString(), voltou_por: "manual", voltou_by: userId }).eq("id", id).is("voltou_em", null);
  if (error) throw new Error(error.message);
}

/**
 * Envio automático pelo Reconnect: as placas sem comunicação da importação atual recebem o reinício padrão do modelo.
 * Só manda com o automático ligado em Configurador › Ajustes; desligado, só conta quantas iriam (nenhum SMS sai).
 */
export async function recuperacaoAutomatica(p: { userId: string | null; userNome: string | null; simular?: boolean }) {
  const db = await adminDb();
  const ajustes = await ajustesRecuperacao();
  const { data: veics } = await db.from("rc_vehicles").select("plate").limit(20000);
  const placas = (veics ?? []).map((v: any) => chavePlacaRecuperacao(v.plate)).filter(Boolean);
  const desde = new Date(Date.now() - INTERVALO_AUTOMATICO_DIAS * 86_400_000).toISOString();
  const { data: recentes } = await db.from("cfg_recuperacoes").select("placa").gte("created_at", desde).limit(20000);
  // Começo de hoje no horário de Brasília (sem horário de verão).
  const hojeBr = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
  const { count: hoje } = await db.from("cfg_recuperacoes").select("id", { count: "exact", head: true }).eq("origem", "reconnect")
    .gte("created_at", new Date(`${hojeBr}T00:00:00-03:00`).toISOString());
  const sel = selecionarAutomaticos(placas, {
    tentadasRecentes: (recentes ?? []).map((r: any) => r.placa), enviadasHoje: hoje ?? 0, maxDia: ajustes.maxDia,
  });
  const base = { ligado: ajustes.automatico, semComunicacao: new Set(placas).size, jaTentadas: sel.jaTentadas, foraDoLimite: sel.foraDoLimite };
  if (!ajustes.automatico || p.simular) return { ...base, candidatas: sel.enviar.length, enviadas: 0, puladas: [] as { placa: string; motivo: string }[] };
  const comandos = await comandosDeRecuperacao(db);
  const equips = await equipamentosDasPlacas(sel.enviar);
  const { modoTesteAtivo } = await import("@/lib/modo-teste.server");
  const modoTeste = modoTesteAtivo();
  const loteId = crypto.randomUUID();
  const puladas: { placa: string; motivo: string }[] = [];
  let enviadas = 0;
  for (const placa of sel.enviar) {
    const e = equips.get(placa);
    if (!e) { puladas.push({ placa, motivo: "Equipamento não achado no GSystem" }); continue; }
    if (!e.numero) { puladas.push({ placa, motivo: "Sem chip ligado" }); continue; }
    const comando = escolherComandoRecuperacao(comandos, e.modelo);
    if (!comando) { puladas.push({ placa, motivo: `Sem comando de reinício para ${e.modelo ?? "o modelo"}` }); continue; }
    try {
      await registrarTentativa(db, e, comando, { placa, origem: "reconnect", userId: p.userId, userNome: p.userNome }, ajustes.esperaMin, modoTeste, loteId);
      enviadas++;
    } catch (err) {
      puladas.push({ placa, motivo: err instanceof Error ? err.message : String(err) });
    }
  }
  if (enviadas) {
    const { rodarFilaEmSegundoPlano } = await import("@/lib/configurador.server");
    rodarFilaEmSegundoPlano(); // a fila manda aos poucos; a rotina de 1 min retoma se o servidor reiniciar
  }
  return { ...base, candidatas: sel.enviar.length, enviadas, puladas };
}
