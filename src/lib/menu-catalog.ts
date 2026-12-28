// Catálogo dos menus do sistema usados para configurar permissões por
// grupo de setores. Os slugs são estáveis e usados em `sector_groups.allowed_menus`.
import { CRM_TABS, CRM_TAB_SLUGS, crmTabSlug } from "./crm-tabs";

export type MenuCategory = "main" | "config";

export interface MenuEntry {
  slug: string;
  label: string;
  category: MenuCategory;
}

export const MENU_CATALOG: MenuEntry[] = [
  // Principais
  { slug: "central", label: "Chat / Central de Atendimento", category: "main" },
  // CRM: uma entrada por aba (gerada da lista de abas do CRM).
  ...CRM_TABS.map((t) => ({ slug: crmTabSlug(t.key), label: `CRM — ${t.label}`, category: "main" as const })),
  { slug: "contatos", label: "Contatos", category: "main" },
  { slug: "meu-desempenho", label: "Meu Desempenho", category: "main" },
  { slug: "central-agendamento", label: "Central de Agendamento", category: "main" },
  { slug: "empresas", label: "Contatos — aba Empresas", category: "main" },
  { slug: "estoque", label: "Estoque", category: "main" },
  { slug: "contratos", label: "Contratos", category: "main" },
  { slug: "reconnect", label: "Reconnect", category: "main" },
  { slug: "configurador", label: "Configurador (SMS aos rastreadores)", category: "main" },
  { slug: "instalacao", label: "Catálogo (instalação e ponto CAN)", category: "main" },
  { slug: "revisao-materiais", label: "Revisão de materiais (IA confere artes)", category: "main" },
  { slug: "gestao-eventos", label: "Gestão de eventos", category: "main" },
  { slug: "relatorios", label: "Relatórios", category: "main" },
  { slug: "atendimentos", label: "Atendimentos", category: "main" },
  { slug: "agenda.atividades", label: "Agenda — Atividades", category: "main" },
  { slug: "agenda.timeline", label: "Agenda — Timeline", category: "main" },
  { slug: "agenda.mapa", label: "Agenda — Mapa", category: "main" },
  { slug: "agenda.solicitacoes", label: "Agenda — Solicitações", category: "main" },
  { slug: "chat-operadores", label: "Comunicação interna — Chat", category: "main" },
  { slug: "painel-tv", label: "Painel TV (Monitoramento)", category: "main" },
  { slug: "online360", label: "Online 360 (abre em nova aba)", category: "main" },
  { slug: "gamificacao", label: "Gamificação", category: "config" },
  { slug: "assistente-ia", label: "Assistente IA", category: "main" },

  // Configurações
  { slug: "config.integracoes", label: "Integrações", category: "config" },
  { slug: "config.central-atendimento", label: "Central de Atendimento", category: "config" },
  { slug: "config.estoque", label: "Estoque (Regras)", category: "config" },
  { slug: "config.assistente-ia", label: "Assistente IA", category: "config" },
  { slug: "config.zapi", label: "Z-API & Bot", category: "config" },
  { slug: "config.encaminhamento", label: "Encaminhamento", category: "config" },
  { slug: "config.robo-atendimento", label: "Robô de Atendimento", category: "config" },
  { slug: "config.popup-diario", label: "Popup Diário", category: "config" },
  { slug: "config.usuarios", label: "Usuários", category: "config" },
  { slug: "config.crm", label: "CRM (Proposta)", category: "config" },
  { slug: "config.contratos", label: "Contratos (Regras)", category: "config" },
  { slug: "config.notificacoes", label: "Notificações", category: "config" },
  { slug: "config.auditoria", label: "Auditoria", category: "config" },
];

export const ALL_MENU_SLUGS = MENU_CATALOG.map((m) => m.slug);

// Menus liberados por padrão para operadores quando o grupo não restringe nada
// (mantém o comportamento histórico antes da introdução de allowed_menus).
export const DEFAULT_OPERATOR_MENUS: string[] = [
  "central",
  ...CRM_TAB_SLUGS,
  "contatos",
  "empresas",
  "atendimentos",
  "chat-operadores",
  "assistente-ia",
];

// Mapeia URL do menu (em app-sidebar) → slug do catálogo.
export const URL_TO_MENU_SLUG: Record<string, string> = {
  "/central": "central",
  "/crm": "crm",
  "/contatos": "contatos",
  "/empresas": "empresas",
  "/estoque": "estoque",
  "/contratos": "contratos",
  "/reconnect": "reconnect",
  "/configurador": "configurador",
  "/catalogo": "instalacao",
  "/instalacao": "instalacao",
  "/revisao-materiais": "revisao-materiais",
  "/meu-desempenho": "meu-desempenho",
  "/central-agendamento": "central-agendamento",
  "/gestao-eventos": "gestao-eventos",
  "/relatorios": "relatorios",
  "/atendimentos": "atendimentos",
  "/agenda/atividades": "agenda.atividades",
  "/agenda/timeline": "agenda.timeline",
  "/agenda/mapa": "agenda.mapa",
  "/agenda/solicitacoes": "agenda.solicitacoes",
  "/chat-operadores": "chat-operadores",
  "/painel-tv": "painel-tv",
  "/gamificacao": "gamificacao",
  "/assistente-ia": "assistente-ia",
  "/configuracoes": "config.integracoes",
  "/configuracoes/central-atendimento": "config.central-atendimento",
  "/configuracoes/estoque": "config.estoque",
  "/configuracoes/assistente-ia": "config.assistente-ia",
  "/configuracoes/zapi": "config.zapi",
  "/configuracoes/encaminhamento": "config.encaminhamento",
  "/configuracoes/robo-atendimento": "config.robo-atendimento",
  "/configuracoes/popup-diario": "config.popup-diario",
  "/configuracoes/usuarios": "config.usuarios",
  "/configuracoes/crm": "config.crm",
  "/configuracoes/contratos": "config.contratos",
  "/configuracoes/notificacoes": "config.notificacoes",
  "/configuracoes/auditoria": "config.auditoria",
};

// Itens do grupo "Aplicações" do menu lateral (a Agenda entra com seus submenus).
// Gamificação fica dentro de Configurações (pedido do Felipe, 03/12/2026).
export const APPLICATION_MENU_URLS = ["/painel-tv", "/assistente-ia", "/reconnect", "/configurador", "/catalogo", "/instalacao", "/revisao-materiais", "/gestao-eventos", "/agenda", "/gamificacao"] as const;
export const APPLICATION_MENU_SLUGS = ["painel-tv", "assistente-ia", "reconnect", "configurador", "instalacao", "revisao-materiais", "gestao-eventos", "online360"];


// Grupo "Gestão" do menu lateral: RH (só admin), Contratos, Financeiro (lista fin_acesso) e Relatórios.
// RH e Financeiro não entram na liberação por setor; Contratos e Relatórios seguem pelo slug de sempre.
export const GESTAO_MENU_URLS = ["/rh", "/contratos", "/financeiro", "/estoque", "/relatorios"] as const;
export const GESTAO_MENU_SLUGS = ["contratos", "estoque", "relatorios"];

export function isGestaoPath(pathname: string): boolean {
  return GESTAO_MENU_URLS.some((url) => pathname === url || pathname.startsWith(`${url}/`));
}

/** Contatos e Empresas são abas do mesmo menu "Contatos". */
export const CONTATOS_TAB_URLS = ["/contatos", "/empresas"] as const;
/** Comunicação interna: Chat (entre operadores) e Comunicados.
 * Comunicados não entra na liberação por setor: todo usuário da equipe vê os que são para ele. */
export const COMUNICACAO_MENU_URLS = ["/chat-operadores", "/comunicados"] as const;
export function isComunicacaoPath(pathname: string): boolean {
  return COMUNICACAO_MENU_URLS.some((url) => pathname === url || pathname.startsWith(`${url}/`));
}

export function isContatosPath(pathname: string): boolean {
  return CONTATOS_TAB_URLS.some((url) => pathname === url || pathname.startsWith(`${url}/`));
}

export function isApplicationPath(pathname: string): boolean {
  // Gestão da gamificação fica em Configurações; o resto da Gamificação (o resumo do colaborador) em Aplicações.
  if (pathname.startsWith("/gamificacao/admin")) return false;
  return APPLICATION_MENU_URLS.some((url) => pathname === url || pathname.startsWith(`${url}/`));
}

export type MenuSection = "main" | "gestao" | "crm" | "apps" | "agenda" | "config";
export const MENU_SECTION_LABELS: Record<MenuSection, string> = {
  main: "Menu Principal",
  gestao: "Gestão",
  crm: "CRM (abas)",
  apps: "Aplicações",
  agenda: "Aplicações — Agenda",
  config: "Configurações",
};

/** Seção de cada menu na tela de grupos de setor, igual ao menu lateral. */
export function menuSectionOf(entry: MenuEntry): MenuSection {
  if (entry.slug.startsWith("crm.")) return "crm";
  if (entry.slug.startsWith("agenda.")) return "agenda";
  if (APPLICATION_MENU_SLUGS.includes(entry.slug)) return "apps";
  if (GESTAO_MENU_SLUGS.includes(entry.slug)) return "gestao";
  return entry.category;
}

// A mesma correspondência é usada pelo menu lateral e pela proteção da Agenda.
export function canAccessAgendaPath(pathname: string, canSeeMenu: (slug: string) => boolean): boolean {
  const slug = URL_TO_MENU_SLUG[pathname.replace(/\/$/, "")];
  return Boolean(slug?.startsWith("agenda.") && canSeeMenu(slug));
}
