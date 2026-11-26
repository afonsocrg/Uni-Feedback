/**
 * Which language an answer is written in.
 *
 * The prompt always said "answer in the language the student used", and it was
 * not enough. On production (chat 33, 2026-11) a student wrote three messages in
 * English ("i want to know about the ageing and health course") and got
 * Portuguese back twice: everything else in front of the model (course names,
 * reviews, tool results, the prompt's own examples) is Portuguese, and that won.
 * The chat's UI language was 'en' the whole time, so it was not the locale
 * either: nothing passed it to the model at all.
 *
 * So the harness decides, and tells the model in a note after the
 * conversation, the closest it can sit to the answer:
 *
 *   1. the language of the student's latest message, when it is clear;
 *   2. otherwise their most recent message that is clear (a bare "health
 *      systems" after two English questions stays English);
 *   3. otherwise the language of the page they started the chat on.
 *
 * Detection is deliberately small: function words only. A message made only of
 * names ("Economia da Saúde", "Economics of Health and Health Care", "LEIC")
 * says nothing about the student's language, so it counts as unclear.
 */

export type ChatLanguage = 'pt' | 'en'

// Words that are common in one language and absent, or not words, in the
// other. Ambiguous ones are left out: "a", "no", "me", "for" (PT "for"), "as".
const PORTUGUESE_WORDS = new Set([
  'o',
  'os',
  'e',
  'é',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'na',
  'nas',
  'nos',
  'um',
  'uma',
  'que',
  'qual',
  'quais',
  'como',
  'para',
  'pra',
  'com',
  'sem',
  'não',
  'nao',
  'sobre',
  'quero',
  'queria',
  'saber',
  'sabes',
  'podes',
  'há',
  'ha',
  'tem',
  'têm',
  'são',
  'sao',
  'está',
  'esta',
  'este',
  'essa',
  'esse',
  'isto',
  'isso',
  'eu',
  'tu',
  'meu',
  'minha',
  'teu',
  'tua',
  'mais',
  'menos',
  'ou',
  'se',
  'pelo',
  'pela',
  'porque',
  'quando',
  'onde',
  'quem',
  'cadeira',
  'cadeiras',
  'curso',
  'mestrado',
  'licenciatura',
  'difícil',
  'dificil',
  'fácil',
  'facil',
  'olá',
  'ola',
  'obrigado',
  'obrigada',
  'sim'
])

const ENGLISH_WORDS = new Set([
  'the',
  'an',
  'and',
  'of',
  'to',
  'in',
  'on',
  'at',
  'is',
  'are',
  'was',
  'be',
  'it',
  'its',
  "it's",
  'this',
  'that',
  'there',
  'what',
  'which',
  'how',
  'why',
  'who',
  'where',
  'when',
  'i',
  "i'm",
  'im',
  'my',
  'you',
  'your',
  'want',
  'know',
  'about',
  'with',
  'without',
  'does',
  'do',
  'can',
  'could',
  'should',
  'would',
  'any',
  'have',
  'has',
  'or',
  'not',
  'than',
  'from',
  'tell',
  'course',
  'courses',
  'degree',
  'master',
  'masters',
  'bachelor',
  'hard',
  'easy',
  'best',
  'hello',
  'hi',
  'thanks',
  'yes'
])

/**
 * Most words capitalised and no question mark: a name, not a sentence.
 * "Economics of Health and Health Care" would otherwise read as English on its
 * "of" and "and", and "Economia da Saúde" as Portuguese on its "da".
 */
function looksLikeAName(text: string, words: string[]): boolean {
  if (text.includes('?')) return false
  const content = text
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, ''))
    .filter((w) => w.length > 3)
  if (content.length === 0) return words.length <= 3
  const capitalised = content.filter((w) => /^\p{Lu}/u.test(w)).length
  return capitalised === content.length
}

/** The language a message is clearly written in, or null when it is not clear. */
export function detectMessageLanguage(text: string): ChatLanguage | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const words = trimmed
    .toLowerCase()
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean)
  if (looksLikeAName(trimmed, words)) return null

  let pt = 0
  let en = 0
  for (const word of words) {
    if (PORTUGUESE_WORDS.has(word)) pt += 1
    if (ENGLISH_WORDS.has(word)) en += 1
  }
  if (pt > en) return 'pt'
  if (en > pt) return 'en'
  return null
}

/**
 * The language to answer in.
 *
 * @param studentMessages the student's messages, oldest first, the one being
 *   answered last.
 * @param uiLanguage `chats.language`, the page's language when the chat started.
 */
export function answerLanguage(
  studentMessages: string[],
  uiLanguage: string | null | undefined
): ChatLanguage | null {
  for (let i = studentMessages.length - 1; i >= 0; i--) {
    const detected = detectMessageLanguage(studentMessages[i])
    if (detected) return detected
  }
  return uiLanguage === 'pt' || uiLanguage === 'en' ? uiLanguage : null
}
