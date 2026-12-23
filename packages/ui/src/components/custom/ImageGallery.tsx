import * as DialogPrimitive from '@radix-ui/react-dialog'
import { ChevronLeft, ChevronRight, XIcon } from 'lucide-react'
import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode
} from 'react'
import { cn } from '../../utils'
import { DialogOverlay, DialogPortal } from '../shadcn/dialog'

export interface ImageGalleryLabels {
  /** The opened gallery's name, for screen readers. */
  title: string
  close: string
  previous: string
  next: string
  /** "Foto 2 de 3" */
  image: (position: number, total: number) => string
  /** "Ver a foto 2 de 3 em grande" */
  open: (position: number, total: number) => string
}

const HIDE_SCROLLBAR = '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto'
    : 'smooth'
}

function ArrowButton({
  side,
  label,
  onClick,
  className
}: {
  side: 'left' | 'right'
  label: string
  onClick: () => void
  className?: string
}) {
  const Icon = side === 'left' ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        // Touch screens swipe
        'absolute top-1/2 z-10 flex size-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white hover:bg-black focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-hidden pointer-coarse:hidden',
        side === 'left' ? 'left-3' : 'right-3',
        className
      )}
    >
      <Icon className="size-5" aria-hidden="true" />
    </button>
  )
}

/**
 * Photos in a 16:9 row that scrolls sideways, the next one peeking in; one
 * photo is just the photo. Any of them opens over the page, whole, where a
 * swipe, the arrows, the arrow keys or the thumbnails change it. The browser's
 * scroll snapping does the swiping. Renders nothing without images.
 */
export function ImageGallery({
  images,
  labels,
  onOpen,
  className,
  rowClassName
}: {
  images: string[]
  labels: ImageGalleryLabels
  /** `position` counts from 1. */
  onOpen?: (position: number) => void
  className?: string
  /** For the scrolling row, e.g. to reach the screen's edges on phones. */
  rowClassName?: string
}) {
  const rowRef = useRef<HTMLUListElement>(null)
  const [ends, setEnds] = useState({ start: true, end: false })
  const [openAt, setOpenAt] = useState<number | null>(null)
  // The photo last seen: where focus goes back to on close
  const lastSeenRef = useRef(0)

  if (images.length === 0) return null
  const total = images.length
  const several = total > 1

  const onRowScroll = () => {
    const row = rowRef.current
    if (!row) return
    const start = row.scrollLeft < 8
    const end = row.scrollLeft + row.clientWidth > row.scrollWidth - 8
    if (start !== ends.start || end !== ends.end) setEnds({ start, end })
  }
  const scrollRow = (direction: 1 | -1) => {
    const row = rowRef.current
    if (!row) return
    const step = row.children[1].getBoundingClientRect().left
    const first = row.children[0].getBoundingClientRect().left
    row.scrollBy({
      left: direction * (step - first),
      behavior: scrollBehavior()
    })
  }

  return (
    <div className={cn('relative', className)}>
      <ul
        ref={rowRef}
        onScroll={onRowScroll}
        className={cn(
          'flex gap-3',
          several && 'snap-x snap-mandatory overflow-x-auto py-1',
          several && HIDE_SCROLLBAR,
          several && rowClassName
        )}
      >
        {images.map((src, index) => (
          <li
            key={src}
            className={cn(
              'max-w-xl shrink-0 snap-start',
              several ? 'w-[85%]' : 'w-full'
            )}
          >
            <button
              type="button"
              aria-label={labels.open(index + 1, total)}
              onClick={() => {
                lastSeenRef.current = index
                setOpenAt(index)
                onOpen?.(index + 1)
              }}
              className="block w-full cursor-zoom-in overflow-hidden rounded-xl bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden"
            >
              {/* 16:9 here, cropped if it has to be; whole when opened */}
              <img
                src={src}
                alt=""
                // The second one peeks in from the start
                loading={index < 2 ? 'eager' : 'lazy'}
                className="aspect-video w-full object-cover"
              />
            </button>
          </li>
        ))}
      </ul>
      {several && !ends.start && (
        <ArrowButton
          side="left"
          label={labels.previous}
          onClick={() => scrollRow(-1)}
        />
      )}
      {several && !ends.end && (
        <ArrowButton
          side="right"
          label={labels.next}
          onClick={() => scrollRow(1)}
        />
      )}

      <DialogPrimitive.Root
        open={openAt !== null}
        onOpenChange={(open) => !open && setOpenAt(null)}
      >
        <DialogPortal>
          <DialogOverlay className="bg-black/90" />
          <OpenedGallery
            images={images}
            labels={labels}
            startAt={openAt ?? 0}
            onSeen={(index) => {
              lastSeenRef.current = index
            }}
            onClose={() => setOpenAt(null)}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              rowRef.current?.children[lastSeenRef.current]
                ?.querySelector('button')
                ?.focus()
            }}
          />
        </DialogPortal>
      </DialogPrimitive.Root>
    </div>
  )
}

/** Mounted only while open, so it starts at the photo that was clicked. */
function OpenedGallery({
  onCloseAutoFocus,
  ...props
}: OpenedProps & { onCloseAutoFocus: (event: Event) => void }) {
  return (
    <DialogPrimitive.Content
      aria-describedby={undefined}
      onCloseAutoFocus={onCloseAutoFocus}
      className="fixed inset-0 z-50 outline-hidden data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
    >
      <OpenedPhotos {...props} />
    </DialogPrimitive.Content>
  )
}

interface OpenedProps {
  images: string[]
  labels: ImageGalleryLabels
  startAt: number
  onSeen: (index: number) => void
  onClose: () => void
}

function OpenedPhotos({
  images,
  labels,
  startAt,
  onSeen,
  onClose
}: OpenedProps): ReactNode {
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbsRef = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(startAt)
  // Where an arrow or thumbnail is scrolling to: the photos passed on the way
  // don't count, and a second press moves on from here
  const targetRef = useRef<number | null>(null)
  const total = images.length
  const several = total > 1

  const show = (index: number) => {
    setCurrent(index)
    onSeen(index)
    thumbsRef.current?.children[index]?.scrollIntoView({
      block: 'nearest',
      inline: 'center',
      behavior: scrollBehavior()
    })
  }

  // Before paint, so it opens on the clicked photo without a slide
  useLayoutEffect(() => {
    const track = trackRef.current
    if (track) track.scrollLeft = startAt * track.clientWidth
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on open
  }, [])

  const goTo = (index: number) => {
    const track = trackRef.current
    if (!track || index < 0 || index >= total || index === current) return
    targetRef.current = index
    show(index)
    track.scrollTo({
      left: index * track.clientWidth,
      behavior: scrollBehavior()
    })
  }

  const onScroll = () => {
    const track = trackRef.current
    if (!track) return
    const position = track.scrollLeft / track.clientWidth
    if (targetRef.current !== null) {
      if (Math.abs(position - targetRef.current) < 0.05) {
        targetRef.current = null
      }
      return
    }
    const index = Math.min(total - 1, Math.max(0, Math.round(position)))
    if (index !== current) show(index)
  }
  /** The student took over: follow their scroll again. */
  const releaseTarget = () => {
    targetRef.current = null
  }
  // Wherever it stopped, even short of the target, is the photo shown
  const onScrollEnd = () => {
    releaseTarget()
    onScroll()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    goTo(current + (event.key === 'ArrowRight' ? 1 : -1))
  }
  // Beside the photo closes; on it doesn't, a swipe can end as a tap
  const onClick = (event: MouseEvent) => {
    if (!(event.target as Element).closest('img, button')) onClose()
  }

  return (
    <div
      className="flex h-full flex-col pt-16 pb-4"
      onKeyDown={onKeyDown}
      onClick={onClick}
    >
      <DialogPrimitive.Title className="sr-only">
        {labels.title}
      </DialogPrimitive.Title>
      <DialogPrimitive.Close
        aria-label={labels.close}
        className="absolute top-3 right-3 z-10 flex size-10 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white hover:bg-black focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-hidden"
      >
        <XIcon className="size-5" aria-hidden="true" />
      </DialogPrimitive.Close>

      <div className="relative min-h-0 flex-1">
        <div
          ref={trackRef}
          onScroll={onScroll}
          onScrollEnd={onScrollEnd}
          onTouchStart={releaseTarget}
          onWheel={releaseTarget}
          className={cn(
            'flex h-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden outline-hidden',
            HIDE_SCROLLBAR
          )}
        >
          {images.map((src, index) => (
            <div
              key={src}
              className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center sm:px-16"
            >
              <img
                src={src}
                alt={labels.image(index + 1, total)}
                className="max-h-full max-w-full object-contain sm:rounded-lg"
              />
            </div>
          ))}
        </div>
        {current > 0 && (
          <ArrowButton
            side="left"
            label={labels.previous}
            onClick={() => goTo(current - 1)}
          />
        )}
        {current < total - 1 && (
          <ArrowButton
            side="right"
            label={labels.next}
            onClick={() => goTo(current + 1)}
          />
        )}
      </div>

      {several ? (
        <div
          ref={thumbsRef}
          className={cn(
            'mx-auto mt-4 flex max-w-full shrink-0 gap-2 overflow-x-auto p-1',
            HIDE_SCROLLBAR
          )}
        >
          {images.map((src, index) => (
            <button
              key={src}
              type="button"
              aria-label={labels.image(index + 1, total)}
              aria-current={index === current ? 'true' : undefined}
              onClick={() => goTo(index)}
              className={cn(
                'size-12 shrink-0 cursor-pointer overflow-hidden rounded-md transition-opacity focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-hidden sm:size-16',
                index === current
                  ? 'ring-2 ring-white'
                  : 'opacity-50 hover:opacity-100'
              )}
            >
              <img src={src} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : (
        // As much room below as above
        <div className="h-12 shrink-0" />
      )}
    </div>
  )
}
