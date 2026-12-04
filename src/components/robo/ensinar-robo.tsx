import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ensinarRoboFn } from "@/lib/robo-conversa.functions";

/** "Ensinar o robô": como agir quando aparecer de novo a situação em que ele precisou de alguém. */
export function EnsinarRobo({ chatId, situacao, compacto }: { chatId?: string | null; situacao?: string | null; compacto?: boolean }) {
  const ensinar = useServerFn(ensinarRoboFn);
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState("");
  const [salvando, setSalvando] = useState(false);
  const salvar = async () => {
    setSalvando(true);
    try {
      const r = await ensinar({ data: { chatId: chatId ?? null, situacao: situacao ?? null, texto } });
      toast.success(r.aprovado ? "Ensinado: vale a partir da próxima mensagem." : "Enviado para a gestão aprovar.");
      setTexto("");
      setAberto(false);
    } catch (e: any) {
      // Erro de validação vem como lista em JSON: mostra só a mensagem.
      let msg = String(e?.message ?? "Não foi possível salvar.");
      try { const l = JSON.parse(msg); if (Array.isArray(l) && l[0]?.message) msg = l[0].message; } catch { /* texto simples */ }
      toast.error(msg);
    } finally {
      setSalvando(false);
    }
  };
  return (
    <>
      <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => setAberto(true)}
        title="Explique como o robô deve agir quando isso acontecer de novo">
        <GraduationCap className="h-4 w-4" /> {!compacto && <span className="hidden sm:inline">Ensinar o robô</span>}
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Ensinar o robô</DialogTitle>
            <DialogDescription>
              {situacao ? <>Situação: <b>{situacao}</b>. </> : null}
              Escreva como explicaria a um atendente novo o que fazer da próxima vez.
              Ex.: "Relatório de jornada: peça placa e mês e chame o operador."
            </DialogDescription>
          </DialogHeader>
          <Textarea rows={5} value={texto} onChange={(e) => setTexto(e.target.value)} autoFocus />
          <p className={`text-right text-xs ${texto.length > 8000 ? "text-destructive" : "text-muted-foreground"}`}>
            {texto.length.toLocaleString("pt-BR")} / 8.000 · roteiro inteiro vai em Configurações › Robô › Instruções para o robô
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button onClick={salvar} disabled={salvando || texto.trim().length < 5 || texto.length > 8000}>Salvar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
