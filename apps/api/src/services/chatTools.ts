import type { SiteLang } from '@uni-feedback/utils'
import { ChatRetrievalService } from './chatRetrievalService'

/**
 * The tool surface the model sees, and the dispatcher behind it.
 *
 * Separated from `ChatRetrievalService` on purpose: that service is a data
 * access layer with its own tests, while this file is prompt engineering that
 * happens to be typed. The descriptions below are instructions to a model and
 * will be tuned far more often than the queries are.
 *
 * Descriptions carry the lessons the spike paid for, because a rule the model
 * needs while choosing a tool belongs on the tool, not buried in a system prompt
 * it read a thousand tokens ago.
 */

export interface ToolCallResult {
  /** What the model sees. */
  payload: unknown
  /** Entities this call touched, for chat_message_entities. */
  entities: Array<{ type: 'course' | 'degree' | 'faculty'; id: number }>
}

export const CHAT_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'list_faculties',
      description:
        'List every university faculty Uni Feedback covers, with how many degrees, courses and student reviews we hold for each. Use it to check whether we cover a university before answering about it.',
      parameters: { type: 'object', properties: {}, required: [] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_courses',
      description:
        'Find courses by name or acronym, or list courses ranked by rating or workload. Call this first to turn a course the student named into a course_id. Returns candidates, not an answer. If `matchMode` is not "exact", the term the student typed found NOTHING and these are approximations: say so rather than presenting a guess as a hit.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description:
              'Course name or acronym, e.g. "AMS", "Análise Matemática" or "Economics of Health and Health Care". Portuguese and English names both match; results carry `nameEn` when the English name differs. Omit to list or rank without a text filter.'
          },
          queries: {
            type: 'array',
            items: { type: 'string' },
            description:
              'Several alternative terms in ONE call, up to 8, e.g. ["controlo", "navegação", "robótica"] for courses near several topics. Each term is searched separately and reported in `queries` with its own `matchMode`; each course lists the terms that found it in `matchedQueries`. Use this instead of one search_courses call per keyword. `limit` is then per term (default 5).'
          },
          facultyName: {
            type: 'string',
            description:
              'Optional university filter. Any form works: "IST", "Técnico", "FCT", "Nova FCT".'
          },
          degreeAcronym: {
            type: 'string',
            description: 'Optional degree filter, e.g. "MEIC", "LEIC".'
          },
          curriculumYear: {
            type: 'number',
            description:
              'Only courses taught in this year of the degree plan (1, 2, 3...). Use it for "cadeiras do 3º ano".'
          },
          term: {
            type: 'string',
            description:
              'Only courses taught in a term whose name contains this, e.g. "1" for the first semester, "P1". Term names vary by faculty.'
          },
          hasMandatoryExam: {
            type: 'string',
            enum: ['any', 'yes', 'no'],
            // 'any' exists so there is something harmless to fill. See `flag()`.
            description:
              'Filter by whether the course has a mandatory exam. Use "any" (the default) unless the student explicitly asked about exams.'
          },
          sort: {
            type: 'string',
            enum: [
              'relevance',
              'rating',
              'review_count',
              'heaviest_workload',
              'lightest_workload'
            ],
            description:
              'Use "rating" for "best/worst rated". Use "heaviest_workload" for "hardest / most demanding / mais difíceis / mais trabalhosas". DIFFICULTY IS WORKLOAD, NOT RATING: a low rating means students disliked the course, which is a different thing from it being hard. Always pair a sort with minReviews, or one 5-star review outranks forty.'
          },
          minReviews: {
            type: 'number',
            description:
              'Only courses with at least this many reviews. Use 10 or more when ranking.'
          },
          ects: {
            type: 'number',
            description:
              'Only courses worth exactly this many ECTS, e.g. 3 or 7.5. Use it for "cadeiras de 3 ECTS" instead of reading whole degree plans.'
          },
          degreeLevel: {
            type: 'string',
            enum: ['any', 'bachelor', 'master', 'minor'],
            description:
              'Only courses from licenciaturas ("bachelor"), mestrados ("master") or minors. Use "any" (the default) unless the student named a level.'
          },
          courseGroup: {
            type: 'string',
            description:
              'Only courses in a course group whose name contains this, e.g. "Inteligência Artificial". Course groups are how a faculty bundles a degree\'s courses: specializations (MEIC), areas (MEEC), majors and minors (FLUL). Read the exact names from get_degree\'s `courseGroups`, and pair it with degreeAcronym.'
          },
          limit: { type: 'number', description: 'Max results, default 10.' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_course',
      description:
        'Full record for one course: description, ECTS, assessment, which curriculum year and term it runs in, ratings, how many reviews carry a written comment, `groups` (the course groups it belongs to in its degree, e.g. MEIC specializations), and `gradeAverages` (official average final grade, 0-20, per school year; empty when we have none). Workload comes as `workloadLabel` only (very heavy to very light): say it in words, never as a number.',
      parameters: {
        type: 'object',
        properties: { courseId: { type: 'number' } },
        required: ['courseId']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_course_reviews',
      description:
        'Real student review comments for a course, newest first. Quote them verbatim. Call this before saying anything about what students think: describing student opinion without reading a review is the one failure this product cannot survive.',
      parameters: {
        type: 'object',
        properties: {
          courseId: { type: 'number' },
          topic: {
            type: 'string',
            enum: ['teaching', 'assessment', 'materials', 'tips']
          },
          schoolYear: {
            type: 'string',
            description:
              'Only reviews from this school year, written "2025/2026". Leave empty for every year (the default). Set it only when the student names a year or says "this year" / "last year"; the response carries `currentSchoolYear` for those. Never report a per-year count you counted yourself: read `reviewsBySchoolYear`, which covers every year whatever the filter.'
          },
          limit: {
            type: 'number',
            description: 'Max reviews, default 8, capped at 12.'
          }
        },
        required: ['courseId']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_degrees',
      description:
        'Find degrees (licenciaturas, mestrados) by name or acronym, in Portuguese or English, to turn a degree the student named into a degree_id. Students often use a variant we do not store ("LEIC-A" when the degree is "LEIC"), so when `matchMode` is not "exact", name the degree you actually found instead of claiming theirs does not exist.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          facultyName: { type: 'string' },
          limit: { type: 'number' }
        },
        required: []
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_degree',
      description:
        "Full record for one degree, including its curriculum: every course with its curriculum year, term, ECTS, mandatory-exam flag, rating, workload and `groups`. `courseGroups` lists the groups the faculty bundles the degree's courses into, under whatever name it uses: specializations / áreas de especialização (MEIC), main and secondary areas (MEEC), majors and minors (FLUL), perfis, ramos. Use it for any question about specializations, areas, majors or branches. An empty `courseGroups` means we hold no grouping for this degree, not that the degree has none. Pass curriculumYear to get one year only, which is much smaller and cheaper than the whole plan; `courseGroups` stays complete.",
      parameters: {
        type: 'object',
        properties: {
          degreeId: { type: 'number' },
          curriculumYear: {
            type: 'number',
            description: 'Optional: only courses of this year of the plan.'
          }
        },
        required: ['degreeId']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_course_groups',
      description:
        'The groups a faculty bundles a degree\'s courses into, each with its courses (rating, workload, review count). Faculties call them different things: specializations / áreas de especialização (MEIC), main and secondary areas (MEEC), majors and minors (FLUL), perfis, ramos. Use it for "que especializações há em MEIC?" or "cadeiras da especialização de IA". An empty `groups` means we hold no grouping for this degree, not that it has none. If the response carries a `note`, the courses were left out: call again with `groupName`.',
      parameters: {
        type: 'object',
        properties: {
          degreeId: { type: 'number' },
          groupName: {
            type: 'string',
            description:
              'Optional: only groups whose name contains this, e.g. "Inteligência Artificial".'
          }
        },
        required: ['degreeId']
      }
    }
  }
] as const

export const CHAT_TOOL_NAMES = CHAT_TOOL_DEFINITIONS.map(
  (t) => t.function.name
) as readonly string[]

/** Tool names that constitute "I have actually read a review". */
export const REVIEW_TOOL_NAMES = ['get_course_reviews']

type Args = Record<string, unknown>

/**
 * A number the caller actually meant.
 *
 * Zero is treated as absent, and that is not a shortcut. Models fill optional
 * parameters with placeholders rather than omitting them: an observed call for
 * "Computabilidade e Complexidade no IST" arrived as
 * `{query, facultyName: 'IST', curriculumYear: 0, minReviews: 0, term: '',
 * degreeAcronym: '', hasMandatoryExam: false}`. Passed through, that filters on
 * curriculum year 0, which no offering has, so a course we hold came back as
 * nothing found.
 *
 * The output of that is indistinguishable from an honest "we do not have it",
 * which is the failure this whole design is most afraid of. None of the numeric
 * parameters here has a meaningful zero (year 0, "at least 0 reviews", 0
 * results), so reading zero as absent is both safe and what the caller meant.
 */
function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value !== 0
    ? value
    : undefined
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** A list of non-empty strings, or nothing. A lone string is a list of one. */
function strings(value: unknown): string[] | undefined {
  const list = (Array.isArray(value) ? value : [value])
    .map(str)
    .filter((v): v is string => v !== undefined)
  return list.length > 0 ? list : undefined
}

/**
 * A tri-state flag, as a string with an explicit neutral value.
 *
 * Same placeholder problem as `num`, except `false` is a legitimate value here
 * ("courses without a mandatory exam"), so it cannot be ignored the way zero
 * can. A plain boolean is unusable: an unfilled one arrives as `false` and
 * silently hides every course that does have an exam.
 *
 * Two-value 'yes'/'no' is no better, and this was measured rather than guessed:
 * switching to it made the model fill 'yes', which is just as much a filter. The
 * model fills whatever the schema declares, so the only reliable defence is to
 * give it something inert to fill. Hence 'any', named as the default in the
 * description, mapping to no filter at all.
 */
function flag(value: unknown): boolean | undefined {
  if (value === 'yes' || value === true) return true
  if (value === 'no' || value === false) return false
  return undefined
}

/**
 * A positive number that may be fractional, or nothing.
 *
 * ECTS is the one argument where 7.5 is a real value, so `int` would drop it.
 */
function positive(value: unknown): number | undefined {
  const n = num(value)
  return n !== undefined && n > 0 && n <= 1000 ? n : undefined
}

/** Postgres int4. Anything above it is "value out of range", not a row. */
const MAX_INT4 = 2_147_483_647

/**
 * A positive integer, or nothing.
 *
 * Every numeric argument here is an id, a count or a year of a plan, and the
 * model is free to send `-1`, `2.5` or `1e12` for any of them. Passed through,
 * those reach Postgres as "LIMIT must not be negative" or "value out of range",
 * and the resulting tool error reads to the model exactly like "not found",
 * which is the false negative this whole file is built to avoid. So: not a
 * number, not finite, not an integer, not positive, or above int4 all read as
 * absent. A `max` clamps a count ("give me 1000" means "give me many"); an id
 * is never clamped, because 1e12 clamped is a different, equally wrong row.
 */
function int(value: unknown, max?: number): number | undefined {
  const n = num(value)
  if (n === undefined || !Number.isInteger(n) || n < 1) return undefined
  if (max !== undefined) return Math.min(n, max)
  return n > MAX_INT4 ? undefined : n
}

/**
 * One of a declared set, or nothing.
 *
 * The tool schema names the enum, and the model still invents members: a
 * `topic: "difficulty"` was seen once. Before this check that value reached
 * the query builder as a column lookup that came back `undefined`, which
 * rendered as ` = $1` and was a syntax error. Worse, the failed call still
 * counted as "reviews were read" for the grounding guard. Off-enum now means
 * "no filter", which returns the unfiltered reviews and lets the model do
 * the narrowing itself.
 */
function oneOf<const T extends readonly string[]>(
  value: unknown,
  allowed: T
): T[number] | undefined {
  return typeof value === 'string' &&
    (allowed as readonly string[]).includes(value)
    ? (value as T[number])
    : undefined
}

/**
 * A school year as its start year, or nothing.
 *
 * Only "2025/2026" (or "2025/26", "2025-2026") is accepted, never a bare
 * "2025": that reads as 2024/2025 about as often as 2025/2026, and filtering
 * on the wrong one returns the other year's reviews labelled as this one's.
 * Unfiltered is the safer miss, because every review carries its year label
 * and the per-year counts come back either way.
 */
function schoolYear(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const match = value.trim().match(/^(\d{4})\s*[/-]\s*(\d{2}|\d{4})$/)
  if (!match) return undefined
  const start = Number(match[1])
  const end = Number(match[2])
  const endMatches =
    match[2].length === 2 ? end === (start + 1) % 100 : end === start + 1
  return endMatches && start >= 2000 && start <= 2100 ? start : undefined
}

const COURSE_SORTS = [
  'relevance',
  'rating',
  'review_count',
  'heaviest_workload',
  'lightest_workload'
] as const

const REVIEW_TOPICS = ['teaching', 'assessment', 'materials', 'tips'] as const

// 'any' is deliberately absent: it is the inert value the model fills, and
// off-enum already reads as no filter.
const DEGREE_LEVELS = ['bachelor', 'master', 'minor'] as const

export class ChatToolExecutor {
  constructor(
    private readonly retrieval: ChatRetrievalService = new ChatRetrievalService()
  ) {}

  /**
   * `lang` is the answer's language: every `pageUrl` the tools return points
   * at the page in that language, so an English answer links to /en/... pages.
   */
  async execute(
    name: string,
    args: Args,
    lang: SiteLang = 'pt'
  ): Promise<ToolCallResult> {
    switch (name) {
      case 'list_faculties': {
        const faculties = await this.retrieval.listFaculties(lang)
        return {
          payload: faculties,
          entities: faculties.map((f) => ({
            type: 'faculty' as const,
            id: f.id
          }))
        }
      }

      case 'search_courses': {
        const result = await this.retrieval.searchCourses(
          {
            query: str(args.query),
            queries: strings(args.queries),
            facultyName: str(args.facultyName),
            degreeAcronym: str(args.degreeAcronym),
            curriculumYear: int(args.curriculumYear, 10),
            term: str(args.term),
            hasMandatoryExam: flag(args.hasMandatoryExam),
            sort: oneOf(args.sort, COURSE_SORTS),
            minReviews: int(args.minReviews, 10_000),
            ects: positive(args.ects),
            degreeLevel: oneOf(args.degreeLevel, DEGREE_LEVELS),
            courseGroup: str(args.courseGroup),
            limit: int(args.limit, 50)
          },
          lang
        )
        return {
          payload: result,
          entities: result.courses.map((c) => ({
            type: 'course' as const,
            id: c.courseId
          }))
        }
      }

      case 'get_course': {
        const courseId = int(args.courseId)
        if (courseId === undefined) {
          return { payload: { error: 'courseId is required' }, entities: [] }
        }
        const course = await this.retrieval.getCourse(courseId, lang)
        if (!course) {
          // Never "it does not exist": our data is incomplete, and telling a
          // student a course is not real is worse than being unhelpful.
          return {
            payload: { error: `No course found with id ${courseId}` },
            entities: []
          }
        }
        return {
          payload: course,
          entities: [
            { type: 'course', id: course.courseId },
            { type: 'degree', id: course.degreeId },
            { type: 'faculty', id: course.facultyId }
          ]
        }
      }

      case 'get_course_reviews': {
        const courseId = int(args.courseId)
        if (courseId === undefined) {
          return { payload: { error: 'courseId is required' }, entities: [] }
        }
        const reviews = await this.retrieval.getCourseReviews(
          {
            courseId,
            topic: oneOf(args.topic, REVIEW_TOPICS),
            schoolYear: schoolYear(args.schoolYear),
            limit: int(args.limit, 50)
          },
          lang
        )
        return {
          payload: reviews,
          entities: [{ type: 'course', id: courseId }]
        }
      }

      case 'search_degrees': {
        const result = await this.retrieval.searchDegrees(
          {
            query: str(args.query),
            facultyName: str(args.facultyName),
            limit: int(args.limit, 50)
          },
          lang
        )
        return {
          payload: result,
          entities: result.degrees.map((d) => ({
            type: 'degree' as const,
            id: d.degreeId
          }))
        }
      }

      case 'get_degree': {
        const degreeId = int(args.degreeId)
        if (degreeId === undefined) {
          return { payload: { error: 'degreeId is required' }, entities: [] }
        }
        const degree = await this.retrieval.getDegree(
          {
            degreeId,
            curriculumYear: int(args.curriculumYear, 10)
          },
          lang
        )
        if (!degree) {
          return {
            payload: { error: `No degree found with id ${degreeId}` },
            entities: []
          }
        }
        return {
          payload: degree,
          entities: [
            { type: 'degree', id: degree.degreeId },
            ...degree.curriculum.map((c) => ({
              type: 'course' as const,
              id: c.courseId
            }))
          ]
        }
      }

      case 'get_course_groups': {
        const degreeId = int(args.degreeId)
        if (degreeId === undefined) {
          return { payload: { error: 'degreeId is required' }, entities: [] }
        }
        const result = await this.retrieval.getCourseGroups(
          {
            degreeId,
            groupName: str(args.groupName)
          },
          lang
        )
        if (!result) {
          return {
            payload: { error: `No degree found with id ${degreeId}` },
            entities: []
          }
        }
        const courseIds = new Set(
          result.groups.flatMap((g) =>
            (g.courses ?? []).map((c) => c.courseId as number)
          )
        )
        return {
          payload: result,
          entities: [
            { type: 'degree', id: result.degreeId },
            ...[...courseIds].map((id) => ({ type: 'course' as const, id }))
          ]
        }
      }

      default:
        return { payload: { error: `Unknown tool: ${name}` }, entities: [] }
    }
  }
}
