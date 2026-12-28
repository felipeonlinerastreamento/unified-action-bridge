import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * O servidor do robô só roda dentro do app, então um nome usado sem import passava nos testes e na
 * montagem e derrubava o robô em silêncio (24/12: `nomeDaEmpresa` sem import, o robô entrava na
 * conversa e não falava). Aqui cada função chamada precisa estar importada ou declarada no arquivo.
 */
const MODULOS = ["bot-aprendizado", "robo-agente", "robo-simples", "robo-agendamento", "bot-auto-reply.server", "zapi.server", "ia.server"];

function semTextosNemComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
}

describe("imports do servidor do robô", () => {
  const ler = (nome: string) => readFileSync(join(import.meta.dir, `${nome}.ts`), "utf8");
  const fonte = semTextosNemComentarios(ler("robo-agente.server"));
  const importados = new Set<string>();
  for (const m of fonte.matchAll(/import\s*(?:type\s*)?\{([^}]*)\}/g)) {
    for (const n of m[1].split(",")) {
      const nome = n.replace(/\btype\b/, "").trim().split(/\s+as\s+/).pop()?.trim();
      if (nome) importados.add(nome);
    }
  }
  for (const m of fonte.matchAll(/const\s*\{([^}]*)\}\s*=\s*await import\(/g)) {
    for (const n of m[1].split(",")) if (n.trim()) importados.add(n.trim().split(":").pop()!.trim());
  }

  for (const modulo of MODULOS) {
    test(`tudo que vem de ${modulo} está importado`, () => {
      const exportados = [...ler(modulo).matchAll(/export (?:async )?(?:function|const) (\w+)/g)].map((m) => m[1]);
      expect(exportados.length).toBeGreaterThan(0);
      const faltando = exportados.filter((nome) =>
        new RegExp(`(?<![\\w.])${nome}\\(`).test(fonte)
        && !importados.has(nome)
        && !new RegExp(`(?:function|const|let) ${nome}\\b`).test(fonte));
      expect(faltando).toEqual([]);
    });
  }
});
