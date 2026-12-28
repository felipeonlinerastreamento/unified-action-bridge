// Regras puras da frota nas plataformas de rastreamento (Systemsat/SSX e YUV) para o Reconnect e
// Relatórios › Rastreamento: leitura tolerante dos registros da lista de unidades, faixas de
// comunicação, linhas para o Reconnect e resumos dos relatórios. Sem rede nem banco; testadas em
// rastreio.test.ts. As chamadas às APIs ficam em teste-instalacao.server.ts (mesmo login do teste
// de instalação).
//
// As APIs não publicam os nomes dos campos da lista de unidades, então cada campo aceita vários
// nomes, sem diferenciar maiúsculas, "_" ou "-".

import { chavePlaca, extrairPlaca } from "./reconnect";

export type Plataforma = "systemsat" | "yuv";
export const PLATAFORMAS: Plataforma[] = ["systemsat", "yuv"];
export const NOME_PLATAFORMA: Record<Plataforma, string> = { systemsat: "Systemsat", yuv: "YUV" };

export type PosicaoRastreio = {
  plataforma: Plataforma;
  /** IMEI / número de série do rastreador. */
  equipamento: string;
  /** Placa reconhecida (sem hífen) ou o identificador limpo quando não há placa. */
  placa: string;
  /** Nome da unidade como veio da plataforma. */
  identificador: string;
  cliente: string;
  /** Última vez que o rastreador falou com a plataforma (ISO), se houver. */
  ultimaComunicacao: string | null;
  /** Data da última posição de GPS (ISO), se houver. */
  ultimaPosicao: string | null;
  ignicao: boolean | null;
  lat: number | null;
  lng: number | null;
  endereco: string | null;
  velocidade: number | null;
  tensao: string | null;
  /** Falso quando a plataforma diz que o equipamento/unidade está inativo. */
  ativo: boolean;
};

const chaveCampo = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Valor do primeiro nome de campo encontrado (também um nível abaixo: Position.Latitude). */
export function pegar(obj: unknown, nomes: string[]): unknown {
  if (!obj || typeof obj !== "object") return undefined;
  const procurados = nomes.map(chaveCampo);
  const nivel = (o: Record<string, unknown>) => {
    const mapa = new Map<string, unknown>();
    for (const [k, v] of Object.entries(o)) if (!mapa.has(chaveCampo(k))) mapa.set(chaveCampo(k), v);
    for (const p of procurados) {
      const v = mapa.get(p);
      if (v !== undefined && v !== null && v !== "" && typeof v !== "object") return v;
    }
    return undefined;
  };
  const direto = nivel(obj as Record<string, unknown>);
  if (direto !== undefined) return direto;
  for (const v of Object.values(obj as Record<string, unknown>)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const achado = nivel(v as Record<string, unknown>);
      if (achado !== undefined) return achado;
    }
  }
  return undefined;
}

const CAMPOS = {
  equipamento: ["TrackerSerialNumber", "TrackerSerial", "SerialNumber", "Serial", "TrackerIdentifier", "TrackerCode", "TrackerId", "deviceImei", "Imei", "deviceSerial", "TrackerIntegrationCode"],
  placa: ["LicensePlate", "Plate", "VehiclePlate", "plateNumber", "TrackedUnitPlate", "assetIdentifier", "TrackedUnit", "TrackedUnitName", "TrackedUnitDescription", "TrackedUnitIdentifier", "UnitName", "assetPrefix", "Identifier", "Description"],
  cliente: ["ClientName", "ClientDescription", "ClientCorporateName", "CustomerName", "Customer", "Client", "fleetName"],
  ultimaComunicacao: ["LastCommunicationDate", "LastCommunication", "CommunicationDate", "lastHeartbeat", "lastHeartbeatAt", "heartbeatAt", "LastHeartbeatDate", "ReceivedDate", "ReceiveDate", "DateReceived", "ServerDate", "UpdateDate", "LastUpdate", "updatedAt", "EventDate", "PositionDate", "GpsDate", "Date"],
  ultimaPosicao: ["PositionDate", "GpsDate", "lastPositionAt", "lastGpsAt", "gpsTime", "EventDate", "Date"],
  ignicao: ["Ignition", "IgnitionOn", "IgnitionStatus", "ignitionState"],
  lat: ["Latitude", "Lat"],
  lng: ["Longitude", "Lng", "Lon", "Long"],
  endereco: ["Address", "FullAddress", "Location", "Endereco"],
  velocidade: ["Speed", "Velocity", "Velocidade"],
  tensao: ["Voltage", "BatteryVoltage", "MainVoltage", "PowerVoltage", "ExternalVoltage", "batteryLevel", "battery"],
  ativo: ["Active", "IsActive", "Enabled", "enabled", "Status", "status", "Situation"],
};

/** Data das APIs: ISO (sem fuso = horário de Brasília), "/Date(ms)/", epoch em segundos ou ms. */
/**
 * Data de uma plataforma em ISO (UTC). Sem fuso no texto: `fusoSemZona` diz qual é (Systemsat manda hora de
 * Brasília, -03:00; a API da YUV manda UTC sem o "Z", então ela usa "Z").
 */
export function lerData(v: unknown, fusoSemZona: "-03:00" | "Z" = "-03:00"): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString();
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v <= 0) return null;
    const ms = v < 1e11 ? v * 1000 : v;
    return new Date(ms).toISOString();
  }
  const s = String(v).trim();
  const ms = s.match(/\/Date\((-?\d+)/);
  if (ms) return new Date(Number(ms[1])).toISOString();
  if (/^\d{10,13}$/.test(s)) return lerData(Number(s));
  const br = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/);
  if (br) {
    const [, d, m, a, h = "0", mi = "0", se = "0"] = br;
    return lerData(`${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}T${h.padStart(2, "0")}:${mi}:${se.padStart(2, "0")}`, fusoSemZona);
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const semFuso = !/(Z|[+-]\d{2}:?\d{2})$/i.test(s) && /T|\s\d/.test(s);
    const iso = semFuso ? `${s.replace(" ", "T")}${fusoSemZona}` : s;
    const d = new Date(iso);
    if (s.startsWith("0001-")) return null; // "data mínima" do .NET = nunca comunicou
    return isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

function lerNumero(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

export function lerIgnicao(v: unknown): boolean | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  const s = String(v).trim().toLowerCase();
  if (["true", "1", "on", "ligada", "ligado", "sim"].includes(s)) return true;
  if (["false", "0", "off", "desligada", "desligado", "nao", "não"].includes(s)) return false;
  return null;
}

function lerAtivo(v: unknown): boolean {
  if (v === undefined || v === null || v === "") return true;
  if (typeof v === "boolean") return v;
  const s = String(v).toLowerCase();
  return !/inativ|desativ|disabled|inactive|blocked|cancel/.test(s) && s !== "false" && s !== "0";
}

export type GpsRegistro = { lat: number; lng: number; endereco: string | null; velocidade: number | null };

/** Coordenadas do registro bruto; null quando a plataforma não informa. 0,0 é devolvido como veio (rastreador sem sinal de GPS). */
export function gpsDoRegistro(raw: unknown): GpsRegistro | null {
  const lat = lerNumero(pegar(raw, CAMPOS.lat));
  const lng = lerNumero(pegar(raw, CAMPOS.lng));
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  const endereco = pegar(raw, CAMPOS.endereco);
  return { lat, lng, endereco: typeof endereco === "string" ? endereco.trim() || null : null, velocidade: lerNumero(pegar(raw, CAMPOS.velocidade)) };
}

/** Converte um registro bruto de uma plataforma em posição padronizada. */
export function normalizarPosicao(plataforma: Plataforma, raw: unknown): PosicaoRastreio {
  const txt = (v: unknown) => (v === undefined || v === null ? "" : typeof v === "object" ? "" : String(v).trim());
  const identificador = txt(pegar(raw, CAMPOS.placa));
  const equipamento = txt(pegar(raw, CAMPOS.equipamento));
  const fuso = plataforma === "yuv" ? "Z" : "-03:00";
  const ultimaPosicao = lerData(pegar(raw, CAMPOS.ultimaPosicao), fuso);
  const tensaoBruta = pegar(raw, CAMPOS.tensao);
  return {
    plataforma,
    equipamento,
    placa: identificador ? extrairPlaca(identificador).replace(/-/g, "") || identificador : "",
    identificador,
    cliente: txt(pegar(raw, CAMPOS.cliente)),
    ultimaComunicacao: lerData(pegar(raw, CAMPOS.ultimaComunicacao), fuso) ?? ultimaPosicao,
    ultimaPosicao,
    ignicao: lerIgnicao(pegar(raw, CAMPOS.ignicao)),
    lat: lerNumero(pegar(raw, CAMPOS.lat)),
    lng: lerNumero(pegar(raw, CAMPOS.lng)),
    endereco: txt(pegar(raw, CAMPOS.endereco)) || null,
    velocidade: lerNumero(pegar(raw, CAMPOS.velocidade)),
    tensao: tensaoBruta === undefined || typeof tensaoBruta === "object" ? null : String(tensaoBruta),
    ativo: lerAtivo(pegar(raw, CAMPOS.ativo)),
  };
}

/** Lista de registros dentro da resposta (array direto ou em Result/Data/Items/data...). */
export function listaDaResposta(json: unknown): unknown[] {
  if (Array.isArray(json)) return json;
  if (!json || typeof json !== "object") return [];
  for (const k of ["Result", "result", "Data", "data", "Items", "items", "Records", "records", "List", "list", "Positions", "positions", "Value", "value"]) {
    const v = (json as any)[k];
    if (Array.isArray(v)) return v;
    if (v && typeof v === "object") {
      const dentro = listaDaResposta(v);
      if (dentro.length) return dentro;
    }
  }
  return [];
}

/** Token do login (AccessToken/Token/access_token, também dentro de Result/Data). */
export function tokenDaResposta(json: unknown): string | null {
  const v = pegar(json, ["AccessToken", "access_token", "Token", "token", "IdToken", "id_token", "Jwt"]);
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof json === "string" && json.trim().length > 20 && !/\s/.test(json.trim())) return json.trim().replace(/^"|"$/g, "");
  return null;
}

// ------------------------------------------------------------------ busca e veredito

/** Só dígitos e letras, maiúsculo (placa ou IMEI digitado de qualquer jeito). */
export const chaveConsulta = (s: string) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Posições que batem com a placa ou o IMEI/série consultado (IMEI aceita os últimos 6+ dígitos). */
export function filtrarPorConsulta(posicoes: PosicaoRastreio[], consulta: string): PosicaoRastreio[] {
  const c = chaveConsulta(consulta);
  if (c.length < 3) return [];
  const soDigitos = /^\d+$/.test(c);
  return posicoes.filter((p) => {
    if (chavePlaca(p.placa) === c || chaveConsulta(p.identificador) === c) return true;
    const eq = chaveConsulta(p.equipamento);
    if (!eq) return false;
    if (eq === c) return true;
    return soDigitos && c.length >= 6 && eq.endsWith(c);
  });
}

/**
 * Unidade de um teste na lista da plataforma: pela placa e, se a placa não aparecer, por cada ID do
 * equipamento (o serial escrito no aparelho e o número de série/IMEI do estoque, que é o que a Systemsat conhece).
 */
export function unidadeDoTeste(posicoes: PosicaoRastreio[], placa: string | null, ids: string[]): PosicaoRastreio | null {
  if (placa) {
    const p = maisRecente(filtrarPorConsulta(posicoes, placa));
    if (p) return p;
  }
  for (const id of ids) {
    const p = maisRecente(filtrarPorConsulta(posicoes, id));
    if (p) return p;
  }
  return null;
}

/** A mais recente primeiro (quem comunicou por último), sem data por último. */
export function maisRecente(posicoes: PosicaoRastreio[]): PosicaoRastreio | null {
  return [...posicoes].sort((a, b) => (Date.parse(b.ultimaComunicacao ?? "") || 0) - (Date.parse(a.ultimaComunicacao ?? "") || 0))[0] ?? null;
}

export type Veredito = "comunicando" | "atrasado" | "sem_comunicacao" | "nunca_comunicou" | "nao_encontrado";
export const VEREDITO_LABEL: Record<Veredito, string> = {
  comunicando: "Comunicando",
  atrasado: "Comunicação atrasada",
  sem_comunicacao: "Sem comunicação",
  nunca_comunicou: "Nunca comunicou",
  nao_encontrado: "Não encontrado na plataforma",
};

/** Comunicando até 30 min; atrasado até 24 h; acima disso sem comunicação. */
export const LIMITE_COMUNICANDO_MIN = 30;
export const LIMITE_ATRASADO_MIN = 24 * 60;

export function minutosDesde(iso: string | null, agora: Date): number | null {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((agora.getTime() - t) / 60_000));
}

export function veredito(p: PosicaoRastreio | null, agora: Date = new Date()): { veredito: Veredito; minutos: number | null } {
  if (!p) return { veredito: "nao_encontrado", minutos: null };
  const minutos = minutosDesde(p.ultimaComunicacao, agora);
  if (minutos === null) return { veredito: "nunca_comunicou", minutos };
  if (minutos <= LIMITE_COMUNICANDO_MIN) return { veredito: "comunicando", minutos };
  if (minutos <= LIMITE_ATRASADO_MIN) return { veredito: "atrasado", minutos };
  return { veredito: "sem_comunicacao", minutos };
}

/** "agora", "há 5 min", "há 2 h 10 min", "há 3 dias". */
export function textoAtraso(minutos: number | null): string {
  if (minutos === null) return "sem data de comunicação";
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${minutos} min`;
  if (minutos < 24 * 60) {
    const h = Math.floor(minutos / 60), m = minutos % 60;
    return m ? `há ${h} h ${m} min` : `há ${h} h`;
  }
  const d = Math.floor(minutos / (24 * 60));
  return `há ${d} dia${d > 1 ? "s" : ""}`;
}

/** Data/hora de Brasília: "21/12/2026 15:09". */
export function dataHoraBR(iso: string | null): string {
  const t = Date.parse(iso ?? "");
  if (!Number.isFinite(t)) return "—";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
    .format(new Date(t)).replace(",", "");
}

export function linkMapa(p: { lat: number | null; lng: number | null }): string | null {
  return p.lat != null && p.lng != null && (p.lat !== 0 || p.lng !== 0) ? `https://www.google.com/maps?q=${p.lat},${p.lng}` : null;
}

// ------------------------------------------------------------------ Reconnect

/** Horas mínimas sem comunicar para a placa entrar no Reconnect pela conexão. */
export const HORAS_MIN_RECONNECT = 24;

/**
 * Linhas no formato padrão da importação do Reconnect (MAPEAMENTO_PADRAO + Equipamento/Situação):
 * só unidades ativas e sem comunicar há pelo menos `minHoras` (ou sem data).
 */
export function linhasReconnect(posicoes: PosicaoRastreio[], agora: Date = new Date(), minHoras = HORAS_MIN_RECONNECT) {
  const linhas: { Placa: string; Cliente: string; "Última comunicação": string; Bateria: string; Equipamento: string; Situação: string }[] = [];
  let ativosComunicando = 0, inativos = 0;
  for (const p of posicoes) {
    if (!p.ativo) { inativos++; continue; }
    const min = minutosDesde(p.ultimaComunicacao, agora);
    if (min !== null && min < minHoras * 60) { ativosComunicando++; continue; }
    linhas.push({
      Placa: p.identificador || p.placa || p.equipamento,
      Cliente: p.cliente,
      "Última comunicação": p.ultimaComunicacao ?? "",
      Bateria: p.tensao ?? "",
      Equipamento: p.equipamento,
      Situação: "Ativo",
    });
  }
  return { linhas, total: posicoes.length, comunicando: ativosComunicando, inativos };
}

// ------------------------------------------------------------------ Relatório: comunicação da frota

export type FaixaComunicacao = "ate_1h" | "ate_24h" | "de_1_3d" | "de_3_7d" | "mais_7d" | "nunca";
export const FAIXAS: FaixaComunicacao[] = ["ate_1h", "ate_24h", "de_1_3d", "de_3_7d", "mais_7d", "nunca"];
export const FAIXA_LABEL: Record<FaixaComunicacao, string> = {
  ate_1h: "Comunicando (até 1 h)", ate_24h: "1 h a 24 h", de_1_3d: "1 a 3 dias", de_3_7d: "3 a 7 dias", mais_7d: "Mais de 7 dias", nunca: "Nunca comunicou",
};

export function faixaComunicacao(iso: string | null, agora: Date = new Date()): FaixaComunicacao {
  const m = minutosDesde(iso, agora);
  if (m === null) return "nunca";
  if (m <= 60) return "ate_1h";
  if (m <= 24 * 60) return "ate_24h";
  if (m <= 3 * 24 * 60) return "de_1_3d";
  if (m <= 7 * 24 * 60) return "de_3_7d";
  return "mais_7d";
}

export type LinhaFrota = { cliente: string; plataforma: Plataforma; total: number; semComunicar24h: number; percentualComunicando: number } & Record<FaixaComunicacao, number>;

/** Por cliente e plataforma (só unidades ativas), ordenado por quem tem mais sem comunicar. */
export function resumoFrota(posicoes: PosicaoRastreio[], agora: Date = new Date()) {
  const mapa = new Map<string, LinhaFrota>();
  const totais: Record<FaixaComunicacao, number> & { total: number } = { total: 0, ate_1h: 0, ate_24h: 0, de_1_3d: 0, de_3_7d: 0, mais_7d: 0, nunca: 0 };
  for (const p of posicoes) {
    if (!p.ativo) continue;
    const f = faixaComunicacao(p.ultimaComunicacao, agora);
    const cliente = p.cliente || "(sem cliente)";
    const k = `${p.plataforma}|${cliente.toLowerCase()}`;
    let l = mapa.get(k);
    if (!l) { l = { cliente, plataforma: p.plataforma, total: 0, semComunicar24h: 0, percentualComunicando: 0, ate_1h: 0, ate_24h: 0, de_1_3d: 0, de_3_7d: 0, mais_7d: 0, nunca: 0 }; mapa.set(k, l); }
    l.total++; l[f]++; totais.total++; totais[f]++;
    if (f !== "ate_1h" && f !== "ate_24h") l.semComunicar24h++;
  }
  const linhas = [...mapa.values()].map((l) => ({ ...l, percentualComunicando: l.total ? Math.round(((l.ate_1h + l.ate_24h) / l.total) * 1000) / 10 : 0 }));
  linhas.sort((a, b) => b.semComunicar24h - a.semComunicar24h || b.total - a.total || a.cliente.localeCompare(b.cliente));
  return { linhas, totais };
}

/** Foto do dia por plataforma (para a evolução): contagens por faixa. */
export function fotoDoDia(posicoes: PosicaoRastreio[], plataforma: Plataforma, agora: Date = new Date()) {
  const r = { plataforma, total: 0, comunicando: 0, atraso_24h: 0, atraso_72h: 0, atraso_7d: 0, nunca: 0 };
  for (const p of posicoes) {
    if (p.plataforma !== plataforma || !p.ativo) continue;
    r.total++;
    const f = faixaComunicacao(p.ultimaComunicacao, agora);
    if (f === "ate_1h" || f === "ate_24h") r.comunicando++;
    else if (f === "de_1_3d") r.atraso_24h++;
    else if (f === "de_3_7d") r.atraso_72h++;
    else if (f === "mais_7d") r.atraso_7d++;
    else r.nunca++;
  }
  return r;
}

// ------------------------------------------------------------------ Relatório: evolução

export type FotoDia = { dia: string; plataforma: string; total: number; comunicando: number; atraso_24h: number; atraso_72h: number; atraso_7d: number; nunca: number };

/** Série diária (todas as plataformas somadas): sem comunicar >24h e recuperadas no dia. */
export function serieEvolucao(fotos: FotoDia[], recuperadas: { recovered_at: string }[], diaSP: (iso: string) => string) {
  const dias = new Map<string, { dia: string; total: number; semComunicar: number; mais7d: number; recuperadas: number }>();
  const pegarDia = (d: string) => {
    let x = dias.get(d);
    if (!x) { x = { dia: d, total: 0, semComunicar: 0, mais7d: 0, recuperadas: 0 }; dias.set(d, x); }
    return x;
  };
  for (const f of fotos) {
    const x = pegarDia(f.dia);
    x.total += f.total;
    x.semComunicar += f.atraso_24h + f.atraso_72h + f.atraso_7d + f.nunca;
    x.mais7d += f.atraso_7d;
  }
  for (const r of recuperadas) {
    if (!r.recovered_at) continue;
    pegarDia(diaSP(r.recovered_at)).recuperadas++;
  }
  return [...dias.values()].sort((a, b) => a.dia.localeCompare(b.dia));
}

// ------------------------------------------------------------------ Relatório: testes do técnico

export type TesteRegistrado = { tecnico: string | null; veredito: string; origem: string; created_at: string };

export function resumoTestes(testes: TesteRegistrado[]) {
  const mapa = new Map<string, { tecnico: string; total: number; comunicando: number; falhas: number; robo: number; taxa: number }>();
  for (const t of testes) {
    const nome = (t.tecnico ?? "").trim() || "(sem identificação)";
    let l = mapa.get(nome.toLowerCase());
    if (!l) { l = { tecnico: nome, total: 0, comunicando: 0, falhas: 0, robo: 0, taxa: 0 }; mapa.set(nome.toLowerCase(), l); }
    l.total++;
    if (t.veredito === "comunicando") l.comunicando++; else l.falhas++;
    if (t.origem === "robo") l.robo++;
  }
  const linhas = [...mapa.values()].map((l) => ({ ...l, taxa: l.total ? Math.round((l.comunicando / l.total) * 1000) / 10 : 0 }));
  linhas.sort((a, b) => b.total - a.total || a.tecnico.localeCompare(b.tecnico));
  const total = testes.length, ok = testes.filter((t) => t.veredito === "comunicando").length;
  return { linhas, total, comunicando: ok, falhas: total - ok, taxa: total ? Math.round((ok / total) * 1000) / 10 : 0 };
}

// ------------------------------------------------------------------ Relatório: histórico de posições

export type PontoHistorico = { quando: string; lat: number; lng: number; ignicao: boolean | null; velocidade: number | null; endereco: string | null };

export function normalizarPonto(raw: unknown): PontoHistorico | null {
  const quando = lerData(pegar(raw, ["PositionDate", "GpsDate", "EventDate", "gpsTime", "Date", "DateTime", "timestamp", "time"]));
  const lat = lerNumero(pegar(raw, CAMPOS.lat)), lng = lerNumero(pegar(raw, CAMPOS.lng));
  if (!quando || lat === null || lng === null) return null;
  const end = pegar(raw, CAMPOS.endereco);
  return { quando, lat, lng, ignicao: lerIgnicao(pegar(raw, CAMPOS.ignicao)), velocidade: lerNumero(pegar(raw, CAMPOS.velocidade)), endereco: end && typeof end !== "object" ? String(end) : null };
}

export function distanciaKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371, rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Intervalo maior que isto entre dois pontos não conta como tempo de ignição (rastreador calado). */
const LACUNA_MAX_MIN = 30;

/**
 * Resumo do percurso: km (soma entre pontos, ignorando saltos impossíveis > 200 km/h),
 * horas de ignição ligada, velocidade máxima e paradas (ignição desligada depois de ligada).
 */
export function resumoHistorico(pontos0: PontoHistorico[]) {
  const pontos = [...pontos0].sort((a, b) => Date.parse(a.quando) - Date.parse(b.quando));
  let km = 0, minutosIgnicao = 0, velMax = 0, paradas = 0;
  for (let i = 0; i < pontos.length; i++) {
    const p = pontos[i];
    if (p.velocidade !== null && p.velocidade > velMax) velMax = p.velocidade;
    if (i === 0) continue;
    const a = pontos[i - 1];
    const min = (Date.parse(p.quando) - Date.parse(a.quando)) / 60_000;
    const d = distanciaKm(a, p);
    if (min > 0 && d / (min / 60) <= 200) km += d;
    if (a.ignicao === true && min > 0 && min <= LACUNA_MAX_MIN) minutosIgnicao += min;
    if (a.ignicao === true && p.ignicao === false) paradas++;
  }
  return {
    pontos: pontos.length,
    km: Math.round(km * 10) / 10,
    horasIgnicao: Math.round((minutosIgnicao / 60) * 10) / 10,
    velocidadeMaxima: Math.round(velMax),
    paradas,
    inicio: pontos[0]?.quando ?? null,
    fim: pontos[pontos.length - 1]?.quando ?? null,
  };
}
