---
description: How to add and read environment variables in the website-ssr app. Three mechanisms exist (server runtime via process.env, client runtime via window.ENV, build-time via import.meta.env) and picking the wrong one means a rebuild every time you want to change a value. Use when adding a config value, a feature flag or a kill switch to website-ssr, or when a variable is not being picked up.
user-invocable: false
---

# Environment variables in `website-ssr`

Three mechanisms, and they are not interchangeable. The question that decides
between them is **who needs to read the value**, and the consequence of getting
it wrong is that changing the value later needs a full rebuild and deploy
instead of a restart.

## The decision

```
Does browser JavaScript need this value?
├── No  → process.env.X in a loader, hand it to components via loader data.   ← prefer this
└── Yes → add it to the window.ENV block in root.tsx, read window.ENV.X
```

`import.meta.env.VITE_X` is the third option and is almost never the right one.
See "Build-time" below.

## 1. Server runtime: `process.env` in a loader (default choice)

```ts
// app/root.tsx (or any route loader)
export async function loader() {
  const showChatEntryPoints = process.env.SHOW_CHAT_ENTRY_POINTS === 'true'
  return { showChatEntryPoints }
}
```

Read at request time, on the Node server, every request. Changing it needs a
**restart of the web server, not a rebuild**. The value never reaches the
browser unless you put it in the loader's return, which makes this the only
correct place for anything secret.

Loaded by `dotenv -- node server.js` in dev (from `apps/website-ssr/.env`) and
by the platform's environment in production (`node server.js`).

Components read it through a hook that pulls from root loader data. Address the
root loader by id, because `<Layout>` also wraps the error path, where a bare
`useLoaderData()` resolves to the errored leaf route instead:

```ts
export function useShowChatEntryPoints(): boolean {
  const rootData = useRouteLoaderData('root') as
    | { showChatEntryPoints?: boolean }
    | undefined
  return rootData?.showChatEntryPoints ?? false
}
```

Give the fallback the safe value, since it is what an error page gets.

**No `VITE_` prefix on these.** The prefix means "exposed to the client bundle";
a server-only variable that carries it is at best misleading.

## 2. Client runtime: the `window.ENV` block

Some values genuinely have to be in browser JS: the API base URL, the PostHog
key. Those go in the `envScript` block in `root.tsx`, which serializes them into
a `window.ENV` object in the document head:

```ts
const envScript = `window.ENV = ${JSON.stringify({
  API_BASE_URL: process.env.VITE_API_BASE_URL || 'http://localhost:3001',
  POSTHOG_KEY: process.env.VITE_PUBLIC_POSTHOG_KEY || ''
})};`
```

Note what this is doing: reading `process.env` **at render time** and shipping
the result. That is the whole trick. It is what lets the same built image run in
staging and production with different values, and it is why
`packages/api-client/src/config.ts` checks `window.ENV` *before* falling back to
`import.meta.env`.

Anything here is public. Never put a secret in this block.

## 3. Build-time: `import.meta.env.VITE_X` (avoid)

Baked into the bundle by Vite at build time. Changing the value means
rebuilding and redeploying the site. Only reach for it when the value genuinely
cannot change after a build, and prefer to give it a `window.ENV` fallback the
way `config.ts` does.

A feature flag or kill switch must never live here: a switch that needs a build
is not a switch.

## Adding a new variable: the checklist

- [ ] Decide server-only vs client, using the tree above.
- [ ] Add it to `apps/website-ssr/.env.example` with a comment saying which
      mechanism it uses and what the safe default is. Do this even for a local
      experiment; the example file is the only map of what exists.
- [ ] Add it to your own `apps/website-ssr/.env`.
- [ ] Add it wherever production environments are configured.
- [ ] If the API has a related variable, **give them different names** unless
      they genuinely must always hold the same value. Same name implies "these
      must match", so it makes a legitimate difference look like a bug. Name
      each after what it decides, cross-reference them in both `.env.example`
      files, and say which is authoritative.

## Worked example: the chat switches

Two variables, in two apps, with **deliberately different names**:

| Variable | App | Decides |
| --- | --- | --- |
| `CHAT_ENABLED` | `apps/api` | Whether answers are generated and money is spent. Defaults to `false`: an environment nobody configured should not be running a paid model. |
| `SHOW_CHAT_ENTRY_POINTS` | `apps/website-ssr` | Whether the site advertises the chat: navbar chip, footer link, mobile drawer, and the "ask about this" buttons on course, degree, faculty and browse pages (all gated inside `AskChatButton`, so no page can acquire a button that outlives the switch). |

They started with the same name, and that was the mistake. A shared name implies
they must match, and they must not. Every combination is legitimate:

| API | Website | Meaning |
| --- | --- | --- |
| off | off | Fully dark. Pre-launch. |
| on | off | **Soft launch.** The chat really works at `/chat`, so it can be used for real, but nothing points at it. This is how you test in production before announcing. |
| on | on | Live. |
| off | on | **An incident.** You bounce the API and leave the website alone; anyone following a link gets the honest resting screen. This is the ordinary case, and under a shared name it looked like a misconfiguration. |

`/chat` itself is never gated by the website flag. Someone with a bookmark gets
the resting screen ("the chat is having a night off") rather than a 404 claiming
it never existed. The variable is named after entry points precisely so nobody
expects it to hide the route.

**Do not wire them together.** An earlier version had the website *fetch* the
flag from the API so there would be a single source of truth. That put an HTTP
call on the critical path of every page render to decide whether to draw a link,
turning a slow API into a slow homepage, and what it bought was cosmetic:
switching the API off already gives students the resting screen on its own.

## The `.env` trap in dev (read this before debugging a flag)

**Changing a variable that already exists in `.env` has no effect until you kill
and restart the dev server.** Adding a brand new one, confusingly, works
immediately. Measured on this project, not assumed:

| Action | Picked up without a manual restart? |
| --- | --- |
| Add `FOO=alpha` to `.env` | **Yes** |
| Change it to `FOO=beta` | **No.** Still reads `alpha`, indefinitely |
| Delete it | No |

Why: `dotenv` never overwrites a key already present in `process.env`. Vite
restarts the dev server when `.env` changes and `dotenv` runs again, so a *new*
key gets set, but an existing one is left alone because it is already there.
Waiting does not help, and neither does touching the file that reads it. Only a
real restart of `node server.js` clears it.

The trap is the asymmetry: the first time you add a flag it appears to work, so
you conclude `.env` is live-reloaded, and then you spend an afternoon wondering
why toggling it does nothing.

**The API is worse and simpler**: it never re-reads `.env` at all, for new keys
or changed ones. Always restart it.

So, everywhere, for both apps: **change the variable, then bounce the service.**
Never "edit a file and refresh".
