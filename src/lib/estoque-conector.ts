// Estoque pelo Claude (conector MCP): regras puras das ferramentas estoque_* (testadas em estoque-conector.test.ts).
import { TRANSICOES, bloqueioLiberacao, chaveSerie, rotuloSituacao, type Situacao } from "./disponibilidade";

/**
 * Situações que o Claude pode gravar. Reservado (painel de Liberação, com chamado) e Instalado
 * (menu Ações da conversa, que também grava no GSystem) continuam só pela tela.
 */
export const DESTINOS_CONECTOR = ["com_tecnico", "entregue_base", "em_manutencao", "disponivel", "descarte"] as const;
export type DestinoConector = (typeof DESTINOS_CONECTOR)[number];

/** Palavras faladas → situação (o Claude normalmente já manda a chave, mas aceita o rótulo). */
const SINONIMOS: Record<string, DestinoConector> = {
  com_tecnico: "com_tecnico", tecnico: "com_tecnico", "com o tecnico": "com_tecnico", "enviado ao tecnico": "com_tecnico", "enviado para o tecnico": "com_tecnico",
  entregue_base: "entregue_base", "entregue na base": "entregue_base", devolvido: "entregue_base", "voltou para a base": "entregue_base",
  em_manutencao: "em_manutencao", manutencao: "em_manutencao", "em manutencao": "em_manutencao",
  disponivel: "disponivel", liberado: "disponivel", liberar: "disponivel",
  descarte: "descarte", descartado: "descarte",
};

export function semAcento(s: unknown): string {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function destinoDe(s: unknown): DestinoConector | null {
  const k = semAcento(s).replace(/_/g, " ");
  return SINONIMOS[k] ?? SINONIMOS[k.replace(/ /g, "_")] ?? null;
}

export type ItemAtual = { serie: string; situacao: Situacao; chip?: string | null } | null;

/**
 * Confere uma movimentação antes de gravar. `atual` null = série fora da Disponibilidade Física
 * (só pode entrar como Disponível, vinda do espelho do GSystem, com chip e sem placa).
 */
export function conferirMovimento(
  atual: ItemAtual,
  para: DestinoConector,
  opts: { tecnico?: string | null; chip?: string | null; noGsystem?: boolean; vinculadoPlaca?: boolean } = {},
): string | null {
  if (!DESTINOS_CONECTOR.includes(para)) return `Pelo Claude não dá para marcar "${rotuloSituacao(para)}".`;
  if (para === "com_tecnico" && !String(opts.tecnico ?? "").trim()) return "Diga para qual técnico o equipamento foi enviado.";
  if (!atual) {
    if (!opts.noGsystem) return "Série não encontrada no estoque nem no GSystem.";
    if (opts.vinculadoPlaca) return "Este equipamento está vinculado a uma placa no GSystem; a retirada é pelo menu Ações da conversa.";
    if (para !== "disponivel") return "Este equipamento ainda não está na Disponibilidade Física: primeiro ele precisa ser liberado (Disponível).";
    return bloqueioLiberacao(opts.chip);
  }
  if (atual.situacao === para) return `Já está como "${rotuloSituacao(para)}".`;
  if (!(TRANSICOES[atual.situacao] ?? []).includes(para)) {
    const ok = (TRANSICOES[atual.situacao] ?? []).map(rotuloSituacao).join(", ");
    return `De "${rotuloSituacao(atual.situacao)}" não pode ir para "${rotuloSituacao(para)}" (pode: ${ok || "nada"}).`;
  }
  if (para === "disponivel") return bloqueioLiberacao(opts.chip ?? atual.chip);
  return null;
}

/** Campos gravados junto com a nova situação (mesmos da tela de Disponibilidade Física). */
export function camposDoMovimento(
  para: DestinoConector,
  dados: { tecnico?: string | null; cliente?: string | null; observacao?: string | null; userId?: string | null; userNome?: string | null; agora?: string; chip?: string | null },
): Record<string, unknown> {
  const agora = dados.agora ?? new Date().toISOString();
  const upd: Record<string, unknown> = { situacao: para, updated_at: agora };
  if (dados.observacao?.trim()) upd.observacao = dados.observacao.trim();
  if (para === "com_tecnico") upd.tecnico_nome = dados.tecnico?.trim() || null;
  if (dados.cliente?.trim()) upd.cliente_nome = dados.cliente.trim();
  if (para === "disponivel") {
    Object.assign(upd, { liberado_por: dados.userId ?? null, liberado_por_nome: dados.userNome ?? null, liberado_em: agora, chamado_id: null, liberacao_item_id: null });
    if (dados.chip) upd.chip = dados.chip;
  }
  if (para === "entregue_base" || para === "em_manutencao" || para === "descarte") Object.assign(upd, { chamado_id: null, liberacao_item_id: null });
  return upd;
}

/** Técnico mais parecido com o nome falado: exato, depois começo do nome, depois todas as palavras. */
export function acharTecnico(falado: string, nomes: string[]): { nome: string | null; candidatos: string[] } {
  const alvo = semAcento(falado);
  const unicos = [...new Set(nomes.map((n) => String(n ?? "").trim()).filter(Boolean))];
  if (!alvo) return { nome: null, candidatos: [] };
  const exato = unicos.filter((n) => semAcento(n) === alvo);
  if (exato.length === 1) return { nome: exato[0], candidatos: exato };
  const palavras = alvo.split(" ");
  const contem = unicos.filter((n) => {
    const p = semAcento(n).split(" ");
    return palavras.every((w) => p.some((x) => x.startsWith(w)));
  });
  if (contem.length === 1) return { nome: contem[0], candidatos: contem };
  return { nome: null, candidatos: contem.slice(0, 8) };
}

/** Série digitada/falada (com espaço, ponto, zeros à esquerda) comparada com a cadastrada. */
export function mesmaSerie(a: unknown, b: unknown): boolean {
  const x = chaveSerie(a);
  return !!x && x === chaveSerie(b);
}

/** Nome do técnico vindo do GSystem (texto ou objeto). */
export function nomeTecnico(t: unknown): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  const o = t as any;
  return String(o.DisplayName ?? o.Nome ?? o.Name ?? "");
}
