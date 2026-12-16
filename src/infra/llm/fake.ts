import { randomUUID } from 'node:crypto';
import type { LlmMessage, LlmPort, LlmResponse, ToolDefinition } from '../../application/ports.js';

/** A scripted fake LLM for use in tests. Each call consumes the next response from the script. */
export class ScriptedFakeLlm implements LlmPort {
  readonly calls: Array<{
    systemPrompt: string;
    messages: LlmMessage[];
    tools: ToolDefinition[];
  }> = [];

  private readonly script: LlmResponse[];

  constructor(script: LlmResponse[]) {
    this.script = [...script];
  }

  async respond(
    systemPrompt: string,
    messages: LlmMessage[],
    tools: ToolDefinition[],
  ): Promise<LlmResponse> {
    this.calls.push({ systemPrompt, messages: [...messages], tools });
    const next = this.script.shift();
    if (next === undefined) throw new Error('ScriptedFakeLlm: script exhausted');
    return next;
  }

  get callCount(): number {
    return this.calls.length;
  }

  /** Helper to build a tool_call response with a fresh ID. */
  static toolCall(toolName: string, args: Record<string, unknown> = {}): LlmResponse {
    return { type: 'tool_call', toolCallId: randomUUID(), toolName, args };
  }

  static text(content: string): LlmResponse {
    return { type: 'text', content };
  }
}
