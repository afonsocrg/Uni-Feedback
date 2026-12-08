---
name: Design Tokens & Theming
description: The 3-tier color/theming token system for the website (packages/ui/src/style.css), the rule that components use semantic tokens (never raw hex or gray-* scales), how dark mode works, and how to migrate hardcoded colors. Use when adding colors, styling components, working on dark mode, or touching style.css.
user-invocable: false
---

# Design Tokens & Theming

Uni Feedback's colors flow through **three tiers**. The single source of truth
is `packages/ui/src/style.css` (imported everywhere via `@uni-feedback/ui/style.css`).

```
TIER 1 Primitives  → raw hex/oklch. The ONLY place raw values live.
TIER 2 Semantic    → roles (what a color MEANS), defined per theme in
                     :root (light) and .dark. Components use THESE.
TIER 3 @theme      → registers semantic tokens as Tailwind utilities
                     (bg-primary, text-rating, bg-tint-blue, …).
```

## The rule

**Components reference Tier-2 tokens only** — via the Tailwind utilities. Never
hard-code a hex (`#23729f`), and never use a raw palette scale (`text-gray-600`,
`bg-yellow-100`) for anything that should theme. Raw `gray-*` does **not** flip
in dark mode; semantic tokens do.

Need a new color? Add a semantic token to `style.css` first (light + dark),
then use its utility. Don't reach for a raw scale.

## How dark mode works

- `.dark` is applied to `<html>` by a no-flash inline script (`THEME_INIT_SCRIPT`
  in `app/utils/theme.ts`) before first paint, and managed by `ThemeProvider`
  (`app/providers/ThemeProvider.tsx`). Preference (`light`/`dark`/`system`) is in
  localStorage (`uf-theme`); the resolved value is mirrored to a cookie so SSR
  paints the right class (see the root loader in `app/root.tsx`).
- Because Tier-3 uses `@theme inline`, utilities emit `var(--token)` directly, so
  redefining a semantic token under `.dark` flips every component automatically —
  **no component edits needed**. Add both light and dark values for any new token.
- Toggle UI: `ThemePreferenceControl` in `app/components/layout/PreferenceControls.tsx`.
  It is an inline segmented control (light / dark / system), rendered in the three
  surfaces you open on purpose: the header's `AccountMenu`, the `MobileDrawer`, and
  the `LandingFooter`. It is deliberately **not** a standalone button in the navbar
  any more, since theme is a set-once preference and the bar was overcrowded.
  `LanguagePreferenceControl` lives beside it and follows the same rule.

## Semantic token catalogue

Surfaces/text/lines (shadcn base): `background`, `foreground`, `card`,
`popover`, `secondary`, `muted`, `muted-foreground`, `accent`, `border`,
`input`, `ring`, `primary`, `destructive`.

Uni-Feedback additions:
- **Logo tile**: `bg-logo-tile` behind school logos (`SchoolLogo`). Light in both
  themes (white; `oklch(0.93)` in dark) because logos are drawn for light backgrounds
  and transparent ones would vanish on a dark card.
- **Brand**: `--brand` → `bg-primaryBlue` / `text-primaryBlue` (kept that name so
  existing usages work; now themeable). Also `bg-brand`. In dark mode this is a
  **text-weight** blue (`--brand-350`, ~5.7:1 on cards), and `--primary` points at
  the same value.
- **Brand solid**: `bg-brand-solid` for **filled** brand surfaces that carry white
  text (buttons, active chips, checkboxes, progress bars). Same as brand in light;
  in dark it stays the deeper `--brand-400` so white labels keep their contrast and
  big blue areas don't glare. Rule: blue *text, borders, rings, low-opacity tints*
  (`bg-primary/10`) use `primaryBlue`/`primary`; a *solid* blue background uses
  `bg-brand-solid`. Never `bg-primary`/`bg-primaryBlue` without an opacity.
- **Rating**: `text-rating` (gold star), `bg-rating-track` (empty star).
- **Today**: `bg-today` / `text-today`, the "today" marker on timelines (the Ingresso
  page's application rounds). Orange, lighter in dark mode.
- **FNAC**: `text-fnac` / `bg-fnac`.
- **WhatsApp**: `bg-whatsapp` / `hover:bg-whatsapp-hover` (the invite/share CTA
  button). Same green hue in both themes for recognition, but **dark mode dims
  it** (`--whatsapp-dark-500/600`) to cut glare/halation on dark surfaces — it's
  not fully brand-fixed. Use `text-white` on it (white-on-colored CTA).
- **Status (solid)**: `bg-success`/`text-success-foreground`, `warning`, `info`
  (+ `destructive`).

**Brand-fixed tokens** (like WhatsApp): a few tokens are intentionally the same
in light and dark because they encode an external brand's color. Still wire them
through all 3 tiers — just point the `.dark` semantic value at the same primitive
as light, and add a comment saying it's brand-fixed on purpose.
- **Tint scale (soft badges)**: `bg-tint-{hue}` + `text-tint-{hue}-fg` +
  `border-tint-{hue}-border` for 12 hues (red, orange, amber, yellow, lime,
  green, cyan, blue, indigo, violet, purple, gray). **One shared system** that
  workload ratings, status badges, and category chips all map onto.

Live reference: the `/design` route (`app/routes/design.tsx`) renders every
token in both themes.

## Migration (in progress)

Foundation (tokens + dark-mode plumbing + `/design`) is done, and the neutral
sweep is **complete** across `packages/ui` and `apps/website-ssr` — all `gray-*`
and surface `bg-white` usages moved to tokens, component group by component group.

**Mapping used** (apply the same for any new code): gray-900/800/700 text →
`text-foreground`; gray-600/500/400/300 text → `text-muted-foreground`;
gray-50/100/200/300 bg → `bg-muted`; gray borders → `border-border`; surface
`bg-white` → `bg-card` (or `bg-background` for page/input surfaces).

**Intentionally left as raw color** (do NOT "fix" these):
- `BubbleMenuBar` — a deliberately dark floating editor toolbar (same in both themes).
- Brand-primary buttons' `text-white`, and gold rank badges (`bg-yellow-500`) — correct on their colored fills.
- White-on-colored CTAs (announcement banner, giveaway promo button).
- `GiveawayRecapChart` recharts inline colors (series/grid/axis hex) — **open
  follow-up**: theming charts needs passing themed values into recharts, not CSS classes.

**Pending (owner's uncommitted files at time of sweep):** `routes/profile.tsx` and
`components/giveaway/GiveawayTab.tsx` still have a few `gray-*` — apply the mapping
above when finishing that work.

Migrating is a near find/replace: light token values were chosen to match the
current colors, so the light-mode look is unchanged — you're just unlocking dark mode.

## Adding a token (checklist)

1. Add the primitive (Tier 1) if it's a genuinely new raw color.
2. Add the semantic token in **both** `:root` and `.dark` (Tier 2).
3. Register it in the `@theme inline` block (Tier 3) as `--color-<name>`.
4. Use the generated utility in components. Add it to `/design` if broadly useful.
