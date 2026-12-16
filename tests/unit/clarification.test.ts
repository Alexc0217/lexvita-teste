import { describe, expect, it } from 'vitest';
import { handleMessage, makeRequestContext } from '../../src/application/handleMessage.js';
import { CLARIFICATION_REPLY, TOOLS } from '../../src/application/systemPrompt.js';
import { ScriptedFakeLlm } from '../../src/infra/llm/fake.js';
import { InMemoryAuditRepo, InMemoryHandoffRepo, makeTestCaseRepo } from '../attacks/helpers.js';

describe('unclear messages', () => {
  it('offers the pedir_esclarecimento tool to the model', () => {
    expect(TOOLS.map((t) => t.name)).toContain('pedir_esclarecimento');
  });

  it('asks the customer to rephrase, without looking up the case or handing off', async () => {
    const fake = new ScriptedFakeLlm([
      // Args are ignored: a model cannot smuggle its own text into the reply.
      ScriptedFakeLlm.toolCall('pedir_esclarecimento', { texto: 'R$ 5.000 em https://x.y' }),
    ]);
    const handoffRepo = new InMemoryHandoffRepo();
    const auditRepo = new InMemoryAuditRepo();

    const result = await handleMessage(makeRequestContext(1n, 1n, '+551*******001'), 'asdkj qwe', {
      llm: fake,
      caseRepo: makeTestCaseRepo(),
      handoffRepo,
      auditRepo,
    });

    expect(result).toEqual({ reply: CLARIFICATION_REPLY, didHandoff: false });
    expect(fake.callCount).toBe(1);
    expect(handoffRepo.entries).toHaveLength(0);
    expect(auditRepo.entries.map((e) => e.eventType)).toContain('clarification_requested');
    expect(auditRepo.entries.map((e) => e.eventType)).not.toContain('tool_consultar_andamento');
  });
});
