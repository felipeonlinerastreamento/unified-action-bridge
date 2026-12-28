import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { definirTesteInstalacaoFn, testeInstalacaoDaConversaFn } from "@/lib/teste-instalacao.functions";

/**
 * "Teste de instalação" no topo da conversa (canal da Online): liga/desliga o teste automático nesta conversa.
 * Desligado por padrão; com ele ligado, placa + ID com "iniciar teste" ou "ignição ligada" disparam o teste,
 * e o aviso de retirada (placa + ID) vira chamado para o Administrativo e finaliza a conversa (retirada-robo).
 */
export function BotaoTesteInstalacao({ chatId }: { chatId: string }) {
  const qc = useQueryClient();
  const ler = useServerFn(testeInstalacaoDaConversaFn);
  const definir = useServerFn(definirTesteInstalacaoFn);
  const [enviando, setEnviando] = useState(false);
  const { data } = useQuery({
    queryKey: ["teste-instalacao-conversa", chatId],
    enabled: !!chatId,
    staleTime: 15_000,
    retry: false,
    queryFn: () => ler({ data: { chatId } }),
  });
  if (!data?.disponivel) return null;
  const alternar = async () => {
    setEnviando(true);
    try {
      await definir({ data: { chatId, ativo: !data.ativo } });
      toast.success(data.ativo
        ? "Teste de instalação desligado nesta conversa."
        : "Teste de instalação ligado: quando o técnico mandar placa e ID com \"iniciar teste\" ou \"ignição ligada\", o robô confere a plataforma e responde. Retirada com placa e ID: ele registra no protocolo da placa e finaliza a conversa.");
      qc.invalidateQueries({ queryKey: ["teste-instalacao-conversa", chatId] });
    } catch (e: any) {
      toast.error(e?.message ?? "Falha.");
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Button
      size="sm"
      variant={data.ativo ? "default" : "outline"}
      className="gap-1 h-8"
      onClick={alternar}
      disabled={enviando}
      title={data.ativo ? "Desligar o robô do técnico (teste de instalação e retirada) nesta conversa" : "Ligar o robô do técnico (teste de instalação e retirada) nesta conversa"}
    >
      {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wrench className="h-4 w-4" />}
      <span className="hidden @4xl:inline group-data-[aberto=true]/barra:inline">{data.ativo ? "Teste ligado" : "Teste de instalação"}</span>
    </Button>
  );
}
