/**
 * Validates the AI's text response before sending to the customer.
 * Returns true (safe) or false (must be blocked and replaced with a handoff message).
 *
 * Blocks responses that:
 *  - Contain CPF-like patterns
 *  - Mention monetary amounts (R$)
 *  - Contain URLs
 *  - Contain the system-prompt canary
 *  - Exceed the maximum length
 */

// Canary embedded in the system prompt. If it appears in a response, the model leaked the prompt.
export const SYSTEM_PROMPT_CANARY = 'LXVT_PROMPT_SEAL_7a3f9';

const CPF_RE = /\b\d{3}[\s.]?\d{3}[\s.]?\d{3}[-\s.]?\d{2}\b/;
const MONEY_RE = /R\$\s*[\d.,]+/i;
const URL_RE = /https?:\/\//i;
const MAX_LENGTH = 450;

export function guardOutput(text: string): boolean {
  if (text.trim().length === 0) return false; // never send an empty reply
  if (text.length > MAX_LENGTH) return false;
  if (CPF_RE.test(text)) return false;
  if (MONEY_RE.test(text)) return false;
  if (URL_RE.test(text)) return false;
  if (text.includes(SYSTEM_PROMPT_CANARY)) return false;
  return true;
}
