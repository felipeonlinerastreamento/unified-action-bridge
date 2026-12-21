/**
 * Chips Kore (API GSIM da Saitro, https://kore.saitro.com/api). Regras puras, testadas em kore.test.ts:
 * leitura do SIM Card da API → colunas kore_* de estoque_chips, datas "dd/mm/aaaa hh:mm:ss" (horário de
 * Brasília), consumo "439,56 MB", alertas de chip instalado sem conexão e rótulos da tela.
 */
import { variantesIccid } from "@/lib/nce";

const so = (v: unknown) => String(v ?? "").replace(/\D/g, "");
const txt = (v: unknown) => {
  const s = v == null ? "" : String(v).trim();
  return s ? s : null;
};

export type SimKore = {
  id_simcard?: number | string | null;
  iccid?: string | null;
  msisdn?: string | null;
  data_hlr?: string | null;
  ultimo_acesso?: string | null;
  dt_ultimo_acesso?: string | null;
  rede?: string | null;
  consumo?: string | null;
  operadora?: string | null;
  status?: string | null;
  motivo_bloqueio?: string | null;
  conexao?: string | null;
  ultima_apn?: string | null;
  tecnologia?: string | null;
  bloqueio_funcional?: boolean | null;
  bloqueio_administrativo?: boolean | null;
  suspensao?: boolean | null;
  servicos?: { dados?: { consumo_bytes?: number | string | null; consumo?: string | null } | null } | null;
};

/** "29/08/2017 16:24:44" (horário de Brasília, -03) → ISO; aceita também ISO. Vazio/inválido → null. */
export function dataKore(v: unknown): string | null {
  const s = txt(v);
  if (!s) return null;
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (m) {
    const [, d, mes, a, h = "00", mi = "00", se = "00"] = m;
    const iso = `${a}-${mes}-${d}T${h}:${mi}:${se}-03:00`;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? new Date(t).toISOString() : null;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** "439,56 MB" / "1,2 GB" / "300 KB" / "512 B" → MB. Vazio/inválido → null. */
export function mbDoTexto(v: unknown): number | null {
  const s = txt(v);
  if (!s) return null;
  const m = s.replace(/\./g, "").match(/([\d]+(?:,\d+)?)\s*(TB|GB|MB|KB|B)\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const fator: Record<string, number> = { TB: 1024 * 1024, GB: 1024, MB: 1, KB: 1 / 1024, B: 1 / (1024 * 1024) };
  return Math.round(n * fator[m[2].toUpperCase()] * 1000) / 1000;
}

export type CamposKore = {
  kore_msisdn: string | null;
  kore_id_simcard: number | null;
  kore_status: string | null;
  kore_motivo_bloqueio: string | null;
  kore_conexao: string | null;
  kore_ultimo_acesso: string | null;
  kore_ativacao: string | null;
  kore_rede: string | null;
  kore_operadora: string | null;
  kore_ultima_apn: string | null;
  kore_tecnologia: string | null;
  kore_consumo_mb: number | null;
  kore_bloqueio_funcional: boolean | null;
  kore_bloqueio_administrativo: boolean | null;
  kore_suspenso: boolean | null;
};

const bool = (v: unknown) => (typeof v === "boolean" ? v : v == null ? null : String(v).toLowerCase() === "true");

/** SIM Card da API → colunas kore_*; null quando não tem ICCID válido. */
export function camposDoSimKore(s: SimKore): (CamposKore & { iccid: string }) | null {
  const iccid = so(s.iccid);
  if (iccid.length < 15 || iccid.length > 22) return null;
  const bytes = Number(s.servicos?.dados?.consumo_bytes);
  const id = Number(s.id_simcard);
  return {
    iccid,
    kore_msisdn: so(s.msisdn) || null,
    kore_id_simcard: Number.isFinite(id) && id > 0 ? id : null,
    kore_status: txt(s.status)?.toLowerCase() ?? null,
    kore_motivo_bloqueio: txt(s.motivo_bloqueio),
    kore_conexao: (txt(s.conexao)?.toLowerCase() ?? null)?.replace(/^nunca_conecto$/, "nunca_conectou") ?? null,
    kore_ultimo_acesso: dataKore(s.ultimo_acesso ?? s.dt_ultimo_acesso),
    kore_ativacao: dataKore(s.data_hlr),
    kore_rede: txt(s.rede),
    kore_operadora: txt(s.operadora),
    kore_ultima_apn: txt(s.ultima_apn),
    kore_tecnologia: txt(s.tecnologia),
    kore_consumo_mb: Number.isFinite(bytes) && bytes >= 0 && s.servicos?.dados?.consumo_bytes != null
      ? Math.round((bytes / (1024 * 1024)) * 1000) / 1000
      : mbDoTexto(s.servicos?.dados?.consumo ?? s.consumo),
    kore_bloqueio_funcional: bool(s.bloqueio_funcional),
    kore_bloqueio_administrativo: bool(s.bloqueio_administrativo),
    kore_suspenso: bool(s.suspensao),
  };
}

/** Linha do Estoque do chip: o mesmo ICCID com ou sem o dígito verificador; senão é chip novo. */
export function chaveKoreNoEstoque(iccid: string, existentes: Set<string>): { iccid: string; novo: boolean } {
  for (const v of variantesIccid(iccid)) if (existentes.has(v)) return { iccid: v, novo: false };
  return { iccid, novo: true };
}

/** MSISDN para a API: com 55 na frente (a Kore usa assim na entrada e na saída). */
export function msisdnParaApi(v: unknown): string {
  const d = so(v);
  if (!d) return "";
  return d.startsWith("55") && d.length >= 12 ? d : `55${d}`;
}

/** Páginas: "proxima" da resposta; null quando acabou. */
export function proximaPagina(meta: { pagina?: number | null; proxima?: string | null } | null | undefined): number | null {
  if (!meta?.proxima) return null;
  const m = String(meta.proxima).match(/[?&]pagina=(\d+)/);
  if (m) return Number(m[1]);
  return meta.pagina != null ? Number(meta.pagina) + 1 : null;
}

// ------------------------------------------------------------------ rótulos
export const ROTULO_CONEXAO_KORE: Record<string, string> = { online: "Online", offline: "Offline", nunca_conectou: "Nunca conectou" };
export const rotuloConexaoKore = (s: string | null | undefined) => (s ? ROTULO_CONEXAO_KORE[s] ?? s : "—");
export const rotuloStatusKore = (s: string | null | undefined, suspenso?: boolean | null) =>
  suspenso ? "Suspenso" : s === "bloqueado" ? "Bloqueado" : s === "desbloqueado" ? "Ativo" : s ?? "—";

/** Tempo desde o último acesso: "agora", "há 25 min", "há 5 h", "há 3 dias". */
export function haQuantoTempo(iso: string | null | undefined, agora: Date = new Date()): string {
  if (!iso) return "—";
  const min = Math.floor((agora.getTime() - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(min)) return "—";
  if (min < 2) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.floor(h / 24)} dias`;
}

// ------------------------------------------------------------------ alertas
export type ChipParaAlertaKore = {
  iccid: string;
  numero?: string | null;
  kore_msisdn?: string | null;
  kore_status?: string | null;
  kore_conexao?: string | null;
  kore_ultimo_acesso?: string | null;
  kore_suspenso?: boolean | null;
  /** O chip está num equipamento (GSystem "Com_Equipamento" ou estoque "Vinculado"): só esses geram alerta. */
  instalado: boolean;
};

export type AlertaKore = { iccid: string; tipo: "sem_conexao" | "nunca_conectou" | "bloqueado"; chave: string; mensagem: string };

/**
 * Alertas de chip instalado: sem acesso há mais de `horas` (chave muda a cada novo último acesso, então
 * avisa de novo se o chip voltar e cair outra vez), nunca conectou, ou bloqueado/suspenso.
 */
export function alertasDoChipKore(c: ChipParaAlertaKore, agora: Date, horas: number): AlertaKore[] {
  if (!c.instalado) return [];
  const nome = c.numero || c.kore_msisdn || c.iccid;
  if (c.kore_status === "bloqueado" || c.kore_suspenso) {
    return [{ iccid: c.iccid, tipo: "bloqueado", chave: `bloqueado:${c.kore_suspenso ? "suspenso" : "bloqueado"}`, mensagem: `${nome}: ${c.kore_suspenso ? "suspenso" : "bloqueado"} na Kore` }];
  }
  if (c.kore_conexao === "nunca_conectou" || (!c.kore_ultimo_acesso && c.kore_conexao !== "online")) {
    return [{ iccid: c.iccid, tipo: "nunca_conectou", chave: "nunca_conectou", mensagem: `${nome}: instalado e nunca conectou` }];
  }
  if (c.kore_conexao === "online" || !c.kore_ultimo_acesso) return [];
  const horasSem = (agora.getTime() - Date.parse(c.kore_ultimo_acesso)) / 3_600_000;
  if (!(horasSem >= horas)) return [];
  return [{
    iccid: c.iccid, tipo: "sem_conexao", chave: `sem_conexao:${c.kore_ultimo_acesso}`,
    mensagem: `${nome}: sem conexão ${haQuantoTempo(c.kore_ultimo_acesso, agora)}`,
  }];
}

// ------------------------------------------------------------------ ações
export type AcaoKore = "bloquear" | "desbloquear";
export const ACOES_KORE: Record<AcaoKore, { rotulo: string; aviso: string }> = {
  bloquear: { rotulo: "Bloquear linha", aviso: "O chip para de navegar até ser desbloqueado." },
  desbloquear: { rotulo: "Desbloquear linha", aviso: "O chip volta a navegar." },
};

export function validarAcaoKore(acao: AcaoKore, motivo: string | null | undefined): string | null {
  if (!ACOES_KORE[acao]) return "Ação inválida.";
  if (String(motivo ?? "").trim().length < 5) return "Informe o motivo (ao menos 5 letras).";
  return null;
}

/** Número da solicitação devolvido pela Saitro em bloquear/desbloquear (formatos variam). */
export function solicitacaoDaResposta(r: unknown): string | null {
  if (r == null) return null;
  if (typeof r === "number") return String(r);
  if (typeof r === "string") return r.match(/\d{2,}/)?.[0] ?? null;
  const o = r as any;
  const v = o.id_solicitacao ?? o.solicitacao ?? o.id ?? o.txt?.id_solicitacao ?? o.txt?.solicitacao ?? (typeof o.txt === "number" ? o.txt : null);
  return v != null ? String(v) : null;
}
