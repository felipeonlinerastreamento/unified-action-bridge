// Botão "Tentar recuperar" de uma placa sem comunicação (Reconnect e manutenção): manda o reinício padrão do modelo
// por SMS, mostra a espera e o resultado e deixa confirmar que voltou a comunicar. Regras em src/lib/recuperacao.ts.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2, RotateCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { acessoRecuperacao, confirmarVoltouRecuperacao, situacaoRecuperacoes, tentarRecuperarPlaca } from "@/lib/recuperacao.functions";
import { chavePlacaRecuperacao, emAndamento, ROTULO_TENTATIVA, type SituacaoTentativa } from "@/lib/recuperacao";
import type { SituacaoDaPlaca } from "@/lib/recuperacao.server";

const COR: Record<SituacaoTentativa, string> = {
  enviando: "bg-blue-500/15 text-blue-700 border-blue-500/40",
  aguardando: "bg-amber-500/15 text-amber-700 border-amber-500/40",
  voltou: "bg-green-500/15 text-green-700 border-green-500/40",
  sem_retorno: "bg-red-500/15 text-red-700 border-red-500/40",
  falha: "bg-slate-500/15 text-slate-700 border-slate-500/40",
};

export function useAcessoRecuperacao() {
  const acesso = useServerFn(acessoRecuperacao);
  return useQuery({ queryKey: ["recuperacao-acesso"], staleTime: 10 * 60_000, queryFn: () => acesso() });
}

/** Última tentativa de cada placa; atualiza sozinho enquanto alguma está em andamento. */
export function useSituacaoRecuperacoes(placas: string[]) {
  const buscar = useServerFn(situacaoRecuperacoes);
  const chaves = [...new Set(placas.map(chavePlacaRecuperacao).filter((p) => p.length >= 5))].sort();
  return useQuery({
    queryKey: ["recuperacao-situacao", chaves.join(",")],
    enabled: chaves.length > 0,
    queryFn: async () => {
      const out: Record<string, SituacaoDaPlaca> = {};
      for (let i = 0; i < chaves.length; i += 500) Object.assign(out, await buscar({ data: { placas: chaves.slice(i, i + 500) } }));
      return out;
    },
    refetchInterval: (q) => (Object.values(q.state.data ?? {}).some((s: any) => emAndamento(s.situacao)) ? 30_000 : false),
  });
}

export function RecuperarPlaca({ placa, situacao, pode, compacto }: { placa: string; situacao?: SituacaoDaPlaca; pode: boolean; compacto?: boolean }) {
  const qc = useQueryClient();
  const tentar = useServerFn(tentarRecuperarPlaca);
  const voltou = useServerFn(confirmarVoltouRecuperacao);
  const [ocupado, setOcupado] = useState(false);
  const atualizar = () => qc.invalidateQueries({ queryKey: ["recuperacao-situacao"] });

  const enviar = async () => {
    if (!confirm(`Mandar o comando de reinício por SMS ao rastreador da placa ${placa}? Usa o saldo de SMS.`)) return;
    setOcupado(true);
    try {
      const r = await tentar({ data: { placa } });
      if (r.modoTeste) toast.info(`Modo teste: o SMS para ${r.equipamento} não saiu (prévia registrada).`);
      else if (r.enviado) toast.success(`Reinício enviado ao ${r.modelo ?? "rastreador"} (${r.comando}). Confira em alguns minutos.`);
      else toast.error(r.erro ?? "O SMS não saiu. Veja o motivo no Configurador › Status.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
      atualizar();
    }
  };

  const confirmarVolta = async () => {
    if (!situacao) return;
    setOcupado(true);
    try {
      await voltou({ data: { id: situacao.id } });
      toast.success(`${placa}: marcada como voltou a comunicar.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(false);
      atualizar();
    }
  };

  const s = situacao?.situacao;
  const andamento = s ? emAndamento(s) : false;
  const titulo = situacao ? `${situacao.texto}${situacao.resposta ? ` · resposta: ${situacao.resposta}` : ""}` : "Manda o reinício padrão do modelo por SMS";
  return (
    <span className="inline-flex items-center gap-1">
      {situacao && s && (
        <Badge variant="outline" className={`${COR[s]} text-[10px] whitespace-nowrap`} title={titulo}>
          {ROTULO_TENTATIVA[s]}{andamento && situacao.minutosRestantes > 0 ? ` · ${situacao.minutosRestantes} min` : ""}
        </Badge>
      )}
      {pode && situacao && (s === "aguardando" || s === "sem_retorno") && (
        <Button size="icon" variant="ghost" className="h-7 w-7" title="Voltou a comunicar (conferi na plataforma)" disabled={ocupado} onClick={confirmarVolta}>
          <CheckCircle2 className="h-4 w-4 text-green-600" />
        </Button>
      )}
      {pode && !andamento && s !== "voltou" && (
        compacto
          ? <Button size="icon" variant="ghost" className="h-7 w-7" title="Tentar recuperar (reinício por SMS)" disabled={ocupado} onClick={enviar}>
              {ocupado ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCw className="h-4 w-4" />}
            </Button>
          : <Button size="sm" variant="outline" disabled={ocupado} onClick={enviar}>
              {ocupado ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <RotateCw className="h-4 w-4 mr-1" />}Tentar recuperar
            </Button>
      )}
    </span>
  );
}
