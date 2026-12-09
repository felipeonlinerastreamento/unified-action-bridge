// Envio ao Seu Instalador a partir do termo: no SI o cliente é a Online Rastreamento (o cliente final vai na
// descrição) e o tipo de serviço vem da solicitação. Regras puras testadas em solicitacao-si.test.ts.

export const CLIENTE_SI_PADRAO = "Online Rastreamento";

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Cliente do SI com esse nome (igual, depois contém); um resultado só também serve. */
export function escolherClienteSi<T>(lista: T[], nome: string, rotulo: (c: T) => string): T | null {
  const alvo = norm(nome);
  if (!alvo || !lista.length) return null;
  return lista.find((c) => norm(rotulo(c)) === alvo)
    ?? lista.find((c) => norm(rotulo(c)).includes(alvo))
    ?? (lista.length === 1 ? lista[0] : null);
}

const CHAVES: Record<string, string[]> = {
  instalacao: ["instalacao", "instalar"],
  manutencao: ["manutencao", "reparo", "assistencia"],
  retirada: ["retirada", "desinstalacao", "remocao"],
};

/** Tipo de serviço do SI que corresponde ao serviço da solicitação (instalação, manutenção, retirada). */
export function escolherTipoServico<T>(lista: T[], servico: string | null | undefined, rotulo: (t: T) => string): T | null {
  const s = norm(servico);
  if (!s || !lista.length) return null;
  const chave = Object.keys(CHAVES).find((k) => s.includes(k) || CHAVES[k].some((p) => s.includes(p)));
  const palavras = chave ? CHAVES[chave] : [s];
  const achados = lista.filter((t) => palavras.some((p) => norm(rotulo(t)).includes(p)));
  if (!achados.length) return null;
  // Mais curto primeiro: "Instalação" antes de "Instalação + acessório".
  return achados.sort((a, b) => norm(rotulo(a)).length - norm(rotulo(b)).length)[0];
}
