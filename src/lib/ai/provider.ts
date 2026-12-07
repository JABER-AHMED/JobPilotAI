import { z } from "zod";

export type AIRequest = {
  task: "cover_letter" | "answer";
  promptName: string;
  promptVersion: string;
  system: string;
  user: string;
  maxTokens: number;
};

export type AIResult = { text: string; provider: string; model: string; promptName: string; promptVersion: string };

/** Provider boundary: domain code depends on this, never on a vendor SDK. */
export interface AIProvider {
  readonly name: string;
  generate(req: AIRequest): Promise<AIResult>;
}

const anthropicResponse = z.object({ content: z.array(z.object({ type: z.string(), text: z.string().optional() })) });

export class AnthropicProvider implements AIProvider {
  readonly name = "anthropic";
  constructor(private readonly apiKey: string, private readonly model: string) {}

  async generate(req: AIRequest): Promise<AIResult> {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": this.apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens,
        system: req.system,
        messages: [{ role: "user", content: req.user }],
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`AI provider responded ${res.status}`);
    const parsed = anthropicResponse.parse(await res.json());
    const text = parsed.content.map((c) => c.text ?? "").join("").trim();
    return { text, provider: this.name, model: this.model, promptName: req.promptName, promptVersion: req.promptVersion };
  }
}
