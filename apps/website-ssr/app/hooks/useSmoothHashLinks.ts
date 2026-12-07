import { useEffect } from 'react'

/**
 * Smooth-scrolls clicks on same-page `#anchor` links.
 *
 * Replaces `scroll-smooth` on <html>. That CSS made every scroll smooth,
 * including React Router's scroll restoration on back navigation: the page was
 * painted at the clamped scroll position first (the footer filling the screen)
 * and only then animated to the saved one, a layout shift of 1.0 on phones
 * (/ist, 2026-12). Scroll restoration must be instant; only anchor clicks
 * should glide.
 *
 * Links that handle their own click (`preventDefault`) are left alone.
 */
export function useSmoothHashLinks() {
  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return
      }
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]')
      if (!link) return
      const id = decodeURIComponent(link.getAttribute('href')!.slice(1))
      const target = id ? document.getElementById(id) : null
      if (!target) return
      event.preventDefault()
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      history.pushState(history.state, '', `#${id}`)
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])
}
