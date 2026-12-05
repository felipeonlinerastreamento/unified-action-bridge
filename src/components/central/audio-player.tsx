import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Play, Pause, Download, Loader2 } from "lucide-react";
import { formatarTempoAudio, proximaVelocidade } from "@/lib/audio-player";

type Props = { src: string; compact?: boolean; className?: string; duracaoConhecida?: number };

/** Player de áudio no estilo do WhatsApp: botão de play, barra, tempo e velocidade. */
export function AudioPlayer({ src, compact, className, duracaoConhecida }: Props) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [tocando, setTocando] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [atual, setAtual] = useState(0);
  const [duracaoMeta, setDuracao] = useState(0);
  // Áudio gravado no navegador às vezes não informa a duração (Infinity): usa a medida na gravação.
  const duracao = duracaoMeta || duracaoConhecida || 0;
  const [velocidade, setVelocidade] = useState(1);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    const onTime = () => setAtual(a.currentTime);
    const onMeta = () => { if (Number.isFinite(a.duration)) setDuracao(a.duration); };
    const onEnd = () => { setTocando(false); setAtual(0); };
    const onPlay = () => { setTocando(true); setCarregando(false); };
    const onPause = () => setTocando(false);
    const onWait = () => setCarregando(true);
    const onCan = () => setCarregando(false);
    const onErr = () => { setErro(true); setCarregando(false); setTocando(false); };
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("durationchange", onMeta);
    a.addEventListener("ended", onEnd);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("waiting", onWait);
    a.addEventListener("canplay", onCan);
    a.addEventListener("error", onErr);
    return () => {
      a.removeEventListener("timeupdate", onTime);
      a.removeEventListener("loadedmetadata", onMeta);
      a.removeEventListener("durationchange", onMeta);
      a.removeEventListener("ended", onEnd);
      a.removeEventListener("play", onPlay);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("waiting", onWait);
      a.removeEventListener("canplay", onCan);
      a.removeEventListener("error", onErr);
    };
  }, [src]);

  const alternar = async () => {
    const a = ref.current;
    if (!a) return;
    if (tocando) { a.pause(); return; }
    // Pausa outros áudios da tela, como no WhatsApp.
    document.querySelectorAll("audio[data-audio-chat]").forEach((el) => { if (el !== a) (el as HTMLAudioElement).pause(); });
    try {
      setCarregando(true);
      a.playbackRate = velocidade;
      await a.play();
    } catch {
      setErro(true);
      setCarregando(false);
    }
  };

  const trocarVelocidade = () => {
    const v = proximaVelocidade(velocidade);
    setVelocidade(v);
    if (ref.current) ref.current.playbackRate = v;
  };

  const pular = (e: MouseEvent<HTMLDivElement>) => {
    const a = ref.current;
    if (!a || !duracao) return;
    const r = e.currentTarget.getBoundingClientRect();
    a.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * duracao;
    setAtual(a.currentTime);
  };

  const pct = duracao ? Math.min(100, (atual / duracao) * 100) : 0;

  if (erro) {
    return (
      <a
        href={src}
        target="_blank"
        rel="noreferrer"
        className={`inline-flex items-center gap-2 rounded-md border bg-background/50 px-3 py-2 text-xs hover:bg-background ${className || ""}`}
      >
        <Download className="h-4 w-4" /> Este navegador não tocou o áudio — clique para baixar
      </a>
    );
  }

  return (
    <div className={`flex w-full items-center gap-2 ${compact ? "max-w-[230px]" : "max-w-[290px]"} ${className || ""}`}>
      <audio ref={ref} src={src} preload="metadata" data-audio-chat="" className="hidden" />
      <button
        type="button"
        onClick={alternar}
        aria-label={tocando ? "Pausar áudio" : "Tocar áudio"}
        className={`flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm transition hover:opacity-90 ${compact ? "h-8 w-8" : "h-10 w-10"}`}
      >
        {carregando ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : tocando ? (
          <Pause className="h-4 w-4" fill="currentColor" />
        ) : (
          <Play className="ml-0.5 h-4 w-4" fill="currentColor" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <div
          role="slider"
          aria-label="Posição do áudio"
          aria-valuemin={0}
          aria-valuemax={Math.round(duracao)}
          aria-valuenow={Math.round(atual)}
          tabIndex={0}
          onClick={pular}
          className="relative h-1.5 cursor-pointer rounded-full bg-muted-foreground/25"
        >
          <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${pct}%` }} />
          <div
            className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary"
            style={{ left: `${pct}%` }}
          />
        </div>
        <div className="mt-1 text-[11px] tabular-nums text-muted-foreground">
          {formatarTempoAudio(tocando || atual > 0 ? atual : duracao)}
        </div>
      </div>
      <button
        type="button"
        onClick={trocarVelocidade}
        className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-muted-foreground hover:bg-muted-foreground/20"
        aria-label="Velocidade do áudio"
      >
        {velocidade === 1 ? "1x" : `${String(velocidade).replace(".", ",")}x`}
      </button>
    </div>
  );
}
