import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { CheckCircle2 } from "lucide-react";
import { protocoloExato } from "@/lib/technical-service-cycle";
import { searchTechProtocols } from "@/lib/technical-terms.functions";
import { techStageLabel } from "@/lib/technical-service-cycle";

export type ProtocoloTeste = { id: string; protocol_number: string | number; plate?: string | null };
export type ResultadoTeste = "parcial" | "concluido" | "";

/**
 * Teste de equipamento finalizado na conversa com o técnico: protocolo de abertura (serviço técnico) e resultado.
 * O setor seguinte (Administrativo) finaliza sem pedir o protocolo de novo.
 */
export function ProtocoloTesteCampo({ protocolo, resultado, onChange }: {
  protocolo: ProtocoloTeste | null;
  resultado: ResultadoTeste;
  onChange: (p: ProtocoloTeste | null, r: ResultadoTeste) => void;
}) {
  const [q, setQ] = useState("");
  const buscar = useServerFn(searchTechProtocols);
  const { data: lista = [], isFetching, error } = useQuery({
    queryKey: ["tech-protocol-search", q],
    enabled: !protocolo && q.trim().length >= 2,
    queryFn: () => buscar({ data: { q } }),
  });
  // Digitou o número exato do protocolo: já seleciona (antes era preciso clicar na lista e,
  // sem o clique, o Continuar dizia "Informe o protocolo" mesmo com ele aparecendo).
  useEffect(() => {
    if (protocolo) return;
    const r = protocoloExato(q, lista as any[]);
    if (r) onChange({ id: r.id, protocol_number: r.protocol_number, plate: r.plate }, resultado);
  }, [lista, q, protocolo]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
      <Label className="text-sm font-medium">Protocolo de abertura do serviço *</Label>
      <Input
        value={protocolo ? `#${protocolo.protocol_number}${protocolo.plate ? ` · ${protocolo.plate}` : ""}` : q}
        onChange={(e) => { onChange(null, resultado); setQ(e.target.value); }}
        placeholder="Número do protocolo, placa ou cliente"
        className="h-8 text-xs"
      />
      {protocolo && (
        <p className="flex items-center gap-1 text-xs text-primary">
          <CheckCircle2 className="h-3.5 w-3.5" /> Protocolo #{protocolo.protocol_number} selecionado.
          <button type="button" className="ml-1 underline text-muted-foreground" onClick={() => { setQ(""); onChange(null, resultado); }}>Trocar</button>
        </p>
      )}
      {!protocolo && q.trim().length >= 2 && lista.length > 0 && (
        <p className="text-xs text-muted-foreground">Clique no protocolo para selecionar.</p>
      )}
      {!protocolo && q.trim().length >= 2 && (
        <div className="max-h-40 overflow-auto rounded border bg-background text-xs">
          {error && <p className="px-2 py-1 text-destructive">Erro na busca: {(error as Error).message}</p>}
          {!error && lista.length === 0 && <p className="px-2 py-1 text-muted-foreground">{isFetching ? "Buscando…" : "Nenhum protocolo de serviço técnico aberto encontrado."}</p>}
          {lista.map((r: any) => (
            <button key={r.id} type="button" className="block w-full px-2 py-1 text-left hover:bg-muted"
              onClick={() => onChange({ id: r.id, protocol_number: r.protocol_number, plate: r.plate }, resultado)}>
              #{r.protocol_number} · {r.plate ?? "-"} · {r.companies?.name ?? r.contact_name ?? ""} · {techStageLabel(r.tech_stage)}
            </button>
          ))}
        </div>
      )}
      <Label className="text-xs">Resultado do teste *</Label>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant={resultado === "parcial" ? "default" : "outline"} onClick={() => onChange(protocolo, "parcial")}>Teste parcial</Button>
        <Button type="button" size="sm" variant={resultado === "concluido" ? "default" : "outline"} onClick={() => onChange(protocolo, "concluido")}>Serviço concluído</Button>
      </div>
      <p className="text-xs text-muted-foreground">"Serviço concluído" finaliza o protocolo de abertura. O Administrativo finaliza este teste sem precisar do protocolo.</p>
    </div>
  );
}
