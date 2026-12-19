// Teste de instalação pelo robô (servidor). Chamado pelo webhook do WhatsApp (canal da Online) a cada
// mensagem recebida de técnico/grupo. Quando a mensagem pede o teste (placa + ID, "iniciar teste",
// "ignição ligada"), lê a plataforma do equipamento (Systemsat ou YUV), compara a CAN com o que o menu
// Instalação já registrou para aquele veículo/modelo, confere a câmera da placa e responde no chat.
// Credenciais: variáveis de ambiente ou integracoes_segredos (Configurações › Integrações), só o servidor lê.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  achatar, acharToken, dicionarioTelemetrias, maiorLista, nomearTelemetrias, ultimaPosicao,
} from "@/lib/systemsat";
import {
  ASSINATURA_TESTE, conversaDeTecnico, decidirTeste, ehCamera, informacoesDosCampos, montarResposta, notaSemAcesso,
  plataformaDoCadastro, variantesId, type LeituraCamera, type LeituraRastreador, type ResultadoTeste,
} from "@/lib/teste-instalacao";
import { buscarComSugestoes } from "@/lib/instalacao";

const db: any = supabaseAdmin;

export const CHAVES_TESTE_INSTALACAO = [
  "SYSTEMSAT_USUARIO", "SYSTEMSAT_SENHA", "SYSTEMSAT_HASH_AUTH", "SYSTEMSAT_HASH_CODE", "SYSTEMSAT_URL", "YUV_TOKEN",
] as const;

export type ConfigTeste = {
  systemsat: { url: string; usuario: string; senha: string; hashAuth: string; hashCode: string | null } | null;
  yuvToken: string | null;
  origem: "ambiente" | "integracoes" | "nenhuma";
};

let cacheCfg: { em: number; cfg: ConfigTeste } | null = null;

export function limparCacheTesteInstalacao() {
  cacheCfg = null;
  tokenSsx = null;
  dicSsx = null;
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
    systemsat: v.SYSTEMSAT_USUARIO && v.SYSTEMSAT_SENHA && v.SYSTEMSAT_HASH_AUTH
      ? {
        url: (v.SYSTEMSAT_URL || "https://integration.systemsatx.com.br").replace(/\/$/, ""),
        usuario: v.SYSTEMSAT_USUARIO, senha: v.SYSTEMSAT_SENHA, hashAuth: v.SYSTEMSAT_HASH_AUTH, hashCode: v.SYSTEMSAT_HASH_CODE || null,
      }
      : null,
    yuvToken: v.YUV_TOKEN || null,
    origem,
  };
  cacheCfg = { em: Date.now(), cfg };
  return cfg;
}

// ------------------------------------------------------------------ Systemsat

let tokenSsx: { valor: string; em: number } | null = null;
let dicSsx: { mapa: Map<string, string>; em: number } | null = null;

async function comTempo<T>(p: Promise<T>, ms: number, rotulo: string): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${rotulo} não respondeu a tempo`)), ms); })]);
  } finally { if (t) clearTimeout(t); }
}

async function loginSystemsat(c: NonNullable<ConfigTeste["systemsat"]>): Promise<string> {
  if (tokenSsx && Date.now() - tokenSsx.em < 50 * 60_000) return tokenSsx.valor;
  const campos: Record<string, string> = { Username: c.usuario, Password: c.senha, HashAuth: c.hashAuth };
  if (c.hashCode) { campos.Hashcode = c.hashCode; campos.Hashcentral = c.hashCode; }
  const variantes: (() => RequestInit)[] = [
    () => { const fd = new FormData(); for (const [k, x] of Object.entries(campos)) fd.append(k, x); return { method: "POST", body: fd }; },
    () => ({ method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(campos).toString() }),
    () => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(campos) }),
  ];
  let ultimo = 0;
  for (const v of variantes) {
    const r = await comTempo(fetch(`${c.url}/Login`, v()), 15_000, "Login da Systemsat");
    ultimo = r.status;
    const texto = await r.text();
    if (r.status >= 400) continue;
    let json: unknown = texto;
    try { json = JSON.parse(texto); } catch { /* texto puro */ }
    const tok = acharToken(json);
    if (tok) { tokenSsx = { valor: tok, em: Date.now() }; return tok; }
  }
  throw new Error(ultimo === 401 || ultimo === 403 || ultimo === 400 ? "a Systemsat recusou o login da API" : `login na Systemsat sem sucesso (HTTP ${ultimo})`);
}

async function postarSystemsat(c: NonNullable<ConfigTeste["systemsat"]>, rota: string, corpo: unknown): Promise<{ status: number; json: unknown }> {
  const tok = await loginSystemsat(c);
  const r = await comTempo(fetch(`${c.url}${rota}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${tok}` },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  }), 20_000, "A Systemsat");
  if (r.status === 401) tokenSsx = null;
  const texto = await r.text();
  let json: unknown = null;
  try { json = JSON.parse(texto); } catch { json = null; }
  return { status: r.status, json };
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
async function lerSystemsat(c: NonNullable<ConfigTeste["systemsat"]>, placa: string): Promise<LeituraRastreador> {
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
  if (!registros.length) {
    throw new Error(ultimoStatus && ultimoStatus >= 400
      ? `a Systemsat não devolveu posições da placa ${placa} (HTTP ${ultimoStatus})`
      : `a placa ${placa} não tem posição nas últimas horas na Systemsat`);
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
  };
}

// ------------------------------------------------------------------ YUV

type DispositivoYuv = { imei: string; placa: string; online: boolean; modelo: string; ultimaEm: string | null };

const normPlaca = (s: string) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

async function dispositivosYuv(token: string, busca: string): Promise<DispositivoYuv[]> {
  const { yuvGetWithBody } = await import("@/lib/ge/api-sync.server");
  const r = await comTempo(yuvGetWithBody("https://api.cloud-services.yuv.com.br/device", token, { search: busca, page: 1, perPage: 50 }, 12_000), 15_000, "A YUV");
  if (r.status === 401) throw new Error("a YUV recusou o token da API");
  if (r.status === 429) throw new Error("a YUV limitou as consultas agora; tenta de novo em 1 minuto");
  if (r.status < 200 || r.status >= 300) throw new Error(`a YUV respondeu com erro ${r.status}`);
  let j: any = null;
  try { j = JSON.parse(r.text); } catch { j = null; }
  const lista: any[] = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
  return lista.map((d) => {
    const plano = achatar(d);
    let ultima: string | null = null;
    for (const [k, v] of plano) if (/last|ultim/i.test(k) && /heart|comm|posit|signal|update|gps/i.test(k) && typeof v === "string" && Date.parse(v)) { ultima = v; break; }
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

// ------------------------------------------------------------------ GSystem e menu Instalação

type EquipGsystem = { serie: string; modelo: string | null; plataforma: string | null; status: string | null };

async function equipamentoNoGsystem(id: string): Promise<EquipGsystem | null> {
  const vs = variantesId(id).map((x) => x.replace(/[^0-9A-Za-z-]/g, "")).filter(Boolean);
  if (!vs.length) return null;
  const ors = vs.flatMap((x) => [`equipamento.eq.${x}`, `serie.eq.${x}`]).join(",");
  const { data } = await db.from("gsystem_equipamentos").select("serie, equipamento, raw").or(ors).limit(3);
  const r = (data ?? [])[0];
  if (!r) return null;
  return { serie: String(r.equipamento ?? r.serie ?? id), modelo: r.raw?.Modelo ?? null, plataforma: r.raw?.Plataforma ?? null, status: r.raw?.Status ?? null };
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
  const [equip, veic] = await Promise.all([
    p.equipamento ? equipamentoNoGsystem(p.equipamento) : Promise.resolve(null),
    p.placa ? veiculoNoGsystem(p.placa) : Promise.resolve(null),
  ]);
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
    if (!p.placa) throw new Error("preciso da placa para consultar a Systemsat");
    return lerSystemsat(cfg.systemsat, p.placa);
  };
  const lerYuv = async (): Promise<LeituraRastreador> => {
    if (!cfg.yuvToken) { faltaAcesso.push("o token da API da YUV"); throw new Error("o Gestão ainda não tem o token da API da YUV"); }
    const ds = await yuvDaPlaca(cfg.yuvToken, p.placa, principal?.serie ?? p.equipamento);
    const d = ds.find((x) => x.imei.toUpperCase() === String(principal?.serie ?? p.equipamento ?? "").toUpperCase()) ?? ds.find((x) => !ehCamera(x.modelo)) ?? ds[0];
    if (!d) throw new Error("não achei o equipamento na YUV");
    return { plataforma: "YUV", ultimaEm: d.ultimaEm, online: d.online, ignicao: null, can: null, camposCan: 0 };
  };
  const ordem = plataforma === "yuv" ? [lerYuv, lerSsx] : plataforma === "systemsat" ? [lerSsx, lerYuv] : [lerSsx, lerYuv];
  const erros: string[] = [];
  for (const ler of ordem) {
    try { resultado.rastreador = await ler(); break; }
    catch (e) { erros.push(e instanceof Error ? e.message : String(e)); if (plataforma) break; }
  }
  if (!resultado.rastreador) resultado.erroRastreador = erros[0] ?? "não consegui ler a plataforma";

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
 * Entrada do webhook (canal da Online, mensagem recebida). Não faz nada fora de conversa de técnico/grupo,
 * sem pedido de teste ou dentro do intervalo entre testes da mesma conversa.
 */
export async function processarTesteInstalacao(params: {
  chatId: string; texto: string; ehGrupo: boolean; nomeContato: string | null; messageId?: string | null;
}): Promise<boolean> {
  const { chatId, texto } = params;
  if (!texto?.trim() || texto.includes(ASSINATURA_TESTE)) return false;
  // Atalho barato: só segue quando o texto tem cara de pedido de teste.
  if (!/teste|testar|igni|libera|placa|\bid\b|imei|valid/i.test(texto)) return false;

  const { data: chat } = await db.from("zapi_chats").select("id, phone, channel_id, contact_name, bot_state").eq("id", chatId).maybeSingle();
  if (!chat) return false;
  let telefoneDeTecnico = false;
  if (!params.ehGrupo) {
    const fim = String(chat.phone ?? "").replace(/\D/g, "").slice(-8);
    if (fim.length === 8) {
      const { data: t } = await db.from("chat_technicians").select("phone").or(`phone.ilike.%${fim},contact_phone.ilike.%${fim}`).limit(1);
      telefoneDeTecnico = !!(t ?? []).length;
    }
  }
  if (!conversaDeTecnico(params.nomeContato ?? chat.contact_name, params.ehGrupo, telefoneDeTecnico)) return false;

  const { data: antes } = await db.from("zapi_messages").select("text, transcricao, from_me, is_whisper, created_at")
    .eq("chat_id", chatId).eq("from_me", false).gte("created_at", new Date(Date.now() - 3 * 3_600_000).toISOString())
    .order("created_at", { ascending: false }).limit(30);
  const recentes = ((antes ?? []) as any[]).filter((m) => !m.is_whisper).map((m) => String(m.text ?? m.transcricao ?? ""))
    .filter((t) => t && t.trim() !== texto.trim());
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
  if (!r.resultado.rastreador && r.faltaAcesso.length && !r.resultado.camera) {
    const ultNota = estado?.teste_instalacao?.nota_em ? Date.parse(estado.teste_instalacao.nota_em) : 0;
    if (Date.now() - ultNota > 3_600_000) {
      await db.from("zapi_messages").insert({ chat_id: chatId, from_me: true, is_whisper: true, text: notaSemAcesso(r.faltaAcesso), status: "sent" });
      await db.from("zapi_chats").update({ bot_state: { ...estado, teste_instalacao: { em: new Date().toISOString(), nota_em: new Date().toISOString(), placa: pedido.placa, equipamento: pedido.equipamento } } }).eq("id", chatId);
    }
    return false;
  }

  const texto2 = montarResposta(r.resultado);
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
  const out: { systemsat: { configurado: boolean; ok: boolean | null; erro: string | null }; yuv: { configurado: boolean; ok: boolean | null; erro: string | null }; origem: string } = {
    systemsat: { configurado: !!cfg.systemsat, ok: null, erro: null },
    yuv: { configurado: !!cfg.yuvToken, ok: null, erro: null },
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
  return out;
}
