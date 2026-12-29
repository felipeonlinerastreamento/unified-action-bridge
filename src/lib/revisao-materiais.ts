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
  sala?: SalaContexto | null;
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
${p.sala ? `\n${blocoSala(p.sala)}\n` : ""}${dados ? `\nDados corretos da empresa (o que estiver diferente disto na peça é erro de informação):\n${dados}\n` : ""}${marca ? `\nRegras da marca:\n${marca}\n` : ""}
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
export const MAX_VIDEO_MB = 100;
export const MAX_PDF_IA_MB = 15;
export const LADO_MAX_IA = 2000;
export const QUADROS_VIDEO = 8;

/** Vídeo comum (MP4, WEBM, MOV). */
export function ehVideo(f: { type?: string | null; name?: string | null }): boolean {
  return /^video\/(mp4|webm|quicktime|x-m4v)$/i.test(String(f.type ?? "")) || /\.(mp4|webm|mov|m4v)$/i.test(String(f.name ?? ""));
}

export const MAX_AUDIO_MB = 15;

/** Áudio comum (MP3, M4A, OGG/OPUS, WAV, WEBM de áudio, AAC). Vem antes de ehVideo: um .webm gravado no navegador é áudio. */
export function ehAudio(f: { type?: string | null; name?: string | null }): boolean {
  const tipo = String(f.type ?? "");
  if (tipo) return /^audio\//i.test(tipo);
  return /\.(mp3|m4a|ogg|oga|opus|wav|aac)$/i.test(String(f.name ?? ""));
}

/** Tipos aceitos: imagem comum, PDF ou vídeo; com `audio` (só no chat), também áudio, que as IAs recebem transcrito. */
export function erroArquivo(f: { type: string; size: number; name: string }, opcoes: { audio?: boolean } = {}): string | null {
  if (opcoes.audio && ehAudio(f)) return f.size > MAX_AUDIO_MB * 1024 * 1024 ? `O áudio passa de ${MAX_AUDIO_MB} MB: grave ou exporte um menor.` : null;
  const ehPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
  const ehImagem = /^image\/(png|jpe?g|webp|gif)$/i.test(f.type);
  const video = ehVideo(f) && !ehAudio(f);
  if (!ehPdf && !ehImagem && !video) {
    return opcoes.audio
      ? "Envie uma imagem (PNG, JPG, WEBP), um PDF, um áudio (MP3, M4A, OGG, WAV) ou um vídeo (MP4, WEBM, MOV)."
      : "Envie uma imagem (PNG, JPG, WEBP), um PDF ou um vídeo (MP4, WEBM, MOV).";
  }
  if (video) return f.size > MAX_VIDEO_MB * 1024 * 1024 ? `O vídeo passa de ${MAX_VIDEO_MB} MB: exporte em tamanho menor.` : null;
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

// ------------------------------------------------------------------ conversa com as IAs e pendências

export type MensagemConversa = {
  autor: "pessoa" | Provedor;
  autor_nome?: string | null;
  texto?: string | null;
  anexo_nome?: string | null;
  /** Texto do áudio anexado, quando a mensagem trouxe áudio. */
  anexo_transcricao?: string | null;
  status?: StatusResposta;
  created_at: string;
};
export type PendenciaConversa = { texto: string; status: "pendente" | "conferido"; categoria?: string | null; conferido_nome?: string | null };

export const MAX_MENSAGENS_CONTEXTO = 30;

/** Nome de quem falou, como aparece para as IAs. */
export function nomeDoAutor(m: Pick<MensagemConversa, "autor" | "autor_nome">): string {
  return m.autor === "pessoa" ? `${(m.autor_nome || "Equipe").trim()} (equipe)` : NOME_PROVEDOR[m.autor];
}

/** Texto da conversa até agora (as últimas mensagens concluídas), para a IA ler. */
export function transcricaoConversa(msgs: MensagemConversa[], limite = MAX_MENSAGENS_CONTEXTO): string {
  return [...msgs]
    .filter((m) => m.autor === "pessoa" || m.status === "concluido")
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(-limite)
    .map((m) => {
      const t = String(m.texto ?? "").trim().slice(0, 2500);
      const fala = String(m.anexo_transcricao ?? "").trim();
      const anexo = m.anexo_nome ? (fala ? ` [mandou o áudio ${m.anexo_nome}, que diz: "${fala.slice(0, 2500)}"]` : ` [anexou: ${m.anexo_nome}]`) : "";
      return `${nomeDoAutor(m)}:${anexo} ${t}`.trim();
    })
    .join("\n\n");
}

/** Lista das pendências, a "memória" da revisão. */
export function textoPendencias(ps: PendenciaConversa[]): string {
  const pend = ps.filter((p) => p.status === "pendente");
  const conf = ps.filter((p) => p.status === "conferido");
  if (!pend.length && !conf.length) return "";
  const linha = (p: PendenciaConversa) => `- ${p.categoria ? `[${p.categoria}] ` : ""}${p.texto.trim()}`;
  return [
    pend.length ? `Itens pendentes de conferência (${pend.length}):\n${pend.map(linha).join("\n")}` : "Nenhum item pendente de conferência.",
    conf.length ? `Já conferidos pela equipe:\n${conf.map((p) => `${linha(p)}${p.conferido_nome ? ` (por ${p.conferido_nome})` : ""}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}

/** Instruções para uma IA responder na conversa (texto livre, curto). */
export function pedidoConversa(p: {
  provedor: Provedor;
  titulo: string;
  participantes: Provedor[];
  minhaAnalise?: ResultadoRevisao | null;
  pendencias: PendenciaConversa[];
  temAnexoNovo: boolean;
  sala?: SalaContexto | null;
}): string {
  const outros = p.participantes.filter((x) => x !== p.provedor).map((x) => NOME_PROVEDOR[x]);
  const a = p.minhaAnalise;
  const minha = a
    ? `Sua análise inicial: ${a.resumo || "(sem resumo)"}${a.nota != null ? ` Nota ${a.nota}.` : ""}${a.problemas.length ? ` Problemas que você apontou: ${a.problemas.map((x) => `${x.onde ? `${x.onde}: ` : ""}${x.problema}`).join("; ")}.` : ""}`
    : "Você ainda não tinha feito a análise inicial desta peça.";
  const pend = textoPendencias(p.pendencias);
  return `Você é ${NOME_PROVEDOR[p.provedor]} e participa de uma conversa com a equipe da Online Rastreamento${outros.length ? ` e com outras IAs (${outros.join(", ")})` : ""} sobre a peça "${p.titulo.trim()}" (anexa).
${minha}
${p.sala ? `\n${blocoSala(p.provedor === "manus" ? salaParaManus(p.sala) : p.sala)}\n` : ""}${pend ? `\n${pend}\n` : ""}
Como responder:
- Responda à última mensagem da equipe, em português do Brasil, de forma curta e direta (até uns 8 parágrafos curtos ou uma lista).
- Pode concordar ou discordar das outras IAs pelo nome, sempre com base no que aparece na peça. Não invente.
${p.temAnexoNovo ? "- A equipe mandou um arquivo novo nesta mensagem (anexo depois da peça original): compare com a original e diga, item por item, quais pendências foram resolvidas e o que ainda falta.\n" : ""}- Quando um item pendente estiver resolvido na versão mais nova, diga claramente "resolvido"; quem marca como conferido é a equipe.
- Responda em texto simples, sem JSON.`;
}

/** Resposta de chat: usa o texto; se a IA mandou JSON mesmo assim, aproveita o resumo. */
export function textoDaConversa(bruto: string): string {
  const t = String(bruto ?? "").trim().replace(/^```(?:\w+)?\s*/i, "").replace(/\s*```$/i, "").trim();
  if (t.startsWith("{")) {
    const r = lerResultado(t);
    if (r?.resumo) return [r.resumo, ...r.problemas.map((p) => `- ${p.onde ? `${p.onde}: ` : ""}${p.problema}${p.sugestao ? ` → ${p.sugestao}` : ""}`)].join("\n");
  }
  return t;
}

/** Resposta nova do Manus numa tarefa que já existia: só o que veio depois de `desdeMs`. */
export function respostaManusDesde(eventos: EventoManus[], desdeMs: number, statusTarefa?: string | null): { situacao: "rodando" | "concluido" | "erro"; texto: string; erro: string | null } {
  const novos = (eventos ?? []).filter((e) => Number(e.timestamp ?? 0) >= desdeMs - 2000);
  const temUsuario = novos.some((e) => e.type === "user_message");
  const lido = lerTarefaManus(novos, temUsuario || novos.length ? statusTarefa : "running");
  const estruturado = lido.resultado && typeof lido.resultado === "object" ? lerResultado(lido.resultado) : null;
  const texto = lido.texto || (estruturado ? textoDaConversa(JSON.stringify(lido.resultado)) : "");
  if (lido.situacao === "rodando" || (!texto && lido.situacao !== "erro" && !novos.length)) return { situacao: "rodando", texto: "", erro: null };
  if (lido.situacao === "aguardando") return { situacao: "erro", texto, erro: "o Manus parou pedindo uma confirmação: abra a tarefa no Manus" };
  if (texto) return { situacao: "concluido", texto, erro: null };
  // Logo depois do envio a tarefa ainda pode aparecer "stopped" sem resposta nova: só é erro com mensagem de erro.
  const erroReal = novos.some((e) => e.type === "error_message") || statusTarefa === "error";
  return erroReal ? { situacao: "erro", texto: "", erro: lido.erro ?? "o Manus parou com erro" } : { situacao: "rodando", texto: "", erro: null };
}

/** Tempos (segundos) dos quadros tirados do vídeo: espalhados de 5% a 95% da duração. */
export function temposDosQuadros(duracao: number, n = QUADROS_VIDEO): number[] {
  if (!Number.isFinite(duracao) || duracao <= 0) return [0];
  if (n <= 1) return [Math.round(duracao * 50) / 100];
  return Array.from({ length: n }, (_, i) => Math.round((duracao * (0.05 + (0.9 * i) / (n - 1))) * 10) / 10);
}

/** "1:05" a partir de segundos. */
export function tempoCurto(seg: number): string {
  const s = Math.max(0, Math.round(seg));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Aviso que vai no pedido quando a peça (ou o anexo) é vídeo. */
export function notaVideo(p: { duracao: number | null | undefined; recebeVideo: boolean; doAnexo?: boolean }): string {
  const qual = p.doAnexo ? "O anexo desta mensagem é um vídeo" : "A peça é um vídeo";
  const dur = p.duracao ? ` de ${tempoCurto(p.duracao)}` : "";
  return p.recebeVideo
    ? `${qual}${dur}: você recebe o vídeo e uma folha com ${QUADROS_VIDEO} quadros em ordem (com o tempo de cada um). Confira também o que só aparece em movimento (legendas que somem rápido, transições, áudio se conseguir ouvir) e diga o tempo de cada problema.`
    : `${qual}${dur}: você recebe uma folha com ${QUADROS_VIDEO} quadros tirados em ordem (o tempo de cada um está marcado no quadro). Confira o que aparece nos quadros, diga o tempo de cada problema e avise que não viu o vídeo inteiro.`;
}

/** Aviso às IAs sobre o áudio desta mensagem: elas não ouvem, leem a transcrição. */
export function notaAudio(p: { nome: string | null | undefined; transcricao: string | null | undefined; erro?: string | null }): string {
  const nome = (p.nome || "áudio").trim();
  const fala = String(p.transcricao ?? "").trim();
  if (fala) return `A equipe mandou nesta mensagem o áudio "${nome}". Você não ouve o áudio: leia a transcrição automática abaixo (pode ter pequenos erros de palavras) e responda ao que foi dito.\nTranscrição do áudio: "${fala.slice(0, 6000)}"`;
  return `A equipe mandou nesta mensagem o áudio "${nome}", mas não foi possível transcrever${p.erro ? ` (${p.erro.replace(/\.$/, "")})` : ""}. Diga que não conseguiu ouvir e peça para escreverem o pedido.`;
}

// ------------------------------------------------------------------ salas (projetos)

export type SalaContexto = {
  nome: string; descricao?: string | null; contextoGeral?: string | null;
  /** Versão curta para o Manus (limite de ~5 mil tokens): descrição da sala primeiro e o contexto geral resumido. */
  curto?: boolean;
};

/** Quanto do Contexto geral vai para o Manus (o resto do texto da sala vem antes e não é cortado). */
export const MAX_CONTEXTO_MANUS = 3_000;

/** A sala no formato que vai para o Manus (descrição primeiro, contexto geral cortado). */
export const salaParaManus = <S extends SalaContexto | null | undefined>(s: S): S => (s ? ({ ...s, curto: true } as S) : s);

/**
 * Bloco da sala no pedido: primeiro o contexto geral da empresa (aba Contexto geral, igual para todas as salas),
 * depois o nome e a descrição da sala, que todas as IAs seguem.
 */
export function blocoSala(s: SalaContexto): string {
  const g = String(s.contextoGeral ?? "").trim();
  const d = String(s.descricao ?? "").trim();
  const sala = `Sala (projeto): ${s.nome.trim()}.${d ? `\nDescrição e orientações da sala (siga em tudo o que responder):\n${d}` : ""}`;
  if (!g) return sala;
  if (s.curto) {
    // Manus: a sala vem primeiro e inteira; o contexto geral vai resumido, para tudo caber no limite dele.
    const resumo = g.length > MAX_CONTEXTO_MANUS ? `${g.slice(0, MAX_CONTEXTO_MANUS).trimEnd()} … (trecho do contexto geral; o resto foi omitido por limite de tamanho)` : g;
    return `${sala}\n\nContexto geral da empresa (vale para todas as salas):\n${resumo}`;
  }
  return `Contexto geral da empresa (leia antes de tudo; vale para todas as salas):\n${g}\n\n${sala}`;
}

// ------------------------------------------------------------------ menção @sala (especialista de outra sala)

/** Apelido da sala para menção: minúsculas, sem acento, palavras com hífen ("Gestão Financeira" → "gestao-financeira"). */
export function apelidoSala(nome: string): string {
  return String(nome ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * Salas citadas com @ no texto. "@diretoria" pega a sala "Diretoria"; "@gestao-financeira", "@gestaofinanceira" e
 * "@financeira" pegam "Gestão Financeira" (início de palavra, 4+ letras) quando só uma sala bate. A própria sala e as
 * arquivadas ficam de fora. E-mails (a@b.com) não contam.
 */
export function salasMencionadas<S extends { id: string; nome: string; arquivada?: boolean }>(texto: string, salas: S[], salaAtual?: string | null): S[] {
  const tokens = tokensArroba(texto).filter((t) => !ehApelidoDeIa(t));
  const ativas = salas.filter((s) => !s.arquivada && s.id !== salaAtual);
  const achadas: S[] = [];
  for (const t of tokens) {
    if (!t) continue;
    const junto = t.replace(/-/g, "");
    const exata = ativas.filter((s) => { const a = apelidoSala(s.nome); return a === t || a.replace(/-/g, "") === junto; });
    const parcial = exata.length ? exata : junto.length >= 4
      ? ativas.filter((s) => { const a = apelidoSala(s.nome); return a.replace(/-/g, "").startsWith(junto) || a.split("-").some((w) => w.startsWith(junto)); })
      : [];
    if (parcial.length === 1 && !achadas.some((x) => x.id === parcial[0].id)) achadas.push(parcial[0]);
  }
  return achadas.slice(0, 3);
}

/** Apelidos das IAs para chamar com @ (só elas respondem); @todos chama todas. */
export const APELIDOS_IA: Record<Provedor, string[]> = {
  claude: ["claude"],
  chatgpt: ["chatgpt", "gpt", "openai"],
  muse: ["muse", "meta"],
  manus: ["manus"],
};
export const APELIDOS_TODOS = ["todos", "todas", "all", "geral"];

function tokensArroba(texto: string): string[] {
  return [...String(texto ?? "").matchAll(/(?:^|[^\w@.])@([\p{L}\p{N}][\p{L}\p{N}_-]{1,60})/gu)].map((m) => apelidoSala(m[1]));
}

/**
 * IAs marcadas com @ na mensagem: "@manus" → só o Manus responde; "@todos" → todas.
 * Sem marcação de IA: null (vale a escolha da tela).
 */
export function iasMencionadas(texto: string): { todos: boolean; ias: Provedor[] } | null {
  const tokens = tokensArroba(texto);
  if (tokens.some((t) => APELIDOS_TODOS.includes(t))) return { todos: true, ias: [...PROVEDORES] };
  const ias = PROVEDORES.filter((p) => tokens.some((t) => APELIDOS_IA[p].includes(t.replace(/-/g, ""))));
  return ias.length ? { todos: false, ias } : null;
}

/**
 * Quem responde a esta mensagem: a marcação dela (@manus, @todos) ou, sem marcação, a última marcação da
 * conversa — quem foi chamado continua respondendo e as outras ficam só ouvindo até outro @ ou @todos.
 * null = ninguém foi marcado na conversa (vale a escolha da tela).
 */
export function iasDaVez(textoAtual: string, anteriores: (string | null | undefined)[]): { todos: boolean; ias: Provedor[]; continua: boolean } | null {
  const agora = iasMencionadas(textoAtual);
  if (agora) return { ...agora, continua: false };
  for (let i = anteriores.length - 1; i >= 0; i--) {
    const m = iasMencionadas(String(anteriores[i] ?? ""));
    if (m) return m.todos ? null : { ...m, continua: true };
  }
  return null;
}

function ehApelidoDeIa(t: string): boolean {
  const j = t.replace(/-/g, "");
  return APELIDOS_TODOS.includes(j) || PROVEDORES.some((p) => APELIDOS_IA[p].includes(j));
}

export type SalaConvidada = { nome: string; descricao?: string | null; pendencias?: PendenciaConversa[] };

/** Bloco dos especialistas chamados com @ nesta mensagem. */
export function blocoConvidados(convidadas: SalaConvidada[]): string {
  if (!convidadas.length) return "";
  const partes = convidadas.map((c) => {
    const d = String(c.descricao ?? "").trim();
    const pend = textoPendencias(c.pendencias ?? []);
    return `- Sala "${c.nome.trim()}" (@${apelidoSala(c.nome)})${d ? `:\n${d}` : ""}${pend ? `\n  Memória dessa sala — ${pend}` : ""}`;
  });
  return `\nEspecialistas chamados nesta mensagem (a equipe usou @): responda também como especialista de cada sala abaixo, seguindo a descrição dela, e comece essa parte com "Como especialista de <sala>:".\n${partes.join("\n")}\n`;
}

export type RespostaRodada = { provedor: Provedor; texto: string };

/** Até quanto texto de cada resposta anterior da rodada vai para a próxima IA. */
const MAX_RESPOSTA_RODADA = 3_500;

/**
 * As IAs falam uma de cada vez. Cada uma recebe o que as anteriores já responderam a esta mensagem,
 * para não repetir nem contradizer sem dizer por quê; a última fecha com uma recomendação única.
 */
export function blocoRodada(rodada: RespostaRodada[], ultima: boolean): string {
  const r = rodada.filter((x) => String(x.texto ?? "").trim());
  if (!r.length) return "";
  const partes = r.map((x) => {
    const t = String(x.texto).trim();
    return `--- ${NOME_PROVEDOR[x.provedor]} já respondeu:\n${t.length > MAX_RESPOSTA_RODADA ? `${t.slice(0, MAX_RESPOSTA_RODADA)}…` : t}`;
  });
  return `\nVocês falam um de cada vez. Respostas já dadas a esta mesma mensagem:\n${partes.join("\n")}\n
Regras para não conflitar:
- Não repita o que já foi dito. Se concordar, diga em uma linha ("Concordo com o ${NOME_PROVEDOR[r[0].provedor]} em…").
- Acrescente só o que falta ou o que você vê de diferente.
- Se discordar de algo, diga de quem, o quê e por quê, com o dado que sustenta. Não mude números já ditos sem explicar a fonte.
${ultima ? "- Você é o último a falar: termine com \"Recomendação final\" juntando o que ficou combinado em uma só resposta (o que fazer, quem, prazo) e o que ainda está em aberto.\n" : ""}`;
}

/**
 * O Manus recusa mensagem acima de ~5 mil tokens estimados ("message content must be at most 5000 estimated tokens").
 * A estimativa deles é desconhecida; com folga (~2 caracteres por token), o texto vai até MAX_TEXTO_MANUS caracteres: quando passa, fica o começo
 * (orientações, sala, pedido) e o fim (últimas mensagens), e sai o meio (conversa antiga, respostas longas das outras IAs).
 */
export const MAX_TEXTO_MANUS = 10_000;
const MARCA_CORTE_MANUS = "\n\n[… parte do contexto foi cortada aqui para caber no limite do Manus …]\n\n";
export function textoParaManus(texto: string, max = MAX_TEXTO_MANUS): string {
  const t = String(texto ?? "");
  if (t.length <= max) return t;
  const resto = max - MARCA_CORTE_MANUS.length;
  const inicio = Math.floor(resto * 0.55);
  return `${t.slice(0, inicio).trimEnd()}${MARCA_CORTE_MANUS}${t.slice(t.length - (resto - inicio)).trimStart()}`;
}

/** Mensagem curta para a tarefa do Manus que já existe (ela já tem o contexto e as orientações). */
export function pedidoCurtoManus(p: { transcricao: string; convidadas?: SalaConvidada[]; chamadas?: Provedor[]; rodada?: RespostaRodada[]; ultima?: boolean; nota?: string; temAnexoNovo?: boolean }): string {
  const ultimas = String(p.transcricao ?? "").slice(-4_000);
  const convidadas = blocoConvidados(p.convidadas ?? []).slice(0, 3_000);
  return `Nova mensagem nesta conversa. Siga as orientações e o contexto que você já recebeu nesta tarefa e responda em texto simples, em português do Brasil.
${(p.chamadas ?? []).length ? `A equipe chamou com @ só: ${(p.chamadas ?? []).map((x) => NOME_PROVEDOR[x]).join(", ")}. Responda agora.\n` : ""}${convidadas}${blocoRodada(p.rodada ?? [], !!p.ultima)}${p.temAnexoNovo ? "A equipe anexou um arquivo nesta mensagem: analise-o.\n" : ""}${p.nota ?? ""}
Últimas mensagens:
${ultimas}`;
}

/** Instruções para uma IA responder numa conversa de sala (sem arte fixa: só o que a equipe anexar). */
export function pedidoSala(p: {
  provedor: Provedor;
  sala: SalaContexto;
  conversa: string;
  participantes: Provedor[];
  pendencias: PendenciaConversa[];
  temAnexoNovo: boolean;
  revisoes?: { titulo: string; nota: number | null; problemas: number }[];
  convidadas?: SalaConvidada[];
  outrasSalas?: string[];
  /** IAs chamadas com @ nesta mensagem (só elas respondem). */
  chamadas?: Provedor[];
  /** Respostas que as outras IAs já deram a esta mesma mensagem (elas falam uma de cada vez). */
  rodada?: RespostaRodada[];
  /** Esta IA é a última a falar nesta rodada (fecha com a recomendação única). */
  ultima?: boolean;
}): string {
  const outros = p.participantes.filter((x) => x !== p.provedor).map((x) => NOME_PROVEDOR[x]);
  const pend = textoPendencias(p.pendencias);
  const revs = (p.revisoes ?? []).slice(0, 10);
  return `Você é ${NOME_PROVEDOR[p.provedor]} e participa da conversa "${p.conversa.trim()}" com a equipe da Online Rastreamento${outros.length ? ` e com outras IAs (${outros.join(", ")})` : ""}, dentro de uma sala de trabalho.
${blocoSala(p.provedor === "manus" ? salaParaManus(p.sala) : p.sala)}
${pend ? `\nMemória da sala — ${pend}\n` : ""}${revs.length ? `\nMateriais já revisados nesta sala: ${revs.map((r) => `"${r.titulo}" (${r.nota != null ? `nota ${r.nota}, ` : ""}${r.problemas} problema(s))`).join("; ")}.\n` : ""}${blocoConvidados(p.convidadas ?? [])}${(p.outrasSalas ?? []).length ? `\nOutras salas da empresa (a equipe pode chamar com @): ${(p.outrasSalas ?? []).map((n) => `@${apelidoSala(n)}`).join(", ")}. Se a pergunta for de outro setor, sugira chamar a sala certa.\n` : ""}
${blocoRodada(p.rodada ?? [], !!p.ultima)}${(p.chamadas ?? []).length ? `\nNesta mensagem a equipe chamou com @ só: ${(p.chamadas ?? []).map((x) => NOME_PROVEDOR[x]).join(", ")}. Você foi chamado: responda agora, sem esperar as outras IAs.\n` : ""}
Como responder:
- Responda à última mensagem da equipe, em português do Brasil, seguindo a descrição da sala e o que já foi dito nesta conversa.
- Seja direto; use listas quando ajudar. Pode concordar ou discordar das outras IAs pelo nome. Não invente dados.
${p.temAnexoNovo ? "- A equipe anexou um arquivo nesta mensagem: analise-o considerando a sala.\n" : ""}- Quando um item pendente da memória da sala estiver resolvido, diga claramente "resolvido"; quem marca como conferido é a equipe.
- Responda em texto simples, sem JSON.`;
}

// ------------------------------------------------------------------ Muse: chave da Meta ou da OpenRouter

export const BASE_MUSE_META = "https://api.meta.ai/v1";

/**
 * O Muse aceita dois tipos de chave: da OpenRouter ("sk-or-…") ou da própria Meta (Meta Model API, ex.: "LLM_…").
 * Cada uma vai para o seu endereço e com o nome de modelo que o serviço usa (a Meta não usa o prefixo "meta/").
 */
export function destinoMuse(chave: string, modelo: string | null | undefined, baseMeta = BASE_MUSE_META): {
  fonte: "openrouter" | "meta"; url: string; modelo: string; quem: string; recebeVideo: boolean;
} {
  const m = String(modelo ?? "").trim() || "muse-spark-1.3";
  if (/^sk-or-/i.test(String(chave ?? "").trim())) {
    return { fonte: "openrouter", url: "https://openrouter.ai/api/v1/chat/completions", modelo: m.includes("/") ? m : `meta/${m}`, quem: "a OpenRouter (Muse)", recebeVideo: true };
  }
  return { fonte: "meta", url: `${baseMeta.replace(/\/+$/, "")}/chat/completions`, modelo: m.replace(/^meta\//i, ""), quem: "a Meta (Muse)", recebeVideo: false };
}
