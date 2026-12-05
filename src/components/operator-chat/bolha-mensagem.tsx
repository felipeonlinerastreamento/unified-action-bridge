import { CheckCheck, Check } from "lucide-react";

/** Rótulo do dia para separar as mensagens (Hoje, Ontem ou a data). */
export function rotuloDia(iso: string, agora: Date = new Date()): string {
  const fuso = { timeZone: "America/Sao_Paulo" } as const;
  const dia = (d: Date) => d.toLocaleDateString("pt-BR", fuso);
  const d = new Date(iso);
  if (dia(d) === dia(agora)) return "Hoje";
  if (dia(d) === dia(new Date(agora.getTime() - 86_400_000))) return "Ontem";
  return dia(d);
}

/** Mensagens com separador de dia, no estilo do WhatsApp: enviadas à direita, recebidas à esquerda. */
export function ListaMensagens({ mensagens, ladoDireito }: { mensagens: any[]; ladoDireito: string | null | undefined }) {
  let diaAnterior = "";
  return (
    <>
      {mensagens.map((m) => {
        const dia = rotuloDia(m.created_at);
        const separador = dia !== diaAnterior;
        diaAnterior = dia;
        return (
          <div key={m.id}>
            {separador && (
              <div className="my-2 flex justify-center">
                <span className="rounded-md bg-background/90 px-2 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm">{dia}</span>
              </div>
            )}
            <BolhaMensagem m={m} minha={!!ladoDireito && m.sender_user_id === ladoDireito} />
          </div>
        );
      })}
    </>
  );
}

function BolhaMensagem({ m, minha }: { m: any; minha: boolean }) {
  const hora = new Date(m.created_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  return (
    <div className={`flex ${minha ? "justify-end" : "justify-start"}`}>
      <div
        className={`max-w-[75%] px-3 py-1.5 text-sm shadow-sm ${
          minha
            ? "rounded-lg rounded-tr-none bg-emerald-100 text-emerald-950 dark:bg-emerald-900 dark:text-emerald-50"
            : "rounded-lg rounded-tl-none border bg-background"
        }`}
      >
        {!minha && <p className="mb-0.5 text-[11px] font-semibold text-primary">{m.sender_name}</p>}
        <p className="whitespace-pre-wrap break-words">{m.body}</p>
        <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] opacity-60">
          {hora}
          {minha && (m.read_at
            ? <CheckCheck className="h-3 w-3 text-sky-600" aria-label="Lida" />
            : <Check className="h-3 w-3" aria-label="Enviada" />)}
        </p>
      </div>
    </div>
  );
}
