/**
 * Hide who an email address belongs to before it reaches a log. The first
 * character and the domain stay, which is enough to debug a delivery problem
 * at one university: `ana.silva@tecnico.ulisboa.pt` -> `a***@tecnico.ulisboa.pt`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@')
  if (at < 1) return '***'
  return `${email[0]}***${email.slice(at)}`
}
