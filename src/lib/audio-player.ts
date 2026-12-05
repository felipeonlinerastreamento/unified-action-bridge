/** Regras do player de áudio do chat (puras, testadas). */

/** 0:07, 1:05, 12:00 — duração desconhecida vira 0:00. */
export function formatarTempoAudio(segundos: number): string {
  const s = Number.isFinite(segundos) && segundos > 0 ? Math.floor(segundos) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Velocidades na ordem do WhatsApp: 1x → 1,5x → 2x → 1x. */
export function proximaVelocidade(atual: number): number {
  if (atual === 1) return 1.5;
  if (atual === 1.5) return 2;
  return 1;
}
