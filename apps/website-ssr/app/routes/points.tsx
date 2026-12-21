import { Info, PenSquare, Trophy, Users, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { useLang, useShowPerksEntryPoints } from '~/hooks'
import { loadPerkThresholds } from '~/lib/perks.server'
import { analytics, getPageName } from '~/utils/analytics'
import {
  FEEDBACK_CATEGORIES,
  type FeedbackCategoryKey
} from '~/utils/constants'
import { getLocalePath, getReviewPath } from '~/utils/i18n-routes'
import { buildMeta, metaT } from '~/utils/meta'
import type { Route } from './+types/points'

export function meta({ location, matches }: Route.MetaArgs) {
  const t = metaT(location, 'legal')
  return buildMeta({
    matches,
    title: t('points.meta_title'),
    description: t('points.meta_desc')
  })
}

/** The perks thresholds; no query while the links to perks are off. */
export async function loader() {
  return { thresholds: await loadPerkThresholds() }
}

function EarnLine({
  icon: Icon,
  title,
  value,
  children
}: {
  icon: LucideIcon
  title: string
  value: string
  children: ReactNode
}) {
  return (
    <li className="flex gap-4">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted">
        <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
      </div>
      <div className="text-muted-foreground">
        <h3 className="mb-1 text-lg font-semibold text-foreground">
          {title} <span className="text-primaryBlue">{value}</span>
        </h3>
        {children}
      </div>
    </li>
  )
}

export default function PointsPage({ loaderData }: Route.ComponentProps) {
  const { thresholds } = loaderData
  const { t } = useTranslation('legal')
  const { t: tFeedback } = useTranslation('feedback')
  const lang = useLang()
  const showPerksEntryPoints = useShowPerksEntryPoints()

  const categoryLabels: Record<
    FeedbackCategoryKey,
    { title: string; description: string }
  > = {
    teaching: {
      title: tFeedback('categories.teaching.title'),
      description: tFeedback('categories.teaching.description')
    },
    assessment: {
      title: tFeedback('categories.assessment.title'),
      description: tFeedback('categories.assessment.description')
    },
    materials: {
      title: tFeedback('categories.materials.title'),
      description: tFeedback('categories.materials.description')
    },
    tips: {
      title: tFeedback('categories.tips.title'),
      description: tFeedback('categories.tips.description')
    }
  }

  return (
    <div className="container mx-auto px-4 py-16 md:py-18">
      <div className="mx-auto max-w-3xl">
        {/* Hero */}
        <div className="mb-12">
          <h1 className="mb-4 text-3xl font-semibold md:text-4xl">
            {t('points.page_title')}
          </h1>
          <p className="text-muted-foreground">
            <span className="text-lg font-semibold">
              {t('points.intro_highlight')}
            </span>
            <br />
            {t('points.intro_rest')}
          </p>
        </div>

        {/* How You Earn Points */}
        <section className="mb-16">
          <h2 className="mb-8 text-2xl font-semibold">
            {t('points.how_to_earn')}
          </h2>

          <ul className="space-y-8">
            <EarnLine
              icon={PenSquare}
              title={t('points.earn_feedback_title')}
              value={t('points.earn_feedback_value')}
            >
              <p>
                <Trans
                  i18nKey="points.earn_feedback_desc"
                  ns="legal"
                  components={[
                    <Link
                      key="guidelines"
                      to={getLocalePath('guidelines', lang)}
                      className="font-medium underline hover:text-foreground"
                    />
                  ]}
                />
              </p>
              <p className="mt-2">
                <Trans
                  i18nKey="points.give_feedback_cta"
                  ns="legal"
                  components={[
                    <Link
                      key="review"
                      to={getReviewPath(lang, 'points')}
                      className="font-medium text-primary hover:underline"
                      onClick={() => {
                        analytics.navigation.feedbackFormLinkClicked({
                          source: 'points_page',
                          referrerPage: getPageName(window.location.pathname)
                        })
                      }}
                    />
                  ]}
                />
              </p>
            </EarnLine>
            <EarnLine
              icon={Trophy}
              title={t('points.earn_bonus_title')}
              value={t('points.earn_bonus_value')}
            >
              <p>{t('points.earn_bonus_desc')}</p>
            </EarnLine>
            <EarnLine
              icon={Users}
              title={t('points.earn_invite_title')}
              value={t('points.earn_invite_value')}
            >
              <p>
                <Trans
                  i18nKey="points.earn_invite_desc"
                  ns="legal"
                  components={[
                    <Link
                      key="profile"
                      to={getLocalePath('profile', lang)}
                      className="font-medium text-primary hover:underline"
                    />
                  ]}
                />
              </p>
            </EarnLine>
          </ul>

          {/* Profile points and giveaway entries are not the same thing. Say
              so here, next to how points are earned, not only on the rules. */}
          <div className="mt-8 flex items-start gap-3 rounded-xl border border-tint-amber-border bg-tint-amber p-4">
            <Info className="mt-0.5 size-5 shrink-0 text-tint-amber-fg" />
            <p className="text-sm text-tint-amber-fg">
              <Trans
                i18nKey="points.giveaway_school_year_note"
                ns="legal"
                components={[
                  <Link
                    key="giveaway"
                    to={getLocalePath('giveaway', lang)}
                    className="font-medium underline"
                  />
                ]}
              />
            </p>
          </div>

          <div className="mt-8 text-center">
            <p className="text-muted-foreground">
              <Trans
                i18nKey="points.check_points"
                ns="legal"
                components={[
                  <Link
                    to={getLocalePath('profile', lang)}
                    className="font-medium text-primary hover:underline"
                  />
                ]}
              />
            </p>
          </div>
        </section>

        {/* What points are for: perks (links to how perks work, Q30) */}
        {showPerksEntryPoints && (
          <section className="mb-16">
            <h2 className="mb-4 text-2xl font-semibold">
              {t('points.perks_title')}
            </h2>
            <p className="text-muted-foreground">
              <Trans
                i18nKey="points.perks_desc"
                ns="legal"
                components={[
                  <Link
                    key="perks"
                    to={getLocalePath('perks', lang)}
                    onClick={() =>
                      analytics.perks.entryPointClicked({
                        source: 'points_page'
                      })
                    }
                    className="font-medium text-primary hover:underline"
                  />,
                  <Link
                    key="how"
                    to={getLocalePath('perks-how', lang)}
                    className="font-medium text-primary hover:underline"
                  />
                ]}
              />
            </p>
            {thresholds.length > 0 && (
              <p className="mt-3 text-muted-foreground">
                {t('points.perks_thresholds', {
                  count: thresholds.length,
                  first: thresholds[0],
                  last: thresholds[thresholds.length - 1]
                })}
              </p>
            )}
            <p className="mt-3 text-muted-foreground">
              {t('points.perks_window')}
            </p>
          </section>
        )}

        {/* Feedback Categories */}
        <section id="feedback-categories" className="mb-16">
          <h2 className="mb-2 text-2xl font-semibold">
            {t('points.categories_title')}
          </h2>
          <p className="mb-8 text-muted-foreground">
            {t('points.categories_desc')}
          </p>

          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
            {FEEDBACK_CATEGORIES.map((category) => (
              <div key={category.key} className="flex gap-4">
                <div className="flex size-12 shrink-0 items-center justify-center rounded-lg bg-muted">
                  <category.icon className="size-6 text-muted-foreground" />
                </div>
                <div>
                  <h3 className="font-semibold">
                    {categoryLabels[category.key].title}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {categoryLabels[category.key].description}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Contact CTA */}
        <div className="border-t pt-8">
          <p className="text-muted-foreground text-sm">
            <Trans
              i18nKey="points.questions"
              ns="legal"
              components={[
                <a
                  href="mailto:afonso@uni-feedback.com"
                  className="font-medium text-primary hover:underline"
                />
              ]}
            />
          </p>
        </div>
      </div>
    </div>
  )
}
