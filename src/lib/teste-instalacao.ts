// Teste de instalação pelo robô: o técnico manda a placa e o ID do equipamento (e "iniciar teste" ou
// "ignição ligada") no grupo/conversa; o servidor lê a plataforma (Systemsat ou YUV), confere ignição,
// o que sobe da CAN contra o que já foi registrado para aquele veículo/modelo no menu Instalação e se a
// câmera está online, e responde ao técnico. Aqui ficam só as regras puras (testadas).

import { INFORMACOES_CAN, informacoesTexto, rotuloInformacao } from "@/lib/instalacao";

export type PedidoTeste = {
  placa: string | null;
  /** ID/IMEI do equipamento novo (o que deve ser testado). */
  equipamento: string | null;
  /** ID retirado numa troca (não é testado; só aparece na resposta). */
  retirado: string | null;
  /** A mensagem pede o teste ("iniciar teste", "pode testar", "liberar"…). */
  pedeTeste: boolean;
  /** A mensagem avisa que a ignição está ligada. */
  ignicaoLigada: boolean;
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const RE_PLACA = /\b([A-Z]{3})[\s-]?([0-9][A-Z0-9][0-9]{2})\b/gi;
const RE_PEDE_TESTE = /\b(inicia(r)?\s+(o\s+)?teste|pode(m)?\s+testar|testa(r)?\s+(pra|para)\s+mim|fazer\s+o\s+teste|teste\s+por\s+favor|pode\s+(validar|liberar)|validar\s+(o\s+)?teste|liberar?\s+(o\s+)?(servico|veiculo|teste)|liberacao\s+do\s+servico|conferir?\s+(a\s+)?comunicacao|confere\s+pra\s+mim)\b/;
const RE_IGNICAO = /\b(igni[cç]ao\s+(ta\s+|esta\s+|já\s+|ja\s+)?ligad[ao]|liguei\s+a\s+igni[cç]ao|igni[cç]ao\s+on|motor\s+ligado|veiculo\s+ligado|caminhao\s+ligado|maquina\s+ligada)\b/;
const RE_RETIRADO = /(retirad|antig|velh|removid|saiu|sai\b|tirad)/;
const RE_ROTULO_ID = /\b(id|imei|serial|serie|n[uº°o]\.?\s*de\s*serie|equipamento|equip|rastreador|modulo|camera)\b/;

/** Placa no texto (padrão antigo ou Mercosul), sem traço; a que vem depois de "placa" tem preferência. */
export function placaDoTexto(texto: string): string | null {
  const t = String(texto ?? "");
  const rotulada = /placa\s*[:\-]?\s*([A-Z]{3})[\s-]?([0-9][A-Z0-9][0-9]{2})\b/i.exec(t);
  if (rotulada) return (rotulada[1] + rotulada[2]).toUpperCase();
  RE_PLACA.lastIndex = 0;
  const m = RE_PLACA.exec(t);
  return m ? (m[1] + m[2]).toUpperCase() : null;
}

/** Valor de um ID: 5 a 20 caracteres, só dígitos ou letras+dígitos (ex.: 093126, 862798050653779, CH9783634). */
function idValido(v: string): boolean {
  if (!/^[A-Z0-9-]{5,20}$/i.test(v)) return false;
  if (!/\d{4,}/.test(v)) return false;
  // Placa não é ID.
  if (/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/i.test(v)) return false;
  return true;
}

/** IDs rotulados por linha ("ID novo: 093126", "IMEI 8627…", "ID retirado: 099048"). */
export function idsDoTexto(texto: string): { novo: string | null; retirado: string | null } {
  let novo: string | null = null;
  let retirado: string | null = null;
  for (const linha of String(texto ?? "").split(/\n+/)) {
    const l = semAcento(linha);
    if (!RE_ROTULO_ID.test(l)) continue;
    // Valor depois do rótulo: o último "token" com dígitos na linha.
    const tokens = linha.replace(/[^A-Za-z0-9-]+/g, " ").trim().split(/\s+/).filter((x) => idValido(x));
    const valor = tokens.length ? tokens[tokens.length - 1].toUpperCase() : null;
    if (!valor) continue;
    if (RE_RETIRADO.test(l)) { retirado ??= valor; continue; }
    if (!novo || /\bnov[oa]\b|instalad|colocad/.test(l)) novo = valor;
  }
  // Sem rótulo: um número solto de 5–8 dígitos (ID da Systemsat) ou IMEI de 15, numa linha só com ele.
  if (!novo) {
    for (const linha of String(texto ?? "").split(/\n+/)) {
      const t = linha.trim();
      if (/^\d{5,8}$/.test(t) || /^\d{15}$/.test(t)) { novo = t; break; }
    }
  }
  return { novo, retirado };
}

export function lerPedido(texto: string): PedidoTeste {
  const l = semAcento(String(texto ?? ""));
  const ids = idsDoTexto(texto);
  return {
    placa: placaDoTexto(texto),
    equipamento: ids.novo,
    retirado: ids.retirado,
    pedeTeste: RE_PEDE_TESTE.test(l),
    ignicaoLigada: RE_IGNICAO.test(l),
  };
}

const RE_SERVICO = /\b(instala[cç]ao|instalad[oa]|manuten[cç]ao|troca\s+de|reinstala)/;

/**
 * Decide se a mensagem atual pede um teste e junta placa/ID das mensagens recentes do mesmo lado
 * (o técnico costuma mandar os dados numa mensagem e "iniciar teste" na seguinte).
 * `recentes`: textos anteriores do técnico/grupo nas últimas horas, do mais novo para o mais antigo.
 * Devolve null quando não é pedido de teste ou falta placa e ID.
 */
export function decidirTeste(atual: string, recentes: string[] = []): (PedidoTeste & { motivo: "pedido" | "ignicao" | "dados" }) | null {
  const p = lerPedido(atual);
  const l = semAcento(String(atual ?? ""));
  const dadosCompletos = !!(p.placa && p.equipamento) && RE_SERVICO.test(l);
  if (!p.pedeTeste && !p.ignicaoLigada && !dadosCompletos) return null;
  let { placa, equipamento, retirado } = p;
  for (const r of recentes.slice(0, 15)) {
    if (placa && equipamento) break;
    const q = lerPedido(r);
    if (!placa && q.placa) placa = q.placa;
    if (!equipamento && q.equipamento) { equipamento = q.equipamento; retirado ??= q.retirado; }
  }
  if (!placa && !equipamento) return null;
  return {
    placa, equipamento, retirado, pedeTeste: p.pedeTeste, ignicaoLigada: p.ignicaoLigada,
    motivo: p.pedeTeste ? "pedido" : p.ignicaoLigada ? "ignicao" : "dados",
  };
}

/** A conversa é de técnico/instalador (grupo ou contato com nome de técnico/parceiro). */
export function conversaDeTecnico(nome: string | null | undefined, ehGrupo: boolean, telefoneDeTecnico = false): boolean {
  if (ehGrupo || telefoneDeTecnico) return true;
  const n = semAcento(String(nome ?? ""));
  return /^tec\b|\btecnic|seu\s?instalador|instalador/.test(n);
}

// ------------------------------------------------------------------ CAN

const MAPA_CAN: { value: string; re: RegExp }[] = [
  { value: "rpm", re: /\brpm\b|rotac|engine.?(rpm|speed)|giro/ },
  { value: "horimetro", re: /horimet|hourmeter|hour.?meter|engine.?(on.?)?hours?|horas.?(de.?)?motor/ },
  { value: "hodometro", re: /hodomet|odomet|mileage|odometer/ },
  { value: "combustivel_nivel", re: /nivel.*(combust|tanque)|fuel.?level|tanque/ },
  { value: "combustivel_consumo", re: /consum|fuel.?(rate|used|counter|economy)|litros.?(usad|consum)|total.?fuel/ },
  { value: "temperatura_motor", re: /temp.*(motor|arref|agua|engine|liquido)|coolant/ },
  { value: "pressao_oleo", re: /press.*oleo|oil.?press/ },
  { value: "carga_motor", re: /carga.*motor|engine.?load/ },
  { value: "pedal_acelerador", re: /acelerad|accelerator|throttle/ },
  { value: "freio", re: /freio|brake/ },
  { value: "marcha_lenta", re: /marcha.?lenta|idle/ },
  { value: "codigos_falha", re: /falha|\bdtc\b|fault|diagnos/ },
  { value: "bateria", re: /bateria.*(can|veic)|battery.?voltage|tensao.?(da.?)?bateria/ },
  { value: "adblue", re: /arla|adblue|\bdef\b|ureia/ },
  { value: "velocidade", re: /veloc.*can|wheel.?speed|can.?speed|speed_kmh|velocidade.?(do.?)?(veiculo|roda)/ },
];

/** Converte nomes de campos da plataforma (só os da CAN/telemetria) nas informações do menu Instalação. */
export function informacoesDosCampos(campos: string[]): string[] {
  const achadas = new Set<string>();
  for (const c of campos) {
    const n = semAcento(c).replace(/[_\s]+/g, " ");
    const m = MAPA_CAN.find((x) => x.re.test(n) || x.re.test(n.replace(/ /g, "_")));
    if (m) achadas.add(m.value);
  }
  const ordem = (v: string) => INFORMACOES_CAN.findIndex((i) => i.value === v);
  return [...achadas].sort((a, b) => ordem(a) - ordem(b));
}

/** Informação do menu Instalação que um campo da plataforma traz (ex.: "Odômetro CAN" → hodometro), ou null. */
export function infoDoCampo(campo: string): string | null {
  const n = semAcento(campo).replace(/[_\s]+/g, " ");
  return MAPA_CAN.find((x) => x.re.test(n) || x.re.test(n.replace(/ /g, "_")))?.value ?? null;
}

/** Um dado que a CAN trouxe, pronto para mostrar ("Temperatura do motor: 87 °C"). */
export type ValorCan = { info: string | null; nome: string; valor: string; numero: number | null };

const UNIDADE_CAN: Record<string, string> = {
  hodometro: "km", horimetro: "h", rpm: "rpm", velocidade: "km/h", temperatura_motor: "°C", combustivel_nivel: "%",
  carga_motor: "%", pedal_acelerador: "%", bateria: "V", pressao_oleo: "kPa", combustivel_consumo: "L", adblue: "%",
};

/** Nome legível do campo: o que está entre colchetes no fim ("Bloco[Odômetro]") ou o último pedaço, sem " [12]". */
export function nomeDoCampo(campo: string): string {
  const col = campo.match(/\[([^\]]+)\][^[]*$/);
  if (col && !/^\d+$/.test(col[1].trim())) return col[1].trim();
  const ultimo = campo.split(".").filter((p) => !/^(value|valor|val)$/i.test(p)).pop() ?? campo;
  return ultimo.replace(/\s*\[\d+\]\s*$/, "").replace(/\[\]$/, "").replace(/_/g, " ").trim() || campo;
}

function textoDoValor(v: unknown, unidade: string | null): { texto: string; numero: number | null } | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "boolean") return { texto: v ? "Sim" : "Não", numero: null };
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+([.,]\d+)?$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
  if (Number.isFinite(n)) {
    const t = n.toLocaleString("pt-BR", { maximumFractionDigits: Math.abs(n) >= 1000 ? 0 : 2 });
    return { texto: unidade ? `${t} ${unidade}` : t, numero: n };
  }
  const s = String(v).trim();
  return s.length && s.length <= 40 ? { texto: s, numero: null } : null;
}

/** Valores da CAN para o app do técnico: reconhecidos primeiro (ordem do menu Instalação), um por informação; até 40. */
export function valoresCan(pares: Array<[string, unknown]>): ValorCan[] {
  const conhecidos = new Map<string, ValorCan>();
  const outros = new Map<string, ValorCan>();
  for (const [campo, v] of pares) {
    const info = infoDoCampo(campo);
    const t = textoDoValor(v, info ? UNIDADE_CAN[info] ?? null : null);
    if (!t) continue;
    if (info) { if (!conhecidos.has(info)) conhecidos.set(info, { info, nome: rotuloInformacao(info), valor: t.texto, numero: t.numero }); continue; }
    const nome = nomeDoCampo(campo);
    if (!outros.has(nome)) outros.set(nome, { info: null, nome, valor: t.texto, numero: t.numero });
  }
  const ordem = (v: string) => INFORMACOES_CAN.findIndex((i) => i.value === v);
  return [
    ...[...conhecidos.values()].sort((a, b) => ordem(a.info!) - ordem(b.info!)),
    ...[...outros.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
  ].slice(0, 40);
}

export function compararCan(esperado: string[], recebido: string[]): { ok: string[]; faltam: string[]; extras: string[] } {
  const r = new Set(recebido);
  const e = new Set(esperado);
  return {
    ok: esperado.filter((x) => r.has(x)),
    faltam: esperado.filter((x) => !r.has(x)),
    extras: recebido.filter((x) => !e.has(x)),
  };
}

// ------------------------------------------------------------------ resposta

export type LeituraRastreador = {
  plataforma: "Systemsat" | "YUV" | "Movias";
  /** Hora da última posição/comunicação (ISO). */
  ultimaEm: string | null;
  online: boolean | null;
  /** null quando a plataforma não informa ignição. */
  ignicao: boolean | null;
  /** Informações da CAN reconhecidas (valores de INFORMACOES_CAN); null quando a plataforma não mostra CAN. */
  can: string[] | null;
  /** Quantos campos de telemetria/CAN vieram com valor (reconhecidos ou não). */
  camposCan: number;
  /** Valores que a CAN trouxe (app do técnico). */
  valores?: ValorCan[];
  /** Última posição de GPS, com a hora em `em` (app do técnico); null quando a plataforma não informa. */
  gps?: { lat: number; lng: number; endereco: string | null; velocidade: number | null; em: string | null } | null;
};

export type LeituraCamera = { modelo: string | null; online: boolean; ultimaEm: string | null };

export type ResultadoTeste = {
  placa: string | null;
  equipamento: string | null;
  retirado: string | null;
  modeloEquipamento: string | null;
  veiculo: string | null;
  rastreador: LeituraRastreador | null;
  /** Por que não leu o rastreador (sem acesso, não achou o equipamento…). */
  erroRastreador: string | null;
  /** A plataforma respondeu, mas não há posição recente do equipamento (ainda não atualizou). */
  semPosicao?: boolean;
  /** A plataforma recusou o login ou a consulta: não dá para dizer que o equipamento não existe. */
  acessoNegado?: boolean;
  /** Não deu para saber qual é o equipamento (placa fora do GSystem e sem ID informado). */
  naoIdentificado?: boolean;
  /** O que a CAN deve trazer e de onde veio essa referência. */
  esperado: { itens: string[]; fonte: string } | null;
  /** null = não há câmera cadastrada/encontrada para a placa. */
  camera: LeituraCamera | null;
};

/** "há 2 min", "há 3 h", "há 5 dias". */
export function haQuanto(iso: string | null, agora = Date.now()): string {
  if (!iso) return "sem registro";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "sem registro";
  const min = Math.max(0, Math.round((agora - t) / 60_000));
  if (min < 1) return "agora";
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}

/** Comunicando: última posição até 10 min (ou online pela plataforma). */
export function comunicando(r: LeituraRastreador, agora = Date.now()): boolean {
  if (r.online === true) return true;
  const t = r.ultimaEm ? Date.parse(r.ultimaEm) : NaN;
  return Number.isFinite(t) && agora - t <= 10 * 60_000;
}

const lista = (vals: string[]) => informacoesTexto(vals);

export const ASSINATURA_TESTE = "_*Teste automático*_";

/** Texto ao técnico. Só fatos lidos; a validação final continua com a equipe. */
export function montarResposta(r: ResultadoTeste, agora = Date.now()): string {
  const linhas: string[] = [ASSINATURA_TESTE];
  const cab = [r.placa ? `Placa ${r.placa}` : null, r.equipamento ? `ID ${r.equipamento}` : null].filter(Boolean).join(" · ");
  const extra = [r.modeloEquipamento, r.rastreador?.plataforma].filter(Boolean).join(", ");
  linhas.push(`${cab || "Equipamento"}${extra ? ` (${extra})` : ""}`);
  if (r.veiculo) linhas.push(`Veículo: ${r.veiculo}`);
  linhas.push("");
  const pendencias: string[] = [];
  const rt = r.rastreador;
  // Sem posição atualizada: não mostra ignição nem CAN de posição antiga; pede LED e ignição e segue o teste.
  const naoAtualizou = rt ? !comunicando(rt, agora) : r.semPosicao === true;
  if (naoAtualizou) {
    linhas.push(`⏳ A posição ainda não atualizou${rt?.ultimaEm ? ` (última ${haQuanto(rt.ultimaEm, agora)})` : ""}.`);
    linhas.push("Confere o LED dos equipamentos e desliga e liga a ignição.");
    pendencias.push("comunicação");
  } else if (!rt) {
    linhas.push(`⚠️ Rastreador: ${r.erroRastreador ?? "não consegui ler a plataforma"}`);
    pendencias.push("rastreador");
  } else {
    linhas.push(`✅ Comunicação: última posição ${haQuanto(rt.ultimaEm, agora)}`);
    if (rt.ignicao === true) linhas.push("✅ Ignição: ligada");
    else if (rt.ignicao === false) { linhas.push("❌ Ignição: aparece desligada"); pendencias.push("ignição"); }
    if (rt.can === null) linhas.push("ℹ️ CAN: essa plataforma não mostra a CAN por aqui");
    else if (!rt.can.length && rt.camposCan > 0) linhas.push(`ℹ️ CAN: ${rt.camposCan} campo(s) subindo, sem nome que eu reconheça`);
    else if (!rt.can.length) {
      linhas.push("❌ CAN: nenhuma informação da CAN subiu");
      if (r.esperado?.itens.length) pendencias.push("CAN");
    } else linhas.push(`✅ CAN subindo: ${lista(rt.can)}`);
    if (rt.can && (rt.can.length || !rt.camposCan) && r.esperado?.itens.length) {
      const c = compararCan(r.esperado.itens, rt.can);
      if (c.faltam.length) {
        linhas.push(`⚠️ Falta na CAN: ${lista(c.faltam)} (${r.esperado.fonte} traz)`);
        if (rt.can.length) pendencias.push("CAN");
      }
    }
  }
  if (r.camera) {
    linhas.push(r.camera.online
      ? `✅ Câmera${r.camera.modelo ? ` ${r.camera.modelo}` : ""}: online`
      : `❌ Câmera${r.camera.modelo ? ` ${r.camera.modelo}` : ""}: offline (último sinal ${haQuanto(r.camera.ultimaEm, agora)})`);
    if (!r.camera.online) pendencias.push("câmera");
  }
  linhas.push("");
  if (naoAtualizou) linhas.push("Quando o LED mostrar comunicação, me manda \"ignição ligada\" que eu sigo com o teste.");
  else if (rt && rt.ignicao === false) linhas.push("Liga a ignição e me manda \"ignição ligada\" que eu confiro de novo.");
  else if (pendencias.length) linhas.push("Confere esses pontos e me manda \"iniciar teste\" de novo. A equipe acompanha por aqui.");
  else linhas.push("Do lado da plataforma está tudo certo. A equipe confirma a liberação.");
  return linhas.join("\n");
}

/** Nota interna (sussurro) quando o teste não pode rodar, para a equipe saber o motivo. */
export function notaSemAcesso(faltando: string[]): string {
  return `Teste automático de instalação não rodou: falta ${faltando.join(" e ")} no Gestão (Configurações › Integrações › Teste de instalação).`;
}

/** Plataforma do rastreador pelo cadastro do GSystem ("Foco Na Via" é a YUV). */
export function plataformaDoCadastro(p: string | null | undefined): "systemsat" | "yuv" | "movias" | null {
  const n = semAcento(String(p ?? ""));
  if (/systemsat|ssx/.test(n)) return "systemsat";
  if (/movias/.test(n)) return "movias";
  if (/yuv|juve|foco\s*na\s*via/.test(n)) return "yuv";
  return null;
}

/** Variações de um ID para achar no espelho do GSystem (com e sem zeros à esquerda). */
export function variantesId(id: string): string[] {
  const t = String(id ?? "").trim().toUpperCase();
  if (!t) return [];
  const sem = t.replace(/^0+(?=\d)/, "");
  return [...new Set([t, sem])];
}

/**
 * IDs de um equipamento no estoque: o que fica escrito no aparelho (coluna Equipamento) e o número de série
 * (no J-R12 é o IMEI, que é o que a Systemsat reconhece). Sem vazios e sem repetir.
 */
export function idsDoCadastro(...valores: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const v of valores) {
    const t = String(v ?? "").trim();
    if (t && !out.some((x) => x.toUpperCase() === t.toUpperCase())) out.push(t);
  }
  return out;
}

/**
 * Final do ID que o técnico pode digitar no lugar do número completo (J-R11/J-R12: "202608-00190-0065110" → "065110"):
 * só dígitos, 6 ou mais. null quando o texto não serve como final.
 */
export function finalDoId(id: string | null | undefined): string | null {
  const t = String(id ?? "").trim();
  return /^\d{6,}$/.test(t) ? t : null;
}

/** Equipamento cujo ID completo (com traços) termina com o final digitado; dois ou mais IDs diferentes = repetido, sem escolher. */
export function escolherPeloFinal<T extends { equipamento: string | null }>(linhas: T[], final: string): { achado: T | null; repetido: boolean } {
  const certos = linhas.filter((l) => /-\d+$/.test(l.equipamento ?? "") && l.equipamento!.split("-").pop()!.endsWith(final));
  const ids = new Set(certos.map((l) => l.equipamento));
  return { achado: ids.size === 1 ? certos[0] : null, repetido: ids.size > 1 };
}

/** Modelos de câmera conhecidos (para achar a câmera da placa no GSystem). */
export function ehCamera(modelo: string | null | undefined): boolean {
  return /(^|[^a-z])(jc4\d\d|jc181|g40|dashcam|c[aâ]mera|mdvr|ad\s?plus)/i.test(String(modelo ?? ""));
}

/** Data da Movias ("dd/mm/aaaa hh:mm:ss", em UTC) → ISO; null quando não reconhece. */
export function dataMovias(v: unknown): string | null {
  const m = String(v ?? "").trim().match(/^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +m[6])).toISOString();
}

/** Itens de /ws/v1/tracking/receiver da Movias que são do equipamento (série) ou da placa. */
export function eventosMoviasDoEquipamento(itens: Record<string, any>[], serie: string | null, placa: string | null): Record<string, any>[] {
  const series = new Set(variantesId(serie ?? "").map((x) => x.replace(/[^0-9A-Z]/g, "")));
  const alvo = String(placa ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  return itens.filter((i) => {
    const s = String(i?.device?.serial ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "");
    const sSem = s.replace(/^0+(?=\d)/, "");
    if (s && (series.has(s) || series.has(sSem))) return true;
    const p = String(i?.licensePlate ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    return !!alvo && !!p && p.includes(alvo);
  });
}
