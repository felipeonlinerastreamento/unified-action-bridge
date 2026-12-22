/**
 * Contratos × Contatos › Empresas (22/12/2026): o editor e a geração em massa puxam o cliente do cadastro
 * de Empresas (nome, CPF/CNPJ, contatos) em vez de digitar. Puro para ficar testável.
 */
import { soDigitos } from "@/lib/contratos";

export type EmpresaContrato = {
  id: string; name: string; cnpj: string | null; phone?: string | null; emails?: string[] | null;
  contacts?: unknown; is_active?: boolean | null;
};

export type ContatoContrato = { chave: string; nome: string; telefone: string; email: string; cargo: string; principal: boolean };

/** Contatos da empresa com WhatsApp ou e-mail; sem nenhum, usa o telefone/e-mail da própria empresa. */
export function contatosDaEmpresa(e: EmpresaContrato): ContatoContrato[] {
  const lista = Array.isArray(e.contacts) ? (e.contacts as any[]) : [];
  const out: ContatoContrato[] = [];
  lista.forEach((c, i) => {
    const telefone = soDigitos(c?.phone ?? "");
    const email = String(c?.email ?? "").trim();
    if (!telefone && !email.includes("@")) return;
    out.push({ chave: `c${i}`, nome: String(c?.name ?? "").trim() || e.name, telefone, email: email.includes("@") ? email : "", cargo: String(c?.role ?? "").trim(), principal: !!c?.is_prime });
  });
  if (!out.length) {
    const telefone = soDigitos(e.phone ?? "");
    const email = (e.emails ?? []).find((x) => String(x).includes("@")) ?? "";
    if (telefone || email) out.push({ chave: "empresa", nome: e.name, telefone, email, cargo: "Contato da empresa", principal: true });
  }
  return out;
}

/** Contato escolhido de saída: o principal; senão o primeiro com WhatsApp; senão o primeiro. */
export function contatoPadrao(lista: ContatoContrato[]): ContatoContrato | null {
  return lista.find((c) => c.principal) ?? lista.find((c) => c.telefone) ?? lista[0] ?? null;
}

/** PF pelo CPF (11 dígitos), PJ pelo CNPJ (14); null se o documento não serve para contrato. */
export function tipoPessoaDoDocumento(doc: string | null | undefined): "PF" | "PJ" | null {
  const d = soDigitos(doc);
  return d.length === 11 ? "PF" : d.length === 14 ? "PJ" : null;
}

/** Busca por nome ou CPF/CNPJ (sem acento, sem pontuação). */
export function empresaCombina(e: EmpresaContrato, busca: string): boolean {
  const t = busca.trim();
  if (!t) return true;
  const semAcento = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const dig = soDigitos(t);
  if (dig.length >= 3 && soDigitos(e.cnpj).includes(dig)) return true;
  return semAcento(e.name).includes(semAcento(t));
}
