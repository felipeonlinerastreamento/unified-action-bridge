import logoPin from "@/assets/logo-online-pin.png";
import logoFull from "@/assets/logo-online-horizontal.png";
import { Wallet, WifiOff, ShieldAlert, Briefcase, Truck, Gauge, ClipboardCheck } from "lucide-react";
import { useFinanceAccess } from "@/components/financeiro/use-fin";
import {
  MessageSquare,
  Headphones,
  Users,
  Package,
  BarChart3,
  Settings,
  LogOut,
  UserPlus,
  Bot,
  MessageCircle,
  PhoneCall,
  Plug,
  ChevronDown,
  Boxes,
  UserCog,
  GitBranch,
  ArrowRightLeft,
  Sun,
  Moon,
  CheckSquare,
  List,
  Bell,
  Activity,
  ShieldCheck,
  Megaphone,
  FileText,
  Monitor,
  Trophy,
  CalendarDays,
  Map,
  CalendarClock,
  FileSignature,
  LayoutGrid,
} from "lucide-react";


import { Link, useLocation } from "@tanstack/react-router";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/hooks/use-auth";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { ONLINE360_URL, URL_TO_MENU_SLUG, isApplicationPath, isComunicacaoPath, isContatosPath, isGestaoPath } from "@/lib/menu-catalog";
import { useComunicadosPendentes } from "@/components/comunicados/dados";
import { useEffect, useState } from "react";
import { useSidebarCounters } from "@/hooks/use-sidebar-counters";
import { useTheme } from "@/hooks/use-theme";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubItem,
  SidebarMenuSubButton,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";
import { canSeeGamification } from "@/lib/gamif-rules";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

const mainItems = [
  { title: "Chat", url: "/central", icon: Headphones },
  { title: "CRM", url: "/crm", icon: UserPlus },
  { title: "Contatos", url: "/contatos", icon: Users },
  { title: "Meu Desempenho", url: "/meu-desempenho", icon: Gauge },
];

const atendimentosSubItems: { title: string; url: string; icon: typeof List }[] = [
  { title: "Lista", url: "/atendimentos", icon: List },
  // { title: "Tarefas", url: "/atendimentos/tarefas", icon: CheckSquare }, // inativado
];

const agendaSubItems = [
  { title: "Atividades", url: "/agenda/atividades", icon: List },
  { title: "Timeline", url: "/agenda/timeline", icon: Activity },
  { title: "Mapa", url: "/agenda/mapa", icon: Map },
  { title: "Solicitações", url: "/agenda/solicitacoes", icon: CalendarClock },
];

const configSubItems = [
  { title: "Integrações", url: "/configuracoes", icon: Plug },
  { title: "Central de Atendimento", url: "/configuracoes/central-atendimento", icon: PhoneCall },
  { title: "Fluxo de Atendimento", url: "/configuracoes/fluxo-atendimento", icon: GitBranch },
  { title: "Estoque (Regras)", url: "/configuracoes/estoque", icon: Boxes },
  { title: "Assistente IA", url: "/configuracoes/assistente-ia", icon: Bot },
  { title: "Z-API & Bot", url: "/configuracoes/zapi", icon: MessageCircle },
  { title: "Encaminhamento", url: "/configuracoes/encaminhamento", icon: ArrowRightLeft },
  { title: "Automação Sem Comunicação", url: "/configuracoes/automacao-sem-comunicacao", icon: Megaphone },
  { title: "Robô de Atendimento", url: "/configuracoes/robo-atendimento", icon: Bot },
  { title: "Popup Diário", url: "/configuracoes/popup-diario", icon: Sun },
  { title: "Usuários", url: "/configuracoes/usuarios", icon: UserCog },
  { title: "CRM", url: "/configuracoes/crm", icon: FileSignature },
  { title: "Contratos", url: "/configuracoes/contratos", icon: FileSignature },
  { title: "Notificações", url: "/configuracoes/notificacoes", icon: Bell },
  { title: "Auditoria", url: "/configuracoes/auditoria", icon: ShieldCheck },
];

export function AppSidebar() {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const { profile, signOut, hasRole } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { canSeeMenu } = useUserPermissions();
  const isAdmin = hasRole("admin");
  // Financeiro: só quem está na lista fin_acesso (não entra na liberação por setor).
  const { canAccess: canFinance } = useFinanceAccess();
  const isGestor = hasRole("gestor");
  const canAudit = isAdmin || isGestor;

  // Contadores do menu: uma única consulta de resumo a cada 60s (pausa com a
  // aba em segundo plano). Mesmas regras de antes, calculadas no banco.
  const {
    assigned_chats: assignedChats,
    open_tickets: openTickets,
    unread_operator_msgs: unreadOperatorMsgs,
  } = useSidebarCounters();

  const isConfigActive = location.pathname.startsWith("/configuracoes") || location.pathname.startsWith("/gamificacao/admin");
  const isAgendaActive = location.pathname.startsWith("/agenda");
  const isAtendimentosActive = location.pathname.startsWith("/atendimentos");

  const canSeeUrl = (url: string) => {
    const slug = URL_TO_MENU_SLUG[url];
    if (!slug) return true;
    return canSeeMenu(slug);
  };

  const visibleConfigItems = configSubItems.filter((sub) => canSeeUrl(sub.url));
  const showConfigMenu = isAdmin || isGestor || visibleConfigItems.length > 0;

  const visibleAgendaItems = agendaSubItems.filter((sub) => canSeeUrl(sub.url));

  // Grupo "Aplicações": cada item mantém a mesma permissão de antes.
  const showPainelTv = canSeeUrl("/painel-tv");
  const showAssistente = canSeeUrl("/assistente-ia");
  const showAgenda = visibleAgendaItems.length > 0;
  const showGamificacao = canSeeGamification({ isAdmin });
  const showReconnect = canSeeUrl("/reconnect");
  const showGestaoEventos = canSeeUrl("/gestao-eventos");
  const showOnline360 = canSeeMenu("online360");
  const showApps = showGamificacao || showOnline360 || showPainelTv || showAssistente || showAgenda || showReconnect || showGestaoEventos;
  const isAppsActive = isApplicationPath(location.pathname);
  const [appsOpen, setAppsOpen] = useState(isAppsActive);
  const [agendaOpen, setAgendaOpen] = useState(isAgendaActive);
  useEffect(() => { if (isAppsActive) setAppsOpen(true); }, [isAppsActive]);
  useEffect(() => { if (isAgendaActive) setAgendaOpen(true); }, [isAgendaActive]);
  // Contatos: aba Contatos e aba Empresas, cada uma com sua permissão.
  const canContatos = canSeeUrl("/contatos");
  const canEmpresas = canSeeUrl("/empresas");
  const showContatos = canContatos || canEmpresas;
  const contatosUrl = canContatos ? "/contatos" : "/empresas";

  // Comunicação interna: Chat entre operadores e Comunicados (pendentes de ciência no contador).
  const comunicadosPendentes = useComunicadosPendentes().length;
  const isComunicacaoActive = isComunicacaoPath(location.pathname);
  const [comunicacaoOpen, setComunicacaoOpen] = useState(isComunicacaoActive);
  useEffect(() => { if (isComunicacaoActive) setComunicacaoOpen(true); }, [isComunicacaoActive]);
  const comunicacaoLinks = [
    { show: canSeeUrl("/chat-operadores"), title: "Chat", url: "/chat-operadores", icon: MessageCircle, badge: unreadOperatorMsgs },
    { show: canSeeUrl("/comunicados"), title: "Comunicados", url: "/comunicados", icon: Megaphone, badge: comunicadosPendentes },
  ];
  const comunicacaoBadge = comunicacaoLinks.reduce((t, g) => t + (g.show ? g.badge : 0), 0);

  // Gestão: RH (admin), Contratos, Financeiro (lista fin_acesso) e Relatórios.
  const isGestaoActive = isGestaoPath(location.pathname);
  const [gestaoOpen, setGestaoOpen] = useState(isGestaoActive);
  useEffect(() => { if (isGestaoActive) setGestaoOpen(true); }, [isGestaoActive]);
  const gestaoLinks = [
    { show: isAdmin, title: "RH", url: "/rh", icon: UserCog },
    { show: canSeeUrl("/contratos"), title: "Contratos", url: "/contratos", icon: FileSignature },
    { show: canFinance, title: "Financeiro", url: "/financeiro", icon: Wallet },
    { show: canSeeUrl("/estoque"), title: "Estoque", url: "/estoque", icon: Boxes },
    { show: canSeeUrl("/relatorios"), title: "Relatórios", url: "/relatorios", icon: BarChart3 },
  ];

  const appLinks = [
    { show: showPainelTv, title: "Painel TV", url: "/painel-tv", icon: Monitor },
    { show: showAssistente, title: "Assistente IA", url: "/assistente-ia", icon: Bot },
    { show: showReconnect, title: "Reconnect", url: "/reconnect", icon: WifiOff },
    { show: showGestaoEventos, title: "Gestão de eventos", url: "/gestao-eventos", icon: ShieldAlert },
  ];



  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center justify-center px-2 py-1">
          {collapsed ? (
            <img src={logoPin} alt="Online Rastreamento" className="h-8 w-8 shrink-0 object-contain" />
          ) : (
            <img src={logoFull} alt="Online Rastreamento" className="h-10 w-auto max-w-full object-contain" />
          )}
        </div>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Menu</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {/* Atendimentos (link direto) */}
              {canSeeUrl("/atendimentos") && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={isAtendimentosActive}
                    tooltip="Atendimentos"
                  >
                    <Link to="/atendimentos">
                      <MessageSquare className="h-4 w-4" />
                      <span>Atendimentos</span>
                      {openTickets > 0 && (
                        <Badge className="ml-auto h-5 min-w-[20px] px-1 bg-red-600 text-white text-[11px] font-bold animate-pulse">
                          {openTickets > 99 ? "99+" : openTickets}
                        </Badge>
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {/* Demais itens */}
              {mainItems
                .filter((item) => (item.url === "/contatos" ? showContatos : canSeeUrl(item.url)))
                .map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    isActive={item.url === "/contatos" ? isContatosPath(location.pathname) : location.pathname.startsWith(item.url)}
                    tooltip={item.title}
                  >
                    <Link to={item.url === "/contatos" ? contatosUrl : item.url}>
                      <item.icon className="h-4 w-4" />
                      <span>{item.title}</span>
                      {item.url === "/central" && assignedChats > 0 && (
                        <Badge className="ml-auto h-5 min-w-[20px] px-1 bg-red-600 text-white text-[11px] font-bold animate-pulse">
                          {assignedChats > 99 ? "99+" : assignedChats}
                        </Badge>
                      )}
                      {item.url === "/chat-operadores" && unreadOperatorMsgs > 0 && (
                        <Badge className="ml-auto h-5 min-w-[20px] px-1 bg-red-600 text-white text-[11px] font-bold animate-pulse">
                          {unreadOperatorMsgs > 99 ? "99+" : unreadOperatorMsgs}
                        </Badge>
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}

              {/* Comunicação interna: Chat entre operadores e Comunicados */}
              {comunicacaoLinks.some((g) => g.show) && (
                <Collapsible open={comunicacaoOpen} onOpenChange={setComunicacaoOpen} className="group/comunicacao">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton isActive={isComunicacaoActive} tooltip="Comunicação interna">
                        <Megaphone className="h-4 w-4" />
                        <span>Comunicação interna</span>
                        {comunicacaoBadge > 0 && !comunicacaoOpen && (
                          <Badge className="ml-auto h-5 min-w-[20px] px-1 bg-red-600 text-white text-[11px] font-bold">
                            {comunicacaoBadge > 99 ? "99+" : comunicacaoBadge}
                          </Badge>
                        )}
                        <ChevronDown className={`${comunicacaoBadge > 0 && !comunicacaoOpen ? "" : "ml-auto "}h-4 w-4 transition-transform group-data-[state=open]/comunicacao:rotate-180`} />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {comunicacaoLinks.filter((g) => g.show).map((g) => (
                          <SidebarMenuSubItem key={g.url}>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith(g.url)}>
                              <Link to={g.url}>
                                <g.icon className="h-3.5 w-3.5" />
                                <span>{g.title}</span>
                                {g.badge > 0 && (
                                  <Badge className="ml-auto h-5 min-w-[20px] px-1 bg-red-600 text-white text-[11px] font-bold">
                                    {g.badge > 99 ? "99+" : g.badge}
                                  </Badge>
                                )}
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )}

              {/* Gestão: RH (admin), Contratos, Financeiro (lista fin_acesso), Estoque e Relatórios */}
              {gestaoLinks.some((g) => g.show) && (
                <Collapsible open={gestaoOpen} onOpenChange={setGestaoOpen} className="group/gestao">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton isActive={isGestaoActive} tooltip="Gestão">
                        <Briefcase className="h-4 w-4" />
                        <span>Gestão</span>
                        <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]/gestao:rotate-180" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {gestaoLinks.filter((g) => g.show).map((g) => (
                          <SidebarMenuSubItem key={g.url}>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith(g.url)}>
                              <Link to={g.url}>
                                <g.icon className="h-3.5 w-3.5" />
                                <span>{g.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )}

              {/* Auditoria — visível para Admin e Gestor (atalho fora de Configurações) */}
              {canAudit && !isAdmin && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={location.pathname === "/configuracoes/auditoria"}
                    tooltip="Auditoria"
                  >
                    <Link to="/configuracoes/auditoria">
                      <ShieldCheck className="h-4 w-4" />
                      <span>Auditoria</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}

              {/* Aplicações: Painel TV, Assistente IA, Reconnect, Agenda (com submenus) e Gamificação */}
              {showApps && (
                <Collapsible open={appsOpen} onOpenChange={setAppsOpen} className="group/apps">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton isActive={isAppsActive} tooltip="Aplicações">
                        <LayoutGrid className="h-4 w-4" />
                        <span>Aplicações</span>
                        <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]/apps:rotate-180" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {appLinks.filter((a) => a.show).map((a) => (
                          <SidebarMenuSubItem key={a.url}>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith(a.url)}>
                              <Link to={a.url}>
                                <a.icon className="h-3.5 w-3.5" />
                                <span>{a.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}

                        {showGamificacao && (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith("/gamificacao") && !location.pathname.startsWith("/gamificacao/admin")}>
                              <Link to="/gamificacao">
                                <Trophy className="h-3.5 w-3.5" />
                                <span>Gamificação</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        )}

                        {showOnline360 && (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild>
                              <a href={ONLINE360_URL} target="_blank" rel="noopener noreferrer" title="Abre o Online 360 em uma nova aba">
                                <Truck className="h-3.5 w-3.5" />
                                <span>Online 360</span>
                              </a>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        )}

                        {showAgenda && (
                          <Collapsible open={agendaOpen} onOpenChange={setAgendaOpen} className="group/agenda">
                            <SidebarMenuSubItem>
                              <CollapsibleTrigger asChild>
                                <SidebarMenuSubButton asChild isActive={isAgendaActive}>
                                  <button type="button" className="w-full">
                                    <CalendarDays className="h-3.5 w-3.5" />
                                    <span>Agenda</span>
                                    <ChevronDown className="ml-auto h-3.5 w-3.5 transition-transform group-data-[state=open]/agenda:rotate-180" />
                                  </button>
                                </SidebarMenuSubButton>
                              </CollapsibleTrigger>
                              <CollapsibleContent>
                                <SidebarMenuSub>
                                  {visibleAgendaItems.map((sub) => (
                                    <SidebarMenuSubItem key={sub.title}>
                                      <SidebarMenuSubButton asChild isActive={location.pathname === sub.url}>
                                        <Link to={sub.url}>
                                          <sub.icon className="h-3.5 w-3.5" />
                                          <span>{sub.title}</span>
                                        </Link>
                                      </SidebarMenuSubButton>
                                    </SidebarMenuSubItem>
                                  ))}
                                </SidebarMenuSub>
                              </CollapsibleContent>
                            </SidebarMenuSubItem>
                          </Collapsible>
                        )}

                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )}

              {/* Configurações com submenus */}
              {showConfigMenu && (
                <Collapsible defaultOpen={isConfigActive} className="group/collapsible">
                  <SidebarMenuItem>
                    <CollapsibleTrigger asChild>
                      <SidebarMenuButton
                        isActive={isConfigActive}
                        tooltip="Configurações"
                      >
                        <Settings className="h-4 w-4" />
                        <span>Configurações</span>
                        <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]/collapsible:rotate-180" />
                      </SidebarMenuButton>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <SidebarMenuSub>
                        {showGamificacao && (isAdmin || isGestor) && (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith("/gamificacao/admin")}>
                              <Link to="/gamificacao/admin">
                                <Trophy className="h-3.5 w-3.5" />
                                <span>Gamificação (gestão)</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        )}
                        {(isAdmin || isGestor) && (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith("/meu-desempenho") && location.search.includes("operador")}>
                              <Link to="/meu-desempenho" search={{ operador: profile?.user_id ?? undefined } as any}>
                                <Gauge className="h-3.5 w-3.5" />
                                <span>Desempenho da equipe</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        )}
                        {(isAdmin || isGestor) && (
                          <SidebarMenuSubItem>
                            <SidebarMenuSubButton asChild isActive={location.pathname.startsWith("/configuracoes/auditoria-qualidade")}>
                              <Link to="/configuracoes/auditoria-qualidade">
                                <ClipboardCheck className="h-3.5 w-3.5" />
                                <span>Auditoria de qualidade</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        )}
                        {(isAdmin ? configSubItems : visibleConfigItems).map((sub) => (
                          <SidebarMenuSubItem key={sub.title}>
                            <SidebarMenuSubButton
                              asChild
                              isActive={location.pathname === sub.url}
                            >
                              <Link to={sub.url}>
                                <sub.icon className="h-3.5 w-3.5" />
                                <span>{sub.title}</span>
                              </Link>
                            </SidebarMenuSubButton>
                          </SidebarMenuSubItem>
                        ))}
                      </SidebarMenuSub>
                    </CollapsibleContent>
                  </SidebarMenuItem>
                </Collapsible>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <div className="flex items-center gap-1">
              <SidebarMenuButton onClick={signOut} tooltip="Sair" className="flex-1">
                <LogOut className="h-4 w-4" />
                <span>{profile?.name || "Sair"}</span>
              </SidebarMenuButton>
              {!collapsed && (
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro"}
                  title={theme === "dark" ? "Tema claro" : "Tema escuro"}
                  className="flex h-8 w-8 items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors shrink-0"
                >
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              )}
            </div>
          </SidebarMenuItem>
          {collapsed && (
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={toggleTheme}
                tooltip={theme === "dark" ? "Tema claro" : "Tema escuro"}
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>{theme === "dark" ? "Tema claro" : "Tema escuro"}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
