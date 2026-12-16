/** Masks CPF and phone numbers from strings before logging or auditing. */

const CPF_RE = /\b\d{3}[\s.]?\d{3}[\s.]?\d{3}[-\s.]?\d{2}\b/g;
const PHONE_RE = /\+?\d{10,15}/g;

export function scrub(value: string): string {
  return value.replace(CPF_RE, '[CPF]').replace(PHONE_RE, '[PHONE]');
}

export function maskPhone(phone: string): string {
  if (phone.length <= 6) return '[PHONE]';
  return phone.slice(0, 4) + '*'.repeat(phone.length - 7) + phone.slice(-3);
}
