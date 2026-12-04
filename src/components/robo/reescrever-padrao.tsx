import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { aplicarReescritaFn, reescreverNoPadraoFn } from "@/lib/bot-aprendizado.functions";

type Proposta = { id: string; campo: "reply_text" | "reply_text_complete" | "fallback_text"; assunto: string; texto: string; novo: string };

/** "Reescrever no padrão": a IA propõe as respostas no jeito da equipe; a gestão confere, ajusta e aplica. */
export function ReescreverNoPadrao() {
  const qc = useQueryClient();
  const reescrever = useServerFn(reescreverNoPadraoFn);
  const aplicar = useServerFn(aplicarReescritaFn);
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [gravando, setGravando] = useState(false);
  const [total, setTotal] = useState(0);
  const [itens, setItens] = useState<(Proposta & { marcado: boolean })[]>([]);

  const iniciar = async () => {
    setAberto(true);
    setCarregando(true);
    setItens([]);
    try {
      const r = await reescrever();
      setTotal(r.total);
      setItens(r.propostas.map((p: Proposta) => ({ ...p, marcado: true })));
    } catch (e: any) {
      toast.error(e?.message ?? "Não foi possível reescrever agora.");
      setAberto(false);
    } finally {
      setCarregando(false);
    }
  };

  const gravar = async () => {
    const escolhidos = itens.filter((i) => i.marcado && i.novo.trim());
    if (!escolhidos.length) { setAberto(false); return; }
    setGravando(true);
    try {
      const r = await aplicar({ data: { itens: escolhidos.map((i) => ({ id: i.id, campo: i.campo, texto: i.novo.trim() })) } });
      toast.success(`${r.gravados} resposta(s) atualizada(s).`);
      qc.invalidateQueries({ queryKey: ["bot-auto-reply-rules"] });
      qc.invalidateQueries({ queryKey: ["bot-auto-reply-settings"] });
      setAberto(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao gravar.");
    } finally {
      setGravando(false);
    }
  };

  const marcados = itens.filter((i) => i.marcado).length;

  return (
    <>
      <Button size="sm" variant="outline" onClick={iniciar} title="A IA reescreve as respostas ligadas no padrão de escrita da equipe; você confere antes de gravar.">
        <Wand2 className="mr-2 h-4 w-4" /> Reescrever no padrão
      </Button>
      <Dialog open={aberto} onOpenChange={(v) => !gravando && setAberto(v)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reescrever respostas no padrão da equipe</DialogTitle>
            <DialogDescription>
              Nada é gravado até você clicar em Aplicar. Ajuste o texto novo se quiser e desmarque o que não deve mudar.
              O padrão fica em Configurações › Padrão de escrita.
            </DialogDescription>
          </DialogHeader>
          {carregando ? (
            <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Reescrevendo as respostas…
            </div>
          ) : itens.length === 0 ? (
            <p className="py-6 text-sm text-muted-foreground">
              {total ? `As ${total} respostas já estão no padrão.` : "Nenhuma resposta ligada para reescrever."}
            </p>
          ) : (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">{itens.length} de {total} respostas com proposta de mudança.</p>
              {itens.map((it, n) => (
                <div key={`${it.id}-${it.campo}`} className="space-y-2 rounded-lg border p-3">
                  <label className="flex items-center gap-2 font-medium">
                    <Checkbox
                      checked={it.marcado}
                      onCheckedChange={(v) => setItens((l) => l.map((x, i) => (i === n ? { ...x, marcado: v === true } : x)))}
                    />
                    {it.assunto}
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <p className="mb-1 text-xs text-muted-foreground">Hoje</p>
                      <p className="whitespace-pre-line rounded bg-muted p-2 text-sm text-muted-foreground line-through decoration-muted-foreground/40">{it.texto}</p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs text-muted-foreground">Fica assim</p>
                      <Textarea
                        rows={Math.min(8, Math.max(3, it.novo.split("\n").length + 1))}
                        value={it.novo}
                        onChange={(e) => setItens((l) => l.map((x, i) => (i === n ? { ...x, novo: e.target.value } : x)))}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAberto(false)} disabled={gravando}>Cancelar</Button>
            {itens.length > 0 && (
              <Button onClick={gravar} disabled={gravando || marcados === 0}>
                {gravando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Aplicar {marcados}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
