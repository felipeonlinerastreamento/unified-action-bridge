// Signatários de contratos no Autentique: quem é da empresa (CONTRATADA), quem é do cliente,
// quem já assinou e quem falta. Usado na sincronização e na tela de detalhe.

export type SignatarioAutentique = {
  public_id: string;
  nome: string | null;
  email: string | null;
  papel: "contratante" | "contratada" | "outro";
  acao: string;                 // SIGN, APPROVE, SIGN_AS_A_WITNESS…
  visualizado_em: string | null;
  assinado_em: string | null;
  recusado_em: string | null;
  motivo_recusa: string | null;
};

export const DOMINIOS_EMPRESA = ["onlinerastreamento.com.br", "seuinstalador.com.br"];

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase();

/** É gente da empresa? E-mail da conta, domínio da empresa ou mesmo nome de quem assina pela empresa. */
export function ehDaEmpresa(s: { nome?: string | null; email?: string | null }, emailConta: string, nomesEmpresa: string[] = []): boolean {
  const email = norm(s.email);
  if (email && (email === norm(emailConta) || DOMINIOS_EMPRESA.some((d) => email.endsWith(`@${d}`)))) return true;
  const nome = norm(s.nome);
  return !!nome && nomesEmpresa.map(norm).includes(nome);
}

/** Converte as assinaturas do Autentique e marca o papel de cada um (cliente = quem não é da empresa). */
export function signatariosDoDocumento(sigs: any[], emailConta: string, papeisSalvos: { public_id: string; papel: string }[] = []): SignatarioAutentique[] {
  const quando = (e: any) => (e?.created_at ? new Date(e.created_at).toISOString() : null);
  const base = (sigs || []).map((s) => ({
    public_id: String(s.public_id),
    nome: s.user?.name || s.name || null,
    email: s.user?.email || s.email || null,
    acao: String(s.action?.name ?? "SIGN"),
    visualizado_em: quando(s.viewed),
    assinado_em: quando(s.signed),
    recusado_em: quando(s.rejected),
    motivo_recusa: s.rejected?.reason ?? null,
  }));
  const contratadaSalva = papeisSalvos.filter((p) => p.papel === "contratada").map((p) => p.public_id);
  const nomesEmpresa = base.filter((b) => contratadaSalva.includes(b.public_id) || ehDaEmpresa(b, emailConta)).map((b) => b.nome || "");
  return base.map((b) => {
    const empresa = contratadaSalva.includes(b.public_id) || ehDaEmpresa(b, emailConta, nomesEmpresa);
    return { ...b, papel: empresa ? "contratada" : b.acao === "SIGN" ? "contratante" : "outro" };
  });
}

/** Precisa assinar? (quem só aprova ou é testemunha não segura o contrato.) */
const assina = (s: SignatarioAutentique) => s.acao === "SIGN" || s.acao === "SIGN_AS_A_WITNESS";

/**
 * Situação do documento: recusado → cancelado; todos que assinam já assinaram → assinado;
 * senão enviado. Também diz quem falta.
 */
export function situacaoDosSignatarios(lista: SignatarioAutentique[]) {
  const recusa = lista.find((s) => s.recusado_em);
  const obrigatorios = lista.filter(assina);
  const pendentes = obrigatorios.filter((s) => !s.assinado_em);
  const clientes = lista.filter((s) => s.papel === "contratante");
  const clientesAssinados = clientes.filter((s) => s.assinado_em);
  const ultimaDoCliente = clientesAssinados.map((s) => s.assinado_em!).sort().at(-1) ?? null;
  const status = recusa ? "cancelado" : obrigatorios.length > 0 && pendentes.length === 0 ? "assinado" : "enviado";
  return {
    status,
    pendentes,
    recusa: recusa ?? null,
    clientes,
    assinaturaCliente: clientesAssinados.length
      ? { nome: clientesAssinados.map((s) => s.nome).filter(Boolean).join(", "), em: ultimaDoCliente }
      : null,
  };
}

/** Nome para a coluna Cliente de um contrato importado sem cliente: os signatários do cliente. */
export function clienteDosSignatarios(lista: SignatarioAutentique[] | null | undefined): string {
  return (lista || []).filter((s) => s.papel === "contratante").map((s) => s.nome).filter(Boolean).join(", ");
}
