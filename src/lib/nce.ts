// Chips 1NCE: regras puras (testadas em nce.test.ts). A API é a de gerenciamento da 1NCE
// (SIM Management v2, https://api.1nce.com/management-api); o cliente fica em nce.server.ts.

/** SIM como vem de GET /v2/sims e GET /v2/sims/{iccid} (só os campos que usamos). */
export type SimNce = {
  iccid?: string | null;
  iccid_with_luhn?: string | null;
  msisdn?: string | null;
  imei?: string | null;
  imei_lock?: boolean | null;
  status?: string | null;
  activation_date?: string | null;
  ip_address?: string | null;
  current_quota?: number | null;
  quota_status?: { id?: number | null } | null;
  label?: string | null;
};

/** Cota de dados ou SMS (GET /v2/sims/{iccid}/quota/data|sms). */
export type CotaNce = {
  volume?: number | null;
  total_volume?: number | null;
  expiry_date?: string | null;
  status?: { id?: number | null; description?: string | null } | null;
};

/** Um dia de uso (GET /v2/sims/{iccid}/usage → stats[]). */
export type UsoDiaNce = {
  date?: string | null;
  data?: { volume?: string | number | null } | null;
  sms?: { volume?: string | number | null } | null;
};

const so = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const txt = (v: unknown) => {
  const s = v == null ? "" : String(v).trim();
  return s ? s : null;
};
const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};

/** Dígito verificador de Luhn para uma sequência de dígitos. */
export function digitoLuhn(digitos: string): number {
  let soma = 0;
  for (let i = 0; i < digitos.length; i++) {
    let d = Number(digitos[digitos.length - 1 - i]);
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; }
    soma += d;
  }
  return (10 - (soma % 10)) % 10;
}

/**
 * Formas do mesmo ICCID: a 1NCE usa 19 dígitos na API e imprime 20 (com o dígito de Luhn);
 * o GSystem e a planilha podem ter qualquer um dos dois.
 */
export function variantesIccid(iccid: unknown): string[] {
  const d = so(iccid);
  if (!d) return [];
  const out = new Set<string>([d]);
  if (d.length === 19) out.add(d + digitoLuhn(d));
  if (d.length === 20 && digitoLuhn(d.slice(0, 19)) === Number(d[19])) out.add(d.slice(0, 19));
  return [...out];
}

/** ICCID que a API da 1NCE aceita (19 dígitos) a partir de qualquer forma. */
export function iccidParaApi(iccid: unknown): string {
  const d = so(iccid);
  if (d.length === 20 && digitoLuhn(d.slice(0, 19)) === Number(d[19])) return d.slice(0, 19);
  return d;
}

export type CamposNce = {
  nce_iccid: string;
  nce_status: string | null;
  nce_ip: string | null;
  nce_imei: string | null;
  nce_imei_lock: boolean | null;
  nce_label: string | null;
  nce_msisdn: string | null;
  nce_ativacao: string | null;
  nce_quota_nivel: number | null;
};

/** Converte um SIM da API nos campos nce_* do Estoque; null quando não tem ICCID utilizável. */
export function camposDoSim(s: SimNce): CamposNce | null {
  const iccid = iccidParaApi(s.iccid ?? s.iccid_with_luhn);
  if (!/^\d{15,22}$/.test(iccid)) return null;
  const nivel = num(s.quota_status?.id);
  const ativ = txt(s.activation_date);
  return {
    nce_iccid: iccid,
    nce_status: txt(s.status),
    nce_ip: txt(s.ip_address),
    nce_imei: txt(s.imei),
    nce_imei_lock: typeof s.imei_lock === "boolean" ? s.imei_lock : null,
    nce_label: txt(s.label),
    nce_msisdn: txt(s.msisdn),
    nce_ativacao: ativ && !Number.isNaN(Date.parse(ativ.replace(/\+0000$/, "Z"))) ? new Date(Date.parse(ativ.replace(/\+0000$/, "Z"))).toISOString() : null,
    nce_quota_nivel: nivel != null && nivel >= 0 && nivel <= 2 ? nivel : null,
  };
}

/**
 * Em qual linha do Estoque o SIM entra: a que já tem esse ICCID em alguma forma;
 * senão uma nova, com o ICCID impresso (20 dígitos, com Luhn).
 */
export function chaveNoEstoque(s: SimNce, existentes: Set<string>): { iccid: string; novo: boolean } | null {
  const base = iccidParaApi(s.iccid ?? s.iccid_with_luhn);
  if (!base) return null;
  const formas = [...variantesIccid(base), ...variantesIccid(s.iccid_with_luhn)];
  const achado = formas.find((f) => existentes.has(f));
  if (achado) return { iccid: achado, novo: false };
  const comLuhn = so(s.iccid_with_luhn) || (base.length === 19 ? base + digitoLuhn(base) : base);
  return /^\d{8,22}$/.test(comLuhn) ? { iccid: comLuhn, novo: true } : null;
}

/** Campos da cota de dados para o Estoque. */
export function camposDaCota(c: CotaNce | null | undefined): { nce_dados_restante_mb: number | null; nce_dados_total_mb: number | null; nce_validade: string | null } {
  const exp = txt(c?.expiry_date);
  return {
    nce_dados_restante_mb: num(c?.volume),
    nce_dados_total_mb: num(c?.total_volume),
    nce_validade: exp && !Number.isNaN(Date.parse(exp)) ? new Date(exp).toISOString() : null,
  };
}

export const ROTULO_CONEXAO: Record<string, string> = {
  ONLINE: "Online (com dados)",
  ATTACHED: "Registrado na rede",
  OFFLINE: "Offline",
  BLOCKED: "Bloqueado",
};
export const rotuloConexao = (s: string | null | undefined) => (s ? ROTULO_CONEXAO[s] ?? s : "—");

export const ROTULO_QUOTA = ["Mais de 20% da franquia", "Menos de 20% da franquia", "Franquia esgotada"];
export const rotuloQuota = (n: number | null | undefined) => (n == null ? "—" : ROTULO_QUOTA[n] ?? "—");

export const rotuloStatusSim = (s: string | null | undefined) => (s === "Enabled" ? "Ativo" : s === "Disabled" ? "Desativado" : s ?? "—");

/** Franquia em texto: "435,8 MB de 500 MB (87%)". */
export function textoFranquia(restante: number | null | undefined, total: number | null | undefined): string {
  if (restante == null) return "—";
  const mb = (v: number) => (Math.abs(v) >= 1024 ? `${(v / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} GB` : `${v.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`);
  if (!total) return mb(restante);
  const pct = Math.max(0, Math.round((restante / total) * 100));
  return `${mb(restante)} de ${mb(total)} (${pct}%)`;
}

/** Soma do uso no período, em MB e SMS, e a série diária (dia AAAA-MM-DD). */
export function resumoUso(stats: UsoDiaNce[] | null | undefined): { dadosMb: number; sms: number; dias: { dia: string; mb: number; sms: number }[] } {
  const dias = (stats || [])
    .map((s) => ({ dia: String(s.date ?? "").slice(0, 10), mb: num(s.data?.volume) ?? 0, sms: num(s.sms?.volume) ?? 0 }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.dia))
    .sort((a, b) => a.dia.localeCompare(b.dia));
  return {
    dadosMb: Math.round(dias.reduce((t, d) => t + d.mb, 0) * 1000) / 1000,
    sms: dias.reduce((t, d) => t + d.sms, 0),
    dias,
  };
}

/** Dia AAAA-MM-DD (fuso de São Paulo) somando n dias. */
export function diaSP(base: Date, somar = 0): string {
  return new Date(base.getTime() + somar * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export type ChipParaAlerta = {
  iccid: string;
  numero?: string | null;
  nce_label?: string | null;
  nce_status?: string | null;
  nce_quota_nivel?: number | null;
  nce_dados_restante_mb?: number | null;
  nce_dados_total_mb?: number | null;
  nce_validade?: string | null;
};

/**
 * Situação da franquia de dados: pelo indicador da lista de SIMs (0/1/2) ou, quando ele não vem
 * (contas híbridas), pela cota lida do chip (menos de 20% = baixa; zero ou negativa = esgotada).
 */
export function situacaoFranquia(c: Pick<ChipParaAlerta, "nce_quota_nivel" | "nce_dados_restante_mb" | "nce_dados_total_mb">): "ok" | "baixa" | "esgotada" | null {
  const r = c.nce_dados_restante_mb, t = c.nce_dados_total_mb;
  if (c.nce_quota_nivel === 2 || (r != null && r <= 0)) return "esgotada";
  if (c.nce_quota_nivel === 1 || (r != null && t != null && t > 0 && r / t < 0.2)) return "baixa";
  if (c.nce_quota_nivel === 0 || r != null) return "ok";
  return null;
}

export type AlertaNce = { iccid: string; tipo: "dados_baixo" | "dados_esgotado" | "validade"; chave: string; mensagem: string };

/**
 * Alertas de um chip. A chave leva o total da franquia (ou a data de validade), então depois de uma
 * recarga ou renovação a mesma situação volta a avisar; enquanto nada muda, avisa uma vez só.
 * Chip desativado não gera alerta.
 */
export function alertasDoChip(c: ChipParaAlerta, hoje: Date, diasValidade: number): AlertaNce[] {
  if (c.nce_status === "Disabled") return [];
  const out: AlertaNce[] = [];
  const nome = c.nce_label ? `${c.iccid} (${c.nce_label})` : c.iccid;
  const total = c.nce_dados_total_mb ?? "?";
  const sit = situacaoFranquia(c);
  if (sit === "esgotada") {
    out.push({ iccid: c.iccid, tipo: "dados_esgotado", chave: `dados_esgotado:${total}`, mensagem: `Chip ${nome}: franquia de dados esgotada.` });
  } else if (sit === "baixa") {
    out.push({
      iccid: c.iccid, tipo: "dados_baixo", chave: `dados_baixo:${total}`,
      mensagem: `Chip ${nome}: menos de 20% da franquia de dados (${textoFranquia(c.nce_dados_restante_mb, c.nce_dados_total_mb)}).`,
    });
  }
  if (c.nce_validade) {
    const dia = diaSP(new Date(c.nce_validade));
    const limite = diaSP(hoje, diasValidade);
    if (dia <= limite) {
      const vencido = dia < diaSP(hoje);
      out.push({
        iccid: c.iccid, tipo: "validade", chave: `validade:${dia}`,
        mensagem: `Chip ${nome}: ${vencido ? "validade vencida em" : "validade termina em"} ${dia.split("-").reverse().join("/")}.`,
      });
    }
  }
  return out;
}

export type AcaoNce = "reset" | "ativar" | "desativar" | "recarga";

export const ACOES_NCE: Record<AcaoNce, { rotulo: string; soGestor: boolean; aviso: string }> = {
  reset: {
    rotulo: "Resetar conexão", soGestor: false,
    aviso: "Derruba a sessão de dados do chip para o equipamento se registrar de novo na rede. Não tem custo.",
  },
  ativar: {
    rotulo: "Ativar chip", soGestor: true,
    aviso: "Ativa o chip na 1NCE. Chip ativo passa a contar na cobrança.",
  },
  desativar: {
    rotulo: "Desativar chip", soGestor: true,
    aviso: "Desativa o chip na 1NCE: o equipamento fica sem comunicação até ser ativado de novo.",
  },
  recarga: {
    rotulo: "Recarregar franquia (top up)", soGestor: true,
    aviso: "Compra mais franquia de dados/SMS para o chip. Gera um pedido com cobrança na 1NCE.",
  },
};

export const FORMAS_PAGAMENTO = ["monthlyinvoice", "boleto", "banktransfer", "creditcard"] as const;
export type FormaPagamento = (typeof FORMAS_PAGAMENTO)[number];
export const ROTULO_PAGAMENTO: Record<FormaPagamento, string> = {
  monthlyinvoice: "Fatura mensal", boleto: "Boleto", banktransfer: "Transferência bancária", creditcard: "Cartão de crédito",
};

/** Motivo obrigatório para ações com custo ou que cortam o serviço. */
export function validarAcao(acao: AcaoNce, motivo: string | null | undefined): string | null {
  if (acao === "reset") return null;
  return (motivo ?? "").trim().length >= 5 ? null : "Escreva o motivo (pelo menos 5 letras).";
}
