// Regras para apagar mensagens da conversa (Central e chat flutuante).
//
// Dois jeitos:
// - "todos": pede ao WhatsApp para apagar para todos (some do celular do cliente)
//   e marca a mensagem como apagada aqui. O WhatsApp só aceita por um tempo
//   depois do envio; depois disso recusa.
// - "so_aqui": não mexe no WhatsApp, só marca como excluída no Gestão Online.
//   Só existe para mensagens do robô, para a equipe limpar respostas erradas
//   mesmo quando o WhatsApp já não deixa apagar para todos.
//
// Mensagens do robô não têm autor (sent_by_user_id vazio), então qualquer pessoa
// da equipe que vê a conversa pode apagá-las. As demais seguem a regra antiga:
// quem enviou ou admin.

export const TEXTO_APAGADA = "🚫 Mensagem apagada";
export const TEXTO_EXCLUIDA_SO_AQUI = "🚫 Mensagem do robô excluída aqui (o cliente ainda pode ver no WhatsApp)";

export type ModoApagar = "todos" | "so_aqui";

export type MensagemParaApagar = {
  from_me: boolean;
  is_whisper?: boolean | null;
  is_bot_message?: boolean | null;
  sent_by_user_id?: string | null;
  zapi_message_id?: string | null;
  text?: string | null;
};

export function estaApagada(text: string | null | undefined): boolean {
  return text === TEXTO_APAGADA || text === TEXTO_EXCLUIDA_SO_AQUI;
}

/** Opções que a tela mostra no menu da mensagem (o servidor confere de novo). */
export function opcoesDeApagar(m: MensagemParaApagar): { todos: boolean; soAqui: boolean } {
  if (!m.from_me || m.is_whisper || estaApagada(m.text)) return { todos: false, soAqui: false };
  return { todos: !!m.zapi_message_id, soAqui: !!m.is_bot_message };
}

/** Motivo para recusar, ou null quando pode apagar. */
export function motivoParaNaoApagar(
  m: MensagemParaApagar,
  quem: { userId: string | null; isAdmin: boolean },
  modo: ModoApagar,
): string | null {
  if (estaApagada(m.text)) return "Esta mensagem já foi apagada";
  if (!m.from_me) return "Só é possível apagar mensagens enviadas por nós";
  if (m.is_whisper) return "Sussurros não são apagados por aqui";
  if (modo === "so_aqui" && !m.is_bot_message) return "Excluir só daqui vale apenas para mensagens do robô";
  if (modo === "todos" && !m.zapi_message_id) return "Não é possível excluir: mensagem ainda sem ID do WhatsApp";
  if (m.is_bot_message) return null;
  const autor = !!quem.userId && m.sent_by_user_id === quem.userId;
  if (!autor && !quem.isAdmin) return "Você só pode excluir mensagens enviadas por você";
  return null;
}

/** Texto amigável quando o WhatsApp recusa apagar para todos. */
export function erroAoApagarNoWhatsapp(erro: unknown, isBot: boolean): string {
  const detalhe = erro instanceof Error ? erro.message : String(erro ?? "");
  const base = "O WhatsApp não aceitou apagar para todos (ele só deixa por um tempo depois do envio).";
  const dica = isBot ? " Use \"Excluir só do Gestão Online\" para tirar a mensagem daqui." : "";
  return `${base}${dica}${detalhe ? ` Detalhe: ${detalhe}` : ""}`;
}
