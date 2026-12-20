import type { Lang } from '~/i18n/config'
import {
  pickName,
  pickText,
  type ContentLang,
  type Localized
} from '~/utils/localizedContent'

/**
 * Perks copy in the page's language (prds/content_translation.md): the
 * Portuguese column is the source, `*_en` is null when there's no English,
 * and the page falls back to Portuguese. Short copy (title, badge) falls back
 * silently, like names; long copy (rules, how to redeem, location notes) is a
 * `Localized` the page renders with `LocalizedText` and its "Portuguese only"
 * note. Used by the loaders and by the code card the claim API returns.
 */

type ShortCopy = {
  title: string
  badge: string
  titleEn: string | null
  badgeEn: string | null
}

export type LocalizedShortCopy<T extends ShortCopy> = Omit<
  T,
  'titleEn' | 'badgeEn'
> & {
  /** The language the title and badge are in (for `lang` on the element). */
  copyLang: ContentLang
}

/** Title and badge in the page's language, else Portuguese. */
export function localizeShortCopy<T extends ShortCopy>(
  lang: Lang,
  item: T
): LocalizedShortCopy<T> {
  const { titleEn, badgeEn, ...rest } = item
  const title = pickName(lang, item.title, titleEn)
  // A badge is often language-free ('-25%', '3 €'): English only when there is one.
  const badge = pickName(lang, item.badge, badgeEn)
  return {
    ...rest,
    title: title.value,
    badge: badge.value,
    copyLang: title.lang
  }
}

type Location = { notes: string | null; notesEn: string | null }

/** A location's notes as `Localized` (null when it has none). */
export function localizeLocation<T extends Location>(
  lang: Lang,
  location: T
): Omit<T, 'notes' | 'notesEn'> & { notes: Localized<string> | null } {
  const { notes, notesEn, ...rest } = location
  return { ...rest, notes: pickText(lang, { pt: notes, en: notesEn }) }
}

/** Long copy (rules, how to redeem): always present in Portuguese. */
export function localizeLongText(
  lang: Lang,
  pt: string,
  en: string | null
): Localized<string> {
  return (
    pickText(lang, { pt, en }) ?? { value: pt, lang: 'pt', fellBack: false }
  )
}
