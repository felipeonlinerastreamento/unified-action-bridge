// Central de Agendamento (pedido do Felipe, 04/12/2026): uma lista só com as conversas do
// WhatsApp da Online que estão no setor Agendamento e todas as conversas do WhatsApp do
// Seu Instalador (os dois números são canais Z-API do Gestão). Regras puras, testadas em
// central-agendamento.test.ts; o acesso ao banco fica em central-agendamento.functions.ts.

/** Empresa dona de cada canal Z-API (coluna channels.empresa, migração 0114). */
export const EMPRESAS_CANAL = ["online", "seu_instalador"] as const;
export type EmpresaCanal = (typeof EMPRESAS_CANAL)[number];

export const ROTULO_EMPRESA: Record<EmpresaCanal, string> = {
  online: "Online",
  seu_instalador: "Seu Instalador",
};

/** Slug do menu (sector_groups.allowed_menus) e endereço da tela. */
export const SLUG_CENTRAL_AGENDAMENTO = "central-agendamento";

/** Setor em que entram as conversas novas do número do Seu Instalador. */
export const SETOR_SEU_INSTALADOR = "Seu Instalador";

export function empresaDoCanal(valor: unknown): EmpresaCanal {
  return valor === "seu_instalador" ? "seu_instalador" : "online";
}

export function semAcento(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Setor "Agendamento" da Online (aceita variações como "Agendamentos" ou "AGENDAMENTO"). */
export function ehSetorAgendamento(setor: string | null | undefined): boolean {
  if (!setor) return false;
  return semAcento(setor).startsWith("agendamento");
}

/** A conversa entra na Central de Agendamento? */
export function entraNaCentral(empresa: EmpresaCanal, setor: string | null | undefined): boolean {
  return empresa === "seu_instalador" || ehSetorAgendamento(setor);
}

export type Situacao = "aguardando" | "em_atendimento" | "robo" | "finalizada";

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  aguardando: "Aguardando",
  em_atendimento: "Em atendimento",
  robo: "No robô",
  finalizada: "Finalizada",
};

export function situacaoDaConversa(status: string | null | undefined, responsavel: string | null | undefined): Situacao {
  if (status === "finalizado" || status === "aguardando_retorno") return "finalizada";
  if (status === "bot") return "robo";
  if (status === "em_atendimento" && responsavel) return "em_atendimento";
  return "aguardando";
}

/** Telefone só com dígitos, com e sem 55 e com e sem o 9º dígito (para achar a empresa). */
export function variantesTelefone(telefone: string | null | undefined): string[] {
  const digitos = String(telefone || "").replace(/\D/g, "");
  if (digitos.length < 8) return [];
  const local = digitos.length >= 12 && digitos.startsWith("55") ? digitos.slice(2) : digitos;
  const saida = new Set<string>([digitos, local]);
  if (local.length === 11) saida.add(local.slice(0, 2) + local.slice(3));
  if (local.length === 10) saida.add(local.slice(0, 2) + "9" + local.slice(2));
  for (const v of [...saida]) if (v.length === 10 || v.length === 11) saida.add(`55${v}`);
  return [...saida];
}

/** Placas (antiga AAA9999 e Mercosul AAA9A99) citadas num texto, sem repetir. */
export function placasNoTexto(texto: string | null | undefined): string[] {
  if (!texto) return [];
  const achadas = new Set<string>();
  const re = /\b([A-Z]{3})[\s-]?(\d[A-Z0-9]\d{2})\b/gi;
  for (const m of String(texto).matchAll(re)) achadas.add(`${m[1]}${m[2]}`.toUpperCase());
  return [...achadas];
}

/** Termo de busca normalizado: placa/telefone sem pontuação, nome sem acento. */
export function normalizarBusca(termo: string): { texto: string; digitos: string; placa: string } {
  const texto = semAcento(termo);
  return {
    texto,
    digitos: termo.replace(/\D/g, ""),
    placa: termo.replace(/[^a-z0-9]/gi, "").toUpperCase(),
  };
}

export interface ConversaCentral {
  id: string;
  canalId: string;
  canalNome: string;
  empresa: EmpresaCanal;
  contato: string;
  telefone: string;
  avatar: string | null;
  status: string;
  situacao: Situacao;
  setor: string | null;
  responsavelId: string | null;
  responsavelNome: string | null;
  ultimaMensagem: string | null;
  ultimaEm: string | null;
  ultimaDeMim: boolean;
  naoLidas: number;
  placas: string[];
  empresaCliente: string | null;
}

export interface FiltroCentral {
  origem: "todas" | EmpresaCanal;
  situacao: "abertas" | Situacao;
  busca: string;
  /** Conversas cujas mensagens têm o termo buscado (consulta no servidor). */
  idsPorMensagem?: ReadonlySet<string>;
  /** Só as conversas do usuário. */
  minhas?: string | null;
}

export function confereBusca(c: ConversaCentral, busca: string, idsPorMensagem?: ReadonlySet<string>): boolean {
  const termo = busca.trim();
  if (!termo) return true;
  if (idsPorMensagem?.has(c.id)) return true;
  const { texto, digitos, placa } = normalizarBusca(termo);
  if (semAcento(c.contato).includes(texto)) return true;
  if (c.empresaCliente && semAcento(c.empresaCliente).includes(texto)) return true;
  // Telefone só quando o termo não tem letras (uma placa tem números que casariam com qualquer celular).
  const soNumeros = !/[a-z]/i.test(termo);
  if (soNumeros && digitos.length >= 4 && c.telefone.replace(/\D/g, "").includes(digitos)) return true;
  if (placa.length >= 3 && c.placas.some((p) => p.includes(placa))) return true;
  if (c.ultimaMensagem && semAcento(c.ultimaMensagem).includes(texto)) return true;
  return false;
}

export function filtrarConversas(lista: ConversaCentral[], f: FiltroCentral): ConversaCentral[] {
  return lista.filter((c) => {
    if (f.origem !== "todas" && c.empresa !== f.origem) return false;
    if (f.situacao === "abertas" ? c.situacao === "finalizada" : c.situacao !== f.situacao) return false;
    if (f.minhas && c.responsavelId !== f.minhas) return false;
    return confereBusca(c, f.busca, f.idsPorMensagem);
  });
}

/** Ordem da lista: não lidas primeiro, depois a mensagem mais recente. */
export function ordenarConversas(lista: ConversaCentral[]): ConversaCentral[] {
  const t = (v: string | null) => (v ? new Date(v).getTime() || 0 : 0);
  return [...lista].sort((a, b) => {
    const na = a.naoLidas > 0 ? 1 : 0;
    const nb = b.naoLidas > 0 ? 1 : 0;
    if (na !== nb) return nb - na;
    return t(b.ultimaEm) - t(a.ultimaEm);
  });
}

export function contarPorOrigem(lista: ConversaCentral[]): Record<"todas" | EmpresaCanal, number> {
  const abertas = lista.filter((c) => c.situacao !== "finalizada");
  return {
    todas: abertas.length,
    online: abertas.filter((c) => c.empresa === "online").length,
    seu_instalador: abertas.filter((c) => c.empresa === "seu_instalador").length,
  };
}

/**
 * Endereço para repassar os eventos da Z-API de um canal (ex.: o webhook antigo do sistema do
 * Seu Instalador, para ele continuar recebendo e marcar como respondida a conversa atendida no Gestão).
 * Só https, sem apontar para o próprio webhook do Gestão (evita repasse em círculo).
 */
export function urlRepasseValida(url: string | null | undefined): string | null {
  const t = String(url || "").trim();
  if (!t) return null;
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.pathname.includes("/api/public/zapi-webhook/")) return null;
  return u.toString();
}
