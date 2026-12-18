import type { Components, Options } from 'react-markdown'
import ReactMarkdown from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

interface MarkdownProps {
  children: string
  className?: string
  /**
   * Overrides, keyed by the RENDERED tag. With the default `headingOffset`, a
   * markdown `#` renders as `h2`, so override `h2` to style it.
   */
  components?: Partial<Components>
  /**
   * How many levels to push markdown headings down (`#` -> `h{1 + offset}`,
   * capped at `h6`). Defaults to 1: almost every use renders text inside a
   * page that already has its own `<h1>` (course and degree text, reviews,
   * chat answers, FAQ), and a second `<h1>` from the content is an SEO error
   * (Bing flagged it on course pages, 2026-11-26). Pass 0 only when the
   * markdown's `#` IS the page title (the legal pages).
   */
  headingOffset?: number
  /**
   * Give headings an `id`, so a link can point at a section. Off by default:
   * most markdown here is text we don't vouch for (reviews, chat answers), and
   * ids from it could shadow the page's own anchors. Only for trusted
   * documents (the legal pages). A numbered heading ("4.3 Moderation",
   * "4A.3 ...") gets `section-4-3`, the same in every language; any other
   * heading gets a slug of its text.
   */
  headingIds?: boolean
}

const HEADING_TAGS = ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const

/** Demotes heading tags by `offset` levels. Runs after sanitising. */
function rehypeDemoteHeadings(offset: number) {
  return () => (tree: unknown) => {
    const visit = (node: { tagName?: string; children?: unknown[] }) => {
      const level = node.tagName
        ? HEADING_TAGS.indexOf(node.tagName as 'h1')
        : -1
      if (level >= 0) {
        node.tagName = HEADING_TAGS[Math.min(level + offset, 5)]
      }
      for (const child of node.children ?? []) {
        visit(child as { tagName?: string; children?: unknown[] })
      }
    }
    if (offset > 0) visit(tree as { children?: unknown[] })
  }
}

type HastNode = {
  type?: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

const textOf = (node: HastNode): string =>
  node.type === 'text'
    ? (node.value ?? '')
    : (node.children ?? []).map(textOf).join('')

/** The anchor for a heading: its section number if it has one, else a slug. */
export function headingAnchor(text: string): string {
  const numbered = text.trim().match(/^(\d+[a-z]?(?:\.\d+)*)\.?\s/i)
  if (numbered) {
    return `section-${numbered[1].toLowerCase().replace(/\./g, '-')}`
  }
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

/** Adds an `id` to every heading. Runs after sanitising, so ids aren't prefixed. */
function rehypeHeadingIds() {
  return () => (tree: unknown) => {
    const visit = (node: HastNode) => {
      if (node.tagName && HEADING_TAGS.includes(node.tagName as 'h1')) {
        node.properties = {
          ...node.properties,
          id: headingAnchor(textOf(node))
        }
      }
      node.children?.forEach(visit)
    }
    visit(tree as HastNode)
  }
}

/**
 * Heading styles by SOURCE level (`#` = index 0), so demoting a heading
 * changes its tag but not how it looks.
 */
const HEADING_STYLES = [
  'text-2xl font-bold text-foreground mt-4 mb-4 scroll-mt-24',
  'text-xl font-bold text-foreground mt-3 mb-3 scroll-mt-24',
  'text-lg font-bold text-foreground mt-2 mb-2 scroll-mt-24'
]

function headingComponents(offset: number): Partial<Components> {
  const components: Partial<Components> = {}
  HEADING_TAGS.forEach((Tag, renderedLevel) => {
    const className = HEADING_STYLES[renderedLevel - offset]
    if (!className) return
    components[Tag] = ({ node: _node, ...props }) => (
      <Tag {...props} className={className} />
    )
  })
  return components
}

/**
 * Disables indented code blocks (4+ leading spaces).
 *
 * Nobody here writes code in markdown, but students routinely indent lines to
 * visually offset a list or a paragraph. Parsed as code, that text renders
 * monospaced and never wraps, so it overflows its container. Fenced blocks
 * (```) still work.
 */
const remarkNoIndentedCode: NonNullable<Options['remarkPlugins']>[number] =
  function () {
    const data = (
      this as unknown as {
        data: () => { micromarkExtensions?: unknown[] }
      }
    ).data()
    const extensions = (data.micromarkExtensions ??= [])
    extensions.push({ disable: { null: ['codeIndented'] } })
  }

/**
 * What raw HTML is allowed to survive.
 *
 * `rehypeRaw` turns inline HTML in the source into real elements, which is
 * wanted for the odd `<br>` or `<sup>` in a scraped course description. It is
 * also how a student-written review, or a chat answer that quotes one, could
 * carry an `<iframe>`, a `<form>`, a `<style>` overlay or an `on*` handler into
 * every reader's page. So everything `rehypeRaw` produces goes through the
 * GitHub sanitising schema next: known-safe tags and attributes only, `href`
 * limited to http(s)/mailto/relative, no scripts, no event handlers, no styles.
 *
 * Presentation is unaffected: the components below add their classes AFTER
 * sanitising, in React, so nothing here strips them. The schema also prefixes
 * any `id` with `user-content-`, which is what stops injected markup from
 * shadowing the page's own anchors.
 *
 * Order matters: sanitise has to run after raw, or it sanitises a tree the
 * raw HTML has not been parsed into yet.
 *
 * Images are removed on top of the GitHub schema, which allows them. An
 * `<img>` is a request to whatever host the markup names, which hands the
 * reader's address and user agent to whoever wrote the review, and on the
 * server React even emits a preload hint for it. No content on the site uses
 * images in markdown (checked 2026-09-11: none in reviews, course or degree
 * text, legal pages or locales), so nothing is lost.
 */
const sanitizeSchema = {
  ...defaultSchema,
  tagNames: (defaultSchema.tagNames ?? []).filter((tag) => tag !== 'img')
}

const defaultComponents: Components = {
  a: ({ node: _node, ...props }) => {
    const href = props.href
    const isExternal = href?.startsWith('http') || href?.startsWith('www.')

    // Make sure external links start with https://
    const fullHref = href?.startsWith('www.') ? `https://${href}` : href

    // Markdown is text we don't vouch for (imported course texts, student
    // feedback, AI chat answers), so outbound links are always nofollow.
    return (
      <a
        {...props}
        href={fullHref}
        className="text-primaryBlue hover:underline hover:text-primaryBlue/80"
        {...(isExternal && {
          target: '_blank',
          rel: 'nofollow noopener noreferrer'
        })}
      />
    )
  },
  ul: ({ node: _node, ...props }) => (
    <ul {...props} className="list-disc pl-6 space-y-1 my-2" />
  ),
  ol: ({ node: _node, ...props }) => (
    <ol {...props} className="list-decimal pl-6 space-y-1 my-2" />
  ),
  li: ({ node: _node, ...props }) => (
    <li {...props} className="text-muted-foreground" />
  ),
  p: ({ node: _node, ...props }) => <p {...props} className="mb-2" />,
  hr: () => <hr className="my-6 border-t-2 border-border rounded-full" />,
  pre: ({ node: _node, ...props }) => (
    <pre
      {...props}
      className="my-2 overflow-x-auto whitespace-pre-wrap break-words"
    />
  ),
  code: ({ node: _node, ...props }) => (
    <code {...props} className="break-words" />
  )
}

export function Markdown({
  children,
  className = '',
  components = {},
  headingOffset = 1,
  headingIds = false
}: MarkdownProps) {
  const mergedComponents = {
    ...defaultComponents,
    ...headingComponents(headingOffset),
    ...components
  }

  return (
    <div
      className={`prose prose-sm text-muted-foreground max-w-none break-words ${className}`}
    >
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkNoIndentedCode]}
        rehypePlugins={[
          rehypeRaw,
          [rehypeSanitize, sanitizeSchema],
          rehypeDemoteHeadings(headingOffset),
          ...(headingIds ? [rehypeHeadingIds()] : [])
        ]}
        components={mergedComponents}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}
