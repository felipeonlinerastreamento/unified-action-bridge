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
  /** Tipo de serviço escolhido no Seu Instalador (lista sincronizada com o SI). */
  servicoSiId?: string;
  servicoSiNome?: string;
  /** Itens do padrão de serviços do cliente (Liberação de Equipamento) marcados para este serviço. */
  equipamentosPadrao?: string[];
  /** Outras placas do mesmo agendamento (a principal fica em `placa`). */
  placasExtras?: string[];
  /** Manutenção e retirada: equipamento instalado na placa (vem do GSystem/estoque). */
  equipamentoId?: string;
  /** Link de localização (Google Maps, WhatsApp etc.), opcional. */
  localizacao?: string;
  localOcultacao?: string;
  procedimentos?: Procedimento[];
  /** Manutenção: "Tentar recuperar" feito antes (reinício por SMS), para o técnico saber o que já foi tentado. */
  tentativaRecuperacao?: string;
  /** Itens que o Laboratório precisa liberar (catálogo Liberação de Equipamento): o chamado entra na fila do Laboratório. */
  itensLaboratorio?: { itemId: string | null; itemName: string; quantity: number }[];
  /** Retirada: data prevista de retorno do equipamento ao Laboratório (AAAA-MM-DD). */
  retornoPrevisto?: string;
  /** Data em que o Laboratório deve liberar os itens (AAAA-MM-DD); vira a data de liberação do chamado. */
  dataLiberacao?: string;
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
  const n = normalizarPlacas(d);
  if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(n.placa)) faltam.push("placa válida");
  const invalidas = (n.placasExtras ?? []).filter((p) => !/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(p));
  if (invalidas.length) faltam.push(`placa válida (${invalidas.join(", ")})`);
  if (temItensLaboratorio(tipo, d) && !/^\d{4}-\d{2}-\d{2}$/.test(String(d.dataLiberacao ?? ""))) faltam.push("data de liberação do Laboratório");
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
    if (String(d.tentativaRecuperacao ?? "").trim()) linhas.push(`• ${String(d.tentativaRecuperacao).trim()}`);
  }
  linhas.push(`• Endereço: ${String(d.endereco).trim()}`);
  linhas.push(`• Contato responsável: ${String(d.contatoNome).trim()} — ${String(d.contatoTelefone).trim()}`);
  const placas = todasPlacas(d);
  linhas.push(placas.length > 1 ? `• Placas (${placas.length}): ${placas.join(", ")}` : `• Placa: ${placas[0] ?? ""}`);
  if (String(d.localizacao ?? "").trim()) linhas.push(`• Localização: ${String(d.localizacao).trim()}`);
  if (String(d.servicoSiNome ?? "").trim()) linhas.push(`• Tipo de serviço (Seu Instalador): ${String(d.servicoSiNome).trim()}`);
  const padrao = (d.equipamentosPadrao ?? []).map((x) => String(x).trim()).filter(Boolean);
  if (padrao.length) linhas.push(`• Equipamentos (padrão do cliente):\n${padrao.map((x) => `   - ${x}`).join("\n")}`);
  if (precisaEquipamento(tipo)) {
    const ids = String(d.equipamentoId ?? "").trim();
    linhas.push(`• ${ids.includes(",") ? "IDs dos equipamentos" : "ID do equipamento"}: ${ids}`);
    linhas.push(`• Local de ocultação: ${String(d.localOcultacao ?? "").trim()}`);
  }
  const itens = (d.itensLaboratorio ?? []).filter((i) => String(i.itemName ?? "").trim() && i.quantity > 0);
  if (itens.length) linhas.push(`• Itens para o Laboratório: ${itens.map((i) => `${i.quantity}x ${String(i.itemName).trim()}`).join(", ")}`);
  if (itens.length && /^\d{4}-\d{2}-\d{2}$/.test(String(d.dataLiberacao ?? ""))) linhas.push(`• Data de liberação no Laboratório: ${String(d.dataLiberacao).split("-").reverse().join("/")}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(d.retornoPrevisto ?? ""))) linhas.push(`• Retorno previsto ao Laboratório: ${String(d.retornoPrevisto).split("-").reverse().join("/")}`);
  return linhas.join("\n");
}

/** Coordenadas num texto ou link de mapa (Google Maps, "lat,lng" solto). Null se não achar. */
export function coordenadasDoTexto(texto: string): { lat: number; lng: number } | null {
  const t = decodeURIComponent(String(texto ?? "").replace(/\+/g, " "));
  const padroes = [
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /(?:^|[^\d.])(-?\d{1,2}\.\d{3,}),\s*(-?\d{1,3}\.\d{3,})/,
  ];
  for (const r of padroes) {
    const m = r.exec(t);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
    }
  }
  return null;
}

/** Link curto de mapa que precisa ser aberto para achar as coordenadas (só hosts de mapa conhecidos). */
export function linkDeMapa(texto: string): string | null {
  const m = /https?:\/\/[^\s]+/i.exec(String(texto ?? ""));
  if (!m) return null;
  try {
    const u = new URL(m[0]);
    const host = u.hostname.toLowerCase();
    const ok = /(^|\.)goo\.gl$/.test(host) || /(^|\.)google\.[a-z.]+$/.test(host) || host === "maps.apple.com" || /(^|\.)waze\.com$/.test(host);
    return ok ? u.toString() : null;
  } catch {
    return null;
  }
}

export const linkGoogleMaps = (p: { lat: number; lng: number }) => `https://www.google.com/maps?q=${p.lat},${p.lng}`;


const limparPlaca = (p: unknown) => String(p ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Separa várias placas digitadas juntas ("ABC1D23; DEF4G56", também vírgula ou quebra de linha), limpas e sem repetir. */
export function separarPlacas(texto: unknown): string[] {
  return [...new Set(String(texto ?? "").split(/[;,\n]+/).map(limparPlaca).filter(Boolean))];
}

/** Placa principal = a primeira; as outras (do campo principal com ";" e das extras) vão para placasExtras. */
export function normalizarPlacas<T extends Pick<DadosSolicitacao, "placa" | "placasExtras">>(d: T): T {
  const todas = [...new Set([...separarPlacas(d.placa), ...(d.placasExtras ?? []).flatMap(separarPlacas)])];
  const [placa = "", ...extras] = todas;
  return { ...d, placa, placasExtras: extras.length ? extras : undefined };
}

/** Placa principal e as extras, limpas e sem repetir. */
export function todasPlacas(d: Pick<DadosSolicitacao, "placa" | "placasExtras">): string[] {
  const n = normalizarPlacas(d);
  return [n.placa, ...(n.placasExtras ?? [])].filter(Boolean);
}

/** O serviço passa pelo Laboratório com itens (aí a data de liberação é obrigatória). */
export function temItensLaboratorio(tipo: TipoSolicitacao, d: Pick<DadosSolicitacao, "itensLaboratorio">): boolean {
  return (tipo === "instalacao" || tipo === "manutencao") && (d.itensLaboratorio ?? []).some((i) => String(i.itemName ?? "").trim() && i.quantity > 0);
}
