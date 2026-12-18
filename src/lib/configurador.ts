// Configurador (Aplicações › Configurador): comandos por SMS aos rastreadores pela SMSMarket.
// Regras puras, testadas em configurador.test.ts.

export type Situacao = "pendente" | "na_fila" | "enviado" | "entregue" | "respondido" | "falha";

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  pendente: "Aguardando envio",
  na_fila: "Na fila da operadora",
  enviado: "Enviado",
  entregue: "Entregue no equipamento",
  respondido: "Equipamento respondeu",
  falha: "Falha",
};

/** Códigos de status da SMSMarket (documentação da API REST). */
export const STATUS_SMSMARKET: Record<number, string> = {
  [-11]: "Limite atingido",
  [-10]: "Pagamento restrito",
  [-9]: "Bloqueado por falta de cobertura",
  [-8]: "Bloqueado por conteúdo não permitido",
  [-7]: "Número indisponível",
  [-6]: "Mensagem cancelada",
  [-5]: "Bloqueado por lista negra",
  [-4]: "Bloqueado: número fixo",
  [-3]: "Bloqueado: número inválido",
  [-2]: "Erro de rede ou falha de entrega",
  [-1]: "Enfileirada",
  0: "Enviada",
  1: "Entregue",
  2: "Lida",
  3: "Preparando para envio",
  4: "Resposta recebida",
  6: "Pausada",
  7: "Expirada",
  8: "Rejeitada",
  9: "Não recebida no aparelho",
};

/** Situação no painel a partir do código de status da SMSMarket. */
export function situacaoDoStatus(codigo: number): Situacao {
  if (codigo === 4) return "respondido";
  if (codigo === 1 || codigo === 2) return "entregue";
  if (codigo === 0) return "enviado";
  if (codigo === -1 || codigo === 3 || codigo === 6) return "na_fila";
  return "falha"; // negativos, 7 expirada, 8 rejeitada, 9 não recebida
}

const ORDEM: Record<Situacao, number> = { pendente: 0, na_fila: 1, enviado: 2, entregue: 3, respondido: 4, falha: 3 };

/**
 * Situação depois de um aviso novo. Avisos chegam fora de ordem: nunca volta atrás (entregue não vira enviado),
 * resposta do equipamento sempre ganha, e falha só vale enquanto ainda não foi entregue.
 */
export function proximaSituacao(atual: Situacao, nova: Situacao): Situacao {
  if (atual === "respondido") return "respondido";
  if (nova === "respondido") return "respondido";
  if (nova === "falha") return atual === "entregue" ? "entregue" : "falha";
  if (atual === "falha") return ORDEM[nova] >= ORDEM.entregue ? nova : "falha";
  return ORDEM[nova] > ORDEM[atual] ? nova : atual;
}

/** Envio que ainda espera aviso da SMSMarket (entra na conferência por consulta). */
export function aguardaRetorno(s: Situacao): boolean {
  return s === "na_fila" || s === "enviado";
}

/** Número do chip para a API: só dígitos, sem 55, com DDD (10 ou 11 dígitos). Nulo quando não dá para usar. */
export function numeroParaSms(bruto: unknown): string | null {
  let d = String(bruto ?? "").replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  return d.length === 10 || d.length === 11 ? d : null;
}

/** Mesmo número (compara os 8 últimos dígitos e o DDD quando os dois têm). */
export function mesmoNumero(a: unknown, b: unknown): boolean {
  const x = numeroParaSms(a) ?? String(a ?? "").replace(/\D/g, "");
  const y = numeroParaSms(b) ?? String(b ?? "").replace(/\D/g, "");
  if (x.length < 8 || y.length < 8) return false;
  if (x.slice(-8) !== y.slice(-8)) return false;
  return x.length < 10 || y.length < 10 || x.slice(0, 2) === y.slice(0, 2);
}

const BASICO = /^[A-Za-z0-9 @£$¥\n\r!"#%&'()*+,\-./:;<=>?_]*$/;

/** Partes (SMS cobrados) de uma mensagem: 160/153 sem acento; 70/67 com acento ou símbolo fora do básico. */
export function partesSms(texto: string): { partes: number; caracteres: number; especial: boolean } {
  const especial = !BASICO.test(texto);
  const n = [...texto].length;
  const [uma, cada] = especial ? [70, 67] : [160, 153];
  return { partes: n === 0 ? 0 : n <= uma ? 1 : Math.ceil(n / cada), caracteres: n, especial };
}

export interface DadosEquipamento { equipamento: string; serie?: string | null; modelo?: string | null; numero?: string | null }

/** Variáveis do comando: {serie}, {imei}/{equipamento}, {modelo}, {numero}. */
export function aplicarVariaveis(conteudo: string, e: DadosEquipamento): string {
  return conteudo
    .replace(/\{serie\}/gi, e.serie ?? "")
    .replace(/\{(imei|equipamento)\}/gi, e.equipamento)
    .replace(/\{modelo\}/gi, e.modelo ?? "")
    .replace(/\{numero\}/gi, e.numero ?? "");
}

/** Comando vale para o modelo (sem modelo = todos). Compara sem acento/maiúscula. */
export function comandoServeModelo(modeloComando: string | null | undefined, modeloEquip: string | null | undefined): boolean {
  if (!modeloComando || !modeloComando.trim()) return true;
  const n = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return !!modeloEquip && n(modeloComando) === n(modeloEquip);
}

/** Totais do painel por situação. */
export function totaisPorSituacao(envios: { situacao: Situacao }[]): Record<Situacao, number> & { total: number } {
  const t = { pendente: 0, na_fila: 0, enviado: 0, entregue: 0, respondido: 0, falha: 0, total: envios.length };
  for (const e of envios) t[e.situacao] += 1;
  return t;
}

/** Lê o retorno da consulta mt_id (formato não documentado em exemplo): aceita lista na raiz ou em campos comuns. */
export function lerConsultaStatus(json: unknown): { id: string | null; campanha: string | null; status: number; data: string | null }[] {
  const lista: unknown[] = Array.isArray(json)
    ? json
    : (["messages", "data", "result", "results", "list", "items"].map((k) => (json as any)?.[k]).find(Array.isArray) as unknown[]) ?? [];
  const saida: { id: string | null; campanha: string | null; status: number; data: string | null }[] = [];
  for (const x of lista) {
    const o = x as Record<string, unknown>;
    const st = Number(o?.status ?? o?.status_code ?? o?.statusCode);
    if (!Number.isFinite(st)) continue;
    const id = o.id ?? o.message_id ?? o.messageId;
    const camp = o.campaign_id ?? o.campaignId;
    const data = o.date ?? o.status_date ?? o.updated_at;
    saida.push({ id: id == null ? null : String(id), campanha: camp == null ? null : String(camp), status: st, data: data == null ? null : String(data) });
  }
  return saida;
}

/** Data "YYYY-MM-DD HH:MM:SS" da SMSMarket (horário de Brasília) para ISO; outros formatos via Date. */
export function dataSmsMarket(v: unknown): string | null {
  const s = String(v ?? "").trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 3, +m[5], +(m[6] ?? 0))).toISOString();
  const d = new Date(s);
  return s && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
}

export const MAX_EQUIPAMENTOS_POR_ENVIO = 1000;
export const INTERVALO_PADRAO_S = 10;
export const MAX_ETAPAS = 30;

/** SMS de um comando pronto: uma linha = um SMS (linhas vazias ignoradas), na ordem. */
export function mensagensDoComando(conteudo: string): string[] {
  return String(conteudo ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, MAX_ETAPAS);
}

export function intervaloValido(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(600, Math.max(5, n)) : INTERVALO_PADRAO_S;
}

export interface EtapaEnvio { etapa: number; etapas: number; situacao: Situacao }

/**
 * Situação de uma sequência (um equipamento): falha se alguma etapa falhou; respondido/entregue só quando todas
 * chegaram; senão a etapa mais atrasada manda (ainda na fila, enviada ou aguardando a vez).
 */
export function situacaoDaSequencia(etapas: EtapaEnvio[]): Situacao {
  if (!etapas.length) return "pendente";
  if (etapas.some((e) => e.situacao === "falha")) return "falha";
  if (etapas.every((e) => e.situacao === "entregue" || e.situacao === "respondido")) {
    return etapas.some((e) => e.situacao === "respondido") ? "respondido" : "entregue";
  }
  const ordem: Situacao[] = ["pendente", "na_fila", "enviado", "entregue", "respondido"];
  return etapas.reduce<Situacao>((m, e) => (ordem.indexOf(e.situacao) < ordem.indexOf(m) ? e.situacao : m), "respondido");
}

/** Progresso da sequência: quantas etapas já foram aceitas pela SMSMarket (saíram) e quantas chegaram. */
export function progressoDaSequencia(etapas: EtapaEnvio[]): { total: number; saiu: number; chegou: number } {
  const total = etapas.reduce((m, e) => Math.max(m, e.etapas), etapas.length);
  return {
    total,
    saiu: etapas.filter((e) => e.situacao !== "pendente" && e.situacao !== "falha").length,
    chegou: etapas.filter((e) => e.situacao === "entregue" || e.situacao === "respondido").length,
  };
}

/** Número de SMS vindo como 7289, "7289", "7.289", "7,289" ou "1.234,00". */
export function numeroSaldo(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s/g, "");
  if (!t) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(t)) return Number(t.replace(/[.,]/g, ""));
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Saldo de SMS e validade na resposta do `balance`. A conta da Online responde `balance_1` (SMS), `balance_2`… em vez de `sms`
 * (formato da documentação); também aceita os campos dentro de data/result/balance ou num vetor.
 */
export function lerSaldo(json: unknown): { sms: number | null; validade: string | null } {
  const candidatos: any[] = [];
  const juntar = (o: any) => { if (o && typeof o === "object") candidatos.push(...(Array.isArray(o) ? o : [o])); };
  juntar(json);
  for (const c of [...candidatos]) for (const k of ["data", "result", "balance", "saldo"]) juntar(c?.[k]);
  for (const c of candidatos) {
    for (const k of ["sms", "SMS", "balance_1", "saldo_sms", "saldoSms", "saldo", "balance", "credits", "creditos"]) {
      if (c?.[k] !== undefined && (typeof c[k] !== "object" || c[k] === null)) {
        const n = numeroSaldo(c[k]);
        if (n !== null) return { sms: n, validade: c.expiration ? String(c.expiration) : c.validade ? String(c.validade) : null };
      }
    }
  }
  return { sms: null, validade: null };
}

/** Cliente gravado nos envios para um número digitado (fora do cadastro do estoque). */
export const CLIENTE_AVULSO = "Fora do cadastro";

/** (31) 99999-9999 a partir dos dígitos com DDD. */
export function formatarTelefone(d: string): string {
  const n = String(d).replace(/\D/g, "");
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  return n;
}

/** Telefones digitados (um por linha ou separados por vírgula/ponto e vírgula), com DDD; sem repetir. */
export function lerNumerosAvulsos(texto: string): { validos: string[]; invalidos: string[] } {
  const validos: string[] = [];
  const invalidos: string[] = [];
  for (const parte of String(texto ?? "").split(/[\n,;]+/)) {
    const t = parte.trim();
    if (!t) continue;
    const n = numeroParaSms(t);
    if (!n) invalidos.push(t);
    else if (!validos.includes(n)) validos.push(n);
  }
  return { validos, invalidos };
}
