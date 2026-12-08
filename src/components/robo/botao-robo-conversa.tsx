import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bot, CalendarClock, Loader2, PauseCircle, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { EnsinarRobo } from "@/components/robo/ensinar-robo";
import { assumirConversaFn, definirRoboDaConversaFn, devolverAoRoboFn, roboDaConversaFn } from "@/lib/robo-conversa.functions";

/**
 * "Habilitar robô" no topo da conversa: fase de testes, o robô responde de verdade só nesta conversa.
 * Só aparece quando a gestão liga "Permitir teste manual" em Configurações › Robô de atendimento.
 */
export function BotaoRoboConversa({ chatId }: { chatId: string }) {
  const qc = useQueryClient();
  const ler = useServerFn(roboDaConversaFn);
  const definir = useServerFn(definirRoboDaConversaFn);
  const devolver = useServerFn(devolverAoRoboFn);
  const assumir = useServerFn(assumirConversaFn);
  // Caixinha de orientação ao ligar ou devolver o robô (opcional).
  const [pedido, setPedido] = useState<null | { tipo: "ligar" | "devolver"; modo?: "atendimento" | "agendamento" }>(null);
  const [orientacao, setOrientacao] = useState("");
  const [enviando, setEnviando] = useState(false);
  const { data, isFetching } = useQuery({
    queryKey: ["robo-conversa", chatId],
    enabled: !!chatId,
    staleTime: 10_000,
    refetchInterval: 15_000,
    retry: false,
    queryFn: () => ler({ data: { chatId } }),
  });
  if (!data) return null;
  const atualizar = () => qc.invalidateQueries({ queryKey: ["robo-conversa", chatId] });
  const abrir = (tipo: "ligar" | "devolver", modo?: "atendimento" | "agendamento") => {
    setOrientacao("");
    setPedido({ tipo, modo });
  };
  const confirmar = async () => {
    if (!pedido) return;
    setEnviando(true);
    try {
      const texto = orientacao.trim() || undefined;
      if (pedido.tipo === "devolver") {
        await devolver({ data: { chatId, orientacao: texto } });
        toast.success(texto ? "Conversa devolvida ao robô com a sua orientação." : "Conversa devolvida ao robô.");
      } else {
        await definir({ data: { chatId, ativo: true, modo: pedido.modo, orientacao: texto } });
        toast.success(pedido.modo === "agendamento"
          ? "Robô de agendamento ligado: ele coleta os dados, calcula o deslocamento e entrega a ficha ao Agendamento."
          : data.modoAgente ? "Robô ligado: ele conduz a conversa a partir daqui e chama você se precisar."
          : "Robô ligado nesta conversa: ele responde as próximas mensagens do cliente.");
      }
      setPedido(null);
      atualizar();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha.");
    } finally {
      setEnviando(false);
    }
  };
  const janela = (
    <Dialog open={!!pedido} onOpenChange={(v) => { if (!v) setPedido(null); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{pedido?.tipo === "devolver" ? "Devolver ao robô" : pedido?.modo === "agendamento" ? "Ligar o robô de agendamento" : "Ligar o robô nesta conversa"}</DialogTitle>
          <DialogDescription>
            {data.modoAgente
              ? "Opcional: diga o que o robô deve fazer daqui para a frente. Com orientação, ele puxa a conversa na hora, mesmo que o cliente não tenha escrito nada novo. Ex.: \"Agendar manutenção de duas placas.\""
              : "O robô responde as próximas mensagens do cliente. A orientação só vale com o Modo conversa ligado na configuração do robô."}
          </DialogDescription>
        </DialogHeader>
        {data.orientacao && pedido?.tipo === "devolver" && (
          <p className="text-xs text-muted-foreground">Orientação atual: {data.orientacao}</p>
        )}
        <Textarea rows={3} maxLength={1000} value={orientacao} onChange={(e) => setOrientacao(e.target.value)} autoFocus
          placeholder="O que o robô deve fazer nesta conversa (opcional)" />
        <DialogFooter>
          <Button variant="outline" onClick={() => setPedido(null)}>Cancelar</Button>
          <Button onClick={confirmar} disabled={enviando}>{pedido?.tipo === "devolver" ? "Devolver" : "Ligar robô"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
  // Modo conversa: robô pausado (chamou o operador ou alguém da equipe escreveu).
  if (data.modoAgente && data.pausado && (data.ativo || data.geral)) {
    const assumida = data.motivoPausa === "Operador assumiu a conversa";
    return (
      <div className="flex items-center gap-1">
        {/* Motivo longo não pode esticar a barra: mostra resumido e abre inteiro ao clicar. */}
        <Popover>
          <PopoverTrigger asChild>
            <button type="button"
              className="hidden min-w-0 max-w-[14rem] items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-left text-xs text-amber-900 hover:bg-amber-100 lg:inline-flex xl:max-w-[18rem] dark:bg-amber-950/30 dark:text-amber-200"
              title="Ver o motivo da pausa">
              <PauseCircle className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Robô pausado{data.motivoPausa ? `: ${data.motivoPausa}` : ""}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 space-y-2 text-xs">
            <p className="font-semibold">Robô pausado</p>
            {data.motivoPausa && <p className="whitespace-pre-wrap">{data.motivoPausa}</p>}
            {data.resumoPausa && <p className="whitespace-pre-wrap text-muted-foreground">{data.resumoPausa}</p>}
          </PopoverContent>
        </Popover>
        <Button size="sm" className="h-8 gap-1 bg-emerald-600 text-white hover:bg-emerald-700" disabled={isFetching}
          title="O robô segue a conversa a partir daqui (lê o que você escreveu). O cliente não percebe a troca."
          onClick={() => abrir("devolver")}>
          <Bot className="h-4 w-4" /> <span className="hidden sm:inline">Devolver ao robô</span>
        </Button>
        {data.motivoPausa && data.motivoPausa !== "Operador entrou na conversa" && !assumida && (
          <EnsinarRobo chatId={chatId} situacao={data.motivoPausa} compacto />
        )}
        {!assumida && (
          <Button size="sm" variant="outline" className="h-8 gap-1" disabled={isFetching}
            title="Você fica com a conversa; o robô continua pausado nela."
            onClick={async () => {
              try { await assumir({ data: { chatId } }); toast.success("Você está com a conversa. O robô fica pausado nela."); atualizar(); }
              catch (e: any) { toast.error(e?.message ?? "Falha."); }
            }}>
            <UserCheck className="h-4 w-4" /> <span className="hidden sm:inline">Eu sigo</span>
          </Button>
        )}
        {janela}
      </div>
    );
  }
  if (data.geral) return null;
  if (!data.permitido && !data.ativo) {
    // Desligado na configuração: mostra o botão apagado, explicando onde ligar.
    return (
      <Button variant="outline" size="sm" className="h-8 gap-1 opacity-50" disabled
        title="Para usar, a gestão liga 'Fase de testes: habilitar o robô por conversa' em Configurações › Robô de atendimento.">
        <Bot className="h-4 w-4" />
        <span className="hidden sm:inline">Habilitar robô</span>
      </Button>
    );
  }
  const alternar = async (modo?: "atendimento" | "agendamento") => {
    if (!data.ativo) { abrir("ligar", modo); return; }
    try {
      await definir({ data: { chatId, ativo: false } });
      toast.success("Robô desligado nesta conversa.");
      atualizar();
    } catch (e: any) { toast.error(e?.message ?? "Falha."); }
  };
  const agendando = data.ativo && data.modo === "agendamento";
  return (
    <div className="flex items-center gap-1">
    {!data.ativo && data.agendamentoAtivo && (
      <Button variant="outline" size="sm" className="h-8 gap-1" disabled={isFetching} onClick={() => alternar("agendamento")}
        title="Ligar o robô para agendar instalação, manutenção ou retirada nesta conversa">
        <CalendarClock className="h-4 w-4" />
        <span className="hidden sm:inline">Robô agendamento</span>
      </Button>
    )}
    <Button
      variant={data.ativo ? "default" : "outline"}
      size="sm"
      className={`h-8 gap-1 ${data.ativo ? "bg-emerald-600 text-white hover:bg-emerald-700" : ""}`}
      onClick={() => alternar("atendimento")}
      disabled={isFetching}
      title={data.ativo ? `Robô respondendo nesta conversa (teste).${data.orientacao ? ` Orientação: ${data.orientacao}.` : ""} Clique para desligar.` : "Ligar o robô só nesta conversa (fase de testes)"}
    >
      {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
      <span className="hidden sm:inline">{data.ativo ? (agendando ? "Robô agendando" : "Robô ligado") : "Habilitar robô"}</span>
    </Button>
    {janela}
    </div>
  );
}
