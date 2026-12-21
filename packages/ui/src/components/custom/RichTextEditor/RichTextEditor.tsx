import { Placeholder } from '@tiptap/extensions'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import * as React from 'react'
import { Markdown, type MarkdownStorage } from 'tiptap-markdown'
import { cn } from '../../../utils'
import { BubbleMenuBar } from './BubbleMenuBar'
import { MenuBar } from './MenuBar'
import type { ToolbarFormat } from './toolbarItems'

// tiptap v3 types `editor.storage` by augmentation, which tiptap-markdown
// doesn't ship
declare module '@tiptap/core' {
  interface Storage {
    markdown: MarkdownStorage
  }
}

export interface RichTextEditorProps {
  value?: string
  onChange?: (value: string) => void
  placeholder?: string
  className?: string
  minHeight?: string
  disabled?: boolean
  /** Inline toolbar pinned above the text, always visible. */
  showToolbar?: boolean
  /** Floating menu that pops up over a text selection. */
  showBubbleMenu?: boolean
  /** Fired when a formatting control is used, from either menu. */
  onFormat?: (format: ToolbarFormat, source: 'toolbar' | 'bubble') => void
}

export function RichTextEditor({
  value = '',
  onChange,
  placeholder = 'What should others know about this course?',
  className,
  minHeight = '150px',
  disabled = false,
  showToolbar = false,
  showBubbleMenu = false,
  onFormat
}: RichTextEditorProps) {
  // Values passed to `onChange` that haven't come back through `value` yet
  const pendingValues = React.useRef<string[]>([])

  const editor = useEditor({
    immediatelyRender: false,
    // Never re-render per transaction: text inserted by a script, character by
    // character without a pause, then hits React's nested update limit (error
    // #185). The toolbars subscribe to what they need in `useToolbarItems`.
    shouldRerenderOnTransaction: false,
    extensions: [
      StarterKit.configure({
        heading: {
          levels: [2, 3]
        },
        // Not offered in the toolbar, and new to StarterKit in v3
        link: false,
        underline: false
      }),
      Placeholder.configure({
        placeholder,
        // `before:text-sm` keeps the hint quieter than what the student types,
        // and matches the pre-hydration placeholder below.
        emptyEditorClass:
          'before:content-[attr(data-placeholder)] before:text-sm before:text-muted-foreground before:float-left before:h-0 before:pointer-events-none'
      }),
      Markdown.configure({
        html: false,
        transformPastedText: true,
        transformCopiedText: true
      })
    ],
    content: value,
    editable: !disabled,
    onUpdate: ({ editor }) => {
      if (!onChange) return
      const markdown = editor.storage.markdown.getMarkdown()
      pendingValues.current.push(markdown)
      onChange(markdown)
    },
    editorProps: {
      attributes: {
        class: cn(
          'prose prose-sm max-w-none focus:outline-none',
          'text-base text-muted-foreground',
          '[&_h2]:text-base [&_h2]:font-bold [&_h2]:text-foreground [&_h2]:mt-2 [&_h2]:mb-1',
          '[&_h3]:text-sm [&_h3]:font-bold [&_h3]:text-foreground [&_h3]:mt-2 [&_h3]:mb-1',
          '[&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-0.5 [&_ul]:my-1',
          '[&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-0.5 [&_ol]:my-1',
          '[&_li]:text-muted-foreground',
          '[&_p]:mb-1'
        )
      }
    }
  })

  // Update editor content when value changes externally. During fast input
  // `value` can lag behind the editor; that is our own change coming back, and
  // applying it would erase what was typed since.
  React.useEffect(() => {
    const echo = pendingValues.current.lastIndexOf(value)
    if (echo !== -1) {
      pendingValues.current.splice(0, echo + 1)
      return
    }

    pendingValues.current = []
    if (editor && value !== editor.storage.markdown.getMarkdown()) {
      editor.commands.setContent(value, { emitUpdate: false })
    }
  }, [editor, value])

  // Update editable state when disabled changes
  React.useEffect(() => {
    if (editor) {
      editor.setEditable(!disabled)
    }
  }, [editor, disabled])

  return (
    <div
      className={cn(
        'w-full border rounded-md bg-background overflow-hidden',
        disabled && 'opacity-50 cursor-not-allowed',
        className
      )}
    >
      {editor ? (
        <div
          className="cursor-text"
          style={{ minHeight }}
          onClick={() => editor.chain().focus().run()}
        >
          {showToolbar && !disabled && (
            <MenuBar
              editor={editor}
              onFormat={(format) => onFormat?.(format, 'toolbar')}
            />
          )}
          {showBubbleMenu && !disabled && (
            <BubbleMenuBar
              editor={editor}
              onFormat={(format) => onFormat?.(format, 'bubble')}
            />
          )}
          <EditorContent editor={editor} className="p-3" />
        </div>
      ) : (
        <div
          className="p-3 text-sm text-muted-foreground"
          style={{ minHeight }}
        >
          {placeholder}
        </div>
      )}
    </div>
  )
}
