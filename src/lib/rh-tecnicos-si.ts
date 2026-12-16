/**
 * RH × técnicos do Seu Instalador (migração 0154): os técnicos cadastrados no Seu Instalador
 * (API /technicians) ganham ficha no RH, ligada por `rh_colaboradores.si_tecnico_id`.
 * Ficha já existente com o mesmo nome (sem ligação) é ligada, não duplicada. O nome segue o
 * Seu Instalador; telefone/e-mail/CPF só preenchem campos vazios. Técnico que sai do Seu
 * Instalador não é apagado nem desligado no RH (isso é decisão do RH).
 * Puro para ficar testável.
 */
import { semAcento } from "@/lib/estoque-conector";

export type TecnicoSi = { id: string; nome: string; telefone: string | null; email: string | null; cpf: string | null };

export const CARGO_TECNICO_SI = "Técnico instalador (Seu Instalador)";

const txt = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Lê a resposta da API (lista direta ou dentro de data/items/results/technicians). Ignora inativos. */
export function lerTecnicosSi(r: any): TecnicoSi[] {
  const lista: any[] = Array.isArray(r) ? r : (["data", "items", "results", "technicians"].map((k) => r?.[k]).find(Array.isArray) ?? []);
  const out = new Map<string, TecnicoSi>();
  for (const t of lista) {
    const id = txt(t?.id ?? t?.technicianId ?? t?.uuid);
    const nome = txt(t?.name ?? t?.nome ?? t?.technicianName ?? t?.full_name);
    if (!id || !nome) continue;
    const inativo = t?.active === false || t?.ativo === false || t?.is_active === false || /inativ|desativ|deslig/i.test(txt(t?.status));
    if (inativo) continue;
    out.set(id, {
      id,
      nome,
      telefone: txt(t?.phone ?? t?.telefone ?? t?.whatsapp ?? t?.cellphone) || null,
      email: txt(t?.email) || null,
      cpf: txt(t?.cpf ?? t?.document ?? t?.documento) || null,
    });
  }
  return [...out.values()];
}

export type FichaRh = { id: string; nome: string; user_id?: string | null; si_tecnico_id?: string | null; telefone?: string | null; email?: string | null; cpf?: string | null; cargo?: string | null };

export type PlanoTecnicos = {
  criar: { si_tecnico_id: string; nome: string; telefone: string | null; email: string | null; cpf: string | null; cargo: string; tipo_contrato: string; situacao: string }[];
  atualizar: { id: string; mudancas: Record<string, string> }[];
};

const chave = (s: string) => semAcento(s).replace(/\s+/g, " ").trim();

/** O que criar e o que atualizar no RH para os técnicos do Seu Instalador. */
export function planejarTecnicos(tecnicos: TecnicoSi[], fichas: FichaRh[]): PlanoTecnicos {
  const porSi = new Map(fichas.filter((f) => f.si_tecnico_id).map((f) => [f.si_tecnico_id!, f]));
  // Fichas sem ligação, por nome: só liga quando o nome é único dos dois lados.
  const porNome = new Map<string, FichaRh[]>();
  for (const f of fichas) if (!f.si_tecnico_id) porNome.set(chave(f.nome), [...(porNome.get(chave(f.nome)) ?? []), f]);
  const nomesSi = new Map<string, number>();
  for (const t of tecnicos) nomesSi.set(chave(t.nome), (nomesSi.get(chave(t.nome)) ?? 0) + 1);

  const plano: PlanoTecnicos = { criar: [], atualizar: [] };
  const usadas = new Set<string>();
  for (const t of tecnicos) {
    let f = porSi.get(t.id);
    const mud: Record<string, string> = {};
    if (!f) {
      const mesmos = (porNome.get(chave(t.nome)) ?? []).filter((x) => !usadas.has(x.id));
      if (mesmos.length === 1 && nomesSi.get(chave(t.nome)) === 1) {
        f = mesmos[0];
        mud.si_tecnico_id = t.id;
      }
    }
    if (!f) {
      plano.criar.push({ si_tecnico_id: t.id, nome: t.nome, telefone: t.telefone, email: t.email, cpf: t.cpf, cargo: CARGO_TECNICO_SI, tipo_contrato: "outro", situacao: "ativo" });
      continue;
    }
    usadas.add(f.id);
    // Usuário do sistema mantém o nome do sistema; os demais seguem o Seu Instalador.
    if (!f.user_id && t.nome !== f.nome) mud.nome = t.nome;
    if (t.telefone && !txt(f.telefone)) mud.telefone = t.telefone;
    if (t.email && !txt(f.email)) mud.email = t.email;
    if (t.cpf && !txt(f.cpf)) mud.cpf = t.cpf;
    if (!txt(f.cargo)) mud.cargo = CARGO_TECNICO_SI;
    if (Object.keys(mud).length) plano.atualizar.push({ id: f.id, mudancas: mud });
  }
  return plano;
}
