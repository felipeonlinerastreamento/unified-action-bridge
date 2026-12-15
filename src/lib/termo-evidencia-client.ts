/**
 * Coleta no navegador do cliente, no momento do aceite/recusa, o que o próprio navegador informa:
 * modelo/sistema (quando disponível), idioma, fuso, tela, um ID do aparelho (hash) e a localização,
 * esta só se o cliente autorizar no aviso do celular. Nada aqui é obrigatório: falhas viram "não registrado".
 */
import type { EvidenciaDispositivo, EvidenciaEnviada, EvidenciaLocalizacao } from "@/lib/termo-evidencia";

async function sha256(texto: string): Promise<string | undefined> {
  try {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch {
    return undefined;
  }
}

async function dispositivo(): Promise<EvidenciaDispositivo> {
  const nav: any = typeof navigator !== "undefined" ? navigator : {};
  const d: EvidenciaDispositivo = {
    userAgent: nav.userAgent,
    idioma: nav.language,
    toque: (nav.maxTouchPoints ?? 0) > 0,
  };
  try { d.fusoHorario = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { /* sem fuso */ }
  try { d.tela = `${screen.width}x${screen.height} @${window.devicePixelRatio || 1}x`; } catch { /* sem tela */ }
  try {
    // Chrome/Android: informa o modelo do aparelho (ex.: SM-A546E) quando o site pede.
    const ua = nav.userAgentData;
    if (ua?.getHighEntropyValues) {
      const v = await Promise.race([
        ua.getHighEntropyValues(["model", "platformVersion"]),
        new Promise((r) => setTimeout(() => r(null), 1500)),
      ]) as any;
      d.mobile = ua.mobile;
      d.plataforma = ua.platform || undefined;
      if (v) { d.modelo = v.model || undefined; d.versaoPlataforma = v.platformVersion || undefined; }
    }
  } catch { /* navegador sem userAgentData */ }
  d.idDispositivo = await sha256([d.userAgent, d.modelo, d.plataforma, d.versaoPlataforma, d.idioma, d.fusoHorario, d.tela, nav.hardwareConcurrency, nav.deviceMemory].join("|"));
  return d;
}

function localizacao(timeoutMs = 8000): Promise<EvidenciaLocalizacao> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve({ status: "nao_suportada" });
    let feito = false;
    const fim = (l: EvidenciaLocalizacao) => { if (!feito) { feito = true; resolve(l); } };
    setTimeout(() => fim({ status: "tempo_esgotado" }), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => fim({ status: "ok", lat: p.coords.latitude, lng: p.coords.longitude, precisao: p.coords.accuracy, em: new Date(p.timestamp).toISOString() }),
      (e) => fim({ status: e.code === 1 ? "negada" : e.code === 3 ? "tempo_esgotado" : "indisponivel" }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}

export async function coletarEvidencia(): Promise<EvidenciaEnviada> {
  const [d, l] = await Promise.all([dispositivo().catch(() => ({} as EvidenciaDispositivo)), localizacao()]);
  return { dispositivo: d, localizacao: l };
}
