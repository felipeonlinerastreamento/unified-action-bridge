/** Regras puras do ciclo do serviço técnico (protocolo, testes, solicitação). */

export type TechStage = "a_resolver" | "aguardando_agendamento" | "agendado" | "concluido" | "encerrado_recusa";

export const TECH_STAGE_LABELS: Record<TechStage, string> = {
  a_resolver: "A resolver",
  aguardando_agendamento: "Aguardando agendamento",
  agendado: "Agendado",
  concluido: "Serviço concluído",
  encerrado_recusa: "Encerrado por recusa",
};

export function techStageLabel(stage?: string | null): string | null {
  if (!stage) return null;
  return TECH_STAGE_LABELS[stage as TechStage] ?? stage;
}

/** Cabeçalho fixo da solicitação ao Seu Instalador: "Protocolo: #N" e, abaixo, "Cliente: nome". */
export function protocolPrefix(p: { protocol?: string | null; clientName?: string | null }): string {
  const num = (p.protocol || "").trim().replace(/^#/, "");
  return [`Número do protocolo: #${num || "-"}`, `Cliente: ${p.clientName?.trim() || "-"}`].join("\n");
}

/** Garante o cabeçalho no início da descrição, mesmo se o usuário o apagou ou editou. */
const LINHA_CABECALHO = /^(N[uú]mero do protocolo:|Protocolo[: ]|Cliente:)/i;

/** Separa o cabeçalho automático (Número do protocolo / Cliente) do resto da descrição. */
export function separarCabecalho(description: string | null | undefined): { cabecalho: string; resto: string } {
  const linhas = (description || "").split("\n");
  const cab = linhas.filter((l) => LINHA_CABECALHO.test(l.trim()));
  return { cabecalho: cab.join("\n"), resto: linhas.filter((l) => !LINHA_CABECALHO.test(l.trim())).join("\n").trim() };
}

export function ensureProtocolPrefix(description: string | null | undefined, prefix: string): string {
  // Tira o cabeçalho de onde estiver (o operador pode ter editado ou outra linha ter vindo antes).
  const body = (description || "").split("\n").filter((l) => !LINHA_CABECALHO.test(l.trim())).join("\n").trim();
  return body ? `${prefix}\n${body}` : prefix;
}

/** Ações possíveis no termo mais recente de um protocolo. */
export function termActions(status: string | null | undefined, protocolOpen: boolean) {
  const s = status || "";
  return {
    send: protocolOpen && (s === "" || s === "cancelado"),
    resend: protocolOpen && s === "pendente",
    reissue: protocolOpen && s === "recusado",
    newTerm: protocolOpen && s === "recusado",
    closeByRefusal: protocolOpen && s === "recusado",
    sendRequest: protocolOpen && s === "aceito",
  };
}

/** Sem resposta há 8 horas? */
export const NO_RESPONSE_HOURS = 8;
export function isNoResponseDue(sentAt: string | null | undefined, status: string, now = new Date()): boolean {
  if (status !== "pendente" || !sentAt) return false;
  return now.getTime() - new Date(sentAt).getTime() >= NO_RESPONSE_HOURS * 3600_000;
}

/** Protocolo pode receber teste de equipamento? */
export function protocolAcceptsTest(p: { status?: string | null; tech_stage?: string | null } | null | undefined): string | null {
  if (!p) return "Protocolo de serviço técnico não encontrado.";
  if (!p.tech_stage) return "O protocolo informado não é de serviço técnico.";
  if (p.status === "finalizado") return "O protocolo de serviço técnico informado já está finalizado.";
  return null;
}

/** Texto para o número de protocolo que a busca do teste não trouxe. */
export function motivoProtocoloForaDaBusca(numero: number, p: { plate?: string | null; status?: string | null; tech_stage?: string | null; closed_at?: string | null } | null | undefined): string {
  if (!p) return `Protocolo #${numero} não encontrado.`;
  const placa = p.plate ? ` (placa ${p.plate})` : "";
  if (!p.tech_stage) return `Protocolo #${numero}${placa} não é de serviço técnico.`;
  if (p.status === "finalizado") {
    const quando = p.closed_at ? ` em ${new Date(p.closed_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })}` : "";
    return `Protocolo #${numero}${placa} já foi finalizado${quando}. Confira se é o protocolo desta placa.`;
  }
  return `Protocolo #${numero}${placa} não apareceu na busca.`;
}

/**
 * Filtro `or` do PostgREST para achar o protocolo de abertura (teste de equipamento).
 * protocol_number é inteiro: compara por igualdade quando o texto é só número
 * (ilike em inteiro dá erro no banco e a busca inteira voltava vazia).
 */
export function filtroBuscaProtocolo(texto: string): string | null {
  const s = texto.replace(/[%,()*\\]/g, " ").replace(/\s+/g, " ").trim().replace(/^#/, "").trim();
  if (!s) return null;
  const partes = [`plate.ilike.%${s}%`, `contact_name.ilike.%${s}%`];
  const semHifen = s.replace(/[-\s]/g, "");
  if (semHifen !== s && semHifen) partes.push(`plate.ilike.%${semHifen}%`);
  if (/^\d{1,9}$/.test(s)) partes.unshift(`protocol_number.eq.${Number(s)}`);
  return partes.join(",");
}

/** Protocolo da lista cujo número é exatamente o digitado (com ou sem #), para selecionar sem clique. */
export function protocoloExato<T extends { protocol_number: string | number }>(texto: string, lista: T[]): T | null {
  const n = texto.trim().replace(/^#/, "").trim();
  if (!/^\d{1,9}$/.test(n)) return null;
  const achados = lista.filter((r) => String(r.protocol_number) === String(Number(n)));
  return achados.length === 1 ? achados[0] : null;
}

export type TestResult = "parcial" | "concluido";
/** Efeito do resultado do teste no protocolo original. */
export function protocolAfterTest(result: TestResult): { finalize: boolean; stage: TechStage | null } {
  return result === "concluido" ? { finalize: true, stage: "concluido" } : { finalize: false, stage: null };
}

/** Atendente só finaliza protocolo técnico pelo fluxo; gestor com justificativa. */
export function canFinalizeProtocol(o: { isManager: boolean; reason?: string | null; viaFlow?: boolean }): boolean {
  if (o.viaFlow) return true;
  return o.isManager && (o.reason || "").trim().length >= 10;
}

/**
 * Categorias cujo chamado nasce e fica "A resolver": o atendimento não finaliza,
 * só o fluxo de teste de equipamento (setor de teste) ou gestor com justificativa.
 * Mesma regra no banco: public.categoria_trava_a_resolver (migração 0150).
 */
export const CATEGORIAS_TRAVA_A_RESOLVER = ["agendamento"];

export function categoriaTravaAResolver(category?: string | null): boolean {
  const c = String(category ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return CATEGORIAS_TRAVA_A_RESOLVER.includes(c);
}

/** Escolha de "qual protocolo esta finalização fecha": um protocolo aberto da conversa ou um novo. */
export type ProtocoloAberto = { id: string; tech_stage?: string | null; created_at?: string | null };
export const PROTOCOLO_NOVO = "novo";
/** Protocolo técnico aberto há mais que isso já não é o assunto da conversa de hoje (padrão = protocolo novo). */
export const HORAS_PROTOCOLO_TECNICO_DA_CONVERSA = 12;

/**
 * Um mesmo contato pode ter vários protocolos abertos; quem finaliza escolhe qual fecha.
 * Padrão: o protocolo comum ("A resolver") mais recente da conversa; se só houver protocolo
 * de serviço técnico, ele só é o padrão quando foi aberto nas últimas 12 h (a própria conversa
 * do agendamento). Fora isso, protocolo novo: o técnico fica aberto e a conversa recebe a
 * mensagem de finalização com a avaliação.
 */
export function protocoloPadraoAoFinalizar(abertos: ProtocoloAberto[], agoraMs: number): string {
  const ordenados = [...abertos].sort((a, b) => Date.parse(b.created_at ?? "") - Date.parse(a.created_at ?? ""));
  const comum = ordenados.find((t) => !t.tech_stage);
  if (comum) return comum.id;
  const tecnico = ordenados[0];
  if (!tecnico) return PROTOCOLO_NOVO;
  const idadeH = (agoraMs - Date.parse(tecnico.created_at ?? "")) / 3_600_000;
  return idadeH >= 0 && idadeH < HORAS_PROTOCOLO_TECNICO_DA_CONVERSA ? tecnico.id : PROTOCOLO_NOVO;
}
