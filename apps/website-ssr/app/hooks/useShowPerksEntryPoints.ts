import { useRouteLoaderData } from 'react-router'

/**
 * Should the site point at the perks pages? Gates the links to them (footer,
 * `/pontos`), so the code can be on main and in production before the launch.
 *
 * `SHOW_PERKS_ENTRY_POINTS` in this server's environment, read by the root
 * loader like `useShowChatEntryPoints` (which explains the mechanism): turning
 * it on is a restart, not a rebuild. The pages themselves are never gated:
 * they are noindex, and partners and testers open them by URL.
 */
export function useShowPerksEntryPoints(): boolean {
  const rootData = useRouteLoaderData('root') as
    | { showPerksEntryPoints?: boolean }
    | undefined
  return rootData?.showPerksEntryPoints ?? false
}
