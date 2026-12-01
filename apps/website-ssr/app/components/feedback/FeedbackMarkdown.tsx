import { Markdown } from '@uni-feedback/ui'

interface FeedbackMarkdownProps {
  children: string
}

export function FeedbackMarkdown({ children }: FeedbackMarkdownProps) {
  return (
    <Markdown
      components={{
        // Keys are the rendered tags: Markdown demotes `#` to h2 by default.
        h2: ({ node: _node, ref: _ref, ...props }) => (
          <h2
            {...props}
            className="text-xl font-semibold text-foreground mt-4 mb-3"
          />
        ),
        h3: ({ node: _node, ref: _ref, ...props }) => (
          <h3
            {...props}
            className="text-lg font-semibold text-foreground mt-3 mb-2"
          />
        ),
        h4: ({ node: _node, ref: _ref, ...props }) => (
          <h4
            {...props}
            className="text-lg font-semibold text-foreground mt-2 mb-1"
          />
        )
      }}
    >
      {children}
    </Markdown>
  )
}
