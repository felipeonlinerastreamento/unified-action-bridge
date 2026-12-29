import { categoriaTravaAResolver, protocoloPadraoAoFinalizar, PROTOCOLO_NOVO } from "@/lib/technical-service-cycle";
import { estaApagada, opcoesDeApagar, type ModoApagar } from "@/lib/apagar-mensagem";
import { BotaoTranscrever } from "@/components/robo/botao-transcrever";
import { AvaliacaoRobo } from "@/components/robo/avaliacao-robo";
import { BotaoInterno } from "@/components/central/botao-interno";
import { passaFiltroContato, situacaoDaConversa } from "@/lib/situacao-conversa";
import { BotaoRoboConversa } from "@/components/robo/botao-robo-conversa";
import { BotaoTesteInstalacao } from "@/components/robo/botao-teste-instalacao";
import { createFileRoute, useNavigate, useSearch } from "@tanstack/react-router";
import { detectarOportunidadeChat } from "@/lib/ia-oportunidades.functions";
import { lancarOportunidadeFinalizacao } from "@/lib/oportunidade-finalizacao.functions";
import { ehAssuntoComercial } from "@/lib/oportunidade-finalizacao";
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import { useTicketCategories, findCategoryByLabel } from "@/hooks/use-ticket-categories";
import { useAuth } from "@/hooks/use-auth";
import { useUserPermissions } from "@/hooks/use-user-permissions";
import { AppLayout } from "@/components/app-layout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import {
  listAllOpenChats,
  getChatDetail,
  getChatMessages,
  sendText,
  sendMedia,
  finalizeChat,
  createChat,
  getChannelStatus,
  listSectors,
  listGSystemUsers,
  transferChat,
  joinChatAsCoAgent,
  deleteMessage,
} from "@/lib/gsystem.functions";
import {
  createPendenciaFromAtendimento,
  concluirPendencia,
  getClientes,
} from "@/lib/gsystem-api.functions";
import { SubClientLinker } from "@/components/central/sub-client-linker";
import { ContactPicker, type PickedContact } from "@/components/central/contact-picker";
import { ReferralPicker } from "@/components/crm/referral-picker";
import { ContactHistoryPanel } from "@/components/central/contact-history-panel";
import { ChatControleTab } from "@/components/central/chat-controle-tab";
import { FullConversationHistoryDialog } from "@/components/central/full-conversation-history-dialog";
import { CompanySharedNote } from "@/components/central/company-shared-note";
import { DetectedPlatesCard } from "@/components/central/detected-plates-card";
import { CampoPlacas } from "@/components/central/campo-placas";
import { normalizarPlaca, notasComPlacas, protocolosTexto } from "@/lib/placas-chamado";
import {
  createCrmContactWithCompany,
  createSubClientWithParentCompany,
  linkPhoneToCompany,
} from "@/lib/company-sync.functions";
import { toast } from "sonner";
import {
  Send,
  Phone,
  Search,
  ArrowRightLeft,
  ArrowDown,
  CheckCircle2,
  MessageSquare,
  User,
  Clock,
  Loader2,
  RefreshCw,
  Wifi,
  WifiOff,
  Users,
  Building2,
  FileText,
  History,
  FileSpreadsheet,
  AlertCircle,
  Link as LinkIcon,
  UserPlus,
  Mail,
  Plus,
  Filter,
  X,
  Bot,
  Timer,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  ChevronsUpDown,
  ChevronDown,
  ChevronUp,
  MoreHorizontal,
  MoreVertical,
  Check,
  CheckCheck,
  Pencil,
  Paperclip,
  Zap,
  EyeOff,
  UserX,
  Tag,
  Trash2,
  UserCircle2,
  Reply,
  CornerDownRight,
  ShieldAlert,
  Wrench,
  AlertTriangle,
  CalendarPlus,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { ChatQueueList } from "@/components/central/chat-queue-list";
import { MyAttendanceKpis } from "@/components/central/my-attendance-kpis";
import { FloatingChatsProvider } from "@/components/central/floating-chats-context";
import { FinalizarOutraEmpresa } from "@/components/central/finalizar-outra-empresa";
import { ContatosDoCanal } from "@/components/central/contatos-do-canal";
import { PainelSeuInstalador } from "@/components/central/painel-seu-instalador";
import { AgendamentoKanban } from "@/components/central/agendamento-kanban";
import { unificarGruposEntreEmpresas } from "@/lib/central-agendamento";
import { NovoAgendamentoDialog } from "@/components/agenda/novo-agendamento-dialog";
import { MenuAcoesEquipamento } from "@/components/central/acoes-equipamento";
import { finalizarConversaNoSeuInstalador } from "@/lib/seu-instalador.functions";
import { FloatingChatsLayer } from "@/components/central/floating-chats-layer";
import { useFloatingChats } from "@/components/central/floating-chats-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { WhisperToggle } from "@/components/central/whisper-toggle";
import { QuickRepliesPopover } from "@/components/central/quick-replies-popover";
import { applyQuickReplyVars } from "@/lib/quick-reply-vars";
import { formatTicketProtocol } from "@/lib/protocol-format";
import { gerarResumoAtendimento } from "@/lib/ai-summary.functions";
import { ChatTags, type ChatTag } from "@/components/central/chat-tags";
import { MessageStatusTicks } from "@/components/central/message-status-ticks";
import { TypingIndicator } from "@/components/central/typing-indicator";
import { MessageMediaContent } from "@/components/central/message-media";
import { useChatScroll } from "@/components/central/use-chat-scroll";
import { AudioRecorderButton } from "@/components/central/audio-recorder-button";
import { EmojiPickerButton } from "@/components/central/emoji-picker-button";
import { useZapiRealtime } from "@/hooks/use-zapi-realtime";
import { isGroupChat, withBrazilianDdi } from "@/lib/chat-utils";
import { resolveGroupTicketStart } from "@/lib/group-ticket-start";
import {
  useTesteEquipamentoSettings,
  isTesteEquipamentoCategory,
  EMPTY_TESTE_EQUIPAMENTO,
  buildTesteEquipamentoNotes,
  validateTesteEquipamento,
  type TesteEquipamentoData,
} from "@/hooks/use-teste-equipamento-settings";
import { TesteEquipamentoFields } from "@/components/atendimentos/teste-equipamento-fields";
import { AvisoChamadosPlaca } from "@/components/atendimentos/aviso-chamados-placa";
import { ProtocoloTesteCampo, type ProtocoloTeste, type ResultadoTeste } from "@/components/central/protocolo-teste-campo";
import { ConsultaPlataformaTeste } from "@/components/central/consulta-plataforma-teste";
import { recordTechTestResult } from "@/lib/technical-terms.functions";
import { notaSemProtocolo, validarProtocoloTeste } from "@/lib/teste-equipamento-protocolo";
import { situacaoServicoDaConversa } from "@/lib/solicitacao-servico.functions";
import { EnviarAoSeuInstalador } from "@/components/central/acoes-equipamento";
import type { TermPrefill } from "@/components/agenda/solicitacoes-registrar";
import { useServerFn as useServerFnSi } from "@tanstack/react-start";
import {
  LiberacaoEquipamentoFields,
  validateLiberacaoItems,
  type LiberacaoLineItem,
} from "@/components/atendimentos/liberacao-equipamento-fields";
import { isLiberacaoCategory, useSubcategoryEquipmentModelsWithFallback } from "@/hooks/use-liberacao-equipamento";

import { escalateToGestao as escalateToGestaoHelper } from "@/lib/escalate-gestao";
import { ConfirmarEscalarGestao } from "@/components/atendimentos/confirmar-escalar-gestao";
import { TechnicalTermDialog, type TermTicketPrefill } from "@/components/crm/technical-term-dialog";
import { ChatTermButton } from "@/components/crm/chat-term-button";
import { allowedServiceTypes, fixedServiceLabel, type FixedServiceType, TERM_STATUS_LABELS, type TechnicalServiceType, type TechnicalTermStatus } from "@/lib/technical-terms";
import { useAttendanceEventSettings, useSlaBandChangeNotifier } from "@/hooks/use-attendance-events";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";

/**
 * Ticket já finalizado no chat pelo fluxo Teste de Equipamento e encaminhado
 * para o setor administrativo: não deve ser reaproveitado por uma nova
 * interação no mesmo chat (senão é sobrescrito).
 */
function isRoutedTeTicket(t: any): boolean {
  const notes = String(t?.notes || "");
  return notes.trimStart().startsWith("[Teste de Equipamento]") && /teste de equipamento/i.test(String(t?.category || ""));
}

export const Route = createFileRoute("/central")({
  component: CentralPageWithFloating,
  validateSearch: (s: Record<string, unknown>) => ({
    chat: typeof s.chat === "string" ? s.chat : undefined,
    channel: typeof s.channel === "string" ? s.channel : undefined,
  }),
});

function CentralPageWithFloating() {
  return (
    <FloatingChatsProvider>
      <CentralPage />
    </FloatingChatsProvider>
  );
}

interface GMessage {
  IdMessage?: string;
  zapiMessageId?: string | null;
  senderName?: string;
  senderUserId?: string;
  senderFirstName?: string;
  senderFullName?: string;
  responsibleFirstName?: string;
  isCoAgent?: boolean;
  isBotMessage?: boolean;
  transcricao?: string | null;
  dhMessage?: string;
  utcDhMessage?: string;
  unixTimeMessage?: number;
  text?: string;
  isSentByMe?: boolean;
  isSystemMessage?: boolean;
  isPrivate?: boolean;
  isDeleted?: boolean;
  typeMessage?: number;
  mediaUrl?: string | null;
  mediaType?: string | null;
  _status?: string; // "sent" | "delivered" | "read" (from zapi_messages.status)
  replyTo?: { id: string; text: string; author: string } | null;
}

interface ChatItem {
  attendanceId: string;
  protocol?: string;
  status?: number;
  description?: string;
  secondaryDescription?: string;
  linkImage?: string;
  countUnreadMessages?: number;
  lastSeen?: string;
  utcDhStartChat?: string;
  utcDhEndChat?: string;
  _agentName?: string;
  contact?: {
    id?: string;
    name?: string;
    secondaryName?: string;
    number?: string;
    linkImage?: string;
    tags?: Array<{ name?: string }>;
  };
  channel?: {
    id?: string;
    type?: number;
    description?: string;
    identifier?: string;
  };
  lastMessage?: {
    id?: string;
    text?: string;
    sender?: { id?: string; name?: string; isMe?: boolean };
    utcDhMessage?: string;
  };
  currentSector?: { id?: string; description?: string };
  currentOrganization?: { id?: string; description?: string };
  currentUser?: { id?: string; name?: string };
  finalizadoPor?: { id?: string; name?: string };
  messages?: GMessage[];
  timeInAutomatic?: number;
  timeInOutOfHour?: number;
  timeInWaiting?: number;
  timeInManual?: number;
}

const STATUS_MAP: Record<number, { label: string; color: string }> = {
  0: { label: "Automático", color: "bg-blue-100 text-blue-800 border-blue-200" },
  1: { label: "Aguardando", color: "bg-amber-100 text-amber-800 border-amber-200" },
  2: { label: "Em atendimento", color: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  3: { label: "Finalizado", color: "bg-muted text-muted-foreground border-border" },
};

// Brazilian plate regex: ABC-1234 or ABC1D23 (Mercosul)
const PLATE_REGEX = /\b([A-Z]{3}[-\s]?\d{4}|[A-Z]{3}\d[A-Z]\d{2})\b/gi;

function detectPlates(messages: GMessage[]): string[] {
  const plates = new Set<string>();
  for (const msg of messages) {
    if (!msg.text) continue;
    const matches = msg.text.match(PLATE_REGEX);
    if (matches) {
      for (const m of matches) {
        plates.add(m.replace(/[-\s]/g, "").toUpperCase());
      }
    }
  }
  return Array.from(plates);
}

type MultiSelectOption = { value: string; label: string; online?: boolean };

function MultiSelectFilter({
  placeholder,
  selected,
  onChange,
  options,
}: {
  placeholder: string;
  selected: string[];
  onChange: (values: string[]) => void;
  options: MultiSelectOption[];
}) {
  const toggle = (value: string) => {
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value]
    );
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="h-8 w-full justify-between text-xs font-normal"
        >
          <span className="truncate">
            {selected.length === 0
              ? placeholder
              : `${selected.length} selecionado(s)`}
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[240px] p-2" align="start">
        <div className="max-h-64 overflow-y-auto space-y-1">
          {options.map((opt) => (
            <label
              key={opt.value}
              className="flex items-center gap-2 px-1 py-1.5 rounded hover:bg-accent cursor-pointer text-xs"
            >
              <Checkbox
                checked={selected.includes(opt.value)}
                onCheckedChange={() => toggle(opt.value)}
              />
              {opt.online !== undefined && (
                <span
                  className={`inline-block h-2 w-2 rounded-full ${
                    opt.online ? "bg-emerald-500" : "bg-muted-foreground/30"
                  }`}
                />
              )}
              <span className="truncate">{opt.label}</span>
            </label>
          ))}
          {options.length === 0 && (
            <p className="text-xs text-muted-foreground text-center py-3">
              Nenhuma opção.
            </p>
          )}
        </div>
        {selected.length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs h-7 mt-1"
            onClick={() => onChange([])}
          >
            Limpar seleção
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

// modo "agendamento": mesma Central, mostrando só as conversas do setor Agendamento da Online
// e todas as do WhatsApp de outra empresa (canal com "Empresa" preenchida, ex.: Seu Instalador).
export function CentralPage({ modo }: { modo?: "agendamento" } = {}) {
  const modoAgendamento = modo === "agendamento";
  const { isAuthenticated, isLoading: authLoading, session, user, hasRole, profile } = useAuth();
  const isAdmin = hasRole("admin");
  const { canFinalizeWithoutMessage: canSkipClosing } = useUserPermissions();
  const navigate = useNavigate();

  const [selectedChannelId, setSelectedChannelId] = useState<string>("");
  const [myZombieCount, setMyZombieCount] = useState(0);
  const [selectedChatId, setSelectedChatId] = useState<string>("");
  const [messageInput, setMessageInput] = useState("");
  const [whisperMode, setWhisperMode] = useState(false);
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    text: string;
    author: string;
  } | null>(null);
  const [nicknameMode, setNicknameMode] = useState(true);
  const [signAsUserId, setSignAsUserId] = useState<string>("");
  useEffect(() => { setSignAsUserId(""); }, [selectedChatId]);
  const { data: signAsOperators = [] } = useQuery({
    queryKey: ["sign-as-operators"],
    enabled: isAuthenticated,
    staleTime: 60000,
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("user_id, name")
        .eq("is_active", true)
        .eq("panel_only", false)
        .order("name");
      return (data || []).filter((p) => p.user_id !== user?.id);
    },
  });
  const signAsName = signAsOperators.find((o) => o.user_id === signAsUserId)?.name || "";
  const [showFullHistory, setShowFullHistory] = useState(false);
  
  const [searchTerm, setSearchTerm] = useState("");
  const [ticketPlate, setTicketPlate] = useState("");
  // Várias placas na finalização: ticketPlate é a principal; as demais ficam aqui.
  const [placasExtras, setPlacasExtras] = useState<string[]>([]);
  const [variosChamados, setVariosChamados] = useState(false);
  const placasFinalizar = useMemo(
    () => [...new Set([ticketPlate, ...placasExtras].map(normalizarPlaca).filter(Boolean))],
    [ticketPlate, placasExtras],
  );
  const setPlacasFinalizar = (lista: string[]) => {
    setTicketPlate(lista[0] || "");
    setPlacasExtras(lista.slice(1));
    if (lista.length < 2) setVariosChamados(false);
  };
  const [statusFilter, setStatusFilter] = useState<string>("all");
  // Clientes × internos (equipe, técnicos, parceiros): lembrado no navegador.
  const [contatoFilter, setContatoFilterState] = useState<string>(() => {
    try { return (typeof window !== "undefined" && localStorage.getItem("central.contatos")) || "all"; } catch { return "all"; }
  });
  const setContatoFilter = (v: string) => { setContatoFilterState(v); try { localStorage.setItem("central.contatos", v); } catch { /* sem localStorage */ } };
  const [sectorFilter, setSectorFilter] = useState<string[]>([]);
  const [agentFilter, setAgentFilter] = useState<string[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [newChatPhone, setNewChatPhone] = useState("");
  const [newChatMessage, setNewChatMessage] = useState("");
  const [newChatSector, setNewChatSector] = useState("");
  const [newChatTab, setNewChatTab] = useState<"saved" | "manual" | "groups">("saved");
  // Central de Agendamento: nova conversa começa escolhendo a empresa (número de onde a mensagem sai).
  const [newChatCanal, setNewChatCanal] = useState("");
  const [groupsSearch, setGroupsSearch] = useState("");
  const [newChatPickedContact, setNewChatPickedContact] = useState<PickedContact | null>(null);
  const [showFinalizeConfirm, setShowFinalizeConfirm] = useState(false);
  const [finalizarOutraEmpresa, setFinalizarOutraEmpresa] = useState(false);
  const [painelAgendar, setPainelAgendar] = useState(false);
  // Lista (chat) ou Kanban, no Chat e na Central de Agendamento; cada um lembrado no navegador.
  const chaveVisao = modoAgendamento ? "agendamento.visao" : "chat.visao";
  const [visaoAgendamento, setVisaoAgendamento] = useState<"lista" | "kanban">("lista");
  useEffect(() => {
    try { setVisaoAgendamento(localStorage.getItem(chaveVisao) === "kanban" ? "kanban" : "lista"); } catch { /* sem armazenamento */ }
  }, [chaveVisao]);
  const { openChat: abrirFlutuante, closeChat: fecharFlutuante } = useFloatingChats();
  // Finalizar pelo Kanban ou pelo balão: seleciona a conversa (sem trocar de visão) e, quando os dados
  // dela carregam, abre a mesma finalização da Central.
  const [finalizarPendente, setFinalizarPendente] = useState<string | null>(null);
  const trocarVisao = (v: "lista" | "kanban") => {
    setVisaoAgendamento(v);
    try { localStorage.setItem(chaveVisao, v); } catch { /* sem armazenamento */ }
  };
  const [showFinalizeReview, setShowFinalizeReview] = useState(false);
  const [finalizeNotes, setFinalizeNotes] = useState("");
  const [finalizeFinancial, setFinalizeFinancial] = useState(false);
  const [finalizeFinancialNotes, setFinalizeFinancialNotes] = useState("");
  // "Assuntos comerciais": o atendente pode lançar a oportunidade no CRM (fica com ele).
  const [finalizeOportunidade, setFinalizeOportunidade] = useState(false);
  const [skipClosingMessage, setSkipClosingMessage] = useState(false);
  const [escalateToGestao, setEscalateToGestao] = useState(false);
  const [finalizeStatus, setFinalizeStatus] = useState<string>("A resolver");
  const [finalizeTipoPendencia, setFinalizeTipoPendencia] = useState<string>("");
  const [finalizeSubcategoryId, setFinalizeSubcategoryId] = useState<string>("");
  const [finalizeEquipmentModelId, setFinalizeEquipmentModelId] = useState<string>("");
  const [linkedTicketId, setLinkedTicketId] = useState<string>("");
  // Qual protocolo aberto da conversa esta finalização fecha ("" = padrão, PROTOCOLO_NOVO = abre um novo).
  const [finalizeAlvo, setFinalizeAlvo] = useState<string>("");
  const [linkedTicketSearch, setLinkedTicketSearch] = useState<string>("");
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const [quickRepliesMenuOpen, setQuickRepliesMenuOpen] = useState(false);

  const [showTeDialog, setShowTeDialog] = useState(false);
  const [teData, setTeData] = useState<TesteEquipamentoData>(EMPTY_TESTE_EQUIPAMENTO);
  const [teProtocolo, setTeProtocolo] = useState<ProtocoloTeste | null>(null);
  // Termo aceito e conversa finalizada: oferece o envio ao Seu Instalador ali mesmo.
  const situacaoServicoFn = useServerFnSi(situacaoServicoDaConversa);
  const [siOferta, setSiOferta] = useState<{ prefill: TermPrefill; protocolo: string | null } | null>(null);
  const [siAberto, setSiAberto] = useState(false);
  const [teResultado, setTeResultado] = useState<ResultadoTeste>("");
  // Resultado do teste na plataforma (Systemsat/YUV/Movias), que entra nas notas do teste.
  const [teConsultaTexto, setTeConsultaTexto] = useState<string | null>(null);
  // Admin pode finalizar o teste sem protocolo, com observação obrigatória.
  const [teSemProtocolo, setTeSemProtocolo] = useState(false);
  const [teMotivoSemProtocolo, setTeMotivoSemProtocolo] = useState("");
  const [showLiberacaoDialog, setShowLiberacaoDialog] = useState(false);
  const [liberacaoItems, setLiberacaoItems] = useState<LiberacaoLineItem[]>([]);
  const [liberacaoDate, setLiberacaoDate] = useState<string>("");
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferSectorId, setTransferSectorId] = useState<string>("");
  const [transferUserId, setTransferUserId] = useState<string>("");
  const [showLinkTicketModal, setShowLinkTicketModal] = useState(false);
  const [linkTicketProtocol, setLinkTicketProtocol] = useState<string>("");
  const [changingCompany, setChangingCompany] = useState(false);
  const [linkingSubClient, setLinkingSubClient] = useState(false);
  const isMobile = useIsMobile();
  const [showLeftPanel, setShowLeftPanel] = useState(true);
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [headerExpanded, setHeaderExpanded] = useState(false);
  const aiChatEndRef = useRef<HTMLDivElement>(null);
  const lastIdentFormSeedRef = useRef<string>("");
  const queryClient = useQueryClient();

  // Auto-collapse side panels on mobile, expand right panel on desktop when a chat is opened
  useEffect(() => {
    if (isMobile) {
      // On small screens, hide the right panel by default to give chat full width
      setShowRightPanel(false);
    }
  }, [isMobile]);

  // On mobile, auto-close the chat list when a chat is selected so the chat takes full width
  useEffect(() => {
    if (isMobile && selectedChatId) {
      setShowLeftPanel(false);
    }
  }, [isMobile, selectedChatId]);

  // AI Assistant state
  const [aiMessages, setAiMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiEnabled, setAiEnabled] = useState<boolean>(true);

  // Load AI assistant enabled flag and subscribe to realtime changes,
  // so we can hide the IA panel and skip API calls when disabled.
  useEffect(() => {
    let active = true;
    (async () => {
      const { data } = await supabase
        .from("ai_assistant_config")
        .select("is_enabled, suggest_reply_enabled")
        .limit(1)
        .maybeSingle();
      if (active)
        setAiEnabled(((data as any)?.is_enabled ?? true) && ((data as any)?.suggest_reply_enabled ?? true));
    })();
    const channel = supabase
      .channel("central-ai-assistant-flag")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "ai_assistant_config" },
        (payload: any) => {
          const row = payload?.new;
          if (row && typeof row.is_enabled === "boolean") {
            setAiEnabled(row.is_enabled && row.suggest_reply_enabled !== false);
          }
        }
      )
      .subscribe();
    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, []);

  // Close actions menu when clicking outside
  useEffect(() => {
    if (!actionsOpen) return;
    const handle = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      // Ignore clicks inside portaled overlays (emoji picker, popovers, dialogs)
      if (
        target?.closest?.(
          "[data-radix-popper-content-wrapper],[data-radix-portal],[role='dialog'],.EmojiPickerReact"
        )
      ) {
        return;
      }
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setActionsOpen(false);
      }
    };

    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [actionsOpen]);

  // Load channels from DB
  const { data: channels = [] } = useQuery({
    queryKey: ["channels"],
    queryFn: async () => {
      const { data } = await (supabase as any).rpc("list_channels_safe");
      return ((data || []) as any[]).filter((c) => c.is_active);
    },
    enabled: isAuthenticated,
  });

  const search = useSearch({ strict: false }) as { chat?: string; channel?: string };
  useEffect(() => {
    if (channels.length > 0 && !selectedChannelId) {
      setSelectedChannelId(search.channel || channels[0].id);
    }
  }, [channels, selectedChannelId, search.channel]);

  useEffect(() => {
    if (search.chat && search.chat !== selectedChatId) {
      setSelectedChatId(search.chat);
      if (search.channel) setSelectedChannelId(search.channel);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.chat, search.channel]);

  const chatsListaRef = useRef<any[]>([]);
  // Na Central de Agendamento a lista junta os números; ao abrir a conversa, o canal passa a ser o dela.
  const selecionarConversa = useCallback(
    (id: string) => {
      if (modoAgendamento) {
        const c: any = chatsListaRef.current.find((x: any) => x.attendanceId === id);
        if (c?._channelId) setSelectedChannelId(c._channelId);
      }
      setSelectedChatId(id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [modoAgendamento],
  );
  const getAuthHeaders = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return { headers: { authorization: `Bearer ${session?.access_token}` } };
  }, []);

  // Channel connection status
  const { data: channelStatus } = useQuery({
    queryKey: ["channel-status", selectedChannelId],
    queryFn: async () => {
      if (!selectedChannelId) return null;
      try {
        return await getChannelStatus({
          data: { channelId: selectedChannelId },
          ...await getAuthHeaders(),
        });
      } catch {
        // Falha momentânea: mantém o último status conhecido.
        return queryClient.getQueryData(["channel-status", selectedChannelId]) ?? null;
      }
    },
    enabled: !!selectedChannelId && isAuthenticated,
    refetchInterval: 30000,
  });

  const isConnected = channelStatus?.status === "CONNECTED";

  // Fetch ALL open chats from all agents
  const { data: empresaDosCanais = {}, isSuccess: empresasCarregadas } = useQuery<Record<string, string>>({
    queryKey: ["channels-empresa"],
    enabled: isAuthenticated,
    queryFn: async () => {
      const { data } = await (supabase as any).rpc("list_channel_empresas");
      return Object.fromEntries(((data || []) as any[]).map((c) => [c.id, String(c.empresa || "").trim()]));
    },
  });
  const idsCanais = (channels as any[]).map((c: any) => c.id).join(",");
  // Conversa de outra empresa (ex.: Seu Instalador): cabeçalho e painel sem os itens da Online.
  const empresaDaConversa = empresaDosCanais[selectedChannelId] || "";
  const ehOutraEmpresa = !!empresaDaConversa;
  const { data: openChatsData, isLoading: chatsLoading, refetch: refetchChats } = useQuery({
    queryKey: modoAgendamento ? ["all-open-chats", "agendamento", idsCanais, JSON.stringify(empresaDosCanais)] : ["all-open-chats", selectedChannelId],
    queryFn: async () => {
      if (modoAgendamento) {
        // Central de Agendamento: uma lista só com todos os números. Da Online entram só as conversas do
        // setor Agendamento; do número de outra empresa (ex.: Seu Instalador), todas.
        const auth = await getAuthHeaders();
        const partes = await Promise.all(
          (channels as any[]).map(async (ch: any) => {
            try {
              const r = (await listAllOpenChats({ data: { channelId: ch.id }, ...auth })) as { chats: ChatItem[]; users: any[] };
              const empresa = empresaDosCanais[ch.id] || "";
              const chats = (r.chats || [])
                .filter((c: any) => empresa || /agend/i.test(String(c.currentSector?.description || "")))
                .map((c: any) => ({
                  ...c,
                  _channelId: ch.id,
                  currentSector: {
                    ...(c.currentSector || {}),
                    description: `${c.currentSector?.description || "Agendamento"} · ${empresa || "Online"}`,
                  },
                }));
              return { chats, users: r.users || [] };
            } catch {
              return { chats: [] as any[], users: [] as any[] };
            }
          }),
        );
        // Grupo com os dois números (Online e Seu Instalador) aparece uma vez só, pelo Seu Instalador.
        const chats = unificarGruposEntreEmpresas(
          partes.flatMap((p) => p.chats),
          (canalId) => empresaDosCanais[canalId] || "",
        )
          .map((c: any) =>
            c._tambemEm?.length
              ? {
                  ...c,
                  currentSector: {
                    ...(c.currentSector || {}),
                    description: `${c.currentSector?.description || ""} · também ${c._tambemEm.join(", ")}`,
                  },
                }
              : c,
          )
          .sort((a: any, b: any) =>
            new Date(b.lastMessage?.utcDhMessage || 0).getTime() - new Date(a.lastMessage?.utcDhMessage || 0).getTime(),
          );
        const vistos = new Set<string>();
        const users = partes.flatMap((p) => p.users).filter((u: any) => {
          const id = String(u?.id ?? "");
          if (vistos.has(id)) return false;
          vistos.add(id);
          return true;
        });
        return { chats, users, total: chats.length };
      }
      if (!selectedChannelId) return { chats: [], users: [], total: 0 };
      return await listAllOpenChats({
        data: { channelId: selectedChannelId },
        ...await getAuthHeaders(),
      }) as { chats: ChatItem[]; users: any[]; total: number };
    },
    enabled: isAuthenticated && (modoAgendamento ? (channels as any[]).length > 0 && empresasCarregadas : !!selectedChannelId),
    refetchInterval: 20000,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });

  const rawAllChats = openChatsData?.chats || [];
  chatsListaRef.current = rawAllChats;
  const gsystemUsers = openChatsData?.users || [];
  const onlineAgents = gsystemUsers.filter((u: any) => u.status === "ONLINE").length;

  // Fetch WhatsApp avatars from zapi_chats to enrich the list (GSystem often
  // returns "avatar-default"; fall back to the real photo captured via Z-API).
  const { data: avatarByPhone } = useQuery({
    queryKey: ["chat-avatars-by-phone", selectedChannelId],
    enabled: !!selectedChannelId && isAuthenticated,
    refetchInterval: 60000,
    staleTime: 60000,
    queryFn: async () => {
      if (!selectedChannelId) return {} as Record<string, string>;
      const { data } = await supabase
        .from("zapi_chats")
        .select("phone, contact_avatar")
        .eq("channel_id", selectedChannelId)
        .not("contact_avatar", "is", null);
      const map: Record<string, string> = {};
      (data || []).forEach((r: any) => {
        if (!r.contact_avatar) return;
        const digits = String(r.phone || "").replace(/\D/g, "");
        if (digits) map[digits] = r.contact_avatar as string;
      });
      return map;
    },
  });

  const chatsDoModo = rawAllChats;
  const allChats = useMemo(() => {
    const map = avatarByPhone || {};
    if (!Object.keys(map).length) return chatsDoModo;
    return chatsDoModo.map((c: any) => {
      const currentImg = c.linkImage || c.contact?.linkImage;
      if (currentImg && !String(currentImg).includes("avatar-default")) return c;
      const digits = String(c.contact?.number || c.contact?.secondaryName || "").replace(/\D/g, "");
      const found = digits ? map[digits] : undefined;
      if (!found) return c;
      return {
        ...c,
        linkImage: found,
        contact: { ...(c.contact || {}), linkImage: found },
      };
    });
  }, [chatsDoModo, avatarByPhone]);

  // Fetch SLA rules for time-based coloring
  const { data: slaRules = [] } = useQuery({
    queryKey: ["sla-rules"],
    queryFn: async () => {
      const { data } = await supabase
        .from("attendance_sla_rules")
        .select("*")
        .eq("is_active", true);
      return data || [];
    },
    enabled: isAuthenticated,
    staleTime: 60000,
  });

  // Helper to get SLA color based on total service time in minutes
  const getSlaColor = useCallback((chat: ChatItem) => {
    const totalSeconds = (chat.timeInManual || 0) + (chat.timeInWaiting || 0) + (chat.timeInAutomatic || 0) + (chat.timeInOutOfHour || 0);
    const totalMinutes = totalSeconds / 60;

    // Find matching SLA rule for the chat's sector
    const sectorName = chat.currentSector?.description || "";
    const rule = slaRules.find((r) => r.sector_name === sectorName) || slaRules[0];

    if (!rule) {
      // Default colors if no rule configured
      if (totalMinutes <= 5) return { bg: "#22c55e", text: "text-green-700", label: "green" };
      if (totalMinutes <= 15) return { bg: "#eab308", text: "text-yellow-700", label: "yellow" };
      if (totalMinutes <= 30) return { bg: "#f97316", text: "text-orange-700", label: "orange" };
      return { bg: "#ef4444", text: "text-red-700", label: "red" };
    }

    if (totalMinutes <= rule.green_limit_minutes) return { bg: rule.green_color, text: "", label: "green" };
    if (totalMinutes <= rule.yellow_limit_minutes) return { bg: rule.yellow_color, text: "", label: "yellow" };
    if (totalMinutes <= rule.orange_limit_minutes) return { bg: rule.orange_color, text: "", label: "orange" };
    return { bg: rule.red_color, text: "", label: "red" };
  }, [slaRules]);

  // ===== Attendance Events: SLA band-change pop-up for the responsible operator =====
  const { data: eventSettings } = useAttendanceEventSettings();
  const { data: myGsystemLink } = useQuery({
    queryKey: ["my-gsystem-link", user?.id],
    queryFn: async () => {
      if (!user?.id) return null;
      const { data } = await supabase
        .from("user_gsystem_links" as any)
        .select("gsystem_user_id")
        .eq("user_id", user.id)
        .maybeSingle();
      return (data as any) || null;
    },
    enabled: !!user?.id,
    staleTime: 300000,
  });

  const slaItems = useMemo(() => {
    return allChats.map((c: any) => {
      const band = getSlaColor(c).label;
      const assignedGsystemId = c.assignedUserId ? String(c.assignedUserId) : null;
      const isMine = !!assignedGsystemId && !!myGsystemLink?.gsystem_user_id &&
        String(myGsystemLink.gsystem_user_id) === assignedGsystemId;
      return {
        chatId: String(c.attendanceId),
        assignedUserId: assignedGsystemId,
        currentUserIsResponsible: isMine,
        band,
        contactName: c.description || c.secondaryDescription || "",
      };
    });
  }, [allChats, getSlaColor, myGsystemLink?.gsystem_user_id]);

  useSlaBandChangeNotifier(
    slaItems,
    !!eventSettings?.sla_band_change_enabled,
    !!eventSettings?.sla_band_change_sound,
  );

  const formatServiceTime = (chat: ChatItem) => {
    const totalSeconds = (chat.timeInManual || 0) + (chat.timeInWaiting || 0) + (chat.timeInAutomatic || 0) + (chat.timeInOutOfHour || 0);
    const mins = Math.floor(totalSeconds / 60);
    const secs = Math.round(totalSeconds % 60);
    if (mins >= 60) {
      const hrs = Math.floor(mins / 60);
      const remMins = mins % 60;
      return `${hrs}h${remMins > 0 ? ` ${remMins}m` : ""}`;
    }
    return mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
  };

  // Fetch sectors for filters
  const { data: sectorsData } = useQuery({
    queryKey: ["gsystem-sectors", selectedChannelId],
    queryFn: async () => {
      if (!selectedChannelId) return [];
      const result = await listSectors({
        data: { channelId: selectedChannelId },
        ...await getAuthHeaders(),
      });
      return Array.isArray(result) ? result : [];
    },
    enabled: !!selectedChannelId && isAuthenticated,
    staleTime: 60000,
  });
  const sectors = sectorsData || [];

  // Categorias do nosso catálogo (Configurações > Encaminhamento), sincronizado com o GSystem
  const { data: tiposPendencia = [], isError: tiposPendenciaError } = useTicketCategories({ enabled: isAuthenticated });

  // Sub-itens (locais) — filtrados pela categoria GSystem selecionada na finalização
  const { data: finalizeSubcategoriesAll = [] } = useQuery({
    queryKey: ["ticket-subcategories-active-central"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ticket_subcategories")
        .select("id, name, category_key, is_active")
        .eq("is_active", true);
      if (error) throw error;
      return data || [];
    },
    enabled: isAuthenticated,
    staleTime: 60_000,
  });
  const finalizeSubcategoryOptions = (finalizeSubcategoriesAll as any[]).filter(
    (s) => s.category_key === finalizeTipoPendencia,
  );
  const { models: finalizeEquipmentModels, isFallback: finalizeEquipmentModelsFallback } =
    useSubcategoryEquipmentModelsWithFallback(finalizeSubcategoryId || null);
  useEffect(() => {
    setFinalizeSubcategoryId("");
    setFinalizeEquipmentModelId("");
  }, [finalizeTipoPendencia]);
  useEffect(() => {
    setFinalizeEquipmentModelId("");
  }, [finalizeSubcategoryId]);


  const { data: teSettings } = useTesteEquipamentoSettings();









  const { data: gsystemUsersList = [] } = useQuery({
    queryKey: ["gsystem-users-list", selectedChannelId],
    queryFn: async () => {
      if (!selectedChannelId) return [];
      try {
        const result = await listGSystemUsers({
          data: { channelId: selectedChannelId },
          ...await getAuthHeaders(),
        });
        return Array.isArray(result) ? result : [];
      } catch {
        return [];
      }
    },
    enabled: !!selectedChannelId && isAuthenticated,
    staleTime: 30000,
    refetchInterval: 60000,
  });

  const filteredChats = allChats.filter((chat) => {
    // Search filter (name + phone)
    if (searchTerm) {
      const name = (chat.description || chat.contact?.name || chat.contact?.number || "").toLowerCase();
      const phone = (chat.contact?.number || chat.contact?.secondaryName || "").toLowerCase();
      if (!name.includes(searchTerm.toLowerCase()) && !phone.includes(searchTerm.toLowerCase())) return false;
    }
    // Clientes × internos × fornecedores
    if (!passaFiltroContato(contatoFilter, situacaoDaConversa((chat as any).interno, (chat as any).internoMotivo))) return false;
    // Status filter
    if (statusFilter !== "all") {
      const statusNum = parseInt(statusFilter);
      if (chat.status !== statusNum) return false;
    }
    // Sector filter (multi-select)
    if (sectorFilter.length > 0) {
      const sId = chat.currentSector?.id;
      const sDesc = chat.currentSector?.description;
      if (!sectorFilter.includes(sId) && !sectorFilter.includes(sDesc)) return false;
    }
    // Agent filter (multi-select)
    if (agentFilter.length > 0) {
      const aId = chat.currentUser?.id;
      const aName = chat._agentName;
      if (!agentFilter.includes(aId) && !agentFilter.includes(aName)) return false;
    }
    return true;
  });

  // Fetch selected chat details with messages (polling)
  const { data: chatDetail } = useQuery({
    queryKey: ["chat-detail", selectedChannelId, selectedChatId],
    queryFn: async () => {
      if (!selectedChannelId || !selectedChatId) return null;
      try {
        return await getChatDetail({
          data: { channelId: selectedChannelId, chatId: selectedChatId },
          ...await getAuthHeaders(),
        }) as ChatItem;
      } catch {
        return null;
      }
    },
    enabled: !!selectedChannelId && !!selectedChatId && isAuthenticated,
    refetchInterval: 5000,
  });

  // Fetch ALL messages via dedicated messages endpoint
  const { data: fullMessagesResult } = useQuery({
    queryKey: ["chat-messages", selectedChannelId, selectedChatId],
    queryFn: async () => {
      if (!selectedChannelId || !selectedChatId) return { messages: [] as GMessage[], hasMore: false };
      try {
        const result: any = await getChatMessages({
          data: { channelId: selectedChannelId, chatId: selectedChatId },
          ...await getAuthHeaders(),
        });
        const msgs = Array.isArray(result) ? result : (result?.data || result?.messages || []);
        const arr = Array.isArray(msgs) ? msgs as GMessage[] : [];
        const hasMore = !!(result && typeof result === "object" && (result as any).hasMore);
        return { messages: arr, hasMore };
      } catch {
        return { messages: [] as GMessage[], hasMore: false };
      }
    },
    enabled: !!selectedChannelId && !!selectedChatId && isAuthenticated,
    refetchInterval: 5000,
  });
  const fullMessages = fullMessagesResult?.messages;
  const initialHasMore = !!fullMessagesResult?.hasMore;

  // Older messages loaded on demand via "Load older" button (pagination).
  // Reset when the user switches chats.
  const [olderMessages, setOlderMessages] = useState<GMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  useEffect(() => {
    setOlderMessages([]);
    setOlderHasMore(null);
    setIsLoadingOlder(false);
  }, [selectedChatId]);

  // Use dedicated messages endpoint; fall back to chatDetail.messages
  const liveMessages = (fullMessages && fullMessages.length > 0)
    ? fullMessages
    : (chatDetail?.messages || []);
  const messages = olderMessages.length > 0 ? [...olderMessages, ...liveMessages] : liveMessages;
  const hasOlder = olderHasMore !== null ? olderHasMore : initialHasMore;

  const loadOlderMessages = useCallback(async () => {
    if (!selectedChannelId || !selectedChatId || isLoadingOlder) return;
    const oldest = messages[0] as any;
    const before = oldest?.utcDhMessage;
    if (!before) return;
    setIsLoadingOlder(true);
    try {
      const result: any = await getChatMessages({
        data: { channelId: selectedChannelId, chatId: selectedChatId, before, limit: 500 },
        ...await getAuthHeaders(),
      });
      const msgs = Array.isArray(result) ? result : (result?.data || result?.messages || []);
      const arr = Array.isArray(msgs) ? msgs as GMessage[] : [];
      setOlderMessages((prev) => [...arr, ...prev]);
      setOlderHasMore(!!(result && typeof result === "object" && (result as any).hasMore));
    } catch {
      setOlderHasMore(false);
    } finally {
      setIsLoadingOlder(false);
    }
  }, [selectedChannelId, selectedChatId, isLoadingOlder, messages]);

  // Detect plates in messages
  const detectedPlates = useMemo(() => detectPlates(messages), [messages]);

  // Auto-set plate from detection — only once per chat, so o usuário
  // pode limpar/editar o campo (inclusive deixar em branco) sem que a
  // detecção automática re-preencha em seguida.
  const plateAutoAppliedRef = useRef<string | null>(null);
  useEffect(() => {
    if (
      detectedPlates.length > 0 &&
      !ticketPlate &&
      plateAutoAppliedRef.current !== selectedChatId
    ) {
      plateAutoAppliedRef.current = selectedChatId;
      setTicketPlate(detectedPlates[detectedPlates.length - 1]);
    }
  }, [detectedPlates, ticketPlate, selectedChatId]);

  // Reset plate when changing chat
  useEffect(() => {
    setTicketPlate("");
    setPlacasExtras([]);
    setVariosChamados(false);
    setReplyingTo(null);
    plateAutoAppliedRef.current = null;
  }, [selectedChatId]);


  // Company lookup by contact phone
  const contactPhone = chatDetail?.contact?.number || chatDetail?.contact?.secondaryName || "";

  // Local Z-API chat row for this conversation (used for tags + whisper persistence + typing indicator)
  const { data: localZapiChat } = useQuery({
    queryKey: ["zapi-chat-row", selectedChannelId, contactPhone],
    queryFn: async () => {
      if (!selectedChannelId || !contactPhone) return null;
      const { data } = await supabase
        .from("zapi_chats")
        .select("id, tags, bot_state, assigned_to")
        .eq("channel_id", selectedChannelId)
        .eq("phone", contactPhone)
        .maybeSingle();
      return data;
    },
    enabled: !!selectedChannelId && !!contactPhone && isAuthenticated,
    refetchInterval: 5000,
  });

  // Groups list for the "Grupos" tab in the new chat modal
  const { data: groupsList = [], isLoading: loadingGroups } = useQuery({
    queryKey: ["zapi-groups-list", selectedChannelId],
    queryFn: async () => {
      if (!selectedChannelId) return [] as any[];
      const { data } = await supabase
        .from("zapi_chats")
        .select("id, contact_name, contact_avatar, phone, last_message_at, last_message_preview")
        .eq("channel_id", selectedChannelId)
        .or("phone.ilike.%-%,phone.ilike.%@g.us%")
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(500);
      return data || [];
    },
    enabled: !!selectedChannelId && isAuthenticated && showNewChatModal && newChatTab === "groups",
    staleTime: 30_000,
  });



  // Contact "typing..." indicator from Z-API presence webhook (stored in zapi_chats.bot_state)
  const isContactTyping = !!(localZapiChat?.bot_state as any)?.is_typing;

  // Nome do operador atualmente atribuído ao chat (exibido no header)
  const assignedOperatorId = (localZapiChat as any)?.assigned_to || null;
  const { data: assignedOperator } = useQuery({
    queryKey: ["assigned-operator-name", assignedOperatorId],
    queryFn: async () => {
      if (!assignedOperatorId) return null;
      const { data } = await supabase
        .from("profiles")
        .select("name")
        .eq("user_id", assignedOperatorId)
        .maybeSingle();
      return data?.name || null;
    },
    enabled: !!assignedOperatorId,
    staleTime: 60_000,
  });

  // Wire realtime updates for chat list and current chat messages
  useZapiRealtime({ channelId: selectedChannelId, chatId: localZapiChat?.id });

  // Helper: normalize phone to last 10-11 digits for reliable matching
  const normalizePhone = useCallback((phone: string) => {
    const digits = phone.replace(/\D/g, "");
    // Brazilian phones: 10 or 11 digits (DDD + number), possibly prefixed with country code 55
    return digits.length > 11 ? digits.slice(-11) : digits;
  }, []);

  const phonesMatch = useCallback((a: string, b: string) => {
    const na = normalizePhone(a);
    const nb = normalizePhone(b);
    if (!na || !nb) return false;
    return na === nb || na.endsWith(nb) || nb.endsWith(na);
  }, [normalizePhone]);


  const { data: companyLookup, isFetched: companyLookupFetched } = useQuery({
    queryKey: ["company-lookup", contactPhone, selectedChatId],
    queryFn: async () => {
      if (!contactPhone) return null;

      // Candidate phones: the WhatsApp number plus the phone saved on the chat
      // (covers internal WhatsApp codes that are not real numbers).
      const candidates = new Set<string>([contactPhone.replace(/\D/g, "")]);
      if (selectedChatId) {
        const { data: chatRow } = await supabase
          .from("zapi_chats")
          .select("phone")
          .eq("id", selectedChatId)
          .maybeSingle();
        const p = String((chatRow as any)?.phone || "").replace(/\D/g, "");
        if (p) candidates.add(p);
      }
      const variants = new Set<string>();
      for (const c of candidates) {
        if (!c) continue;
        const local = normalizePhone(c);
        variants.add(c);
        variants.add(local);
        variants.add(`55${local}`);
        // with/without the mobile 9th digit
        if (local.length === 11) variants.add(local.slice(0, 2) + local.slice(3));
        if (local.length === 10) variants.add(local.slice(0, 2) + "9" + local.slice(2));
      }
      for (const v of [...variants]) if (v.length === 10 || v.length === 11) variants.add(`55${v}`);

      // 1. Check company_phones table (filtered query, no full-table scan)
      const { data: phoneLinks } = await supabase
        .from("company_phones")
        .select("company_id, phone_number")
        .in("phone_number", [...variants].filter(Boolean));

      const phoneMatch = phoneLinks?.[0];

      // 2. If no phone link, check previous tickets with same contact_phone that have a company_id
      let companyId = phoneMatch?.company_id;

      if (!companyId) {
        const { data: prevTickets } = await supabase
          .from("service_tickets")
          .select("company_id, contact_phone")
          .not("company_id", "is", null)
          .not("contact_phone", "is", null)
          .order("created_at", { ascending: false })
          .limit(200);

        const ticketMatch = prevTickets?.find((t) =>
          t.contact_phone && t.company_id && phonesMatch(t.contact_phone, contactPhone)
        );
        companyId = ticketMatch?.company_id ?? undefined;
      }

      if (!companyId) return null;

      const { data: company } = await supabase
        .from("companies")
        .select("*")
        .eq("id", companyId)
        .single();

      return company;
    },
    enabled: !!contactPhone && isAuthenticated,
  });

  // Plataformas vinculadas ao cliente
  const { data: companyPlatforms = [] } = useQuery({
    queryKey: ["chat-company-platforms", companyLookup?.id],
    queryFn: async () => {
      if (!companyLookup?.id) return [] as { id: string; name: string }[];
      const { data } = await supabase
        .from("company_platforms")
        .select("platform_id, platforms(id, name)")
        .eq("company_id", companyLookup.id);
      return ((data as any[]) || [])
        .map((r) => r.platforms)
        .filter(Boolean) as { id: string; name: string }[];
    },
    enabled: !!companyLookup?.id && isAuthenticated,
  });


  // Sub-client lookup by phone
  const { data: subClientLookup, isFetched: subClientLookupFetched } = useQuery({
    queryKey: ["sub-client-lookup", contactPhone],
    queryFn: async () => {
      if (!contactPhone) return null;
      const { data: subClients } = await supabase
        .from("sub_clients")
        .select("*, companies(name)");
      if (!subClients) return null;
      const match = subClients.find((s: any) => phonesMatch(s.phone, contactPhone));
      return match || null;
    },
    enabled: !!contactPhone && isAuthenticated,
  });

  // Identification modal explicit open state
  const [identModalDismissed, setIdentModalDismissed] = useState<Record<string, boolean>>({});
  const [identModalOpen, setIdentModalOpen] = useState(false);


  // Identification modal form state
  const [identTab, setIdentTab] = useState<"vincular" | "subcliente" | "vincular-sub" | "crm" | "tecnico">("vincular");
  const [technicianForm, setTechnicianForm] = useState<{ name: string; phone: string; address: string; city_state: string; notes: string }>({ name: "", phone: "", address: "", city_state: "", notes: "" });
  type IdentContractItem = { categoryId: string; quantity: number; activationValue: number; monthlyValue: number };
  const [identForm, setIdentForm] = useState<{ name: string; phone: string; email: string; notes: string; companyId: string; contactType: "PF" | "PJ" | "FORN"; categoryId: string; cnpj: string; companyNameInput: string; items: IdentContractItem[]; referralId: string; supplierCategory: string }>({ name: "", phone: "", email: "", notes: "", companyId: "", contactType: "PF", categoryId: "", cnpj: "", companyNameInput: "", items: [], referralId: "", supplierCategory: "" });
  const [companySearch, setCompanySearch] = useState("");
  const [subClientSearch, setSubClientSearch] = useState("");
  const [crmCategoryDraft, setCrmCategoryDraft] = useState("");
  const [editingCrmCategoryId, setEditingCrmCategoryId] = useState<string | null>(null);
  const [editingCrmCategoryName, setEditingCrmCategoryName] = useState("");

  // Inline edit for contact name in the "Contato" tab
  const [editingContactName, setEditingContactName] = useState(false);
  const [contactNameDraft, setContactNameDraft] = useState("");
  const [savingContactName, setSavingContactName] = useState(false);

  // Inline edit for contact phone
  const [editingContactPhone, setEditingContactPhone] = useState(false);
  const [contactPhoneDraft, setContactPhoneDraft] = useState("");
  const [savingContactPhone, setSavingContactPhone] = useState(false);

  const handleSaveContactPhone = async () => {
    if (!selectedChatId) return;
    const digits = withBrazilianDdi(contactPhoneDraft);
    if (digits.length < 12) {
      toast.error("Informe um telefone válido (DDD + número)");
      return;
    }
    setSavingContactPhone(true);
    try {
      const { error } = await supabase
        .from("zapi_chats")
        .update({ phone: digits } as any)
        .eq("id", selectedChatId);
      if (error) throw error;
      toast.success("Telefone do contato atualizado");
      setEditingContactPhone(false);
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["all-open-chats", selectedChannelId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-chats", selectedChannelId] });
    } catch (e: any) {
      toast.error(e?.message || "Erro ao atualizar telefone");
    } finally {
      setSavingContactPhone(false);
    }
  };

  const handleSaveContactName = async () => {
    if (!selectedChatId) return;
    const newName = contactNameDraft.trim();
    if (!newName) {
      toast.error("O nome não pode ficar vazio");
      return;
    }
    if (newName.length > 120) {
      toast.error("Nome muito longo (máx. 120 caracteres)");
      return;
    }
    setSavingContactName(true);
    try {
      const { error } = await supabase
        .from("zapi_chats")
        .update({ contact_name: newName })
        .eq("id", selectedChatId);
      if (error) throw error;
      toast.success("Nome do contato atualizado");
      setEditingContactName(false);
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["all-open-chats", selectedChannelId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-chats", selectedChannelId] });
    } catch (e: any) {
      toast.error(e?.message || "Erro ao atualizar nome");
    } finally {
      setSavingContactName(false);
    }
  };

  // Seed identification form only once per selected chat to avoid resets during polling
  useEffect(() => {
    if (!selectedChatId || !chatDetail) return;

    const seedKey = `${selectedChatId}:${contactPhone}`;
    if (lastIdentFormSeedRef.current === seedKey) return;

    setIdentForm({
      name: chatDetail.contact?.name || chatDetail.description || "",
      phone: contactPhone || "",
      email: "",
      notes: "",
      companyId: "",
      contactType: "PF",
      categoryId: "",
      cnpj: "",
      companyNameInput: "",
      items: [],
      referralId: "",
      supplierCategory: "",
    });
    setIdentTab("vincular");
    setChangingCompany(false);
    lastIdentFormSeedRef.current = seedKey;
  }, [selectedChatId, chatDetail, contactPhone]);

  const getSelectedCompany = (selectedValue: string) => {
    return allCompanies.find((company: any) => company.value === selectedValue) ?? null;
  };

  // ------- Chat technicians (vinculados ao telefone do chat) -------
  const techPhoneKey = (contactPhone || "").replace(/\D/g, "");
  const chatTechniciansQuery = useQuery({
    queryKey: ["chat-technicians", techPhoneKey],
    queryFn: async () => {
      if (!techPhoneKey) return [];
      const { data, error } = await supabase
        .from("chat_technicians" as any)
        .select("*")
        .eq("contact_phone", techPhoneKey)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data || []) as any[];
    },
    enabled: !!techPhoneKey && isAuthenticated,
    staleTime: 30_000,
  });

  const createTechnicianMutation = useMutation({
    mutationFn: async () => {
      const name = technicianForm.name.trim();
      if (!name) throw new Error("Informe o nome do técnico");
      if (name.length > 120) throw new Error("Nome muito longo (máx. 120)");
      if (!techPhoneKey) throw new Error("Telefone do contato inválido");
      const payload = {
        contact_phone: techPhoneKey,
        name,
        phone: technicianForm.phone.trim() ? withBrazilianDdi(technicianForm.phone) : null,
        address: technicianForm.address.trim() || null,
        city_state: technicianForm.city_state.trim() || null,
        notes: technicianForm.notes.trim() || null,
        created_by: user?.id || null,
        created_by_name: profile?.name || user?.email || null,
        updated_by: user?.id || null,
        updated_by_name: profile?.name || user?.email || null,
      };
      const { error } = await supabase.from("chat_technicians" as any).insert(payload as any);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Técnico cadastrado");
      setTechnicianForm({ name: "", phone: "", address: "", city_state: "", notes: "" });
      queryClient.invalidateQueries({ queryKey: ["chat-technicians", techPhoneKey] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao cadastrar técnico"),
  });

  const deleteTechnicianMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("chat_technicians" as any).delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Técnico removido");
      queryClient.invalidateQueries({ queryKey: ["chat-technicians", techPhoneKey] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao remover"),
  });


  // Create sub-client mutation
  const createSubClientMutation = useMutation({
    mutationFn: async () => {
      if (!identForm.companyId || !identForm.name) throw new Error("Preencha nome e empresa");
      const selectedCompany = getSelectedCompany(identForm.companyId);
      if (!selectedCompany) throw new Error("Empresa pai não encontrada");

      await createSubClientWithParentCompany({
        data: {
          companyName: selectedCompany.name,
          companyCnpj: selectedCompany.cnpj || undefined,
          name: identForm.name,
          phone: withBrazilianDdi(identForm.phone || contactPhone),
          email: identForm.email || undefined,
          notes: identForm.notes || undefined,
          ticketId: currentTicket?.id,
          originalPhone: contactPhone || undefined,
        },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: async () => {
      toast.success("Sub-cliente cadastrado com sucesso");
      setIdentModalOpen(false);
      setIdentModalDismissed((prev) => ({ ...prev, [selectedChatId]: true }));
      queryClient.invalidateQueries({ queryKey: ["sub-client-lookup"] });
      queryClient.invalidateQueries({ queryKey: ["company-lookup"] });
      await refetchTicket();
      retryPendenciaCreation();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao cadastrar sub-cliente"),
  });

  // CRM categories (for PJ)
  const { data: crmCategories = [] } = useQuery({
    queryKey: ["crm-categories"],
    queryFn: async () => {
      const { data } = await supabase.from("crm_categories").select("id, name").order("name");
      return data || [];
    },
    staleTime: 60_000,
  });

  const createCrmCategoryMutation = useMutation({
    mutationFn: async () => {
      const name = crmCategoryDraft.trim();
      if (!name) throw new Error("Informe o nome da categoria");
      const { error } = await supabase.from("crm_categories").insert({ name, description: "" });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Categoria criada");
      setCrmCategoryDraft("");
      queryClient.invalidateQueries({ queryKey: ["crm-categories"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao criar categoria"),
  });

  const updateCrmCategoryMutation = useMutation({
    mutationFn: async () => {
      const name = editingCrmCategoryName.trim();
      if (!editingCrmCategoryId || !name) throw new Error("Informe o nome da categoria");
      const { error } = await supabase.from("crm_categories").update({ name }).eq("id", editingCrmCategoryId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Categoria atualizada");
      setEditingCrmCategoryId(null);
      setEditingCrmCategoryName("");
      queryClient.invalidateQueries({ queryKey: ["crm-categories"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao atualizar categoria"),
  });

  const deleteCrmCategoryMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("crm_categories").delete().eq("id", id);
      if (error) throw error;
      return id;
    },
    onSuccess: (id) => {
      toast.success("Categoria removida");
      if (identForm.categoryId === id) setIdentForm((f) => ({ ...f, categoryId: "" }));
      queryClient.invalidateQueries({ queryKey: ["crm-categories"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao remover categoria"),
  });

  // Create CRM contact mutation
  const createCrmContactMutation = useMutation({
    mutationFn: async () => {
      if (!identForm.name) throw new Error("Preencha o nome");
      if (identForm.contactType === "FORN" && !identForm.supplierCategory.trim()) {
        throw new Error("Informe a categoria do fornecedor");
      }
      const selectedCompany = identForm.companyId ? getSelectedCompany(identForm.companyId) : null;

      await createCrmContactWithCompany({
        data: {
          companyName: selectedCompany?.name || identForm.companyNameInput || undefined,
          companyCnpj: selectedCompany?.cnpj || identForm.cnpj || undefined,
          name: identForm.name,
          phone: withBrazilianDdi(identForm.phone || contactPhone),
          email: identForm.email || undefined,
          notes: identForm.notes || undefined,
          ticketId: currentTicket?.id,
          contactType: identForm.contactType,
          categoryId: identForm.contactType === "PJ" ? (identForm.categoryId || undefined) : undefined,
          referralId: identForm.referralId || undefined,
          contractItems: identForm.contactType === "PJ" ? identForm.items.filter(i => i.categoryId) : undefined,
          supplierCategory: identForm.contactType === "FORN" ? identForm.supplierCategory.trim() : undefined,
        },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: async () => {
      toast.success("Contato CRM cadastrado com sucesso");
      setIdentModalOpen(false);
      setIdentModalDismissed((prev) => ({ ...prev, [selectedChatId]: true }));
      queryClient.invalidateQueries({ queryKey: ["crm-contact-lookup"] });
      queryClient.invalidateQueries({ queryKey: ["company-lookup"] });
      await refetchTicket();
      retryPendenciaCreation();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao cadastrar contato CRM"),
  });

  // Link company directly (for "vincular" tab)
  const linkCompanyDirectMutation = useMutation({
    mutationFn: async (selectedValue: string) => {
      const selectedCompany = getSelectedCompany(selectedValue);
      if (!selectedCompany) throw new Error("Empresa não encontrada");

      const res = await linkPhoneToCompany({
        data: {
          companyName: selectedCompany.name,
          companyCnpj: selectedCompany.cnpj || undefined,
          phone: contactPhone,
          contactName: chatDetail?.contact?.name || chatDetail?.description || undefined,
          ticketId: currentTicket?.id,
        },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: async () => {
      toast.success("Número vinculado à empresa");
      setIdentModalOpen(false);
      setIdentModalDismissed((prev) => ({ ...prev, [selectedChatId]: true }));
      queryClient.invalidateQueries({ queryKey: ["company-lookup"] });
      await refetchTicket();
      retryPendenciaCreation();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao vincular"),
  });

  // Service ticket for this attendance
  const { data: currentTicket, refetch: refetchTicket, isFetched: currentTicketFetched } = useQuery({
    queryKey: ["service-ticket", selectedChatId],
    queryFn: async () => {
      if (!selectedChatId) return null;
      const { data: raw } = await supabase
        .from("service_tickets")
        .select("*")
        .eq("attendance_id", selectedChatId)
        .neq("status", "finalizado")
        .order("created_at", { ascending: false })
        .limit(10);
      const data = (raw || []).filter((t: any) => !isRoutedTeTicket(t));
      return data.length > 0 ? data[0] : null;
    },
    enabled: !!selectedChatId && isAuthenticated,
  });

  // Todos os protocolos abertos desta conversa: um contato pode ter vários ao mesmo tempo
  // (ex.: retirada agendada + uma dúvida de hoje); na finalização o operador escolhe qual fecha.
  const { data: chatOpenTickets = [] } = useQuery({
    queryKey: ["service-tickets-abertos-conversa", selectedChatId],
    queryFn: async () => {
      if (!selectedChatId) return [];
      const { data: raw } = await supabase
        .from("service_tickets")
        .select("*")
        .eq("attendance_id", selectedChatId)
        .neq("status", "finalizado")
        .order("created_at", { ascending: false })
        .limit(20);
      return (raw || []).filter((t: any) => !isRoutedTeTicket(t)) as any[];
    },
    enabled: !!selectedChatId && isAuthenticated,
  });
  const alvoPadraoFinalizar = protocoloPadraoAoFinalizar(chatOpenTickets as any[], Date.now());
  const alvoFinalizar =
    finalizeAlvo && (finalizeAlvo === PROTOCOLO_NOVO || (chatOpenTickets as any[]).some((t) => t.id === finalizeAlvo))
      ? finalizeAlvo
      : alvoPadraoFinalizar;

  // Company linked directly to the open ticket (fallback when phone lookup fails)
  const { data: ticketCompanyLookup } = useQuery({
    queryKey: ["ticket-company-lookup", currentTicket?.company_id],
    queryFn: async () => {
      if (!currentTicket?.company_id) return null;
      const { data } = await supabase
        .from("companies")
        .select("*")
        .eq("id", currentTicket.company_id)
        .single();
      return data ?? null;
    },
    enabled: !!currentTicket?.company_id && !companyLookup && isAuthenticated,
  });

  // Resolved company for the side panel: phone match wins, ticket link as fallback
  const companyPanelData = (companyLookup ?? ticketCompanyLookup ?? null) as typeof companyLookup;

// CRM contact lookup by phone (also checks ticket's corrected phone)
  const { data: crmContactLookup, isFetched: crmContactLookupFetched } = useQuery({
    queryKey: ["crm-contact-lookup", contactPhone, currentTicket?.contact_phone],
    queryFn: async () => {
      const phones = [contactPhone, currentTicket?.contact_phone].filter(Boolean) as string[];
      if (phones.length === 0) return null;
      const { data: contacts } = await supabase
        .from("crm_contacts")
        .select("*, companies(name)");
      if (!contacts) return null;
      const match = contacts.find((c: any) =>
        phones.some((p) => phonesMatch(c.phone, p))
      );
      return match || null;
    },
    enabled: (!!contactPhone || !!currentTicket?.contact_phone) && !companyLookup && !subClientLookup && isAuthenticated,
  });

  // Group chats never require client identification
  const isGroup = isGroupChat(chatDetail);

  // Identification modal — only for contacts without any existing link (and not groups).
  // Wait for ALL lookups to settle before deciding (otherwise modal flashes open while data loads).
  const lookupsReady = companyLookupFetched && subClientLookupFetched && crmContactLookupFetched && currentTicketFetched;
  const hasTechnicianRegistered = ((chatTechniciansQuery.data as any[]) || []).length > 0;
  const isUnidentified = lookupsReady && !isGroup && !!chatDetail && !!contactPhone && !companyLookup && !subClientLookup && !crmContactLookup && !currentTicket?.company_id && !hasTechnicianRegistered;

  // Identification modal is no longer auto-opened on chat start.
  // It is now triggered when the operator clicks "Finalizar" on an unidentified contact.

  // Tickets em aberto da mesma empresa — para vincular a finalização a um protocolo existente
  const { data: openCompanyTickets = [] } = useQuery({
    queryKey: ["open-company-tickets", companyLookup?.id, currentTicket?.id, showFinalizeConfirm],
    queryFn: async () => {
      if (!companyLookup?.id) return [] as any[];
      const { data } = await supabase
        .from("service_tickets")
        .select("id, attendance_id, plate, category, subcategory_name, created_at, opened_by, status, profiles:opened_by(name)")
        .eq("company_id", companyLookup.id)
        .neq("status", "finalizado")
        .order("created_at", { ascending: false })
        .limit(20);
      const list = (data || []) as any[];
      return currentTicket?.id ? list.filter((t) => t.id !== currentTicket.id) : list;
    },
    enabled: !!companyLookup?.id && showFinalizeConfirm && isAuthenticated,
  });



  const retryPendenciaCreation = useCallback(async () => {
    const ticket = currentTicket;
    if (!ticket || ticket.pendencia_key || !selectedChatId) return;
    try {
      const authHeaders = await getAuthHeaders();
      const { data: freshTicket } = await supabase
        .from("service_tickets")
        .select("*")
        .eq("id", ticket.id)
        .single();
      if (!freshTicket || freshTicket.pendencia_key) return;

      const pendResult = await createPendenciaFromAtendimento({
        data: {
          attendanceId: selectedChatId,
          contactPhone: contactPhone || undefined,
          contactName: chatDetail?.contact?.name || chatDetail?.description || undefined,
          companyId: freshTicket.company_id || undefined,
          plate: freshTicket.plate || ticketPlate || undefined,
        },
        ...authHeaders,
      });

      if (pendResult?.success && pendResult.pendenciaKey) {
        await supabase
          .from("service_tickets")
          .update({ pendencia_key: pendResult.pendenciaKey } as any)
          .eq("id", ticket.id);
        console.log("[Retry] Pendência created:", pendResult.pendenciaKey);
        toast.success("Pendência criada no GSystem");
        refetchTicket();
      } else {
        console.warn("[Retry] Pendência creation failed:", pendResult?.message);
      }
    } catch (err: any) {
      console.error("[Retry] Error creating pendência:", err.message);
    }
  }, [currentTicket, selectedChatId, contactPhone, chatDetail, ticketPlate, getAuthHeaders, refetchTicket]);


  const createTicketMutation = useMutation({
    mutationFn: async () => {
      if (!selectedChatId || !chatDetail) return;
      const { data: existingRaw } = await supabase
        .from("service_tickets")
        .select("id, category, notes")
        .eq("attendance_id", selectedChatId)
        .neq("status", "finalizado")
        .limit(10);
      const existing = (existingRaw || []).filter((t: any) => !isRoutedTeTicket(t));
      if (existing.length > 0) return;

      const { data: sess } = await supabase.auth.getSession();
      const { data: ticket, error } = await supabase.from("service_tickets").insert({
        attendance_id: selectedChatId,
        channel_id: selectedChannelId || null,
        company_id: companyLookup?.id || null,
        contact_phone: contactPhone || null,
        contact_name: chatDetail.contact?.name || chatDetail.description || null,
        plate: ticketPlate || null,
        status: "aberto" as const,
        opened_by: sess.session?.user?.id || null,
      }).select("id").single();

      if (error) {
        console.error("[Ticket] Error creating ticket:", error.message);
        return;
      }

      // Create pendência in GSystem
      try {
        const authHeaders = await getAuthHeaders();
        const pendResult = await createPendenciaFromAtendimento({
          data: {
            attendanceId: selectedChatId,
            contactPhone: contactPhone || undefined,
            contactName: chatDetail.contact?.name || chatDetail.description || undefined,
            companyId: companyLookup?.id || undefined,
            subClientId: subClientLookup?.id || undefined,
            crmContactId: crmContactLookup?.id || undefined,
            plate: ticketPlate || undefined,
          },
          ...authHeaders,
        });

        if (pendResult?.success && pendResult.pendenciaKey && ticket?.id) {
          await supabase
            .from("service_tickets")
            .update({ pendencia_key: pendResult.pendenciaKey } as any)
            .eq("id", ticket.id);
          console.log("[Ticket] Pendência created:", pendResult.pendenciaKey);
        } else {
          console.warn("[Ticket] Pendência creation failed:", pendResult?.message);
        }
      } catch (err: any) {
        console.error("[Ticket] Error creating pendência:", err.message);
      }
    },
    onSuccess: () => refetchTicket(),
  });

  // NOTE: Tickets are no longer auto-created when a chat is opened.
  // The atendimento (service_ticket) is created on demand only when the chat
  // is finalized (see finalizeMutation around line ~1349). This keeps the
  // "Atendimentos" list clean of in-progress conversations.
  // The createTicketMutation above is still available if a manual trigger is added later.

  // Update ticket plate
  const updatePlateMutation = useMutation({
    mutationFn: async (plate: string) => {
      if (!currentTicket) return;
      await supabase
        .from("service_tickets")
        .update({ plate: plate || null })
        .eq("id", currentTicket.id);
    },
    onSuccess: () => {
      refetchTicket();
      toast.success("Placa atualizada");
    },
  });

  // Plate history: other tickets with same plate
  const activePlate = currentTicket?.plate || ticketPlate;
  const { data: plateHistory = [] } = useQuery({
    queryKey: ["plate-history", activePlate],
    queryFn: async () => {
      if (!activePlate) return [];
      const { data } = await supabase
        .from("service_tickets")
        .select("*, companies(name)")
        .eq("plate", activePlate)
        .neq("attendance_id", selectedChatId)
        .order("created_at", { ascending: false })
        .limit(20);
      return data || [];
    },
    enabled: !!activePlate && isAuthenticated,
  });

  // Contact history: tickets for this contact phone (regardless of plate)
  const { data: contactHistory = [] } = useQuery({
    queryKey: ["contact-history", contactPhone, selectedChatId],
    queryFn: async () => {
      if (!contactPhone) return [];
      const clean = normalizePhone(contactPhone);
      if (!clean) return [];
      // Match on the last 8 digits (subscriber number) to be tolerant of
      // historic data saved with/without the country code 55 and with/without
      // the mobile "9" prefix (e.g. 5531994730315 vs 553194730315).
      const tail = clean.slice(-8);
      if (tail.length < 8) return [];
      const { data } = await supabase
        .from("service_tickets")
        .select("*, companies(name)")
        .ilike("contact_phone", `%${tail}%`)
        .order("created_at", { ascending: false })
        .limit(40);
      return (data || []).filter((t: any) => t.attendance_id !== selectedChatId);
    },
    enabled: !!contactPhone && isAuthenticated,
  });


  // Create CRM opportunity (Pipeline) from current contact
  const createOpportunityMutation = useMutation({
    mutationFn: async () => {
      if (!crmContactLookup) throw new Error("Cadastre o contato no CRM primeiro");
      const { data: stages } = await supabase
        .from("crm_pipeline_stages")
        .select("id, position, is_won, is_lost")
        .eq("is_won", false)
        .eq("is_lost", false)
        .order("position", { ascending: true })
        .limit(1);
      const firstStage = stages?.[0];
      if (!firstStage) throw new Error("Nenhum estágio do pipeline configurado");

      const { error } = await supabase.from("crm_opportunities").insert({
        title: `Oportunidade — ${crmContactLookup.name}`,
        contact_id: crmContactLookup.id,
        company_id: crmContactLookup.company_id || null,
        stage_id: firstStage.id,
        contact_name: crmContactLookup.name,
        contact_phone: crmContactLookup.phone,
        contact_email: crmContactLookup.email,
        company_name: (crmContactLookup as any).companies?.name || null,
        category_id: (crmContactLookup as any).category_id || null,
        referral_id: (crmContactLookup as any).referral_id || null,
        contract_items: (crmContactLookup as any).contract_items || [],
        owner_id: user?.id || null,
        created_by: user?.id || null,
        source: "central",
        status: "open",
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Oportunidade criada em Oportunidades");
      queryClient.invalidateQueries({ queryKey: ["crm-opportunities"] });
      queryClient.invalidateQueries({ queryKey: ["contact-opportunities", crmContactLookup?.id] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao criar oportunidade"),
  });

  // Existing opportunities for this contact
  const { data: contactOpportunities = [] } = useQuery({
    queryKey: ["contact-opportunities", crmContactLookup?.id],
    queryFn: async () => {
      if (!crmContactLookup?.id) return [];
      const { data } = await supabase
        .from("crm_opportunities")
        .select("id, title, status")
        .eq("contact_id", crmContactLookup.id)
        .order("created_at", { ascending: false });
      return data || [];
    },
    enabled: !!crmContactLookup?.id && isAuthenticated,
  });


  // All companies: GSystem clients (synced with Contatos menu)
  const { data: allCompanies = [], isLoading: companiesLoading } = useQuery({
    queryKey: ["gsystem-clientes-for-linking"],
    queryFn: async () => {
      // Fetch GSystem clients and local companies in parallel
      const [gsystemResult, localResult] = await Promise.all([
        getClientes({
          data: {},
          ...await getAuthHeaders(),
        }).catch(() => null),
        supabase.from("companies").select("id, name, cnpj").order("name"),
      ]);

      const gsystemClients = Array.isArray(gsystemResult)
        ? gsystemResult
        : gsystemResult?.data || gsystemResult?.Data || [];

      const fromGsystem = gsystemClients
        .map((c: any) => {
          const name = String(c.Nome || c.nome || c.RazaoSocial || c.razaoSocial || c.NomeFantasia || c.nomeFantasia || "").trim();
          const cnpj = String(c.CpfCnpj || c.cpfCnpj || c.CNPJ || c.cnpj || "").replace(/\D/g, "");
          const fantasia = String(c.NomeFantasia || c.nomeFantasia || "").trim();
          const value = cnpj ? `cnpj:${cnpj}` : name ? `nome:${name.toLowerCase()}` : "";

          return {
            value,
            name: name || fantasia,
            cnpj,
            fantasia,
            source: "gsystem" as const,
          };
        })
        .filter((c: any) => c.value && c.name);

      const fromLocal = (localResult.data || []).map((c: any) => {
        const name = String(c.name || "").trim();
        const cnpj = String(c.cnpj || "").replace(/\D/g, "");
        const value = cnpj ? `cnpj:${cnpj}` : name ? `nome:${name.toLowerCase()}` : "";
        return {
          value,
          name,
          cnpj,
          fantasia: "",
          source: "local" as const,
        };
      }).filter((c: any) => c.value && c.name);

      // Dedupe — by value AND by normalized name (catches duplicates without CNPJ)
      const merged: any[] = [];
      const seenValues = new Set<string>();
      const seenNames = new Set<string>();
      const normName = (n: string) =>
        n.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

      for (const c of [...fromGsystem, ...fromLocal]) {
        const nameKey = normName(c.name);
        if (seenValues.has(c.value)) continue;
        if (nameKey && seenNames.has(nameKey)) continue;
        seenValues.add(c.value);
        if (nameKey) seenNames.add(nameKey);
        merged.push(c);
      }

      return merged;
    },
    enabled: isAuthenticated,
    staleTime: 60000,
  });

  // Link company to ticket
  // Empresa escolhida no modal de finalização — gravada obrigatoriamente no chamado.
  const [finalizeCompanyId, setFinalizeCompanyId] = useState<string | null>(null);
  useEffect(() => { setFinalizeCompanyId(null); }, [selectedChatId]);
  const linkCompanyMutation = useMutation({
    mutationFn: async (selectedValue: string) => {
      const selectedCompany = getSelectedCompany(selectedValue);
      if (!selectedCompany) throw new Error("Empresa não encontrada");

      const res = await linkPhoneToCompany({
        data: {
          companyName: selectedCompany.name,
          companyCnpj: selectedCompany.cnpj || undefined,
          phone: contactPhone,
          contactName: chatDetail?.contact?.name || chatDetail?.description || undefined,
          ticketId: currentTicket?.id,
        },
        ...await getAuthHeaders(),
      });
      if (res?.companyId) setFinalizeCompanyId(res.companyId);
      return res;
    },
    onSuccess: () => {
      refetchTicket();
      queryClient.invalidateQueries({ queryKey: ["company-lookup"] });
      toast.success("Empresa vinculada ao chamado");
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao vincular empresa"),
  });

  // Auto-scroll: abre sempre na última mensagem; botão flutuante para voltar ao fim
  const lastMessageKey = messages.length > 0 ? (messages[messages.length - 1] as any)?.IdMessage ?? messages.length : null;
  const {
    rootRef: chatScrollRef,
    endRef: chatScrollEndRef,
    showJump: showJumpToBottom,
    newCount: newMessagesWhileAway,
    jumpToBottom,
  } = useChatScroll({
    chatKey: selectedChatId,
    messageCount: messages.length,
    lastMessageKey,
  });

  // Send message (or whisper)
  const sendMutation = useMutation({
    mutationFn: async ({
      text,
      whisper,
      replyToMessageId,
      includeOperatorName,
      signAsUserId: signAs,
    }: { text: string; whisper: boolean; replyToMessageId?: string | null; includeOperatorName?: boolean; signAsUserId?: string }) => {
      if (whisper) {
        // Whisper: persist locally only, never sent to client via Z-API
        const { data: chatRow } = await supabase
          .from("zapi_chats")
          .select("id")
          .eq("channel_id", selectedChannelId)
          .eq("phone", contactPhone)
          .maybeSingle();
        if (!chatRow) {
          throw new Error("Sussurro indisponível: este chat ainda não está vinculado a um chat Z-API local.");
        }
        // Snapshot da citação (se houver)
        let replyToText: string | null = null;
        let replyToAuthor: string | null = null;
        if (replyToMessageId) {
          const { data: orig } = await supabase
            .from("zapi_messages")
            .select("text, media_type, from_me, sent_by_user_id, participant_name")
            .eq("id", replyToMessageId)
            .maybeSingle();
          if (orig) {
            replyToText = (orig as any).text
              ? String((orig as any).text).slice(0, 200)
              : (orig as any).media_type
                ? `[${(orig as any).media_type}]`
                : "[mídia]";
            replyToAuthor = (orig as any).from_me
              ? "Você"
              : (orig as any).participant_name || null;
          }
        }
        const { error } = await supabase.from("zapi_messages").insert({
          chat_id: chatRow.id,
          from_me: true,
          is_whisper: true,
          whisper_author: session?.user?.id || null,
          text,
          status: "sent",
          reply_to_message_id: replyToMessageId || null,
          reply_to_text: replyToText,
          reply_to_author: replyToAuthor,
        });
        if (error) throw error;
        return { whisper: true };
      }
      return sendText({
        data: {
          channelId: selectedChannelId,
          chatId: selectedChatId,
          message: text,
          replyToMessageId: replyToMessageId || undefined,
          includeOperatorName: includeOperatorName !== false,
          signAsUserId: signAs || undefined,
        },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: (_data, vars) => {
      setMessageInput("");
      setReplyingTo(null);
      toast.success(vars.whisper ? "Sussurro registrado" : "Mensagem enviada");
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Erro ao enviar mensagem");
      // A mensagem pode ter sido entregue mesmo com erro/timeout: recarrega a conversa.
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
    },
  });

  // Delete a sent message for everyone (Z-API)
  const deleteMessageMutation = useMutation({
    mutationFn: async (input: { messageId: string; modo: ModoApagar }) => {
      return deleteMessage({
        data: input,
        ...await getAuthHeaders(),
      });
    },
    onSuccess: (_r, input) => {
      toast.success(input.modo === "so_aqui" ? "Mensagem do robô excluída do Gestão Online" : "Mensagem apagada para todos");
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
      queryClient.invalidateQueries({ queryKey: ["chat-messages"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao apagar mensagem"),
  });

  // Send media (audio / image / video / document)
  const mediaMutation = useMutation({
    mutationFn: async (input: {
      kind: "audio" | "image" | "video" | "document";
      dataUrl: string;
      fileName?: string;
      caption?: string;
      extension?: string;
    }) => {
      if (!selectedChatId) throw new Error("Selecione uma conversa");
      return sendMedia({
        data: { chatId: selectedChatId, ...input },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: (_d, vars) => {
      const labels: Record<string, string> = {
        audio: "Áudio enviado",
        image: "Imagem enviada",
        video: "Vídeo enviado",
        document: "Documento enviado",
      };
      toast.success(labels[vars.kind] || "Mídia enviada");
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
    },
    onError: (err: any) => {
      toast.error(err?.message || "Erro ao enviar mídia");
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
    },
  });

  // File picker handler (attach button) — adds to preview queue instead of sending directly
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<File[]>([]);
  const [attachmentCaption, setAttachmentCaption] = useState("");
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);

  const queueAttachment = (file: File) => {
    if (!file) return false;
    if (file.size > 15 * 1024 * 1024) {
      toast.error(`"${file.name}" excede o limite de 15 MB`);
      return false;
    }
    setPendingAttachments((prev) => [...prev, file]);
    return true;
  };

  const handleFilePicked = (file: File) => {
    queueAttachment(file);
  };

  const removePendingAttachment = (idx: number) => {
    setPendingAttachments((prev) => prev.filter((_, i) => i !== idx));
  };

  const clearPendingAttachments = () => {
    setPendingAttachments([]);
    setAttachmentCaption("");
  };

  const sendPendingAttachments = async () => {
    if (pendingAttachments.length === 0) return;
    const files = [...pendingAttachments];
    const caption = attachmentCaption.trim();
    // Close preview immediately for snappy UX; toast on errors per file
    clearPendingAttachments();
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        const kind: "image" | "video" | "audio" | "document" =
          file.type.startsWith("image/") ? "image" :
          file.type.startsWith("video/") ? "video" :
          file.type.startsWith("audio/") ? "audio" :
          "document";
        const ext = (file.name.split(".").pop() || "bin").toLowerCase();
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onerror = () => reject(r.error);
          r.onload = () => resolve(String(r.result || ""));
          r.readAsDataURL(file);
        });
        await mediaMutation.mutateAsync({
          kind,
          dataUrl,
          fileName: file.name,
          extension: ext,
          // Apply caption only on the first attachment to avoid repetition
          caption: i === 0 && caption ? caption : undefined,
        });
      } catch (err: any) {
        toast.error(err?.message || `Erro ao enviar "${file.name}"`);
      }
    }
  };

  const [termPrompt, setTermPrompt] = useState<{ prefill: TermTicketPrefill; types?: TechnicalServiceType[]; tipoInicial?: string } | null>(null);

  // Ao escolher no chat uma categoria que exige termo técnico (ex.: Serviço
  // Técnico), abre na hora o formulário do termo para envio do aceite ao
  // responsável pela frota. Se a conversa ainda não tem chamado, ele é criado
  // agora (em aberto) para o termo ficar ligado a ele.
  const termFlowBusyRef = useRef(false);
  const finalizeAfterTermRef = useRef<{ notes?: string; tipoPendencia?: string; skipClosingMessage?: boolean } | null>(null);
  // tipoServico: aberto pelo menu Ações (comunicado de instalação/retirada/manutenção) — não muda a categoria
  // de um chamado que já existe e restringe o termo àquele tipo de serviço.
  const openTermFlowForCategory = useCallback(async (key: string, tipoServico?: FixedServiceType) => {
    const cat = tiposPendencia.find((t) => t.Key === key);
    if (!tipoServico && (!cat || cat.termType === "none")) return;
    if (!selectedChatId || !chatDetail) return;
    if (termFlowBusyRef.current) return;
    termFlowBusyRef.current = true;
    try {
      const label = cat?.Descricao || fixedServiceLabel(tipoServico) || key;
      let tk: any = currentTicket;
      if (!tk) {
        const { data: existingRaw } = await supabase
          .from("service_tickets")
          .select("*")
          .eq("attendance_id", selectedChatId)
          .neq("status", "finalizado")
          .order("created_at", { ascending: false })
          .limit(10);
        tk = (existingRaw || []).filter((t: any) => !isRoutedTeTicket(t))[0] ?? null;
      }
      if (!tk) {
        const { data: sess } = await supabase.auth.getSession();
        const { data: created, error } = await supabase.from("service_tickets").insert({
          attendance_id: selectedChatId,
          channel_id: selectedChannelId || null,
          company_id: companyLookup?.id || null,
          contact_phone: contactPhone || null,
          contact_name: chatDetail.contact?.name || chatDetail.description || null,
          plate: ticketPlate || null,
          category: label,
          status: "aberto" as const,
          opened_by: sess.session?.user?.id || null,
        } as any).select("*").single();
        if (error || !created) throw new Error(error?.message || "Não foi possível criar o chamado para o termo.");
        tk = created;
        const newId = (created as any).id as string;
        // Pendência no GSystem em segundo plano (mesma regra da criação manual).
        void (async () => {
          try {
            const authHeaders = await getAuthHeaders();
            const pendResult = await createPendenciaFromAtendimento({
              data: {
                attendanceId: selectedChatId,
                contactPhone: contactPhone || undefined,
                contactName: chatDetail.contact?.name || chatDetail.description || undefined,
                companyId: companyLookup?.id || undefined,
                subClientId: subClientLookup?.id || undefined,
                crmContactId: crmContactLookup?.id || undefined,
                plate: ticketPlate || undefined,
              },
              ...authHeaders,
            });
            if (pendResult?.success && pendResult.pendenciaKey) {
              await supabase.from("service_tickets").update({ pendencia_key: pendResult.pendenciaKey } as any).eq("id", newId);
            }
          } catch (err: any) {
            console.warn("[TermFlow] Pendência creation failed:", err?.message);
          }
          refetchTicket();
        })();
      } else if (!tipoServico && (tk.category || "") !== label) {
        await supabase.from("service_tickets").update({ category: label } as any).eq("id", tk.id);
      }

      const { data: activeTerms } = await supabase
        .from("technical_service_terms")
        .select("id, status")
        .eq("ticket_id", tk.id)
        .in("status", ["pendente", "aceito", "enviada"])
        .limit(1);
      refetchTicket();
      const active = activeTerms?.[0] as { status: TechnicalTermStatus } | undefined;
      if (active) {
        toast.info(`Este chamado já tem termo técnico (${TERM_STATUS_LABELS[active.status]}). Para agendar outro serviço (outra placa), use Ações › Serviço técnico: ele abre um protocolo novo.`, { duration: 8000 });
        return;
      }
      setTermPrompt({
        prefill: {
          id: tk.id,
          companyId: tk.company_id ?? companyLookup?.id ?? null,
          clientName: (companyLookup as any)?.name ?? null,
          plate: tk.plate ?? ticketPlate ?? null,
          contactName: tk.contact_name ?? chatDetail.contact?.name ?? chatDetail.description ?? null,
          contactPhone: tk.contact_phone ?? contactPhone ?? null,
        },
        types: tipoServico ? undefined : allowedServiceTypes(cat!.termType, []),
        tipoInicial: tipoServico,
      });
    } catch (e: any) {
      toast.error(e?.message || "Erro ao abrir o termo técnico.");
    } finally {
      termFlowBusyRef.current = false;
    }
  }, [tiposPendencia, selectedChatId, chatDetail, currentTicket, selectedChannelId, companyLookup, contactPhone, ticketPlate, subClientLookup, crmContactLookup, getAuthHeaders, refetchTicket]);

  // Finalize chat
  const finalizeMutation = useMutation({
    mutationFn: async ({ notes, status: statusIn, tipoPendencia, skipClosingMessage: skipMsg, escalateGestao, linkedTicketId: linkedId, placasExtras: extrasIn, protocoloAlvo }: { notes?: string; status?: string; tipoPendencia?: string; skipClosingMessage?: boolean; escalateGestao?: boolean; linkedTicketId?: string; placasExtras?: string[]; protocoloAlvo?: string } = {}) => {
      // "A resolver" = mantém protocolo aberto. O chat sai da Central, mas o
      // ticket NÃO é finalizado e o cliente continua no mesmo protocolo na
      // próxima mensagem (sem disparo do bot/saudação).
      let status = statusIn;
      let pendingResolve = status === "A resolver";

      // Um contato pode ter vários protocolos abertos. O operador escolhe qual esta finalização
      // fecha (protocoloAlvo): um aberto da conversa, ou PROTOCOLO_NOVO (os abertos ficam como
      // estão e a conversa ganha protocolo próprio + mensagem de finalização com avaliação).
      // Sem escolha (ex.: finalização automática após o termo), segue o chamado aberto mais recente.
      // Categoria que exige termo técnico continua no chamado aberto (o termo é dele).
      const catEscolhidaFinalizar = tipoPendencia ? tiposPendencia.find((t) => t.Key === tipoPendencia) : undefined;
      const exigeTermo = !!catEscolhidaFinalizar && catEscolhidaFinalizar.termType !== "none";
      const alvo = !linkedId && !exigeTermo ? protocoloAlvo : undefined;
      let ticketBase: any = currentTicket;
      if (alvo === PROTOCOLO_NOVO) {
        ticketBase = null;
      } else if (alvo && alvo !== (currentTicket as any)?.id) {
        const { data: escolhido } = await supabase.from("service_tickets").select("*").eq("id", alvo).maybeSingle();
        if (escolhido && (escolhido as any).status !== "finalizado") ticketBase = escolhido;
      }
      const abrirProtocoloNovo = alvo === PROTOCOLO_NOVO;

      // Categoria que exige termo técnico: sem termo enviado, abre o formulário
      // (e finaliza sozinho depois do envio); com termo, encerra o chat e o
      // protocolo fica obrigatoriamente "A resolver" (status único no protocolo).
      {
        const tk: any = ticketBase;
        const cat = tipoPendencia
          ? tiposPendencia.find((t) => t.Key === tipoPendencia)
          : findCategoryByLabel(tiposPendencia, tk?.category);
        if (cat && cat.termType !== "none" && !linkedId) {
          const ticketId = tk?.id as string | undefined;
          let hasTerm = false;
          if (ticketId) {
            const { data: terms } = await supabase
              .from("technical_service_terms")
              .select("id")
              .eq("ticket_id", ticketId)
              .neq("status", "cancelado")
              .limit(1);
            hasTerm = !!terms?.length;
          }
          if (!hasTerm) {
            finalizeAfterTermRef.current = { notes, tipoPendencia, skipClosingMessage: skipMsg };
            if (cat.Key) void openTermFlowForCategory(cat.Key);
            throw new Error(`A categoria "${cat.Descricao}" exige termo de serviço técnico. Envie o termo — a conversa será encerrada em seguida.`);
          }
          pendingResolve = true;
          status = "A resolver";
        }
      }

      // Chamado de serviço técnico (solicitação pelo menu Ações ou termo enviado) fica aberto até o teste de
      // equipamento ser finalizado com este protocolo: encerrar a conversa deixa o chamado "A resolver".
      if (ticketBase?.tech_stage && ticketBase?.status !== "finalizado" && !linkedId) {
        pendingResolve = true;
        status = "A resolver";
      }

      // Instalação em placa nova registrada pelo menu Ações: o cadastro no GSystem fica para Atendimentos
      // completar, então o protocolo fica obrigatoriamente "A resolver".
      let cadastrosPendentes: { id: string; placa: string }[] = [];
      if (selectedChatId) {
        const { data: pend } = await (supabase as any)
          .from("cadastros_veiculo_pendentes")
          .select("id, placa")
          .eq("chat_id", selectedChatId)
          .eq("status", "pendente")
          .is("ticket_id", null);
        cadastrosPendentes = pend ?? [];
        if (cadastrosPendentes.length) {
          pendingResolve = true;
          status = "A resolver";
        }
      }

      // Resolve category label antecipadamente para inserir já com a categoria correta
      let resolvedCategoryLabel: string | null = null;
      if (tipoPendencia) {
        const found = tiposPendencia.find((t) => t.Key === tipoPendencia);
        resolvedCategoryLabel = found?.Descricao || tipoPendencia;
      }
      const lancarOportunidadeAgora = finalizeOportunidade && !linkedId && ehAssuntoComercial(resolvedCategoryLabel);
      // Dono da oportunidade = operador com quem o chat estava (lido antes de fechar), senão quem finaliza.
      const responsavelOportunidade: string | null = lancarOportunidadeAgora ? (assignedOperatorId || null) : null;

      // Agendamento de serviço técnico: o atendimento não finaliza o chamado; ele fica
      // "A resolver" até o setor de teste finalizar (teste "Serviço concluído" com este protocolo).
      if (!linkedId && categoriaTravaAResolver(resolvedCategoryLabel || ticketBase?.category)) {
        pendingResolve = true;
        status = "A resolver";
      }

      // Snapshot de sub-item e modelo de equipamento (capturados do header da Central)
      const resolvedSubId = finalizeSubcategoryId || null;
      const resolvedSubName = resolvedSubId
        ? (finalizeSubcategoryOptions.find((s: any) => s.id === resolvedSubId)?.name || null)
        : null;
      const resolvedModelId = finalizeEquipmentModelId || null;
      const resolvedModelName = resolvedModelId
        ? ((finalizeEquipmentModels as any[]).find((m: any) => m.equipment_item_id === resolvedModelId)?.name || null)
        : null;
      const subFields = {
        subcategory_id: resolvedSubId,
        subcategory_name: resolvedSubName,
        equipment_model_id: resolvedModelId,
        equipment_model_name: resolvedModelName,
      };


      // Carrega configuração TE FRESCA do DB (não confia no hook que pode não ter hidratado).
      // Regra: se a categoria escolhida é Teste de Equipamento, SEMPRE roteamos
      // para o setor configurado com status "aberto" — independente do operador
      // ter escolhido "A resolver" ou "Finalizado/Resolvido".
      let teFresh: any = teSettings || null;
      try {
        const { data: teDb } = await (supabase as any)
          .from("teste_equipamento_settings")
          .select("*")
          .limit(1)
          .maybeSingle();
        if (teDb) teFresh = teDb;
      } catch (e) {
        console.warn("[Finalize] failed to load TE settings fresh:", e);
      }
      const isTEFlow =
        !!teFresh?.is_enabled &&
        !!teFresh?.target_sector_name &&
        isTesteEquipamentoCategory(resolvedCategoryLabel, teFresh);

      let ticketForProtocol = ticketBase;
      // Recarrega o ticket do banco para garantir que mudanças recentes
      // (ex.: troca de cliente feita no diálogo de finalização) sejam
      // consideradas — o cache do React Query pode não ter revalidado ainda.
      if (ticketForProtocol?.id) {
        try {
          const { data: freshTicket } = await supabase
            .from("service_tickets")
            .select("*")
            .eq("id", ticketForProtocol.id)
            .maybeSingle();
          if (freshTicket) ticketForProtocol = freshTicket as any;
        } catch (e) {
          console.warn("[Finalize] failed to refresh ticket before finalize:", e);
        }
      }
      // Grupo dos técnicos: um teste já aberto não recebe o próximo teste.
      if (isTEFlow && isGroupChat(chatDetail) && ticketForProtocol && isTesteEquipamentoCategory((ticketForProtocol as any).category, teFresh)) {
        ticketForProtocol = null as any;
      }
      let createdProtocolTicket = false;
      // Protocolos abertos para as outras placas ("Abrir vários chamados").
      const protocolosExtras: string[] = [];

      // VÍNCULO A PROTOCOLO EXISTENTE: não cria/atualiza ticket — apenas anexa
      // a interação ao protocolo escolhido (comentário + entity_link) e segue
      // direto para o encerramento do chat.
      if (linkedId) {
        const { data: linked } = await supabase
          .from("service_tickets")
          .select("*")
          .eq("id", linkedId)
          .maybeSingle();
        if (linked) {
          ticketForProtocol = linked as any;
          try {
            const { data: sess } = await supabase.auth.getSession();
            const operatorName = profile?.name || sess.session?.user?.email || "operador";
            const chatProto = chatDetail?.protocol || selectedChatId;
            const noteLine = notes ? `\n\nObservação: ${notes}` : "";
            await supabase.from("ticket_comments").insert({
              ticket_id: (linked as any).id,
              user_id: sess.session?.user?.id || null,
              content: `Atendimento vinculado — chat ${chatProto} anexado por ${operatorName}.${noteLine}`,
              comment_type: "system",
            } as any);
            await supabase.from("entity_links").insert({
              entity_type: "chat_to_ticket_link",
              local_id: (linked as any).id,
              external_id: selectedChatId,
              channel_id: selectedChannelId || null,
              metadata: {
                chat_protocol: chatProto,
                contact_phone: contactPhone || null,
                contact_name: chatDetail?.contact?.name || chatDetail?.description || null,
                linked_by_user_id: sess.session?.user?.id || null,
                linked_by_name: operatorName,
                notes: notes || null,
              } as any,
            } as any);
          } catch (e: any) {
            console.warn("[Finalize] Falha ao registrar vínculo:", e?.message);
          }
        } else {
          console.warn("[Finalize] linkedTicketId não encontrado:", linkedId);
        }
      }

      if (!linkedId && !ticketForProtocol && selectedChatId && chatDetail) {
        const { data: existingRaw } = await supabase
          .from("service_tickets")
          .select("*")
          .eq("attendance_id", selectedChatId)
          .neq("status", "finalizado")
          .order("created_at", { ascending: false })
          .limit(10);
        // Grupo dos técnicos: cada teste de equipamento é um chamado próprio.
        const existing = isTEFlow && isGroupChat(chatDetail)
          ? []
          : abrirProtocoloNovo
            ? []
            : (existingRaw || []).filter((t: any) => !isRoutedTeTicket(t));
        if (existing.length > 0) {
          ticketForProtocol = existing[0] as any;
        } else {
          // IMPORTANTE: criar o ticket já como finalizado para evitar que conversas
          // em andamento (que não chegaram a clicar em "Finalizar") apareçam na
          // lista de Atendimentos como "aberto". O ticket só é persistido ao
          // confirmar a finalização — nunca antes.
          // Exceções: "A resolver" e Teste de Equipamento mantêm o ticket aberto.
          const { data: sess } = await supabase.auth.getSession();
          const nowIso = new Date().toISOString();
          // Para grupos: usa a primeira mensagem do operador no atendimento
          // atual como created_at, refletindo o tempo real de atendimento.
          let startIso = nowIso;
          if (isGroupChat(chatDetail)) {
            const groupStart = await resolveGroupTicketStart(selectedChatId, selectedChatId);
            if (groupStart) startIso = groupStart;
          }
          const keepOpen = pendingResolve || isTEFlow;
          const insertStatus = keepOpen
            ? (isTEFlow ? (teFresh.target_status || "aberto") : "aberto")
            : "finalizado";
          const insertSector = isTEFlow ? teFresh.target_sector_name : null;
          const insertClosedAt = keepOpen ? null : nowIso;
          const insertClosedBy = keepOpen ? null : (sess.session?.user?.id || null);
          const { data: created, error: createErr } = await supabase
            .from("service_tickets")
            .insert({
              attendance_id: selectedChatId,
              channel_id: selectedChannelId || null,
              company_id: finalizeCompanyId || companyLookup?.id || null,
              contact_phone: contactPhone || null,
              contact_name: chatDetail.contact?.name || chatDetail.description || null,
              plate: ticketPlate || null,
              status: insertStatus as any,
              sector: insertSector,
              category: resolvedCategoryLabel,
              ...subFields,

              notes: notes || null,
              opened_by: sess.session?.user?.id || null,
              assigned_to: isTEFlow ? null : undefined,
              created_at: startIso,
              closed_at: insertClosedAt,
              closed_by: insertClosedBy,
            } as any)
            .select("*")
            .single();
          if (createErr) console.error("[Finalize] Failed to create protocol ticket:", createErr.message);
          else {
            ticketForProtocol = created as any;
            createdProtocolTicket = true;
            if (isTEFlow) {
              try {
                await supabase.from("ticket_assignments").insert({
                  ticket_id: (created as any).id,
                  assigned_by: sess.session?.user?.id || null,
                  sector_name: teFresh.target_sector_name,
                });
                await supabase.from("ticket_comments").insert({
                  ticket_id: (created as any).id,
                  user_id: sess.session?.user?.id || null,
                  content: `Atendimento encaminhado automaticamente para o setor "${teFresh.target_sector_name}" — A resolver (fluxo Teste de Equipamento).`,
                  comment_type: "encaminhamento",
                });
              } catch (e: any) {
                console.warn("[Finalize] TE post-create side effects failed:", e?.message);
              }
            }
          }
        }
      }
      // Wrap all pre-finalization steps so that failures (pendência, ticket update,
      // routing rules, etc.) NEVER block the actual chat finalization. The user
      // clicked "Finalizar" — the chat MUST be closed regardless of side-effects.
      try {
      const activeTicket = ticketBase || ticketForProtocol;
      if (activeTicket && cadastrosPendentes.length) {
        const { error: cpErr } = await (supabase as any)
          .from("cadastros_veiculo_pendentes")
          .update({ ticket_id: activeTicket.id })
          .in("id", cadastrosPendentes.map((c) => c.id));
        if (cpErr) console.error("[Finalize] Falha ao ligar o cadastro pendente ao protocolo:", cpErr.message);
        if (!(activeTicket as any).plate) {
          await supabase.from("service_tickets").update({ plate: cadastrosPendentes[0].placa } as any).eq("id", activeTicket.id);
        }
      }
      if (activeTicket && finalizeCompanyId && activeTicket.company_id !== finalizeCompanyId) {
        const { error: compErr } = await supabase
          .from("service_tickets")
          .update({ company_id: finalizeCompanyId } as any)
          .eq("id", activeTicket.id);
        if (compErr) console.error("[Finalize] Failed to save chosen company:", compErr.message);
        else (activeTicket as any).company_id = finalizeCompanyId;
      }
      if (!linkedId && activeTicket) {
        let pendenciaKey = activeTicket.pendencia_key;

        // If no pendência exists yet, create one now before finalizing
        if (!pendenciaKey) {
          try {
            const authHeaders = await getAuthHeaders();
            const pendResult = await createPendenciaFromAtendimento({
              data: {
                attendanceId: selectedChatId,
                contactPhone: contactPhone || undefined,
                contactName: chatDetail?.contact?.name || chatDetail?.description || undefined,
                companyId: activeTicket.company_id || undefined,
                plate: activeTicket.plate || ticketPlate || undefined,
                notes: notes || undefined,
                tipoPendencia: tipoPendencia || undefined,
                status: status || undefined,
              },
              ...authHeaders,
            });
            if (pendResult?.success && pendResult.pendenciaKey) {
              pendenciaKey = pendResult.pendenciaKey;
              await supabase
                .from("service_tickets")
                .update({ pendencia_key: pendenciaKey } as any)
                .eq("id", activeTicket.id);
              console.log("[Finalize] Created missing pendência:", pendenciaKey);
            } else {
              console.warn("[Finalize] Could not create pendência:", pendResult?.message);
            }
          } catch (err: any) {
            console.error("[Finalize] Error creating pendência on finalize:", err.message);
          }
        }

        // Conclude pendência in GSystem if status is "Resolvido"
        // Para Teste de Equipamento, NÃO concluir — pendência segue aberta junto com o ticket.
        const isTEActiveResolve = isTesteEquipamentoCategory(
          resolvedCategoryLabel || activeTicket.category,
          teSettings
        );
        if (pendenciaKey && status === "Resolvido" && !isTEActiveResolve) {
          try {
            const authHeaders = await getAuthHeaders();
            await concluirPendencia({
              data: {
                pendenciaKey: pendenciaKey,
                notes: notes || undefined,
              },
              ...authHeaders,
            });
            console.log("[Finalize] Pendência concluded:", pendenciaKey);
          } catch (err: any) {
            console.warn("[Finalize] Error concluding pendência:", err.message);
          }
        }

        // O ticket recém-criado já foi inserido como "finalizado" com categoria.
        // Aqui só atualizamos quando havia um ticket pré-existente (currentTicket
        // ou existing), garantindo que ele transite corretamente para finalizado.
        const wasJustCreated =
          createdProtocolTicket && ticketForProtocol && ticketForProtocol.id === activeTicket.id;
        if (!wasJustCreated) {
          if (isTEFlow) {
            // Teste de Equipamento: roteia o ticket pré-existente para o setor
            // configurado com status aberto (A resolver), sem finalizar.
            await supabase
              .from("service_tickets")
              .update({
                status: (teFresh.target_status || "aberto") as any,
                sector: teFresh.target_sector_name,
                assigned_to: null,
                closed_at: null,
                closed_by: null,
                notes: notes || activeTicket.notes || null,
                category: resolvedCategoryLabel || activeTicket.category || null,
                ...subFields,

              } as any)
              .eq("id", activeTicket.id);
            try {
              await supabase.from("ticket_assignments").insert({
                ticket_id: activeTicket.id,
                assigned_by: user?.id || null,
                sector_name: teFresh.target_sector_name,
              });
              await supabase.from("ticket_comments").insert({
                ticket_id: activeTicket.id,
                user_id: user?.id || null,
                content: `Atendimento encaminhado automaticamente para o setor "${teFresh.target_sector_name}" — A resolver (fluxo Teste de Equipamento).`,
                comment_type: "encaminhamento",
              });
            } catch (e: any) {
              console.warn("[Finalize] TE route side effects failed:", e?.message);
            }
          } else if (pendingResolve) {
            // Mantém ticket aberto — apenas atualiza notas/categoria.
            await supabase
              .from("service_tickets")
              .update({
                notes: notes || activeTicket.notes || null,
                category: resolvedCategoryLabel || activeTicket.category || null,
                ...subFields,

              } as any)
              .eq("id", activeTicket.id);
          } else {
            await supabase
              .from("service_tickets")
              .update({
                status: "finalizado" as const,
                closed_at: new Date().toISOString(),
                closed_by: user?.id || null,
                notes: notes || activeTicket.notes || null,
                category: resolvedCategoryLabel || activeTicket.category || null,
                ...subFields,

              } as any)
              .eq("id", activeTicket.id);
          }
        }
      }
      // Check if this category triggers a service flow
      if (!linkedId && tipoPendencia) {
        try {
          const { data: matchingFlows } = await supabase
            .from("service_flows")
            .select("id, name")
            .eq("is_active", true)
            .contains("trigger_categories", [tipoPendencia]);

          if (matchingFlows && matchingFlows.length > 0) {
            const flow = matchingFlows[0];
            // Get the first step of this flow
            const { data: steps } = await supabase
              .from("service_flow_steps")
              .select("id, step_name, sector_name")
              .eq("flow_id", flow.id)
              .order("step_order", { ascending: true })
              .limit(1);

            const firstStep = steps?.[0];

            // Create flow instance
            const { data: instance } = await supabase
              .from("attendance_flow_instances")
              .insert({
                flow_id: flow.id,
                attendance_id: selectedChatId,
                current_step_id: firstStep?.id || null,
                status: "em_andamento" as const,
              })
              .select("id")
              .single();

            // Create history entry
            if (instance) {
              await supabase.from("attendance_flow_history").insert({
                attendance_flow_instance_id: instance.id,
                to_step_id: firstStep?.id || null,
                movement_reason: `Fluxo ativado automaticamente pela categoria "${tipoPendencia}"`,
              });
            }

            toast.success(
              `Fluxo "${flow.name}" ativado — encaminhado para ${firstStep?.sector_name || "próximo setor"}`,
              { duration: 5000 }
            );
          }
        } catch (err: any) {
          console.error("[Finalize] Error checking/creating flow:", err.message);
        }
      }

      // Check category routing rules for auto-forwarding
      if (!linkedId && tipoPendencia) {
        try {
          const { data: routingRules } = await supabase
            .from("category_routing_rules")
            .select("*")
            .eq("category_key", tipoPendencia)
            .eq("is_active", true);

          if (routingRules && routingRules.length > 0) {
            const rule = routingRules[0];
            const phone = contactPhone?.replace(/\D/g, "") || "";
            const isGSystemSector = !rule.target_sector_id.includes("-"); // UUIDs have dashes, GSystem IDs don't

            if (rule.target_sector_id) {
              try {
                let newAttendanceId: string | null = null;

                // Only create GSystem chat for individual contacts with phone.
                // Groups have no single contact phone — skip GSystem chat creation
                // but still create the local routed ticket below.
                if (isGSystemSector && phone && !isGroup) {
                  const authH = await getAuthHeaders();
                  const newChat = await createChat({
                    data: {
                      channelId: selectedChannelId,
                      contactPhone: phone,
                      message: `Encaminhamento automático — Categoria: ${rule.category_label || tipoPendencia}`,
                      sectorId: rule.target_sector_id,
                    },
                    ...authH,
                  });
                  newAttendanceId = newChat?.attendanceId || null;
                }

                // Create service ticket for the routed attendance (works for both
                // individual contacts and groups).
                if (rule.auto_create_ticket) {
                  await supabase.from("service_tickets").insert({
                    attendance_id: newAttendanceId || `auto-${Date.now()}`,
                    contact_phone: phone || null,
                    contact_name: chatDetail?.contact?.name || chatDetail?.description || null,
                    company_id: currentTicket?.company_id || null,
                    channel_id: selectedChannelId,
                    opened_by: session?.user?.id || null,
                    status: "aberto",
                    sector: rule.target_sector_name || null,
                    category: rule.category_label || tipoPendencia || null,
                    notes: `Encaminhado automaticamente do ${isGroup ? "grupo" : "atendimento"} ${selectedChatId} — ${rule.category_label}`,
                  });
                }

                toast.success(
                  `Atendimento encaminhado para o setor ${rule.target_sector_name || rule.target_sector_id}`,
                  { duration: 5000 }
                );
              } catch (routeErr: any) {
                console.error("[Finalize] Error creating routed chat:", routeErr.message);
                toast.error(`Erro ao encaminhar para ${rule.target_sector_name}: ${routeErr.message}`);
              }
            }
          }
        } catch (err: any) {
          console.error("[Finalize] Error checking routing rules:", err.message);
        }
      }

      // Mensagens de encerramento.
      // Regra: se CSAT estiver ativo, enviamos APENAS a mensagem de CSAT
      // (que já anuncia o encerramento e pede a avaliação). Se CSAT estiver
      // desativado, enviamos a mensagem de finalização tradicional.
      // Admins podem optar por não enviar nada via skipClosingMessage.
      // "Abrir vários chamados": um chamado (e uma pendência no GSystem) por placa extra, com os mesmos
      // dados do principal. A mensagem de encerramento sai uma vez só, com todos os protocolos.
      if (!linkedId && extrasIn && extrasIn.length > 0 && ticketForProtocol?.id) {
        try {
          const { data: principal } = await supabase
            .from("service_tickets")
            .select("*")
            .eq("id", ticketForProtocol.id)
            .maybeSingle();
          const base: any = principal || ticketForProtocol;
          const protoPrincipal = formatTicketProtocol(base, chatDetail?.protocol || selectedChatId);
          const baseInicio = new Date(base.created_at || Date.now()).getTime();
          const ehTE = isTesteEquipamentoCategory(resolvedCategoryLabel || base.category, teSettings);
          const criados: { id: string; proto: string; placa: string }[] = [];
          for (let i = 0; i < extrasIn.length; i++) {
            const placa = normalizarPlaca(extrasIn[i]);
            if (!placa) continue;
            const { data: extra, error: extraErr } = await supabase
              .from("service_tickets")
              .insert({
                attendance_id: base.attendance_id || selectedChatId,
                channel_id: base.channel_id ?? (selectedChannelId || null),
                company_id: base.company_id ?? null,
                contact_phone: base.contact_phone ?? (contactPhone || null),
                contact_name: base.contact_name ?? null,
                plate: placa,
                status: base.status,
                sector: base.sector ?? null,
                category: base.category ?? resolvedCategoryLabel,
                ...subFields,
                notes: [notes || base.notes || "", `Aberto junto com o protocolo #${protoPrincipal} (várias placas).`].filter(Boolean).join("\n\n"),
                opened_by: base.opened_by ?? (user?.id || null),
                assigned_to: base.assigned_to ?? null,
                // 1 s antes do principal: a conversa continua achando o principal como o chamado mais recente.
                created_at: new Date(baseInicio - (i + 1) * 1000).toISOString(),
                closed_at: base.closed_at ?? null,
                closed_by: base.closed_by ?? null,
                ...(finalizeFinancial && finalizeFinancialNotes.trim()
                  ? {
                      financial_pending: true,
                      financial_notes: finalizeFinancialNotes.trim(),
                      financial_requested_by: user?.id || null,
                      financial_requested_at: new Date().toISOString(),
                    }
                  : {}),
              } as any)
              .select("*")
              .single();
            if (extraErr || !extra) {
              console.error("[Finalize] Falha ao abrir chamado da placa", placa, extraErr?.message);
              toast.error(`Não foi possível abrir o chamado da placa ${placa}: ${extraErr?.message || "erro"}`);
              continue;
            }
            const proto = formatTicketProtocol(extra as any, chatDetail?.protocol || selectedChatId);
            criados.push({ id: (extra as any).id, proto, placa });
            protocolosExtras.push(proto);
            // Pendência no GSystem para o chamado da placa.
            try {
              const authHeaders = await getAuthHeaders();
              const pend = await createPendenciaFromAtendimento({
                data: {
                  attendanceId: selectedChatId,
                  contactPhone: contactPhone || undefined,
                  contactName: chatDetail?.contact?.name || chatDetail?.description || undefined,
                  companyId: base.company_id || undefined,
                  plate: placa,
                  notes: notes || undefined,
                  tipoPendencia: tipoPendencia || undefined,
                  status: status || undefined,
                },
                ...authHeaders,
              });
              if (pend?.success && pend.pendenciaKey) {
                await supabase.from("service_tickets").update({ pendencia_key: pend.pendenciaKey } as any).eq("id", (extra as any).id);
                if (status === "Resolvido" && !ehTE) {
                  await concluirPendencia({ data: { pendenciaKey: pend.pendenciaKey, notes: notes || undefined }, ...authHeaders });
                }
              } else {
                console.warn("[Finalize] Pendência da placa não criada:", placa, pend?.message);
              }
            } catch (pendErr: any) {
              console.warn("[Finalize] Erro na pendência da placa", placa, pendErr?.message);
            }
          }
          if (criados.length) {
            try {
              await supabase.from("ticket_comments").insert({
                ticket_id: base.id,
                user_id: user?.id || null,
                content: `Várias placas: também foram abertos os protocolos ${criados.map((c) => `#${c.proto} (${c.placa})`).join(", ")}.`,
                comment_type: "system",
              } as any);
            } catch {
              /* comentário é opcional */
            }
          }
        } catch (e: any) {
          console.error("[Finalize] Erro ao abrir chamados por placa:", e?.message);
        }
      }

      const protocolNumber = protocolosTexto([
        String(formatTicketProtocol(ticketForProtocol, chatDetail?.protocol || selectedChatId)),
        ...protocolosExtras,
      ]);

      // Carrega configuração de CSAT primeiro para decidir o que enviar.
      let csatEnabled = false;
      let csatMessage = "";
      let cesPrimeiro = false; // CES ligado: pergunta o esforço primeiro, o CSAT vem depois (webhook)
      try {
        const { data: csat } = await supabase
          .from("csat_settings" as any)
          .select("*")
          .maybeSingle();
        if (csat && (csat as any).is_enabled && (csat as any).message) {
          csatEnabled = true;
          csatMessage = (csat as any).message as string;
          if ((csat as any).ces_ativo && (csat as any).ces_message) {
            cesPrimeiro = true;
            csatMessage = (csat as any).ces_message as string;
          }
        }
      } catch (e) {
        console.warn("[Finalize] Failed to load CSAT settings", e);
      }

      // Finalização e CSAT são independentes do Robô de Atendimento.
      if (pendingResolve) {
        console.log("[Finalize] 'A resolver' — protocolo mantido aberto, sem envio de mensagem de encerramento");
      } else if (skipMsg) {
        console.log("[Finalize] Skipping closing message and CSAT (admin opt-out)");
      } else if (csatEnabled && contactPhone) {
        // Envia somente a mensagem de CSAT (substitui a de finalização)
        try {
          const csatMsg = applyQuickReplyVars(csatMessage, {
            operatorName: profile?.name,
            contactName: chatDetail?.contact?.name || chatDetail?.description,
            protocol: String(protocolNumber),
          });
          const phoneOnly = String(contactPhone).replace(/\D/g, "");
          const authH2 = await getAuthHeaders();
          await sendText({
            data: {
              channelId: selectedChannelId,
              chatId: selectedChatId,
              message: csatMsg,
            },
            ...authH2,
          });
          // registra pendência para o webhook capturar a resposta
          await supabase.from("csat_pending" as any).insert({
            channel_id: selectedChannelId,
            chat_id: selectedChatId,
            phone: phoneOnly,
            contact_name: chatDetail?.contact?.name || chatDetail?.description || null,
            ticket_id: ticketForProtocol?.id || null,
            protocol: ticketForProtocol ? formatTicketProtocol(ticketForProtocol, chatDetail?.protocol || selectedChatId) : null,
            operator_user_id: user?.id || null,
            operator_name: profile?.name || null,
            ...(cesPrimeiro ? { etapa: "ces" } : {}),
          });
        } catch (csatErr: any) {
          console.warn("[Finalize] CSAT step failed:", csatErr?.message);
        }
      } else {
        // Sem CSAT: envia a mensagem de finalização tradicional
        let templateContent = `Seu atendimento foi finalizado e desde já agradecemos pela atenção.\n\nSe você precisar de suporte no futuro, fique à vontade para falar conosco.\n\nTenha um ótimo dia!\n\nProtocolo desse atendimento: {protocolo}\n\nEsta é uma mensagem automática e não precisa responder.`;
        try {
          const { data: tpl } = await supabase
            .from("zapi_message_templates" as any)
            .select("content")
            .eq("key", "finalizacao")
            .maybeSingle();
          if (tpl && (tpl as any).content) templateContent = (tpl as any).content;
        } catch (e) {
          console.warn("[Finalize] Failed to load template, using default", e);
        }
        const closingMessage = applyQuickReplyVars(templateContent, {
          operatorName: profile?.name,
          contactName: chatDetail?.contact?.name || chatDetail?.description,
          protocol: String(protocolNumber),
        });
        try {
          const authH = await getAuthHeaders();
          await sendText({
            data: {
              channelId: selectedChannelId,
              chatId: selectedChatId,
              message: closingMessage,
            },
            ...authH,
          });
        } catch (err: any) {
          console.warn("[Finalize] Error sending closing message:", err.message);
        }
      }
      } catch (preErr: any) {
        console.error("[Finalize] pre-finalization step failed (continuing to close chat):", preErr?.message);
      }

      // Encerra (ou marca como "aguardando_retorno") o chat na Central.
      // O usuário clicou "Finalizar" — o chat MUST sair da lista.
      if (pendingResolve) {
        try {
          const { data: sess } = await supabase.auth.getSession();
          await supabase
            .from("zapi_chats")
            .update({
              status: "aguardando_retorno",
              pending_resolve_user_id: sess.session?.user?.id || null,
              pending_resolve_ticket_id: ticketForProtocol?.id || null,
              pending_resolve_at: new Date().toISOString(),
            } as any)
            .eq("id", selectedChatId);
        } catch (err: any) {
          console.error("[Finalize] failed to mark chat as aguardando_retorno:", err?.message);
        }
      } else {
        try {
          await finalizeChat({
            data: { channelId: selectedChannelId, chatId: selectedChatId },
            ...await getAuthHeaders(),
          });
        } catch (err: any) {
          console.error("[Finalize] finalizeChat failed, forcing local close:", err?.message);
          // Hard fallback: close the chat row directly so it disappears from the list
          try {
            await supabase
              .from("zapi_chats")
              .update({ status: "finalizado", assigned_to: null })
              .eq("id", selectedChatId);
          } catch (e: any) {
            console.error("[Finalize] direct close also failed:", e?.message);
          }
        }
      }
      // Resumo automático (IA) — só gera se ativado nas configurações do Assistente IA.
      // Fire-and-forget: nunca bloqueia nem atrasa a finalização.
      if (ticketForProtocol?.id && messages.length > 0) {
        const transcript = messages
          .slice(-60)
          .map((m: any) => `${m.isSentByMe ? "Operador" : "Cliente"}: ${m.text || "[mídia]"}`)
          .join("\n");
        void gerarResumoAtendimento({ data: { ticketId: ticketForProtocol.id, transcript } }).catch((e: any) =>
          console.warn("[Finalize] resumo IA falhou:", e?.message),
        );
        // Conversa vira venda: a IA procura oportunidade e cria no CRM (só se ativado no Assistente IA).
        // Se o atendente já lançou a oportunidade (Assuntos comerciais), a IA não cria outra.
        if (!lancarOportunidadeAgora) void detectarOportunidadeChat({ data: { ticketId: ticketForProtocol.id, transcript } }).catch((e: any) =>
          console.warn("[Finalize] oportunidade IA falhou:", e?.message),
        );
      }
      // Protocolos da conversa que continuam abertos (para o aviso ao operador).
      const outrosAbertos = alvo
        ? (chatOpenTickets as any[])
            .filter((t) => t.id !== ticketForProtocol?.id)
            .map((t) => formatTicketProtocol(t as any, chatDetail?.protocol || selectedChatId))
        : [];
      return { success: true, ticketId: ticketForProtocol?.id || null, escalateGestao: !!escalateGestao, pendingResolve, protocolosExtras, responsavelOportunidade, outrosAbertos };
    },
    onSuccess: async (result) => {
      const wantFinancial = finalizeFinancial;
      const financialNotesToSave = finalizeFinancialNotes.trim();
      setFinalizeFinancial(false);
      setFinalizeFinancialNotes("");
      const catFinal = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao || "";
      const oportunidadeParaLancar = finalizeOportunidade && !linkedTicketId && ehAssuntoComercial(catFinal)
        ? { observacao: finalizeNotes.trim(), responsavelId: (result as any)?.responsavelOportunidade || undefined }
        : null;
      setFinalizeOportunidade(false);
      // Ensure a local ticket exists (covers groups / race conditions where
      // auto-create didn't finish before the user clicked "Finalizar").
      // IMPORTANT: do NOT filter by status here — the mutationFn just set it
      // to "finalizado", and we want to re-route THAT same ticket.
      let ticketRef = currentTicket;
      if (result?.ticketId) {
        const { data } = await supabase
          .from("service_tickets")
          .select("*")
          .eq("id", result.ticketId)
          .maybeSingle();
        if (data) ticketRef = data as any;
      }
      if (!ticketRef && selectedChatId) {
        try {
          const { data: existing } = await supabase
            .from("service_tickets")
            .select("*")
            .eq("attendance_id", selectedChatId)
            .order("created_at", { ascending: false })
            .limit(1);
          if (existing && existing.length > 0) {
            ticketRef = existing[0] as any;
          } else {
            // Fallback: o ticket NÃO foi criado pela mutation principal (race
            // ou cenário de grupo). Cria já como "finalizado" para evitar deixar
            // tickets "aberto" sem categoria na lista de Atendimentos.
            const { data: sess } = await supabase.auth.getSession();
            const nowIso = new Date().toISOString();
            let startIso = nowIso;
            if (chatDetail && isGroupChat(chatDetail)) {
              const groupStart = await resolveGroupTicketStart(selectedChatId, selectedChatId);
              if (groupStart) startIso = groupStart;
            }
            const { data: created, error: createErr } = await supabase
              .from("service_tickets")
              .insert({
                attendance_id: selectedChatId,
                channel_id: selectedChannelId || null,
                company_id: companyLookup?.id || null,
                contact_phone: contactPhone || null,
                contact_name: chatDetail?.contact?.name || chatDetail?.description || null,
                plate: ticketPlate || null,
                status: "finalizado" as const,
                opened_by: sess.session?.user?.id || null,
                created_at: startIso,
                closed_at: nowIso,
                closed_by: sess.session?.user?.id || null,
              } as any)
              .select("*")
              .single();
            if (createErr) {
              console.error("[Finalize] Failed to create fallback ticket:", createErr.message);
            } else {
              ticketRef = created as any;
              console.log("[Finalize] Created fallback ticket:", (created as any)?.id);
            }
          }
        } catch (e: any) {
          console.error("[Finalize] Fallback ticket creation error:", e?.message);
        }
      }

      // Lançar financeiro — aplicado depois de garantir o chamado (inclusive o
      // criado pelo fallback), para a sinalização nunca se perder.
      if (wantFinancial && financialNotesToSave) {
        if (!ticketRef?.id) {
          toast.error("Não foi possível sinalizar o lançamento financeiro: chamado não encontrado.");
        } else {
          const { data: fs } = await supabase.auth.getSession();
          const { error: finErr } = await supabase
            .from("service_tickets")
            .update({
              financial_pending: true,
              financial_notes: financialNotesToSave,
              financial_requested_by: fs.session?.user?.id || null,
              financial_requested_at: new Date().toISOString(),
              financial_done_by: null,
              financial_done_at: null,
            } as any)
            .eq("id", ticketRef.id);
          if (finErr) toast.error("Falha ao sinalizar lançamento financeiro: " + finErr.message);
        }
      }

      // Assuntos comerciais: lança a oportunidade no CRM em nome do atendente.
      if (oportunidadeParaLancar) {
        if (!ticketRef?.id) {
          toast.error("Não foi possível lançar a oportunidade no CRM: chamado não encontrado.");
        } else {
          try {
            const r = await lancarOportunidadeFinalizacao({
              data: { ticketId: ticketRef.id, ...oportunidadeParaLancar },
              ...await getAuthHeaders(),
            });
            toast.success(r.responsavelNome
              ? `Oportunidade lançada no CRM para ${r.responsavelNome} (CRM › Oportunidades).`
              : "Oportunidade lançada no CRM — ela fica com você em CRM › Oportunidades.");
            queryClient.invalidateQueries({ queryKey: ["crm-opportunities"] });
          } catch (e: any) {
            toast.error(e?.message || "Falha ao lançar a oportunidade no CRM.");
          }
        }
      }

      // Regra A — Finalização do CHAT: o roteamento (TE / regra de categoria)
      // já foi aplicado inline na mutationFn. NÃO reaplicar aqui — isso
      // causava no-ops (ex.: ticket #01716) e quebrava a finalização do TICKET
      // quando ajustávamos a finalização do CHAT. As duas regras são
      // independentes (ver src/lib/ticket-finalize-flow.ts).
      // Save Liberação items if applicable
      if (ticketRef && liberacaoItems.length > 0) {
        try {
          const rows = liberacaoItems.map((it) => ({
            ticket_id: ticketRef!.id,
            item_id: it.item_id,
            item_name: it.item_name,
            quantity: it.quantity,
            status: "pendente" as const,
          }));
          await supabase.from("ticket_liberacao_items" as any).insert(rows);
          if (liberacaoDate) {
            await supabase
              .from("service_tickets")
              .update({ liberacao_date: new Date(liberacaoDate).toISOString() } as any)
              .eq("id", ticketRef.id);
          }
        } catch (e: any) {
          console.error("[Finalize] error saving liberacao items:", e?.message);
        }
      }

      // Escalonamento para Gestão (admin)
      if (result?.escalateGestao && !result?.pendingResolve) {
        try {
          const { data: cfg } = await supabase
            .from("escalation_gestao_settings" as any)
            .select("*")
            .limit(1)
            .maybeSingle();
          const sectorName = (cfg as any)?.target_sector_name || "Gestão";
          const defaultNotes = (cfg as any)?.default_notes || "Atendimento escalado para análise da Gestão";
          const defaultCategory = (cfg as any)?.default_category || "Escalado para Gestão";
          const sourceTicket = ticketRef;
          const protocolBase = sourceTicket
            ? formatTicketProtocol(sourceTicket as any, chatDetail?.protocol || selectedChatId)
            : (chatDetail?.protocol || selectedChatId);

          const { error: insErr } = await supabase.from("service_tickets").insert({
            attendance_id: `gestao-${Date.now()}`,
            channel_id: selectedChannelId || null,
            company_id: sourceTicket?.company_id || companyLookup?.id || null,
            contact_phone: contactPhone || null,
            contact_name: chatDetail?.contact?.name || chatDetail?.description || null,
            plate: sourceTicket?.plate || ticketPlate || null,
            status: "aberto" as const,
            opened_by: session?.user?.id || null,
            sector: sectorName,
            category: defaultCategory,
            notes: `${defaultNotes}\n\nProtocolo de origem: ${protocolBase}`,
            escalated_to_gestao: true,
            escalated_from_ticket_id: sourceTicket?.id || null,
          } as any);
          if (insErr) {
            console.error("[Escalonar] erro ao criar ticket de gestão:", insErr.message);
            toast.error("Falha ao escalar para Gestão: " + insErr.message);
          } else {
            // marca o ticket de origem
            if (sourceTicket?.id) {
              await supabase
                .from("service_tickets")
                .update({ escalated_to_gestao: true } as any)
                .eq("id", sourceTicket.id);
            }
            toast.success(`Atendimento escalado para o setor ${sectorName}`);
          }
        } catch (e: any) {
          console.error("[Escalonar] exceção:", e?.message);
          toast.error("Erro ao escalar para Gestão");
        }
      }

      // Teste de equipamento finalizado com o técnico: liga ao protocolo de abertura e grava o resultado
      // (o Administrativo finaliza depois sem pedir o protocolo).
      if (teProtocolo && teResultado && ticketRef?.id && isTesteEquipamentoCategory((ticketRef as any).category, teSettings)) {
        try {
          const r = await recordTechTestResult({ data: { testTicketId: ticketRef.id, protocolId: teProtocolo.id, result: teResultado } });
          if (r.finalized) toast.success(`Protocolo #${teProtocolo.protocol_number} finalizado (serviço concluído).`);
        } catch (e: any) {
          toast.error(`Teste encaminhado, mas não liguei ao protocolo #${teProtocolo.protocol_number}: ${e?.message ?? "erro"}. Ligue no chamado.`);
        }
      }

      if (result?.pendingResolve) {
        const proto = ticketRef ? formatTicketProtocol(ticketRef as any, chatDetail?.protocol || selectedChatId) : null;
        toast.success(proto ? `Marcado como "A resolver" — protocolo #${proto} continua aberto` : 'Marcado como "A resolver" — protocolo continua aberto');
      } else {
        toast.success(
          (result?.protocolosExtras?.length
            ? `Atendimento finalizado — também foram abertos os protocolos ${result.protocolosExtras.map((p: string) => `#${p}`).join(", ")}`
            : "Atendimento finalizado")
          + (result?.outrosAbertos?.length
            ? `. Continua${result.outrosAbertos.length > 1 ? "m" : ""} aberto${result.outrosAbertos.length > 1 ? "s" : ""}: ${result.outrosAbertos.map((p: string) => `#${p}`).join(", ")}.`
            : ""),
        );
      }
      if (selectedChatId) {
        const chatFinalizado = selectedChatId;
        void situacaoServicoFn({ data: { chatId: chatFinalizado } })
          .then((sit: any) => {
            if (sit?.termoStatus === "aceito" && sit?.chamadoAberto && sit?.prefill) setSiOferta({ prefill: sit.prefill as TermPrefill, protocolo: sit.protocolo ?? null });
          })
          .catch(() => {});
      }
      if (selectedChatId) fecharFlutuante(selectedChatId);
      setSelectedChatId("");
      setShowFinalizeConfirm(false);
      setFinalizeNotes("");
      setFinalizeStatus("A resolver");
      setFinalizeTipoPendencia("");
      setFinalizeSubcategoryId("");
      setFinalizeEquipmentModelId("");
      setLinkedTicketId("");
      setLinkedTicketSearch("");
      setFinalizeAlvo("");
      void queryClient.invalidateQueries({ queryKey: ["service-tickets-abertos-conversa"] });
      setPlacasExtras([]);
      setVariosChamados(false);

      setTeData(EMPTY_TESTE_EQUIPAMENTO);
      setTeProtocolo(null);
      setTeResultado("");
      setTeConsultaTexto(null);
      setTeSemProtocolo(false);
      setTeMotivoSemProtocolo("");
      setLiberacaoItems([]);
      setLiberacaoDate("");
      setSkipClosingMessage(false);
      setEscalateToGestao(false);
      refetchChats();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao finalizar"),
  });

  // Transfer chat mutation
  const transferMutation = useMutation({
    mutationFn: async () => {
      if (!selectedChatId || (!transferSectorId && !transferUserId)) {
        throw new Error("Selecione um setor ou usuário para transferir");
      }
      return transferChat({
        data: {
          channelId: selectedChannelId,
          chatId: selectedChatId,
          sectorId: transferSectorId || undefined,
          userId: transferUserId || undefined,
        },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: () => {
      toast.success("Chat transferido com sucesso");
      setShowTransferModal(false);
      setTransferSectorId("");
      setTransferUserId("");
      refetchChats();
      queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao transferir"),
  });

  // Link existing service ticket (chamado) to this chat — no new protocol
  const linkTicketLookup = useQuery({
    queryKey: ["link-ticket-lookup", linkTicketProtocol],
    queryFn: async () => {
      const num = parseInt(linkTicketProtocol.replace(/\D/g, ""), 10);
      if (!num || isNaN(num)) return null;
      const { data } = await supabase
        .from("service_tickets")
        .select("*, companies(name)")
        .eq("protocol_number", num)
        .order("created_at", { ascending: false })
        .limit(1);
      return data && data.length > 0 ? data[0] : null;
    },
    enabled: !!linkTicketProtocol && linkTicketProtocol.replace(/\D/g, "").length > 0 && showLinkTicketModal,
  });

  const linkTicketMutation = useMutation({
    mutationFn: async () => {
      if (!selectedChatId) throw new Error("Nenhum chat selecionado");
      const ticket = linkTicketLookup.data;
      if (!ticket) throw new Error("Chamado não encontrado");
      const { error } = await supabase
        .from("service_tickets")
        .update({
          attendance_id: selectedChatId,
          channel_id: selectedChannelId || (ticket as any).channel_id || null,
        })
        .eq("id", (ticket as any).id);
      if (error) throw error;
      return ticket;
    },
    onSuccess: (ticket: any) => {
      toast.success(`Chamado #${ticket.protocol_number} vinculado a este chat`);
      setShowLinkTicketModal(false);
      setLinkTicketProtocol("");
      refetchTicket();
      queryClient.invalidateQueries({ queryKey: ["service-ticket", selectedChatId] });
      queryClient.invalidateQueries({ queryKey: ["contact-history"] });
      queryClient.invalidateQueries({ queryKey: ["plate-history"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao vincular chamado"),
  });

  // Create new chat
  const createChatMutation = useMutation({
    mutationFn: async () => {
      return createChat({
        data: {
          channelId: selectedChannelId,
          contactPhone: newChatPhone.replace(/\D/g, ""),
          message: newChatMessage || undefined,
          sectorId: newChatSector || undefined,
          sectorName: modoAgendamento ? "Agendamento" : undefined,
        },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: () => {
      const who = newChatPickedContact?.name;
      toast.success(who ? `Conversa iniciada com ${who}` : "Nova conversa criada");
      setShowNewChatModal(false);
      setNewChatPhone("");
      setNewChatMessage("");
      setNewChatSector("");
      setNewChatPickedContact(null);
      setNewChatTab("saved");
      refetchChats();
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao criar conversa"),
  });

  const handleSend = () => {
    if (!messageInput.trim() || !selectedChatId) return;
    // Guarda anti-duplo-envio: se já existe um envio em andamento, ignora.
    if (sendMutation.isPending) return;
    const textToSend = messageInput.trim();
    // Limpa o input imediatamente para evitar reenvio caso o usuário
    // pressione Enter novamente antes do onSuccess disparar.
    setMessageInput("");
    sendMutation.mutate({
      text: textToSend,
      whisper: whisperMode,
      replyToMessageId: replyingTo?.id || null,
      includeOperatorName: nicknameMode && !whisperMode,
      signAsUserId: !whisperMode && signAsUserId ? signAsUserId : undefined,
    }, {
      onError: () => {
        // Restaura o texto se o envio falhar, para que o operador possa tentar de novo.
        setMessageInput((prev) => prev || textToSend);
      },
    });
  };

  // Quick replies disponíveis para expansão de atalhos digitados (ex: /bd)
  const { data: quickRepliesAll = [] } = useQuery({
    queryKey: ["zapi-quick-replies"],
    queryFn: async () => {
      const { data } = await supabase.from("zapi_quick_replies").select("*").order("shortcut");
      return data || [];
    },
  });

  const expandShortcutInText = (text: string): string | null => {
    // Detecta um atalho /xxx isolado (no fim ou seguido de espaço) e substitui pelo conteúdo
    const match = text.match(/(^|\s)(\/[A-Za-z0-9_-]+)\s*$/);
    if (!match) return null;
    const shortcut = match[2].toLowerCase();
    const reply = quickRepliesAll.find((r: any) => (r.shortcut || "").toLowerCase() === shortcut);
    if (!reply) return null;
    const resolved = applyQuickReplyVars(reply.content || "", {
      operatorName: profile?.name,
      contactName: chatDetail?.contact?.name || chatDetail?.description,
      protocol: currentTicket?.protocol_number != null ? formatTicketProtocol(currentTicket) : "",
    });
    return text.slice(0, match.index! + match[1].length) + resolved;
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.key === " " || e.key === "Tab") && messageInput.trim().startsWith("/")) {
      const expanded = expandShortcutInText(messageInput);
      if (expanded !== null) {
        e.preventDefault();
        setMessageInput(expanded);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // Tenta expandir um atalho pendente antes de enviar
      const expanded = expandShortcutInText(messageInput);
      if (expanded !== null) {
        setMessageInput(expanded);
        return;
      }
      handleSend();
    }
  };

  // AI Assistant send
  const handleAiSend = async (autoMessage?: string) => {
    const msg = autoMessage || aiInput.trim();
    if (!msg || aiLoading) return;
    if (!aiEnabled) {
      // Assistant is disabled in admin settings — silently skip to avoid
      // the recurring "Assistente desativado" toast on every chat open.
      return;
    }
    const userMsg = { role: "user" as const, content: msg };
    const newMsgs = [...aiMessages, userMsg];
    setAiMessages(newMsgs);
    if (!autoMessage) setAiInput("");
    setAiLoading(true);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const resp = await fetch(
        "/api/ai-assistant",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sess.session?.access_token || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
          },
          body: JSON.stringify({
            chatMessages: messages,
            contactPhone,
            contactName: chatDetail?.contact?.name || chatDetail?.description || "",
            attendanceStartTime: chatDetail?.utcDhStartChat || null,
            userMessage: msg,
          }),
        }
      );
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || `Erro ${resp.status}`);
      }
      const reader = resp.body?.getReader();
      if (!reader) throw new Error("No stream");
      const decoder = new TextDecoder();
      let assistantContent = "";
      let textBuffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });
        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);
          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;
          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") break;
          try {
            const parsed = JSON.parse(jsonStr);
            const ct = parsed.choices?.[0]?.delta?.content;
            if (ct) {
              assistantContent += ct;
              setAiMessages([...newMsgs, { role: "assistant", content: assistantContent }]);
            }
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }
      if (!assistantContent) {
        setAiMessages([...newMsgs, { role: "assistant", content: "Sem resposta." }]);
      }
    } catch (err: any) {
      toast.error(err.message || "Erro ao consultar IA");
      setAiMessages([...newMsgs, { role: "assistant", content: `Erro: ${err.message}` }]);
    }
    setAiLoading(false);
  };

  useEffect(() => {
    aiChatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [aiMessages]);

  // Auto-trigger AI supervisor analysis when chat changes and has messages
  const lastAutoAnalyzedChat = useRef<string>("");
  useEffect(() => {
    if (
      selectedChatId &&
      messages.length > 0 &&
      !aiLoading &&
      aiEnabled &&
      lastAutoAnalyzedChat.current !== selectedChatId
    ) {
      lastAutoAnalyzedChat.current = selectedChatId;
      setAiMessages([]);
      handleAiSend("Analise a conversa atual e dê instruções diretas sobre como o operador deve proceder agora.");
    }
  }, [selectedChatId, messages.length > 0, aiEnabled]);

  const serviceTimeMinutes = chatDetail?.utcDhStartChat
    ? Math.round((Date.now() - new Date(chatDetail.utcDhStartChat).getTime()) / 60000)
    : null;

  useEffect(() => {
    if (!finalizarPendente || selectedChatId !== finalizarPendente || !chatDetail || !lookupsReady) return;
    setFinalizarPendente(null);
    if (empresaDosCanais[selectedChannelId]) {
      setFinalizarOutraEmpresa(true);
      return;
    }
    if (isUnidentified) {
      setIdentModalOpen(true);
      toast.info("Cadastre o contato para concluir a finalização.");
      return;
    }
    setShowFinalizeConfirm(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finalizarPendente, selectedChatId, chatDetail, lookupsReady, isUnidentified]);
  const pedirFinalizar = (id: string) => {
    selecionarConversa(id);
    setFinalizarPendente(id);
  };

  if (authLoading || !isAuthenticated) return null;

  const noChannels = channels.length === 0;
  const statusInfo = chatDetail && chatDetail.status != null ? STATUS_MAP[chatDetail.status] || null : null;

  return (
    <AppLayout>
      <div className="space-y-2">
        {/* Header */}
        <div className="flex items-start sm:items-center justify-between gap-2 flex-wrap">
          <div className="min-w-0 flex items-center gap-2 flex-wrap">
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-foreground truncate">{modoAgendamento ? "Central de Agendamento" : "Central de Atendimento"}</h1>
              <p className="text-[11px] sm:text-xs text-muted-foreground leading-none">
                {allChats.length} atendimento(s) ativo(s) • {onlineAgents} agente(s) online
              </p>
            </div>
            <MyAttendanceKpis />
            {myZombieCount > 0 && (
              <Badge variant="destructive" className="gap-1 animate-pulse text-[10px] h-5 px-1.5">
                <AlertTriangle className="h-3 w-3" />
                {myZombieCount} chat{myZombieCount > 1 ? "s" : ""} zumbi{myZombieCount > 1 ? "s" : ""} (&gt;5min)
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {isConnected ? (
              <Badge variant="outline" className="gap-1 border-emerald-300 text-emerald-700">
                <Wifi className="h-3 w-3" /> Conectado
              </Badge>
            ) : selectedChannelId ? (
              <Badge variant="outline" className="gap-1 border-destructive text-destructive">
                <WifiOff className="h-3 w-3" /> Desconectado
              </Badge>
            ) : null}
            {(
              <div className="inline-flex rounded-md border bg-muted/40 p-0.5" role="tablist" aria-label="Visão">
                {(["lista", "kanban"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="tab"
                    aria-selected={visaoAgendamento === v}
                    onClick={() => trocarVisao(v)}
                    className={`px-2.5 py-1 text-xs rounded ${visaoAgendamento === v ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}
                  >
                    {v === "lista" ? "Lista" : "Kanban"}
                  </button>
                ))}
              </div>
            )}
            {channels.length > 1 && !modoAgendamento && (
              <Select value={selectedChannelId} onValueChange={setSelectedChannelId}>
                <SelectTrigger className="w-48">
                  <SelectValue placeholder="Selecionar canal" />
                </SelectTrigger>
                <SelectContent>
                  {channels.map((ch) => (
                    <SelectItem key={ch.id} value={ch.id}>{ch.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => refetchChats()}
              disabled={chatsLoading}
            >
              <RefreshCw className={`h-4 w-4 ${chatsLoading ? "animate-spin" : ""}`} />
            </Button>
          </div>
        </div>

        {noChannels ? (
          <Card>
            <CardContent className="flex flex-col items-center justify-center py-16 gap-4">
              <MessageSquare className="h-12 w-12 text-muted-foreground" />
              <div className="text-center">
                <p className="font-medium text-foreground">Nenhum canal configurado</p>
                <p className="text-sm text-muted-foreground mt-1">
                  Vá em Configurações → Canais para adicionar seu token do GSystem
                </p>
              </div>
              <Button variant="outline" asChild>
                <a href="/configuracoes">Ir para Configurações</a>
              </Button>
            </CardContent>
          </Card>
        ) : visaoAgendamento === "kanban" ? (
          <div className="flex h-[calc(100vh-10rem)]">
            <AgendamentoKanban
              quadro={modoAgendamento ? "agendamento" : "chat"}
              chats={allChats}
              onAbrir={(id) => {
                // Kanban: a conversa abre em balão flutuante (dá para abrir várias, ampliar ou tela toda)
                // e a visão Kanban continua salva.
                const c: any = chatsListaRef.current.find((x: any) => x.attendanceId === id);
                abrirFlutuante({
                  chatId: id,
                  channelId: c?._channelId || c?.channel?.id || selectedChannelId,
                  meta: {
                    name: c?.contact?.name || c?.description || undefined,
                    phone: c?.contact?.number || undefined,
                    avatar: c?.linkImage || c?.contact?.linkImage || undefined,
                    agentName: c?._agentName || c?.currentUser?.name || undefined,
                    sectorName: c?.currentSector?.description || undefined,
                  },
                });
              }}
              onMovido={() => void refetchChats()}
              onFinalizar={pedirFinalizar}
            />
          </div>
        ) : (
          <div className="flex gap-2 sm:gap-3 h-[calc(100vh-10rem)] relative">
            {/* Toggle left panel button (when collapsed) */}
            {!showLeftPanel && (
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 h-8 w-8 self-start mt-1"
                onClick={() => setShowLeftPanel(true)}
                title="Mostrar lista de conversas"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </Button>
            )}

            {/* Mobile backdrop when left panel is open */}
            {showLeftPanel && isMobile && (
              <div
                className="fixed inset-0 bg-background/60 backdrop-blur-sm z-30 md:hidden"
                onClick={() => setShowLeftPanel(false)}
              />
            )}

            {/* Chat list */}
            {showLeftPanel && (
            <div className="w-[85vw] max-w-sm md:w-72 lg:w-80 shrink-0 border rounded-lg flex flex-col bg-card overflow-hidden relative max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40 max-md:shadow-xl max-md:rounded-none">
              <div className="p-2 border-b space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0 h-6 w-6"
                    onClick={() => setShowLeftPanel(false)}
                    title="Ocultar lista de conversas"
                  >
                    <PanelLeftClose className="h-3.5 w-3.5" />
                  </Button>
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Buscar nome ou telefone..."
                      className="pl-8 h-8 text-xs"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                    />
                  </div>
                  <Button variant="outline" size="icon" className={`h-7 w-7 ${showFilters ? "bg-accent" : ""}`} onClick={() => setShowFilters(!showFilters)}>
                    <Filter className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="icon" className="h-7 w-7" onClick={() => { setNewChatCanal(""); setShowNewChatModal(true); }} title="Nova conversa">
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {showFilters && (
                  <div className="space-y-2 pt-1">
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos os status</SelectItem>
                        <SelectItem value="0">Automático</SelectItem>
                        <SelectItem value="1">Aguardando</SelectItem>
                        <SelectItem value="2">Em atendimento</SelectItem>
                      </SelectContent>
                    </Select>
                    <Select value={contatoFilter} onValueChange={setContatoFilter}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Contatos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos os contatos</SelectItem>
                        <SelectItem value="clientes">Só clientes</SelectItem>
                        <SelectItem value="internos">Só internos (equipe, técnicos, parceiros)</SelectItem>
                        <SelectItem value="fornecedores">Só fornecedores</SelectItem>
                      </SelectContent>
                    </Select>
                    <MultiSelectFilter
                      placeholder="Todos os setores"
                      selected={sectorFilter}
                      onChange={setSectorFilter}
                      options={sectors.map((s: any) => ({ value: s.id, label: s.name || s.description }))}
                    />
                    <MultiSelectFilter
                      placeholder="Todos os agentes"
                      selected={agentFilter}
                      onChange={setAgentFilter}
                      options={[...gsystemUsersList]
                        .sort((a: any, b: any) => (b.status === "ONLINE" ? 1 : 0) - (a.status === "ONLINE" ? 1 : 0))
                        .map((u: any) => ({
                          value: u.id,
                          label: u.name,
                          online: u.status === "ONLINE",
                        }))}
                    />
                    {(statusFilter !== "all" || contatoFilter !== "all" || sectorFilter.length > 0 || agentFilter.length > 0) && (
                      <Button variant="ghost" size="sm" className="w-full text-xs h-7" onClick={() => { setStatusFilter("all"); setContatoFilter("all"); setSectorFilter([]); setAgentFilter([]); }}>
                        <X className="h-3 w-3 mr-1" /> Limpar filtros
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <ChatQueueList
                chats={filteredChats}
                selectedChatId={selectedChatId}
                onSelectChat={selecionarConversa}
                isLoading={chatsLoading}
                totalChats={allChats.length}
                onlineAgents={onlineAgents}
                getSlaColor={getSlaColor}
                formatServiceTime={formatServiceTime}
                currentAgentName={profile?.name}
                onZombieCountChange={setMyZombieCount}
              />
            </div>
            )}

            {/* Chat area */}
            <div
              className="flex-1 min-w-0 border rounded-lg flex flex-col bg-card overflow-hidden relative"
              onDragEnter={(e) => {
                if (!selectedChatId || whisperMode || chatDetail?.status === 3) return;
                if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return;
                e.preventDefault();
                dragCounterRef.current += 1;
                setIsDraggingFile(true);
              }}
              onDragOver={(e) => {
                if (!selectedChatId || whisperMode || chatDetail?.status === 3) return;
                if (!Array.from(e.dataTransfer?.types || []).includes("Files")) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }}
              onDragLeave={(e) => {
                if (!isDraggingFile) return;
                e.preventDefault();
                dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
                if (dragCounterRef.current === 0) setIsDraggingFile(false);
              }}
              onDrop={(e) => {
                if (!selectedChatId || whisperMode || chatDetail?.status === 3) return;
                const files = Array.from(e.dataTransfer?.files || []);
                if (files.length === 0) return;
                e.preventDefault();
                dragCounterRef.current = 0;
                setIsDraggingFile(false);
                files.forEach((f) => queueAttachment(f));
              }}
            >
              {isDraggingFile && selectedChatId && !whisperMode && chatDetail?.status !== 3 && (
                <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/10 backdrop-blur-sm">
                  <div className="flex flex-col items-center gap-2 text-primary">
                    <Paperclip className="h-10 w-10" />
                    <p className="text-sm font-semibold">Solte para anexar</p>
                    <p className="text-xs text-muted-foreground">Você poderá revisar antes de enviar</p>
                  </div>
                </div>
              )}
              {!selectedChatId ? (
                <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-3">
                  <MessageSquare className="h-12 w-12" />
                  <p className="text-sm">Selecione uma conversa para visualizar</p>
                </div>
              ) : (
                <>
                  {/* Chat header — barra essencial + cascata expansível */}
                  <div className="@container group/barra border-b bg-muted/30" data-aberto={headerExpanded ? "true" : "false"}>
                    {/* Linha 1: identidade + ações primárias */}
                    <div className="p-2 sm:p-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 sm:gap-3 min-w-[7rem] flex-1">
                        {!showLeftPanel && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="shrink-0 h-7 w-7 md:hidden"
                            onClick={() => setShowLeftPanel(true)}
                            title="Mostrar lista"
                          >
                            <PanelLeftOpen className="h-4 w-4" />
                          </Button>
                        )}
                        <Avatar className="h-9 w-9 shrink-0">
                          {chatDetail?.contact?.linkImage &&
                            !chatDetail.contact.linkImage.includes("avatar-default") && (
                              <AvatarImage src={chatDetail.contact.linkImage} />
                            )}
                          <AvatarFallback className="text-xs bg-primary/10 text-primary">
                            {(chatDetail?.description || chatDetail?.contact?.name || "?").substring(0, 2).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <Popover>
                            <PopoverTrigger asChild>
                              <p className="text-sm font-medium text-foreground truncate cursor-pointer hover:underline decoration-primary/30 underline-offset-2">
                                {chatDetail?.description || chatDetail?.contact?.name || "Contato"}
                                {currentTicket?.protocol_number != null && (
                                  <span className="ml-2 text-xs font-mono text-muted-foreground">
                                    #{formatTicketProtocol(currentTicket)}
                                  </span>
                                )}
                              </p>
                            </PopoverTrigger>
                            <PopoverContent className="w-64 p-3 shadow-lg" align="start">
                              <div className="space-y-3">
                                <div className="flex items-center gap-3">
                                  <Avatar className="h-10 w-10">
                                    {chatDetail?.contact?.linkImage &&
                                      !chatDetail.contact.linkImage.includes("avatar-default") && (
                                        <AvatarImage src={chatDetail.contact.linkImage} />
                                      )}
                                    <AvatarFallback className="bg-primary/10 text-primary">
                                      {(chatDetail?.description || chatDetail?.contact?.name || "?").substring(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                  </Avatar>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold truncate">
                                      {chatDetail?.description || chatDetail?.contact?.name || "Contato"}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {chatDetail?.contact?.number || "Número não informado"}
                                    </p>
                                  </div>
                                </div>
                                
                                <Separator />
                                
                                <div className="space-y-2">
                                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider">Ações</p>
                                  <Button 
                                    className="w-full justify-start gap-2 h-8 text-xs" 
                                    size="sm"
                                    onClick={() => {
                                      if (!contactPhone) return;
                                      const digits = contactPhone.replace(/\D/g, "");
                                      // Just triggers the existing startChat logic flow by reusing the contact name
                                      toast.info(`Iniciando nova conversa com ${chatDetail?.description || chatDetail?.contact?.name}...`);
                                      // In Central, clicking this simply focuses the chat (which is already focused), 
                                      // but we can add logic to ensure the chat is active or trigger a specific action.
                                      // Since we are already IN the chat, the request "iniciar conversa" likely refers to
                                      // the standard start chat action available in other menus.
                                    }}
                                  >
                                    <MessageSquare className="h-3.5 w-3.5" />
                                    Iniciar conversa
                                  </Button>
                                </div>
                              </div>
                            </PopoverContent>
                          </Popover>
                          {/* Layout B: o cabeçalho mostra só o nome; telefone, operador, plataformas, placa e etiquetas
                              ficam no painel da direita (aba Empresa). Com o painel fechado, mostra a linha resumida. */}
                          {!showRightPanel && (
                            <p className="text-xs text-muted-foreground truncate">
                              {chatDetail?.contact?.secondaryName || chatDetail?.contact?.number}
                              {companyLookup ? ` • ${companyLookup.name}` : ""}
                              {assignedOperator ? ` • ${assignedOperator}` : ""}
                            </p>
                          )}
                        </div>
                      </div>
                       <div className="flex flex-wrap items-center justify-end gap-1 min-w-0 group-data-[aberto=true]/barra:basis-full group-data-[aberto=true]/barra:justify-start">
                        <Button
                          variant="outline"
                          size="sm"
                          title="Ver histórico completo de mensagens com este contato"
                          onClick={() => setShowFullHistory(true)}
                          disabled={!contactPhone || !selectedChannelId}
                          className="gap-1 h-8"
                        >
                          <History className="h-4 w-4" />
                          <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">Histórico</span>
                        </Button>
                        {isAdmin && !ehOutraEmpresa && (
                          <ConfirmarEscalarGestao
                            protocolo={chatDetail?.protocol || null}
                            contato={chatDetail?.contact?.name || chatDetail?.description || contactPhone || null}
                            onConfirmar={async () => {
                              const res = await escalateToGestaoHelper({
                                channelId: selectedChannelId || null,
                                companyId: companyLookup?.id || null,
                                contactPhone: contactPhone || null,
                                contactName: chatDetail?.contact?.name || chatDetail?.description || null,
                                protocolBase: chatDetail?.protocol || selectedChatId,
                                openedBy: session?.user?.id || null,
                              });
                              if (res.success) {
                                if (res.jaExistia) toast.info(`Já existe um chamado aberto no setor ${res.sectorName} para este atendimento.`);
                                else toast.success(`Chamado aberto para o setor ${res.sectorName}`);
                                queryClient.invalidateQueries({ queryKey: ["service-tickets"] });
                              } else {
                                toast.error(res.error || "Falha ao abrir chamado de Gestão");
                              }
                            }}
                          >
                            <Button variant="outline" size="sm" title="Encaminhar para o setor Gestão (pede confirmação)" className="gap-1 h-8">
                              <ShieldAlert className="h-4 w-4" />
                              <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">Gestão</span>
                            </Button>
                          </ConfirmarEscalarGestao>
                        )}
                        {session?.user?.id && assignedOperatorId !== session.user.id && (
                          <Button
                            variant="outline"
                            size="sm"
                            title="Atribuir este atendimento a mim"
                            onClick={async () => {
                              if (!selectedChatId || !selectedChannelId) return;
                              try {
                                await transferChat({
                                  data: {
                                    channelId: selectedChannelId,
                                    chatId: selectedChatId,
                                    userId: session.user.id,
                                  },
                                  ...await getAuthHeaders(),
                                });
                                toast.success("Atendimento atribuído a você");
                                refetchChats();
                                queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
                              } catch (err: any) {
                                toast.error(err?.message || "Falha ao atribuir");
                              }
                            }}
                            className="gap-1 h-8"
                          >
                            <UserPlus className="h-4 w-4" />
                            <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">Atribuir a mim</span>
                          </Button>
                        )}
                        {selectedChatId && <BotaoRoboConversa chatId={selectedChatId} />}
                        {selectedChatId && !ehOutraEmpresa && <BotaoTesteInstalacao chatId={selectedChatId} />}
                        {selectedChatId && <BotaoInterno chatId={selectedChatId} />}
                        {selectedChatId && !ehOutraEmpresa && (
                          <MenuAcoesEquipamento
                            chatId={selectedChatId}
                            clienteDoc={(companyLookup as any)?.cnpj ?? null}
                            clienteNome={(companyLookup as any)?.name ?? null}
                            channelId={selectedChannelId || null}
                            companyId={companyLookup?.id ?? null}
                            contactName={chatDetail?.contact?.name || chatDetail?.description || null}
                            contactPhone={contactPhone || null}
                            placas={[ticketPlate, ...[...detectedPlates].reverse()].filter(Boolean)}
                            textos={messages.map((m) => m.text)}
                          />
                        )}
                        {ehOutraEmpresa && /instalador/i.test(empresaDaConversa) && (
                          <Button
                            variant="outline"
                            size="sm"
                            title={`Agendar OS no ${empresaDaConversa}`}
                            onClick={() => setPainelAgendar(true)}
                            className="gap-1 h-8"
                          >
                            <CalendarPlus className="h-4 w-4" />
                            <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">Agendar</span>
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          title="Finalizar atendimento"
                          onClick={() => {
                            // Conversa de outra empresa (ex.: Seu Instalador): finalização simples, sem o fluxo da Online.
                            if (empresaDosCanais[selectedChannelId]) {
                              setFinalizarOutraEmpresa(true);
                              return;
                            }
                            if (isUnidentified) {
                              setIdentModalOpen(true);
                              toast.info("Cadastre o contato para concluir a finalização.");
                              return;
                            }
                            if (!finalizeTipoPendencia) {
                              toast.error("Selecione a categoria do atendimento antes de finalizar.");
                              setHeaderExpanded(true);
                              return;
                            }
                            if (finalizeSubcategoryId && (finalizeEquipmentModels as any[]).length > 0 && !finalizeEquipmentModelId) {
                              toast.error("Selecione o modelo do equipamento.");
                              setHeaderExpanded(true);
                              return;
                            }

                            const tipoLabel = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao || "";
                            if (isTesteEquipamentoCategory(tipoLabel, teSettings)) {
                              setShowTeDialog(true);
                              return;
                            }
                            if (isLiberacaoCategory(tipoLabel)) {
                              setShowLiberacaoDialog(true);
                              return;
                            }
                            setShowFinalizeConfirm(true);
                          }}
                          disabled={finalizeMutation.isPending}
                          className="gap-1 h-8"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">Finalizar</span>
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 gap-1 px-2"
                          onClick={() => setHeaderExpanded((v) => !v)}
                          title={headerExpanded ? "Recolher controles" : "Mostrar controles"}
                          aria-expanded={headerExpanded}
                        >
                          <MoreHorizontal className="h-4 w-4" />
                          {headerExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </Button>
                      </div>
                    </div>

                    {/* Linha 2: controles secundários em cascata */}
                    {headerExpanded && (
                      <div className="px-2 sm:px-3 pb-2 pt-0 flex items-center gap-1 flex-wrap border-t border-border/40">
                        {/* Operador responsável */}
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-[10px] gap-1"
                              title="Clique para alterar o operador responsável"
                            >
                              <UserPlus className="h-3 w-3" />
                              <span className="text-muted-foreground">Resp.:</span>
                              <strong className="font-bold">
                                {(chatDetail as any)?.assignedFirstName || "atribuir"}
                              </strong>
                              <ChevronsUpDown className="ml-0.5 h-3 w-3 opacity-50" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-[240px] p-0" align="end">
                            <Command>
                              <CommandInput placeholder="Buscar operador..." className="text-xs h-8" />
                              <CommandList>
                                <CommandEmpty className="text-xs py-3 text-center">
                                  Nenhum operador encontrado
                                </CommandEmpty>
                                <CommandGroup heading="Atribuir responsável">
                                  {[...gsystemUsersList]
                                    .sort((a: any, b: any) => (b.status === "ONLINE" ? 1 : 0) - (a.status === "ONLINE" ? 1 : 0))
                                    .map((op: any) => {
                                    const isCurrent = (chatDetail as any)?.assignedUserId === op.id;
                                    return (
                                      <CommandItem
                                        key={op.id}
                                        value={op.name || op.id}
                                        onSelect={async () => {
                                          if (isCurrent) return;
                                          try {
                                            await transferChat({
                                              data: {
                                                channelId: selectedChannelId,
                                                chatId: selectedChatId!,
                                                userId: op.id,
                                              },
                                              ...(await getAuthHeaders()),
                                            });
                                            toast.success(`Atendimento atribuído a ${op.name}`);
                                            queryClient.invalidateQueries({
                                              queryKey: ["chat-detail", selectedChannelId, selectedChatId],
                                            });
                                            refetchChats();
                                          } catch (e: any) {
                                            toast.error(e?.message || "Erro ao alterar responsável");
                                          }
                                        }}
                                        className="text-xs"
                                      >
                                        <Check
                                          className={`mr-2 h-3 w-3 ${isCurrent ? "opacity-100" : "opacity-0"}`}
                                        />
                                        <span
                                          className={`mr-1.5 inline-block h-2 w-2 rounded-full ${
                                            op.status === "ONLINE" ? "bg-emerald-500" : "bg-muted-foreground/30"
                                          }`}
                                          title={op.status === "ONLINE" ? "Online" : "Offline"}
                                        />
                                        {op.name || "Sem nome"}
                                      </CommandItem>
                                    );
                                  })}
                                </CommandGroup>
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                        {(() => {
                          const detail = chatDetail as any;
                          const respId = detail?.assignedUserId;
                          const coAgents: Array<{ userId: string }> = detail?.coAgents || [];
                          const canJoin = !!user?.id && !!respId && respId !== user.id && !coAgents.some((a) => a.userId === user.id);
                          if (!canJoin) return null;
                          return (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs"
                              onClick={async () => {
                                try {
                                  await joinChatAsCoAgent({ data: { chatId: selectedChatId! }, ...(await getAuthHeaders()) });
                                  toast.success("Você entrou na conversa como co-atendente");
                                  queryClient.invalidateQueries({ queryKey: ["chat-detail", selectedChannelId, selectedChatId] });
                                } catch (e: any) {
                                  toast.error(e?.message || "Erro ao entrar");
                                }
                              }}
                            >
                              <UserPlus className="h-3 w-3 mr-1" /> Entrar
                            </Button>
                          );
                        })()}
                        {statusInfo && (
                          <Badge variant="outline" className={`text-xs ${statusInfo.color}`}>
                            {statusInfo.label}
                          </Badge>
                        )}
                        {detectedPlates.length > 0 && (
                          <Badge variant="outline" className="text-xs border-blue-300 text-blue-700">
                            🚗 {detectedPlates[detectedPlates.length - 1]}
                          </Badge>
                        )}
                        {!ehOutraEmpresa && (<>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button variant="outline" role="combobox" className="w-[180px] h-7 text-xs justify-between">
                              {finalizeTipoPendencia
                                ? (() => {
                                    const found = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia);
                                    return found ? (found.Descricao || "Sem nome") : "Categoria...";
                                  })()
                                : (tiposPendenciaError ? "Erro ao carregar" : "Categoria...")}
                              <ChevronsUpDown className="ml-1 h-3 w-3 shrink-0 opacity-50" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-[220px] p-0" align="start">
                            <Command>
                              <CommandInput placeholder="Buscar categoria..." className="text-xs h-8" />
                              <CommandList>
                                <CommandEmpty className="text-xs py-3 text-center">Nenhuma categoria encontrada</CommandEmpty>
                                <CommandGroup>
                                  {tiposPendencia.map((tipo) => {
                                    const key = tipo.Key || "";
                                    const label = tipo.Descricao || "Sem nome";
                                    return (
                                      <CommandItem
                                        key={key}
                                        value={label}
                                        onSelect={() => setFinalizeTipoPendencia(key)}
                                        className="text-xs"
                                      >
                                        <Check className={`mr-2 h-3 w-3 ${finalizeTipoPendencia === key ? "opacity-100" : "opacity-0"}`} />
                                        {label}
                                      </CommandItem>
                                    );
                                  })}
                                </CommandGroup>
                              </CommandList>
                            </Command>
                          </PopoverContent>
                        </Popover>
                        {(() => {
                          const tc = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia);
                          if (!tc || tc.termType === "none") return null;
                          return (
                            <ChatTermButton
                              ticketId={(currentTicket as any)?.id ?? null}
                              onSend={() => void openTermFlowForCategory(tc.Key)}
                            />
                          );
                        })()}
                        {finalizeTipoPendencia && finalizeSubcategoryOptions.length > 0 && (
                          <Select value={finalizeSubcategoryId || "__none__"} onValueChange={(v) => setFinalizeSubcategoryId(v === "__none__" ? "" : v)}>
                            <SelectTrigger className="w-[160px] h-7 text-xs">
                              <SelectValue placeholder="Sub-item..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="__none__">— Sem sub-item —</SelectItem>
                              {finalizeSubcategoryOptions.map((s: any) => (
                                <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        {finalizeSubcategoryId && (finalizeEquipmentModels as any[]).length > 0 && (
                          <div className="flex flex-col gap-0.5">
                            <Select value={finalizeEquipmentModelId} onValueChange={setFinalizeEquipmentModelId}>
                              <SelectTrigger className="w-[180px] h-7 text-xs">
                                <SelectValue placeholder="Modelo *" />
                              </SelectTrigger>
                              <SelectContent>
                                {(finalizeEquipmentModels as any[]).map((m: any) => (
                                  <SelectItem key={m.equipment_item_id} value={m.equipment_item_id}>{m.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {finalizeEquipmentModelsFallback && (
                              <span className="text-[9px] text-muted-foreground italic">
                                Catálogo completo de Liberação de Equipamento
                              </span>
                            )}
                          </div>
                        )}
                        {finalizeSubcategoryId && (finalizeEquipmentModels as any[]).length === 0 && (
                          <span className="text-[10px] text-muted-foreground italic">
                            Nenhum modelo cadastrado em Liberação de Equipamento
                          </span>
                        )}

                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 text-xs"
                          title="Vincular esse chamado"
                          onClick={() => setShowLinkTicketModal(true)}
                        >
                          <LinkIcon className="h-3.5 w-3.5" />
                          Vincular chamado
                        </Button>
                        </>)}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 text-xs"
                          title="Transferir"
                          onClick={() => setShowTransferModal(true)}
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          Transferir
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Messages */}
                  <div className="relative flex-1 min-h-0 flex flex-col">
                  <ScrollArea ref={chatScrollRef} className="flex-1 p-4 [&>div>div]:!block">
                    <div className="space-y-2">
                      {messages.length > 0 && hasOlder && (
                        <div className="flex justify-center mb-2">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs"
                            disabled={isLoadingOlder}
                            onClick={loadOlderMessages}
                          >
                            {isLoadingOlder ? (
                              <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Carregando...</>
                            ) : (
                              "Carregar mensagens anteriores"
                            )}
                          </Button>
                        </div>
                      )}
                      {chatDetail?.utcDhStartChat && (
                        <div className="text-center mb-4">
                          <Badge variant="secondary" className="text-xs">
                            Atendimento iniciado em {new Date(chatDetail.utcDhStartChat).toLocaleString("pt-BR")}
                          </Badge>
                        </div>
                      )}

                      {messages.length === 0 && (
                        <div className="text-center text-sm text-muted-foreground py-8">
                          <Loader2 className="h-5 w-5 animate-spin mx-auto mb-2" />
                          Carregando mensagens...
                        </div>
                      )}

                      {messages.map((msg, idx) => {
                        if (msg.isDeleted) return null;

                        const isSystem = msg.isSystemMessage;
                        const isMe = msg.isSentByMe;
                        const isPrivate = msg.isPrivate;
                        const isErased = estaApagada(msg.text);
                        const opcoesApagar = opcoesDeApagar({
                          from_me: !!isMe,
                          is_whisper: !!isPrivate,
                          is_bot_message: !!msg.isBotMessage,
                          zapi_message_id: (msg as any).zapiMessageId,
                          text: msg.text,
                        });
                        const canDelete = opcoesApagar.todos;
                        const canDeleteHere = opcoesApagar.soAqui;

                        if (isSystem) {
                          return (
                            <div key={msg.IdMessage || idx} className="text-center my-2">
                              <Badge variant="secondary" className="text-xs font-normal">
                                {msg.text}
                              </Badge>
                            </div>
                          );
                        }

                        const canReply = !isErased && !!msg.IdMessage && !!msg.zapiMessageId;

                        return (
                          <div
                            key={msg.IdMessage || idx}
                            id={msg.IdMessage ? `msg-${msg.IdMessage}` : undefined}
                            className={`group flex items-center gap-1 ${isMe ? "justify-end" : "justify-start"}`}
                          >
                            {(canReply || canDelete || canDeleteHere) && (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 opacity-0 group-hover:opacity-70 hover:opacity-100 [@media(hover:none)]:opacity-60 transition-opacity"
                                    title="Opções da mensagem"
                                  >
                                    <MoreVertical className="h-4 w-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align={isMe ? "end" : "start"}>
                                  {canReply && (
                                    <DropdownMenuItem
                                      onClick={() => {
                                        const snippet = (msg.text || (msg.mediaType ? `[${msg.mediaType}]` : "[mídia]")).slice(0, 200);
                                        const author = isMe
                                          ? (msg.senderFirstName || "Você")
                                          : (msg.senderName || chatDetail?.contact?.name || chatDetail?.description || "");
                                        setReplyingTo({
                                          id: msg.IdMessage as string,
                                          text: snippet,
                                          author,
                                        });
                                      }}
                                    >
                                      <Reply className="h-4 w-4 mr-2" />
                                      Responder
                                    </DropdownMenuItem>
                                  )}
                                  {canDelete && (
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onClick={() => {
                                        if (confirm("Apagar esta mensagem para todos? Esta ação não pode ser desfeita."))
                                          deleteMessageMutation.mutate({ messageId: msg.IdMessage as string, modo: "todos" });
                                      }}
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" />
                                      Apagar para todos
                                    </DropdownMenuItem>
                                  )}
                                  {canDeleteHere && (
                                    <DropdownMenuItem
                                      className="text-destructive focus:text-destructive"
                                      onClick={() => {
                                        if (confirm("Excluir esta mensagem do robô só do Gestão Online? O cliente continua vendo no WhatsApp."))
                                          deleteMessageMutation.mutate({ messageId: msg.IdMessage as string, modo: "so_aqui" });
                                      }}
                                    >
                                      <Trash2 className="h-4 w-4 mr-2" />
                                      Excluir só do Gestão Online
                                    </DropdownMenuItem>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            )}
                            <div
                              className={`max-w-[75%] min-w-0 rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere] ${
                                isErased
                                  ? "bg-muted/50 text-muted-foreground italic border border-dashed"
                                  : isPrivate
                                  ? "bg-amber-50 text-amber-900 border border-amber-200"
                                  : isMe
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted text-foreground"
                              }`}
                            >
                              {msg.replyTo && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!msg.replyTo?.id) return;
                                    const el = document.getElementById(`msg-${msg.replyTo.id}`);
                                    if (el) {
                                      el.scrollIntoView({ behavior: "smooth", block: "center" });
                                      el.classList.add("ring-2", "ring-primary");
                                      setTimeout(() => el.classList.remove("ring-2", "ring-primary"), 1500);
                                    }
                                  }}
                                  className={`block w-full text-left mb-1.5 rounded border-l-2 px-2 py-1 text-xs hover:opacity-80 transition-opacity ${
                                    isMe
                                      ? "border-primary-foreground/60 bg-primary-foreground/10"
                                      : "border-primary bg-background/60"
                                  }`}
                                >
                                  <div className="flex items-center gap-1 font-semibold opacity-80">
                                    <CornerDownRight className="h-3 w-3" />
                                    {msg.replyTo.author || "Mensagem"}
                                  </div>
                                  <div className="opacity-70 truncate whitespace-pre-wrap line-clamp-2">
                                    {msg.replyTo.text || "[mensagem]"}
                                  </div>
                                </button>
                              )}
                              {!isMe && msg.senderName && (
                                <p className="text-xs font-medium mb-1 opacity-70">{msg.senderName}</p>
                              )}
                              {isMe && (msg.senderFirstName || !isPrivate) && (
                                <p className="text-xs mb-1">
                                  <strong className="font-bold">{msg.senderFirstName || "Você"}</strong>
                                  {msg.isBotMessage && (
                                    <span className="opacity-80 font-normal"> (Mensagem automática)</span>
                                  )}
                                  {msg.isBotMessage && selectedChatId && (
                                    <AvaliacaoRobo chatId={selectedChatId} messageId={msg.IdMessage} texto={msg.text} />
                                  )}
                                  {msg.isCoAgent && msg.responsibleFirstName && (
                                    <span className="opacity-80 font-normal"> · via co-atendimento (responsável: {msg.responsibleFirstName})</span>
                                  )}
                                </p>
                              )}
                              {isPrivate && (
                                <p className="text-[10px] font-medium mb-1 opacity-60">🔒 Nota privada</p>
                              )}
                              {(msg.mediaUrl || msg.mediaType === "call" || msg.mediaType === "call_missed" || msg.mediaType === "location") && (
                                <div className="mb-1">
                                  <MessageMediaContent mediaUrl={msg.mediaUrl} mediaType={msg.mediaType} />
                                  {msg.mediaType === "audio" && msg.transcricao && (
                                    <p className="mt-1 rounded bg-black/5 px-2 py-1 text-xs italic dark:bg-white/10" title="Transcrição automática do áudio">📝 {msg.transcricao}</p>
                                  )}
                                  {msg.mediaType === "audio" && !msg.transcricao && msg.mediaUrl && msg.IdMessage && (
                                    <BotaoTranscrever messageId={msg.IdMessage} />
                                  )}
                                </div>
                              )}
                              {msg.text && (() => {
                                // Remove o prefixo "*Nome:* " (negrito WhatsApp) ou "Nome: "
                                // para não duplicar o nome do operador que já aparece no
                                // cabeçalho da bolha.
                                let displayText = msg.text;
                                if (isMe) {
                                  displayText = displayText.replace(/^\*[^*\n]+:\*\s+/, "");
                                } else if (msg.senderName) {
                                  const escaped = msg.senderName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                                  const re = new RegExp(`^\\*?${escaped}\\*?:\\s+`, "i");
                                  displayText = displayText.replace(re, "");
                                }
                                return <p className="whitespace-pre-wrap break-words">{displayText}</p>;
                              })()}
                              <div className={`flex items-center justify-end gap-1 mt-1 ${isMe ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                                {msg.dhMessage || msg.utcDhMessage ? (
                                  <span className="text-[10px]">
                                    {formatTime(msg.dhMessage || msg.utcDhMessage)}
                                  </span>
                                ) : null}
                                {isMe && !isPrivate && (
                                  <MessageStatusTicks status={msg._status} />
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      {isContactTyping && (
                        <TypingIndicator name={chatDetail?.contact?.name || chatDetail?.description} />
                      )}
                      <div ref={chatScrollEndRef} />
                    </div>
                  </ScrollArea>
                  {showJumpToBottom && (
                    <button
                      type="button"
                      onClick={jumpToBottom}
                      title="Ir para a última mensagem"
                      className="absolute bottom-4 right-4 z-10 flex items-center gap-1 rounded-full bg-primary text-primary-foreground shadow-lg px-3 py-2 text-xs font-medium hover:opacity-90 transition-opacity"
                    >
                      <ArrowDown className="h-4 w-4" />
                      {newMessagesWhileAway > 0 && (
                        <span className="rounded-full bg-destructive text-destructive-foreground text-[10px] px-1.5 py-0.5 leading-none">
                          {newMessagesWhileAway}
                        </span>
                      )}
                    </button>
                  )}
                  </div>

                  {/* Input */}
                  <div className="p-3 border-t space-y-2">
                    {replyingTo && (
                      <div className="flex items-start gap-2 rounded-md border-l-4 border-primary bg-muted/60 px-3 py-2">
                        <Reply className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-primary">
                            Respondendo a {replyingTo.author || "mensagem"}
                          </div>
                          <div className="text-xs text-muted-foreground line-clamp-2 whitespace-pre-wrap break-words">
                            {replyingTo.text}
                          </div>
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 shrink-0"
                          onClick={() => setReplyingTo(null)}
                          title="Cancelar resposta"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                    <div className="flex gap-2 items-end">
                      {/* Hidden file input */}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*,audio/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt,.zip"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handleFilePicked(f);
                          if (fileInputRef.current) fileInputRef.current.value = "";
                        }}
                      />
                      {/* External quick replies popover (controlled via state) */}
                      <QuickRepliesPopover
                        hideTrigger
                        open={quickRepliesMenuOpen}
                        onOpenChange={setQuickRepliesMenuOpen}
                        onPick={(text) => {
                          const resolved = applyQuickReplyVars(text, {
                            operatorName: profile?.name,
                            contactName: chatDetail?.contact?.name || chatDetail?.description,
                            protocol: currentTicket?.protocol_number != null ? formatTicketProtocol(currentTicket) : "",
                          });
                          setMessageInput((prev) => prev ? `${prev} ${resolved}` : resolved);
                          setActionsOpen(false);
                        }}
                      />
                      {/* Actions menu + */}
                      <div className="relative" ref={actionsMenuRef}>
                        <Button
                          size="icon"
                          variant="outline"
                          type="button"
                          className={`shrink-0 ${actionsOpen ? "bg-accent" : ""}`}
                          title="Ações"
                          onClick={() => setActionsOpen((v) => !v)}
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                        {actionsOpen && (
                          <div className="absolute bottom-full left-0 mb-2 bg-popover border rounded-xl shadow-lg p-3 flex flex-col gap-3 w-72 z-50">
                            <div className="grid grid-cols-4 gap-1.5">
                              <Button
                                size="icon"
                                variant="ghost"
                                type="button"
                                title="Anexar arquivo"
                                onClick={() => {
                                  fileInputRef.current?.click();
                                  setActionsOpen(false);
                                }}
                                disabled={mediaMutation.isPending || chatDetail?.status === 3 || whisperMode}
                              >
                                {mediaMutation.isPending ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Paperclip className="h-4 w-4" />
                                )}
                              </Button>
                              <AudioRecorderButton
                                disabled={mediaMutation.isPending || chatDetail?.status === 3 || whisperMode}
                                onRecorded={async (dataUrl) =>
                                  mediaMutation.mutateAsync({ kind: "audio", dataUrl })
                                }
                              />
                              <EmojiPickerButton
                                disabled={sendMutation.isPending || chatDetail?.status === 3}
                                onPick={(emoji: string) => setMessageInput((prev) => `${prev}${emoji}`)}
                              />
                              <Button
                                size="icon"
                                variant="ghost"
                                type="button"
                                title="Respostas rápidas"
                                onClick={() => {
                                  setQuickRepliesMenuOpen(true);
                                  setActionsOpen(false);
                                }}
                              >
                                <Zap className="h-4 w-4" />
                              </Button>
                            </div>
                            <Separator />
                            <div className="flex flex-col gap-1.5">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground px-1">Modos de envio</p>
                              <button
                                type="button"
                                className={`flex items-center gap-2.5 px-2.5 py-2.5 text-sm rounded-md border transition-colors text-left ${whisperMode ? "bg-amber-500/15 border-amber-500/60 text-amber-700 dark:text-amber-300" : "border-transparent hover:bg-accent"}`}
                                onClick={() => {
                                  setWhisperMode((v) => {
                                    const next = !v;
                                    if (next) { setNicknameMode(false); setSignAsUserId(""); }
                                    return next;
                                  });
                                }}
                              >
                                <EyeOff className="h-4 w-4 shrink-0" />
                                <span className="flex-1">Enviar sussurro</span>
                                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${whisperMode ? "bg-amber-500 text-white" : "bg-muted text-muted-foreground"}`}>
                                  {whisperMode ? "ATIVO" : "OFF"}
                                </span>
                              </button>
                              <button
                                type="button"
                                className={`flex items-center gap-2.5 px-2.5 py-2.5 text-sm rounded-md border transition-colors text-left ${!nicknameMode ? "bg-primary/10 border-primary/50 text-primary" : "border-transparent hover:bg-accent"}`}
                                onClick={() => {
                                  setNicknameMode((v) => {
                                    const next = !v;
                                    if (!next) { setWhisperMode(false); setSignAsUserId(""); }
                                    return next;
                                  });
                                }}
                              >
                                <UserX className="h-4 w-4 shrink-0" />
                                <span className="flex-1">Interagir sem apelido</span>
                                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${!nicknameMode ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
                                  {!nicknameMode ? "ATIVO" : "OFF"}
                                </span>
                              </button>
                              <div className={`flex flex-col gap-1.5 px-2.5 py-2 rounded-md border ${signAsUserId ? "bg-primary/10 border-primary/50" : "border-transparent"}`}>
                                <span className="text-sm flex items-center gap-2.5">
                                  <Users className="h-4 w-4 shrink-0" /> Assinar com:
                                </span>
                                <Select
                                  value={signAsUserId || "__me__"}
                                  onValueChange={(v) => {
                                    const id = v === "__me__" ? "" : v;
                                    setSignAsUserId(id);
                                    if (id) { setWhisperMode(false); setNicknameMode(true); }
                                  }}
                                >
                                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="__me__">Meu nome (padrão)</SelectItem>
                                    {signAsOperators.map((o) => (
                                      <SelectItem key={o.user_id} value={o.user_id}>{o.name}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              {currentTicket?.id && currentTicket?.protocol_number != null && (
                                <button
                                  type="button"
                                  className="flex items-center gap-2 px-2 py-1.5 text-sm rounded-md hover:bg-accent text-left"
                                  onClick={() => {
                                    navigate({
                                      to: "/atendimentos",
                                      search: { ticket: currentTicket.id } as any,
                                    });
                                    setActionsOpen(false);
                                  }}
                                >
                                  <FileText className="h-4 w-4 shrink-0" />
                                  Ir no Protocolo #{formatTicketProtocol(currentTicket)}
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                      <Textarea
                        placeholder={whisperMode ? "Sussurro interno (não vai para o cliente). Shift+Enter para nova linha." : (signAsName ? `Assinando como ${signAsName}. Shift+Enter para nova linha.` : !nicknameMode ? "Mensagem será enviada SEM seu nome. Shift+Enter para nova linha." : "Digite uma mensagem... (Shift+Enter para nova linha, Ctrl+V para colar arquivos)")}
                        value={messageInput}
                        onChange={(e) => setMessageInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        onPaste={(e) => {
                          if (whisperMode || chatDetail?.status === 3) return;
                          const items = e.clipboardData?.items;
                          if (!items || items.length === 0) return;
                          const files: File[] = [];
                          for (let i = 0; i < items.length; i++) {
                            const it = items[i];
                            if (it.kind === "file") {
                              const f = it.getAsFile();
                              if (f) files.push(f);
                            }
                          }
                          if (files.length === 0) return;
                          e.preventDefault();
                          files.forEach((f) => queueAttachment(f));
                        }}
                        disabled={sendMutation.isPending || chatDetail?.status === 3}
                        rows={3}
                        className={`flex-1 min-h-[72px] max-h-[192px] resize-none rounded-2xl py-3 px-4 overflow-y-auto ${whisperMode ? "border-amber-400 focus-visible:ring-amber-400" : ""}`}
                      />
                      <Button
                        onClick={handleSend}
                        disabled={!messageInput.trim() || sendMutation.isPending || chatDetail?.status === 3}
                        size="icon"
                        className={whisperMode ? "bg-amber-500 hover:bg-amber-600" : ""}
                      >
                        {sendMutation.isPending ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Mobile backdrop when right panel is open */}
            {showRightPanel && isMobile && (
              <div
                className="fixed inset-0 bg-background/60 backdrop-blur-sm z-30 md:hidden"
                onClick={() => setShowRightPanel(false)}
              />
            )}

            {/* Right panel with tabs */}
            {showRightPanel ? (
            <div className="w-[85vw] max-w-sm md:w-72 xl:w-80 shrink-0 border rounded-lg bg-card overflow-hidden flex flex-col relative max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:shadow-xl max-md:rounded-none">
              <Button
                variant="ghost"
                size="icon"
                className="absolute top-1 right-1 z-10 h-7 w-7"
                onClick={() => setShowRightPanel(false)}
                title="Ocultar painel de detalhes"
              >
                <PanelRightClose className="h-4 w-4" />
              </Button>
              {!chatDetail ? (
                <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground">
                  <div className="text-center">
                    <User className="h-8 w-8 mx-auto mb-2" />
                    <p>Detalhes do contato</p>
                  </div>
                </div>
              ) : (
                <Tabs defaultValue="empresa" className="flex flex-col flex-1 overflow-hidden">
                  <TabsList className="w-full rounded-none border-b shrink-0">
                    <TabsTrigger value="empresa" className="flex-1 text-xs">
                      <Building2 className="h-3 w-3 mr-1" /> Empresa
                    </TabsTrigger>
                    <TabsTrigger value="contato" className="flex-1 text-xs">
                      <User className="h-3 w-3 mr-1" /> Contato
                    </TabsTrigger>
                    <TabsTrigger value="historico" className="flex-1 text-xs">
                      <History className="h-3 w-3 mr-1" /> Histórico
                    </TabsTrigger>
                    <TabsTrigger value="controle" className="flex-1 text-xs">
                      <FileSpreadsheet className="h-3 w-3 mr-1" /> Controle
                    </TabsTrigger>
                    {aiEnabled && (
                      <TabsTrigger value="ia" className="flex-1 text-xs">
                        <Bot className="h-3 w-3 mr-1" /> Supervisor IA
                      </TabsTrigger>
                    )}
                  </TabsList>

                  {/* Empresa Tab */}
                  <TabsContent value="empresa" className="flex-1 overflow-auto m-0">
                    <ScrollArea className="h-full">
                      <div className="p-4 space-y-4">
                        {/* Dados da conversa (saíram do cabeçalho — layout B) */}
                        <div className="space-y-2 rounded-md border border-border/60 p-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-muted-foreground">Telefone</span>
                            <span className="font-medium truncate">{chatDetail.contact?.number || chatDetail.contact?.secondaryName || "—"}</span>
                          </div>
                          {assignedOperator && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground">Operador</span>
                              <span className="font-medium truncate">{assignedOperator}</span>
                            </div>
                          )}
                          {statusInfo && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-muted-foreground">Status</span>
                              <Badge variant="outline" className={`text-[10px] ${statusInfo.color}`}>{statusInfo.label}</Badge>
                            </div>
                          )}
                          {companyPlatforms.length > 0 && (
                            <div className="space-y-1">
                              <span className="text-muted-foreground">Plataformas</span>
                              <div className="flex flex-wrap gap-1">
                                {companyPlatforms.map((p) => (
                                  <Badge key={p.id} variant="outline" className="text-[10px] px-1.5 py-0 whitespace-nowrap">{p.name}</Badge>
                                ))}
                              </div>
                            </div>
                          )}
                          {localZapiChat?.id && (
                            <div className="space-y-1">
                              <span className="text-muted-foreground">Etiquetas</span>
                              <ChatTags
                                chatRowId={localZapiChat.id}
                                initialTags={(localZapiChat.tags as unknown as ChatTag[]) || []}
                                size="xs"
                              />
                            </div>
                          )}
                        </div>
                        {ehOutraEmpresa ? (
                          <PainelSeuInstalador
                            chatId={selectedChatId}
                            channelId={selectedChannelId}
                            empresa={empresaDaConversa}
                            aoAgendar={/instalador/i.test(empresaDaConversa) ? () => setPainelAgendar(true) : undefined}
                          />
                        ) : companyPanelData && !changingCompany && !linkingSubClient ? (
                          <>
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Building2 className="h-5 w-5 text-primary" />
                                <h3 className="font-semibold text-foreground">{companyPanelData.name}</h3>
                              </div>
                            <div className="flex items-center gap-1">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-xs h-7"
                                onClick={() => setChangingCompany(true)}
                              >
                                <ArrowRightLeft className="h-3 w-3 mr-1" /> Alterar
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-xs h-7"
                                title="Vincular contato a um subcliente"
                                onClick={() => { setLinkingSubClient(true); setChangingCompany(false); }}
                              >
                                <Users className="h-3 w-3 mr-1" /> Sub
                              </Button>
                            </div>
                            </div>

                            {subClientLookup && (
                              <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 p-2">
                                <Users className="h-4 w-4 text-primary shrink-0" />
                                <div className="min-w-0">
                                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Sub-cliente</p>
                                  <p className="text-sm font-medium truncate">{(subClientLookup as any).name}</p>
                                </div>
                              </div>
                            )}

                            {(subClientLookup as any)?.instructions && (
                              <div>
                                <p className="text-xs text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                                  <FileText className="h-3 w-3" /> Instruções do Sub-cliente
                                </p>
                                <div className="mt-1 p-3 bg-amber-50 border border-amber-200 rounded-md">
                                  <p className="text-sm text-amber-900 whitespace-pre-wrap">
                                    {(subClientLookup as any).instructions}
                                  </p>
                                </div>
                              </div>
                            )}

                            {companyPanelData.cnpj && (
                              <DetailRow label="CNPJ" value={companyPanelData.cnpj} />
                            )}


                            {companyPanelData.instructions && (
                              <div>
                                <p className="text-xs text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                                  <FileText className="h-3 w-3" /> Instruções de Atendimento
                                </p>
                                <div className="mt-1 p-3 bg-amber-50 border border-amber-200 rounded-md">
                                  <p className="text-sm text-amber-900 whitespace-pre-wrap">
                                    {companyPanelData.instructions}
                                  </p>
                                </div>
                              </div>
                            )}

                            {companyPanelData.emails && (companyPanelData.emails as string[]).length > 0 && (
                              <div>
                                <p className="text-xs text-muted-foreground uppercase tracking-wider">E-mails</p>
                                <div className="mt-1 space-y-1">
                                  {(companyPanelData.emails as string[]).map((email: string, i: number) => (
                                    <p key={i} className="text-sm text-foreground">{email}</p>
                                  ))}
                                </div>
                              </div>
                            )}

                            {companyPanelData.phone && (
                              <DetailRow label="Telefone principal" value={companyPanelData.phone} />
                            )}

                            {companyPanelData.notes && (
                              <DetailRow label="Observações" value={companyPanelData.notes} />
                            )}

                            <CompanySharedNote key={companyPanelData.id} companyId={companyPanelData.id} />
                          </>
                        ) : (
                          <div className="space-y-3">
                            {linkingSubClient ? (
                              <>
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2 text-muted-foreground">
                                    <Users className="h-4 w-4" />
                                    <p className="text-sm font-medium">Vincular a subcliente</p>
                                  </div>
                                  <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setLinkingSubClient(false)}>
                                    <X className="h-3 w-3 mr-1" /> Cancelar
                                  </Button>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  Selecione um subcliente cadastrado para vincular o número {contactPhone || "deste contato"}:
                                </p>
                                <SubClientLinker
                                  contactPhone={contactPhone}
                                  ticketId={currentTicket?.id}
                                  onSuccess={async () => {
                                    setLinkingSubClient(false);
                                    queryClient.invalidateQueries({ queryKey: ["sub-client-lookup"] });
                                    queryClient.invalidateQueries({ queryKey: ["company-lookup"] });
                                    await refetchTicket();
                                  }}
                                />
                                <Separator />
                              </>
                            ) : changingCompany && companyPanelData ? (
                              <>
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2 text-muted-foreground">
                                    <ArrowRightLeft className="h-4 w-4" />
                                    <p className="text-sm font-medium">Alterar empresa</p>
                                  </div>
                                  <Button size="sm" variant="ghost" className="text-xs h-7" onClick={() => setChangingCompany(false)}>
                                    <X className="h-3 w-3 mr-1" /> Cancelar
                                  </Button>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  Atualmente vinculado a <strong>{companyPanelData.name}</strong>. Selecione outra empresa:
                                </p>
                              </>
                            ) : (
                              <>
                                <div className="flex items-center gap-2 text-muted-foreground">
                                  <AlertCircle className="h-4 w-4" />
                                  <p className="text-sm">Cliente não identificado</p>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  O número {contactPhone || "deste contato"} não está vinculado a nenhuma empresa.
                                </p>
                              </>
                            )}
                            <Separator />
                            <p className="text-xs font-medium text-foreground">Vincular a uma empresa:</p>
                            <Select
                              onValueChange={(companyId) => {
                                linkCompanyMutation.mutate(companyId);
                                setChangingCompany(false);
                              }}
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue placeholder="Selecionar empresa..." />
                              </SelectTrigger>
                              <SelectContent>
                                {allCompanies.map((c: any) => (
                                  <SelectItem key={c.value} value={c.value}>{c.name}{c.fantasia && c.fantasia !== c.name ? ` (${c.fantasia})` : ""}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <Button variant="outline" size="sm" className="w-full" asChild>
                              <a href="/empresas">
                                <Building2 className="h-3 w-3 mr-1" /> Cadastrar nova empresa
                              </a>
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full"
                              onClick={() => { setLinkingSubClient(true); setChangingCompany(false); }}
                            >
                              <Users className="h-3 w-3 mr-1" /> Vincular a subcliente
                            </Button>
                          </div>
                        )}

                        {/* Plate field */}
                        <Separator />
                        <div className="space-y-2">
                          <p className="text-xs text-muted-foreground uppercase tracking-wider">Placa do Veículo</p>
                          <div className="flex gap-2">
                            <Input
                              value={ticketPlate}
                              onChange={(e) => setTicketPlate(e.target.value.toUpperCase())}
                              placeholder="ABC1D23"
                              className="flex-1"
                            />
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => updatePlateMutation.mutate(ticketPlate)}
                              disabled={updatePlateMutation.isPending}
                            >
                              Salvar
                            </Button>
                          </div>
                          {detectedPlates.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              <span className="text-[10px] text-muted-foreground">Detectadas:</span>
                              {detectedPlates.map((p) => (
                                <Badge
                                  key={p}
                                  variant="outline"
                                  className="text-[10px] cursor-pointer"
                                  onClick={() => setTicketPlate(p)}
                                >
                                  {p}
                                </Badge>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </ScrollArea>
                  </TabsContent>

                  {/* Contato Tab */}
                  <TabsContent value="contato" className="flex-1 overflow-auto m-0">
                    <ScrollArea className="h-full">
                      <div className="p-4 space-y-4">
                        <div className="text-center">
                          <Avatar className="h-16 w-16 mx-auto">
                            {chatDetail.contact?.linkImage &&
                              !chatDetail.contact.linkImage.includes("avatar-default") && (
                                <AvatarImage src={chatDetail.contact.linkImage} />
                              )}
                            <AvatarFallback className="text-lg bg-primary/10 text-primary">
                              {(chatDetail.description || chatDetail.contact?.name || "?").substring(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          {editingContactName ? (
                            <div className="mt-3 flex items-center gap-1 justify-center">
                              <Input
                                value={contactNameDraft}
                                onChange={(e) => setContactNameDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveContactName();
                                  if (e.key === "Escape") setEditingContactName(false);
                                }}
                                placeholder="Nome do contato"
                                maxLength={120}
                                autoFocus
                                className="h-8 text-sm max-w-[220px]"
                                disabled={savingContactName}
                              />
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={handleSaveContactName}
                                disabled={savingContactName}
                                title="Salvar"
                              >
                                {savingContactName ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={() => setEditingContactName(false)}
                                disabled={savingContactName}
                                title="Cancelar"
                              >
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ) : (
                            <div className="mt-3 flex items-center gap-1 justify-center group">
                              <h3 className="font-medium text-foreground">
                                {chatDetail.contact?.name || chatDetail.description || "Contato"}
                              </h3>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-6 w-6 opacity-60 hover:opacity-100"
                                onClick={() => {
                                  setContactNameDraft(chatDetail.contact?.name || chatDetail.description || "");
                                  setEditingContactName(true);
                                }}
                                title="Alterar nome do contato"
                              >
                                <Pencil className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                          {editingContactPhone ? (
                            <div className="mt-1 flex items-center gap-1 justify-center">
                              <Input
                                value={contactPhoneDraft}
                                onChange={(e) => setContactPhoneDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveContactPhone();
                                  if (e.key === "Escape") setEditingContactPhone(false);
                                }}
                                placeholder="DDD + número"
                                maxLength={20}
                                autoFocus
                                className="h-8 text-sm max-w-[180px]"
                                disabled={savingContactPhone}
                              />
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={handleSaveContactPhone}
                                disabled={savingContactPhone}
                                title="Salvar"
                              >
                                {savingContactPhone ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                onClick={() => setEditingContactPhone(false)}
                                disabled={savingContactPhone}
                                title="Cancelar"
                              >
                                <X className="h-3 w-3" />
                              </Button>
                            </div>
                          ) : (
                            chatDetail.contact?.number && (
                              <p className="text-sm text-muted-foreground flex items-center justify-center gap-1 mt-1 group">
                                <Phone className="h-3 w-3" />
                                {chatDetail.contact.secondaryName || chatDetail.contact.number}
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  className="h-5 w-5 opacity-60 hover:opacity-100"
                                  onClick={() => {
                                    setContactPhoneDraft(chatDetail.contact?.number || "");
                                    setEditingContactPhone(true);
                                  }}
                                  title="Alterar telefone do contato"
                                >
                                  <Pencil className="h-3 w-3" />
                                </Button>
                              </p>
                            )
                          )}
                        </div>

                        <Separator />

                        <div className="space-y-3">
                          {currentTicket?.protocol_number != null && (
                            <DetailRow label="Protocolo" value={`#${formatTicketProtocol(currentTicket)}`} mono />
                          )}
                          {statusInfo && (
                            <div>
                              <p className="text-xs text-muted-foreground uppercase tracking-wider">Status</p>
                              <Badge variant="outline" className={`mt-1 ${statusInfo.color}`}>
                                {statusInfo.label}
                              </Badge>
                            </div>
                          )}
                          {chatDetail.currentSector?.description && (
                            <DetailRow label="Setor" value={chatDetail.currentSector.description} />
                          )}
                          {chatDetail.currentUser?.name && (
                            <DetailRow label="Atendente" value={chatDetail.currentUser.name} />
                          )}
                          {chatDetail.currentOrganization?.description && (
                            <DetailRow label="Organização" value={chatDetail.currentOrganization.description} />
                          )}
                          {chatDetail.utcDhStartChat && (
                            <div>
                              <p className="text-xs text-muted-foreground uppercase tracking-wider">Início</p>
                              <p className="text-sm mt-1 flex items-center gap-1 text-foreground">
                                <Clock className="h-3 w-3" />
                                {new Date(chatDetail.utcDhStartChat).toLocaleString("pt-BR")}
                              </p>
                            </div>
                          )}

                          {/* Time metrics */}
                          {(chatDetail.timeInWaiting || chatDetail.timeInManual || chatDetail.timeInAutomatic) && (
                            <>
                              <Separator />
                              <p className="text-xs text-muted-foreground uppercase tracking-wider">Tempos</p>
                              <div className="grid grid-cols-2 gap-2">
                                {chatDetail.timeInWaiting !== undefined && chatDetail.timeInWaiting > 0 && (
                                  <TimeMetric label="Espera" seconds={chatDetail.timeInWaiting} />
                                )}
                                {chatDetail.timeInManual !== undefined && chatDetail.timeInManual > 0 && (
                                  <TimeMetric label="Atendimento" seconds={chatDetail.timeInManual} />
                                )}
                                {chatDetail.timeInAutomatic !== undefined && chatDetail.timeInAutomatic > 0 && (
                                  <TimeMetric label="Automático" seconds={chatDetail.timeInAutomatic} />
                                )}
                                {chatDetail.timeInOutOfHour !== undefined && chatDetail.timeInOutOfHour > 0 && (
                                  <TimeMetric label="Fora do horário" seconds={chatDetail.timeInOutOfHour} />
                                )}
                              </div>
                            </>
                          )}

                          {chatDetail.contact?.tags && chatDetail.contact.tags.length > 0 && (
                            <>
                              <Separator />
                              <div>
                                <p className="text-xs text-muted-foreground uppercase tracking-wider">Tags</p>
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {chatDetail.contact.tags.map((tag, i) => (
                                    <Badge key={i} variant="secondary" className="text-xs">
                                      {tag.name || String(tag)}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            </>
                          )}

                          <Separator />
                          <DetailRow label="Mensagens" value={`${messages.length} mensagem(ns)`} />

                          {crmContactLookup && (
                            <>
                              <Separator />
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <p className="text-xs text-muted-foreground uppercase tracking-wider">CRM / Oportunidades</p>
                                  <Badge variant="secondary" className="text-[10px]">
                                    <UserPlus className="h-2.5 w-2.5 mr-1" />
                                    Contato CRM
                                  </Badge>
                                </div>
                                {contactOpportunities.length > 0 ? (
                                  <div className="space-y-1">
                                    {contactOpportunities.slice(0, 3).map((o: any) => (
                                      <div key={o.id} className="flex items-center justify-between text-xs border rounded p-2">
                                        <span className="truncate">{o.title}</span>
                                        <Badge variant="outline" className="text-[10px]">{o.status}</Badge>
                                      </div>
                                    ))}
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="w-full"
                                      onClick={() => createOpportunityMutation.mutate()}
                                      disabled={createOpportunityMutation.isPending}
                                    >
                                      {createOpportunityMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin mr-2" /> : <Plus className="h-3 w-3 mr-2" />}
                                      Nova oportunidade
                                    </Button>
                                  </div>
                                ) : (
                                  <Button
                                    size="sm"
                                    className="w-full"
                                    onClick={() => createOpportunityMutation.mutate()}
                                    disabled={createOpportunityMutation.isPending}
                                  >
                                    {createOpportunityMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin mr-2" /> : <Plus className="h-3 w-3 mr-2" />}
                                    Criar oportunidade
                                  </Button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </ScrollArea>
                  </TabsContent>

                  {/* Histórico Tab */}
                  <TabsContent value="historico" className="flex-1 overflow-auto m-0">
                    <ScrollArea className="h-full">
                      <div className="p-4 space-y-4">
                        <div className="flex items-center gap-2">
                          <History className="h-4 w-4 text-primary" />
                          <p className="text-sm font-medium text-foreground">
                            Histórico de Atendimentos
                          </p>
                        </div>

                        {(() => {
                          const merged = [
                            ...(contactHistory as any[]),
                            ...((plateHistory as any[]).filter(
                              (p) => !(contactHistory as any[]).some((c) => c.id === p.id),
                            )),
                          ];
                          if (!merged.length) {
                            return (
                              <div className="text-center py-8 text-muted-foreground">
                                <p className="text-sm">Sem atendimentos anteriores</p>
                                <p className="text-xs mt-1">
                                  Histórico aparecerá conforme novos chamados forem abertos para este contato ou placa.
                                </p>
                              </div>
                            );
                          }
                          return (
                            <>
                              {activePlate && (
                                <p className="text-xs text-muted-foreground">
                                  Inclui chamados com a placa{" "}
                                  <Badge variant="outline" className="text-xs">{activePlate}</Badge>
                                </p>
                              )}
                              <ContactHistoryPanel tickets={merged as any} />
                            </>
                          );
                        })()}
                      </div>
                    </ScrollArea>
                  </TabsContent>

                  {/* Controle Tab */}
                  <TabsContent value="controle" className="flex-1 overflow-auto m-0">
                    <ChatControleTab
                      chatId={selectedChatId || null}
                      contactInfo={{
                        name: chatDetail?.contact?.name || chatDetail?.description || null,
                        phone: contactPhone || null,
                        protocol: (currentTicket as any)?.protocol || (currentTicket as any)?.pendencia_key || null,
                        companyName: (currentTicket as any)?.company_name || (currentTicket as any)?.companies?.name || null,
                      }}
                    />
                  </TabsContent>

                  {/* IA Tab */}
                  <TabsContent value="ia" className="flex-1 overflow-hidden m-0 flex flex-col">
                    {/* Service time badge */}
                    {serviceTimeMinutes !== null && (
                      <div className={`px-3 py-2 border-b flex items-center gap-2 text-xs ${serviceTimeMinutes > 15 ? "bg-destructive/10 text-destructive" : "bg-muted"}`}>
                        <Timer className="h-3 w-3" />
                        <span className="font-medium">Tempo de atendimento: {serviceTimeMinutes} min</span>
                        {serviceTimeMinutes > 15 && <span>⚠️ Acima do ideal</span>}
                      </div>
                    )}

                    {/* AI Messages */}
                    <ScrollArea className="flex-1">
                      <div className="p-3 space-y-3">
                        {aiMessages.length === 0 && !aiLoading && (
                          <div className="text-center py-8 text-muted-foreground">
                            <Bot className="h-8 w-8 mx-auto mb-2 opacity-50" />
                            <p className="text-xs font-medium">Supervisor IA</p>
                            <p className="text-[10px] mt-1">
                              A IA analisa automaticamente a conversa e instrui você sobre como proceder.
                            </p>
                            <Button
                              size="sm"
                              variant="outline"
                              className="mt-3 text-xs"
                              onClick={() => handleAiSend("Analise a conversa atual e dê instruções diretas sobre como devo proceder agora.")}
                              disabled={aiLoading || messages.length === 0}
                            >
                              <Bot className="h-3 w-3 mr-1" /> Analisar Conversa
                            </Button>
                          </div>
                        )}
                        {aiMessages.map((msg, i) => (
                          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                            <div className={`max-w-[90%] rounded-lg px-3 py-2 text-xs ${msg.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                              {msg.role === "assistant" ? (
                                <div className="prose prose-xs max-w-none dark:prose-invert [&_p]:text-xs [&_li]:text-xs [&_h1]:text-sm [&_h2]:text-xs [&_h3]:text-xs">
                                  <ReactMarkdown>{msg.content}</ReactMarkdown>
                                </div>
                              ) : (
                                <p className="whitespace-pre-wrap break-words">{msg.content}</p>
                              )}
                            </div>
                          </div>
                        ))}
                        {aiLoading && (
                          <div className="flex justify-start">
                            <div className="bg-muted rounded-lg px-3 py-2">
                              <Loader2 className="h-3 w-3 animate-spin" />
                            </div>
                          </div>
                        )}
                        <div ref={aiChatEndRef} />
                      </div>
                    </ScrollArea>

                    {/* AI Input */}
                    <div className="border-t p-2 shrink-0 space-y-1">
                      <div className="flex gap-1">
                        <Input
                          value={aiInput}
                          onChange={(e) => setAiInput(e.target.value)}
                          placeholder="Pergunte à IA..."
                          className="text-xs h-8"
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handleAiSend();
                            }
                          }}
                        />
                        <Button size="icon" className="h-8 w-8 shrink-0" onClick={() => handleAiSend()} disabled={aiLoading || !aiInput.trim()}>
                          <Send className="h-3 w-3" />
                        </Button>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="w-full text-[10px] h-6"
                        onClick={() => handleAiSend("Reavalie a conversa atualizada e dê novas instruções diretas sobre como proceder.")}
                        disabled={aiLoading || messages.length === 0}
                      >
                        <Bot className="h-3 w-3 mr-1" /> Reanalisar conversa
                      </Button>
                    </div>
                  </TabsContent>
                </Tabs>
              )}
            </div>
            ) : (
              <Button
                variant="outline"
                size="icon"
                className="shrink-0 h-8 w-8 self-start mt-1"
                onClick={() => setShowRightPanel(true)}
                title="Mostrar painel de detalhes"
              >
                <PanelRightOpen className="h-4 w-4" />
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Identification Modal */}
      <Dialog open={identModalOpen} onOpenChange={(open) => { if (!open) { setIdentModalOpen(false); setIdentModalDismissed((prev) => ({ ...prev, [selectedChatId]: true })); } }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-amber-500" />
              Cliente não identificado
            </DialogTitle>
            <DialogDescription>
              O número <strong>{contactPhone}</strong> não está vinculado a nenhum cliente. Escolha uma ação ou feche para continuar sem identificar.
            </DialogDescription>
          </DialogHeader>

          <Tabs value={identTab} onValueChange={(v) => setIdentTab(v as any)} className="mt-2">
            <TabsList className="w-full">
              <TabsTrigger value="vincular" className="flex-1 text-xs">
                <LinkIcon className="h-3 w-3 mr-1" /> Vincular
              </TabsTrigger>
              <TabsTrigger value="vincular-sub" className="flex-1 text-xs">
                <LinkIcon className="h-3 w-3 mr-1" /> Vincular Sub
              </TabsTrigger>
              <TabsTrigger value="subcliente" className="flex-1 text-xs">
                <UserPlus className="h-3 w-3 mr-1" /> Novo Sub
              </TabsTrigger>
              <TabsTrigger value="crm" className="flex-1 text-xs">
                <UserPlus className="h-3 w-3 mr-1" /> CRM
              </TabsTrigger>
              <TabsTrigger value="tecnico" className="flex-1 text-xs">
                <Wrench className="h-3 w-3 mr-1" /> Técnico
              </TabsTrigger>
            </TabsList>

            {/* Vincular a empresa existente */}
            <TabsContent value="vincular" className="space-y-3 mt-3">
              <p className="text-sm text-muted-foreground">
                Vincule este número a uma empresa já cadastrada.
              </p>
              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar empresa por nome..."
                  className="pl-8"
                  value={companySearch}
                  onChange={(e) => setCompanySearch(e.target.value)}
                />
              </div>
              {companiesLoading ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Carregando empresas...
                </div>
              ) : (() => {
                const filtered = allCompanies.filter((c: any) => {
                  if (!companySearch) return true;
                  const term = companySearch.toLowerCase();
                  return c.name?.toLowerCase().includes(term) || c.fantasia?.toLowerCase().includes(term) || c.cnpj?.includes(term);
                });
                return filtered.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-2">Nenhuma empresa encontrada.</p>
                ) : (
                  <div className="max-h-48 overflow-y-auto space-y-1 border rounded-md p-1">
                    {filtered.slice(0, 50).map((c: any) => (
                      <button
                        key={c.value}
                        onClick={() => linkCompanyDirectMutation.mutate(c.value)}
                        disabled={linkCompanyDirectMutation.isPending}
                        className="w-full text-left p-2 rounded text-sm hover:bg-accent/50 transition-colors"
                      >
                        <p className="font-medium">{c.name}</p>
                        {c.fantasia && c.fantasia !== c.name && (
                          <p className="text-xs text-muted-foreground">{c.fantasia}</p>
                        )}
                      </button>
                    ))}
                  </div>
                );
              })()}
              {linkCompanyDirectMutation.isPending && (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Vinculando...
                </div>
              )}
            </TabsContent>


            {/* Vincular a sub-cliente existente */}
            <TabsContent value="vincular-sub" className="space-y-3 mt-3">
              <p className="text-sm text-muted-foreground">
                Vincule este número a um sub-cliente já cadastrado.
              </p>
              <SubClientLinker
                contactPhone={contactPhone}
                ticketId={currentTicket?.id}
                onSuccess={async () => {
                  setIdentModalOpen(false);
                  setIdentModalDismissed((prev) => ({ ...prev, [selectedChatId]: true }));
                  queryClient.invalidateQueries({ queryKey: ["sub-client-lookup"] });
                  queryClient.invalidateQueries({ queryKey: ["company-lookup"] });
                  await refetchTicket();
                  retryPendenciaCreation();
                }}
              />
            </TabsContent>

            {/* Criar sub-cliente */}
            <TabsContent value="subcliente" className="space-y-3 mt-3">
              <p className="text-sm text-muted-foreground">
                Cadastre como sub-cliente de uma empresa existente.
              </p>
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">Empresa pai *</Label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Buscar empresa..."
                      className="pl-8"
                      value={identForm.companyId ? (allCompanies.find((c: any) => c.value === identForm.companyId)?.name || "") : companySearch}
                      onChange={(e) => {
                        setCompanySearch(e.target.value);
                        if (identForm.companyId) setIdentForm((f) => ({ ...f, companyId: "" }));
                      }}
                    />
                  </div>
                  {!identForm.companyId && companySearch && !companiesLoading && (
                    <div className="max-h-32 overflow-y-auto space-y-0.5 border rounded-md p-1 mt-1">
                      {allCompanies
                        .filter((c: any) => {
                          const term = companySearch.toLowerCase();
                          return c.name?.toLowerCase().includes(term) || c.fantasia?.toLowerCase().includes(term);
                        })
                        .slice(0, 30)
                        .map((c: any) => (
                          <button
                            key={c.value}
                            onClick={() => {
                              setIdentForm((f) => ({ ...f, companyId: c.value }));
                              setCompanySearch("");
                            }}
                            className="w-full text-left p-1.5 rounded text-xs hover:bg-accent/50 transition-colors"
                          >
                            {c.name}{c.fantasia && c.fantasia !== c.name ? ` (${c.fantasia})` : ""}
                          </button>
                        ))}
                    </div>
                  )}
                  {identForm.companyId && (
                    <p className="text-xs text-muted-foreground mt-1">
                      ✓ <strong>{allCompanies.find((c: any) => c.value === identForm.companyId)?.name}</strong>
                      <button className="ml-2 text-xs underline" onClick={() => setIdentForm((f) => ({ ...f, companyId: "" }))}>trocar</button>
                    </p>
                  )}
                </div>
                <div>
                  <Label className="text-xs">Nome *</Label>
                  <Input value={identForm.name} onChange={(e) => setIdentForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nome do contato" />
                </div>
                <div>
                  <Label className="text-xs">Contato (Telefone)</Label>
                  <Input value={identForm.phone} readOnly className="bg-muted" />
                </div>
                <div>
                  <Label className="text-xs">E-mail</Label>
                  <Input type="email" value={identForm.email} onChange={(e) => setIdentForm((f) => ({ ...f, email: e.target.value }))} />
                </div>
                <div>
                  <Label className="text-xs">Observações</Label>
                  <Textarea rows={2} value={identForm.notes} onChange={(e) => setIdentForm((f) => ({ ...f, notes: e.target.value }))} />
                </div>
              </div>
              <Button
                className="w-full"
                onClick={() => createSubClientMutation.mutate()}
                disabled={!identForm.name || !identForm.companyId || createSubClientMutation.isPending}
              >
                {createSubClientMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <UserPlus className="h-4 w-4 mr-2" />}
                Cadastrar Sub-cliente
              </Button>
            </TabsContent>

            {/* Cadastrar no CRM */}
            <TabsContent value="crm" className="space-y-3 mt-3">
              <p className="text-sm text-muted-foreground">
                Cadastre como novo contato no CRM.
              </p>
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">Tipo de pessoa *</Label>
                  <div className="grid grid-cols-3 gap-2 mt-1">
                    <Button
                      type="button"
                      size="sm"
                      variant={identForm.contactType === "PF" ? "default" : "outline"}
                      onClick={() => setIdentForm((f) => ({ ...f, contactType: "PF", categoryId: "", supplierCategory: "" }))}
                    >
                      PF · Pessoa Física
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={identForm.contactType === "PJ" ? "default" : "outline"}
                      onClick={() => setIdentForm((f) => ({ ...f, contactType: "PJ", supplierCategory: "" }))}
                    >
                      PJ · Pessoa Jurídica
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={identForm.contactType === "FORN" ? "default" : "outline"}
                      onClick={() => setIdentForm((f) => ({ ...f, contactType: "FORN", categoryId: "" }))}
                    >
                      Fornecedor
                    </Button>
                  </div>
                </div>
                {identForm.contactType === "FORN" && (
                  <div className="space-y-2 rounded-md border border-border p-2 bg-muted/30">
                    <div>
                      <Label className="text-xs">Categoria do fornecedor *</Label>
                      <Input
                        value={identForm.supplierCategory}
                        onChange={(e) => setIdentForm((f) => ({ ...f, supplierCategory: e.target.value }))}
                        placeholder="Ex: Toner, Peças, Logística..."
                      />
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Use o campo "Observações" abaixo para detalhes adicionais.
                    </p>
                  </div>
                )}
                {identForm.contactType === "PJ" && (
                  <div className="space-y-2">
                    <Label className="text-xs">Categoria (PJ)</Label>
                    <Select
                      value={identForm.categoryId || "none"}
                      onValueChange={(v) => setIdentForm((f) => ({ ...f, categoryId: v === "none" ? "" : v }))}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione a categoria..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Sem categoria</SelectItem>
                        {crmCategories.length === 0 ? (
                          <div className="px-2 py-1.5 text-xs text-muted-foreground">
                            Nenhuma categoria cadastrada
                          </div>
                        ) : (
                          crmCategories.map((c: any) => (
                            <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                          ))
                        )}
                      </SelectContent>
                    </Select>
                    <div className="rounded-md border border-border p-2 space-y-2">
                      <div className="flex gap-2">
                        <Input
                          value={crmCategoryDraft}
                          onChange={(e) => setCrmCategoryDraft(e.target.value)}
                          placeholder="Nova categoria PJ"
                          className="h-8 text-xs"
                        />
                        <Button
                          type="button"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          onClick={() => createCrmCategoryMutation.mutate()}
                          disabled={!crmCategoryDraft.trim() || createCrmCategoryMutation.isPending}
                          title="Criar categoria"
                        >
                          {createCrmCategoryMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />}
                        </Button>
                      </div>
                      <div className="max-h-32 overflow-y-auto space-y-1">
                        {crmCategories.length === 0 ? (
                          <p className="text-xs text-muted-foreground flex items-center gap-1 py-1">
                            <Tag className="h-3 w-3" /> Nenhuma categoria cadastrada
                          </p>
                        ) : (
                          crmCategories.map((c: any) => (
                            <div key={c.id} className="flex items-center gap-1 rounded-md px-1 py-0.5 hover:bg-accent/50">
                              {editingCrmCategoryId === c.id ? (
                                <>
                                  <Input
                                    value={editingCrmCategoryName}
                                    onChange={(e) => setEditingCrmCategoryName(e.target.value)}
                                    className="h-7 text-xs"
                                    autoFocus
                                  />
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 shrink-0"
                                    onClick={() => updateCrmCategoryMutation.mutate()}
                                    disabled={!editingCrmCategoryName.trim() || updateCrmCategoryMutation.isPending}
                                    title="Salvar categoria"
                                  >
                                    {updateCrmCategoryMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 shrink-0"
                                    onClick={() => { setEditingCrmCategoryId(null); setEditingCrmCategoryName(""); }}
                                    title="Cancelar edição"
                                  >
                                    <X className="h-3 w-3" />
                                  </Button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className="flex-1 truncate text-left text-xs py-1"
                                    onClick={() => setIdentForm((f) => ({ ...f, categoryId: c.id }))}
                                  >
                                    {identForm.categoryId === c.id ? "✓ " : ""}{c.name}
                                  </button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 shrink-0"
                                    onClick={() => { setEditingCrmCategoryId(c.id); setEditingCrmCategoryName(c.name || ""); }}
                                    title="Editar categoria"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </Button>
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 shrink-0"
                                    onClick={() => { if (confirm("Remover esta categoria?")) deleteCrmCategoryMutation.mutate(c.id); }}
                                    disabled={deleteCrmCategoryMutation.isPending}
                                    title="Excluir categoria"
                                  >
                                    <Trash2 className="h-3 w-3 text-destructive" />
                                  </Button>
                                </>
                              )}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
                <div>
                  <Label className="text-xs">Nome *</Label>
                  <Input value={identForm.name} onChange={(e) => setIdentForm((f) => ({ ...f, name: e.target.value }))} placeholder="Nome do contato" />
                </div>
                <div>
                  <Label className="text-xs">Contato (Telefone)</Label>
                  <Input value={identForm.phone} onChange={(e) => setIdentForm((f) => ({ ...f, phone: e.target.value }))} placeholder="Telefone do contato" />
                </div>
                <div>
                  <Label className="text-xs">E-mail</Label>
                  <Input type="email" value={identForm.email} onChange={(e) => setIdentForm((f) => ({ ...f, email: e.target.value }))} />
                </div>
                {identForm.contactType === "PJ" && (
                  <>
                    <div>
                      <Label className="text-xs">Nome da empresa</Label>
                      <Input value={identForm.companyNameInput} onChange={(e) => setIdentForm((f) => ({ ...f, companyNameInput: e.target.value }))} placeholder="Razão social / fantasia" />
                    </div>
                    <div>
                      <Label className="text-xs">CNPJ</Label>
                      <Input value={identForm.cnpj} onChange={(e) => setIdentForm((f) => ({ ...f, cnpj: e.target.value }))} placeholder="00.000.000/0000-00" />
                    </div>
                    <div className="rounded-md border border-border bg-muted/30 p-2 space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs uppercase tracking-wide text-muted-foreground">Itens contratados</Label>
                        <Button type="button" size="sm" variant="outline" className="h-7 text-xs"
                          onClick={() => setIdentForm((f) => ({ ...f, items: [...f.items, { categoryId: f.categoryId || "", quantity: 1, activationValue: 0, monthlyValue: 0 }] }))}>
                          <Plus className="h-3 w-3 mr-1" /> Adicionar
                        </Button>
                      </div>
                      {identForm.items.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground italic">Nenhum item.</p>
                      ) : identForm.items.map((it, idx) => (
                        <div key={idx} className="grid grid-cols-12 gap-1 items-end rounded-md border border-border bg-background p-1.5">
                          <div className="col-span-12 sm:col-span-4">
                            <Label className="text-[10px] text-muted-foreground">Categoria</Label>
                            <Select value={it.categoryId} onValueChange={(v) => setIdentForm((f) => ({
                              ...f, items: f.items.map((x, i) => i === idx ? { ...x, categoryId: v } : x)
                            }))}>
                              <SelectTrigger className="h-7 text-xs"><SelectValue placeholder="Selecionar" /></SelectTrigger>
                              <SelectContent>
                                {crmCategories.map((c: any) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="col-span-4 sm:col-span-2">
                            <Label className="text-[10px] text-muted-foreground">Qtd</Label>
                            <Input type="number" min={1} className="h-7 text-xs" value={it.quantity}
                              onChange={(e) => setIdentForm((f) => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, quantity: Number(e.target.value) || 0 } : x) }))} />
                          </div>
                          <div className="col-span-4 sm:col-span-2">
                            <Label className="text-[10px] text-muted-foreground">Ativ.</Label>
                            <Input type="number" min={0} step="0.01" className="h-7 text-xs" value={it.activationValue}
                              onChange={(e) => setIdentForm((f) => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, activationValue: Number(e.target.value) || 0 } : x) }))} />
                          </div>
                          <div className="col-span-3 sm:col-span-3">
                            <Label className="text-[10px] text-muted-foreground">Mens.</Label>
                            <Input type="number" min={0} step="0.01" className="h-7 text-xs" value={it.monthlyValue}
                              onChange={(e) => setIdentForm((f) => ({ ...f, items: f.items.map((x, i) => i === idx ? { ...x, monthlyValue: Number(e.target.value) || 0 } : x) }))} />
                          </div>
                          <div className="col-span-1">
                            <Button type="button" size="icon" variant="ghost" className="h-7 w-7"
                              onClick={() => setIdentForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))}>
                              <X className="h-3 w-3 text-destructive" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
                <ReferralPicker
                  value={identForm.referralId}
                  onChange={(id) => setIdentForm((f) => ({ ...f, referralId: id || "" }))}
                />
                <div>
                  <Label className="text-xs">Observações</Label>
                  <Textarea rows={2} value={identForm.notes} onChange={(e) => setIdentForm((f) => ({ ...f, notes: e.target.value }))} />
                </div>
              </div>
              <Button
                className="w-full"
                onClick={() => createCrmContactMutation.mutate()}
                disabled={!identForm.name || createCrmContactMutation.isPending}
              >
                {createCrmContactMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <UserPlus className="h-4 w-4 mr-2" />}
                Cadastrar no CRM
              </Button>
            </TabsContent>

            {/* Cadastrar técnico vinculado ao telefone do chat */}
            <TabsContent value="tecnico" className="space-y-3 mt-3">
              <p className="text-sm text-muted-foreground">
                Cadastre um técnico vinculado a este número. Ele ficará disponível em Contatos → Técnicos.
              </p>
              <div className="space-y-2">
                <div>
                  <Label className="text-xs">Nome *</Label>
                  <Input
                    value={technicianForm.name}
                    onChange={(e) => setTechnicianForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Nome do técnico"
                    maxLength={120}
                  />
                </div>
                <div>
                  <Label className="text-xs">Telefone</Label>
                  <Input
                    value={technicianForm.phone}
                    onChange={(e) => setTechnicianForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="(31) 99999-9999"
                    maxLength={40}
                  />
                </div>
                <div>
                  <Label className="text-xs">Endereço</Label>
                  <Input
                    value={technicianForm.address}
                    onChange={(e) => setTechnicianForm((f) => ({ ...f, address: e.target.value }))}
                    placeholder="Rua, número, bairro"
                    maxLength={300}
                  />
                </div>
                <div>
                  <Label className="text-xs">Cidade/Estado</Label>
                  <Input
                    value={technicianForm.city_state}
                    onChange={(e) => setTechnicianForm((f) => ({ ...f, city_state: e.target.value }))}
                    placeholder="Belo Horizonte/MG"
                    maxLength={120}
                  />
                </div>
                <div>
                  <Label className="text-xs">Observação</Label>
                  <Textarea
                    rows={2}
                    value={technicianForm.notes}
                    onChange={(e) => setTechnicianForm((f) => ({ ...f, notes: e.target.value }))}
                    placeholder="Anotações sobre o técnico"
                    maxLength={1000}
                  />
                </div>
              </div>
              <Button
                className="w-full"
                onClick={() => createTechnicianMutation.mutate()}
                disabled={!technicianForm.name.trim() || createTechnicianMutation.isPending}
              >
                {createTechnicianMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Wrench className="h-4 w-4 mr-2" />}
                Salvar Técnico
              </Button>

              {chatTechniciansQuery.data && chatTechniciansQuery.data.length > 0 && (
                <div className="space-y-1 pt-2 border-t">
                  <p className="text-xs font-medium text-muted-foreground">Técnicos deste contato</p>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {chatTechniciansQuery.data.map((t: any) => (
                      <div key={t.id} className="flex items-start justify-between gap-2 rounded-md border p-2 text-xs">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium truncate">{t.name}</p>
                          {t.phone && <p className="text-muted-foreground">{t.phone}</p>}
                          {t.address && <p className="text-muted-foreground truncate">{t.address}</p>}
                          {t.city_state && <p className="text-muted-foreground truncate">{t.city_state}</p>}
                          {t.notes && <p className="text-muted-foreground line-clamp-2">{t.notes}</p>}
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 shrink-0"
                          onClick={() => deleteTechnicianMutation.mutate(t.id)}
                          disabled={deleteTechnicianMutation.isPending}
                          title="Remover"
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Finalize Confirmation Dialog */}
      <Dialog open={showFinalizeConfirm} onOpenChange={setShowFinalizeConfirm}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5" />
              Finalizar atendimento
            </DialogTitle>
            <DialogDescription>
              Defina o status da pendência e finalize o atendimento.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-medium">Status da pendência</Label>
              {(() => {
                const teLbl = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao || "";
                const isTEFinalize = isTesteEquipamentoCategory(teLbl, teSettings);
                const effective = isTEFinalize ? "Resolvido" : finalizeStatus;
                return (
                  <>
                    <Select value={effective} onValueChange={setFinalizeStatus} disabled={isTEFinalize}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecione o status..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="A resolver">A resolver</SelectItem>
                        <SelectItem value="Resolvido">Resolvido</SelectItem>
                      </SelectContent>
                    </Select>
                    {isTEFinalize ? (
                      <p className="text-[11px] text-muted-foreground">
                        Teste de Equipamento: o atendimento será encaminhado ao setor {teSettings?.target_sector_name || "Administrativo"} com status A resolver.
                      </p>
                    ) : effective === "A resolver" && (
                      <p className="text-[11px] text-muted-foreground">
                        O chat sai da Central, mas o protocolo continua aberto. Quando o cliente responder, o atendimento volta para você no mesmo protocolo, sem disparar o bot.
                      </p>
                    )}
                  </>
                );
              })()}
            </div>

            <div className="space-y-2 rounded-md border-2 border-primary/40 bg-primary/5 p-3">
              <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <Checkbox checked={finalizeFinancial} onCheckedChange={(v) => setFinalizeFinancial(v === true)} />
                Lançar financeiro
              </label>
              {finalizeFinancial && (
                <Textarea
                  rows={2}
                  placeholder="Detalhes do lançamento financeiro (obrigatório)..."
                  value={finalizeFinancialNotes}
                  onChange={(e) => setFinalizeFinancialNotes(e.target.value)}
                />
              )}
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium">Tipo de pendência <span className="text-destructive">*</span></Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" role="combobox" className="w-full justify-between">
                    {finalizeTipoPendencia
                      ? (() => {
                          const found = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia);
                          return found ? (found.Descricao || "Sem nome") : "Selecione o tipo...";
                        })()
                      : "Selecione o tipo..."}
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="Buscar tipo..." />
                    <CommandList>
                      <CommandEmpty>Nenhum tipo encontrado</CommandEmpty>
                      <CommandGroup>
                        {tiposPendencia.map((tipo) => (
                          <CommandItem
                            key={tipo.Key}
                            value={tipo.Descricao || ""}
                            onSelect={() => setFinalizeTipoPendencia(tipo.Key)}
                          >
                            <Check className={`mr-2 h-4 w-4 ${finalizeTipoPendencia === tipo.Key ? "opacity-100" : "opacity-0"}`} />
                            {tipo.Descricao || "Sem nome"}
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>
            </div>

            {!linkedTicketId && ehAssuntoComercial(tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao) && (
              <div className="space-y-1 rounded-md border-2 border-emerald-500/40 bg-emerald-500/5 p-3">
                <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                  <Checkbox checked={finalizeOportunidade} onCheckedChange={(v) => setFinalizeOportunidade(v === true)} />
                  Lançar CRM
                </label>
                <p className="text-[11px] text-muted-foreground">
                  Deixa uma oportunidade em aberto em CRM › Oportunidades, com você como responsável.
                </p>
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-xs font-medium">Placa(s) do veículo (Modelo AAA1111 - Não digitar hífen)</Label>
              <CampoPlacas
                placas={placasFinalizar}
                onChange={setPlacasFinalizar}
                variosChamados={variosChamados}
                onVariosChamados={setVariosChamados}
                detectadas={detectedPlates}
                semVariosChamados={!!linkedTicketId}
              />
              {!linkedTicketId && <AvisoChamadosPlaca placas={placasFinalizar} excluirIds={[currentTicket?.id]} />}
            </div>

            {(() => {
              const tipoLabel = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao || "";
              const isNaoCategorizar = /n[aã]o\s*categorizar/i.test(tipoLabel);
              const obsRequired = isNaoCategorizar && !isAdmin;
              return (
                <div className="space-y-2">
                  <Label className="text-xs font-medium">
                    Observação {obsRequired ? <span className="text-destructive">*</span> : "(opcional)"}
                  </Label>
                  <Textarea
                    rows={2}
                    placeholder={obsRequired ? "Obrigatório para a categoria \"Não categorizar\"..." : "Ex: Cliente solicitou suporte..."}
                    value={finalizeNotes}
                    onChange={(e) => setFinalizeNotes(e.target.value)}
                  />
                  {obsRequired && (
                    <p className="text-[11px] text-muted-foreground">
                      Descreva o motivo do atendimento — observação obrigatória quando a categoria for "Não categorizar".
                    </p>
                  )}
                </div>
              );
            })()}

            {/* Protocolos abertos desta conversa: o operador escolhe qual esta finalização fecha */}
            {!linkedTicketId && (chatOpenTickets as any[]).length > 0 && (
              <div className="space-y-2 rounded-md border-2 border-amber-300/60 bg-amber-50/40 dark:bg-amber-950/20 p-3">
                <Label className="text-xs font-medium">Esta conversa tem protocolo aberto. Qual esta finalização fecha?</Label>
                <RadioGroup value={alvoFinalizar} onValueChange={setFinalizeAlvo} className="space-y-1">
                  {(chatOpenTickets as any[]).map((t) => (
                    <label key={t.id} className="flex items-start gap-2 rounded-md border p-2 cursor-pointer hover:bg-muted/40">
                      <RadioGroupItem value={t.id} id={`alvo-${t.id}`} className="mt-0.5" />
                      <div className="text-xs space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium">#{formatTicketProtocol(t as any, chatDetail?.protocol || selectedChatId)}</span>
                          {t.plate && <Badge variant="outline" className="text-[10px]">{t.plate}</Badge>}
                          {t.tech_stage && <Badge variant="secondary" className="text-[10px]">Serviço técnico</Badge>}
                        </div>
                        <div className="text-muted-foreground">
                          {t.category || "Sem categoria"} · aberto em {new Date(t.created_at).toLocaleDateString("pt-BR")}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {t.tech_stage
                            ? 'Fica "A resolver" até o teste; não envia mensagem de finalização.'
                            : "Finaliza este protocolo e envia a mensagem de finalização com a avaliação."}
                        </div>
                      </div>
                    </label>
                  ))}
                  <label className="flex items-start gap-2 rounded-md border p-2 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value={PROTOCOLO_NOVO} id="alvo-novo" className="mt-0.5" />
                    <div className="text-xs">
                      <div className="font-medium">Assunto novo: abrir outro protocolo</div>
                      <div className="text-muted-foreground">Os protocolos acima continuam abertos; esta conversa é finalizada e recebe a avaliação.</div>
                    </div>
                  </label>
                </RadioGroup>
              </div>
            )}

            {/* Vincular a um protocolo aberto da mesma empresa */}
            <div className="space-y-2 rounded-md border p-3 bg-muted/20">
              <Label className="text-xs font-medium">Vincular a um protocolo aberto</Label>
              {!companyLookup?.id ? (
                <p className="text-[11px] text-muted-foreground">
                  Identifique o cliente para listar protocolos em aberto.
                </p>
              ) : (openCompanyTickets as any[]).length === 0 ? (
                <p className="text-[11px] text-muted-foreground">
                  Nenhum protocolo em aberto para esta empresa.
                </p>
              ) : (
                <>
                  <p className="text-[11px] text-muted-foreground">
                    Ao vincular, esta conversa é anexada ao protocolo escolhido — nenhum novo protocolo será gerado.
                  </p>
                  <Input
                    placeholder="Buscar por protocolo, categoria ou placa..."
                    value={linkedTicketSearch}
                    onChange={(e) => setLinkedTicketSearch(e.target.value)}
                    className="h-8 text-xs"
                  />
                  <RadioGroup
                    value={linkedTicketId || "__none__"}
                    onValueChange={(v) => setLinkedTicketId(v === "__none__" ? "" : v)}
                    className="max-h-60 overflow-y-auto space-y-1"
                  >
                    <label className="flex items-start gap-2 rounded-md border p-2 cursor-pointer hover:bg-muted/40">
                      <RadioGroupItem value="__none__" id="link-none" className="mt-0.5" />
                      <div className="text-xs">
                        <div className="font-medium">Criar novo protocolo</div>
                        <div className="text-muted-foreground">Mantém o fluxo padrão de finalização.</div>
                      </div>
                    </label>
                    {(openCompanyTickets as any[])
                      .filter((t) => {
                        const q = linkedTicketSearch.trim().toLowerCase();
                        if (!q) return true;
                        const proto = formatTicketProtocol(t as any).toLowerCase();
                        const cat = String(t.category || "").toLowerCase();
                        const sub = String(t.subcategory_name || "").toLowerCase();
                        const plate = String(t.plate || "").toLowerCase();
                        return proto.includes(q) || cat.includes(q) || sub.includes(q) || plate.includes(q);
                      })
                      .map((t) => {
                        const proto = formatTicketProtocol(t as any);
                        const opName = (t as any).profiles?.name || "—";
                        const date = new Date(t.created_at).toLocaleString("pt-BR");
                        return (
                          <label
                            key={t.id}
                            className="flex items-start gap-2 rounded-md border p-2 cursor-pointer hover:bg-muted/40"
                          >
                            <RadioGroupItem value={t.id} id={`link-${t.id}`} className="mt-0.5" />
                            <div className="flex-1 text-xs space-y-0.5">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-medium">#{proto}</span>
                                {t.plate && <Badge variant="outline" className="text-[10px]">{t.plate}</Badge>}
                                <Badge variant="secondary" className="text-[10px] capitalize">{t.status}</Badge>
                              </div>
                              <div className="text-muted-foreground">
                                {t.category || "Sem categoria"}{t.subcategory_name ? ` · ${t.subcategory_name}` : ""}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                Aberto por {opName} · {date}
                              </div>
                            </div>
                          </label>
                        );
                      })}
                  </RadioGroup>
                  {linkedTicketId && (
                    <p className="text-[11px] text-primary">
                      Vínculo selecionado — tipo de pendência, observação e demais campos serão ignorados.
                    </p>
                  )}
                </>
              )}
            </div>

            {canSkipClosing && (
              <div className="flex items-start gap-2 rounded-md border border-dashed p-3 bg-muted/30">
                <Checkbox
                  id="skip-closing-message"
                  checked={skipClosingMessage}
                  onCheckedChange={(c) => setSkipClosingMessage(c === true)}
                />
                <div className="space-y-1">
                  <Label htmlFor="skip-closing-message" className="text-xs font-medium cursor-pointer">
                    Finalizar sem enviar mensagem ao cliente
                  </Label>
                  <p className="text-[11px] text-muted-foreground">
                    Encerra silenciosamente — permissão concedida pelo grupo de setores.
                  </p>
                </div>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => { setShowFinalizeConfirm(false); setLinkedTicketId(""); setLinkedTicketSearch(""); }}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                if (finalizeFinancial && !finalizeFinancialNotes.trim()) {
                  toast.error("Informe os detalhes do lançamento financeiro.");
                  return;
                }
                if (!linkedTicketId && !finalizeTipoPendencia) {
                  toast.error("Selecione o tipo de pendência antes de finalizar.");
                  return;
                }
                const tipoLabel = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao || "";
                const isNaoCategorizar = /n[aã]o\s*categorizar/i.test(tipoLabel);
                if (!linkedTicketId && isNaoCategorizar && !isAdmin && !finalizeNotes.trim()) {
                  toast.error('Observação é obrigatória quando a categoria for "Não categorizar".');
                  return;
                }
                // Teste de Equipamento: protocolo obrigatório (admin pode seguir sem, com observação).
                // Vale também quando a categoria foi escolhida aqui ou veio da janela flutuante/Kanban.
                if (!linkedTicketId && isTesteEquipamentoCategory(tipoLabel, teSettings)) {
                  const errTe = validateTesteEquipamento(teData, teSettings) || validarProtocoloTeste({
                    temProtocolo: !!teProtocolo, resultado: teResultado,
                    semProtocolo: teSemProtocolo, motivoSemProtocolo: teMotivoSemProtocolo, isAdmin,
                  });
                  if (errTe) {
                    setShowFinalizeConfirm(false);
                    setShowTeDialog(true);
                    return;
                  }
                }
                // Abre revisão final (Cliente / Placa / Descrição)
                setShowFinalizeReview(true);
              }}
              disabled={(!linkedTicketId && !finalizeTipoPendencia) || finalizeMutation.isPending}
            >
              {finalizeMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
              {linkedTicketId ? "Vincular e encerrar" : "Finalizar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Revisão final antes de finalizar — confere Cliente / Placa / Descrição */}
      <Dialog open={showFinalizeReview} onOpenChange={setShowFinalizeReview}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              Confira antes de finalizar
            </DialogTitle>
            <DialogDescription>
              Revise os dados abaixo. A placa é opcional — você pode finalizar mesmo sem informá-la.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-md border p-3 space-y-2 bg-muted/20">
              <div className="flex gap-2 items-start">
                <span className="font-medium text-muted-foreground min-w-[88px] pt-1">Cliente:</span>
                <div className="flex-1 space-y-2">
                  <span className="break-all block">
                    {companyLookup?.name
                      || subClientLookup?.name
                      || chatDetail?.contact?.name
                      || chatDetail?.description
                      || contactPhone
                      || "—"}
                  </span>
                  <Select
                    onValueChange={(companyId) => {
                      linkCompanyMutation.mutate(companyId);
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder={companyLookup ? "Alterar cliente..." : "Vincular a um cliente..."} />
                    </SelectTrigger>
                    <SelectContent>
                      {allCompanies.map((c: any) => (
                        <SelectItem key={c.value} value={c.value}>
                          {c.name}{c.fantasia && c.fantasia !== c.name ? ` (${c.fantasia})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex gap-2 items-start">
                <span className="font-medium text-muted-foreground min-w-[88px] pt-2">Placa(s):</span>
                <div className="flex-1">
                  <CampoPlacas
                    placas={placasFinalizar}
                    onChange={setPlacasFinalizar}
                    variosChamados={variosChamados}
                    onVariosChamados={setVariosChamados}
                    detectadas={detectedPlates}
                    semVariosChamados={!!linkedTicketId}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <span className="font-medium text-muted-foreground min-w-[88px]">Descrição:</span>
                <span className="break-words whitespace-pre-wrap flex-1">
                  {finalizeNotes.trim() || <span className="text-muted-foreground italic">(sem observação)</span>}
                </span>
              </div>
            </div>
            <div className="space-y-2 rounded-md border-2 border-primary/40 bg-primary/5 p-3">
              <label className="flex items-center gap-2 text-sm font-semibold cursor-pointer">
                <Checkbox checked={finalizeFinancial} onCheckedChange={(v) => setFinalizeFinancial(v === true)} />
                Lançar financeiro
              </label>
              {finalizeFinancial && (
                <Textarea
                  rows={2}
                  placeholder="Detalhes do lançamento financeiro (obrigatório)..."
                  value={finalizeFinancialNotes}
                  onChange={(e) => setFinalizeFinancialNotes(e.target.value)}
                />
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowFinalizeReview(false)}>
              Voltar
            </Button>
            <Button
              onClick={() => {
                if (finalizeFinancial && !finalizeFinancialNotes.trim()) {
                  toast.error("Informe os detalhes do lançamento financeiro.");
                  return;
                }
                const tipoLabel = tiposPendencia.find((t) => t.Key === finalizeTipoPendencia)?.Descricao || "";
                let notesToSend = finalizeNotes || "";
                if (!linkedTicketId && isTesteEquipamentoCategory(tipoLabel, teSettings)) {
                  notesToSend = buildTesteEquipamentoNotes(teData, notesToSend);
                  if (teProtocolo) notesToSend = `${notesToSend}\nProtocolo de abertura: #${teProtocolo.protocol_number}${teResultado ? ` (${teResultado === "concluido" ? "serviço concluído" : "teste parcial"})` : ""}`.trim();
                  else if (teSemProtocolo && isAdmin) notesToSend = `${notesToSend}\n${notaSemProtocolo(teMotivoSemProtocolo, profile?.name)}`.trim();
                  if (teConsultaTexto) notesToSend = `${notesToSend}\n${teConsultaTexto}`.trim();
                }
                // Várias placas num chamado só: todas vão na observação.
                const abrirVarios = !linkedTicketId && variosChamados && placasFinalizar.length > 1;
                if (!linkedTicketId && !abrirVarios && placasFinalizar.length > 1) {
                  notesToSend = notasComPlacas(notesToSend, placasFinalizar);
                }
                // Persist plate if changed (somente quando não está vinculando a outro protocolo)
                if (!linkedTicketId && currentTicket && ticketPlate !== (currentTicket.plate || "")) {
                  updatePlateMutation.mutate(ticketPlate);
                }
                finalizeMutation.mutate({
                  notes: notesToSend || undefined,
                  status: isTesteEquipamentoCategory(tipoLabel, teSettings) ? "Resolvido" : finalizeStatus,
                  tipoPendencia: finalizeTipoPendencia,
                  skipClosingMessage: canSkipClosing && skipClosingMessage,
                  escalateGestao: isAdmin && escalateToGestao,
                  linkedTicketId: linkedTicketId || undefined,
                  placasExtras: abrirVarios ? placasFinalizar.slice(1) : undefined,
                  protocoloAlvo: !linkedTicketId && (chatOpenTickets as any[]).length ? alvoFinalizar : undefined,
                });
                setShowFinalizeReview(false);
              }}
              disabled={finalizeMutation.isPending || linkCompanyMutation.isPending}
            >
              {(finalizeMutation.isPending || linkCompanyMutation.isPending) ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
              {linkCompanyMutation.isPending ? "Atualizando cliente..." : "Confirmar e Finalizar"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Teste de Equipamento Fields Dialog (gate before finalize) */}
      <Dialog
        open={showTeDialog}
        onOpenChange={(open) => {
          setShowTeDialog(open);
          if (!open) { setTeData(EMPTY_TESTE_EQUIPAMENTO); setTeConsultaTexto(null); }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              Dados do Teste de Equipamento
            </DialogTitle>
            <DialogDescription>
              Preencha os campos obrigatórios antes de finalizar o atendimento.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <TesteEquipamentoFields
              value={teData}
              onChange={setTeData}
              settings={teSettings}
            />
            <ProtocoloTesteCampo
              protocolo={teProtocolo}
              resultado={teResultado}
              onChange={(p, r) => { setTeProtocolo(p); setTeResultado(r); }}
              isAdmin={isAdmin}
              semProtocolo={teSemProtocolo}
              motivoSemProtocolo={teMotivoSemProtocolo}
              onSemProtocolo={(sem, motivo) => { setTeSemProtocolo(sem); setTeMotivoSemProtocolo(motivo); }}
            />
            {showTeDialog && (
              <ConsultaPlataformaTeste
                placaInicial={String(teProtocolo?.plate || ticketPlate || "")}
                tecnico={chatDetail?.contact?.name || chatDetail?.description || null}
                ticketId={currentTicket?.id ?? null}
                chatId={selectedChatId || null}
                onTexto={setTeConsultaTexto}
              />
            )}
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowTeDialog(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                const err = validateTesteEquipamento(teData, teSettings);
                if (err) {
                  toast.error(err);
                  return;
                }
                const errProt = validarProtocoloTeste({
                  temProtocolo: !!teProtocolo, resultado: teResultado,
                  semProtocolo: teSemProtocolo, motivoSemProtocolo: teMotivoSemProtocolo, isAdmin,
                });
                if (errProt) { toast.error(errProt); return; }
                setShowTeDialog(false);
                setShowFinalizeConfirm(true);
              }}
            >
              Continuar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!siOferta && !siAberto} onOpenChange={(o) => { if (!o && !siAberto) setSiOferta(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Enviar a solicitação ao Seu Instalador?</AlertDialogTitle>
            <AlertDialogDescription>
              O cliente aceitou o termo{siOferta?.protocolo ? ` do protocolo #${siOferta.protocolo}` : ""}. A descrição já vai com o número do protocolo e o cliente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setSiOferta(null)}>Depois</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); setSiAberto(true); }}>Enviar ao Seu Instalador</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {siOferta && siAberto && (
        <EnviarAoSeuInstalador
          term={siOferta.prefill}
          onClose={() => { setSiAberto(false); setSiOferta(null); }}
          onDone={() => { setSiAberto(false); setSiOferta(null); }}
        />
      )}

      {/* Liberação de Equipamento Dialog (gate before finalize) */}
      <Dialog
        open={showLiberacaoDialog}
        onOpenChange={(open) => {
          setShowLiberacaoDialog(open);
          if (!open) {
            setLiberacaoItems([]);
            setLiberacaoDate("");
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-primary" />
              Liberação de Equipamento
            </DialogTitle>
            <DialogDescription>
              Adicione os itens e a data de liberação antes de finalizar.
            </DialogDescription>
          </DialogHeader>
          <LiberacaoEquipamentoFields
            items={liberacaoItems}
            onChange={setLiberacaoItems}
            liberacaoDate={liberacaoDate}
            onLiberacaoDateChange={setLiberacaoDate}
          />
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowLiberacaoDialog(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                const err = validateLiberacaoItems(liberacaoItems);
                if (err) { toast.error(err); return; }
                if (!liberacaoDate) { toast.error("Informe a data de liberação."); return; }
                setShowLiberacaoDialog(false);
                setShowFinalizeConfirm(true);
              }}
            >
              Continuar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={showTransferModal} onOpenChange={setShowTransferModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-5 w-5" />
              Transferir atendimento
            </DialogTitle>
            <DialogDescription>
              Transfira este chat para outro setor ou usuário.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label className="text-xs font-medium">Setor</Label>
              <Select value={transferSectorId} onValueChange={(v) => { setTransferSectorId(v); setTransferUserId(""); }}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um setor..." />
                </SelectTrigger>
                <SelectContent>
                  {sectors.map((s: any) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name || s.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-xs font-medium">Usuário (opcional)</Label>
              <Select value={transferUserId} onValueChange={setTransferUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione um usuário..." />
                </SelectTrigger>
                <SelectContent>
                  {[...gsystemUsersList]
                    .sort((a: any, b: any) => (b.status === "ONLINE" ? 1 : 0) - (a.status === "ONLINE" ? 1 : 0))
                    .map((u: any) => (
                      <SelectItem key={u.id} value={u.id}>
                        <span className="flex items-center gap-2">
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              u.status === "ONLINE" ? "bg-emerald-500" : "bg-muted-foreground/30"
                            }`}
                          />
                          {u.name}
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowTransferModal(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => transferMutation.mutate()}
              disabled={transferMutation.isPending || (!transferSectorId && !transferUserId)}
            >
              {transferMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <ArrowRightLeft className="h-4 w-4 mr-2" />}
              Transferir
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Link existing ticket modal */}
      <Dialog open={showLinkTicketModal} onOpenChange={(open) => { setShowLinkTicketModal(open); if (!open) setLinkTicketProtocol(""); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LinkIcon className="h-5 w-5" />
              Vincular chamado a esta conversa
            </DialogTitle>
            <DialogDescription>
              Digite o número do protocolo. Chamados abertos ou finalizados podem ser vinculados — nenhum novo protocolo é criado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2">
              <Label className="text-xs font-medium">Número do chamado</Label>
              <Input
                autoFocus
                placeholder="Ex.: 12345"
                value={linkTicketProtocol}
                onChange={(e) => setLinkTicketProtocol(e.target.value.replace(/\D/g, ""))}
                inputMode="numeric"
              />
            </div>
            {linkTicketProtocol && (
              <div className="rounded-md border bg-muted/30 p-3 text-xs space-y-1">
                {linkTicketLookup.isFetching ? (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Loader2 className="h-3 w-3 animate-spin" /> Buscando chamado...
                  </div>
                ) : linkTicketLookup.data ? (
                  <>
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">#{(linkTicketLookup.data as any).protocol_number}</span>
                      <Badge variant={(linkTicketLookup.data as any).status === "finalizado" ? "secondary" : "default"}>
                        {(linkTicketLookup.data as any).status}
                      </Badge>
                    </div>
                    {(linkTicketLookup.data as any).companies?.name && (
                      <div><span className="text-muted-foreground">Empresa:</span> {(linkTicketLookup.data as any).companies.name}</div>
                    )}
                    {(linkTicketLookup.data as any).contact_name && (
                      <div><span className="text-muted-foreground">Contato:</span> {(linkTicketLookup.data as any).contact_name}</div>
                    )}
                    {(linkTicketLookup.data as any).plate && (
                      <div><span className="text-muted-foreground">Placa:</span> {(linkTicketLookup.data as any).plate}</div>
                    )}
                    {(linkTicketLookup.data as any).category && (
                      <div><span className="text-muted-foreground">Categoria:</span> {(linkTicketLookup.data as any).category}</div>
                    )}
                    <div className="text-muted-foreground">
                      Aberto em {new Date((linkTicketLookup.data as any).created_at).toLocaleString("pt-BR")}
                    </div>
                  </>
                ) : (
                  <div className="text-muted-foreground">Nenhum chamado encontrado com este protocolo.</div>
                )}
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 mt-2">
            <Button variant="outline" onClick={() => setShowLinkTicketModal(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => linkTicketMutation.mutate()}
              disabled={linkTicketMutation.isPending || !linkTicketLookup.data}
            >
              {linkTicketMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <LinkIcon className="h-4 w-4 mr-2" />}
              Vincular
            </Button>
          </div>
        </DialogContent>
      </Dialog>


      {/* New Chat Modal */}
      <Dialog open={showNewChatModal} onOpenChange={setShowNewChatModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Plus className="h-5 w-5" />
              Nova Conversa
            </DialogTitle>
            <DialogDescription>
              {modoAgendamento && !newChatCanal
                ? "Por qual empresa a conversa vai sair?"
                : "Selecione um contato salvo ou informe o telefone manualmente."}
            </DialogDescription>
          </DialogHeader>

          {modoAgendamento && !newChatCanal ? (
            <div className="grid gap-2 mt-2">
              {(channels as any[]).map((ch: any) => (
                <Button
                  key={ch.id}
                  variant="outline"
                  className="h-auto py-3 justify-start"
                  onClick={() => {
                    setNewChatCanal(ch.id);
                    setSelectedChannelId(ch.id);
                    setNewChatTab("saved");
                    setNewChatPickedContact(null);
                    setNewChatPhone("");
                  }}
                >
                  <div className="text-left">
                    <p className="font-medium">{empresaDosCanais[ch.id] || "Online Rastreamento"}</p>
                    <p className="text-[11px] text-muted-foreground">WhatsApp {ch.name}</p>
                  </div>
                </Button>
              ))}
            </div>
          ) : (<>
          {modoAgendamento && (
            <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-1.5 text-xs mt-1">
              <span>Saindo por: <strong>{empresaDosCanais[newChatCanal] || "Online Rastreamento"}</strong></span>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setNewChatCanal("")}>Trocar</Button>
            </div>
          )}
          <Tabs value={newChatTab} onValueChange={(v) => setNewChatTab(v as "saved" | "manual" | "groups")} className="mt-2">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="saved" className="gap-1.5">
                <Users className="h-3.5 w-3.5" /> Contato
              </TabsTrigger>
              <TabsTrigger value="manual" className="gap-1.5">
                <Phone className="h-3.5 w-3.5" /> Telefone
              </TabsTrigger>
              <TabsTrigger value="groups" className="gap-1.5">
                <Users className="h-3.5 w-3.5" /> Grupos
              </TabsTrigger>
            </TabsList>

            <TabsContent value="saved" className="space-y-3 mt-3">
              {empresaDosCanais[selectedChannelId] ? (
                <ContatosDoCanal
                  channelId={selectedChannelId}
                  selectedId={newChatPickedContact?.id}
                  onSelect={(c) => {
                    setNewChatPickedContact(c);
                    setNewChatPhone(c.phone);
                  }}
                />
              ) : (
                <ContactPicker
                  selectedId={newChatPickedContact?.id}
                  onSelect={(c) => {
                    setNewChatPickedContact(c);
                    setNewChatPhone(c.phone);
                  }}
                />
              )}
              {newChatPickedContact && (
                <div className="rounded-md border bg-accent/40 px-3 py-2 text-xs flex items-center justify-between">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{newChatPickedContact.name}</p>
                    <p className="font-mono text-muted-foreground">{newChatPickedContact.phone}</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => { setNewChatPickedContact(null); setNewChatPhone(""); }}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </TabsContent>

            <TabsContent value="manual" className="space-y-3 mt-3">
              <div>
                <Label className="text-xs">Telefone *</Label>
                <Input
                  type="tel"
                  inputMode="tel"
                  autoComplete="off"
                  placeholder="5531999999999"
                  value={newChatPhone}
                  onChange={(e) => { setNewChatPhone(e.target.value.replace(/\D/g, "")); setNewChatPickedContact(null); }}
                  onPaste={(e) => {
                    e.preventDefault();
                    const text = (e.clipboardData?.getData("text") || "").replace(/\D/g, "");
                    if (!text) return;
                    setNewChatPhone(text);
                    setNewChatPickedContact(null);
                  }}
                />
                <p className="text-[10px] text-muted-foreground mt-1">Formato: código do país + DDD + número. Você pode colar (Ctrl+V) qualquer formato — o sistema remove símbolos.</p>

              </div>
            </TabsContent>

            <TabsContent value="groups" className="space-y-2 mt-3">
              <Input
                placeholder="Buscar grupo..."
                value={groupsSearch}
                onChange={(e) => setGroupsSearch(e.target.value)}
              />
              <div className="max-h-[320px] overflow-y-auto rounded-md border divide-y">
                {loadingGroups && (
                  <div className="p-4 text-center text-xs text-muted-foreground flex items-center justify-center gap-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Carregando grupos...
                  </div>
                )}
                {!loadingGroups && groupsList.length === 0 && (
                  <div className="p-4 text-center text-xs text-muted-foreground">Nenhum grupo encontrado.</div>
                )}
                {!loadingGroups && groupsList
                  .filter((g: any) => {
                    const q = groupsSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (g.contact_name || "").toLowerCase().includes(q) || (g.phone || "").toLowerCase().includes(q);
                  })
                  .map((g: any) => {
                    const name = g.contact_name || g.phone;
                    const initials = String(name).substring(0, 2).toUpperCase();
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setSelectedChatId(g.id);
                          setShowNewChatModal(false);
                          setGroupsSearch("");
                          setNewChatTab("saved");
                        }}
                        className="w-full flex items-center gap-2 p-2 hover:bg-accent text-left transition-colors"
                      >
                        <Avatar className="h-8 w-8 shrink-0">
                          {g.contact_avatar && <AvatarImage src={g.contact_avatar} />}
                          <AvatarFallback className="text-[10px] bg-primary/10 text-primary">{initials}</AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{name}</p>
                          {g.last_message_preview && (
                            <p className="text-[11px] text-muted-foreground truncate">{g.last_message_preview}</p>
                          )}
                        </div>
                      </button>
                    );
                  })}
              </div>
            </TabsContent>
          </Tabs>

          {newChatTab !== "groups" && (
            <div className="space-y-3 mt-4">
              <div>
                <Label className="text-xs">Mensagem inicial (opcional)</Label>
                <Textarea
                  rows={3}
                  placeholder="Olá, como posso ajudar?"
                  value={newChatMessage}
                  onChange={(e) => setNewChatMessage(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-xs">Setor (opcional)</Label>
                <Select value={newChatSector} onValueChange={setNewChatSector}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecionar setor..." />
                  </SelectTrigger>
                  <SelectContent>
                    {sectors.map((s: any) => (
                      <SelectItem key={s.id} value={s.id}>{s.name || s.description}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button
                className="w-full"
                onClick={() => createChatMutation.mutate()}
                disabled={!newChatPhone || newChatPhone.replace(/\D/g, "").length < 10 || createChatMutation.isPending}
              >
                {createChatMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Send className="h-4 w-4 mr-2" />}
                Iniciar Conversa
              </Button>
            </div>
          )}
          </>)}
        </DialogContent>
      </Dialog>

      {/* Attachment preview dialog (drag, paste, or attach button) */}
      <Dialog
        open={pendingAttachments.length > 0}
        onOpenChange={(open) => { if (!open) clearPendingAttachments(); }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Enviar {pendingAttachments.length > 1 ? `${pendingAttachments.length} arquivos` : "arquivo"}
            </DialogTitle>
            <DialogDescription>
              Revise os anexos antes de enviar para o contato.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {pendingAttachments.map((file, idx) => {
              const isImage = file.type.startsWith("image/");
              const isVideo = file.type.startsWith("video/");
              const isAudio = file.type.startsWith("audio/");
              const url = URL.createObjectURL(file);
              const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
              return (
                <div key={`${file.name}-${idx}`} className="flex items-start gap-3 rounded-md border p-2 bg-muted/30">
                  <div className="shrink-0 w-20 h-20 rounded overflow-hidden bg-background flex items-center justify-center">
                    {isImage ? (
                      <img src={url} alt={file.name} className="w-full h-full object-cover" onLoad={() => URL.revokeObjectURL(url)} />
                    ) : isVideo ? (
                      <video src={url} className="w-full h-full object-cover" muted />
                    ) : isAudio ? (
                      <Paperclip className="h-8 w-8 text-muted-foreground" />
                    ) : (
                      <Paperclip className="h-8 w-8 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate" title={file.name}>{file.name}</p>
                    <p className="text-xs text-muted-foreground">{sizeMb} MB · {file.type || "arquivo"}</p>
                    {isAudio && <audio src={url} controls className="mt-1 w-full h-8" />}
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-7 w-7 shrink-0"
                    onClick={() => removePendingAttachment(idx)}
                    title="Remover"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              );
            })}
          </div>
          <div className="space-y-2">
            <Label htmlFor="attachment-caption" className="text-xs">Legenda (opcional)</Label>
            <Textarea
              id="attachment-caption"
              value={attachmentCaption}
              onChange={(e) => setAttachmentCaption(e.target.value)}
              placeholder="Adicione uma mensagem para acompanhar o(s) arquivo(s)..."
              rows={2}
              className="text-sm"
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2">
            <Button
              variant="outline"
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={mediaMutation.isPending}
            >
              <Paperclip className="h-4 w-4 mr-2" />
              Adicionar mais
            </Button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={clearPendingAttachments} disabled={mediaMutation.isPending}>
                Cancelar
              </Button>
              <Button
                onClick={sendPendingAttachments}
                disabled={mediaMutation.isPending || pendingAttachments.length === 0}
              >
                {mediaMutation.isPending ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Send className="h-4 w-4 mr-2" />
                )}
                Enviar
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <NovoAgendamentoDialog
        open={painelAgendar}
        onClose={() => setPainelAgendar(false)}
        onCreated={() => toast.success(`OS criada no ${empresaDaConversa || "Seu Instalador"}.`)}
        conversaSeuInstaladorId={ehOutraEmpresa ? selectedChatId : undefined}
        contatoInicial={{
          nome: String(chatDetail?.contact?.name || chatDetail?.description || "").split("|")[0].trim() || undefined,
          telefone: contactPhone || undefined,
        }}
      />

      <FinalizarOutraEmpresa
        aberto={finalizarOutraEmpresa}
        aoFechar={() => setFinalizarOutraEmpresa(false)}
        chatId={selectedChatId}
        channelId={selectedChannelId}
        empresa={empresaDosCanais[selectedChannelId] || ""}
        finalizar={async () => {
          const chatFinalizado = selectedChatId;
          await finalizeChat({ data: { channelId: selectedChannelId, chatId: chatFinalizado }, ...await getAuthHeaders() });
          // Finaliza também no chat do sistema do Seu Instalador (não bloqueia a finalização aqui).
          if (/instalador/i.test(empresaDosCanais[selectedChannelId] || "")) {
            try {
              await finalizarConversaNoSeuInstalador({ data: { chatId: chatFinalizado }, ...await getAuthHeaders() });
            } catch (e: any) {
              toast.warning(`Finalizada aqui, mas não no sistema do Seu Instalador: ${e?.message || "falha na integração"}`);
            }
          }
          fecharFlutuante(chatFinalizado);
          setSelectedChatId("");
          await queryClient.invalidateQueries({ queryKey: ["all-open-chats"] });
        }}
      />

      {/* Floating chat windows layer */}
      <FloatingChatsLayer
        onFinalizar={(id) => pedirFinalizar(id)}
        onOpenInPanel={(id) => {
          // Na Central de Agendamento em Kanban, "abrir no painel" mostra a Lista só agora (o Kanban continua salvo).
          if (modoAgendamento || visaoAgendamento === "kanban") {
            selecionarConversa(id);
            setVisaoAgendamento("lista");
          } else {
            setSelectedChatId(id);
          }
        }}
      />

      {/* Histórico completo de mensagens com o contato */}
      <FullConversationHistoryDialog
        open={showFullHistory}
        onOpenChange={setShowFullHistory}
        channelId={selectedChannelId}
        contactPhone={contactPhone}
        contactName={chatDetail?.contact?.name || chatDetail?.description || null}
        contactAvatar={chatDetail?.contact?.linkImage || null}
      />
      {termPrompt && (
        <TechnicalTermDialog
          open={!!termPrompt}
          onOpenChange={(v) => { if (!v) { setTermPrompt(null); finalizeAfterTermRef.current = null; } }}
          allowedTypes={termPrompt.types}
          tipoInicial={termPrompt.tipoInicial}
          ticket={termPrompt.prefill}
          onCreated={() => {
            setTermPrompt(null);
            queryClient.invalidateQueries({ queryKey: ["technical-terms", "ticket"] });
            const pending = finalizeAfterTermRef.current;
            finalizeAfterTermRef.current = null;
            if (pending) finalizeMutation.mutate({ ...pending, status: "A resolver" });
          }}
        />
      )}
    </AppLayout>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground uppercase tracking-wider">{label}</p>
      <p className={`text-sm mt-1 text-foreground ${mono ? "font-mono" : ""}`}>{value}</p>
    </div>
  );
}

function TimeMetric({ label, seconds }: { label: string; seconds: number }) {
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  return (
    <div className="bg-muted/50 rounded p-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="text-sm font-medium text-foreground">
        {mins > 0 ? `${mins}m ${secs}s` : `${secs}s`}
      </p>
    </div>
  );
}

function formatTime(dateStr?: string): string {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    return d.toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}
