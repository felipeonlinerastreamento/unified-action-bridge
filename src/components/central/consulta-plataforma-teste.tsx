import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw, Satellite } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { consultarTesteEquipamento } from "@/lib/rastreio.functions";
import { VEREDITO_LABEL, type Veredito } from "@/lib/rastreio";

type Resultado = Awaited<ReturnType<typeof consultarTesteEquipamento>>;

const COR: Record<string, string> = {
  comunicando: "bg-emerald-600",
  atrasado: "bg-amber-500",
  sem_comunicacao: "bg-red-600",
  nunca_comunicou: "bg-red-600",
  nao_encontrado: "bg-slate-500",
};

/**
 * Teste do técnico feito pela equipe (finalização da Central): roda o mesmo teste do robô
 * (Systemsat/YUV/Movias pelo cadastro do equipamento, ignição, CAN esperada e câmera) sozinho ao abrir,
 * quando já há placa, e de novo pelo botão. O texto vai para as notas do chamado e a consulta fica
 * registrada para Relatórios › Rastreamento › Testes do técnico.
 */
export function ConsultaPlataformaTeste({ placaInicial, tecnico, ticketId, chatId, onTexto }: {
  placaInicial: string;
  tecnico?: string | null;
  ticketId?: string | null;
  chatId?: string | null;
  onTexto: (texto: string | null) => void;
}) {
  const consultar = useServerFn(consultarTesteEquipamento);
  const [placa, setPlaca] = useState(placaInicial);
  const [equipamento, setEquipamento] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [res, setRes] = useState<Resultado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const automatica = useRef<string | null>(null);

  const rodar = async (p: string, eq: string) => {
    if (p.trim().length < 5 && eq.trim().length < 4) return;
    setCarregando(true);
    setErro(null);
    try {
      const r = await consultar({ data: { placa: p.trim() || null, equipamento: eq.trim() || null, tecnico: tecnico ?? null, ticketId: ticketId ?? null, chatId: chatId ?? null } });
      setRes(r);
      onTexto(`Teste na plataforma:\n${r.texto}`);
    } catch (e: any) {
      setRes(null);
      setErro(e?.message ?? "Falha na consulta.");
      onTexto(null);
    } finally {
      setCarregando(false);
    }
  };

  // Consulta sozinha quando a placa chega (do protocolo ou do chamado), uma vez por placa.
  useEffect(() => {
    const p = placaInicial.trim();
    if (!p || automatica.current === p) return;
    automatica.current = p;
    setPlaca(p);
    void rodar(p, "");
  }, [placaInicial]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
      <Label className="flex items-center gap-1 text-sm font-medium"><Satellite className="h-4 w-4" /> Teste na plataforma</Label>
      <div className="flex gap-2">
        <Input value={placa} onChange={(e) => setPlaca(e.target.value)} placeholder="Placa" className="h-8 text-xs" />
        <Input value={equipamento} onChange={(e) => setEquipamento(e.target.value)} placeholder="ID do equipamento (opcional)" className="h-8 text-xs" />
        <Button type="button" size="sm" variant="outline" className="h-8 shrink-0" onClick={() => rodar(placa, equipamento)} disabled={carregando || (placa.trim().length < 5 && equipamento.trim().length < 4)}>
          {carregando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          <span className="ml-1">{res ? "Testar de novo" : "Testar"}</span>
        </Button>
      </div>
      {erro && <p className="text-xs text-destructive">{erro}</p>}
      {res && (
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={COR[res.veredito] ?? "bg-slate-500"}>{VEREDITO_LABEL[res.veredito as Veredito] ?? res.veredito}</Badge>
            {res.plataforma && <span className="text-muted-foreground">{res.plataforma}</span>}
          </div>
          <p className="whitespace-pre-wrap">{res.texto}</p>
          {res.faltaAcesso.length > 0 && <p className="text-amber-700">Falta em Configurações › Integrações: {res.faltaAcesso.join(", ")}.</p>}
          <p className="text-muted-foreground">O resultado entra nas notas do chamado.</p>
        </div>
      )}
    </div>
  );
}
