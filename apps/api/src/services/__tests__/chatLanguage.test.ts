import { describe, expect, it } from 'vitest'
import { answerLanguage, detectMessageLanguage } from '../chatLanguage'
import { languageNote } from '../chatPrompt'

/**
 * Production, chat 33 (2026-11): three English questions, two Portuguese
 * answers. The model followed the Portuguese around it rather than the student,
 * so the harness now picks the language and states it.
 */
describe('detectMessageLanguage', () => {
  const english = [
    'i want to know about the ageing and health course',
    'introduction to lifestyle nutririon',
    'its a professor',
    'Which courses are the hardest in MEIC?',
    'is AMS hard?'
  ]
  for (const message of english) {
    it(`reads "${message}" as English`, () => {
      expect(detectMessageLanguage(message)).toBe('en')
    })
  }

  const portuguese = [
    'quero saber sobre a cadeira de AMS',
    'Quais são as cadeiras mais difíceis de LEIC?',
    'o projeto é muito trabalhoso',
    'como é a avaliação de Física I?'
  ]
  for (const message of portuguese) {
    it(`reads "${message}" as Portuguese`, () => {
      expect(detectMessageLanguage(message)).toBe('pt')
    })
  }

  // A name says nothing about the student's own language.
  const unclear = [
    'Economics of Health and Health Care',
    'Economia da Saúde',
    'Pedro Luís De Oliveira Martins Pita Barros',
    'LEIC',
    'AMS',
    'health systems',
    ''
  ]
  for (const message of unclear) {
    it(`does not guess a language for "${message}"`, () => {
      expect(detectMessageLanguage(message)).toBeNull()
    })
  }
})

describe('answerLanguage', () => {
  it('follows the latest message over the page language', () => {
    expect(
      answerLanguage(
        ['i want to know about the ageing and health course'],
        'pt'
      )
    ).toBe('en')
    expect(answerLanguage(['quero saber sobre AMS'], 'en')).toBe('pt')
  })

  it('follows the latest message when the student switches language', () => {
    expect(
      answerLanguage(['quero saber sobre AMS', 'what about the exam?'], 'pt')
    ).toBe('en')
  })

  it('keeps the conversation language for a bare course name', () => {
    expect(
      answerLanguage(
        ['i want to know about the ageing and health course', 'health systems'],
        'pt'
      )
    ).toBe('en')
  })

  it('falls back to the page language when no message is clear', () => {
    expect(answerLanguage(['Economics of Health and Health Care'], 'pt')).toBe(
      'pt'
    )
    expect(answerLanguage(['LEIC'], 'en')).toBe('en')
  })

  it('says nothing when neither the messages nor the page decide', () => {
    expect(answerLanguage(['LEIC'], null)).toBeNull()
    expect(answerLanguage(['LEIC'], 'fr')).toBeNull()
  })
})

describe('languageNote', () => {
  it('keeps European Portuguese rules for Portuguese answers', () => {
    expect(languageNote('pt')).toContain('European Portuguese')
    expect(languageNote('pt')).toContain('você')
  })

  it('has no em dashes', () => {
    expect(languageNote('pt')).not.toContain('—')
    expect(languageNote('en')).not.toContain('—')
  })
})
