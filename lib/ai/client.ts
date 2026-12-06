import "server-only";

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

export interface GenerateReplyParams {
  systemPrompt: string;
  history: ConversationTurn[];
}

const PROVIDER_ENDPOINTS: Record<string, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions",
};

const DEFAULT_MODELS: Record<string, string> = {
  openai: "gpt-4o-mini",
  groq: "llama-3.3-70b-versatile",
};

const MAX_REPLY_TOKENS = 300;
const REQUEST_TIMEOUT_MS = 15_000;

/**
 * OpenAI and Groq both implement the same Chat Completions request/
 * response shape (Groq is explicitly OpenAI-API-compatible) — so
 * supporting "OpenAI or Groq" per the brief doesn't need two separate
 * client implementations, just a swapped base URL, model default, and
 * API key, selected by the AI_PROVIDER environment variable.
 */
export async function generateBusinessReply(params: GenerateReplyParams): Promise<string> {
  const provider = (process.env.AI_PROVIDER ?? "openai").toLowerCase();
  const apiKey = process.env.AI_API_KEY;
  const model = process.env.AI_MODEL || DEFAULT_MODELS[provider];
  const endpoint = PROVIDER_ENDPOINTS[provider];

  if (!apiKey) {
    throw new Error("Missing AI_API_KEY environment variable.");
  }
  if (!endpoint || !model) {
    throw new Error(`Unsupported AI_PROVIDER "${provider}" — expected "openai" or "groq".`);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: params.systemPrompt },
          ...params.history.map((turn) => ({ role: turn.role, content: turn.content })),
        ],
        max_tokens: MAX_REPLY_TOKENS,
        temperature: 0.6,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => "");
      throw new Error(`AI provider returned ${response.status}: ${errorBody.slice(0, 300)}`);
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };

    const reply = data.choices?.[0]?.message?.content?.trim();
    if (!reply) {
      throw new Error("AI provider returned an empty completion.");
    }

    return reply;
  } finally {
    clearTimeout(timeout);
  }
}
