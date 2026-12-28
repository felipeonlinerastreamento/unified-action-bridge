// Navegador da pasta Catalogo do Google Drive (Aplicações › Catálogo): entra e volta nas pastas, ou busca pelo
// nome, e escolhe uma foto (campo Foto) ou uma foto, vídeo ou PDF (Arquivos e fotos), sem fazer cópia.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronRight, FileText, Folder, Loader2, PlayCircle, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { navegarDriveCatalogo } from "@/lib/instalacao.functions";
import { tamanhoTexto } from "@/lib/instalacao";

export type ArquivoDriveEscolhido = { id: string; nome: string; tipo: string; url: string };

export function NavegadorDrive({ aberto, catalogoId, tipo, onFechar, onEscolher }: {
  aberto: boolean;
  catalogoId: string | null;
  tipo: "foto" | "midia";
  onFechar: () => void;
  onEscolher: (a: ArquivoDriveEscolhido) => void;
}) {
  const [pasta, setPasta] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [termo, setTermo] = useState("");
  const navegar = useServerFn(navegarDriveCatalogo);
  useEffect(() => { if (!aberto) { setPasta(null); setTexto(""); setTermo(""); } }, [aberto]);
  const q = useQuery({
    queryKey: ["instalacao-navegar-drive", tipo, catalogoId, pasta, termo],
    enabled: aberto,
    staleTime: 60_000,
    queryFn: () => navegar({ data: { catalogoId, pastaId: pasta, termo: termo || undefined, tipo } }),
  });
  const r = q.data;
  const pastas = (r?.itens ?? []).filter((i) => i.pasta);
  const arquivos = (r?.itens ?? []).filter((i) => !i.pasta);
  const entrar = (id: string) => { setTermo(""); setTexto(""); setPasta(id); };
  return (
    <Dialog open={aberto} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{tipo === "foto" ? "Escolher foto do Google Drive" : "Vincular arquivo do Google Drive"}</DialogTitle>
          <DialogDescription>
            Abra as pastas e toque no arquivo. Ele fica ligado ao Drive, sem fazer cópia{tipo === "midia" ? ", e abre também no app do técnico" : ""}.
          </DialogDescription>
        </DialogHeader>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setTermo(texto.trim()); }}>
          <Input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ou busque pelo nome do arquivo em toda a pasta Catalogo" />
          <Button type="submit" variant="outline" disabled={texto.trim().length < 2}><Search className="h-4 w-4 mr-1" /> Buscar</Button>
          {termo && <Button type="button" variant="ghost" onClick={() => { setTermo(""); setTexto(""); }}><X className="h-4 w-4" /></Button>}
        </form>
        {r?.ok && !r.busca && r.caminho.length > 0 && (
          <nav className="flex flex-wrap items-center gap-1 text-sm">
            {r.caminho.map((p, i) => (
              <span key={p.id} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                {i < r.caminho.length - 1
                  ? <button type="button" className="hover:underline text-primary" onClick={() => entrar(p.id)}>{p.nome}</button>
                  : <span className="font-medium">{p.nome}</span>}
              </span>
            ))}
          </nav>
        )}
        <div className="min-h-48 max-h-[60vh] overflow-y-auto space-y-3">
          {q.isFetching ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center"><Loader2 className="h-4 w-4 animate-spin" /> Abrindo o Drive…</div>
          ) : q.error ? (
            <p className="text-sm text-destructive py-4">{(q.error as Error).message}</p>
          ) : r && !r.ok ? (
            <p className="text-sm text-muted-foreground py-4">{r.motivo}</p>
          ) : r ? (
            <>
              {r.busca && <p className="text-xs text-muted-foreground">Resultado da busca por "{termo}" em toda a pasta Catalogo.</p>}
              {pastas.length > 0 && (
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {pastas.map((p) => (
                    <li key={p.id}>
                      <button type="button" className="w-full flex items-center gap-2 rounded border px-2 py-1.5 text-sm text-left hover:bg-muted" onClick={() => entrar(p.id)}>
                        <Folder className="h-4 w-4 text-amber-500 shrink-0" /> <span className="truncate">{p.nome}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {arquivos.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {arquivos.map((f) => (
                    <button key={f.id} type="button" className="text-left rounded border hover:ring-2 hover:ring-primary overflow-hidden" title={f.nome}
                      onClick={() => f.url && onEscolher({ id: f.id, nome: f.nome, tipo: f.tipo, url: f.url })}>
                      {f.tipo.startsWith("image/") && f.url ? (
                        <img src={f.url} alt={f.nome} loading="lazy" className="w-full aspect-square object-cover bg-muted" />
                      ) : (
                        <div className="w-full aspect-square bg-muted flex items-center justify-center text-muted-foreground">
                          {f.tipo.startsWith("video/") ? <PlayCircle className="h-10 w-10" /> : <FileText className="h-10 w-10" />}
                        </div>
                      )}
                      <span className="block text-xs truncate px-1 pt-0.5">{f.nome}</span>
                      <span className="block text-[10px] text-muted-foreground px-1 pb-0.5">{f.tipo.startsWith("video/") ? "Vídeo" : f.tipo === "application/pdf" ? "PDF" : "Foto"}{f.tamanho ? ` · ${tamanhoTexto(f.tamanho)}` : ""}</span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {r.busca ? "Nada com esse nome na pasta Catalogo." : tipo === "foto" ? "Nenhuma foto nesta pasta." : "Nenhuma foto, vídeo ou PDF nesta pasta."}
                </p>
              )}
            </>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
