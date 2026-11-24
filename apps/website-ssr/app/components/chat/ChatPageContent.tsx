import {
  MeicFeedbackAPIError,
  deleteChat,
  getChat,
  listChats,
  type ChatScope,
  type ChatSummary
} from '@uni-feedback/api-client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router'
import type { AuthUser } from '~/context/AuthContext'
import { useAuth, useChatStream, useLang, useLocalStorage } from '~/hooks'
import { analytics, getPageName } from '~/utils/analytics'
import { STORAGE_KEYS } from '~/utils/constants'
import { getLocalePath } from '~/utils/i18n-routes'
import { getPreviousPathname } from '~/utils/navigationHistory'
import type { ChatPrefillState } from './AskChatInput'
import { ChatAccessRequestDialog } from './ChatAccessRequestDialog'
import { ChatComposer } from './ChatComposer'
import { ChatEmptyState } from './ChatEmptyState'
import { ChatLoginWall } from './ChatLoginWall'
import { ChatMessages } from './ChatMessages'
import { ChatShell } from './ChatShell'
import { ChatSidebar } from './ChatSidebar'
import { ChatQuotaWall, ChatRestingWall } from './ChatWalls'

interface ChatPageContentProps {
  /** From the URL when opening an existing conversation. */
  chatId: string | null
  /** From query params when arriving from a course, degree or faculty page. */
  scope: ChatScope | null
  /** Display name for the scope, so it can be shown before a chat exists. */
  scopeLabel?: string | null
  source:
    | 'navbar'
    | 'mobile_menu'
    | 'footer'
    | 'landing'
    | 'browse_page'
    | 'course_page'
    | 'course_page_inline'
    | 'landing_inline'
    | 'degree_page'
    | 'degree_page_prompt'
    | 'degree_page_list_end'
    | 'faq'
    | 'faculty_page'
    | 'direct'
}

export function ChatPageContent({
  chatId: initialChatId,
  scope,
  scopeLabel,
  source
}: ChatPageContentProps) {
  const { t } = useTranslation('chat')
  const lang = useLang()
  const navigate = useNavigate()
  const { isAuthenticated, isLoading: authLoading, setUser } = useAuth()

  /**
   * The question waiting on a login.
   *
   * Login is OTP in the same tab and `AuthDialog` is a dialog, so nothing
   * navigates: the question lives here in state while they sign in, and is sent
   * the moment they are through. No redirect param, no localStorage draft.
   */
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [accessOpen, setAccessOpen] = useState(false)

  const [chats, setChats] = useState<ChatSummary[]>([])
  const [activeChatId, setActiveChatId] = useState<string | null>(initialChatId)
  const [loaded, setLoaded] = useState(false)
  // null means "never chosen", which lets the first client render pick a
  // default from the viewport instead of guessing during SSR: a sidebar that
  // defaults open would cover the whole conversation on a phone.
  const [sidebarOpen, setSidebarOpen] = useLocalStorage<boolean | null>(
    STORAGE_KEYS.CHAT_SIDEBAR_OPEN,
    null
  )

  const hasContext = scope !== null
  const stream = useChatStream(activeChatId, hasContext, {
    scope,
    language: lang
  })
  const { reset, abort, title, createdChatId, answeredAt } = stream

  /**
   * The chat is off, either by the kill switch or the daily spend ceiling.
   *
   * Branching on the `code` rather than on the 403 itself. There is no coverage
   * gate any more, but there were once three different 403s rendering the same
   * wall, which is how an outage came to be reported as "we have no data about
   * your university".
   */
  const resting =
    stream.refusalCode === 'chat_resting' ||
    stream.refusalCode === 'spend_ceiling'

  useEffect(() => {
    if (resting && stream.refusalCode) {
      analytics.chat.restingShown({ code: stream.refusalCode })
    }
  }, [resting, stream.refusalCode])

  /**
   * Whether localStorage has been read yet.
   *
   * `useLocalStorage` is SSR-safe by returning its default on the first render
   * and hydrating in an effect, which means the sidebar state is briefly the
   * default for everyone. Rendering on that first frame is what made the old
   * first-use notice flash.
   *
   * The fix is not to move the notice somewhere else: it is to not decide
   * before we know. Effects run in declaration order, and the hooks above are
   * declared first, so by the time this one runs their values are settled.
   */
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])

  // `null` (never chosen) is handed straight to the sidebar, which resolves it
  // in CSS: visible from md up, hidden below. Resolving it here in an effect
  // meant every navigation rendered once with "closed" before correcting
  // itself, so the sidebar blinked shut each time a chat was opened.
  const isSidebarOpen = sidebarOpen !== false

  useEffect(() => {
    let cancelled = false
    listChats()
      .then(({ chats: loadedChats }) => !cancelled && setChats(loadedChats))
      .catch(() => undefined)
      .finally(() => !cancelled && setLoaded(true))
    return () => {
      cancelled = true
    }
  }, [])

  /**
   * Logging out does not reload the page, and the list above is fetched once
   * on mount, so without this the previous account's chats (and whichever
   * conversation was open) stayed on screen until a refresh.
   *
   * Only the signed-in to signed-out transition: the first render always reads
   * as signed out while localStorage hydrates, and that is not a logout.
   */
  const wasAuthenticated = useRef(isAuthenticated)
  useEffect(() => {
    const loggedOut = wasAuthenticated.current && !isAuthenticated
    wasAuthenticated.current = isAuthenticated
    if (!loggedOut) return
    abort()
    setChats([])
    setActiveChatId(null)
    reset([])
    if (initialChatId !== null) {
      navigate(getLocalePath('chat', lang), { replace: true })
    }
  }, [isAuthenticated, abort, reset, initialChatId, navigate, lang])

  /**
   * The top of the funnel, fired for everyone.
   *
   * This used to live inside the `listChats().then()` above, which never runs
   * for a signed-out student because `GET /chat` is a 401 and the `.catch`
   * swallowed it. The first step of a *signup* funnel was therefore missing
   * exactly the people the funnel exists to measure, and `source` went with it,
   * so entry-point discovery could only ever be seen for students who were
   * already logged in.
   *
   * Waits on both settling rather than firing on mount: `authLoading` decides
   * which funnel this arrival belongs to, and `loaded` is what makes
   * `chatCount` true rather than a zero we happened to render first. `loaded`
   * is set in the `finally`, so a 401 settles it just as a success does.
   */
  const trackedOpen = useRef(false)
  // Set by the navigation after a first answer (below). That remount is the
  // same visit continuing, not a second arrival, and counting it would add a
  // `source: 'direct'` open to the funnel for every conversation started.
  const continued = Boolean(
    (useLocation().state as { continued?: boolean } | null)?.continued
  )
  useEffect(() => {
    if (!loaded || authLoading || trackedOpen.current || continued) return
    trackedOpen.current = true
    const referrerPath = getPreviousPathname()
    analytics.chat.opened({
      source,
      hasContext,
      isAuthenticated,
      chatCount: isAuthenticated ? chats.length : null,
      referrerPath,
      referrerPage: referrerPath ? getPageName(referrerPath) : null
    })
  }, [
    loaded,
    authLoading,
    isAuthenticated,
    chats.length,
    hasContext,
    source,
    continued
  ])

  // Load an existing conversation when the URL points at one.
  //
  // `/chat/:a` and `/chat/:b` are the same route module, so switching chats
  // in the sidebar does not unmount this component and the unmount abort
  // below never runs. Without an abort here, a turn still in flight for the
  // previous chat would deliver its answer into whichever chat is on screen,
  // and its `created` event would rewrite the URL back to the old one.
  useEffect(() => {
    abort()
    if (initialChatId === null) {
      reset([])
      return
    }
    let cancelled = false
    getChat(initialChatId)
      .then((chat) => {
        if (cancelled) return
        setActiveChatId(chat.id)
        reset(
          chat.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            rating: m.rating
          }))
        )
      })
      .catch((error: unknown) => {
        if (cancelled) return
        // An id that is not theirs, or not anything: sending into it would
        // 404 on every message while the screen showed a working empty chat.
        // Any other failure (a 401 on an expired session, a network blip) is
        // left alone; the id may be perfectly good and the wall on send
        // handles the session case.
        if (error instanceof MeicFeedbackAPIError && error.status === 404) {
          navigate(getLocalePath('chat', lang), { replace: true })
        }
      })
    return () => {
      cancelled = true
    }
  }, [initialChatId, reset, abort, navigate, lang])

  // The stream names the chat after its first exchange.
  useEffect(() => {
    if (!title || activeChatId === null) return
    setChats((prev) =>
      prev.map((c) => (c.id === activeChatId ? { ...c, title } : c))
    )
  }, [title, activeChatId])

  // A turn takes seconds, so leaving mid-answer is a real case, not an edge one.
  useEffect(() => abort, [abort])

  // The list is ordered by most recent activity, and answering in an old chat
  // makes it the most recent. Without this it would keep its old position until
  // the next reload, which reads as the ordering being broken.
  useEffect(() => {
    if (!answeredAt || !activeChatId) return
    setChats((prev) => {
      const answered = prev.find((c) => c.id === activeChatId)
      if (!answered) return prev
      const stamped = { ...answered, lastMessageAt: new Date().toISOString() }
      return [stamped, ...prev.filter((c) => c.id !== activeChatId)]
    })
  }, [answeredAt, activeChatId])

  // The URL moves only when the chat exists and its first turn has fully
  // streamed. Until then the student stays on /chat and nothing has been
  // written, so a refused or failed first message leaves no trace.
  //
  // A real navigation, not `history.replaceState`. The rewrite used to skip
  // the remount that `/chat` to `/chat/:chatId` costs (a refetch of the
  // conversation already on screen), but it left React Router's own location
  // stale for the rest of the session: `useLocation()` kept saying
  // `/chat?source=...`, and the language switch built its target from that,
  // sending the student to an empty new chat in the other language. The
  // remount is the honest price. `replace` so no empty /chat is left in the
  // back stack; `continued` so the fresh mount does not count as a second
  // arrival in the funnel.
  //
  // The fresh mount loads the chat and the list itself, which is why nothing
  // here touches `chats` or `activeChatId`.
  useEffect(() => {
    if (!createdChatId || createdChatId === activeChatId) return
    navigate(`${getLocalePath('chat', lang)}/${createdChatId}`, {
      replace: true,
      state: { continued: true }
    })
  }, [createdChatId, activeChatId, lang, navigate])

  /**
   * Send, or ask them to sign in first.
   *
   * The wall goes up on the first send rather than on arrival: the question they
   * just typed is the strongest motivation this screen will ever have, and a
   * wall raised before they engage throws it away. That is only fair because the
   * requirement is stated above the composer before they type, and because
   * returning `false` here keeps what they wrote if the login does not complete.
   */
  const lastAttempt = useRef<string | null>(null)
  const send = useCallback(
    (content: string, usedSuggestion = false) => {
      if (!authLoading && !isAuthenticated) {
        setPendingQuestion(content)
        setAuthOpen(true)
        analytics.chat.loginWallShown({ hasContext, source })
        return false
      }
      lastAttempt.current = content
      stream.send(content, { usedSuggestion })
      return true
    },
    [authLoading, isAuthenticated, stream, hasContext, source]
  )

  /**
   * The session died while they were reading.
   *
   * The client already refreshed and retried, so a 401 arriving here means the
   * refresh token is gone too and they genuinely have to sign in again. Sending
   * them the same wall they saw the first time is the honest answer; the
   * alternative was a red "something went wrong" banner for what is simply an
   * expired login, with the question they typed thrown away by the stream's
   * cleanup.
   */
  useEffect(() => {
    if (stream.errorStatus !== 401) return
    setPendingQuestion(lastAttempt.current)
    setAuthOpen(true)
    analytics.chat.loginWallShown({ hasContext, source })
  }, [stream.errorStatus, hasContext, source])

  /**
   * A question asked from a course page, sent once on arrival.
   *
   * It comes in router state, never the URL (see `AskChatInput`). The state is
   * cleared before sending, so a refresh or the back button does not ask it
   * again. Signed out, `send` raises the login wall exactly as a typed question
   * would; if they close it, the question is put back in the composer instead
   * of lost.
   */
  const location = useLocation()
  const prefill = (location.state as ChatPrefillState | null)?.question
  const prefillHandled = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => {
    if (prefillHandled.current || !prefill) return
    if (!hydrated || authLoading || !loaded) return
    prefillHandled.current = true
    navigate(`${location.pathname}${location.search}`, {
      replace: true,
      state: null
    })
    if (send(prefill) === false) setDraft(prefill)
  }, [
    prefill,
    hydrated,
    authLoading,
    loaded,
    navigate,
    location.pathname,
    location.search,
    send
  ])

  const onAuthSuccess = (user: AuthUser) => {
    setUser(user)
    // The pending question is being sent below; the composer copy would
    // otherwise sit there as a duplicate.
    setDraft(null)
    setAuthOpen(false)
    if (pendingQuestion) {
      const question = pendingQuestion
      setPendingQuestion(null)
      stream.send(question, { usedSuggestion: false })
    }
  }

  const isEmptyDraft =
    activeChatId === null && stream.messages.length === 0 && !stream.isStreaming

  const startNewChat = () => {
    // Already on a new, empty chat. Navigating to /chat would do nothing
    // visible except drop the query string, and with it the course or degree
    // the student arrived scoped to. Seen on production (2026-09-20): a
    // student came from a degree page, clicked this before typing, and the
    // chat then had to ask them which degree they meant.
    if (isEmptyDraft) {
      if (!window.matchMedia('(min-width: 768px)').matches) {
        setSidebarOpen(false)
      }
      return
    }
    // From /chat itself (a first turn still in flight) the navigate below is a
    // no-op, so nothing else would stop the stream: its answer would land in
    // the fresh conversation and its `created` would move the URL to the old
    // one.
    abort()
    setActiveChatId(null)
    reset([])
    navigate(getLocalePath('chat', lang))
  }

  const removeChat = async (id: string) => {
    setChats((prev) => prev.filter((c) => c.id !== id))
    if (id === activeChatId) startNewChat()
    try {
      await deleteChat(id)
    } catch {
      // Soft delete on the server; a failure here just means it reappears on
      // the next load, which is better than blocking the UI on it.
    }
  }

  // Even the blocking states own the viewport: the chat is a surface, so a
  // student who cannot use it should not land on a half-page with no chrome.
  if (resting) {
    return (
      <ChatShell
        sidebar={null}
        sidebarOpen={false}
        onToggleSidebar={() => undefined}
      >
        <ChatRestingWall />
      </ChatShell>
    )
  }

  // Show nothing rather than the wrong thing. One empty frame is invisible; a
  // notice that appears and vanishes is not. `authLoading` is in here for the
  // same reason: the provider resolves the session in an effect, so deciding
  // logged-in versus logged-out before it settles is the same flash bug.
  if (!hydrated || authLoading) {
    return (
      <ChatShell
        sidebar={null}
        sidebarOpen={false}
        onToggleSidebar={() => undefined}
      >
        <div className="min-h-0 flex-1" />
      </ChatShell>
    )
  }

  const showEmptyState = loaded && stream.messages.length === 0

  return (
    <ChatShell
      sidebarOpen={isSidebarOpen}
      onToggleSidebar={() => setSidebarOpen(sidebarOpen === false)}
      sidebar={
        <ChatSidebar
          chats={chats}
          activeChatId={activeChatId}
          open={sidebarOpen}
          onNewChat={startNewChat}
          isEmptyDraft={isEmptyDraft}
          onSelect={(id) => {
            // Only dismiss the drawer on small screens. On desktop the sidebar
            // is part of the layout: closing it every time a chat is opened
            // would be actively hostile.
            if (!window.matchMedia('(min-width: 768px)').matches) {
              setSidebarOpen(false)
            }
            navigate(`${getLocalePath('chat', lang)}/${id}`)
          }}
          onDelete={removeChat}
          onClose={() => setSidebarOpen(false)}
        />
      }
    >
      <>
        {showEmptyState ? (
          <ChatEmptyState
            scopeLabel={scopeLabel}
            onPick={(question) => send(question, true)}
          />
        ) : (
          <ChatMessages
            chatId={activeChatId ?? 'new'}
            messages={stream.messages}
            workingTool={stream.workingTool}
          />
        )}

        {/* 401 is excluded on purpose: the dialog above is already handling it,
            and an error banner underneath would be telling the student that
            something broke while we ask them to sign in. */}
        {stream.error && stream.errorStatus !== 401 && (
          <p className="border-t border-border bg-tint-red px-5 py-2.5 text-sm text-tint-red-fg">
            {stream.error === 'error_generic'
              ? t('error_generic')
              : stream.error}
          </p>
        )}

        {stream.quotaReached ? (
          <ChatQuotaWall />
        ) : (
          <ChatComposer
            key={draft === null ? 'empty' : 'draft'}
            initialValue={draft ?? undefined}
            onSend={send}
            disabled={stream.isStreaming}
            autoFocus={showEmptyState}
            footer={
              isAuthenticated ? undefined : (
                // Stated before they type, not sprung on them at send. The
                // university-email part is the half that needs explaining,
                // because it is unusual and it excludes people, so the second
                // door sits right next to it rather than behind a rejection.
                <span className="text-xs text-muted-foreground">
                  <Trans
                    t={t}
                    i18nKey="login_required"
                    components={{
                      request: (
                        <button
                          type="button"
                          onClick={() => setAccessOpen(true)}
                          className="cursor-pointer underline underline-offset-2 hover:text-foreground"
                        />
                      )
                    }}
                  />
                </span>
              )
            }
          />
        )}

        <ChatLoginWall
          open={authOpen}
          source={source}
          question={pendingQuestion}
          onSuccess={onAuthSuccess}
          onClose={() => setAuthOpen(false)}
        />

        {/* The composer's own "Pede acesso" link. The wall carries its own
            copy of this dialog for the swap from the login form. */}
        <ChatAccessRequestDialog
          open={accessOpen}
          onOpenChange={setAccessOpen}
          source="login_wall"
          question={pendingQuestion}
        />
      </>
    </ChatShell>
  )
}
