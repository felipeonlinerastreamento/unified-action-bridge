import { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from "react";
import { toast } from "sonner";

const STORAGE_KEY = "gsystem-floating-chats";
const MAX_WINDOWS = 6;
const DEFAULT_WIDTH = 380;
const DEFAULT_HEIGHT = 520;

export interface FloatingChatMeta {
  name?: string;
  phone?: string;
  avatar?: string;
  slaColor?: string;
  agentName?: string;
  sectorName?: string;
}

export interface FloatingChatState {
  chatId: string;
  channelId: string;
  meta: FloatingChatMeta;
  position: { x: number; y: number };
  size: { w: number; h: number };
  minimized: boolean;
  maximized: boolean;
  /** Janela ampliada (maior que o balão, sem ocupar a tela toda). */
  expanded?: boolean;
  zIndex: number;
  unread: number;
}

interface FloatingChatsContextValue {
  chats: FloatingChatState[];
  openChat: (params: {
    chatId: string;
    channelId: string;
    meta?: FloatingChatMeta;
    position?: { x: number; y: number };
  }) => void;
  closeChat: (chatId: string) => void;
  minimize: (chatId: string) => void;
  restore: (chatId: string) => void;
  toggleMaximize: (chatId: string) => void;
  toggleExpand: (chatId: string) => void;
  bringToFront: (chatId: string) => void;
  updatePosition: (chatId: string, position: { x: number; y: number }) => void;
  updateMeta: (chatId: string, meta: FloatingChatMeta) => void;
  setUnread: (chatId: string, unread: number) => void;
  isOpen: (chatId: string) => boolean;
}

const FloatingChatsContext = createContext<FloatingChatsContextValue | null>(null);

// A janela inteira fica na tela: o botão de fechar fica na ponta direita da barra de título.
function clampPosition(x: number, y: number, w = DEFAULT_WIDTH, h = 60) {
  if (typeof window === "undefined") return { x, y };
  const maxX = Math.max(0, window.innerWidth - Math.min(w, window.innerWidth));
  const maxY = Math.max(0, window.innerHeight - Math.max(50, Math.min(h, 60)));
  return {
    x: Math.max(0, Math.min(x, maxX)),
    y: Math.max(0, Math.min(y, maxY)),
  };
}

export function FloatingChatsProvider({ children }: { children: ReactNode }) {
  const [chats, setChats] = useState<FloatingChatState[]>([]);
  const zCounter = useRef(100);
  const hydrated = useRef(false);

  useEffect(() => {
    if (hydrated.current) return;
    hydrated.current = true;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as FloatingChatState[];
        if (Array.isArray(parsed)) {
          const restored = parsed.map((c) => ({ ...c, unread: 0, position: clampPosition(c.position?.x ?? 0, c.position?.y ?? 0, c.size?.w ?? DEFAULT_WIDTH) }));
          setChats(restored);
          zCounter.current = Math.max(100, ...restored.map((c) => c.zIndex || 100));
        }
      }
    } catch {
      // ignore
    }
  }, []);

  // Outra aba do Gestão mudou os balões (abriu, fechou, moveu): esta aba acompanha.
  // Antes cada aba gravava a sua lista e uma aba antiga trazia de volta o balão já fechado.
  const vindoDeOutraAba = useRef(false);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      try {
        const lista = e.newValue ? (JSON.parse(e.newValue) as FloatingChatState[]) : [];
        if (!Array.isArray(lista)) return;
        vindoDeOutraAba.current = true;
        setChats((prev) =>
          lista.map((c) => {
            const atual = prev.find((p) => p.chatId === c.chatId);
            return { ...c, unread: atual?.unread ?? 0, position: clampPosition(c.position?.x ?? 0, c.position?.y ?? 0, c.size?.w ?? DEFAULT_WIDTH) };
          }),
        );
      } catch {
        // ignore
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const gravar = useCallback((lista: FloatingChatState[]) => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(lista.map((c) => ({ ...c, unread: 0 }))));
    } catch {
      // ignore quota errors
    }
  }, []);

  useEffect(() => {
    if (!hydrated.current) return;
    if (vindoDeOutraAba.current) {
      vindoDeOutraAba.current = false;
      return;
    }
    const t = setTimeout(() => {
      gravar(chats);
    }, 300);
    return () => clearTimeout(t);
  }, [chats, gravar]);

  const openChat = useCallback<FloatingChatsContextValue["openChat"]>(({ chatId, channelId, meta, position }) => {
    setChats((prev) => {
      const existing = prev.find((c) => c.chatId === chatId);
      if (existing) {
        zCounter.current += 1;
        return prev.map((c) =>
          c.chatId === chatId
            ? { ...c, minimized: false, zIndex: zCounter.current, meta: { ...c.meta, ...meta } }
            : c
        );
      }
      if (prev.length >= MAX_WINDOWS) {
        toast.error(`Limite de ${MAX_WINDOWS} janelas flutuantes atingido. Feche uma para abrir outra.`);
        return prev;
      }
      const offset = prev.length * 30;
      const initial = position
        ? clampPosition(position.x - 50, position.y - 20)
        : clampPosition(
            (typeof window !== "undefined" ? window.innerWidth - DEFAULT_WIDTH - 24 : 100) - offset,
            (typeof window !== "undefined" ? window.innerHeight - DEFAULT_HEIGHT - 24 : 100) - offset
          );
      zCounter.current += 1;
      return [
        ...prev,
        {
          chatId,
          channelId,
          meta: meta || {},
          position: initial,
          size: { w: DEFAULT_WIDTH, h: DEFAULT_HEIGHT },
          minimized: false,
          maximized: false,
          zIndex: zCounter.current,
          unread: 0,
        },
      ];
    });
  }, []);

  // Fechar grava na hora (sem esperar), para recarregar logo em seguida não trazer o balão de volta.
  const closeChat = useCallback((chatId: string) => {
    setChats((prev) => {
      const lista = prev.filter((c) => c.chatId !== chatId);
      gravar(lista);
      return lista;
    });
  }, [gravar]);

  // Esc fecha o balão que está na frente.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable)) return;
      if (document.querySelector("[role=dialog]")) return;
      setChats((prev) => {
        const abertos = prev.filter((c) => !c.minimized);
        if (!abertos.length) return prev;
        const frente = abertos.reduce((a, b) => (b.zIndex > a.zIndex ? b : a));
        const lista = prev.filter((c) => c.chatId !== frente.chatId);
        gravar(lista);
        return lista;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gravar]);

  const minimize = useCallback((chatId: string) => {
    setChats((prev) => prev.map((c) => (c.chatId === chatId ? { ...c, minimized: true, maximized: false } : c)));
  }, []);

  const restore = useCallback((chatId: string) => {
    zCounter.current += 1;
    const z = zCounter.current;
    setChats((prev) => prev.map((c) => (c.chatId === chatId ? { ...c, minimized: false, zIndex: z, unread: 0 } : c)));
  }, []);

  const toggleMaximize = useCallback((chatId: string) => {
    zCounter.current += 1;
    const z = zCounter.current;
    setChats((prev) =>
      prev.map((c) => (c.chatId === chatId ? { ...c, maximized: !c.maximized, minimized: false, zIndex: z } : c))
    );
  }, []);

  // Ampliar: janela grande e centralizada (sem ocupar a tela toda); de novo volta ao balão.
  const toggleExpand = useCallback((chatId: string) => {
    zCounter.current += 1;
    const z = zCounter.current;
    setChats((prev) =>
      prev.map((c) => {
        if (c.chatId !== chatId) return c;
        const expanded = !c.expanded;
        if (!expanded || typeof window === "undefined") {
          return { ...c, expanded: false, maximized: false, minimized: false, size: { w: DEFAULT_WIDTH, h: DEFAULT_HEIGHT }, zIndex: z };
        }
        const w = Math.min(900, Math.round(window.innerWidth * 0.9));
        const h = Math.min(820, Math.round(window.innerHeight * 0.9));
        return {
          ...c,
          expanded: true,
          maximized: false,
          minimized: false,
          size: { w, h },
          position: { x: Math.max(0, Math.round((window.innerWidth - w) / 2)), y: Math.max(0, Math.round((window.innerHeight - h) / 2)) },
          zIndex: z,
        };
      }),
    );
  }, []);

  const bringToFront = useCallback((chatId: string) => {
    setChats((prev) => {
      const target = prev.find((c) => c.chatId === chatId);
      if (!target || target.zIndex === zCounter.current) return prev;
      zCounter.current += 1;
      const z = zCounter.current;
      return prev.map((c) => (c.chatId === chatId ? { ...c, zIndex: z, unread: 0 } : c));
    });
  }, []);

  const updatePosition = useCallback((chatId: string, position: { x: number; y: number }) => {
    setChats((prev) => prev.map((c) => (c.chatId === chatId ? { ...c, position: clampPosition(position.x, position.y) } : c)));
  }, []);

  const updateMeta = useCallback((chatId: string, meta: FloatingChatMeta) => {
    setChats((prev) => prev.map((c) => (c.chatId === chatId ? { ...c, meta: { ...c.meta, ...meta } } : c)));
  }, []);

  const setUnread = useCallback((chatId: string, unread: number) => {
    setChats((prev) => prev.map((c) => (c.chatId === chatId ? { ...c, unread } : c)));
  }, []);

  const isOpen = useCallback((chatId: string) => chats.some((c) => c.chatId === chatId), [chats]);

  return (
    <FloatingChatsContext.Provider
      value={{
        chats,
        openChat,
        closeChat,
        minimize,
        restore,
        toggleMaximize,
        toggleExpand,
        bringToFront,
        updatePosition,
        updateMeta,
        setUnread,
        isOpen,
      }}
    >
      {children}
    </FloatingChatsContext.Provider>
  );
}

export function useFloatingChats() {
  const ctx = useContext(FloatingChatsContext);
  if (!ctx) {
    return {
      chats: [] as FloatingChatState[],
      openChat: () => {},
      closeChat: () => {},
      minimize: () => {},
      restore: () => {},
      toggleMaximize: () => {},
      toggleExpand: () => {},
      bringToFront: () => {},
      updatePosition: () => {},
      updateMeta: () => {},
      setUnread: () => {},
      isOpen: () => false,
    } as FloatingChatsContextValue;
  }
  return ctx;
}
