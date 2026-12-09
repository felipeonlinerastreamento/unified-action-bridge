// Páginas que abrem sem login (links enviados a clientes, redefinição de senha, integrações).
const PREFIXOS = ["/proposta/", "/termo-servico/", "/contrato/", "/redefinir-senha", "/.lovable", "/lovable", "/api/", "/hooks/", "/mcp", "/.well-known"];

export function rotaPublica(pathname: string): boolean {
  const p = pathname || "/";
  return p === "/" || PREFIXOS.some((x) => p.startsWith(x));
}

export const CHAVE_VOLTAR = "gestao.voltarPara";

/** Caminho interno seguro para voltar depois do login (sem trocar de site). */
export function destinoSeguro(v: string | null | undefined): string | null {
  const s = String(v ?? "");
  if (!s.startsWith("/") || s.startsWith("//") || rotaPublica(s.split(/[?#]/)[0])) return null;
  return s;
}
