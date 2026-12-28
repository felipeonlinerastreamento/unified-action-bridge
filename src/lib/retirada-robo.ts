// Retirada de equipamento avisada pelo técnico (28/12/2026): o robô lê placa e ID(s) retirados, usa o protocolo
// aberto da placa (ou abre um), registra o teste com subtipo Retirada para o Administrativo e finaliza a conversa.
// Aqui ficam só as regras puras (testadas); gravação e envio em retirada-robo.server.ts.

import { placaDoTexto } from "@/lib/teste-instalacao";

export type TipoItem = "telemetria" | "fadiga" | "tablet" | "bafometro" | null;
export type ItemRetirado = { id: string; tipo: TipoItem };

export type AvisoRetirada = {
  /** Placas (ou código da máquina, ex.: MQ0043) citadas; mais de uma = a equipe registra. */
  placas: string[];
  itens: ItemRetirado[];
  /** O aviso cita telemetria e fadiga/câmera: são dois equipamentos, dois IDs. */
  doisEquipamentos: boolean;
  /** Na mesma mensagem há outro serviço (manutenção/instalação): a equipe registra. */
  misturado: boolean;
};

const semAcento = (s: string) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const limpa = (l: string) => semAcento(l).replace(/^[\s*_~>•\-–.]+/, "").trim();

const RE_RETIRADA_INICIO = /^(retirada|desinstalacao|retirad[ao]s?\s+(de|da|do))\b/;
const RE_JA_RETIREI = /\b(retirei|retiramos|desinstalei|(retirada|desinstalacao)\s+(ja\s+)?(foi\s+)?(feita|concluida|realizada|finalizada))\b/;
const RE_OUTRO_SERVICO = /^(servico\s*:\s*)?(manutencao|instalacao|reinstalacao|troca)\b/;
/** Pedido, agendamento, pergunta ou retirada que não aconteceu: não é o técnico dizendo que retirou. */
const RE_NAO_E_AVISO = /\?|\b(re)?agend|\bmarcar\b|\bprecis|\bgostaria|\bsolicit|\bconsegu|\bpodem|\bpoderi|\bpodemos\b|\bquando\b|\bquero\b|\bvai\b|\bvamos\b|\bamanha\b|\bhorario|\bendereco\b|\bcancelad|\bimprodutiv|\bsem sucesso\b|\bnao\s+(foi|retirei|retiramos|fiz|deu|houve)\b/;
/** Linhas com número que não é ID. */
const RE_LINHA_SEM_ID = /r\$|\b(cpf|cnpj|pix|cep|total|valor|telefone|tel|protocolo|os|osm)\b|\bkm\b|ometro\s*:?\s*\d|horimetro|\bendereco\b/;
const RE_ROTULO = /\b(id|ir|imei|serial|serie|equipamento|rastreador|telemetria|fadiga|camera|cam|tablet|tab|bafometro|etilometro|retirad[oa]s?|[tf])\b/;
const NAO_E_CODIGO = new Set(["ID", "IR", "KM", "OS", "RS", "CEP", "CPF", "TEL", "TAG", "TAB", "CAM", "FAD"]);

function tipoDaLinha(l: string): TipoItem {
  if (/fadiga|camera|\bcam\b|\bf\b/.test(l)) return "fadiga";
  if (/tablet|\btab\b/.test(l)) return "tablet";
  if (/bafometro|etilometro/.test(l)) return "bafometro";
  if (/telemetria|\bt\b/.test(l)) return "telemetria";
  return null;
}

/** Código de máquina sem placa, sozinho na linha: "MQ-0043", "MQ0074", "MQT 115". */
function codigoDeMaquina(linha: string): string | null {
  const m = /^\s*([A-Za-z]{2,4})[\s-]?(\d{2,5})\s*$/.exec(linha);
  return m && !NAO_E_CODIGO.has(m[1].toUpperCase()) ? (m[1] + m[2]).toUpperCase() : null;
}

export function placasDaRetirada(texto: string): string[] {
  const achadas: string[] = [];
  const add = (p: string | null) => { if (p && !achadas.includes(p)) achadas.push(p); };
  for (const linha of String(texto ?? "").split(/\n+/)) {
    const rot = /^\W*placa\s*[:\-]?\s*(.+)$/i.exec(linha);
    if (rot) {
      // Rotulada vale como veio, mesmo fora do padrão ("Placa: 115", "Placa: MQT 115").
      add(placaDoTexto(rot[1]) ?? (/^\s*[A-Za-z0-9][A-Za-z0-9\s-]{1,9}\s*$/.test(rot[1]) && /\d/.test(rot[1]) ? rot[1].replace(/[\s-]+/g, "").toUpperCase() : null));
      continue;
    }
    if (/^\s*[A-Za-z]{3}[\s-]?\d[A-Za-z0-9]\d{2}\s*$/.test(linha)) add(placaDoTexto(linha));
    else add(codigoDeMaquina(linha));
  }
  // Sem linha própria: placa no meio do texto ("Retirada ABC1D23").
  if (!achadas.length) add(placaDoTexto(texto));
  return achadas;
}

/** Todos os IDs retirados citados ("ID T: 121045", "Fadiga 575609", "ID RETIRADA:117045/577928", linha só com o número). */
export function itensRetirados(texto: string): ItemRetirado[] {
  const itens: ItemRetirado[] = [];
  const placas = placasDaRetirada(texto);
  for (const linha of String(texto ?? "").split(/\n+/)) {
    const l = limpa(linha);
    if (!l || /^placa\b/.test(l) || RE_LINHA_SEM_ID.test(l)) continue;
    if (/\b(instalad|coloc|novo|nova)/.test(l)) continue;
    const tokens = linha.replace(/[^A-Za-z0-9-]+/g, " ").trim().split(/\s+/).map((t) => t.replace(/^-+|-+$/g, "").toUpperCase());
    const ids = tokens.filter((t) => /^[A-Z0-9-]{5,24}$/.test(t) && /\d{5,}/.test(t) && !placas.includes(t.replace(/-/g, "")));
    if (!ids.length) continue;
    const soNumeros = tokens.every((t) => ids.includes(t));
    if (!soNumeros && !RE_ROTULO.test(l)) continue;
    for (const id of ids) if (!itens.some((i) => i.id === id)) itens.push({ id, tipo: tipoDaLinha(l) });
  }
  return itens;
}

/** Há ID novo/instalado: é troca, não retirada. */
function temIdNovo(texto: string): boolean {
  return String(texto ?? "").split(/\n+/).some((linha) => {
    const l = limpa(linha);
    return /\b(id|ir|imei|serial)\b/.test(l) && /\b(novo|nova|instalad[oa]|inst|colocad[oa])\b/.test(l) && /\d{4,}/.test(l);
  });
}

/**
 * Lê o aviso de retirada do técnico. Null quando a mensagem não é um aviso: pedido de agendamento, pergunta, troca,
 * manutenção, ou "Telemetria retirada" solto no meio do serviço (sem placa nem ID).
 */
export function lerAvisoRetirada(texto: string): AvisoRetirada | null {
  const linhas = String(texto ?? "").split(/\n+/).map(limpa).filter(Boolean);
  if (!linhas.length) return null;
  const servico = linhas.map((l) => /^servico\s*:\s*(.+)$/.exec(l)?.[1]).find(Boolean) ?? null;
  // "Retirada 106100" é o rótulo do ID retirado numa troca, não o serviço.
  const ehRetirada = (l: string) => RE_RETIRADA_INICIO.test(l) && !/^retirad[ao]s?\s*[:\-]?\s*[\d/]+$/.test(l);
  // O primeiro serviço escrito é o que vale ("Manutenção telemetria … Serviço: retirada de leitora" é manutenção).
  const primeiro = linhas.map((l) => l.replace(/^servico\s*:\s*/, "")).find((l) => ehRetirada(l) || RE_OUTRO_SERVICO.test(l));
  if (primeiro && !ehRetirada(primeiro)) return null;
  const placas = placasDaRetirada(texto);
  const itens = itensRetirados(texto);
  const cabecalho = servico !== null ? (ehRetirada(servico) ? servico : null) : linhas.find(ehRetirada) ?? null;
  const jaRetirei = servico === null && !cabecalho && placas.length > 0 && itens.length > 0 ? linhas.find((l) => RE_JA_RETIREI.test(l)) ?? null : null;
  const frase = cabecalho ?? jaRetirei;
  if (!frase) return null;
  if (RE_NAO_E_AVISO.test(linhas.join("\n"))) return null;
  if (temIdNovo(texto)) return null;
  if (!placas.length && !itens.length) return null;
  return {
    placas, itens,
    doisEquipamentos: /telemetria|rastreador/.test(frase) && /fadiga|camera/.test(frase),
    misturado: linhas.some((l) => RE_OUTRO_SERVICO.test(l)),
  };
}

export type FaltaRetirada = "placa" | "id" | "segundo_id" | null;

export function faltaNaRetirada(r: Pick<AvisoRetirada, "placas" | "itens" | "doisEquipamentos">): FaltaRetirada {
  if (!r.placas.length) return "placa";
  if (!r.itens.length) return "id";
  // Tablet e bafômetro não contam como o segundo equipamento (telemetria + fadiga/câmera).
  if (r.doisEquipamentos && r.itens.filter((i) => i.tipo !== "tablet" && i.tipo !== "bafometro").length < 2) return "segundo_id";
  return null;
}

/** O técnico diz que o equipamento não tem ID legível. */
export function dizQueNaoTemId(texto: string): boolean {
  const t = semAcento(texto).trim();
  return t.length <= 80 && /\bsem\s+(o\s+|a\s+|os\s+)?(id|numero|numeracao|etiqueta|adesivo|identificacao)\b|\bnao\s+(tem|tinha|veio|aparece|da\s+pra\s+ver)\b|\b(ilegivel|apagad[oa])\b/.test(t);
}

/** Junta a resposta do técnico (placa ou ID que faltava) ao aviso que ficou aberto. */
export function completarRetirada(aberto: AvisoRetirada, resposta: string): AvisoRetirada {
  const placas = aberto.placas.length ? aberto.placas : placasDaRetirada(resposta);
  const itens = [...aberto.itens];
  for (const i of itensRetirados(resposta)) if (!itens.some((x) => x.id === i.id)) itens.push(i);
  return { ...aberto, placas, itens };
}

/** A mensagem traz o que faltava no aviso aberto (e não é outro serviço nem outra placa). */
export function respondeOQueFalta(aberto: AvisoRetirada, texto: string): boolean {
  const falta = faltaNaRetirada(aberto);
  if (!falta || String(texto ?? "").length > 160 || lerAvisoRetirada(texto) || temIdNovo(texto)) return false;
  if (String(texto).split(/\n+/).some((l) => RE_OUTRO_SERVICO.test(limpa(l)))) return false;
  const placas = placasDaRetirada(texto);
  if (aberto.placas.length && placas.length && !placas.includes(aberto.placas[0])) return false;
  const depois = completarRetirada(aberto, texto);
  return falta === "placa" ? depois.placas.length === 1 : depois.itens.length > aberto.itens.length;
}

export type ProtocoloDaPlaca = {
  id: string; protocol_number: number | string; plate: string | null; notes?: string | null;
  company_id?: string | null; created_at?: string | null; servico?: string | null;
  /** Placas do termo de serviço ("A, B"): são as do serviço, mesmo que o campo do chamado traga outra. */
  placasTermo?: string | null;
};

const soPlaca = (s: unknown) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Placas do serviço: as do termo; sem termo, o campo e a linha "Placas (2): A, B" da observação. */
export function placasDoProtocolo(p: Pick<ProtocoloDaPlaca, "plate" | "notes" | "placasTermo">): string[] {
  const doTermo = String(p.placasTermo ?? "").split(/[,;/\n]+/).map(soPlaca).filter(Boolean);
  if (doTermo.length) return [...new Set(doTermo)];
  const out = [soPlaca(p.plate)];
  for (const m of String(p.notes ?? "").matchAll(/placas\s*(?:\(\d+\))?\s*:\s*([^\n]+)/gi)) out.push(...m[1].split(/[,;/]+/).map(soPlaca));
  return [...new Set(out.filter(Boolean))];
}

export type EscolhaProtocolo<T> =
  | { tipo: "usar"; protocolo: T; resultado: "concluido" | "parcial"; outrasPlacas: string[] }
  | { tipo: "abrir"; mantidos: T[] }
  | { tipo: "equipe"; candidatos: T[] };

/**
 * Protocolo de serviço técnico aberto que a retirada fecha: o de retirada; senão o de manutenção ou sem termo.
 * O de instalação nunca (a instalação continua por fazer). Dois candidatos iguais: a equipe escolhe.
 * Protocolo com outras placas: teste parcial, continua aberto.
 */
export function escolherProtocolo<T extends ProtocoloDaPlaca>(abertos: T[], placa: string): EscolhaProtocolo<T> {
  const alvo = soPlaca(placa);
  const daPlaca = abertos.filter((p) => placasDoProtocolo(p).includes(alvo));
  const servico = (p: T) => semAcento(p.servico ?? "");
  const deRetirada = daPlaca.filter((p) => /retirad|desinstal/.test(servico(p)));
  const outros = daPlaca.filter((p) => !/retirad|desinstal/.test(servico(p)) && !/^(re)?instala/.test(servico(p)));
  const grupo = deRetirada.length ? deRetirada : outros;
  if (!grupo.length) return { tipo: "abrir", mantidos: daPlaca };
  if (grupo.length > 1) return { tipo: "equipe", candidatos: grupo };
  const outrasPlacas = placasDoProtocolo(grupo[0]).filter((x) => x !== alvo);
  return { tipo: "usar", protocolo: grupo[0], resultado: outrasPlacas.length ? "parcial" : "concluido", outrasPlacas };
}

const ROTULO_TIPO: Record<Exclude<TipoItem, null>, string> = { telemetria: "telemetria", fadiga: "fadiga", tablet: "tablet", bafometro: "bafômetro" };
export const textoDosIds = (itens: ItemRetirado[]) => itens.map((i) => (i.tipo ? `${i.id} (${ROTULO_TIPO[i.tipo]})` : i.id)).join(", ");

export const ASSINATURA_RETIRADA = "_*Robô*_";

export function perguntaDoQueFalta(r: AvisoRetirada, falta: Exclude<FaltaRetirada, null>): string {
  if (falta === "placa") return `${ASSINATURA_RETIRADA}\nRecebi a retirada do ID ${textoDosIds(r.itens)}. Qual é a placa do veículo?`;
  if (falta === "id") return `${ASSINATURA_RETIRADA}\nRecebi a retirada da placa ${r.placas[0]}. Qual é o ID do equipamento retirado?`;
  const tem = r.itens[0]?.tipo;
  const outro = tem === "fadiga" ? "da telemetria" : tem === "telemetria" ? "da fadiga" : "do segundo equipamento";
  return `${ASSINATURA_RETIRADA}\nRecebi a retirada da placa ${r.placas[0]} com o ID ${r.itens[0].id}. Qual é o ID ${outro}? Se não tiver, me manda "sem ID".`;
}

/** Confirmação ao técnico: mostra placa e IDs lidos, para ele corrigir se algo estiver errado. */
export function confirmacaoDaRetirada(d: { placa: string; itens: ItemRetirado[]; protocolo: number | string; conversaFinalizada: boolean }): string {
  return [
    ASSINATURA_RETIRADA,
    "✅ Retirada registrada",
    `Placa: ${d.placa}`,
    `ID retirado: ${textoDosIds(d.itens)}`,
    `Protocolo: #${d.protocolo}`,
    "",
    d.conversaFinalizada
      ? "Atendimento finalizado, obrigado! Se a placa ou o ID estiver errado, me avisa por aqui."
      : "A equipe continua por aqui com o que ficou pendente.",
  ].join("\n");
}

/** Observação do chamado de teste: o mesmo formato que a equipe grava ao finalizar na Central. */
export function notasDaRetirada(d: {
  mensagens: string[]; tecnico: string | null; protocolo: number | string; resultado: "concluido" | "parcial";
  protocoloNovo: boolean; outrasPlacas: string[]; semSegundoId: boolean;
}): string {
  const linhas = ["[Teste de Equipamento]", "Subtipo: Retirada", "---", ...d.mensagens.map((m) => m.trim()).filter(Boolean)];
  if (d.tecnico) linhas.push(`técnico: ${d.tecnico.trim()}`);
  if (d.semSegundoId) linhas.push("O técnico informou que o segundo equipamento está sem ID.");
  linhas.push(`Protocolo de abertura: #${d.protocolo} (${d.resultado === "concluido" ? "serviço concluído" : "teste parcial"})`);
  if (d.protocoloNovo) linhas.push("Não havia protocolo aberto para esta placa: o robô abriu este.");
  if (d.outrasPlacas.length) linhas.push(`O protocolo continua aberto pelas outras placas: ${d.outrasPlacas.join(", ")}.`);
  // Técnico de fora do Seu Instalador costuma ter pagamento a conferir.
  if (d.tecnico && !/seu\s*instalador/i.test(d.tecnico)) linhas.push("Conferir se há pagamento ao técnico.");
  linhas.push("Registrado pelo robô a partir da mensagem do técnico.");
  return linhas.join("\n");
}

/**
 * Algo do técnico ainda sem resposta da equipe (pergunta, pedido ou teste): registra a retirada, mas deixa a conversa aberta.
 * `depoisDaEquipe`: mensagens do técnico depois da última da equipe, sem contar o próprio aviso.
 */
export function pendenciaDoTecnico(depoisDaEquipe: string[]): string | null {
  return depoisDaEquipe.find((t) => /\?|\b(consegue|conseguem|pode|podem|preciso|iniciar\s+teste|testa|testar|liberar|confere|conferir|verifica|verificar)\b/.test(semAcento(t))) ?? null;
}
