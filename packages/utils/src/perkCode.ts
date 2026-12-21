/**
 * Perk codes (perks D35, D50): 6 characters from an alphabet with no look-alikes
 * (no 0/O, 1/I/L), typed case-insensitively, shown as `7K3-P2M`. The QR holds
 * the bare code. Shared by the API (generating, checking) and the website
 * (showing, the validation page's field).
 */
export const PERK_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const PERK_CODE_LENGTH = 6

/**
 * A new random code. Uses the Web Crypto API (Node and browsers). The alphabet
 * has 32 characters, so taking the low 5 bits of a random byte is unbiased.
 */
export function generatePerkCode(): string {
  const bytes = new Uint8Array(PERK_CODE_LENGTH)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (byte) => PERK_CODE_ALPHABET[byte & 31]).join('')
}

/**
 * The code as stored, from what a person typed or a scanner read: upper case,
 * spaces and dashes removed. Null when it can't be a code (wrong length, or a
 * character outside the alphabet).
 */
export function normalizePerkCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '')
  if (code.length !== PERK_CODE_LENGTH) return null
  for (const char of code) {
    if (!PERK_CODE_ALPHABET.includes(char)) return null
  }
  return code
}

/** A stored code as people read it: `7K3P2M` -> `7K3-P2M`. */
export function formatPerkCode(code: string): string {
  return `${code.slice(0, 3)}-${code.slice(3)}`
}

/**
 * The code in what a scanner read: a bare code (what our QR holds), or any text
 * containing one, such as a link ending in it. The last match wins, because a
 * link carries its code at the end. Null when there is none.
 */
export function extractPerkCode(text: string): string | null {
  const whole = normalizePerkCode(text)
  if (whole) return whole
  const words = text.split(/[^A-Za-z0-9-]+/).reverse()
  for (const word of words) {
    const code = normalizePerkCode(word)
    if (code) return code
  }
  return null
}
