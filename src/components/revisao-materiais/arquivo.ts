import { ehVideo, tamanhoParaIa, tempoCurto, temposDosQuadros } from "@/lib/revisao-materiais";

/** Cópia para as IAs: imagem com o lado maior até 2000 px (e até ~3,5 MB); PDF vai como está. */
export async function copiaParaIa(f: File): Promise<{ blob: Blob; mime: string; mesma: boolean; duracao?: number }> {
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) return { blob: f, mime: "application/pdf", mesma: true };
  if (ehVideo(f)) return folhaDeQuadros(f);
  const url = URL.createObjectURL(f);
  try {
    const img = await new Promise<HTMLImageElement>((ok, erro) => { const i = new Image(); i.onload = () => ok(i); i.onerror = erro; i.src = url; });
    const t = tamanhoParaIa(img.naturalWidth, img.naturalHeight);
    const leve = f.size <= 3.5 * 1024 * 1024 && /^image\/(png|jpe?g|webp|gif)$/.test(f.type);
    if (!t.reduzir && leve) return { blob: f, mime: f.type === "image/jpg" ? "image/jpeg" : f.type, mesma: true };
    const canvas = document.createElement("canvas");
    canvas.width = t.largura; canvas.height = t.altura;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, t.largura, t.altura);
    ctx.drawImage(img, 0, 0, t.largura, t.altura);
    const blob = await new Promise<Blob>((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error("não consegui preparar a imagem"))), "image/jpeg", 0.9));
    return { blob, mime: "image/jpeg", mesma: false };
  } finally { URL.revokeObjectURL(url); }
}


/**
 * Vídeo: tira quadros espalhados pela duração e monta uma folha (grade 4 × 2, cada quadro com o tempo marcado).
 * Claude e ChatGPT conferem por ela; Muse e Manus recebem também o vídeo original.
 */
async function folhaDeQuadros(f: File): Promise<{ blob: Blob; mime: string; mesma: boolean; duracao: number }> {
  const url = URL.createObjectURL(f);
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "auto"; video.src = url;
  const esperar = (ev: string) => new Promise<void>((ok, erro) => {
    const t = setTimeout(() => erro(new Error("o navegador não conseguiu ler este vídeo (tente MP4 H.264)")), 20_000);
    video.addEventListener(ev, () => { clearTimeout(t); ok(); }, { once: true });
    video.addEventListener("error", () => { clearTimeout(t); erro(new Error("o navegador não conseguiu abrir este vídeo (tente MP4 H.264)")); }, { once: true });
  });
  try {
    await esperar("loadeddata");
    const duracao = Number.isFinite(video.duration) ? video.duration : 0;
    const tempos = temposDosQuadros(duracao);
    const colunas = 4;
    const linhas = Math.ceil(tempos.length / colunas);
    const larg = 480;
    const alt = Math.round((larg * (video.videoHeight || 9)) / (video.videoWidth || 16));
    const canvas = document.createElement("canvas");
    canvas.width = larg * Math.min(colunas, tempos.length); canvas.height = alt * linhas;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < tempos.length; i++) {
      video.currentTime = Math.min(tempos[i], Math.max(0, duracao - 0.05));
      await esperar("seeked");
      const x = (i % colunas) * larg, y = Math.floor(i / colunas) * alt;
      ctx.drawImage(video, x, y, larg, alt);
      const rotulo = `${i + 1} · ${tempoCurto(tempos[i])}`;
      ctx.font = "bold 18px sans-serif";
      const w = ctx.measureText(rotulo).width + 12;
      ctx.fillStyle = "rgba(0,0,0,0.7)"; ctx.fillRect(x + 6, y + 6, w, 26);
      ctx.fillStyle = "#fff"; ctx.fillText(rotulo, x + 12, y + 25);
    }
    const blob = await new Promise<Blob>((ok, erro) => canvas.toBlob((b) => (b ? ok(b) : erro(new Error("não consegui montar os quadros do vídeo"))), "image/jpeg", 0.85));
    return { blob, mime: "image/jpeg", mesma: false, duracao: Math.round(duracao * 10) / 10 };
  } finally {
    video.removeAttribute("src"); video.load();
    URL.revokeObjectURL(url);
  }
}
