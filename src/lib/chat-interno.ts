// Regras puras do chat interno (menu Comunicação interna › Chat, tabelas operator_chats*)
// usadas pelas ferramentas do conector do Claude. Sem acesso a banco, para poder testar.

export type Pessoa = { user_id: string; name: string };
export type ConversaInterna = {
  id: string;
  subject?: string | null;
  created_by: string;
  created_by_name?: string | null;
  recipient_user_id: string;
  is_group?: boolean | null;
  closed_at?: string | null;
  last_message_at?: string | null;
};
export type MensagemInterna = {
  id?: string;
  chat_id: string;
  sender_user_id: string;
  sender_name?: string | null;
  body: string;
  read_at?: string | null;
  created_at: string;
};

export const LIMITE_MENSAGEM = 2000;

export function semAcento(s: unknown): string {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Distância de edição simples (nomes curtos). */
export function distancia(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/**
 * Acha a pessoa pelo nome falado/digitado. Exato ou por começo das palavras escolhe quando há só um.
 * Nome parecido (o áudio pode transcrever "Derek" para "Derick") só vem como candidato com `parecido`,
 * para o usuário confirmar antes do envio.
 */
export function acharPessoa(
  falado: string,
  pessoas: Pessoa[],
): { pessoa: Pessoa | null; candidatos: Pessoa[]; parecido: boolean } {
  const alvo = semAcento(falado);
  const lista = pessoas.filter((p) => p.user_id && String(p.name ?? "").trim());
  if (!alvo) return { pessoa: null, candidatos: [], parecido: false };

  const exato = lista.filter((p) => semAcento(p.name) === alvo);
  if (exato.length === 1) return { pessoa: exato[0], candidatos: exato, parecido: false };
  if (exato.length > 1) return { pessoa: null, candidatos: exato.slice(0, 8), parecido: false };

  const palavras = alvo.split(" ");
  const contem = lista.filter((p) => {
    const ps = semAcento(p.name).split(" ");
    return palavras.every((w) => ps.some((x) => x.startsWith(w)));
  });
  if (contem.length === 1) return { pessoa: contem[0], candidatos: contem, parecido: false };
  if (contem.length > 1) return { pessoa: null, candidatos: contem.slice(0, 8), parecido: false };

  // Parecidos: cada palavra falada perto de alguma palavra do nome (até 2 letras de diferença; 1 em nomes curtos).
  const tolerancia = (w: string) => (w.length <= 4 ? 1 : 2);
  const parecidos = lista.filter((p) => {
    const ps = semAcento(p.name).split(" ");
    return palavras.every((w) => ps.some((x) => distancia(w, x) <= tolerancia(w)));
  });
  return { pessoa: null, candidatos: parecidos.slice(0, 8), parecido: parecidos.length > 0 };
}

/** Texto pronto para gravar, ou o motivo de não gravar. */
export function conferirMensagem(texto: unknown): { texto: string } | { erro: string } {
  const t = String(texto ?? "").replace(/\r\n/g, "\n").trim();
  if (!t) return { erro: "A mensagem está vazia." };
  if (t.length > LIMITE_MENSAGEM) return { erro: `A mensagem passa de ${LIMITE_MENSAGEM} caracteres.` };
  return { texto: t };
}

/** O usuário faz parte da conversa (direta ou em grupo)? Admin vendo a conversa dos outros não conta. */
export function participa(conversa: ConversaInterna, participantes: string[], userId: string): boolean {
  if (!userId) return false;
  if (conversa.created_by === userId || conversa.recipient_user_id === userId) return true;
  return participantes.includes(userId);
}

/** Na conversa direta, quem é o outro lado. Em grupo, null. */
export function outroLado(conversa: ConversaInterna, userId: string): string | null {
  if (conversa.is_group) return null;
  return conversa.created_by === userId ? conversa.recipient_user_id : conversa.created_by;
}

/** A conversa direta mais recente entre as duas pessoas (a tela mantém um histórico só por par). */
export function conversaDiretaEntre(conversas: ConversaInterna[], a: string, b: string): ConversaInterna | null {
  const doPar = conversas.filter(
    (c) =>
      !c.is_group &&
      ((c.created_by === a && c.recipient_user_id === b) || (c.created_by === b && c.recipient_user_id === a)),
  );
  doPar.sort((x, y) => String(y.last_message_at ?? "").localeCompare(String(x.last_message_at ?? "")));
  return doPar[0] ?? null;
}

export type ResumoConversa = {
  chat_id: string;
  tipo: "direta" | "grupo";
  com: string;
  assunto: string | null;
  encerrada: boolean;
  ultima_mensagem_em: string | null;
  ultima_mensagem: string | null;
  ultima_mensagem_de: string | null;
  nao_lidas_por_mim: number;
};

/** Lista das conversas do usuário com a última mensagem e quantas ele ainda não leu. */
export function resumirConversas(
  conversas: ConversaInterna[],
  mensagens: MensagemInterna[],
  userId: string,
  nomes: Record<string, string>,
  participantesPorConversa: Record<string, string[]> = {},
): ResumoConversa[] {
  const porConversa = new Map<string, MensagemInterna[]>();
  for (const m of mensagens) {
    const l = porConversa.get(m.chat_id) ?? [];
    l.push(m);
    porConversa.set(m.chat_id, l);
  }
  return conversas
    .map((c) => {
      const ms = (porConversa.get(c.id) ?? []).slice().sort((a, b) => a.created_at.localeCompare(b.created_at));
      const ultima = ms[ms.length - 1] ?? null;
      const outro = outroLado(c, userId);
      const com = c.is_group
        ? (participantesPorConversa[c.id] ?? [])
            .filter((u) => u !== userId)
            .map((u) => nomes[u] ?? "?")
            .join(", ") || "Grupo"
        : (outro && (nomes[outro] ?? (outro === c.created_by ? c.created_by_name : null))) || "?";
      return {
        chat_id: c.id,
        tipo: c.is_group ? ("grupo" as const) : ("direta" as const),
        com,
        assunto: c.subject ?? null,
        encerrada: !!c.closed_at,
        ultima_mensagem_em: ultima?.created_at ?? c.last_message_at ?? null,
        ultima_mensagem: ultima ? resumoTexto(ultima.body) : null,
        ultima_mensagem_de: ultima ? (ultima.sender_user_id === userId ? "eu" : ultima.sender_name ?? nomes[ultima.sender_user_id] ?? "?") : null,
        nao_lidas_por_mim: ms.filter((m) => !m.read_at && m.sender_user_id !== userId).length,
      };
    })
    .sort((a, b) => String(b.ultima_mensagem_em ?? "").localeCompare(String(a.ultima_mensagem_em ?? "")));
}

export function resumoTexto(t: string, max = 160): string {
  const s = String(t ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Travar a tela do destinatário até ele responder (mesma regra do botão
 * "Bloquear tela do destinatário até a resposta" do painel do chat).
 * Conversa direta: quem manda vira o criador e o outro o destinatário, com
 * lock_until_reply/is_locked; o gatilho de nova mensagem destrava quando o
 * destinatário responde. Grupo: trava a participação de todos, menos quem manda.
 * A trava vai sempre DEPOIS da mensagem gravada, como na tela.
 */
export type PlanoTrava =
  | {
      tipo: "direta";
      atualizar: {
        created_by: string;
        created_by_name: string;
        recipient_user_id: string;
        lock_until_reply: true;
        is_locked: true;
      };
    }
  | { tipo: "grupo"; travarUsuarios: string[] };

export function planoTrava(
  conversa: ConversaInterna,
  remetenteId: string,
  remetenteNome: string,
  participantes: string[],
): PlanoTrava | { erro: string } {
  if (conversa.is_group) {
    const outros = [...new Set(participantes.filter((u) => u && u !== remetenteId))];
    if (!outros.length) return { erro: "O grupo não tem outros participantes para travar." };
    return { tipo: "grupo", travarUsuarios: outros };
  }
  const outro = outroLado(conversa, remetenteId);
  if (!outro || outro === remetenteId) return { erro: "Não achei o outro lado da conversa para travar." };
  return {
    tipo: "direta",
    atualizar: {
      created_by: remetenteId,
      created_by_name: remetenteNome,
      recipient_user_id: outro,
      lock_until_reply: true,
      is_locked: true,
    },
  };
}

/** Frase da conferência (etapa 1) que deixa claro que a mensagem vai travar a tela. */
export function avisoTrava(destino: string, emGrupo: boolean): string {
  return emGrupo
    ? `A tela de cada participante do ${destino} fica travada até ele responder nesta conversa.`
    : `A tela de ${destino} fica travada até ${destino} responder esta mensagem.`;
}
