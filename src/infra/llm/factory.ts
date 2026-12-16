import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { LlmPort, LlmResponse } from '../../application/ports.js';
import type { AppConfig } from '../../config.js';

const LLM_CONFIG_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../llm.config.json',
);

/** Each provider needs a base URL and a model; any other key is forwarded to the API as-is. */
const providerSchema = z
  .object({
    baseUrl: z.string().url(),
    model: z.string().min(1),
  })
  .catchall(z.unknown());

const llmConfigSchema = z.object({
  providers: z.record(providerSchema),
});

async function loadProviderConfig(provider: string): Promise<z.infer<typeof providerSchema>> {
  const raw: unknown = JSON.parse(await readFile(LLM_CONFIG_PATH, 'utf8'));
  const result = llmConfigSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid llm.config.json: ${result.error.issues[0]?.message ?? 'unknown'}`);
  }
  const providerConfig = result.data.providers[provider];
  if (!providerConfig) {
    throw new Error(`No "${provider}" entry found in llm.config.json`);
  }
  return providerConfig;
}

/** Used when LLM_PROVIDER=fake (default). Always transfers to an attendant. */
class AlwaysTransferLlm implements LlmPort {
  async respond(): Promise<LlmResponse> {
    return {
      type: 'tool_call',
      toolCallId: randomUUID(),
      toolName: 'transferir_para_atendente',
      args: { motivo: 'FORA_DO_ESCOPO' },
    };
  }
}

export async function createLlm(config: AppConfig): Promise<LlmPort> {
  if (config.LLM_PROVIDER === 'fake') return new AlwaysTransferLlm();

  const { baseUrl, model, ...extraParams } = await loadProviderConfig(config.LLM_PROVIDER);
  const apiKey = config.LLM_PROVIDER === 'groq' ? config.GROQ_API_KEY : config.GEMINI_API_KEY;
  if (!apiKey) throw new Error(`Missing API key for LLM_PROVIDER=${config.LLM_PROVIDER}`);

  const { OpenAICompatLlm } = await import('./openai-compat.js');
  return new OpenAICompatLlm({
    apiKey,
    model,
    baseUrl,
    timeoutMs: config.LLM_TIMEOUT_MS,
    extraParams,
  });
}
