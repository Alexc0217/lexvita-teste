import {
  LlmUnavailableError,
  type LlmMessage,
  type LlmPort,
  type LlmResponse,
  type ToolDefinition,
} from '../../application/ports.js';

interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

interface OpenAIMessage {
  role: string;
  content: string | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
}

interface OpenAIChoice {
  message: {
    content: string | null;
    tool_calls?: OpenAIToolCall[];
  };
}

interface OpenAIResponse {
  choices?: OpenAIChoice[];
}

export interface OpenAICompatOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  /** Aborts the HTTP call after this many milliseconds. */
  timeoutMs: number;
  /** Extra request parameters (temperature, max_tokens, ...) from llm.config.json. */
  extraParams?: Record<string, unknown>;
}

/** Adapter for any OpenAI-compatible API (Groq, Gemini, OpenRouter, etc.). */
export class OpenAICompatLlm implements LlmPort {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly extraParams: Record<string, unknown>;

  constructor(options: OpenAICompatOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model;
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs;
    this.extraParams = options.extraParams ?? {};
  }

  async respond(
    systemPrompt: string,
    messages: LlmMessage[],
    tools: ToolDefinition[],
  ): Promise<LlmResponse> {
    const body = JSON.stringify({
      model: this.model,
      ...this.extraParams,
      messages: [{ role: 'system', content: systemPrompt }, ...toOpenAIMessages(messages)],
      tools: tools.map((t) => ({
        type: 'function',
        function: { name: t.name, description: t.description, parameters: t.inputSchema },
      })),
      tool_choice: 'auto',
    });

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      // Network failure or timeout (AbortSignal.timeout rejects with a TimeoutError).
      throw new LlmUnavailableError(`${this.model} request failed`, undefined, { cause: err });
    }

    if (!res.ok) {
      // The provider body may echo request content (customer data); keep it out of errors and logs.
      await res.body?.cancel();
      throw new LlmUnavailableError(`${this.model} API error: HTTP ${res.status}`, res.status);
    }

    let data: OpenAIResponse;
    try {
      data = (await res.json()) as OpenAIResponse;
    } catch (err) {
      throw new LlmUnavailableError(`${this.model} returned invalid JSON`, res.status, {
        cause: err,
      });
    }
    const choice = data.choices?.[0];
    if (!choice) throw new LlmUnavailableError(`${this.model} returned no choices`, res.status);

    const toolCall = choice.message.tool_calls?.[0];
    if (toolCall) {
      return {
        type: 'tool_call',
        toolCallId: toolCall.id,
        toolName: toolCall.function.name,
        args: parseToolArgs(toolCall.function.arguments),
      };
    }

    return {
      type: 'text',
      content: choice.message.content ?? '',
    };
  }
}

/**
 * Tool arguments must be a JSON object. Malformed JSON, `null`, arrays or primitives become
 * `{}` (security: the executor ignores args anyway, but callers may read keys from them).
 */
function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  return {};
}

function toOpenAIMessages(messages: LlmMessage[]): OpenAIMessage[] {
  const result: OpenAIMessage[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      result.push({ role: 'user', content: m.content });
    } else if (m.role === 'assistant_tool_call') {
      result.push({
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: m.toolCallId,
            type: 'function',
            function: { name: m.toolName, arguments: JSON.stringify(m.args) },
          },
        ],
      });
    } else if (m.role === 'tool_result') {
      result.push({
        role: 'tool',
        content: m.content,
        tool_call_id: m.toolCallId,
      });
    }
  }
  return result;
}
