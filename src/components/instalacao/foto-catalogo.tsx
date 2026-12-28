// Foto do catálogo de instalação: enviada aqui (migração 0178) ou escolhida no Google Drive (migração 0187).
// Miniatura por link assinado, campo de envio e janela para escolher a foto no Drive.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { HardDrive, ImageIcon, ImagePlus, X } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { linksFotosDrive } from "@/lib/instalacao.functions";
import { NavegadorDrive } from "./navegador-drive";
import { erroFotoCatalogo } from "@/lib/instalacao";

const BUCKET = "instalacao";

/** Links assinados das fotos, de uma vez para a lista toda: as enviadas (1 h) e as do Drive (6 h, pelo Gestão). */
export function useFotosCatalogo(catalogos: { foto_path?: string | null; foto_drive_id?: string | null }[]) {
  const paths = useMemo(() => Array.from(new Set(catalogos.map((c) => c.foto_path).filter((p): p is string => !!p))).sort(), [catalogos]);
  const driveIds = useMemo(() => Array.from(new Set(catalogos.filter((c) => !c.foto_path).map((c) => c.foto_drive_id).filter((p): p is string => !!p))).sort(), [catalogos]);
  const q = useQuery({
    queryKey: ["instalacao-fotos", paths],
    enabled: paths.length > 0,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const mapa: Record<string, string> = {};
      for (let i = 0; i < paths.length; i += 100) {
        const { data } = await supabase.storage.from(BUCKET).createSignedUrls(paths.slice(i, i + 100), 3600);
        for (const d of data ?? []) if (d.path && d.signedUrl) mapa[d.path] = d.signedUrl;
      }
      return mapa;
    },
  });
  const assinar = useServerFn(linksFotosDrive);
  const qd = useQuery({
    queryKey: ["instalacao-fotos-drive", driveIds],
    enabled: driveIds.length > 0,
    staleTime: 5 * 3600_000,
    queryFn: () => assinar({ data: { ids: driveIds } }),
  });
  return (c: { foto_path?: string | null; foto_drive_id?: string | null } | null | undefined) => {
    if (!c) return null;
    if (c.foto_path) return q.data?.[c.foto_path] ?? null;
    if (c.foto_drive_id) return (qd.data as Record<string, string> | undefined)?.[c.foto_drive_id] ?? null;
    return null;
  };
}

export type FotoDriveEscolhida = { id: string; nome: string; url: string };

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
 * Campo da foto no formulário: mostra a foto atual (ou a escolhida) e deixa enviar da galeria, escolher no Drive
 * (sem duplicar o arquivo) ou tirar. A gravação acontece ao salvar o catálogo.
 */
export function CampoFotoCatalogo({ catalogoId, urlAtual, arquivo, drive, remover, onArquivo, onDrive, onRemover }: {
  catalogoId: string | null;
  urlAtual: string | null;
  arquivo: File | null;
  drive: FotoDriveEscolhida | null;
  remover: boolean;
  onArquivo: (f: File | null) => void;
  onDrive: (d: FotoDriveEscolhida | null) => void;
  onRemover: (v: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [previa, setPrevia] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhendo, setEscolhendo] = useState(false);
  useEffect(() => {
    if (!arquivo) { setPrevia(null); return; }
    const u = URL.createObjectURL(arquivo);
    setPrevia(u);
    return () => URL.revokeObjectURL(u);
  }, [arquivo]);
  const mostrar = previa ?? drive?.url ?? (remover ? null : urlAtual);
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
          if (!msg) { onArquivo(f); onDrive(null); onRemover(false); }
        }} />
      <div className="space-y-1">
        <div className="flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => input.current?.click()}>
            <ImagePlus className="h-4 w-4 mr-1" /> {mostrar ? "Trocar foto" : "Enviar foto"}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setEscolhendo(true)}>
            <HardDrive className="h-4 w-4 mr-1" /> Escolher do Drive
          </Button>
          {mostrar && (
            <Button type="button" size="sm" variant="ghost" onClick={() => { onArquivo(null); onDrive(null); if (urlAtual) onRemover(true); }}>
              <X className="h-4 w-4 mr-1" /> Tirar
            </Button>
          )}
        </div>
        {erro ? <p className="text-xs text-destructive">{erro}</p>
          : arquivo ? <p className="text-xs text-muted-foreground">A foto vai junto quando você salvar.</p>
          : drive ? <p className="text-xs text-muted-foreground">Foto do Drive: {drive.nome}. Fica ligada ao arquivo do Drive, sem cópia, quando você salvar.</p>
          : null}
      </div>
      <NavegadorDrive aberto={escolhendo} catalogoId={catalogoId} tipo="foto" onFechar={() => setEscolhendo(false)}
        onEscolher={(d) => { setErro(null); onArquivo(null); onDrive({ id: d.id, nome: d.nome, url: d.url }); onRemover(false); setEscolhendo(false); }} />
    </div>
  );
}
