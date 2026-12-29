import { useState, useEffect, useRef, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Send, Minus, Maximize2, Minimize2, X, GripHorizontal, Loader2, ExternalLink, MessageSquare, ArrowDown, Expand, Shrink, CheckCircle2, MoreVertical, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { deleteMessage } from "@/lib/zapi.functions";
import { estaApagada, opcoesDeApagar, type ModoApagar } from "@/lib/apagar-mensagem";
import { useChatScroll } from "./use-chat-scroll";
import { getChatDetail, getChatMessages, sendText, joinChatAsCoAgent } from "@/lib/gsystem.functions";
import { useAuth } from "@/hooks/use-auth";
import { UserPlus2 } from "lucide-react";
import { useFloatingChats, FloatingChatState } from "./floating-chats-context";
import { WhisperToggle } from "./whisper-toggle";
import { QuickRepliesPopover } from "./quick-replies-popover";
import { MessageStatusTicks } from "./message-status-ticks";
import { TypingIndicator } from "./typing-indicator";
import { MessageMediaContent } from "./message-media";
import { EmojiPickerButton } from "./emoji-picker-button";
import { BotaoRoboConversa } from "@/components/robo/botao-robo-conversa";
import { BotaoTesteInstalacao } from "@/components/robo/botao-teste-instalacao";
import { BotaoInterno } from "@/components/central/botao-interno";

interface Props {
  state: FloatingChatState;
  onOpenInPanel?: (chatId: string) => void;
  onFinalizar?: (chatId: string, channelId: string) => void;
}

interface GMessage {
  IdMessage?: string;
  senderName?: string;
  senderUserId?: string;
  senderFirstName?: string;
  senderFullName?: string;
  responsibleFirstName?: string;
  isCoAgent?: boolean;
  isBotMessage?: boolean;
  dhMessage?: string;
  text?: string;
  isSentByMe?: boolean;
  isSystemMessage?: boolean;
  isPrivate?: boolean;
  utcDhMessage?: string;
  unixTimeMessage?: number;
  _status?: string; // sent | delivered | read
}

function formatTime(dateStr?: string): string {
  if (!dateStr) return "";
  try {
    const d = new Date(dateStr);
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function FloatingChatWindow({ state, onOpenInPanel, onFinalizar, camada }: Props & { camada?: number }) {
  const { closeChat, minimize, toggleMaximize, toggleExpand, bringToFront, updatePosition, updateMeta, setUnread } = useFloatingChats();
  const { user } = useAuth();
  const [input, setInput] = useState("");
  const [whisperMode, setWhisperMode] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const dragOffset = useRef({ x: 0, y: 0 });
  const windowRef = useRef<HTMLDivElement>(null);
  const lastMessageCount = useRef(0);
  const isFocused = useRef(false);
  const queryClient = useQueryClient();

  const { chatId, channelId, meta, position, size, maximized } = state;
  // Empresa do número (mesma consulta da Central): o robô é da Online; conversa do Seu Instalador não tem robô.
  const { data: empresaDosCanais = {} } = useQuery<Record<string, string>>({
    queryKey: ["channels-empresa"],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data } = await (supabase as any).rpc("list_channel_empresas");
      return Object.fromEntries(((data || []) as any[]).map((c) => [c.id, String(c.empresa || "").trim()]));
    },
  });
  const outraEmpresa = !!empresaDosCanais[channelId];

  const getAuthHeaders = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    return { headers: { authorization: `Bearer ${session?.access_token}` } };
  }, []);

  // Chat detail
  const { data: chatDetail } = useQuery({
    queryKey: ["floating-chat-detail", channelId, chatId],
    queryFn: async () => {
      try {
        return await getChatDetail({
          data: { channelId, chatId },
          ...await getAuthHeaders(),
        });
      } catch {
        return null;
      }
    },
    enabled: !!channelId && !!chatId,
    refetchInterval: 10000,
  });

  // Messages
  const { data: fullMessagesResult } = useQuery({
    queryKey: ["floating-chat-messages", channelId, chatId],
    queryFn: async () => {
      try {
        const result: any = await getChatMessages({
          data: { channelId, chatId },
          ...await getAuthHeaders(),
        });
        const msgs = Array.isArray(result) ? result : (result?.data || result?.messages || []);
        const arr = Array.isArray(msgs) ? (msgs as GMessage[]) : [];
        const hasMore = !!(result && typeof result === "object" && (result as any).hasMore);
        return { messages: arr, hasMore };
      } catch {
        return { messages: [] as GMessage[], hasMore: false };
      }
    },
    enabled: !!channelId && !!chatId,
    refetchInterval: 5000,
  });
  const fullMessages = fullMessagesResult?.messages;
  const initialHasMore = !!fullMessagesResult?.hasMore;

  // Older messages pagination
  const [olderMessages, setOlderMessages] = useState<GMessage[]>([]);
  const [olderHasMore, setOlderHasMore] = useState<boolean | null>(null);
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);
  useEffect(() => {
    setOlderMessages([]);
    setOlderHasMore(null);
    setIsLoadingOlder(false);
  }, [chatId]);

  const liveMessages = (fullMessages && fullMessages.length > 0) ? fullMessages : ((chatDetail?.messages as GMessage[]) || []);
  const messages = olderMessages.length > 0 ? [...olderMessages, ...liveMessages] : liveMessages;
  const hasOlder = olderHasMore !== null ? olderHasMore : initialHasMore;

  const loadOlderMessages = useCallback(async () => {
    if (!channelId || !chatId || isLoadingOlder) return;
    const oldest = messages[0] as any;
    const before = oldest?.utcDhMessage;
    if (!before) return;
    setIsLoadingOlder(true);
    try {
      const result: any = await getChatMessages({
        data: { channelId, chatId, before, limit: 500 },
        ...await getAuthHeaders(),
      });
      const msgs = Array.isArray(result) ? result : (result?.data || result?.messages || []);
      const arr = Array.isArray(msgs) ? (msgs as GMessage[]) : [];
      setOlderMessages((prev) => [...arr, ...prev]);
      setOlderHasMore(!!(result && typeof result === "object" && (result as any).hasMore));
    } catch {
      setOlderHasMore(false);
    } finally {
      setIsLoadingOlder(false);
    }
  }, [channelId, chatId, isLoadingOlder, messages]);

  // Local Z-API chat row → drives typing indicator (bot_state.is_typing) updated by the webhook
  const phoneForLookup = meta.phone || chatDetail?.contact?.number;
  const { data: localZapiChat } = useQuery({
    queryKey: ["floating-zapi-chat-row", channelId, phoneForLookup],
    queryFn: async () => {
      if (!channelId || !phoneForLookup) return null;
      const { data } = await supabase
        .from("zapi_chats")
        .select("id, bot_state")
        .eq("channel_id", channelId)
        .eq("phone", phoneForLookup)
        .maybeSingle();
      return data;
    },
    enabled: !!channelId && !!phoneForLookup,
    refetchInterval: 5000,
  });
  const isContactTyping = !!(localZapiChat?.bot_state as any)?.is_typing;
  // Update meta from chat detail (name/avatar/sector)
  useEffect(() => {
    if (!chatDetail) return;
    const newMeta: any = {};
    const name = chatDetail.description || chatDetail.contact?.name || chatDetail.contact?.number;
    if (name && name !== meta.name) newMeta.name = name;
    const phone = chatDetail.contact?.number;
    if (phone && phone !== meta.phone) newMeta.phone = phone;
    const avatar = chatDetail.linkImage || chatDetail.contact?.linkImage;
    if (avatar && avatar !== meta.avatar) newMeta.avatar = avatar;
    const sectorName = chatDetail.currentSector?.description;
    if (sectorName && sectorName !== meta.sectorName) newMeta.sectorName = sectorName;
    if (Object.keys(newMeta).length > 0) updateMeta(chatId, newMeta);
  }, [chatDetail, meta.name, meta.phone, meta.avatar, meta.sectorName, chatId, updateMeta]);

  // Track unread when minimized
  useEffect(() => {
    const count = messages.length;
    if (count > lastMessageCount.current) {
      const latest = messages[messages.length - 1];
      if (latest && !latest.isSentByMe && state.minimized) {
        setUnread(chatId, state.unread + (count - lastMessageCount.current));
      }
    }
    lastMessageCount.current = count;
  }, [messages, state.minimized, state.unread, setUnread, chatId]);

  // Scroll: abre na última mensagem; botão flutuante para voltar ao fim
  const lastMessageKey = messages.length > 0 ? messages[messages.length - 1]?.IdMessage ?? messages.length : null;
  const {
    rootRef: chatScrollRef,
    endRef: chatScrollEndRef,
    showJump: showJumpToBottom,
    newCount: newMessagesWhileAway,
    jumpToBottom,
  } = useChatScroll({
    chatKey: chatId,
    messageCount: messages.length,
    lastMessageKey,
    enabled: !state.minimized,
  });

  // Drag
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    if (maximized) return;
    // Clique nos botões da barra (fechar, minimizar...) não começa a arrastar a janela.
    if ((e.target as HTMLElement).closest("button")) return;
    bringToFront(chatId);
    setIsDragging(true);
    const rect = windowRef.current?.getBoundingClientRect();
    if (rect) {
      dragOffset.current = { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
  }, [maximized, bringToFront, chatId]);

  useEffect(() => {
    if (!isDragging) return;
    const handleMouseMove = (e: MouseEvent) => {
      updatePosition(chatId, { x: e.clientX - dragOffset.current.x, y: e.clientY - dragOffset.current.y });
    };
    const handleMouseUp = () => setIsDragging(false);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [isDragging, chatId, updatePosition]);

  // Send (or whisper)
  const sendMutation = useMutation({
    mutationFn: async ({ text, whisper }: { text: string; whisper: boolean }) => {
      if (whisper) {
        const phone = meta.phone;
        if (!phone) throw new Error("Telefone do contato indisponível");
        const { data: chatRow } = await supabase
          .from("zapi_chats")
          .select("id")
          .eq("channel_id", channelId)
          .eq("phone", phone)
          .maybeSingle();
        if (!chatRow) throw new Error("Sussurro indisponível: chat ainda não vinculado ao Z-API local");
        const { data: { session } } = await supabase.auth.getSession();
        const { error } = await supabase.from("zapi_messages").insert({
          chat_id: chatRow.id,
          from_me: true,
          is_whisper: true,
          whisper_author: session?.user?.id || null,
          text,
          status: "sent",
        });
        if (error) throw error;
        return { whisper: true };
      }
      return await sendText({
        data: { channelId, chatId, text },
        ...await getAuthHeaders(),
      });
    },
    onSuccess: (_data, vars) => {
      setInput("");
      queryClient.invalidateQueries({ queryKey: ["floating-chat-messages", channelId, chatId] });
      queryClient.invalidateQueries({ queryKey: ["chat-messages", channelId, chatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
      if (vars.whisper) toast.success("Sussurro registrado");
    },
    onError: (err: any) => {
      toast.error(err?.message || "Erro ao enviar mensagem");
      queryClient.invalidateQueries({ queryKey: ["floating-chat-messages", channelId, chatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
    },
  });

  const deleteMessageMutation = useMutation({
    mutationFn: async (input: { messageId: string; modo: ModoApagar }) =>
      deleteMessage({ data: input, ...await getAuthHeaders() }),
    onSuccess: (_r, input) => {
      toast.success(input.modo === "so_aqui" ? "Mensagem do robô excluída do Gestão Online" : "Mensagem apagada para todos");
      queryClient.invalidateQueries({ queryKey: ["floating-chat-messages", channelId, chatId] });
      queryClient.invalidateQueries({ queryKey: ["chat-messages", channelId, chatId] });
      queryClient.invalidateQueries({ queryKey: ["zapi-messages"] });
    },
    onError: (err: any) => toast.error(err?.message || "Erro ao apagar mensagem"),
  });

  const handleSend = () => {
    if (!input.trim() || sendMutation.isPending) return;
    sendMutation.mutate({ text: input.trim(), whisper: whisperMode });
  };

  // Co-agent (collaborative attendance) state derived from chat detail
  const detail = chatDetail as any;
  const responsibleUserId: string | undefined = detail?.assignedUserId || undefined;
  const responsibleFirstName: string | undefined = detail?.assignedFirstName || undefined;
  const coAgents: Array<{ userId: string; firstName?: string }> = detail?.coAgents || [];
  const isResponsible = !!user?.id && responsibleUserId === user.id;
  const isCoAgent = !!user?.id && coAgents.some((a) => a.userId === user.id);
  const canJoin = !!responsibleUserId && !isResponsible && !isCoAgent;

  const joinMutation = useMutation({
    mutationFn: async () => joinChatAsCoAgent({ data: { chatId }, ...await getAuthHeaders() }),
    onSuccess: () => {
      toast.success("Você entrou na conversa como co-atendente");
      queryClient.invalidateQueries({ queryKey: ["floating-chat-detail", channelId, chatId] });
      queryClient.invalidateQueries({ queryKey: ["chat-detail", channelId, chatId] });
    },
    onError: (e: any) => toast.error(e?.message || "Erro ao entrar na conversa"),
  });

  if (state.minimized) return null;

  const name = meta.name || `Chat ${chatId.slice(0, 6)}`;
  const initials = name.substring(0, 2).toUpperCase();
  const isDefaultAvatar = meta.avatar?.includes("avatar-default");

  // Mesmo com posição antiga guardada (ou a janela do navegador menor), a barra de título com o
  // botão de fechar fica sempre visível.
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const largura = Math.min(size.w, vw);
  const altura = Math.min(size.h, vh);
  const windowStyle: React.CSSProperties = maximized
    ? { top: 0, left: 0, width: "100vw", height: "100vh", zIndex: camada ?? 48 }
    : {
        top: Math.max(0, Math.min(position.y, vh - 48)),
        left: Math.max(0, Math.min(position.x, vw - largura)),
        width: largura, height: altura, zIndex: camada ?? 41,
      };

  return (
    <div
      ref={windowRef}
      onMouseDown={() => bringToFront(chatId)}
      className={`fixed flex flex-col rounded-lg border bg-background shadow-2xl overflow-hidden ${maximized ? "rounded-none" : ""}`}
      style={{ ...windowStyle, userSelect: isDragging ? "none" : "auto" }}
    >
      {/* Title bar */}
      <div
        onMouseDown={handleMouseDown}
        className={`flex items-center justify-between gap-2 border-b bg-muted/60 px-2 py-1.5 ${maximized ? "" : "cursor-grab"} ${isDragging ? "cursor-grabbing" : ""}`}
        style={meta.slaColor ? { borderTop: `3px solid ${meta.slaColor}` } : undefined}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <GripHorizontal className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          <Avatar className="h-6 w-6 shrink-0">
            {!isDefaultAvatar && meta.avatar && <AvatarImage src={meta.avatar} />}
            <AvatarFallback className="text-[10px] bg-primary/10 text-primary">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground truncate leading-tight">{name}</p>
            {meta.phone && <p className="text-[10px] text-muted-foreground truncate leading-tight">{meta.phone}</p>}
          </div>
          {meta.sectorName && (
            <Badge variant="outline" className="text-[9px] px-1 py-0 h-4 shrink-0 hidden sm:inline-flex">
              {meta.sectorName}
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          {canJoin && (
            <button
              onClick={(e) => { e.stopPropagation(); joinMutation.mutate(); }}
              disabled={joinMutation.isPending}
              className="rounded p-1 hover:bg-muted text-primary"
              title="Entrar na conversa como co-atendente"
            >
              <UserPlus2 className="h-3 w-3" />
            </button>
          )}
          {onOpenInPanel && (
            <button
              onClick={(e) => { e.stopPropagation(); onOpenInPanel(chatId); }}
              className="rounded p-1 hover:bg-muted"
              title="Abrir no painel principal"
            >
              <ExternalLink className="h-3 w-3 text-muted-foreground" />
            </button>
          )}
          {onFinalizar && (
            <button onClick={(e) => { e.stopPropagation(); onFinalizar(chatId, channelId); }} className="rounded p-1 hover:bg-muted" title="Finalizar atendimento">
              <CheckCircle2 className="h-3 w-3 text-muted-foreground" />
            </button>
          )}
          <button onClick={(e) => { e.stopPropagation(); minimize(chatId); }} className="rounded p-1 hover:bg-muted" title="Minimizar">
            <Minus className="h-3 w-3 text-muted-foreground" />
          </button>
          {!maximized && (
            <button onClick={(e) => { e.stopPropagation(); toggleExpand(chatId); }} className="rounded p-1 hover:bg-muted" title={state.expanded ? "Voltar ao balão" : "Ampliar"}>
              {state.expanded ? <Shrink className="h-3 w-3 text-muted-foreground" /> : <Expand className="h-3 w-3 text-muted-foreground" />}
            </button>
          )}
          <button onClick={(e) => { e.stopPropagation(); toggleMaximize(chatId); }} className="rounded p-1 hover:bg-muted" title={maximized ? "Sair da tela toda" : "Tela toda"}>
            {maximized ? <Minimize2 className="h-3 w-3 text-muted-foreground" /> : <Maximize2 className="h-3 w-3 text-muted-foreground" />}
          </button>
          <button onClick={(e) => { e.stopPropagation(); closeChat(chatId); }} className="rounded p-1.5 hover:bg-destructive/20" title="Fechar (Esc)">
            <X className="h-4 w-4 text-muted-foreground" />
          </button>
        </div>
      </div>

      {/* Responsible / co-agents bar */}
      {(responsibleFirstName || coAgents.length > 0) && (
        <div className="flex items-center gap-1.5 border-b bg-muted/30 px-2 py-1 text-[10px] text-muted-foreground">
          {responsibleFirstName && (
            <span>
              Responsável: <strong className="text-foreground">{responsibleFirstName}</strong>
            </span>
          )}
          {coAgents.length > 0 && (
            <span className="truncate">
              · Co-atendentes: {coAgents.map((a) => a.firstName || "—").join(", ")}
            </span>
          )}
        </div>
      )}
      {/* Robô da conversa (Habilitar robô / robô de agendamento / devolver ao robô), como na Central */}
      <div className="flex items-center justify-end gap-1 border-b bg-muted/20 px-2 py-1 empty:hidden">
        {!outraEmpresa && <BotaoRoboConversa chatId={chatId} />}
        {!outraEmpresa && <BotaoTesteInstalacao chatId={chatId} />}
        {/* Interno × Cliente: vale para todo número, inclusive grupos */}
        <BotaoInterno chatId={chatId} />
      </div>
      {/* Messages */}
      <div className="relative flex-1 min-h-0 flex flex-col">
      <ScrollArea ref={chatScrollRef} className="flex-1 bg-muted/20"
        onFocus={() => { isFocused.current = true; setUnread(chatId, 0); }}
        onClick={() => setUnread(chatId, 0)}
      >
        <div className="p-3 space-y-2">
          {messages.length > 0 && hasOlder && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                className="h-6 text-[10px] px-2"
                disabled={isLoadingOlder}
                onClick={loadOlderMessages}
              >
                {isLoadingOlder ? (
                  <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Carregando...</>
                ) : (
                  "Carregar anteriores"
                )}
              </Button>
            </div>
          )}
          {messages.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-xs">
              <MessageSquare className="h-6 w-6 mx-auto mb-2 opacity-40" />
              Sem mensagens ainda
            </div>
          ) : (
            messages.map((msg, i) => {
              const text = msg.text || "";
              const mt = (msg as any).mediaType;
              const hasMedia = !!(msg as any).mediaUrl || mt === "call" || mt === "call_missed" || mt === "location";
              if (!text && !hasMedia && !msg.isSystemMessage) return null;
              if (msg.isSystemMessage) {
                return (
                  <div key={msg.IdMessage || i} className="text-center">
                    <span className="inline-block text-[10px] text-muted-foreground bg-background px-2 py-0.5 rounded-full border">
                      {text}
                    </span>
                  </div>
                );
              }
              const mine = !!msg.isSentByMe;
              const opName = mine ? (msg.senderFirstName || (msg.isPrivate ? undefined : "Você")) : undefined;
              const apagada = estaApagada(text);
              const opcoesApagar = msg.IdMessage
                ? opcoesDeApagar({
                    from_me: mine,
                    is_whisper: !!msg.isPrivate,
                    is_bot_message: !!msg.isBotMessage,
                    zapi_message_id: (msg as any).zapiMessageId,
                    text,
                  })
                : { todos: false, soAqui: false };
              return (
                <div key={msg.IdMessage || i} className={`group flex items-center gap-1 ${mine ? "justify-end" : "justify-start"}`}>
                  {(opcoesApagar.todos || opcoesApagar.soAqui) && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-6 w-6 shrink-0 opacity-0 group-hover:opacity-70 hover:opacity-100 [@media(hover:none)]:opacity-60 transition-opacity"
                          title="Opções da mensagem"
                        >
                          <MoreVertical className="h-3.5 w-3.5" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {opcoesApagar.todos && (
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
                        {opcoesApagar.soAqui && (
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
                  <div className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-xs whitespace-pre-wrap break-words ${
                    apagada
                      ? "bg-muted/50 text-muted-foreground italic border border-dashed"
                      : mine ? "bg-primary text-primary-foreground" : "bg-background border"
                  } ${msg.isPrivate ? "ring-1 ring-amber-400" : ""}`}>
                    {!mine && msg.senderName && (
                      <p className="text-[10px] font-semibold opacity-70 mb-0.5">{msg.senderName}</p>
                    )}
                    {mine && opName && (
                      <p className={`text-[10px] mb-0.5 ${mine ? "text-primary-foreground/90" : "opacity-70"}`}>
                        <strong className="font-bold">{opName}</strong>
                        {msg.isBotMessage && (
                          <span className="opacity-80"> (Mensagem automática)</span>
                        )}
                        {msg.isCoAgent && msg.responsibleFirstName && (
                          <span className="opacity-80"> · via co-atendimento (responsável: {msg.responsibleFirstName})</span>
                        )}
                      </p>
                    )}
                    {hasMedia && (
                      <div className="mb-1">
                        <MessageMediaContent
                          mediaUrl={(msg as any).mediaUrl}
                          mediaType={(msg as any).mediaType}
                          compact
                        />
                      </div>
                    )}
                    {text && <p>{text}</p>}
                    <div className={`flex items-center justify-end gap-1 mt-0.5 opacity-70 ${mine ? "text-primary-foreground" : "text-muted-foreground"}`}>
                      <span className="text-[9px]">{formatTime(msg.utcDhMessage || msg.dhMessage)}</span>
                      {mine && !msg.isPrivate && <MessageStatusTicks status={msg._status} />}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {isContactTyping && <TypingIndicator name={meta.name} className="mt-1" />}
          <div ref={chatScrollEndRef} />
        </div>
      </ScrollArea>
      {showJumpToBottom && (
        <button
          type="button"
          onClick={jumpToBottom}
          title="Ir para a última mensagem"
          className="absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded-full bg-primary text-primary-foreground shadow-lg px-2.5 py-1.5 text-[10px] font-medium hover:opacity-90 transition-opacity"
        >
          <ArrowDown className="h-3.5 w-3.5" />
          {newMessagesWhileAway > 0 && (
            <span className="rounded-full bg-destructive text-destructive-foreground text-[9px] px-1 py-0.5 leading-none">
              {newMessagesWhileAway}
            </span>
          )}
        </button>
      )}
      </div>

      {/* Input */}
      <div className="border-t p-2 bg-background">
        <div className="flex gap-1.5">
          <QuickRepliesPopover size="sm" onPick={(text) => setInput((prev) => prev ? `${prev} ${text}` : text)} />
          <WhisperToggle size="sm" active={whisperMode} onToggle={() => setWhisperMode((v) => !v)} />
          <EmojiPickerButton
            size="sm"
            disabled={sendMutation.isPending}
            onPick={(emoji: string) => setInput((prev) => `${prev}${emoji}`)}
          />
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={whisperMode ? "Sussurro interno..." : "Mensagem... (Shift+Enter = nova linha)"}
            rows={1}
            className={`text-xs min-h-[32px] resize-none py-1.5 overflow-y-auto ${whisperMode ? "border-amber-400 focus-visible:ring-amber-400" : ""}`}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            disabled={sendMutation.isPending}
          />
          <Button
            size="icon"
            className={`h-8 w-8 shrink-0 ${whisperMode ? "bg-amber-500 hover:bg-amber-600" : ""}`}
            onClick={handleSend}
            disabled={sendMutation.isPending || !input.trim()}
          >
            {sendMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>
    </div>
  );
}
