import { describe, expect, it, vi } from 'vitest'
import type { ChatRetrievalService } from '../chatRetrievalService'
import { ChatToolExecutor } from '../chatTools'

/**
 * The argument cleaning between the model and the database.
 *
 * The model fills tool arguments freely: placeholders, invented enum members,
 * negative limits, fractional years. Every one of those used to reach Postgres
 * and come back as an error the model could not tell apart from "not found".
 * These tests pin what the retrieval layer actually receives.
 */
function stubRetrieval() {
  return {
    listFaculties: vi.fn(async () => []),
    searchCourses: vi.fn(async () => ({ courses: [], matchMode: 'exact' })),
    getCourse: vi.fn(async () => null),
    getCourseReviews: vi.fn(async () => []),
    searchDegrees: vi.fn(async () => ({ degrees: [], matchMode: 'exact' })),
    getDegree: vi.fn(async () => null)
  }
}

function executor() {
  const retrieval = stubRetrieval()
  return {
    retrieval,
    tools: new ChatToolExecutor(retrieval as unknown as ChatRetrievalService)
  }
}

describe('ChatToolExecutor argument cleaning', () => {
  it('drops an invented review topic instead of passing it to the query', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('get_course_reviews', {
      courseId: 42,
      topic: 'difficulty'
    })
    expect(retrieval.getCourseReviews).toHaveBeenCalledWith(
      {
        courseId: 42,
        topic: undefined,
        schoolYear: undefined,
        limit: undefined
      },
      'pt'
    )
  })

  it('keeps a topic that is in the enum', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('get_course_reviews', { courseId: 42, topic: 'tips' })
    expect(retrieval.getCourseReviews).toHaveBeenCalledWith(
      expect.objectContaining({ topic: 'tips' }),
      'pt'
    )
  })

  it('drops an invented sort', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', { query: 'AMS', sort: 'difficulty' })
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({ sort: undefined }),
      'pt'
    )
  })

  it('treats a negative, fractional or absurd number as absent', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', {
      query: 'AMS',
      curriculumYear: 2.5,
      minReviews: -3,
      limit: 1e12
    })
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({
        curriculumYear: undefined,
        minReviews: undefined,
        // Above the cap is clamped, not dropped: the model asked for "many".
        limit: 50
      }),
      'pt'
    )
  })

  it('refuses an id that cannot be a row without touching the database', async () => {
    const { retrieval, tools } = executor()
    const negative = await tools.execute('get_course', { courseId: -1 })
    const huge = await tools.execute('get_degree', { degreeId: 1e12 })
    expect(negative.payload).toEqual({ error: 'courseId is required' })
    expect(huge.payload).toEqual({ error: 'degreeId is required' })
    expect(retrieval.getCourse).not.toHaveBeenCalled()
    expect(retrieval.getDegree).not.toHaveBeenCalled()
  })

  it('still reads zero as a placeholder, not a value', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', {
      query: 'AMS',
      curriculumYear: 0,
      minReviews: 0
    })
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({
        curriculumYear: undefined,
        minReviews: undefined
      }),
      'pt'
    )
  })

  it('keeps a fractional ECTS value, which int() would drop', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', { ects: 7.5 })
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({ ects: 7.5 }),
      'pt'
    )
  })

  it('reads the "any" degree level as no filter', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', { ects: 3, degreeLevel: 'any' })
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({ ects: 3, degreeLevel: undefined }),
      'pt'
    )
  })

  it('passes a real degree level through', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', { degreeLevel: 'master' })
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({ degreeLevel: 'master' }),
      'pt'
    )
  })

  it('passes the answer language on, so links point at pages in it', async () => {
    const { retrieval, tools } = executor()
    await tools.execute('search_courses', { query: 'AMS' }, 'en')
    await tools.execute('get_course', { courseId: 42 }, 'en')
    await tools.execute('list_faculties', {}, 'en')
    expect(retrieval.searchCourses).toHaveBeenCalledWith(
      expect.objectContaining({ query: 'AMS' }),
      'en'
    )
    expect(retrieval.getCourse).toHaveBeenCalledWith(42, 'en')
    expect(retrieval.listFaculties).toHaveBeenCalledWith('en')
  })

  it.each([
    ['2025/2026', 2025],
    ['2025/26', 2025],
    [' 2025 - 2026 ', 2025],
    ['1999/00', undefined]
  ])('reads school year %j as its start year', async (input, expected) => {
    const { retrieval, tools } = executor()
    await tools.execute('get_course_reviews', {
      courseId: 42,
      schoolYear: input
    })
    expect(retrieval.getCourseReviews).toHaveBeenCalledWith(
      expect.objectContaining({ schoolYear: expected }),
      'pt'
    )
  })

  it.each(['2025', 2025, '2025/2027', '', 'this year'])(
    'drops an ambiguous or malformed school year %j',
    async (input) => {
      const { retrieval, tools } = executor()
      await tools.execute('get_course_reviews', {
        courseId: 42,
        schoolYear: input
      })
      expect(retrieval.getCourseReviews).toHaveBeenCalledWith(
        expect.objectContaining({ schoolYear: undefined }),
        'pt'
      )
    }
  )
})
