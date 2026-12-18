/**
 * Catálogo das leituras do GSystem liberadas pela ferramenta MCP gsystem_consultar (só GET).
 * Cada recurso vira um caminho da API; nada aqui cria, altera ou apaga no GSystem. Testado em gsystem-leitura.test.ts.
 */

type Recurso = { caminho: string; comChave?: "obrigatoria" | "opcional"; filtros?: string[]; pagina?: boolean; descricao: string };

export const RECURSOS_GSYSTEM: Record<string, Recurso> = {
  clientes: { caminho: "/clientes", comChave: "opcional", pagina: true, descricao: "Clientes; com chave (código ou CPF/CNPJ) traz o cadastro de um cliente." },
  cliente_contatos: { caminho: "/clientes/contatos", comChave: "obrigatoria", descricao: "Contatos do cliente (chave = código do cliente)." },
  cliente_enderecos: { caminho: "/clientes/enderecos", comChave: "obrigatoria", descricao: "Endereços do cliente (chave = código do cliente)." },
  veiculos: { caminho: "/veiculos", comChave: "opcional", filtros: ["Placa", "Busca"], pagina: true, descricao: "Veículos (com mensalidade, plano, cliente e equipamento); com chave traz um veículo." },
  veiculo_tipos: { caminho: "/veiculos/tipos", descricao: "Tipos de veículo." },
  agendamentos: { caminho: "/agendamentos", comChave: "opcional", pagina: true, descricao: "Agendamentos; com chave traz um agendamento." },
  faturas: { caminho: "/faturas", comChave: "obrigatoria", descricao: "Faturas em aberto do cliente (chave = CPF/CNPJ só números)." },
  pendencias: { caminho: "/pendencias", comChave: "opcional", filtros: ["Data[Inicial]", "Data[Final]", "Cliente", "Veiculo"], pagina: true, descricao: "Pendências (chamados); com chave traz uma pendência." },
  planos: { caminho: "/planos", comChave: "opcional", descricao: "Planos; com chave traz um plano." },
  anexos: { caminho: "/anexos", comChave: "opcional", pagina: true, descricao: "Anexos; com chave traz um anexo." },
  cadastros: { caminho: "/cadastros", comChave: "opcional", descricao: "Cadastros auxiliares; com chave traz um cadastro." },
  equipamentos: { caminho: "/equipamentos", comChave: "opcional", filtros: ["Status"], pagina: true, descricao: "Equipamentos (rastreadores)." },
  chips: { caminho: "/chips", comChave: "opcional", filtros: ["Status"], pagina: true, descricao: "Chips (linhas)." },
};

export type PedidoLeitura = { recurso: string; chave?: string | null; filtros?: Record<string, string> | null; cursor?: string | null; limite?: number | null };

/** Monta o caminho GET do pedido ou devolve o erro de validação. */
export function caminhoLeitura(p: PedidoLeitura): { caminho: string } | { erro: string } {
  const r = RECURSOS_GSYSTEM[p.recurso];
  if (!r) return { erro: `Recurso desconhecido: ${p.recurso}.` };
  const chave = (p.chave ?? "").trim();
  if (r.comChave === "obrigatoria" && !chave) return { erro: `O recurso ${p.recurso} precisa da chave.` };
  if (!r.comChave && chave) return { erro: `O recurso ${p.recurso} não aceita chave.` };
  let caminho = r.caminho;
  if (chave) {
    const valor = p.recurso === "faturas" ? chave.replace(/\D/g, "") : chave;
    if (!valor) return { erro: "Chave inválida." };
    caminho += `/${encodeURIComponent(valor)}`;
  }
  // O nome do filtro vai como está (o GSystem usa Data[Inicial]); só o valor é codificado.
  const partes: string[] = [];
  for (const [k, v] of Object.entries(p.filtros ?? {})) {
    if (!r.filtros?.includes(k)) return { erro: `Filtro ${k} não é aceito em ${p.recurso}. Aceitos: ${(r.filtros ?? []).join(", ") || "nenhum"}.` };
    if (v != null && String(v).trim()) partes.push(`${k}=${encodeURIComponent(String(v).trim())}`);
  }
  if (r.pagina && !chave) {
    partes.push(`Limit=${Math.min(Math.max(Math.trunc(p.limite ?? 50), 1), 100)}`);
    if (p.cursor) partes.push(`Cursor=${encodeURIComponent(p.cursor)}`);
  }
  const q = partes.join("&");
  return { caminho: q ? `${caminho}?${q}` : caminho };
}

const MAX_TEXTO = 2000;
const MAX_ITENS = 100;

/** Encurta a resposta para caber na conversa: textos longos (ex.: arquivo em base64) e listas grandes. */
export function encurtarResposta(x: any, profundidade = 0): any {
  if (typeof x === "string") return x.length > MAX_TEXTO ? `${x.slice(0, 200)}… [texto cortado: ${x.length} caracteres]` : x;
  if (Array.isArray(x)) {
    const itens = x.slice(0, MAX_ITENS).map((i) => encurtarResposta(i, profundidade + 1));
    if (x.length > MAX_ITENS) itens.push(`… mais ${x.length - MAX_ITENS} itens`);
    return itens;
  }
  if (x && typeof x === "object") {
    if (profundidade > 6) return "[objeto cortado]";
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) out[k] = encurtarResposta(v, profundidade + 1);
    return out;
  }
  return x;
}
