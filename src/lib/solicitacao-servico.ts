// Solicitação de serviço técnico registrada pela conversa (menu Ações): checklist interno por tipo.
// O checklist fica só para a equipe (chamado, sussurro e solicitação ao Seu Instalador); o cliente
// recebe apenas o termo de aceite.

export type TipoSolicitacao = "instalacao" | "manutencao" | "retirada";

export const NOMES_SOLICITACAO: Record<TipoSolicitacao, string> = {
  instalacao: "Instalação",
  manutencao: "Manutenção",
  retirada: "Retirada",
};

/** Procedimentos remotos que a manutenção exige antes da visita. */
export const PROCEDIMENTOS_MANUTENCAO = ["Conferir consumo do chip", "Reset do chip", "Reconfigurar equipamento"] as const;

export type SituacaoProcedimento = "feito" | "nao_foi_possivel" | "";
export type Procedimento = { item: string; situacao: SituacaoProcedimento; motivo?: string };

export type DadosSolicitacao = {
  endereco: string;
  contatoNome: string;
  contatoTelefone: string;
  placa: string;
  /** Manutenção e retirada: equipamento instalado na placa (vem do GSystem/estoque). */
  equipamentoId?: string;
  localOcultacao?: string;
  procedimentos?: Procedimento[];
};

/** Tipo de serviço de um termo cadastrado: o padrão dele ou, sem padrão, pelo nome (Instalação Externas → instalação). */
export function tipoDoTermo(t: { key: string; label?: string | null; default_service_type?: string | null }): TipoSolicitacao | null {
  const d = String(t.default_service_type ?? "");
  if (d === "instalacao" || d === "manutencao" || d === "retirada") return d;
  const txt = `${t.key} ${t.label ?? ""}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/instala/.test(txt)) return "instalacao";
  if (/manuten/.test(txt)) return "manutencao";
  if (/retira/.test(txt)) return "retirada";
  return null;
}

export function precisaEquipamento(tipo: TipoSolicitacao): boolean {
  return tipo === "manutencao" || tipo === "retirada";
}

export function procedimentosIniciais(): Procedimento[] {
  return PROCEDIMENTOS_MANUTENCAO.map((item) => ({ item, situacao: "" as SituacaoProcedimento, motivo: "" }));
}

const digitos = (s: string | null | undefined) => String(s ?? "").replace(/\D/g, "");

/** Lista o que falta preencher; vazia = pode enviar. */
export function validarSolicitacao(tipo: TipoSolicitacao, d: DadosSolicitacao): string[] {
  const faltam: string[] = [];
  if (tipo === "manutencao") {
    const procs = d.procedimentos ?? [];
    for (const item of PROCEDIMENTOS_MANUTENCAO) {
      const p = procs.find((x) => x.item === item);
      if (!p || !p.situacao) faltam.push(`${item} (marque feito ou não foi possível)`);
      else if (p.situacao === "nao_foi_possivel" && String(p.motivo ?? "").trim().length < 3) faltam.push(`motivo de "${item}"`);
    }
  }
  if (String(d.endereco ?? "").trim().length < 8) faltam.push("endereço completo");
  if (String(d.contatoNome ?? "").trim().length < 2) faltam.push("nome do contato responsável");
  const tel = digitos(d.contatoTelefone);
  if (tel.length < 10 || tel.length > 13) faltam.push("telefone do contato responsável com DDD");
  if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(String(d.placa ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""))) faltam.push("placa válida");
  if (precisaEquipamento(tipo)) {
    if (!String(d.equipamentoId ?? "").trim()) faltam.push("ID do equipamento");
    if (String(d.localOcultacao ?? "").trim().length < 3) faltam.push("local de ocultação");
  }
  return faltam;
}

/** Texto do checklist para a observação do chamado, o sussurro e a solicitação ao Seu Instalador. */
export function textoChecklist(tipo: TipoSolicitacao, d: DadosSolicitacao): string {
  const linhas: string[] = [`Checklist de ${NOMES_SOLICITACAO[tipo]}`];
  if (tipo === "manutencao") {
    for (const p of d.procedimentos ?? []) {
      linhas.push(`• ${p.item}: ${p.situacao === "feito" ? "feito" : `não foi possível${p.motivo ? ` — ${String(p.motivo).trim()}` : ""}`}`);
    }
  }
  linhas.push(`• Endereço: ${String(d.endereco).trim()}`);
  linhas.push(`• Contato responsável: ${String(d.contatoNome).trim()} — ${String(d.contatoTelefone).trim()}`);
  linhas.push(`• Placa: ${String(d.placa).toUpperCase().replace(/[^A-Z0-9]/g, "")}`);
  if (precisaEquipamento(tipo)) {
    const ids = String(d.equipamentoId ?? "").trim();
    linhas.push(`• ${ids.includes(",") ? "IDs dos equipamentos" : "ID do equipamento"}: ${ids}`);
    linhas.push(`• Local de ocultação: ${String(d.localOcultacao ?? "").trim()}`);
  }
  return linhas.join("\n");
}
