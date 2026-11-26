/**
 * A small tag on a listing entry's secondary line, next to the acronym.
 *
 * Used for facts that qualify an entry without being its identity: the term a
 * course runs in, or that it is a known elective. Muted and uppercase so a
 * column of them stays quiet enough to repeat down a whole listing.
 */
export function RowTag({
  label,
  title
}: {
  label: string
  /** A tooltip, for a tag that shortens a longer list ("+3") */
  title?: string
}) {
  return (
    <span
      title={title}
      className="max-w-full flex-shrink-0 truncate rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground"
    >
      {label}
    </span>
  )
}
