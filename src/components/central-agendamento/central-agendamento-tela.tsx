// Central de Agendamento: lista única das conversas do Agendamento da Online e do WhatsApp do
// Seu Instalador, com a conversa no meio e os dados do cliente ao lado.
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Search,
  Send,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { MessageMediaContent } from "@/components/central/message-media";
import { asList, formatDateTime, pick } from "@/components/agenda/shared";
import { getChatMessages, sendMedia, sendText } from "@/lib/zapi.functions";
import {
  assumirConversaCentral,
  buscarMensagensCentral,
  finalizarConversaSeuInstalador,
  listarCentralAgendamento,
  marcarLidaCentral,
  painelClienteCentral,
} from "@/lib/central-agendamento.functions";
import {
  ROTULO_EMPRESA,
  ROTULO_SITUACAO,
  contarPorOrigem,
  filtrarConversas,
  ordenarConversas,
  type ConversaCentral,
  type EmpresaCanal,
  type FiltroCentral,
} from "@/lib/central-agendamento";

const COR_ORIGEM: Record<EmpresaCanal, string> = {
  online: "bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950 dark:text-sky-200 dark:border-sky-800",
  seu_instalador: "bg-amber-100 text-amber-900 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800",
};

function SeloOrigem({ empresa }: { empresa: EmpresaCanal }) {
  return (
    <span className={`inline-flex items-center rounded border px-1.5 py-0 text-[10px] font-semibold ${COR_ORIGEM[empresa]}`}>
      {ROTULO_EMPRESA[empresa]}
    </span>
  );
}

function horaCurta(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  return mesmoDia
    ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function useDebounce<T>(valor: T, ms: number): T {
  const [v, setV] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setV(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return v;
}

export function CentralAgendamentoTela() {
  const { user } = useAuth();
  const [origem, setOrigem] = useState<FiltroCentral["origem"]>("todas");
  const [situacao, setSituacao] = useState<FiltroCentral["situacao"]>("abertas");
  const [minhas, setMinhas] = useState(false);
  const [busca, setBusca] = useState("");
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null);
  const [painelAberto, setPainelAberto] = useState(true);
  const buscaAtrasada = useDebounce(busca.trim(), 400);

  const lista = useQuery({
    queryKey: ["central-agendamento", "lista", situacao === "finalizada"],
    queryFn: () => listarCentralAgendamento({ data: { finalizadasDias: situacao === "finalizada" ? 7 : 0 } }),
    refetchInterval: 10_000,
  });
  const conversas = lista.data?.conversas ?? [];

  const busMsg = useQuery({
    queryKey: ["central-agendamento", "busca", buscaAtrasada, conversas.length],
    enabled: buscaAtrasada.length >= 3 && conversas.length > 0,
    queryFn: () => buscarMensagensCentral({ data: { termo: buscaAtrasada, chatIds: conversas.map((c) => c.id).slice(0, 700) } }),
    staleTime: 30_000,
  });
  const idsPorMensagem = useMemo(() => new Set(busMsg.data?.ids ?? []), [busMsg.data]);

  const visiveis = useMemo(
    () =>
      ordenarConversas(
        filtrarConversas(conversas, { origem, situacao, busca, idsPorMensagem, minhas: minhas ? user?.id ?? null : null }),
      ),
    [conversas, origem, situacao, busca, idsPorMensagem, minhas, user?.id],
  );
  const contagem = useMemo(() => contarPorOrigem(conversas), [conversas]);
  const selecionada = conversas.find((c) => c.id === selecionadaId) ?? null;

  return (
    <div className="flex h-[calc(100vh-4rem)] min-h-[520px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <CalendarClock className="h-5 w-5 text-muted-foreground" />
        <h1 className="text-lg font-semibold">Central de Agendamento</h1>
        <span className="text-sm text-muted-foreground">Agendamento da Online e WhatsApp do Seu Instalador</span>
      </div>

      {lista.data?.semCanalSeuInstalador && (
        <div className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Nenhum número está marcado como Seu Instalador. Cadastre o número em Configurações › Z-API &amp; Bot e escolha a
            empresa "Seu Instalador". Por enquanto aparecem só as conversas do Agendamento da Online.
          </span>
        </div>
      )}
      {lista.error && (
        <div className="rounded border border-destructive/40 bg-destructive/5 p-2 text-sm text-destructive">
          {String((lista.error as Error).message || lista.error)}
        </div>
      )}

      <div className="flex min-h-0 flex-1 overflow-hidden rounded-lg border bg-card">
        {/* Lista */}
        <div className={`flex w-full flex-col border-r md:w-[360px] md:shrink-0 ${selecionada ? "hidden md:flex" : "flex"}`}>
          <div className="space-y-2 border-b p-2">
            <div className="relative">
              <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Cliente, placa ou telefone"
                className="pl-8"
              />
              {busMsg.isFetching && <Loader2 className="absolute right-2 top-2.5 h-4 w-4 animate-spin text-muted-foreground" />}
            </div>
            <div className="flex flex-wrap gap-1">
              {(["todas", "online", "seu_instalador"] as const).map((o) => (
                <Button
                  key={o}
                  size="sm"
                  variant={origem === o ? "default" : "outline"}
                  className="h-7 px-2 text-xs"
                  onClick={() => setOrigem(o)}
                >
                  {o === "todas" ? "Todas" : ROTULO_EMPRESA[o]} ({contagem[o]})
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Select value={situacao} onValueChange={(v) => setSituacao(v as FiltroCentral["situacao"])}>
                <SelectTrigger className="h-8 flex-1 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="abertas">Abertas</SelectItem>
                  <SelectItem value="aguardando">Aguardando</SelectItem>
                  <SelectItem value="em_atendimento">Em atendimento</SelectItem>
                  <SelectItem value="robo">No robô</SelectItem>
                  <SelectItem value="finalizada">Finalizadas (7 dias)</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-1.5">
                <Switch id="ca-minhas" checked={minhas} onCheckedChange={setMinhas} />
                <Label htmlFor="ca-minhas" className="text-xs">
                  Minhas
                </Label>
              </div>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {lista.isLoading ? (
              <div className="flex justify-center p-6">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : visiveis.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">Nenhuma conversa com esses filtros.</p>
            ) : (
              visiveis.map((c) => (
                <ItemConversa key={c.id} c={c} ativa={c.id === selecionadaId} onClick={() => setSelecionadaId(c.id)} />
              ))
            )}
          </div>
        </div>

        {/* Conversa */}
        <div className={`min-w-0 flex-1 flex-col ${selecionada ? "flex" : "hidden md:flex"}`}>
          {selecionada ? (
            <Conversa
              key={selecionada.id}
              c={selecionada}
              euId={user?.id ?? null}
              painelAberto={painelAberto}
              onPainel={() => setPainelAberto((v) => !v)}
              onVoltar={() => setSelecionadaId(null)}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              Escolha uma conversa na lista.
            </div>
          )}
        </div>

        {/* Painel do cliente */}
        {selecionada && painelAberto && (
          <div className="hidden w-[320px] shrink-0 overflow-y-auto border-l lg:block">
            <PainelCliente c={selecionada} />
          </div>
        )}
      </div>
    </div>
  );
}

function ItemConversa({ c, ativa, onClick }: { c: ConversaCentral; ativa: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full gap-2 border-b px-3 py-2 text-left transition-colors hover:bg-muted/60 ${ativa ? "bg-muted" : ""}`}
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-sm font-semibold">
        {c.avatar ? <img src={c.avatar} alt="" className="h-full w-full object-cover" /> : (c.contato || "?").slice(0, 1).toUpperCase()}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium">{c.contato}</span>
          <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{horaCurta(c.ultimaEm)}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="truncate text-xs text-muted-foreground">
            {c.ultimaDeMim ? "↗ " : ""}
            {c.ultimaMensagem || "—"}
          </span>
          {c.naoLidas > 0 && (
            <Badge className="ml-auto h-4 min-w-[18px] shrink-0 bg-red-600 px-1 text-[10px] text-white">{c.naoLidas}</Badge>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-1">
          <SeloOrigem empresa={c.empresa} />
          <span className="text-[10px] text-muted-foreground">
            {ROTULO_SITUACAO[c.situacao]}
            {c.responsavelNome ? ` · ${c.responsavelNome.split(" ")[0]}` : ""}
          </span>
          {c.placas.slice(0, 2).map((p) => (
            <span key={p} className="rounded bg-muted px-1 font-mono text-[10px]">
              {p}
            </span>
          ))}
        </div>
      </div>
    </button>
  );
}

interface Mensagem {
  IdMessage: string;
  senderName?: string;
  utcDhMessage: string;
  text: string;
  mediaUrl: string | null;
  mediaType: string | null;
  isSentByMe: boolean;
  isPrivate: boolean;
  isBotMessage: boolean;
}

function tipoDoArquivo(mime: string): "image" | "video" | "audio" | "document" {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  return "document";
}

function Conversa({
  c,
  euId,
  painelAberto,
  onPainel,
  onVoltar,
}: {
  c: ConversaCentral;
  euId: string | null;
  painelAberto: boolean;
  onPainel: () => void;
  onVoltar: () => void;
}) {
  const qc = useQueryClient();
  const [texto, setTexto] = useState("");
  const fimRef = useRef<HTMLDivElement>(null);
  const arquivoRef = useRef<HTMLInputElement>(null);

  const msgs = useQuery({
    queryKey: ["central-agendamento", "mensagens", c.id],
    queryFn: async () => {
      const r: any = await getChatMessages({ data: { channelId: c.canalId, chatId: c.id, limit: 200 } });
      return (r?.messages ?? []) as Mensagem[];
    },
    refetchInterval: 5_000,
  });
  const mensagens = msgs.data ?? [];

  useEffect(() => {
    if (c.naoLidas > 0) {
      marcarLidaCentral({ data: { chatId: c.id } })
        .then(() => qc.invalidateQueries({ queryKey: ["central-agendamento", "lista"] }))
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.id, c.naoLidas]);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ block: "end" });
  }, [mensagens.length]);

  const atualizar = () => {
    qc.invalidateQueries({ queryKey: ["central-agendamento", "mensagens", c.id] });
    qc.invalidateQueries({ queryKey: ["central-agendamento", "lista"] });
  };

  const enviar = useMutation({
    mutationFn: async (t: string) => sendText({ data: { channelId: c.canalId, chatId: c.id, text: t } }),
    onSuccess: () => {
      setTexto("");
      atualizar();
    },
    onError: (e: any) => toast.error(e?.message || "Não foi possível enviar."),
  });

  const enviarArquivo = useMutation({
    mutationFn: async (f: File) => {
      if (f.size > 14 * 1024 * 1024) throw new Error("Arquivo maior que 14 MB.");
      const dataUrl = await new Promise<string>((ok, erro) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result));
        r.onerror = () => erro(new Error("Não foi possível ler o arquivo."));
        r.readAsDataURL(f);
      });
      const ext = f.name.includes(".") ? f.name.split(".").pop() : undefined;
      return sendMedia({
        data: { chatId: c.id, kind: tipoDoArquivo(f.type || ""), dataUrl, fileName: f.name, extension: ext?.slice(0, 10) },
      });
    },
    onSuccess: atualizar,
    onError: (e: any) => toast.error(e?.message || "Não foi possível enviar o arquivo."),
  });

  const assumir = useMutation({
    mutationFn: () => assumirConversaCentral({ data: { chatId: c.id } }),
    onSuccess: () => {
      toast.success("Conversa assumida.");
      atualizar();
    },
    onError: (e: any) => toast.error(e?.message || "Não foi possível assumir."),
  });

  const finalizar = useMutation({
    mutationFn: () => finalizarConversaSeuInstalador({ data: { chatId: c.id } }),
    onSuccess: () => {
      toast.success("Conversa finalizada.");
      atualizar();
    },
    onError: (e: any) => toast.error(e?.message || "Não foi possível finalizar."),
  });

  const ehMinha = !!euId && c.responsavelId === euId;
  const finalizada = c.situacao === "finalizada";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <Button variant="ghost" size="icon" className="h-8 w-8 md:hidden" onClick={onVoltar} aria-label="Voltar">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium">{c.contato}</span>
            <SeloOrigem empresa={c.empresa} />
          </div>
          <div className="truncate text-xs text-muted-foreground">
            {c.telefone} · responde pelo número {c.canalNome || ROTULO_EMPRESA[c.empresa]} ·{" "}
            {c.responsavelNome ? `com ${c.responsavelNome}` : "sem responsável"}
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1">
          {!ehMinha && !finalizada && (
            <Button size="sm" variant="outline" onClick={() => assumir.mutate()} disabled={assumir.isPending}>
              <UserCheck className="mr-1 h-4 w-4" /> Assumir
            </Button>
          )}
          {c.empresa === "seu_instalador" && !finalizada && (
            <Button size="sm" variant="outline" onClick={() => finalizar.mutate()} disabled={finalizar.isPending}>
              <CheckCircle2 className="mr-1 h-4 w-4" /> Finalizar
            </Button>
          )}
          {c.empresa === "online" && (
            <Button size="sm" variant="ghost" asChild>
              <Link to="/central" search={{ channel: c.canalId, chat: c.id } as any}>
                Abrir no Chat <ArrowUpRight className="ml-1 h-3.5 w-3.5" />
              </Link>
            </Button>
          )}
          <Button
            size="icon"
            variant="ghost"
            className="hidden h-8 w-8 lg:inline-flex"
            onClick={onPainel}
            aria-label={painelAberto ? "Esconder dados do cliente" : "Mostrar dados do cliente"}
          >
            {painelAberto ? <PanelRightClose className="h-4 w-4" /> : <PanelRightOpen className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-muted/30 p-3">
        {msgs.isLoading && <Loader2 className="mx-auto h-5 w-5 animate-spin" />}
        {mensagens.map((m) => (
          <div key={m.IdMessage} className={`flex ${m.isSentByMe ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-lg px-3 py-1.5 text-sm shadow-sm ${
                m.isPrivate
                  ? "border border-dashed border-amber-400 bg-amber-50 dark:bg-amber-950"
                  : m.isSentByMe
                    ? "bg-emerald-100 dark:bg-emerald-900"
                    : "bg-background"
              }`}
            >
              {m.senderName && <div className="text-[11px] font-semibold text-muted-foreground">{m.senderName}</div>}
              {m.mediaUrl && <MessageMediaContent mediaUrl={m.mediaUrl} mediaType={m.mediaType} compact />}
              {m.text && <div className="whitespace-pre-wrap break-words">{m.text}</div>}
              <div className="mt-0.5 text-right text-[10px] text-muted-foreground">{horaCurta(m.utcDhMessage)}</div>
            </div>
          </div>
        ))}
        <div ref={fimRef} />
      </div>

      <form
        className="flex items-end gap-2 border-t p-2"
        onSubmit={(e) => {
          e.preventDefault();
          const t = texto.trim();
          if (t) enviar.mutate(t);
        }}
      >
        <input
          ref={arquivoRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) enviarArquivo.mutate(f);
            e.target.value = "";
          }}
        />
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={() => arquivoRef.current?.click()}
          disabled={enviarArquivo.isPending}
          aria-label="Enviar arquivo"
        >
          {enviarArquivo.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
        </Button>
        <Textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              const t = texto.trim();
              if (t && !enviar.isPending) enviar.mutate(t);
            }
          }}
          rows={2}
          placeholder={`Responder pelo WhatsApp ${ROTULO_EMPRESA[c.empresa]}…`}
          className="min-h-[44px] flex-1 resize-none"
        />
        <Button type="submit" size="icon" disabled={enviar.isPending || !texto.trim()} aria-label="Enviar">
          {enviar.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </Button>
      </form>
    </>
  );
}

const SERVICO: Record<string, string> = { instalacao: "Instalação", manutencao: "Manutenção", retirada: "Retirada" };

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5 border-b p-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
      {children}
    </div>
  );
}

function PainelCliente({ c }: { c: ConversaCentral }) {
  const q = useQuery({
    queryKey: ["central-agendamento", "painel", c.id],
    queryFn: () => painelClienteCentral({ data: { chatId: c.id } }),
    staleTime: 60_000,
  });
  if (q.isLoading) {
    return (
      <div className="flex justify-center p-6">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
    );
  }
  if (q.error) return <p className="p-3 text-sm text-destructive">{String((q.error as Error).message)}</p>;
  const d: any = q.data;
  const clientesSi = asList(d?.seuInstalador?.clientes);
  const historico = asList(d?.seuInstalador?.historico);

  return (
    <div className="text-sm">
      <Bloco titulo="Cliente no Gestão">
        {d?.empresa ? (
          <div className="space-y-0.5">
            <div className="font-medium">{d.empresa.name}</div>
            {d.empresa.cnpj && <div className="text-xs text-muted-foreground">CNPJ {d.empresa.cnpj}</div>}
            {d.empresa.plan_tier && <div className="text-xs">Plano: {d.empresa.plan_tier}</div>}
            {d.empresa.instructions && (
              <div className="whitespace-pre-wrap rounded bg-muted p-1.5 text-xs">{d.empresa.instructions}</div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">Telefone {c.telefone} não está ligado a nenhuma empresa.</p>
        )}
      </Bloco>

      {(d?.fichas?.length ?? 0) > 0 && (
        <Bloco titulo="Pedido pelo robô">
          {d.fichas.map((f: any) => (
            <div key={f.id} className="space-y-0.5 rounded border p-2 text-xs">
              <div className="font-medium">
                {SERVICO[f.servico] ?? f.servico} · {f.status}
              </div>
              {f.endereco && <div>{f.endereco}</div>}
              {Array.isArray(f.placas) && f.placas.length > 0 && <div className="font-mono">{f.placas.join(", ")}</div>}
              {Array.isArray(f.opcoes) &&
                f.opcoes.map((o: any, i: number) => (
                  <div key={i}>
                    Opção {i + 1}: {o?.data ? new Date(`${o.data}T12:00:00`).toLocaleDateString("pt-BR") : ""} {o?.horario ?? ""}
                  </div>
                ))}
              {f.contato_nome && (
                <div>
                  Recebe o técnico: {f.contato_nome} {f.contato_telefone ?? ""}
                </div>
              )}
              {f.taxa_valor != null && <div>Deslocamento: R$ {Number(f.taxa_valor).toFixed(2).replace(".", ",")}</div>}
            </div>
          ))}
        </Bloco>
      )}

      <Bloco titulo="Seu Instalador">
        {d?.seuInstalador?.erro ? (
          <p className="text-xs text-muted-foreground">{d.seuInstalador.erro}</p>
        ) : clientesSi.length === 0 ? (
          <p className="text-xs text-muted-foreground">Cliente não encontrado no Seu Instalador.</p>
        ) : (
          <div className="space-y-1">
            {clientesSi.slice(0, 3).map((cl: any, i: number) => (
              <div key={i} className="text-xs">
                <div className="font-medium">{pick(cl, ["name", "nome", "razaoSocial", "fantasyName"], "Cliente")}</div>
                <div className="text-muted-foreground">
                  {[pick(cl, ["document", "cpfCnpj", "cnpj", "cpf"]), pick(cl, ["phone", "telefone", "whatsapp"])]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
              </div>
            ))}
          </div>
        )}
      </Bloco>

      {historico.length > 0 && (
        <Bloco titulo="Agendamentos e OS">
          {historico.slice(0, 10).map((h: any, i: number) => (
            <div key={i} className="rounded border p-2 text-xs">
              <div className="flex items-center gap-1">
                <span className="font-medium">
                  {pick(h, ["code", "number", "orderNumber", "numero", "protocol"], "OS")}{" "}
                  {pick(h, ["serviceType", "service", "type", "tipo"])}
                </span>
                <span className="ml-auto text-muted-foreground">{pick(h, ["status", "situacao"])}</span>
              </div>
              <div className="text-muted-foreground">
                {formatDateTime(pick(h, ["scheduledAt", "scheduledFor", "date", "createdAt"]) || null)}
                {pick(h, ["technician", "technicianName", "tecnico"]) ? ` · ${pick(h, ["technician", "technicianName", "tecnico"])}` : ""}
              </div>
            </div>
          ))}
        </Bloco>
      )}
    </div>
  );
}
