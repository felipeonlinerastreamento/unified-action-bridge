import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, MapPin, RefreshCw, Satellite } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { consultarTesteEquipamento } from "@/lib/rastreio.functions";
import { dataHoraBR, linkMapa, textoAtraso, NOME_PLATAFORMA, VEREDITO_LABEL, type Veredito } from "@/lib/rastreio";

type Resultado = Awaited<ReturnType<typeof consultarTesteEquipamento>>;

const COR: Record<Veredito, string> = {
  comunicando: "bg-emerald-600",
  atrasado: "bg-amber-500",
  sem_comunicacao: "bg-red-600",
  nunca_comunicou: "bg-red-600",
  nao_encontrado: "bg-slate-500",
};

/**
 * Teste do técnico feito pela equipe (finalização da Central): consulta a placa ou o IMEI na Systemsat e na
 * YUV sozinho ao abrir (quando já há placa) e de novo pelo botão. O texto do resultado vai para as notas do
 * chamado e cada consulta fica registrada para o relatório de testes.
 */
export function ConsultaPlataformaTeste({ placaInicial, tecnico, ticketId, chatId, onTexto }: {
  placaInicial: string;
  tecnico?: string | null;
  ticketId?: string | null;
  chatId?: string | null;
  onTexto: (texto: string | null) => void;
}) {
  const consultar = useServerFn(consultarTesteEquipamento);
  const [consulta, setConsulta] = useState(placaInicial);
  const [carregando, setCarregando] = useState(false);
  const [res, setRes] = useState<Resultado | null>(null);
  const automatica = useRef<string | null>(null);

  const rodar = async (q: string) => {
    const valor = q.trim();
    if (valor.length < 3) return;
    setCarregando(true);
    try {
      const r = await consultar({ data: { consulta: valor, tecnico: tecnico ?? null, ticketId: ticketId ?? null, chatId: chatId ?? null } });
      setRes(r);
      onTexto(r.ok ? r.texto : null);
    } catch (e: any) {
      setRes({ ok: false, erro: e?.message ?? "Falha na consulta." } as Resultado);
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
    setConsulta(p);
    void rodar(p);
  }, [placaInicial]); // eslint-disable-line react-hooks/exhaustive-deps

  const pos = res?.ok ? res.posicao : null;
  const mapa = pos ? linkMapa(pos) : null;
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
      <Label className="flex items-center gap-1 text-sm font-medium"><Satellite className="h-4 w-4" /> Teste na plataforma (Systemsat / YUV)</Label>
      <div className="flex gap-2">
        <Input
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void rodar(consulta); } }}
          placeholder="Placa ou IMEI do equipamento"
          className="h-8 text-xs"
        />
        <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => rodar(consulta)} disabled={carregando || consulta.trim().length < 3}>
          {carregando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          <span className="ml-1">{res ? "Consultar de novo" : "Consultar"}</span>
        </Button>
      </div>
      {res && !res.ok && <p className="text-xs text-destructive">{res.erro}</p>}
      {res?.ok && (
        <div className="space-y-1 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={COR[res.veredito as Veredito]}>{VEREDITO_LABEL[res.veredito as Veredito]}</Badge>
            {pos && <span className="text-muted-foreground">{NOME_PLATAFORMA[pos.plataforma]} · {pos.placa || pos.identificador}{pos.equipamento ? ` · equip. ${pos.equipamento}` : ""}</span>}
          </div>
          {pos && (
            <p>
              Última comunicação <b>{textoAtraso(res.minutos)}</b> ({dataHoraBR(pos.ultimaComunicacao)})
              {pos.ignicao !== null && <> · ignição <b>{pos.ignicao ? "ligada" : "desligada"}</b></>}
              {pos.tensao && <> · tensão/bateria <b>{pos.tensao}</b></>}
            </p>
          )}
          {pos?.endereco && <p className="text-muted-foreground">{pos.endereco}</p>}
          {mapa && <a href={mapa} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline"><MapPin className="h-3 w-3" /> Ver no mapa</a>}
          {res.outras > 1 && <p className="text-muted-foreground">{res.outras} equipamentos encontrados para essa placa; mostrando o que comunicou por último.</p>}
          {res.avisos.map((a) => <p key={a} className="text-amber-700">{a}</p>)}
          <p className="text-muted-foreground">O resultado entra nas notas do chamado.</p>
        </div>
      )}
    </div>
  );
}
