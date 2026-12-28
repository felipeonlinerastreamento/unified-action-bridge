/**
 * Aplicações › Revisão de materiais: regras puras (sem rede), testadas em revisao-materiais.test.ts.
 * Claude, ChatGPT, Muse e Manus recebem a mesma arte e o mesmo pedido e devolvem o mesmo JSON;
 * aqui ficam o pedido, a leitura tolerante da resposta, a junção dos apontamentos parecidos
 * (o que mais de uma IA achou) e a leitura das mensagens de uma tarefa do Manus.
 */

export type Provedor = "claude" | "chatgpt" | "muse" | "manus";
export const PROVEDORES: Provedor[] = ["claude", "chatgpt", "muse", "manus"];
export const NOME_PROVEDOR: Record<Provedor, string> = { claude: "Claude", chatgpt: "ChatGPT", muse: "Muse (Meta)", manus: "Manus" };

export type Verificacao = "ortografia" | "informacao" | "marca" | "legibilidade" | "layout";
export const VERIFICACOES: { id: Verificacao; rotulo: string; pedido: string }[] = [
  { id: "ortografia", rotulo: "Português e digitação", pedido: "erros de português, acentuação, digitação, pontuação e palavras repetidas ou cortadas" },
  { id: "informacao", rotulo: "Informações corretas", pedido: "telefones, site, e-mail, endereço, preços, datas, nomes de produtos e qualquer dado que possa estar errado ou desatualizado (compare com os dados corretos informados)" },
  { id: "marca", rotulo: "Padrão da marca", pedido: "uso do logo, cores, fontes e tom de voz conforme as regras da marca informadas" },
  { id: "legibilidade", rotulo: "Legibilidade", pedido: "texto pequeno demais, pouco contraste, excesso de texto, hierarquia confusa e leitura difícil no celular" },
  { id: "layout", rotulo: "Layout e acabamento", pedido: "alinhamento, margens, elementos cortados ou sobrepostos, imagem pixelada e equilíbrio visual" },
];
export const VERIFICACOES_PADRAO: Verificacao[] = ["ortografia", "informacao", "marca", "legibilidade"];

export type Gravidade = "alta" | "media" | "baixa";
export const CATEGORIAS = ["ortografia", "informacao", "marca", "legibilidade", "layout", "outro"] as const;
export type Categoria = (typeof CATEGORIAS)[number];
export const ROTULO_CATEGORIA: Record<Categoria, string> = {
  ortografia: "Português", informacao: "Informação", marca: "Marca", legibilidade: "Legibilidade", layout: "Layout", outro: "Outro",
};

export type Problema = { categoria: Categoria; gravidade: Gravidade; onde: string; problema: string; sugestao: string };
export type ResultadoRevisao = { resumo: string; nota: number | null; aprovado: boolean | null; problemas: Problema[]; pontos_fortes: string[] };

/** Esquema do JSON pedido (o Manus exige todas as propriedades em required e additionalProperties false). */
export const ESQUEMA_RESULTADO = {
  type: "object",
  additionalProperties: false,
  required: ["resumo", "nota", "aprovado", "problemas", "pontos_fortes"],
  properties: {
    resumo: { type: "string" },
    nota: { type: "number" },
    aprovado: { type: "boolean" },
    problemas: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["categoria", "gravidade", "onde", "problema", "sugestao"],
        properties: {
          categoria: { type: "string", enum: [...CATEGORIAS] },
          gravidade: { type: "string", enum: ["alta", "media", "baixa"] },
          onde: { type: "string" },
          problema: { type: "string" },
          sugestao: { type: "string" },
        },
      },
    },
    pontos_fortes: { type: "array", items: { type: "string" } },
  },
} as const;

/** Pedido enviado igual para todas as IAs. */
export function pedidoRevisao(p: {
  titulo: string;
  contexto?: string | null;
  verificacoes: string[];
  regrasMarca?: string | null;
  dadosCorretos?: string | null;
}): string {
  const escolhidas = VERIFICACOES.filter((v) => p.verificacoes.includes(v.id));
  const lista = (escolhidas.length ? escolhidas : VERIFICACOES).map((v) => `- ${v.rotulo}: ${v.pedido}.`).join("\n");
  const marca = String(p.regrasMarca ?? "").trim();
  const dados = String(p.dadosCorretos ?? "").trim();
  const contexto = String(p.contexto ?? "").trim();
  return `Você revisa materiais gráficos (posts, folhetos, banners, apresentações, adesivos) da Online Rastreamento, empresa de rastreamento veicular e gestão de frotas.
Confira a peça anexada ("${p.titulo.trim()}") com atenção, como um revisor antes da impressão ou da publicação. Leia todo o texto que aparece na peça.
${contexto ? `\nPara que serve a peça: ${contexto}\n` : ""}
Confira:
${lista}
${dados ? `\nDados corretos da empresa (o que estiver diferente disto na peça é erro de informação):\n${dados}\n` : ""}${marca ? `\nRegras da marca:\n${marca}\n` : ""}
Aponte só problemas reais e visíveis na peça; não invente. Diga onde está cada um (ex.: "título", "rodapé", "segunda página") e como corrigir. Se estiver tudo certo, devolva problemas vazio.
Escreva em português do Brasil.

Responda somente com um objeto JSON, sem texto antes ou depois e sem cercas de código, neste formato:
{"resumo": "2 ou 3 frases sobre a peça", "nota": 0 a 10, "aprovado": true se pode publicar como está, "problemas": [{"categoria": "ortografia|informacao|marca|legibilidade|layout|outro", "gravidade": "alta|media|baixa", "onde": "...", "problema": "...", "sugestao": "..."}], "pontos_fortes": ["..."]}`;
}

/** Tira o primeiro objeto JSON do texto (aceita cercas de código e texto em volta). */
export function extrairJson(texto: string): unknown {
  const t = String(texto ?? "").trim();
  if (!t) return null;
  const semCerca = t.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  try { return JSON.parse(semCerca); } catch { /* procura o objeto */ }
  const ini = semCerca.indexOf("{");
  const fim = semCerca.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return null;
  try { return JSON.parse(semCerca.slice(ini, fim + 1)); } catch { return null; }
}

const texto = (v: unknown, max = 600) => (typeof v === "string" ? v.trim().slice(0, max) : v == null ? "" : String(v).trim().slice(0, max));

function categoriaDe(v: unknown): Categoria {
  const s = texto(v, 40).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/ortog|portug|grama|digit|acent/.test(s)) return "ortografia";
  if (/inform|dado|telef|preco|contato/.test(s)) return "informacao";
  if (/marca|logo|cor|fonte|brand/.test(s)) return "marca";
  if (/legib|leitura|contraste|tamanho/.test(s)) return "legibilidade";
  if (/layout|alinh|margem|diagram|visual/.test(s)) return "layout";
  return "outro";
}

function gravidadeDe(v: unknown): Gravidade {
  const s = texto(v, 20).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/alta|grave|crit|high/.test(s)) return "alta";
  if (/baixa|leve|low|minor/.test(s)) return "baixa";
  return "media";
}

/** Lê a resposta de qualquer IA para o mesmo formato. null quando não veio JSON reconhecível. */
export function lerResultado(bruto: unknown): ResultadoRevisao | null {
  const j: any = typeof bruto === "string" ? extrairJson(bruto) : bruto;
  if (!j || typeof j !== "object" || Array.isArray(j)) return null;
  const notaNum = Number(j.nota);
  const problemas: Problema[] = (Array.isArray(j.problemas) ? j.problemas : [])
    .filter((p: any) => p && typeof p === "object" && texto(p.problema ?? p.descricao))
    .slice(0, 60)
    .map((p: any) => ({
      categoria: categoriaDe(p.categoria),
      gravidade: gravidadeDe(p.gravidade),
      onde: texto(p.onde ?? p.local, 200),
      problema: texto(p.problema ?? p.descricao),
      sugestao: texto(p.sugestao ?? p.correcao),
    }));
  if (!texto(j.resumo) && !problemas.length && !Array.isArray(j.pontos_fortes)) return null;
  return {
    resumo: texto(j.resumo, 1500),
    nota: Number.isFinite(notaNum) ? Math.max(0, Math.min(10, Math.round(notaNum * 10) / 10)) : null,
    aprovado: typeof j.aprovado === "boolean" ? j.aprovado : null,
    problemas,
    pontos_fortes: (Array.isArray(j.pontos_fortes) ? j.pontos_fortes : []).map((x: unknown) => texto(x, 300)).filter(Boolean).slice(0, 15),
  };
}

const VAZIAS = new Set(["para", "como", "mais", "esta", "este", "essa", "esse", "isso", "pela", "pelo", "com", "sem", "que", "uma", "dos", "das", "nos", "nas", "texto", "pode", "deve", "muito", "pouco", "está", "tem", "ser"]);
function palavras(s: string): Set<string> {
  return new Set(
    s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/)
      .filter((w) => (w.length >= 4 || /^\d{2,}$/.test(w)) && !VAZIAS.has(w)),
  );
}
function parecido(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let comum = 0;
  for (const w of a) if (b.has(w)) comum++;
  return comum / Math.min(a.size, b.size);
}

export type Apontamento = {
  categoria: Categoria;
  gravidade: Gravidade;
  provedores: Provedor[];
  itens: (Problema & { provedor: Provedor })[];
};

const PESO: Record<Gravidade, number> = { alta: 3, media: 2, baixa: 1 };

/**
 * Junta os problemas parecidos das várias IAs (mesma categoria e boa parte das palavras de "onde" + "problema"
 * em comum). Primeiro o que mais IAs apontaram, depois a gravidade.
 */
export function juntarApontamentos(respostas: { provedor: Provedor; resultado: ResultadoRevisao | null }[], limiar = 0.5): Apontamento[] {
  const grupos: (Apontamento & { chave: Set<string> })[] = [];
  for (const r of respostas) {
    for (const p of r.resultado?.problemas ?? []) {
      const chave = palavras(`${p.onde} ${p.problema}`);
      const alvo = grupos.find((g) => g.categoria === p.categoria && !g.provedores.includes(r.provedor) && parecido(g.chave, chave) >= limiar);
      if (alvo) {
        alvo.itens.push({ ...p, provedor: r.provedor });
        alvo.provedores.push(r.provedor);
        if (PESO[p.gravidade] > PESO[alvo.gravidade]) alvo.gravidade = p.gravidade;
        for (const w of chave) alvo.chave.add(w);
      } else {
        grupos.push({ categoria: p.categoria, gravidade: p.gravidade, provedores: [r.provedor], itens: [{ ...p, provedor: r.provedor }], chave });
      }
    }
  }
  return grupos
    .map(({ chave: _c, ...g }) => g)
    .sort((a, b) => b.provedores.length - a.provedores.length || PESO[b.gravidade] - PESO[a.gravidade]);
}

export type StatusResposta = "rodando" | "concluido" | "erro";
export const TEMPO_MAX_MIN: Record<Provedor, number> = { claude: 6, chatgpt: 6, muse: 6, manus: 40 };

/** Situação mostrada: uma resposta "rodando" há tempo demais conta como erro (o servidor pode ter reiniciado). */
export function situacaoResposta(r: { provedor: Provedor; status: StatusResposta; iniciado_em: string }, agora = Date.now()): StatusResposta | "atrasada" {
  if (r.status !== "rodando") return r.status;
  return agora - Date.parse(r.iniciado_em) > TEMPO_MAX_MIN[r.provedor] * 60_000 ? "atrasada" : "rodando";
}

/** Média das notas que vieram (uma casa). */
export function notaMedia(rs: (ResultadoRevisao | null)[]): number | null {
  const ns = rs.map((r) => r?.nota).filter((n): n is number => typeof n === "number");
  return ns.length ? Math.round((ns.reduce((a, b) => a + b, 0) / ns.length) * 10) / 10 : null;
}

// ------------------------------------------------------------------ Manus (tarefa assíncrona)

export type EventoManus = { id?: string; type?: string; timestamp?: number; [k: string]: any };

/**
 * Lê as mensagens de uma tarefa do Manus (task.listMessages, qualquer ordem): o resultado estruturado quando
 * veio, senão o último texto do agente; e a situação pela última status_update.
 */
export function lerTarefaManus(eventos: EventoManus[], statusTarefa?: string | null): {
  situacao: "rodando" | "concluido" | "erro" | "aguardando";
  resultado: unknown;
  texto: string;
  erro: string | null;
} {
  const ordem = [...(eventos ?? [])].sort((a, b) => Number(a.timestamp ?? 0) - Number(b.timestamp ?? 0));
  let agente: string | null = null;
  let estruturado: unknown = null;
  let erro: string | null = null;
  let ultimoStatus: string | null = null;
  for (const e of ordem) {
    if (e.type === "assistant_message" && typeof e.assistant_message?.content === "string" && e.assistant_message.content.trim()) agente = e.assistant_message.content;
    if (e.type === "structured_output_result" && e.structured_output_result) {
      const s = e.structured_output_result;
      if (s.value && typeof s.value === "object") estruturado = s.value;
      if (s.success === false && s.error) erro = String(s.error);
    }
    if (e.type === "error_message") erro = texto(e.error_message?.content ?? e.error_message?.message ?? e.error_message ?? "erro no Manus", 300);
    if (e.type === "status_update") ultimoStatus = String(e.status_update?.agent_status ?? "") || ultimoStatus;
  }
  const st = String(statusTarefa || ultimoStatus || "running");
  const resultado = estruturado ?? (agente ? extrairJson(agente) : null);
  if (st === "error") return { situacao: "erro", resultado, texto: agente ?? "", erro: erro ?? "o Manus parou com erro" };
  if (st === "waiting") return { situacao: "aguardando", resultado, texto: agente ?? "", erro: null };
  if (st === "stopped") {
    if (resultado || agente) return { situacao: "concluido", resultado, texto: agente ?? "", erro: null };
    return { situacao: "erro", resultado: null, texto: "", erro: erro ?? "o Manus terminou sem resposta" };
  }
  return { situacao: "rodando", resultado: null, texto: agente ?? "", erro: null };
}

// ------------------------------------------------------------------ arquivo

export const MAX_ARQUIVO_MB = 20;
export const MAX_PDF_IA_MB = 15;
export const LADO_MAX_IA = 2000;

/** Tipos aceitos: imagem comum ou PDF. */
export function erroArquivo(f: { type: string; size: number; name: string }): string | null {
  const ehPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  const ehImagem = /^image\/(png|jpe?g|webp|gif)$/i.test(f.type);
  if (!ehPdf && !ehImagem) return "Envie uma imagem (PNG, JPG, WEBP) ou um PDF.";
  if (f.size > MAX_ARQUIVO_MB * 1024 * 1024) return `O arquivo passa de ${MAX_ARQUIVO_MB} MB.`;
  if (ehPdf && f.size > MAX_PDF_IA_MB * 1024 * 1024) return `PDF acima de ${MAX_PDF_IA_MB} MB: as IAs não leem; exporte em tamanho menor.`;
  return null;
}

/** Caminho seguro no bucket: revisoes/<id>/<ts>-<nome>. */
export function caminhoArquivo(id: string, nome: string, sufixo = "", agora = Date.now()): string {
  const limpo = String(nome || "arquivo").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/-+/g, "-").slice(-80) || "arquivo";
  return `revisoes/${id}/${agora}${sufixo ? `-${sufixo}` : ""}-${limpo}`;
}

/** Tamanho para a cópia que vai às IAs (lado maior até LADO_MAX_IA), mantendo a proporção. */
export function tamanhoParaIa(largura: number, altura: number, max = LADO_MAX_IA): { largura: number; altura: number; reduzir: boolean } {
  const lado = Math.max(largura, altura);
  if (!lado || lado <= max) return { largura, altura, reduzir: false };
  const f = max / lado;
  return { largura: Math.round(largura * f), altura: Math.round(altura * f), reduzir: true };
}
