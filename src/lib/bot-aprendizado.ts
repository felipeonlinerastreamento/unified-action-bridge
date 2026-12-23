// Aprendizado do robô com as conversas reais: a IA separa "pergunta do cliente → resposta do operador"
// que deram certo, agrupa por intenção e escreve versões humanizadas e diretas para a gestão aprovar.

export const PACOTES = [
  { id: "primeiras", nome: "Primeiras interações", descricao: "Saudação, identificar o cliente e o assunto, direcionar.", setor: "Atendimento" },
  { id: "rastreamento", nome: "Rastreamento e app", descricao: "Localização, app, senha, relatório de posições, bloqueio.", setor: "Atendimento" },
  { id: "agendamento", nome: "Agendamento", descricao: "Instalação, manutenção, retirada, visita técnica.", setor: "Agendamento" },
  { id: "financeiro", nome: "Financeiro", descricao: "Boleto, 2ª via, pagamento, vencimento.", setor: "Financeiro" },
  { id: "comercial", nome: "Comercial", descricao: "Planos, preços, novos veículos, contratação.", setor: "Comercial" },
  { id: "suporte", nome: "Suporte técnico", descricao: "Equipamento sem comunicação, falhas, troca de chip.", setor: "Atendimento" },
  { id: "outros", nome: "Outros", descricao: "Assuntos que não se encaixam nos pacotes acima.", setor: null },
] as const;
export type PacoteId = (typeof PACOTES)[number]["id"];

export function nomePacote(id: string): string {
  return PACOTES.find((p) => p.id === id)?.nome ?? id;
}

/** Chave da intenção para juntar ocorrências parecidas ("Localização do veículo" = "localizacao do veiculo"). */
export function chaveIntencao(nome: string): string {
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\b(o|a|os|as|do|da|dos|das|de|e|um|uma)\b/g, " ")
    .replace(/\s+/g, " ").trim();
}

/** Empresa dona de uma resposta aprendida: a do canal da conversa (vazio = Online). Cada empresa usa só as dela (23/12). */
export const EMPRESA_PADRAO = "Online";
export function nomeDaEmpresa(empresaDoCanal: unknown): string {
  return String(empresaDoCanal ?? "").trim() || EMPRESA_PADRAO;
}

/** Conversa interna (técnico, fornecedor, equipe, teste de instalação): o aprendizado não lê. */
export function conversaInterna(chat: { phone?: string | null; teste_instalacao_ativo?: boolean | null }, internos: Map<string, string>): string | null {
  if (chat.teste_instalacao_ativo) return "teste de instalação";
  const d = String(chat.phone ?? "").replace(/\D/g, "");
  const fim = d.length >= 8 ? d.slice(-8) : null;
  return (fim && internos.get(fim)) || null;
}

export function promptAprendizado(intencoesExistentes: { pacote: string; intencao: string }[], padraoEscrita?: string | null): string {
  const pacotes = PACOTES.map((p) => `- "${p.id}": ${p.nome} — ${p.descricao}`).join("\n");
  const existentes = intencoesExistentes.slice(0, 120).map((i) => `- [${i.pacote}] ${i.intencao}`).join("\n");
  return `Você analisa conversas de WhatsApp de uma empresa de rastreamento veicular (Brasil) para ensinar um robô de atendimento.
Encontre os momentos em que o CLIENTE fez um pedido ou pergunta e o OPERADOR (humano) respondeu de forma que resolveu ou encaminhou bem.
Ignore mensagens do "Robô", conversas sem resolução clara, e qualquer coisa que dependa de decisão humana caso a caso (negociação, exceção, reclamação grave).
Ignore também trechos internos: quando quem fala com a equipe é técnico, instalador ou alguém da própria equipe (teste de instalação, escala, termo a assinar, rota do dia, "pode testar?", "está comunicando?"). Só aprenda com clientes e parceiros que contratam o serviço.

Pacotes:
${pacotes}

Intenções já conhecidas (REUSE exatamente o mesmo nome quando for o mesmo assunto):
${existentes || "(nenhuma ainda)"}

Para cada par útil, devolva:
- pacote: um dos ids acima
- intencao: nome curto e genérico do assunto (3 a 6 palavras), sem dados do cliente
- pergunta_cliente: a frase do cliente, como ele escreveu (sem nome, placa, CPF ou telefone)
- resposta_operador: a resposta do operador, resumida
- respostas_sugeridas: 2 ou 3 versões para o robô, HUMANIZADAS e DIRETAS, seguindo o PADRÃO DE ESCRITA abaixo (sem prometer o que depende de humano). Use {{contactName}} para o nome do cliente quando fizer sentido. Não use dados específicos da conversa.
- palavras_chave: 3 a 6 palavras ou expressões que o cliente usa para esse assunto
- produto_relacionado: se a conversa indicar oportunidade de oferecer outro produto/serviço, cite qual; senão null

PADRÃO DE ESCRITA:
${padraoOuPadrao(padraoEscrita)}

Responda SOMENTE com JSON: {"pares": [ ... ]}. Se não houver par útil, {"pares": []}. No máximo 5 pares.`;
}

export type ParAprendido = {
  pacote: string;
  intencao: string;
  pergunta_cliente: string;
  resposta_operador: string;
  respostas_sugeridas: string[];
  palavras_chave: string[];
  produto_relacionado: string | null;
};

const MASCARAS: [RegExp, string][] = [
  [/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, "[CPF]"],
  [/(?:\(\d{2}\)|\b\d{2})\s?9?\d{4}-?\d{4}\b/g, "[telefone]"],
  [/\b[A-Z]{3}-?\d[A-Z0-9]\d{2}\b/gi, "[placa]"],
  [/\b[\w.+-]+@[\w-]+\.[\w.]+\b/g, "[e-mail]"],
];
/** Tira dados pessoais que a IA possa ter deixado passar. */
export function mascarar(t: string): string {
  return MASCARAS.reduce((s, [re, sub]) => s.replace(re, sub), t);
}

export function lerPares(texto: string): ParAprendido[] {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) return [];
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return []; }
  const ids = new Set<string>(PACOTES.map((p) => p.id));
  return (Array.isArray(j?.pares) ? j.pares : []).slice(0, 5).map((p: any) => ({
    pacote: ids.has(String(p?.pacote)) ? String(p.pacote) : "outros",
    intencao: String(p?.intencao ?? "").trim().slice(0, 80),
    pergunta_cliente: mascarar(String(p?.pergunta_cliente ?? "").trim()).slice(0, 300),
    resposta_operador: mascarar(String(p?.resposta_operador ?? "").trim()).slice(0, 800),
    respostas_sugeridas: (Array.isArray(p?.respostas_sugeridas) ? p.respostas_sugeridas : [])
      .map((r: any) => mascarar(String(r ?? "").trim()).slice(0, 700)).filter(Boolean).slice(0, 3),
    palavras_chave: (Array.isArray(p?.palavras_chave) ? p.palavras_chave : [])
      .map((k: any) => String(k ?? "").trim().toLowerCase().slice(0, 40)).filter(Boolean).slice(0, 8),
    produto_relacionado: p?.produto_relacionado ? String(p.produto_relacionado).slice(0, 120) : null,
  })).filter((p: ParAprendido) => p.intencao && p.pergunta_cliente && p.respostas_sugeridas.length);
}

/** Junta um par novo a uma sugestão existente (mais exemplos, mais palavras-chave, contagem). */
export function juntarSugestao(
  atual: { exemplos_cliente: string[]; palavras_chave: string[]; ocorrencias: number; respostas: string[]; resposta_operador: string | null },
  par: ParAprendido,
) {
  const exemplos = [...new Set([...atual.exemplos_cliente, par.pergunta_cliente])].slice(-10);
  const palavras = [...new Set([...atual.palavras_chave, ...par.palavras_chave])].slice(0, 15);
  return {
    exemplos_cliente: exemplos,
    palavras_chave: palavras,
    ocorrencias: atual.ocorrencias + 1,
    // Mantém as versões já escritas; completa até 3 com as novas.
    respostas: [...atual.respostas, ...par.respostas_sugeridas.filter((r) => !atual.respostas.includes(r))].slice(0, 3),
    resposta_operador: atual.resposta_operador || par.resposta_operador,
  };
}

/** Respostas com várias versões separadas por uma linha "---": o robô sorteia uma (fica mais humano). */
export const SEPARADOR_VARIACOES = "\n---\n";
export function escolherVariacao(texto: string, sorteio: () => number = Math.random): string {
  const partes = String(texto || "").split(/\n\s*---\s*\n/).map((s) => s.trim()).filter(Boolean);
  if (partes.length <= 1) return String(texto || "");
  return partes[Math.floor(sorteio() * partes.length) % partes.length];
}

/**
 * Assina a resposta do robô como o responsável da conversa, igual ao operador:
 * "_*Felipe*_\n<texto>". Sem responsável ativo, vai sem assinatura.
 */
export function assinarComoResponsavel(texto: string, nomeResponsavel: string | null | undefined): string {
  const primeiro = String(nomeResponsavel ?? "").trim().split(/\s+/)[0] ?? "";
  if (!primeiro || !texto.trim()) return texto;
  const esc = primeiro.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp(`^(_\\*${esc}\\*_\\n|\\*${esc}:\\*\\s+|${esc}:\\s+)`, "i").test(texto)) return texto;
  return `_*${primeiro}*_\n${texto}`;
}



/** Padrão de escrita usado quando a gestão ainda não personalizou (igual ao da migração 0108). */
export const PADRAO_ESCRITA_PADRAO = 'Escreva como um atendente da Online Rastreamento no WhatsApp:\n- Frases curtas e diretas, no máximo 2 ou 3 linhas.\n- Comece pelo ponto: "Claro,", "Certo,", "Pode deixar,". Nada de "Olá! Tudo bem?" no meio da conversa.\n- Para pedir o que falta, peça confirmação: "Me confirme por favor, ...".\n- Diga só o necessário: "período" basta, não explique "data inicial e final".\n- Evite palavras de formulário: "desejado", "solicitação", "prezado", "informamos", "segue", "estou à disposição".\n- Sem emojis e sem pontos de exclamação seguidos.\n- Quebre a linha depois da primeira palavra quando ela for só uma confirmação ("Claro,").\n\nExemplo:\nEvitar: Claro! Para gerar o relatório de posições, me informe a placa e o período desejado (data inicial e final).\nSeguir: Claro,\nMe confirme por favor, placa e período que precisa.';

export function padraoOuPadrao(p?: string | null): string {
  return (p ?? "").trim() || PADRAO_ESCRITA_PADRAO;
}

export type TextoParaReescrever = { id: string; campo: "reply_text" | "reply_text_complete" | "fallback_text"; assunto: string; texto: string };

/** Instrução para a IA reescrever as respostas atuais no padrão da equipe. */
export function promptReescrita(padraoEscrita?: string | null): string {
  return `Você reescreve respostas de um robô de atendimento de WhatsApp de uma empresa de rastreamento veicular (Brasil).
Siga À RISCA o padrão de escrita da equipe:

${padraoOuPadrao(padraoEscrita)}

Regras:
- Mantenha o mesmo sentido e os mesmos pedidos de dados (placa, período, endereço...). Não invente informação nem promessa.
- Mantenha exatamente as variáveis entre chaves duplas, como {{contactName}} e {{operatorName}}.
- Quando o texto tiver várias versões separadas por uma linha "---", reescreva cada uma e mantenha o separador.
- Se o texto já estiver no padrão, devolva igual.

Recebe JSON {"itens":[{"n":1,"assunto":"...","texto":"..."}]}.
Responda SOMENTE JSON {"itens":[{"n":1,"texto":"..."}]}, um para cada item recebido.`;
}

/** Lê a resposta da IA e junta com os textos originais; descarta o que não mudou ou perdeu variáveis. */
export function lerReescrita(texto: string, originais: TextoParaReescrever[]): (TextoParaReescrever & { novo: string })[] {
  const m = texto.match(/\{[\s\S]*\}/);
  if (!m) return [];
  let j: any;
  try { j = JSON.parse(m[0]); } catch { return []; }
  const vars = (t: string) => (t.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map((v) => v.replace(/\s/g, "")).sort().join("|");
  const saida: (TextoParaReescrever & { novo: string })[] = [];
  for (const it of Array.isArray(j?.itens) ? j.itens : []) {
    const orig = originais[Number(it?.n) - 1];
    const novo = String(it?.texto ?? "").trim().slice(0, 1500);
    if (!orig || !novo || novo === orig.texto.trim()) continue;
    if (vars(novo) !== vars(orig.texto)) continue;
    saida.push({ ...orig, novo });
  }
  return saida;
}
