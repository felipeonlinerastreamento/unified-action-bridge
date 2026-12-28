// Leitura das respostas da API de integração da Systemsat (SSX). Regras puras, testadas; adaptadas do
// cliente do Online 360. O formato varia entre contas (lista dentro de objeto, telemetria pelo número),
// por isso a leitura procura os campos pelo nome.

import { gpsDoRegistro, type GpsRegistro } from "./rastreio";

/** Procura o token na resposta do login (texto puro ou campo com "token" no nome). */
export function acharToken(v: unknown): string | undefined {
  if (typeof v === "string") {
    const s = v.trim().replace(/^"|"$/g, "");
    return s.length > 20 && !s.includes(" ") ? s : undefined;
  }
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (/token/i.test(k) && typeof x === "string" && x.length > 20) return x;
    for (const x of Object.values(v as Record<string, unknown>)) {
      const t = acharToken(x);
      if (t) return t;
    }
  }
  return undefined;
}

export type EsquemaToken = "Bearer" | "puro";

/**
 * Chamada autorizada na Systemsat: em 401/403 repete uma vez com o outro formato do cabeçalho ("Bearer <token>"
 * ou o token puro), como o Online 360. Devolve a resposta e o formato que funcionou (ou o de antes, se nenhum).
 */
export async function comEsquemaDoToken<R extends { status: number }>(
  token: string, esquema: EsquemaToken, enviar: (autorizacao: string) => Promise<R>,
): Promise<{ resposta: R; esquema: EsquemaToken }> {
  const cabecalho = (e: EsquemaToken) => (e === "Bearer" ? `Bearer ${token}` : token);
  const resposta = await enviar(cabecalho(esquema));
  if (resposta.status !== 401 && resposta.status !== 403) return { resposta, esquema };
  const outro: EsquemaToken = esquema === "Bearer" ? "puro" : "Bearer";
  const segunda = await enviar(cabecalho(outro));
  return segunda.status === 401 || segunda.status === 403 ? { resposta, esquema } : { resposta: segunda, esquema: outro };
}

/** O maior vetor de objetos da resposta (as posições vêm em um vetor, às vezes dentro de outro objeto). */
export function maiorLista(v: unknown): Record<string, unknown>[] {
  let melhor: Record<string, unknown>[] = [];
  const visitar = (x: unknown, nivel: number) => {
    if (nivel > 4 || !x || typeof x !== "object") return;
    if (Array.isArray(x)) {
      if (x.length > melhor.length && x.every((i) => i && typeof i === "object" && !Array.isArray(i))) melhor = x as Record<string, unknown>[];
      return;
    }
    for (const y of Object.values(x as Record<string, unknown>)) visitar(y, nivel + 1);
  };
  visitar(v, 0);
  return melhor;
}

const ROTULOS = ["Name", "Description", "TelemetryName", "Nome", "Descricao", "Code"];
const IDS_TELEMETRIA = ["TelemetryId", "IdTelemetry", "TelemetryIntegrationCode", "TelemetryCode", "Id"];

/** Dicionário id → nome da lista de telemetrias da conta (Telemetry/List). */
export function dicionarioTelemetrias(lista: Record<string, unknown>[]): Map<string, string> {
  const d = new Map<string, string>();
  for (const t of lista) {
    const nome = ["Name", "Description", "TelemetryName", "Nome", "Descricao"].map((k) => t[k]).find((x) => typeof x === "string" && x.trim());
    if (!nome) continue;
    for (const k of IDS_TELEMETRIA) {
      const id = t[k];
      if (typeof id === "string" || typeof id === "number") d.set(String(id), String(nome).trim());
    }
  }
  return d;
}

/**
 * A posição pode trazer a telemetria só pelo número ("ListTelemetry": {"322": 224174}); acrescenta o nome
 * do dicionário ("Odômetro [322]") para a CAN ser reconhecida pelo nome.
 */
export function nomearTelemetrias<T>(v: T, dic: Map<string, string>): T {
  if (!dic.size) return v;
  const visitar = (x: unknown, nivel: number, pai = ""): unknown => {
    if (nivel > 6 || !x || typeof x !== "object") return x;
    if (Array.isArray(x)) return x.map((i) => visitar(i, nivel + 1, pai));
    const o = x as Record<string, unknown>;
    const copia: Record<string, unknown> = {};
    for (const [k, y] of Object.entries(o)) copia[k] = visitar(y, nivel + 1, k);
    const chaves = Object.keys(o);
    if (/telemetr/i.test(pai) && chaves.length && chaves.every((k) => /^\d+$/.test(k)) && chaves.some((k) => dic.has(k))) {
      for (const k of chaves) {
        const nome = dic.get(k);
        if (nome) copia[`${nome.replace(/[.[\]]/g, " ").replace(/\s+/g, " ").trim()} [${k}]`] = copia[k];
      }
      return copia;
    }
    if (!ROTULOS.some((k) => typeof o[k] === "string" && String(o[k]).trim())) {
      const id = IDS_TELEMETRIA.map((k) => o[k]).find((y) => (typeof y === "string" || typeof y === "number") && dic.has(String(y)));
      if (id !== undefined) copia.Name = dic.get(String(id));
    }
    return copia;
  };
  return visitar(v, 0) as T;
}

/** Achata o registro em caminho → valor. Itens de vetor com nome viram "Bloco[Nome].Valor". */
export function achatar(v: unknown, prefixo = "", saida = new Map<string, unknown>()): Map<string, unknown> {
  if (Array.isArray(v)) {
    for (const item of v) {
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const o = item as Record<string, unknown>;
        const r = ROTULOS.map((k) => o[k]).find((x) => (typeof x === "string" || typeof x === "number") && String(x).length < 60);
        achatar(item, r !== undefined ? `${prefixo}[${r}]` : `${prefixo}[]`, saida);
      } else achatar(item, `${prefixo}[]`, saida);
    }
  } else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) achatar(x, prefixo ? `${prefixo}.${k}` : k, saida);
  } else saida.set(prefixo, v);
  return saida;
}

const RE_DATA = /date|time|data|hora/i;

/** Data da posição (campo de data no primeiro nível; a Systemsat manda sem fuso, horário de Brasília). */
export function dataDe(plano: Map<string, unknown>): number | undefined {
  const chaves = [...plano.keys()].filter((k) => RE_DATA.test(k) && !/[.[]/.test(k));
  // Prefere a data do GPS/evento à de gravação no servidor.
  chaves.sort((a, b) => Number(/gps|event|position|posic/i.test(b)) - Number(/gps|event|position|posic/i.test(a)));
  for (const k of chaves) {
    const v = plano.get(k);
    if (typeof v !== "string" && typeof v !== "number") continue;
    let t: number;
    if (typeof v === "number") t = v;
    else if (/[zZ]|[+-]\d\d:?\d\d$/.test(v)) t = Date.parse(v);
    else t = Date.parse(`${v.replace(" ", "T")}-03:00`);
    if (Number.isFinite(t) && t > Date.UTC(2000, 0, 1)) return t;
  }
  return undefined;
}

const numero = (v: unknown): number | undefined => {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!/^-?\d+([.,]\d+)?$/.test(s)) return undefined;
  return Number(s.replace(",", "."));
};

/** Ignição do registro: campo com "igni"/"ignition" (bool, 0/1, "Ligada"/"On"). null quando não há. */
export function ignicaoDe(plano: Map<string, unknown>): boolean | null {
  for (const [k, v] of plano) {
    if (!/igni/i.test(k) || /date|time|data|hora|count|cont/i.test(k)) continue;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    if (typeof v === "string") {
      const s = v.trim().toLowerCase();
      if (/^(true|1|on|ligad[ao]|sim)$/.test(s)) return true;
      if (/^(false|0|off|desligad[ao]|nao|não)$/.test(s)) return false;
    }
  }
  return null;
}

/** Nomes dos campos de telemetria (CAN) com valor numérico no registro. */
export function camposTelemetria(plano: Map<string, unknown>): string[] {
  const nomes: string[] = [];
  for (const [k, v] of plano) {
    if (!/telemetr|can\b|canbus|can\./i.test(k)) continue;
    if (/(^|\.)(id|code|unit|type)$/i.test(k)) continue;
    const n = numero(v);
    if (n === undefined) continue;
    nomes.push(k);
  }
  return nomes;
}

export type PosicaoSystemsat = { em: number | null; ignicao: boolean | null; campos: string[]; valores: Array<[string, unknown]>; gps: GpsRegistro | null };

/** A posição mais recente da lista, com ignição e campos de CAN. */
export function ultimaPosicao(registros: Record<string, unknown>[]): PosicaoSystemsat | null {
  let melhor: PosicaoSystemsat | null = null;
  for (const r of registros) {
    const plano = achatar(r);
    const em = dataDe(plano) ?? null;
    if (melhor && (em ?? 0) < (melhor.em ?? 0)) continue;
    const campos = camposTelemetria(plano);
    melhor = { em, ignicao: ignicaoDe(plano), campos, valores: campos.map((k) => [k, plano.get(k)] as [string, unknown]), gps: gpsDoRegistro(r) };
  }
  return melhor;
}
