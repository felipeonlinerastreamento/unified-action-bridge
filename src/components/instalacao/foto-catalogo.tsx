// Foto do catálogo de instalação (migração 0178): miniatura por link assinado e campo de envio.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ImageIcon, ImagePlus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { erroFotoCatalogo } from "@/lib/instalacao";

const BUCKET = "instalacao";

/** Links assinados (1 h) das fotos, de uma vez para a lista toda. */
export function useFotosCatalogo(paths: (string | null | undefined)[]) {
  const lista = useMemo(() => Array.from(new Set(paths.filter((p): p is string => !!p))).sort(), [paths]);
  const q = useQuery({
    queryKey: ["instalacao-fotos", lista],
    enabled: lista.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const mapa: Record<string, string> = {};
      for (let i = 0; i < lista.length; i += 100) {
        const { data } = await supabase.storage.from(BUCKET).createSignedUrls(lista.slice(i, i + 100), 3600);
        for (const d of data ?? []) if (d.path && d.signedUrl) mapa[d.path] = d.signedUrl;
      }
      return mapa;
    },
  });
  return (path: string | null | undefined) => (path ? q.data?.[path] ?? null : null);
}

export function MiniaturaFoto({ url, tamanho = 40, titulo }: { url: string | null; tamanho?: number; titulo?: string }) {
  if (!url) {
    return (
      <div className="rounded border bg-muted/40 flex items-center justify-center text-muted-foreground" style={{ width: tamanho, height: tamanho }}>
        <ImageIcon className="h-4 w-4" />
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()} title={titulo ?? "Abrir foto"}>
      <img src={url} alt={titulo ?? "Foto do catálogo"} loading="lazy" className="rounded border object-cover" style={{ width: tamanho, height: tamanho }} />
    </a>
  );
}

/**
 * Campo da foto no formulário: mostra a foto atual (ou a escolhida) e deixa trocar ou tirar.
 * O envio acontece ao salvar o catálogo.
 */
export function CampoFotoCatalogo({ urlAtual, arquivo, remover, onArquivo, onRemover }: {
  urlAtual: string | null;
  arquivo: File | null;
  remover: boolean;
  onArquivo: (f: File | null) => void;
  onRemover: (v: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    if (!arquivo) { setPrevia(null); return; }
    const u = URL.createObjectURL(arquivo);
    setPrevia(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  const mostrar = previa ?? (remover ? null : urlAtual);
  return (
    <div className="flex items-center gap-3">
      <MiniaturaFoto url={mostrar} tamanho={64} />
      <input ref={input} type="file" accept="image/*" className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          if (input.current) input.current.value = "";
          if (!f) return;
          const msg = erroFotoCatalogo(f);
          setErro(msg);
          if (!msg) { onArquivo(f); onRemover(false); }
        }} />
      <div className="space-y-1">
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
            <ImagePlus className="h-4 w-4 mr-1" /> {mostrar ? "Trocar foto" : "Enviar foto"}
          </Button>
          {mostrar && (
            <Button type="button" size="sm" variant="ghost" onClick={() => { onArquivo(null); if (urlAtual) onRemover(true); }}>
              <X className="h-4 w-4 mr-1" /> Tirar
            </Button>
          )}
        </div>
        {erro ? <p className="text-xs text-destructive">{erro}</p> : arquivo ? <p className="text-xs text-muted-foreground">A foto vai junto quando você salvar.</p> : null}
      </div>
    </div>
  );
}
