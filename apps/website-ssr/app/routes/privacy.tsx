import { Markdown } from '@uni-feedback/ui'
import { useLang } from '~/hooks'
import { buildMeta, metaT } from '~/utils/meta'
import { markdown as markdownEn } from '../../../../legal/privacy_policy.md'
import { markdown as markdownPt } from '../../../../legal/privacy_policy.pt.md'
import type { Route } from './+types/privacy'

export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'legal')
  return buildMeta({
    matches,
    title: t('privacy.meta_title'),
    description: t('privacy.meta_desc')
  })
}

export default function Privacy() {
  // Portuguese prevails (Section 16.4 of the Terms); the English version is a translation.
  const markdown = useLang() === 'pt' ? markdownPt : markdownEn
  return (
    <div className="min-h-full">
      <div className="mx-auto px-4 py-8 max-w-2xl">
        <Markdown className="prose-lg" headingOffset={0} headingIds>
          {markdown}
        </Markdown>
      </div>
    </div>
  )
}
