/**
 * Regras puras de Relatórios › Uso do Online 360: transforma os totais que o Online 360 registra em usos,
 * saldo do pacote, excedente, custo e cobrança simulada por cliente. Sem rede; testado em uso-robo.test.ts.
 *
 * - Uso: uma conversa (um gestor num dia) ou um checklist curto = 1; checklist longo = usosChecklistLongo.
 *   Conversa que o robô não soube responder não conta.
 * - Pacote: placas × usos por placa. A sobra do mês vale só no mês seguinte e é gasta primeiro.
 * - Excedente: preço por faixa (cada uso paga o preço da faixa em que cai), limitado ao teto do cliente.
 * - Sem preço configurado não há cobrança simulada (null, e não zero).
 */
import { precoDoModelo, type PrecoModelo } from "@/lib/custos-sistema";

export type UsoMensal = {
  mes: string;
  cliente_id: string | null;
  cliente: string | null;
  ativo: boolean | null;
  placas: number | null;
  conversas: number;
  conversas_sem_resposta: number;
  /** itens respondidos → quantos checklists */
  checklists: Record<string, number>;
  mensagens_servico: number;
  mensagens_modelo: number;
  /** Das entregues: a Meta informou se cobra, e disse que cobra. */
  mensagens_informadas: number;
  mensagens_cobraveis: number;
  primeiro_dia: string | null;
  atualizado_em: string | null;
};

export type UsoIaCliente = {
  mes: string;
  cliente_id: string | null;
  recurso: string;
  modelo: string;
  /** Pedido acima de 100 mil tokens de entrada. */
  longo: boolean;
  chamadas: number;
  entrada: number;
  saida: number;
  cache_leitura: number;
  cache_gravacao: number;
  audio_segundos: number;
  medido_desde: string | null;
};

export type Faixa = { ate: number | null; preco: number };

export type ConfigUso = {
  precoPlaca: number | null;
  usosPlaca: number | null;
  faixas: Faixa[];
  inicioMes: string | null;
  itensChecklistCurto: number;
  usosChecklistLongo: number;
  precoMensagem: number;
  mensagensGratis: number;
};

export type AjusteCliente = { placas: number | null; tetoExcedente: number | null };

export type PrecosUso = { cotacao: number; modelos: Record<string, Partial<PrecoModelo>>; transcricaoUsdHora: number | null };

export type LinhaUsoCliente = {
  clienteId: string | null;
  cliente: string;
  ativo: boolean;
  placas: number | null;
  conversas: number;
  semResposta: number;
  checklistsCurtos: number;
  checklistsLongos: number;
  mensagens: number;
  usos: number;
  /** null = pacote sem regra definida ou cliente sem placas conhecidas. */
  incluidos: number | null;
  saldoAnterior: number | null;
  excedente: number | null;
  sobra: number | null;
  /** null = IA ainda não era medida neste mês. */
  custoIa: number | null;
  custoWhatsapp: number;
  custo: number;
  mensalidade: number | null;
  valorExcedente: number | null;
  tetoAplicado: boolean;
  cobranca: number | null;
  /** Cobrança menos IA e WhatsApp; null sem cobrança ou sem a IA medida. */
  margem: number | null;
};

const SEM_CLIENTE = "Sem cliente identificado";
const arred = (v: number) => Math.round(v * 100) / 100;

export function contarChecklists(checklists: Record<string, number> | null | undefined, itensCurto: number): { curtos: number; longos: number } {
  let curtos = 0;
  let longos = 0;
  for (const [itens, n] of Object.entries(checklists ?? {})) {
    if (Number(itens) <= itensCurto) curtos += Number(n) || 0;
    else longos += Number(n) || 0;
  }
  return { curtos, longos };
}

export function usosDoMes(l: Pick<UsoMensal, "conversas" | "checklists">, cfg: Pick<ConfigUso, "itensChecklistCurto" | "usosChecklistLongo">): number {
  const c = contarChecklists(l.checklists, cfg.itensChecklistCurto);
  return (Number(l.conversas) || 0) + c.curtos + c.longos * cfg.usosChecklistLongo;
}

/** Faixas em ordem, sem repetidas; a sem limite fica por último. */
export function ordenarFaixas(faixas: Faixa[]): Faixa[] {
  return [...faixas].sort((a, b) => (a.ate ?? Infinity) - (b.ate ?? Infinity));
}

/** Primeiro problema das faixas, em português, ou null. */
export function erroFaixas(faixas: Faixa[]): string | null {
  if (!faixas.length) return null;
  const o = ordenarFaixas(faixas);
  if (o.some((f) => !Number.isFinite(f.preco) || f.preco < 0)) return "Preço de faixa inválido.";
  if (o.some((f) => f.ate != null && !(Number.isInteger(f.ate) && f.ate > 0))) return "O limite da faixa precisa ser um número inteiro maior que zero.";
  if (new Set(o.map((f) => f.ate)).size !== o.length) return "Há duas faixas com o mesmo limite.";
  if (o[o.length - 1].ate != null) return "Deixe a última faixa sem limite (daí em diante).";
  return null;
}

/** Valor do excedente em reais; null sem faixas válidas. */
export function valorDoExcedente(qtd: number, faixas: Faixa[]): number | null {
  if (qtd <= 0) return 0;
  if (!faixas.length || erroFaixas(faixas)) return null;
  let total = 0;
  let de = 0;
  for (const f of ordenarFaixas(faixas)) {
    const ate = f.ate ?? Infinity;
    total += Math.max(0, Math.min(qtd, ate) - de) * f.preco;
    if (qtd <= ate) break;
    de = ate;
  }
  return arred(total);
}

/** Gasta primeiro a sobra do mês anterior; do pacote do mês, o que não for usado vira a sobra do próximo. */
export function fecharMes(usos: number, incluidos: number, saldoAnterior: number): { excedente: number; sobra: number } {
  const depoisDoSaldo = Math.max(0, usos - saldoAnterior);
  return { excedente: Math.max(0, depoisDoSaldo - incluidos), sobra: Math.max(0, incluidos - depoisDoSaldo) };
}

/** Modelo sem a data do fim (a API responde "modelo-20261001"). */
export const modeloBase = (m: string) => m.replace(/-\d{8}$/, "");
/** Leitura de cache: 10% do preço de entrada; 5% nestes. Gravação de cache: 125%. Tabela oficial de 28/12/2026. */
const CACHE_5PCT = new Set(["claude-sonnet-5-5", "claude-opus-5-5"]);
/** Modelo que cobra 5 vezes mais no pedido acima de 100 mil tokens de entrada. */
const LONGO_5X = new Set(["claude-haiku-5-5"]);

/** Custo em dólar de uma linha de IA; null quando falta o preço (modelo novo ou transcrição sem preço). */
export function custoIaUsd(l: UsoIaCliente, precos: PrecosUso): number | null {
  if (l.audio_segundos > 0) return precos.transcricaoUsdHora == null ? null : (l.audio_segundos / 3600) * precos.transcricaoUsdHora;
  const m = modeloBase(l.modelo);
  const p = precoDoModelo(m, precos.modelos);
  if (!p) return null;
  const leitura = CACHE_5PCT.has(m) ? 0.05 : 0.1;
  const usd = ((l.entrada + l.cache_gravacao * 1.25 + l.cache_leitura * leitura) * p.entrada + l.saida * p.saida) / 1_000_000;
  return l.longo && LONGO_5X.has(m) ? usd * 5 : usd;
}

/** Mensagens que a Meta cobra: o que ela informou, e todas as entregues que ela não informou. */
const cobraveis = (l: UsoMensal) => l.mensagens_cobraveis + Math.max(0, l.mensagens_servico + l.mensagens_modelo - l.mensagens_informadas);

function anterior(mes: string): string {
  const [a, m] = mes.split("-").map(Number);
  return m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, "0")}`;
}

/** Saldo que entra no mês: percorre os meses desde o início do plano. Sem início definido, não há sobra anterior. */
function saldoQueEntra(mes: string, porMes: Map<string, UsoMensal>, placas: (l: UsoMensal | undefined) => number | null, cfg: ConfigUso): number {
  if (!cfg.inicioMes || mes <= cfg.inicioMes || cfg.usosPlaca == null) return 0;
  const conhecidos = [...porMes.keys()].sort();
  if (!conhecidos.length) return 0;
  const caminho: string[] = [];
  for (let m = anterior(mes); m >= cfg.inicioMes && m >= conhecidos[0]; m = anterior(m)) caminho.unshift(m);
  let saldo = 0;
  for (const m of caminho) {
    const l = porMes.get(m);
    saldo = fecharMes(l ? usosDoMes(l, cfg) : 0, (placas(l) ?? 0) * cfg.usosPlaca, saldo).sobra;
  }
  return saldo;
}

export type ResultadoUso = {
  linhas: LinhaUsoCliente[];
  /** Modelos (ou "transcrição") que gastaram e estão sem preço cadastrado: ficam fora do custo. */
  semPreco: string[];
};

export function montarUso(
  mes: string,
  mensal: UsoMensal[],
  ia: UsoIaCliente[],
  cfg: ConfigUso,
  ajustes: Record<string, AjusteCliente>,
  precos: PrecosUso,
): ResultadoUso {
  const doMes = mensal.filter((l) => l.mes === mes);
  const iaDoMes = ia.filter((l) => l.mes === mes);
  const medidoDesde = ia.map((l) => l.medido_desde).filter(Boolean).sort()[0] ?? null;
  const iaMedida = medidoDesde != null && mes >= mesBrasilia(medidoDesde);

  // Mensagens grátis valem para o número todo: cada cliente fica com a parte proporcional.
  const totalCobraveis = doMes.reduce((s, l) => s + cobraveis(l), 0);
  const fatorWhats = totalCobraveis > 0 ? Math.max(0, totalCobraveis - cfg.mensagensGratis) / totalCobraveis : 0;

  const semPreco = new Set<string>();
  const usdPorCliente = new Map<string, number>();
  for (const l of iaDoMes) {
    const usd = custoIaUsd(l, precos);
    if (usd == null) { semPreco.add(l.audio_segundos > 0 ? "transcrição de áudio" : modeloBase(l.modelo) || "(sem modelo)"); continue; }
    const k = l.cliente_id ?? "";
    usdPorCliente.set(k, (usdPorCliente.get(k) ?? 0) + usd);
  }

  const chaves = new Set([...doMes.map((l) => l.cliente_id ?? ""), ...iaDoMes.map((l) => l.cliente_id ?? "")]);
  const linhas: LinhaUsoCliente[] = [];
  for (const k of chaves) {
    const id = k || null;
    const todos = mensal.filter((l) => (l.cliente_id ?? "") === k);
    const porMes = new Map(todos.map((l) => [l.mes, l]));
    const l = porMes.get(mes);
    // Mês sem o número de placas guardado (antes da publicação) usa o último conhecido do cliente.
    const ultimas = [...todos].sort((a, b) => b.mes.localeCompare(a.mes)).find((x) => x.placas != null)?.placas ?? null;
    const ajuste = ajustes[k];
    const placasDe = (x: UsoMensal | undefined) => ajuste?.placas ?? x?.placas ?? ultimas;
    const placas = id ? placasDe(l) : null;
    const check = contarChecklists(l?.checklists, cfg.itensChecklistCurto);
    const usos = l ? usosDoMes(l, cfg) : 0;

    const comPlano = id != null && placas != null && cfg.usosPlaca != null && (!cfg.inicioMes || mes >= cfg.inicioMes);
    const incluidos = comPlano ? placas * cfg.usosPlaca! : null;
    const saldoAnterior = comPlano ? saldoQueEntra(mes, porMes, placasDe, cfg) : null;
    const fecho = incluidos == null ? null : fecharMes(usos, incluidos, saldoAnterior ?? 0);

    const mensalidade = comPlano && cfg.precoPlaca != null ? arred(placas * cfg.precoPlaca) : null;
    const cheio = fecho ? valorDoExcedente(fecho.excedente, cfg.faixas) : null;
    const teto = ajuste?.tetoExcedente ?? null;
    const tetoAplicado = cheio != null && teto != null && cheio > teto;
    const valorExcedente = tetoAplicado ? teto : cheio;
    const cobranca = mensalidade != null && valorExcedente != null ? arred(mensalidade + valorExcedente) : null;

    const custoIa = iaMedida ? arred((usdPorCliente.get(k) ?? 0) * precos.cotacao) : null;
    const custoWhatsapp = l ? arred(cobraveis(l) * fatorWhats * cfg.precoMensagem) : 0;
    const custo = arred((custoIa ?? 0) + custoWhatsapp);
    linhas.push({
      clienteId: id,
      cliente: id ? (l?.cliente ?? todos.find((x) => x.cliente)?.cliente ?? "Cliente removido") : SEM_CLIENTE,
      ativo: l?.ativo ?? todos.some((x) => x.ativo === true),
      placas,
      conversas: l?.conversas ?? 0,
      semResposta: l?.conversas_sem_resposta ?? 0,
      checklistsCurtos: check.curtos,
      checklistsLongos: check.longos,
      mensagens: l ? l.mensagens_servico + l.mensagens_modelo : 0,
      usos,
      incluidos,
      saldoAnterior,
      excedente: fecho?.excedente ?? null,
      sobra: fecho?.sobra ?? null,
      custoIa,
      custoWhatsapp,
      custo,
      mensalidade,
      valorExcedente,
      tetoAplicado,
      cobranca,
      margem: cobranca != null && custoIa != null ? arred(cobranca - custo) : null,
    });
  }
  linhas.sort((a, b) => b.usos - a.usos || b.mensagens - a.mensagens || a.cliente.localeCompare(b.cliente, "pt-BR"));
  return { linhas, semPreco: [...semPreco].sort() };
}

function mesBrasilia(iso: string): string {
  return new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 7);
}

/** Número digitado em português ("1.234,50" ou "9.90"); vazio = null; inválido = NaN. */
export function lerNumero(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  return Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
}
