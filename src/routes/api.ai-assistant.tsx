import { createFileRoute } from "@tanstack/react-router";
import { atenderAssistenteIa } from "@/lib/ai-assistant.server";

// Substitui a antiga função "ai-assistant" do Supabase (o projeto novo não tem funções de borda).
export const Route = createFileRoute("/api/ai-assistant")({
  server: {
    handlers: {
      POST: async ({ request }) => atenderAssistenteIa(request),
    },
  },
});
