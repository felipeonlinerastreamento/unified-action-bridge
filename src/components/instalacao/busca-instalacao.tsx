// Busca das abas de Instalação: filtra pelo texto e, quando não há o modelo exato, mostra os mais próximos.
import { Lightbulb, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { Sugestao } from "@/lib/instalacao";
import { MiniaturaFoto } from "./foto-catalogo";

export function CampoBusca({ valor, onChange, placeholder }: { valor: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative max-w-md">
      <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input className="pl-8 pr-8" value={valor} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
      {valor && (
        <Button size="icon" variant="ghost" className="absolute right-0.5 top-0.5 h-8 w-8" title="Limpar busca" onClick={() => onChange("")}>
          <X className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

export function SugestoesProximas<T>({ consulta, sugestoes, rotulo, detalhe, onAbrir, nome, foto }: {
  consulta: string;
  sugestoes: Sugestao<T>[];
  rotulo: (t: T) => string;
  detalhe?: (t: T) => string;
  onAbrir: (t: T) => void;
  nome: string;
  /** Link da foto do item, quando houver (catálogos). */
  foto?: (t: T) => string | null;
}) {
  if (!consulta.trim()) return null;
  return (
    <div className="rounded-md border border-amber-200 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-2">
      <p className="text-sm flex items-center gap-1.5">
        <Lightbulb className="h-4 w-4 text-amber-600" />
        {sugestoes.length
          ? <>Não tem {nome} de <strong>{consulta.trim()}</strong>. Os mais próximos:</>
          : <>Não tem {nome} de <strong>{consulta.trim()}</strong>, nem nada parecido.</>}
      </p>
      {sugestoes.length > 0 && (
        <ul className="space-y-1">
          {sugestoes.map((s, i) => (
            <li key={i}>
              <button type="button" onClick={() => onAbrir(s.item)}
                className="w-full text-left rounded border bg-background px-2 py-1.5 text-sm hover:bg-muted flex items-center justify-between gap-2">
                {foto && <MiniaturaFoto url={foto(s.item)} tamanho={36} />}
                <span className="truncate flex-1"><span className="font-medium">{rotulo(s.item)}</span>{detalhe ? <span className="text-muted-foreground"> · {detalhe(s.item)}</span> : null}</span>
                <span className="text-xs text-muted-foreground whitespace-nowrap">{s.motivo}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
