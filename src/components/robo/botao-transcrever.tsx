import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { transcreverMensagemFn } from "@/lib/robo-conversa.functions";

/** Botão embaixo de um áudio sem transcrição. */
export function BotaoTranscrever({ messageId }: { messageId: string }) {
  const qc = useQueryClient();
  const [estado, setEstado] = useState<"livre" | "rodando">("livre");
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState<string | null>(null);

  if (texto) {
    return <p className="mt-1 rounded bg-black/5 px-2 py-1 text-xs italic dark:bg-white/10" title="Transcrição do áudio">📝 {texto}</p>;
  }
  return (
    <div className="mt-1 text-xs">
      <button
        type="button"
        className="underline opacity-70 hover:opacity-100 disabled:opacity-40"
        disabled={estado === "rodando"}
        onClick={async () => {
          setEstado("rodando");
          setErro(null);
          try {
            const r = await transcreverMensagemFn({ data: { messageId } });
            setTexto(r.texto);
            qc.invalidateQueries({ queryKey: ["chat-messages"] });
          } catch (e: any) {
            setErro(e?.message ?? "Não foi possível transcrever.");
          } finally {
            setEstado("livre");
          }
        }}
      >
        {estado === "rodando" ? "Transcrevendo…" : "📝 Transcrever"}
      </button>
      {erro && <span className="ml-2 text-red-600 dark:text-red-400">{erro}</span>}
    </div>
  );
}
