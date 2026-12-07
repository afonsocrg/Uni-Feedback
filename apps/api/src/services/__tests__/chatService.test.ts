import { database } from '@uni-feedback/db'
import {
  chatMessageEntities,
  chatMessages,
  chats
} from '@uni-feedback/db/schema'
import { eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createApprovedFeedback,
  createCourse,
  createDegree,
  createFaculty,
  createUser,
  initCourseStats
} from '../../../test/helpers'
import { cleanAllTables, withTestDb } from '../../../test/setup'
import type { CompleteOptions, LlmCompletion } from '../chatLlm'
import { ChatLlmClient } from '../chatLlm'
import {
  ChatService,
  askedWithoutSearching,
  attributesOpinionsWithoutReviews,
  withoutEmDashes
} from '../chatService'
import { ChatToolExecutor } from '../chatTools'

/**
 * A scripted model.
 *
 * The point of these tests is the loop and the guards, not the provider, so the
 * model is replaced by a queue of canned completions and every call is recorded.
 */
class StubLlm extends ChatLlmClient {
  public calls: CompleteOptions[] = []

  constructor(private queue: Array<Partial<LlmCompletion>>) {
    super({} as Env)
  }

  async complete(options: CompleteOptions): Promise<LlmCompletion> {
    this.calls.push(options)
    const next = this.queue.shift()
    if (!next) throw new Error('StubLlm ran out of scripted completions')
    return {
      message: next.message ?? { role: 'assistant', content: 'ok' },
      finishReason: next.finishReason ?? 'stop',
      usage: next.usage ?? { inputTokens: 10, outputTokens: 5, costMicros: 100 }
    }
  }
}

function say(content: string): Partial<LlmCompletion> {
  return { message: { role: 'assistant', content } }
}

function callTool(
  name: string,
  args: Record<string, unknown> = {}
): Partial<LlmCompletion> {
  return {
    message: {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: `call_${name}`,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) }
        }
      ]
    }
  }
}

describe('ChatService', () => {
  beforeEach(async () => {
    await cleanAllTables()
  })

  async function seed() {
    const user = await createUser({ email: 'aluno@tecnico.ulisboa.pt' })
    const faculty = await createFaculty({
      name: 'Instituto Superior Técnico',
      shortName: 'IST',
      slug: 'ist'
    })
    const degree = await createDegree(faculty.id, {
      name: 'Licenciatura em Engenharia Informática e de Computadores',
      acronym: 'LEIC',
      slug: 'leic'
    })
    const course = await createCourse(degree.id, {
      name: 'Análise e Modelação de Sistemas',
      acronym: 'AMS'
    })
    await initCourseStats(course.id)
    await createApprovedFeedback(course.id, {
      rating: 2,
      comment: 'O projeto é muito trabalhoso.'
    })
    return { user, faculty, degree, course }
  }

  function service(queue: Array<Partial<LlmCompletion>>) {
    const llm = new StubLlm(queue)
    return { service: new ChatService({} as Env, { llm }), llm }
  }

  describe('the tool loop', () => {
    it('runs tools and returns the final answer', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat } = service([
          callTool('get_course_reviews', { courseId: course.id }),
          say('Os alunos dizem que o projeto é trabalhoso.')
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'O que dizem sobre AMS?'
        })

        expect(result.answer).toContain('projeto')
        expect(result.toolsUsed).toEqual(['get_course_reviews'])
        expect(result.usage.costMicros).toBe(200) // two provider calls
      })
    })

    it('refuses calls past the per-step cap, and answers every call id', async () => {
      await withTestDb(async () => {
        const { user, course, degree } = await seed()
        // 14 calls: two past the overall cap, and five get_degree of which
        // only three may run.
        const many = Array.from({ length: 14 }, (_, i) => ({
          id: `call_${i}`,
          type: 'function' as const,
          function:
            i < 5
              ? {
                  name: 'get_degree',
                  arguments: JSON.stringify({ degreeId: degree.id })
                }
              : {
                  name: 'get_course',
                  arguments: JSON.stringify({ courseId: course.id })
                }
        }))
        const { service: chat, llm } = service([
          { message: { role: 'assistant', content: null, tool_calls: many } },
          say('AMS tem 6 ECTS.')
        ])

        const created = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Quantos ECTS tem AMS?'
        })

        // The provider requires a tool message for every call id, in order.
        const toolMessages = llm.calls[1].messages.filter(
          (m) => m.role === 'tool'
        )
        expect(toolMessages.map((m) => m.tool_call_id)).toEqual(
          many.map((c) => c.id)
        )
        const refused = toolMessages.filter((m) =>
          m.content.includes('Not run')
        )
        expect(refused.map((m) => m.tool_call_id)).toEqual([
          'call_3',
          'call_4',
          'call_12',
          'call_13'
        ])
      })
    })

    it('stops at the iteration cap instead of looping forever', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        // A model that only ever wants another tool call.
        const { service: chat } = service(
          Array.from({ length: 12 }, () =>
            callTool('get_course', { courseId: course.id })
          )
        )

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'loop'
        })

        expect(result.hitIterationCap).toBe(true)
        expect(result.iterations).toBe(8)
      })
    })

    it('answers from what it read when the cap is hit, instead of apologising', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat, llm } = service([
          ...Array.from({ length: 8 }, () =>
            callTool('get_course', { courseId: course.id })
          ),
          say(
            'Encontrei estas cadeiras leves, mas não consegui confirmar o P2.'
          )
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'loop'
        })

        expect(result.hitIterationCap).toBe(true)
        expect(result.answer).toContain('Encontrei estas cadeiras')
        // The ninth call is the forced answer, with tools forbidden.
        expect(llm.calls[8].forbidToolCalls).toBe(true)
        expect(result.usage.costMicros).toBe(900)
      })
    })
  })

  describe('guard: asked without searching', () => {
    it('retries once, forcing a tool call', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat, llm } = service([
          // Asks "which university?" having looked at nothing.
          say('De que universidade estás a falar?'),
          callTool('search_courses', { query: 'AMS' }),
          say(
            `Encontrei AMS em LEIC. https://uni-feedback.com/cadeiras/${course.id}`
          )
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Fala-me de AMS'
        })

        expect(result.guardsFired).toContain('forced_search')
        // The retry is the only call that forces a tool, and it must happen.
        expect(llm.calls.filter((c) => c.forceToolCall)).toHaveLength(1)
        expect(result.answer).toContain('AMS')
      })
    })

    it('leaves a refusal alone, so it stays cheap', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat, llm } = service([
          say('A Uni Feedback não tem informação sobre notas de entrada.')
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Qual foi a nota do último colocado?'
        })

        // Forcing a search here made refusals cost twice as much for nothing.
        expect(result.guardsFired).toHaveLength(0)
        expect(llm.calls).toHaveLength(1)
      })
    })
  })

  describe('guard: opinions without reviews', () => {
    it('sends the answer back when it speaks for students unprompted', async () => {
      await withTestDb(async () => {
        const { user, degree } = await seed()
        const { service: chat } = service([
          callTool('get_degree', { degreeId: degree.id }),
          // Never read a review, yet describes what students think.
          say('Os estudantes destacam a exigência e a profundidade do curso.'),
          callTool('get_course_reviews', { courseId: 1 }),
          say('Um aluno escreveu: "O projeto é muito trabalhoso."')
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Como é o LEIC?'
        })

        expect(result.guardsFired).toContain('grounding')
        expect(result.answer).toContain('Um aluno escreveu')
      })
    })

    it('does not fire when reviews were actually read', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat } = service([
          callTool('get_course_reviews', { courseId: course.id }),
          say('Os alunos dizem que o projeto é trabalhoso.')
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'O que dizem sobre AMS?'
        })

        expect(result.guardsFired).toHaveLength(0)
      })
    })

    it('still fires when the review call failed, because nothing was read', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        // A tool executor whose review lookup blows up, the way an unvalidated
        // argument used to. The call is attempted, and attempted is not read.
        class BrokenReviews extends ChatToolExecutor {
          override async execute(name: string, args: Record<string, unknown>) {
            if (name === 'get_course_reviews') {
              throw new Error('syntax error at or near "="')
            }
            return super.execute(name, args)
          }
        }
        const llm = new StubLlm([
          callTool('get_course_reviews', { courseId: course.id }),
          say('Os alunos dizem que o projeto é trabalhoso.'),
          callTool('get_course', { courseId: course.id }),
          say('Não consegui ler as opiniões dos alunos sobre AMS.')
        ])
        const chat = new ChatService({} as Env, {
          llm,
          tools: new BrokenReviews()
        })

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'O que dizem sobre AMS?'
        })

        expect(result.guardsFired).toContain('grounding')
        // What was attempted is still on the record.
        expect(result.toolsUsed).toContain('get_course_reviews')
      })
    })

    it('reads reviews normally when the model invents a topic', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat, llm } = service([
          // "difficulty" is not in the enum. It used to reach the query as an
          // undefined column and come back as a SQL syntax error.
          callTool('get_course_reviews', {
            courseId: course.id,
            topic: 'difficulty'
          }),
          say('Um aluno escreveu: "O projeto é muito trabalhoso."')
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'AMS é difícil?'
        })

        expect(result.guardsFired).toHaveLength(0)
        // The tool result the model saw is the review list, not an error
        // object. The loop appends to the same array it passed the stub, so
        // look for the tool message rather than at the tail.
        const toolMessage = llm.calls[1].messages.find((m) => m.role === 'tool')
        expect(toolMessage).toBeDefined()
        const payload = JSON.parse((toolMessage as { content: string }).content)
        expect(payload.error).toBeUndefined()
        expect(payload.topic).toBeNull()
        expect(payload.reviews[0].comment).toContain('trabalhoso')
      })
    })
  })

  describe('startChat', () => {
    it('creates the chat and its first message in one go', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat } = service([
          callTool('get_course_reviews', { courseId: course.id }),
          say('Os alunos dizem que o projeto é trabalhoso.')
        ])

        const { chat: created, turn } = await chat.startChat({
          userId: user.id,
          content: 'O que dizem sobre AMS?'
        })

        expect(created.publicId).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
        )
        expect(turn.answer).toContain('projeto')

        const messages = await chat.getMessages(created.id)
        expect(messages.map((m) => m.role)).toEqual(['user', 'assistant'])
      })
    })

    it('leaves nothing behind when the first turn fails', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        // The model dies before producing an answer.
        const { service: chat } = service([])

        await expect(
          chat.startChat({ userId: user.id, content: 'olá' })
        ).rejects.toThrow()

        // This is the whole reason creating and sending became one call: a
        // conversation that never happened must not be stored.
        expect(await chat.listChats(user.id)).toHaveLength(0)
        const rows = await database().select().from(chats)
        expect(rows).toHaveLength(0)
      })
    })
  })

  describe('persistence', () => {
    it('stores both messages with cost and latency', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat } = service([
          callTool('get_course', { courseId: course.id }),
          say('AMS tem 6 ECTS.')
        ])

        const created = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Quantos ECTS tem AMS?'
        })

        const stored = await database()
          .select()
          .from(chatMessages)
          .where(eq(chatMessages.chatId, created.id))
          .orderBy(chatMessages.seq)

        expect(stored).toHaveLength(2)
        expect(stored[0].role).toBe('user')
        expect(stored[1].role).toBe('assistant')
        expect(stored[1].costMicros).toBe(200)
        expect(stored[1].latencyMs).not.toBeNull()
      })
    })

    it('separates what was retrieved from what was actually cited', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat } = service([
          callTool('search_courses', { query: 'AMS' }),
          // Links one of the retrieved courses, which makes it 'cited' too.
          say(`Vê https://uni-feedback.com/cadeiras/${course.id}`)
        ])

        const created = await chat.createChat({ userId: user.id })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'AMS?'
        })

        const links = await database()
          .select()
          .from(chatMessageEntities)
          .where(eq(chatMessageEntities.messageId, result.assistantMessageId))

        const relations = links.map((l) => l.relation)
        expect(relations).toContain('retrieved')
        // The split is the whole point of the polymorphic table: what we fetched
        // versus what we actually showed the student.
        expect(relations).toContain('cited')
        expect(links.find((l) => l.relation === 'cited')?.entityId).toBe(
          course.id
        )
      })
    })

    it('records what the student asked about on their message', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat } = service([
          callTool('search_courses', { query: 'AMS' }),
          callTool('get_course_reviews', { courseId: course.id }),
          say('Os alunos dizem que o projeto é trabalhoso.')
        ])

        const created = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'O que dizem sobre AMS?'
        })

        // The course looked up by id, not every candidate the search returned.
        const mentioned = await database()
          .select({
            role: chatMessages.role,
            type: chatMessageEntities.entityType,
            id: chatMessageEntities.entityId
          })
          .from(chatMessageEntities)
          .innerJoin(
            chatMessages,
            eq(chatMessageEntities.messageId, chatMessages.id)
          )
          .where(eq(chatMessageEntities.relation, 'mentioned'))
        expect(mentioned).toEqual([
          { role: 'user', type: 'course', id: course.id }
        ])
      })
    })

    it("falls back to the chat's scope when nothing was looked up by id", async () => {
      await withTestDb(async () => {
        const { user, degree } = await seed()
        const { service: chat } = service([
          callTool('search_courses', { degreeAcronym: 'LEIC' }),
          say('A mais difícil é AMS.')
        ])

        const created = await chat.createChat({
          userId: user.id,
          scope: { degreeId: degree.id, source: 'degree_page' }
        })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Qual é a cadeira mais difícil?'
        })

        const mentioned = await database()
          .select({
            type: chatMessageEntities.entityType,
            id: chatMessageEntities.entityId
          })
          .from(chatMessageEntities)
          .where(eq(chatMessageEntities.relation, 'mentioned'))
        expect(mentioned).toEqual([{ type: 'degree', id: degree.id }])
      })
    })

    it('keeps conversation history across turns', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat, llm } = service([
          say('Primeira resposta.'),
          say('Segunda resposta.')
        ])

        const created = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Primeira pergunta'
        })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Segunda pergunta'
        })

        // System prompt + the first exchange + the new question.
        const secondTurn = llm.calls[1]
        const contents = secondTurn.messages.map((m) =>
          'content' in m ? m.content : ''
        )
        expect(contents).toContain('Primeira pergunta')
        expect(contents).toContain('Primeira resposta.')
        expect(contents).toContain('Segunda pergunta')
      })
    })
  })

  describe('limits', () => {
    it("counts only the user's own messages toward the daily quota", async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const other = await createUser({ email: 'outro@tecnico.ulisboa.pt' })
        const { service: chat } = service([say('a'), say('b')])

        const mine = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: mine,
          userId: user.id,
          content: 'uma'
        })

        const theirs = await chat.createChat({ userId: other.id })
        await chat.sendMessage({
          chat: theirs,
          userId: other.id,
          content: 'outra'
        })

        expect(await chat.countMessagesToday(user.id)).toBe(1)
        expect(await chat.countMessagesToday(other.id)).toBe(1)
      })
    })

    it('sums spend across everyone for the kill switch', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat } = service([say('a'), say('b')])

        const created = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'uma'
        })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'duas'
        })

        // The ceiling is global, not per user: one runaway user must not need a
        // separate mechanism to stop.
        expect(await chat.spendTodayMicros()).toBe(200)
      })
    })

    it('counts what a failed turn spent before it failed', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        // One paid tool call, then the provider fails.
        const { service: chat } = service([
          callTool('get_course', { courseId: course.id })
        ])

        await expect(
          chat.startChat({ userId: user.id, content: 'Quantos ECTS tem AMS?' })
        ).rejects.toThrow()

        expect(await chat.spendTodayMicros()).toBe(100)
        // Hidden from the student, kept for the ceiling.
        const [kept] = await database().select().from(chats)
        expect(kept.deletedAt).not.toBeNull()
      })
    })

    it('still hard-deletes a failed first chat that spent nothing', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat } = service([])

        await expect(
          chat.startChat({ userId: user.id, content: 'olá' })
        ).rejects.toThrow()

        expect(await database().select().from(chats)).toHaveLength(0)
      })
    })

    it("charges the title call to the chat's first answer", async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat } = service([
          say('Depende da cadeira.'),
          say('Cadeiras difíceis')
        ])

        const { chat: created } = await chat.startChat({
          userId: user.id,
          content: 'Que cadeiras são difíceis?'
        })
        await chat.generateTitle(created.id)

        expect(await chat.spendTodayMicros()).toBe(200)
      })
    })

    it('resets at midnight in Lisbon, not midnight UTC', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat } = service([])
        const created = await chat.createChat({ userId: user.id })

        // One minute either side of Lisbon's midnight. Midnight UTC is an hour
        // later in summer, so under the old boundary both rows counted as
        // "today" for an hour after Lisbon's midnight.
        const lisbonMidnight = sql`date_trunc('day', now() at time zone 'Europe/Lisbon') at time zone 'Europe/Lisbon'`
        await database()
          .insert(chatMessages)
          .values([
            {
              chatId: created.id,
              seq: 1,
              role: 'user',
              content: 'ontem',
              costMicros: 50,
              createdAt: sql`${lisbonMidnight} - interval '1 minute'`
            },
            {
              chatId: created.id,
              seq: 2,
              role: 'user',
              content: 'hoje',
              costMicros: 70,
              createdAt: sql`${lisbonMidnight} + interval '1 minute'`
            }
          ])

        expect(await chat.countMessagesToday(user.id)).toBe(1)
        expect(await chat.spendTodayMicros()).toBe(70)
      })
    })
  })

  describe('soft delete', () => {
    it('hides the chat without destroying it', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat } = service([])
        const created = await chat.createChat({ userId: user.id })

        expect(await chat.deleteChat(created.publicId, user.id)).toBe(true)
        expect(await chat.findChat(created.publicId, user.id)).toBeNull()
        expect(await chat.listChats(user.id)).toHaveLength(0)
        // Deleting twice is not an error the caller should have to handle, but
        // it must not report success either.
        expect(await chat.deleteChat(created.publicId, user.id)).toBe(false)
      })
    })

    it("refuses to delete someone else's chat", async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const other = await createUser({ email: 'outro@tecnico.ulisboa.pt' })
        const { service: chat } = service([])
        const created = await chat.createChat({ userId: user.id })

        expect(await chat.deleteChat(created.publicId, other.id)).toBe(false)
        expect(await chat.findChat(created.publicId, user.id)).not.toBeNull()
      })
    })
  })

  describe('answer language', () => {
    // Production, chat 33: English questions, Portuguese answers.
    // What follows the student's message. The stub keeps the live array, so
    // the model's own reply has been pushed onto it by the time we look.
    function afterQuestion(call: CompleteOptions) {
      const lastUser = call.messages.map((m) => m.role).lastIndexOf('user')
      return call.messages[lastUser + 1]
    }

    it('tells the model to answer in English when the student writes in English on the Portuguese page', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat, llm } = service([say('ok')])
        const created = await chat.createChat({
          userId: user.id,
          language: 'pt'
        })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'i want to know about the ageing and health course'
        })

        const note = afterQuestion(llm.calls[0])
        expect(note.role).toBe('system')
        expect('content' in note && note.content).toContain(
          'Language for this answer: English'
        )
      })
    })

    it('falls back to the page language for a bare course name', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat, llm } = service([say('ok')])
        const created = await chat.createChat({
          userId: user.id,
          language: 'pt'
        })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'Economics of Health and Health Care'
        })

        const note = afterQuestion(llm.calls[0])
        expect('content' in note && note.content).toContain(
          'Language for this answer: European Portuguese'
        )
      })
    })

    // An English answer links to English pages, and the link still counts as
    // a citation of the course it points at.
    it('links English answers to English pages and still records the citation', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat, llm } = service([
          callTool('search_courses', { query: 'AMS' }),
          say(`See https://uni-feedback.com/en/courses/${course.id}`)
        ])
        const created = await chat.createChat({
          userId: user.id,
          language: 'pt'
        })
        const result = await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'what do students think about AMS?'
        })

        // The tool result the model read carries the English page.
        const toolMessage = llm.calls[1].messages.find((m) => m.role === 'tool')
        const payload = String(
          toolMessage && 'content' in toolMessage ? toolMessage.content : ''
        )
        expect(payload).toContain(
          `https://uni-feedback.com/en/courses/${course.id}`
        )
        expect(payload).not.toContain('/cadeiras/')

        const cited = await database()
          .select()
          .from(chatMessageEntities)
          .where(eq(chatMessageEntities.messageId, result.assistantMessageId))
        expect(cited.find((l) => l.relation === 'cited')?.entityId).toBe(
          course.id
        )
      })
    })

    it('links Portuguese answers to Portuguese pages', async () => {
      await withTestDb(async () => {
        const { user, course } = await seed()
        const { service: chat, llm } = service([
          callTool('search_courses', { query: 'AMS' }),
          say('ok')
        ])
        const created = await chat.createChat({
          userId: user.id,
          language: 'en'
        })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'o que dizem os alunos sobre AMS?'
        })

        const toolMessage = llm.calls[1].messages.find((m) => m.role === 'tool')
        const payload = String(
          toolMessage && 'content' in toolMessage ? toolMessage.content : ''
        )
        expect(payload).toContain(
          `https://uni-feedback.com/cadeiras/${course.id}`
        )
        expect(payload).not.toContain('/en/')
      })
    })

    it('adds no note when nothing decides the language', async () => {
      await withTestDb(async () => {
        const { user } = await seed()
        const { service: chat, llm } = service([say('ok')])
        const created = await chat.createChat({ userId: user.id })
        await chat.sendMessage({
          chat: created,
          userId: user.id,
          content: 'AMS'
        })

        expect(afterQuestion(llm.calls[0])).toEqual({
          role: 'assistant',
          content: 'ok'
        })
      })
    })
  })
})

describe('guard predicates', () => {
  it('spots opinions attributed without reading reviews', () => {
    expect(
      attributesOpinionsWithoutReviews('Os alunos dizem que é difícil.', [])
    ).toBe(true)
    expect(
      attributesOpinionsWithoutReviews('Students found it demanding.', [
        'search_courses'
      ])
    ).toBe(true)
    // Reviews were read, so the claim is grounded.
    expect(
      attributesOpinionsWithoutReviews('Os alunos dizem que é difícil.', [
        'get_course_reviews'
      ])
    ).toBe(false)
    // No claim about students at all.
    expect(attributesOpinionsWithoutReviews('AMS tem 6 ECTS.', [])).toBe(false)
  })

  it('spots a question asked from zero knowledge', () => {
    expect(askedWithoutSearching('De que universidade falas?', [])).toBe(true)
    // Already searched, so the question is informed.
    expect(
      askedWithoutSearching('Queres LEIC ou MEIC?', ['search_degrees'])
    ).toBe(false)
    // A refusal is not a question, and forcing a search on it wastes money.
    expect(askedWithoutSearching('Não temos essa informação.', [])).toBe(false)
  })
})

describe('withoutEmDashes', () => {
  it('replaces em dashes in the model prose', () => {
    expect(
      withoutEmDashes('[PCM](https://x/46) — **muito pesada**, com 7 reviews.')
    ).toBe('[PCM](https://x/46), **muito pesada**, com 7 reviews.')
  })

  it('leaves a quoted review verbatim', () => {
    const answer = 'Um aluno escreveu: “o projeto — enorme — vale a pena”.'
    expect(withoutEmDashes(answer)).toBe(answer)
  })

  it('handles straight quotes and prose on both sides', () => {
    expect(
      withoutEmDashes(
        'Pesada — um aluno disse "3 projetos — longos" — e pronto.'
      )
    ).toBe('Pesada, um aluno disse "3 projetos — longos", e pronto.')
  })

  it('keeps en dashes in ranges', () => {
    expect(withoutEmDashes('Notas entre 16–19.')).toBe('Notas entre 16–19.')
  })
})
