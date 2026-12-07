import "server-only";
import { AnthropicProvider, type AIProvider } from "@/lib/ai/provider";

/** Returns null when AI is not configured; callers then use deterministic fallbacks. Model is configuration, not code. */
export function getAIProvider(): AIProvider | null {
  const key = process.env.ANTHROPIC_API_KEY;
  const model = process.env.ANTHROPIC_MODEL;
  return key && model ? new AnthropicProvider(key, model) : null;
}
