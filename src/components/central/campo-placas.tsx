// Campo de placas da finalização: várias placas e a opção "Abrir vários chamados" (um por placa).
import { useState } from "react";
import { X, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { adicionarPlacas, normalizarPlaca, placaValida, removerPlaca } from "@/lib/placas-chamado";

interface Props {
  placas: string[];
  onChange: (placas: string[]) => void;
  variosChamados: boolean;
  onVariosChamados: (v: boolean) => void;
  detectadas?: string[];
  /** Esconde a opção de vários chamados (ex.: vinculando a um protocolo já aberto). */
  semVariosChamados?: boolean;
}

export function CampoPlacas({ placas, onChange, variosChamados, onVariosChamados, detectadas = [], semVariosChamados }: Props) {
  const [texto, setTexto] = useState("");
  const adicionar = (t: string) => {
    if (!t.trim()) return;
    onChange(adicionarPlacas(placas, t));
    setTexto("");
  };
  const sugestoes = detectadas.map(normalizarPlaca).filter((p) => p && !placas.includes(p));

  return (
    <div className="space-y-2">
      {placas.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {placas.map((p, i) => (
            <Badge
              key={p}
              variant={placaValida(p) ? "secondary" : "destructive"}
              className="gap-1 font-mono text-xs"
              title={placaValida(p) ? (i === 0 ? "Placa principal" : undefined) : "Formato diferente de AAA1111 / AAA1A11"}
            >
              {p}
              {i === 0 && placas.length > 1 && <span className="font-sans text-[10px] opacity-70">principal</span>}
              <button
                type="button"
                className="ml-0.5 rounded hover:bg-black/10"
                onClick={() => onChange(removerPlaca(placas, p))}
                aria-label={`Remover placa ${p}`}
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <Input
          placeholder={placas.length ? "Adicionar outra placa" : "Ex: ABC1D23 (pode colar várias)"}
          value={texto}
          onChange={(e) => {
            const v = e.target.value.toUpperCase();
            // Vírgula, ponto e vírgula ou quebra de linha: já vira placa.
            if (/[,;\n]/.test(v)) adicionar(v);
            else setTexto(v);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              adicionar(texto);
            }
          }}
          onBlur={() => adicionar(texto)}
          onPaste={(e) => {
            const colado = e.clipboardData.getData("text");
            if (/[\s,;]/.test(colado.trim())) {
              e.preventDefault();
              adicionar(colado);
            }
          }}
          className="h-9"
        />
        <Button type="button" variant="outline" size="sm" className="h-9" onClick={() => adicionar(texto)} disabled={!texto.trim()}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Placa
        </Button>
      </div>
      {sugestoes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          <span className="text-[10px] text-muted-foreground">Na conversa:</span>
          {sugestoes.map((p) => (
            <Badge key={p} variant="outline" className="cursor-pointer font-mono text-[10px]" onClick={() => adicionar(p)}>
              + {p}
            </Badge>
          ))}
        </div>
      )}
      {placas.length > 1 && !semVariosChamados && (
        <label className="flex cursor-pointer items-start gap-2 rounded-md border p-2">
          <Checkbox className="mt-0.5" checked={variosChamados} onCheckedChange={(v) => onVariosChamados(v === true)} />
          <span className="space-y-0.5">
            <span className="block text-xs font-medium">Abrir vários chamados</span>
            <span className="block text-[11px] text-muted-foreground">
              {variosChamados
                ? `Abre ${placas.length} chamados (um por placa), com os mesmos dados, e uma pendência no GSystem para cada um.`
                : `Um chamado só: a placa principal vai no campo Placa e todas as ${placas.length} placas vão na observação.`}
            </span>
          </span>
        </label>
      )}
    </div>
  );
}
