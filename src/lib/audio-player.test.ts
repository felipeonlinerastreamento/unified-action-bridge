import { expect, test } from "bun:test";
import { formatarTempoAudio, proximaVelocidade } from "./audio-player";

test("formata o tempo do áudio", () => {
  expect(formatarTempoAudio(0)).toBe("0:00");
  expect(formatarTempoAudio(7.9)).toBe("0:07");
  expect(formatarTempoAudio(65)).toBe("1:05");
  expect(formatarTempoAudio(720)).toBe("12:00");
  expect(formatarTempoAudio(Number.NaN)).toBe("0:00");
  expect(formatarTempoAudio(Number.POSITIVE_INFINITY)).toBe("0:00");
});

test("velocidades em ciclo", () => {
  expect(proximaVelocidade(1)).toBe(1.5);
  expect(proximaVelocidade(1.5)).toBe(2);
  expect(proximaVelocidade(2)).toBe(1);
});
