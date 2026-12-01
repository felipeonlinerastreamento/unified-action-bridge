// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, cloudflare (build-only),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... } }) if needed.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/tanstack/vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load ALL env vars (no prefix) into process.env for server-side routes only.
// These are NOT injected into the client bundle.
const serverEnv = loadEnv(process.env.NODE_ENV ?? "development", process.cwd(), "");
Object.assign(process.env, serverEnv);

// Build fora do Lovable (Fly.io): NITRO_PRESET=node-server. Dentro do Lovable nada disso é usado.
const buildNode = process.env.NITRO_PRESET === "node-server";
const stubCloudflare = path.resolve(__dirname, "src/lib/stubs/cloudflare-workers.ts");

export default defineConfig({
  ...(buildNode ? { nitro: { preset: "node-server", alias: { "cloudflare:workers": stubCloudflare } } } : {}),
  vite: {
    // No Fly o Host já chega correto e o proxy não limpa X-Forwarded-Host: só confiar nele dentro do Lovable.
    plugins: [mcpPlugin(buildNode ? { trustForwardedHost: false } : {})],
    resolve: {
      alias: {
        ...(buildNode ? { "cloudflare:workers": stubCloudflare } : {}),
        "entities/lib/decode.js": path.resolve(__dirname, "node_modules/entities/lib/decode.js"),
        "entities/lib/encode.js": path.resolve(__dirname, "node_modules/entities/lib/encode.js"),
        entities: path.resolve(__dirname, "node_modules/entities"),
      },
    },
  },
});
