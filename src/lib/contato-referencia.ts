// Finalização simples das conversas de outra empresa (ex.: Seu Instalador) na Central de Agendamento.
// O contato conta como "salvo" quando já tem a referência gravada; senão a finalização pede nome e referência.

export function contatoSalvo(chat: { contato_referencia?: string | null; phone?: string | null } | null | undefined): boolean {
  if (!chat) return false;
  if (ehGrupo(chat.phone)) return true;
  return !!String(chat.contato_referencia || "").trim();
}

export function ehGrupo(phone?: string | null): boolean {
  const p = String(phone || "");
  return /@g\.us$/.test(p) || /-\d*$/.test(p) && p.replace(/\D/g, "").length >= 15;
}

/** Nome mostrado na lista: "Nome | Referência" (mesmo padrão usado hoje, ex.: "Leandro | VMI"). */
export function nomeComReferencia(nome: string, referencia: string): string {
  const n = nome.trim().replace(/\s+/g, " ");
  const r = referencia.trim().replace(/\s+/g, " ");
  if (!r) return n;
  const semRef = n.split("|")[0].trim();
  return `${semRef} | ${r}`;
}

/** Nome sugerido no formulário: tira a referência antiga e não sugere telefone como nome. */
export function nomeSugerido(contactName?: string | null, phone?: string | null): string {
  const nome = String(contactName || "").split("|")[0].trim();
  const dig = nome.replace(/\D/g, "");
  if (!nome || (dig.length >= 8 && dig === String(phone || "").replace(/\D/g, "").slice(-dig.length))) return "";
  return nome;
}
