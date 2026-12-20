/**
 * Get the full URL for an asset stored in R2/CDN
 */
export function getAssetUrl(path: string): string {
  // Already a full URL (perks logos are stored whole, D75): use it as is.
  if (/^https?:\/\//.test(path)) return path
  const cdnUrl = import.meta.env.VITE_CDN_URL || 'https://cdn.uni-feedback.com'
  return `${cdnUrl}/${path}`
}
