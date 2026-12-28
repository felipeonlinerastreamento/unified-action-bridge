// Teste de instalação pelo robô (servidor). Chamado pelo webhook do WhatsApp (canal da Online) a cada
// mensagem recebida de técnico/grupo. Quando a mensagem pede o teste (placa + ID, "iniciar teste",
// "ignição ligada"), lê a plataforma do equipamento (Systemsat ou YUV), compara a CAN com o que o menu
// Instalação já registrou para aquele veículo/modelo, confere a câmera da placa e responde no chat.
// Credenciais: variáveis de ambiente ou integracoes_segredos (Configurações › Integrações), só o servidor lê.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  achatar, acharToken, comEsquemaDoToken, dicionarioTelemetrias, ignicaoDe, maiorLista, nomearTelemetrias, ultimaPosicao, type EsquemaToken,
} from "@/lib/systemsat";
import {
  ASSINATURA_TESTE, compararCan, dataMovias, infoDoCampo, valoresCan, decidirTeste, eventosMoviasDoEquipamento, ehCamera, informacoesDosCampos, montarResposta, notaSemAcesso,
  plataformaDoCadastro, variantesId, idsDoCadastro, finalDoId, escolherPeloFinal, type LeituraCamera, type LeituraRastreador, type ResultadoTeste,
} from "@/lib/teste-instalacao";
import { buscarComSugestoes } from "@/lib/instalacao";
import { gpsDoRegistro, lerData } from "@/lib/rastreio";
import { lerAvisoRetirada } from "@/lib/retirada-robo";

const db: any = supabaseAdmin;

export const CHAVES_TESTE_INSTALACAO = [
  "SYSTEMSAT_USUARIO", "SYSTEMSAT_SENHA", "SYSTEMSAT_HASH_AUTH", "SYSTEMSAT_HASH_CODE", "SYSTEMSAT_URL", "YUV_TOKEN",
  "MOVIAS_USUARIO", "MOVIAS_SENHA",
] as const;

export type ConfigTeste = {
  systemsat: { url: string; usuario: string; senha: string; hashAuth: string | null; hashCode: string | null } | null;
  yuvToken: string | null;
  movias: { usuario: string; senha: string } | null;
  origem: "ambiente" | "integracoes" | "nenhuma";
};

let cacheCfg: { em: number; cfg: ConfigTeste } | null = null;

export function limparCacheTesteInstalacao() {
  cacheCfg = null;
  tokenSsx = null;
  dicSsx = null;
  tokenMovias = null;
}

export async function configTesteInstalacao(): Promise<ConfigTeste> {
  if (cacheCfg && Date.now() - cacheCfg.em < 60_000) return cacheCfg.cfg;
  const v: Record<string, string> = {};
  let origem: ConfigTeste["origem"] = "nenhuma";
  for (const k of CHAVES_TESTE_INSTALACAO) if (process.env[k]?.trim()) { v[k] = process.env[k]!.trim(); origem = "ambiente"; }
  try {
    const { data } = await db.from("integracoes_segredos").select("chave, valor").in("chave", CHAVES_TESTE_INSTALACAO as unknown as string[]);
    for (const r of (data ?? []) as { chave: string; valor: string }[]) {
      if (!v[r.chave] && r.valor?.trim()) { v[r.chave] = r.valor.trim(); if (origem === "nenhuma") origem = "integracoes"; }
    }
  } catch { /* sem tabela: só ambiente */ }
  const cfg: ConfigTeste = {
    // Usuário e senha bastam (a integração "SSX Tracking Integration App" não usa HashAuth); HashAuth/Hashcode vão só se salvos.
    systemsat: v.SYSTEMSAT_USUARIO && v.SYSTEMSAT_SENHA
      ? {
        url: (v.SYSTEMSAT_URL || "https://integration.systemsatx.com.br").replace(/\/$/, ""),
        usuario: v.SYSTEMSAT_USUARIO, senha: v.SYSTEMSAT_SENHA, hashAuth: v.SYSTEMSAT_HASH_AUTH || null, hashCode: v.SYSTEMSAT_HASH_CODE || null,
      }
      : null,
    yuvToken: v.YUV_TOKEN || null,
    movias: v.MOVIAS_USUARIO && v.MOVIAS_SENHA ? { usuario: v.MOVIAS_USUARIO, senha: v.MOVIAS_SENHA } : null,
    origem,
  };
  cacheCfg = { em: Date.now(), cfg };
  return cfg;
}

/** A plataforma respondeu, mas não tem posição recente do equipamento. */
class SemPosicao extends Error {}
/** A plataforma recusou o login ou a consulta (problema de acesso, não do equipamento). */
class AcessoNegado extends Error {}

// ------------------------------------------------------------------ Systemsat

let tokenSsx: { valor: string; em: number } | null = null;
let esquemaSsx: EsquemaToken = "Bearer";
let dicSsx: { mapa: Map<string, string>; em: number } | null = null;

async function comTempo<T>(p: Promise<T>, ms: number, rotulo: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${rotulo} não respondeu a tempo`)), ms); })]);
  } finally { if (t) clearTimeout(t); }
}

async function loginSystemsat(c: NonNullable<ConfigTeste["systemsat"]>): Promise<string> {
  if (tokenSsx && Date.now() - tokenSsx.em < 50 * 60_000) return tokenSsx.valor;
  const campos: Record<string, string> = { Username: c.usuario, Password: c.senha };
  if (c.hashAuth) campos.HashAuth = c.hashAuth;
  if (c.hashCode) { campos.Hashcode = c.hashCode; campos.Hashcentral = c.hashCode; }
  const variantes: (() => RequestInit)[] = [
    () => { const fd = new FormData(); for (const [k, x] of Object.entries(campos)) fd.append(k, x); return { method: "POST", body: fd }; },
    () => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(campos).toString() }),
    () => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(campos) }),
  ];
  let ultimo = 0;
  let motivo = "";
  for (const v of variantes) {
    const r = await comTempo(fetch(`${c.url}/Login`, v()), 15_000, "Login da Systemsat");
    ultimo = r.status;
    const texto = await r.text();
    if (r.status >= 400) {
      // 415 = formato do envio não aceito (tenta o próximo); os outros trazem o motivo da Systemsat.
      if (r.status !== 415) motivo = motivoDaResposta(texto) || motivo;
      continue;
    }
    let json: unknown = texto;
    try { json = JSON.parse(texto); } catch { /* texto puro */ }
    const tok = acharToken(json);
    if (tok) { tokenSsx = { valor: tok, em: Date.now() }; return tok; }
  }
  const recusou = ultimo === 401 || ultimo === 403 || ultimo === 400;
  const base = recusou ? "a Systemsat recusou o login da API" : `login na Systemsat sem sucesso (HTTP ${ultimo})`;
  const texto = motivo ? `${base}: ${motivo}` : base;
  throw recusou ? new AcessoNegado(texto) : new Error(texto);
}

/** Texto do erro que a plataforma devolveu ({"Message": …}, {"error": …} ou texto curto). */
function motivoDaResposta(texto: string): string {
  try {
    const j: any = JSON.parse(texto);
    const m = j?.Message ?? j?.message ?? j?.error ?? j?.Error ?? j?.title;
    if (typeof m === "string") return m.trim().slice(0, 200);
  } catch { /* texto puro */ }
  const t = String(texto ?? "").trim();
  return t && t.length <= 200 && !t.startsWith("<") ? t : "";
}

/** Erro da YUV legível: token revogado/expirado (403) é o caso mais comum. */
function erroYuv(status: number, texto: string): Error {
  const motivo = motivoDaResposta(texto);
  if (status === 401 || status === 403) {
    return new Error(/revok|expir/i.test(motivo)
      ? "a YUV revogou o token da API ou a sessão expirou: gere um token novo no portal da YUV e salve em Configurações › Integrações"
      : `a YUV recusou o token da API${motivo ? ` (${motivo})` : ""}`);
  }
  if (status === 429) return new Error("a YUV limitou as consultas agora; tenta de novo em 1 minuto");
  return new Error(`a YUV respondeu com erro ${status}${motivo ? ` (${motivo})` : ""}`);
}

async function postarSystemsat(c: NonNullable<ConfigTeste["systemsat"]>, rota: string, corpo: unknown): Promise<{ status: number; json: unknown; motivo: string }> {
  const tok = await loginSystemsat(c);
  const { resposta: r, esquema } = await comEsquemaDoToken(tok, esquemaSsx, (autorizacao) => comTempo(fetch(`${c.url}${rota}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: autorizacao },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  }), 20_000, "A Systemsat"));
  esquemaSsx = esquema;
  if (r.status === 401) tokenSsx = null;
  const texto = await r.text();
  let json: unknown = null;
  try { json = JSON.parse(texto); } catch { json = null; }
  const motivo = r.status >= 400 ? motivoDaResposta(texto) : "";
  if (r.status === 401 || r.status === 403) console.warn(`[systemsat] ${rota}: HTTP ${r.status}${motivo ? ` (${motivo})` : ""}`);
  return { status: r.status, json, motivo };
}

async function dicionarioSystemsat(c: NonNullable<ConfigTeste["systemsat"]>): Promise<Map<string, string>> {
  if (dicSsx && Date.now() - dicSsx.em < 60 * 60_000) return dicSsx.mapa;
  let r = await postarSystemsat(c, "/Tracking/Telemetry/List", undefined);
  if (r.status >= 400) r = await postarSystemsat(c, "/Tracking/Telemetry/List", []);
  const mapa = r.status < 400 ? dicionarioTelemetrias(maiorLista(r.json)) : new Map<string, string>();
  dicSsx = { mapa, em: Date.now() };
  return mapa;
}

/** Última posição da unidade (placa) na Systemsat, com ignição e CAN. */
async function lerSystemsat(c: NonNullable<ConfigTeste["systemsat"]>, placa: string, ids: string[] = []): Promise<LeituraRastreador> {
  const ate = new Date();
  const desde = new Date(ate.getTime() - 6 * 3_600_000);
  const local = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 19);
  const tentativas: unknown[] = [
    [{ PropertyName: "TrackedUnit", Condition: "Equal", Value: placa },
      { PropertyName: "EventDate", Condition: "GreaterThan", Value: local(desde) },
      { PropertyName: "EventDate", Condition: "LessThan", Value: local(ate) }],
    [{ PropertyName: "TrackedUnit", Condition: "Equal", Value: placa }],
  ];
  let registros: Record<string, unknown>[] = [];
  let ultimoStatus = 0;
  for (const rota of ["/v3/Tracking/PositionHistory/List", "/Tracking/PositionHistory/List"]) {
    for (const corpo of tentativas) {
      const r = await postarSystemsat(c, rota, corpo);
      ultimoStatus = r.status;
      if (r.status === 429) throw new Error("a Systemsat limitou as consultas agora; tenta de novo em 1 minuto");
      if (r.status < 400) { registros = maiorLista(r.json); if (registros.length) break; }
    }
    if (registros.length) break;
  }
  // Login sem permissão no histórico (403): usa a última posição da lista da central (GetLastPositionsAllClients).
  if (!registros.length && (ultimoStatus === 401 || ultimoStatus === 403)) return lerSystemsatPelaCentral(placa, ids, ultimoStatus);
  if (!registros.length) {
    if (ultimoStatus && ultimoStatus >= 400) throw new Error(`a Systemsat não devolveu posições da placa ${placa} (HTTP ${ultimoStatus})`);
    throw new SemPosicao(`a placa ${placa} não tem posição nas últimas horas na Systemsat`);
  }
  const dic = await dicionarioSystemsat(c).catch(() => new Map<string, string>());
  const nomeados = nomearTelemetrias(registros, dic);
  const pos = ultimaPosicao(nomeados);
  return {
    plataforma: "Systemsat",
    ultimaEm: pos?.em ? new Date(pos.em).toISOString() : null,
    online: null,
    ignicao: pos?.ignicao ?? null,
    can: pos ? informacoesDosCampos(pos.campos) : [],
    camposCan: pos?.campos.length ?? 0,
    valores: pos ? valoresCan(pos.valores) : [],
    gps: pos?.gps ? { ...pos.gps, em: pos.em ? new Date(pos.em).toISOString() : null } : null,
  };
}

/** Última posição da placa na lista de todas as unidades da central (mesmo login, cache curto do rastreio). */
async function lerSystemsatPelaCentral(placa: string | null, ids: string[], statusHistorico: number | null): Promise<LeituraRastreador & { placa?: string }> {
  const { posicoesDaPlataforma } = await import("@/lib/rastreio.server");
  const { unidadeDoTeste } = await import("@/lib/rastreio");
  let posicoes;
  try { posicoes = await posicoesDaPlataforma("systemsat"); }
  catch (e) {
    if (!(e instanceof AcessoNegado)) throw e; // limite de consultas, tempo esgotado…
    const m = e.message;
    throw new AcessoNegado(`a Systemsat negou a consulta de posições para esse login (${statusHistorico ? `histórico HTTP ${statusHistorico}; ` : ""}${m})`);
  }
  const p = unidadeDoTeste(posicoes, placa, ids);
  if (!p) throw new Error(placa ? `a placa ${placa} não aparece na lista da central da Systemsat` : `o equipamento ${ids[0] ?? ""} não aparece na lista da central da Systemsat`);
  return {
    plataforma: "Systemsat",
    ultimaEm: p.ultimaComunicacao ?? p.ultimaPosicao ?? null,
    online: null,
    ignicao: p.ignicao,
    can: null,
    camposCan: 0,
    placa: p.placa || undefined,
    gps: p.lat !== null && p.lng !== null ? { lat: p.lat, lng: p.lng, endereco: p.endereco, velocidade: p.velocidade, em: p.ultimaPosicao ?? p.ultimaComunicacao } : null,
  };
}

// ------------------------------------------------------------------ YUV

type DispositivoYuv = { imei: string; placa: string; online: boolean; modelo: string; ultimaEm: string | null };

const normPlaca = (s: string) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function dispositivosYuv(token: string, busca: string): Promise<DispositivoYuv[]> {
  const { yuvGetWithBody } = await import("@/lib/ge/api-sync.server");
  const r = await comTempo(yuvGetWithBody("https://api.cloud-services.yuv.com.br/device", token, { search: busca, page: 1, perPage: 50 }, 12_000), 15_000, "A YUV");
  if (r.status < 200 || r.status >= 300) throw erroYuv(r.status, r.text);
  let j: any = null;
  try { j = JSON.parse(r.text); } catch { j = null; }
  const lista: any[] = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
  return lista.map((d) => {
    const plano = achatar(d);
    let ultima: string | null = null;
    // A YUV manda a data em UTC sem o "Z"; o servidor roda no horário de Brasília, então lê com fuso explícito.
    for (const [k, v] of plano) if (/last|ultim/i.test(k) && /heart|comm|posit|signal|update|gps/i.test(k) && typeof v === "string") { ultima = lerData(v, "Z"); if (ultima) break; }
    return {
      imei: String(d?.deviceImei ?? "").trim(),
      placa: `${String(d?.assetIdentifier ?? "")} ${String(d?.assetPrefix ?? "")}`.trim(),
      online: d?.deviceOnline === true,
      modelo: String(d?.deviceModelName ?? "").trim(),
      ultimaEm: ultima,
    };
  }).filter((d) => d.imei);
}

/** Equipamentos da placa (ou do IMEI) na YUV; a placa pode vir como "CB-1110 / TZE-8F38". */
async function yuvDaPlaca(token: string, placa: string | null, imei: string | null): Promise<DispositivoYuv[]> {
  const achados: DispositivoYuv[] = [];
  if (imei) achados.push(...(await dispositivosYuv(token, imei)).filter((d) => d.imei.toUpperCase() === imei.toUpperCase()));
  if (placa) {
    const alvo = normPlaca(placa);
    for (const d of await dispositivosYuv(token, placa)) {
      if (normPlaca(d.placa).includes(alvo) && !achados.some((x) => x.imei === d.imei)) achados.push(d);
    }
  }
  return achados;
}

// ------------------------------------------------------------------ Movias

let tokenMovias: { valor: string; em: number } | null = null;

async function loginMovias(c: NonNullable<ConfigTeste["movias"]>): Promise<string> {
  if (tokenMovias && Date.now() - tokenMovias.em < 30 * 60_000) return tokenMovias.valor;
  const { moviasLogin } = await import("@/lib/ge/api-sync.server");
  try {
    const t = await moviasLogin("https://www.movias.com.br", c.usuario, c.senha);
    tokenMovias = { valor: t, em: Date.now() };
    return t;
  } catch (e) {
    throw new Error(/401/.test(String(e)) ? "a Movias recusou o usuário e a senha da API" : "não consegui entrar na API da Movias");
  }
}

/** Último evento do equipamento na lista de eventos recebidos pela conta da Movias. */
async function lerMovias(c: NonNullable<ConfigTeste["movias"]>, serie: string | null, placa: string | null): Promise<LeituraRastreador> {
  const tok = await loginMovias(c);
  const r = await comTempo(fetch("https://www.movias.com.br:8443/ws/v1/tracking/receiver", { headers: { Authorization: `Bearer ${tok}` } }), 30_000, "A Movias");
  if (r.status === 401) { tokenMovias = null; throw new Error("a Movias recusou o acesso; tenta de novo em 1 minuto"); }
  if (!r.ok) throw new Error(`a Movias respondeu com erro ${r.status}`);
  const lista = await r.json().catch(() => null);
  const itens = eventosMoviasDoEquipamento(Array.isArray(lista) ? lista : [], serie, placa);
  if (!itens.length) throw new SemPosicao("a Movias não trouxe evento recente desse equipamento");
  let ultimo: Record<string, any> | null = null;
  let ultimoEm = 0;
  for (const i of itens) {
    const em = Date.parse(dataMovias(i.dhTracking) ?? "") || 0;
    if (!ultimo || em >= ultimoEm) { ultimo = i; ultimoEm = em; }
  }
  const plano = achatar(ultimo);
  const gps = gpsDoRegistro(ultimo);
  // CAN da Movias: blocos de telemetria/CAN/OBD e campos com nome de dado de motor (hodômetro, RPM, temperatura…).
  const camposCan = [...plano.keys()].filter((k) => (/telemetr|\bcan\b|canbus|obd/i.test(k) || (!!infoDoCampo(k) && !/^(dh|data|date|hora)/i.test(k))) && plano.get(k) !== null && plano.get(k) !== "");
  return {
    plataforma: "Movias",
    ultimaEm: ultimoEm ? new Date(ultimoEm).toISOString() : null,
    online: null,
    ignicao: ignicaoDe(plano),
    can: camposCan.length ? informacoesDosCampos(camposCan) : null,
    camposCan: camposCan.length,
    valores: valoresCan(camposCan.map((k) => [k, plano.get(k)] as [string, unknown])),
    gps: gps ? { ...gps, em: ultimoEm ? new Date(ultimoEm).toISOString() : null } : null,
  };
}

// ------------------------------------------------------------------ GSystem e menu Instalação

type EquipGsystem = { serie: string; ids: string[]; modelo: string | null; plataforma: string | null; status: string | null };

async function equipamentoNoGsystem(id: string): Promise<EquipGsystem | null> {
  const vs = variantesId(id).map((x) => x.replace(/[^0-9A-Za-z-]/g, "")).filter(Boolean);
  if (!vs.length) return null;
  const ors = vs.flatMap((x) => [`equipamento.eq.${x}`, `serie.eq.${x}`]).join(",");
  const { data } = await db.from("gsystem_equipamentos").select("serie, equipamento, raw").or(ors).limit(3);
  const r = (data ?? [])[0];
  return r ? equipDaLinha(r, id) : null;
}

/** Quando o ID não é o completo: procura pelo final do número (6+ dígitos), só se um único equipamento terminar assim. */
async function equipamentoPeloFinal(id: string): Promise<{ equip: EquipGsystem | null; repetido: boolean }> {
  const final = finalDoId(id);
  if (!final) return { equip: null, repetido: false };
  const { data } = await db.from("gsystem_equipamentos").select("serie, equipamento, raw").like("equipamento", `%-%${final}`).limit(10);
  const { achado, repetido } = escolherPeloFinal((data ?? []) as any[], final);
  // Sem o final digitado nos IDs: na lista da central ele poderia bater com o IMEI de outro aparelho.
  return { equip: achado ? equipDaLinha(achado) : null, repetido };
}

function equipDaLinha(r: any, id?: string): EquipGsystem {
  return { serie: String(r.equipamento ?? r.serie ?? id), ids: idsDoCadastro(r.equipamento, r.serie, id), modelo: r.raw?.Modelo ?? null, plataforma: r.raw?.Plataforma ?? null, status: r.raw?.Status ?? null };
}

/** Veículo da placa no GSystem (marca/modelo e equipamentos). Lento às vezes: limite de 15 s. */
async function veiculoNoGsystem(placa: string): Promise<{ descricao: string | null; marca: string; modelo: string; equipamentos: string[] } | null> {
  try {
    const { findVeiculoByPlaca, equipId } = await import("@/lib/estoque-vinculos.server");
    const v: any = await comTempo(findVeiculoByPlaca(placa), 15_000, "O GSystem");
    if (!v) return null;
    const marca = String(v.Marca ?? "").trim();
    const modelo = String(v.Modelo ?? "").trim();
    const ano = String(v.AnoModelo ?? v.AnoFabricacao ?? "").trim();
    return {
      descricao: [marca, modelo, ano].filter(Boolean).join(" ") || null,
      marca, modelo,
      equipamentos: [equipId(v.Equipamento), equipId(v.EquipamentoSecundario)].filter(Boolean),
    };
  } catch (e) {
    console.warn("[teste-instalacao] GSystem:", e);
    return null;
  }
}

/** O que a CAN deve trazer: a última instalação registrada da placa; senão a do mesmo modelo de veículo. */
async function canEsperada(placa: string | null, veiculo: { marca: string; modelo: string } | null): Promise<{ itens: string[]; fonte: string } | null> {
  if (placa) {
    const { data } = await db.from("instalacao_registros").select("placa, can_informacoes, maquina_marca, maquina_modelo, data_instalacao")
      .ilike("placa", `%${placa.slice(0, 3)}%${placa.slice(3)}%`).order("data_instalacao", { ascending: false }).limit(1);
    const r = (data ?? [])[0];
    if (r?.can_informacoes?.length) return { itens: r.can_informacoes, fonte: "o registro de instalação desta placa" };
  }
  if (!veiculo?.marca && !veiculo?.modelo) return null;
  const { data: regs } = await db.from("instalacao_registros").select("maquina_marca, maquina_modelo, can_informacoes")
    .not("can_informacoes", "is", null).order("data_instalacao", { ascending: false }).limit(500);
  const consulta = `${veiculo.marca} ${veiculo.modelo}`.trim();
  const { exatos } = buscarComSugestoes((regs ?? []) as any[], consulta, (x: any) => ({ marca: x.maquina_marca, modelo: x.maquina_modelo }));
  const itens = [...new Set(exatos.flatMap((x: any) => x.can_informacoes ?? []))] as string[];
  return itens.length ? { itens, fonte: `a instalação registrada de ${consulta}` } : null;
}

// ------------------------------------------------------------------ fluxo

export async function executarTeste(p: { placa: string | null; equipamento: string | null; retirado: string | null }): Promise<{ resultado: ResultadoTeste; faltaAcesso: string[] }> {
  const cfg = await configTesteInstalacao();
  const resultado: ResultadoTeste = {
    placa: p.placa, equipamento: p.equipamento, retirado: p.retirado,
    modeloEquipamento: null, veiculo: null, rastreador: null, erroRastreador: null, esperado: null, camera: null,
  };
  const faltaAcesso: string[] = [];
  const [exato, veic] = await Promise.all([
    p.equipamento ? equipamentoNoGsystem(p.equipamento) : Promise.resolve(null),
    p.placa ? veiculoNoGsystem(p.placa) : Promise.resolve(null),
  ]);
  let equip = exato;
  let finalRepetido = false;
  if (!equip && p.equipamento) {
    const f = await equipamentoPeloFinal(p.equipamento);
    equip = f.equip;
    finalRepetido = f.repetido;
    if (equip) resultado.equipamento = equip.serie;
  }
  resultado.veiculo = veic?.descricao ?? null;
  // Sem ID na mensagem: usa o equipamento que o GSystem tem na placa.
  let principal = equip;
  if (!principal && veic?.equipamentos.length) {
    for (const e of veic.equipamentos) {
      const g = await equipamentoNoGsystem(e);
      if (g && !ehCamera(g.modelo)) { principal = g; resultado.equipamento ??= g.serie; break; }
    }
  }
  resultado.modeloEquipamento = principal?.modelo ?? null;
  const plataforma = plataformaDoCadastro(principal?.plataforma);

  // Rastreador
  const lerSsx = async () => {
    if (!cfg.systemsat) { faltaAcesso.push("o login da API da Systemsat"); throw new Error("o Gestão ainda não tem o login da API da Systemsat"); }
    const ids = principal?.ids ?? idsDoCadastro(p.equipamento);
    // Sem placa: procura pelo serial escrito no aparelho e pelo número de série do estoque na lista da central.
    if (!p.placa) {
      if (!ids.length) throw new Error("preciso da placa ou do ID do equipamento para consultar a Systemsat");
      const central = await lerSystemsatPelaCentral(null, ids, null);
      // A lista da central não traz CAN: com a placa da unidade, lê o histórico (que traz).
      if (central.placa) {
        resultado.placa ??= central.placa;
        try { return await lerSystemsat(cfg.systemsat, central.placa, ids); } catch { /* fica com a central */ }
      }
      return central;
    }
    return lerSystemsat(cfg.systemsat, p.placa, ids);
  };
  const lerYuv = async (): Promise<LeituraRastreador> => {
    if (!cfg.yuvToken) { faltaAcesso.push("o token da API da YUV"); throw new Error("o Gestão ainda não tem o token da API da YUV"); }
    const ds = await yuvDaPlaca(cfg.yuvToken, p.placa, principal?.serie ?? p.equipamento);
    const d = ds.find((x) => x.imei.toUpperCase() === String(principal?.serie ?? p.equipamento ?? "").toUpperCase()) ?? ds.find((x) => !ehCamera(x.modelo)) ?? ds[0];
    if (!d) throw new Error("não achei o equipamento na YUV");
    return { plataforma: "YUV", ultimaEm: d.ultimaEm, online: d.online, ignicao: null, can: null, camposCan: 0 };
  };
  const lerMov = async (): Promise<LeituraRastreador> => {
    if (!cfg.movias) { faltaAcesso.push("o usuário e a senha da API da Movias"); throw new Error("o Gestão ainda não tem o acesso da API da Movias"); }
    return lerMovias(cfg.movias, principal?.serie ?? p.equipamento, p.placa);
  };
  // Final repetido e sem placa: não dá para saber qual é o aparelho, então não consulta nenhuma plataforma.
  const ordem = finalRepetido && !principal && !p.placa ? [] : plataforma === "yuv" ? [lerYuv, lerSsx] : plataforma === "movias" ? [lerMov] : plataforma === "systemsat" ? [lerSsx, lerYuv] : [lerSsx, lerYuv, lerMov];
  const erros: string[] = [];
  for (const ler of ordem) {
    try { resultado.rastreador = await ler(); break; }
    catch (e) {
      erros.push(e instanceof Error ? e.message : String(e));
      if (e instanceof AcessoNegado) resultado.acessoNegado = true;
      if (e instanceof SemPosicao) { resultado.semPosicao = true; if (plataforma) break; continue; }
      if (plataforma) break;
    }
  }
  if (resultado.rastreador) delete resultado.acessoNegado;
  else {
    resultado.erroRastreador = finalRepetido && !principal
      ? `mais de um equipamento termina com ${p.equipamento}. Informe o número completo e teste de novo`
      : erros[0] ?? "não consegui ler a plataforma";
  }
  // Placa que o GSystem não conhece (instalação nova) e sem ID: não dá para dizer que está sem comunicação.
  if (!resultado.rastreador && !principal && !p.equipamento && !veic) {
    resultado.semPosicao = false;
    resultado.naoIdentificado = true;
    resultado.erroRastreador = `não achei a placa ${p.placa ?? ""} no GSystem, então não sei qual é o equipamento. Informe o ID do equipamento e teste de novo`.replace(/\s+/g, " ");
  }

  // CAN esperada e câmera
  const [esperado, camera] = await Promise.all([
    canEsperada(p.placa, veic).catch(() => null),
    (async (): Promise<LeituraCamera | null> => {
      if (!cfg.yuvToken || !p.placa) return null;
      try {
        const cams = (await yuvDaPlaca(cfg.yuvToken, p.placa, null)).filter((d) => ehCamera(d.modelo) || /cam/i.test(d.modelo));
        const c = cams.find((x) => x.online) ?? cams[0];
        return c ? { modelo: c.modelo || null, online: c.online, ultimaEm: c.ultimaEm } : null;
      } catch { return null; }
    })(),
  ]);
  resultado.esperado = esperado;
  resultado.camera = camera;
  return { resultado, faltaAcesso: [...new Set(faltaAcesso)] };
}

const ESPERA_ENTRE_TESTES_MS = 60_000;

/**
 * Entrada do webhook (canal da Online, mensagem recebida). Não faz nada em conversa sem o teste ligado,
 * sem pedido de teste ou dentro do intervalo entre testes da mesma conversa.
 */
export async function processarTesteInstalacao(params: {
  chatId: string; texto: string; ehGrupo?: boolean; nomeContato?: string | null; messageId?: string | null;
}): Promise<boolean> {
  const { chatId, texto } = params;
  if (!texto?.trim() || texto.includes(ASSINATURA_TESTE)) return false;
  // Atalho barato: só segue quando o texto tem cara de pedido de teste.
  const caraDeTeste = /teste|testar|igni|libera|placa|\bid\b|imei|valid/i.test(texto);
  // Retirada avisada pelo técnico, ou a resposta com a placa/ID que o robô pediu.
  const caraDeRetirada = /retirad|retirei|retiramos|desinstal|\d{3,}|[a-z]{3}[\s-]?\d[a-z0-9]\d{2}|sem\s+(o\s+)?id|n[aã]o\s+t[eê]m/i.test(texto);
  if (!caraDeTeste && !caraDeRetirada) return false;

  // Só nas conversas em que alguém da equipe ligou o teste (botão "Teste de instalação" na Central).
  const { data: chat } = await db.from("zapi_chats").select("id, phone, channel_id, contact_name, bot_state, teste_instalacao_ativo").eq("id", chatId).maybeSingle();
  if (!chat || chat.teste_instalacao_ativo !== true) return false;

  if (caraDeRetirada) {
    const { processarRetirada } = await import("@/lib/retirada-robo.server");
    if (await processarRetirada(chat, { texto, messageId: params.messageId, nomeContato: params.nomeContato })) return true;
  }
  if (!caraDeTeste) return false;

  const { data: antes } = await db.from("zapi_messages").select("text, transcricao, from_me, is_whisper, created_at")
    .eq("chat_id", chatId).eq("from_me", false).gte("created_at", new Date(Date.now() - 3 * 3_600_000).toISOString())
    .order("created_at", { ascending: false }).limit(30);
  const recentes = ((antes ?? []) as any[]).filter((m) => !m.is_whisper).map((m) => String(m.text ?? m.transcricao ?? ""))
    // Equipamento que saiu do veículo não é o que se testa.
    .filter((t) => t && t.trim() !== texto.trim() && !lerAvisoRetirada(t));
  const pedido = decidirTeste(texto, recentes);
  if (!pedido) return false;

  // Um teste por vez por conversa (técnico manda dados e "iniciar teste" em sequência).
  const estado = (chat.bot_state ?? {}) as any;
  const ultimo = estado?.teste_instalacao?.em ? Date.parse(estado.teste_instalacao.em) : 0;
  if (Date.now() - ultimo < ESPERA_ENTRE_TESTES_MS) return false;
  await db.from("zapi_chats").update({ bot_state: { ...estado, teste_instalacao: { em: new Date().toISOString(), placa: pedido.placa, equipamento: pedido.equipamento } } }).eq("id", chatId);

  let r: Awaited<ReturnType<typeof executarTeste>>;
  try { r = await executarTeste(pedido); }
  catch (e) { console.warn("[teste-instalacao] falhou:", e); return false; }

  // Sem nenhum acesso a plataforma: avisa só a equipe (sussurro), uma vez por hora por conversa.
  if (!r.resultado.rastreador && !r.resultado.semPosicao && r.faltaAcesso.length && !r.resultado.camera) {
    const ultNota = estado?.teste_instalacao?.nota_em ? Date.parse(estado.teste_instalacao.nota_em) : 0;
    if (Date.now() - ultNota > 3_600_000) {
      await db.from("zapi_messages").insert({ chat_id: chatId, from_me: true, is_whisper: true, text: notaSemAcesso(r.faltaAcesso), status: "sent" });
      await db.from("zapi_chats").update({ bot_state: { ...estado, teste_instalacao: { em: new Date().toISOString(), nota_em: new Date().toISOString(), placa: pedido.placa, equipamento: pedido.equipamento } } }).eq("id", chatId);
    }
    return false;
  }

  const texto2 = montarResposta(r.resultado);
  // Fica no relatório Relatórios › Rastreamento › Testes do técnico (falha aqui não impede a resposta).
  void import("@/lib/rastreio.server").then((m) => m.registrarTesteDoRobo(r.resultado, texto2.replace(ASSINATURA_TESTE, "").trim(), chat.contact_name ?? params.nomeContato ?? null, chatId)).catch(() => undefined);
  const { loadZapiChannel, zapiSendText } = await import("@/lib/zapi.server");
  const creds = await loadZapiChannel(supabaseAdmin, chat.channel_id);
  const env: any = await zapiSendText(creds, chat.phone, texto2, params.messageId ? { messageId: params.messageId } : undefined);
  await db.from("zapi_messages").insert({
    chat_id: chatId,
    zapi_message_id: env?.messageId || env?.id || env?.zaapId || null,
    from_me: true,
    is_bot_message: true,
    text: texto2,
    status: "sent",
  });
  return true;
}

/** Status para Configurações › Integrações (sem revelar segredos). */
export async function statusTesteInstalacao() {
  const cfg = await configTesteInstalacao();
  type St = { configurado: boolean; ok: boolean | null; erro: string | null };
  const out: { systemsat: St; yuv: St; movias: St; origem: string } = {
    systemsat: { configurado: !!cfg.systemsat, ok: null, erro: null },
    yuv: { configurado: !!cfg.yuvToken, ok: null, erro: null },
    movias: { configurado: !!cfg.movias, ok: null, erro: null },
    origem: cfg.origem,
  };
  if (cfg.systemsat) {
    try { await loginSystemsat(cfg.systemsat); out.systemsat.ok = true; }
    catch (e) { out.systemsat.ok = false; out.systemsat.erro = e instanceof Error ? e.message : String(e); }
  }
  if (cfg.yuvToken) {
    try { await dispositivosYuv(cfg.yuvToken, "A"); out.yuv.ok = true; }
    catch (e) { out.yuv.ok = false; out.yuv.erro = e instanceof Error ? e.message : String(e); }
  }
  if (cfg.movias) {
    try { await loginMovias(cfg.movias); out.movias.ok = true; }
    catch (e) { out.movias.ok = false; out.movias.erro = e instanceof Error ? e.message : String(e); }
  }
  return out;
}

/** Liga/desliga o teste na conversa (só canal da Online) e deixa uma nota interna para a equipe. */
export async function definirTesteNaConversa(chatId: string, ativo: boolean, userId: string): Promise<void> {
  const { data: chat } = await db.from("zapi_chats").select("id, channel_id, teste_instalacao_ativo").eq("id", chatId).maybeSingle();
  if (!chat) throw new Error("Conversa não encontrada.");
  const { data: canal } = await db.from("channels").select("empresa").eq("id", chat.channel_id).maybeSingle();
  if (String(canal?.empresa ?? "").trim()) throw new Error("O teste de instalação só roda no WhatsApp da Online.");
  if (chat.teste_instalacao_ativo === ativo) return;
  const { error } = await db.from("zapi_chats").update({
    teste_instalacao_ativo: ativo,
    teste_instalacao_por: ativo ? userId : null,
    teste_instalacao_em: ativo ? new Date().toISOString() : null,
  }).eq("id", chatId);
  if (error) throw new Error(error.message.includes("teste_instalacao") ? "Falta aplicar a migração 0166 no banco." : error.message);
  const { data: perfil } = await db.from("profiles").select("full_name").eq("user_id", userId).maybeSingle();
  const quem = String(perfil?.full_name ?? "").trim().split(/\s+/)[0] || "Alguém da equipe";
  const cfg = await configTesteInstalacao();
  const aviso = ativo && !cfg.systemsat && !cfg.yuvToken && !cfg.movias ? " Ainda faltam os acessos da Systemsat, da YUV e da Movias em Configurações › Integrações; até lá ele não responde ao técnico." : "";
  await db.from("zapi_messages").insert({
    chat_id: chatId, from_me: true, is_whisper: true, status: "sent",
    text: ativo
      ? `${quem} ligou o teste automático de instalação nesta conversa: quando o técnico mandar placa e ID com "iniciar teste" ou "ignição ligada", o robô confere a plataforma e responde. Quando ele avisar uma retirada com placa e ID, o robô registra no protocolo da placa e finaliza a conversa.${aviso}`
      : `${quem} desligou o teste automático de instalação nesta conversa.`,
  });
}

// ------------------------------------------------------------------ frota inteira e histórico (Reconnect e Relatórios › Rastreamento)
// Mesmo login e credenciais do teste de instalação. Só leitura.

/** Todas as unidades da central na Systemsat (GetLastPositionsAllClients, páginas de até 5000). Precisa do usuário de integração da central. */
export async function unidadesSystemsat(): Promise<Record<string, unknown>[]> {
  const cfg = await configTesteInstalacao();
  if (!cfg.systemsat) throw new Error("o Gestão ainda não tem o login da API da Systemsat (Configurações › Integrações)");
  const todos: Record<string, unknown>[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const r = await postarSystemsat(cfg.systemsat, "/Controlws/LastPosition/GetLastPositionsAllClients", { PageNumber: pagina, PageSize: 5000 });
    if (r.status === 429) throw new Error("a Systemsat limitou as consultas agora; tenta de novo em 1 minuto");
    if (r.status === 401 || r.status === 403) throw new AcessoNegado("a Systemsat negou a lista de todas as unidades (só o usuário de integração da central tem acesso)" + (r.motivo ? `: ${r.motivo}` : ""));
    if (r.status >= 400) throw new Error(`a Systemsat respondeu com erro ${r.status} na lista de unidades`);
    const lista = maiorLista(r.json);
    todos.push(...lista);
    if (lista.length < 5000) break;
  }
  return todos;
}

/** Todos os equipamentos da YUV (/device paginado, 4 páginas por vez). */
export async function dispositivosYuvTodos(): Promise<Record<string, unknown>[]> {
  const cfg = await configTesteInstalacao();
  if (!cfg.yuvToken) throw new Error("o Gestão ainda não tem o token da API da YUV (Configurações › Integrações)");
  const { yuvGetWithBody } = await import("@/lib/ge/api-sync.server");
  const pagina = async (page: number) => {
    const r = await comTempo(yuvGetWithBody("https://api.cloud-services.yuv.com.br/device", cfg.yuvToken!, { page, perPage: 100 }, 25_000), 30_000, "A YUV");
    if (r.status === 404) return { lista: [] as Record<string, unknown>[], ultima: page };
    if (r.status < 200 || r.status >= 300) throw erroYuv(r.status, r.text);
    let j: any = null;
    try { j = JSON.parse(r.text); } catch { j = null; }
    const lista: Record<string, unknown>[] = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
    return { lista, ultima: Number(j?.lastPage ?? j?.last_page ?? j?.totalPages ?? page) || page };
  };
  const primeira = await pagina(1);
  const todos = [...primeira.lista];
  const ultima = Math.min(primeira.ultima, 300);
  for (let p = 2; p <= ultima; p += 4) {
    const lote = await Promise.all([p, p + 1, p + 2, p + 3].filter((x) => x <= ultima).map(pagina));
    for (const l of lote) todos.push(...l.lista);
  }
  return todos;
}

/** Histórico de posições da placa na Systemsat (mesma consulta do teste, com o período pedido). */
export async function historicoSystemsat(placa: string, inicio: Date, fim: Date): Promise<Record<string, unknown>[]> {
  const cfg = await configTesteInstalacao();
  if (!cfg.systemsat) throw new Error("o Gestão ainda não tem o login da API da Systemsat (Configurações › Integrações)");
  const local = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 19);
  const corpo = [
    { PropertyName: "TrackedUnit", Condition: "Equal", Value: placa },
    { PropertyName: "EventDate", Condition: "GreaterThan", Value: local(inicio) },
    { PropertyName: "EventDate", Condition: "LessThan", Value: local(fim) },
  ];
  let ultimo = 0;
  for (const rota of ["/v3/Tracking/PositionHistory/List", "/Tracking/PositionHistory/List"]) {
    const r = await postarSystemsat(cfg.systemsat, rota, corpo);
    ultimo = r.status;
    if (r.status === 429) throw new Error("a Systemsat limitou as consultas agora; tenta de novo em 1 minuto");
    if (r.status < 400) {
      const dic = await dicionarioSystemsat(cfg.systemsat).catch(() => new Map<string, string>());
      return nomearTelemetrias(maiorLista(r.json), dic);
    }
  }
  throw new Error(`a Systemsat não devolveu o histórico da placa ${placa} (HTTP ${ultimo})`);
}

// ------------------------------------------------------------------ app do técnico (Seu Instalador)

const cacheApp = new Map<string, { em: number; dados: unknown }>();

/**
 * Teste pelo app do técnico (rota /api/public/teste-equipamento): o mesmo teste do robô, com os valores da CAN
 * (hodômetro, temperatura…) e a comparação com o que a instalação dessa placa/modelo trouxe.
 * Guardado 45 s por equipamento/placa para o app atualizar sozinho sem estourar o limite das plataformas.
 */
export async function testeParaApp(p: { placa: string | null; equipamento: string | null }) {
  const chave = `${p.placa ?? ""}|${p.equipamento ?? ""}`.toUpperCase();
  const guardado = cacheApp.get(chave);
  if (guardado && Date.now() - guardado.em < 45_000) return guardado.dados as Awaited<ReturnType<typeof montar>>;
  const dados = await montar();
  cacheApp.set(chave, { em: Date.now(), dados });
  if (cacheApp.size > 500) cacheApp.delete(cacheApp.keys().next().value as string);
  return dados;

  async function montar() {
    const { resultado, faltaAcesso } = await executarTeste({ placa: p.placa, equipamento: p.equipamento, retirado: null });
    const { rotuloInformacao } = await import("@/lib/instalacao");
    const rt = resultado.rastreador;
    const cmp = rt?.can && resultado.esperado?.itens.length ? compararCan(resultado.esperado.itens, rt.can) : null;
    return {
      resultado,
      faltaAcesso,
      esperado: resultado.esperado ? { fonte: resultado.esperado.fonte, itens: resultado.esperado.itens.map(rotuloInformacao) } : null,
      faltam: cmp ? cmp.faltam.map(rotuloInformacao) : [],
      consultadoEm: new Date().toISOString(),
    };
  }
}
