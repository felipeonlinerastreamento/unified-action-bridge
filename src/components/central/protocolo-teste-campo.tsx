import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2 } from "lucide-react";
import { protocoloExato } from "@/lib/technical-service-cycle";
import { motivoProtocoloForaDaBusca, searchTechProtocols } from "@/lib/technical-terms.functions";
import { techStageLabel } from "@/lib/technical-service-cycle";

export type ProtocoloTeste = { id: string; protocol_number: string | number; plate?: string | null };
export type ResultadoTeste = "parcial" | "concluido" | "";

/**
 * Teste de equipamento finalizado na conversa com o técnico: protocolo de abertura (serviço técnico) e resultado.
 * O setor seguinte (Administrativo) finaliza sem pedir o protocolo de novo.
 */
export function ProtocoloTesteCampo({ protocolo, resultado, onChange, isAdmin = false, semProtocolo = false, motivoSemProtocolo = "", onSemProtocolo }: {
  protocolo: ProtocoloTeste | null;
  resultado: ResultadoTeste;
  onChange: (p: ProtocoloTeste | null, r: ResultadoTeste) => void;
  /** Só admin pode finalizar sem protocolo, com observação obrigatória. */
  isAdmin?: boolean;
  semProtocolo?: boolean;
  motivoSemProtocolo?: string;
  onSemProtocolo?: (sem: boolean, motivo: string) => void;
}) {
  const [q, setQ] = useState("");
  const buscar = useServerFn(searchTechProtocols);
  const { data: lista = [], isFetching, error } = useQuery({
    queryKey: ["tech-protocol-search", q],
    enabled: !protocolo && q.trim().length >= 2,
    queryFn: () => buscar({ data: { q } }),
  });
  const numero = /^#?\s*\d+$/.test(q.trim()) ? Number(q.replace(/\D/g, "")) : null;
  const explicar = useServerFn(motivoProtocoloForaDaBusca);
  const { data: fora } = useQuery({
    queryKey: ["tech-protocol-motivo", numero],
    enabled: !protocolo && !isFetching && !error && numero != null && numero > 0 && (lista as any[]).length === 0,
    queryFn: () => explicar({ data: { numero: numero! } }),
  });
  // Digitou o número exato do protocolo: já seleciona (antes era preciso clicar na lista e,
  // sem o clique, o Continuar dizia "Informe o protocolo" mesmo com ele aparecendo).
  useEffect(() => {
    if (protocolo) return;
    const r = protocoloExato(q, lista as any[]);
    if (r) onChange({ id: r.id, protocol_number: r.protocol_number, plate: r.plate }, resultado);
  }, [lista, q, protocolo]); // eslint-disable-line react-hooks/exhaustive-deps
  const opcaoAdmin = isAdmin && onSemProtocolo ? (
    <label className="flex items-start gap-2 rounded-md border border-dashed border-amber-500/50 bg-amber-500/5 p-2 text-xs cursor-pointer">
      <Checkbox
        checked={semProtocolo}
        onCheckedChange={(v) => { onSemProtocolo(v === true, motivoSemProtocolo); if (v === true) onChange(null, ""); }}
        className="mt-0.5"
      />
      <span>
        <span className="font-medium">Finalizar sem número de protocolo (somente admin)</span>
        <span className="block text-muted-foreground">O teste segue para o Administrativo como A resolver. A observação é obrigatória.</span>
      </span>
    </label>
  ) : null;
  if (semProtocolo && isAdmin && onSemProtocolo) {
    return (
      <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3">
        {opcaoAdmin}
        <Label className="text-xs">Observação (por que sem protocolo) *</Label>
        <Textarea
          rows={2}
          value={motivoSemProtocolo}
          onChange={(e) => onSemProtocolo(true, e.target.value)}
          placeholder="Ex.: teste avulso sem serviço técnico aberto"
        />
      </div>
    );
  }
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
          {!error && lista.length === 0 && <p className="px-2 py-1 text-muted-foreground">{isFetching ? "Buscando…" : fora?.motivo ?? "Nenhum protocolo de serviço técnico aberto encontrado."}</p>}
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
      {opcaoAdmin}
    </div>
  );
}
