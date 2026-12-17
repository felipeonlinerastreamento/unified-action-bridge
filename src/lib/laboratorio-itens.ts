// Regras puras dos itens que o atendimento pede ao Laboratório no fluxo de
// agendamento (termo de serviço técnico) e da fila do Laboratório.

export type ItemEstoque = { modelo: string | null; situacao: string };
export type ItemPedido = { itemId: string | null; itemName: string; quantity: number };

/** Pontos de semelhança entre o nome do item do catálogo e o modelo do equipamento. */
export function semelhanca(item: string, modelo: string | null): number {
  const n = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter((p) => p.length >= 2);
  const m = new Set(n(modelo ?? ""));
  return n(item).filter((p) => m.has(p)).length;
}

export type Disponibilidade = {
  /** Algum equipamento do estoque físico corresponde a este item? (acessórios não têm série) */
  controlado: boolean;
  disponivel: number;
  reservado: number;
  modelos: string[];
};

/** Item do catálogo (Configurações › Encaminhamento › Liberação de Equipamento). */
export type ItemCatalogo = { name: string; description?: string | null; modelos_estoque?: string[] | null };

const chaveModelo = (m: string | null | undefined) =>
  String(m ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Disponibilidade física de um item do catálogo. Com modelos vinculados no
 * cadastro do item, conta exatamente esses modelos; sem vínculo, usa os
 * modelos com mais palavras em comum com o nome (e a descrição) do item.
 */
export function disponibilidadeDoItem(item: string | ItemCatalogo, estoque: ItemEstoque[]): Disponibilidade {
  const it: ItemCatalogo = typeof item === "string" ? { name: item } : item;
  const vinculados = new Set((it.modelos_estoque ?? []).map(chaveModelo).filter(Boolean));
  let doItem: ItemEstoque[];
  if (vinculados.size) {
    doItem = estoque.filter((e) => vinculados.has(chaveModelo(e.modelo)));
    if (!doItem.length) return { controlado: true, disponivel: 0, reservado: 0, modelos: [...(it.modelos_estoque ?? [])] };
  } else {
    const texto = `${it.name} ${it.description ?? ""}`;
    let melhor = 0;
    for (const e of estoque) melhor = Math.max(melhor, semelhanca(texto, e.modelo));
    if (melhor === 0) return { controlado: false, disponivel: 0, reservado: 0, modelos: [] };
    doItem = estoque.filter((e) => semelhanca(texto, e.modelo) === melhor);
  }
  return {
    controlado: true,
    disponivel: doItem.filter((e) => e.situacao === "disponivel").length,
    reservado: doItem.filter((e) => e.situacao === "reservado").length,
    modelos: [...new Set(doItem.map((e) => e.modelo || ""))].filter(Boolean).sort(),
  };
}

/** Texto curto da disponibilidade para mostrar ao lado do item. */
export function textoDisponibilidade(d: Disponibilidade, quantidade = 1): { texto: string; tom: "ok" | "falta" | "neutro" } {
  if (!d.controlado) return { texto: "Sem controle de série no estoque", tom: "neutro" };
  const base = `${d.disponivel} disponível(is) · ${d.reservado} reservado(s)`;
  if (d.disponivel === 0) return { texto: `Sem estoque · ${d.reservado} reservado(s)`, tom: "falta" };
  if (d.disponivel < quantidade) return { texto: `${base} · falta ${quantidade - d.disponivel}`, tom: "falta" };
  return { texto: base, tom: "ok" };
}

/** Junta itens repetidos e descarta quantidades inválidas. */
export function normalizarItens(itens: ItemPedido[]): ItemPedido[] {
  const m = new Map<string, ItemPedido>();
  for (const i of itens) {
    const nome = String(i.itemName || "").trim();
    const q = Math.floor(Number(i.quantity) || 0);
    if (!nome || q < 1) continue;
    const k = i.itemId || nome.toLowerCase();
    const atual = m.get(k);
    m.set(k, { itemId: i.itemId ?? null, itemName: nome, quantity: Math.min(99, (atual?.quantity ?? 0) + q) });
  }
  return [...m.values()];
}

/** Lista "2x J16 4G, 1x Chip" para comentários e para a solicitação ao Seu Instalador. */
export function textoItens(itens: { itemName?: string; item_name?: string; quantity: number }[]): string {
  return itens.map((i) => `${i.quantity}x ${i.itemName ?? i.item_name ?? ""}`).join(", ");
}

/**
 * O Laboratório só entra no fluxo de instalação e manutenção (pedido do Felipe, 17/12/2026). Retirada/desinstalação
 * não abre pedido ao Laboratório: sem itens e sem data de retorno.
 */
export function servicoUsaLaboratorio(serviceType: string | null | undefined): boolean {
  return serviceType === "instalacao" || serviceType === "manutencao";
}

/** Data prevista de retorno ao Laboratório: não é mais pedida (a retirada não passa pelo Laboratório). */
export function pedeRetornoPrevisto(_serviceType: string | null | undefined): boolean {
  return false;
}

/**
 * O chamado aparece na fila do Laboratório? Os do setor Laboratório e, sem
 * mudar o setor, os chamados abertos de outros setores (ex.: Agendamento) com
 * item pendente de liberação ou retorno previsto de retirada.
 */
export type ChamadoFilaLab = {
  sector?: string | null;
  status?: string | null;
  retorno_previsto?: string | null;
  liberacao_items?: { status: string }[] | null;
  /** Laboratório concluiu a parte dele (liberou o último item ou clicou em concluir). */
  laboratorio_concluido_at?: string | null;
};

const ehSetorLaboratorio = (s?: string | null) => String(s || "").toLowerCase().includes("laborat");

export function naFilaDoLaboratorio(t: ChamadoFilaLab): boolean {
  if (ehSetorLaboratorio(t.sector)) return true;
  if (t.status === "finalizado") return false;
  if ((t.liberacao_items || []).some((i) => i.status === "pendente")) return true;
  if (t.laboratorio_concluido_at) return false;
  return !!t.retorno_previsto;
}

/**
 * O Laboratório é corresponsável pelo chamado de outro setor (ex.: Agendamento)
 * enquanto ele está na fila do Laboratório. Concluída a parte do Laboratório,
 * ele sai de corresponsável e o chamado segue só com o setor dono.
 */
export function laboratorioCorresponsavel(t: ChamadoFilaLab): boolean {
  return !ehSetorLaboratorio(t.sector) && naFilaDoLaboratorio(t);
}

/** Laboratório pode concluir a parte dele: é corresponsável e não há item pendente para liberar. */
export function podeConcluirParteLaboratorio(t: ChamadoFilaLab): boolean {
  return laboratorioCorresponsavel(t) && !(t.liberacao_items || []).some((i) => i.status === "pendente");
}

/** Filtro de setor da lista de Atendimentos (Laboratório inclui os chamados compartilhados). */
export function passaFiltroSetor(t: Parameters<typeof naFilaDoLaboratorio>[0], setor: string): boolean {
  if (setor === "todos") return true;
  if (setor.toLowerCase().includes("laborat")) return naFilaDoLaboratorio(t);
  return t.sector === setor;
}
