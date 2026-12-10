import { getDegreeSchools, type DegreeSchool } from '@uni-feedback/db'
import type { JointSchool } from '~/components/degree/JointDegreeBadge'
import type { Lang } from '~/i18n/config'

/**
 * For listings: each joint degree's schools other than the row's own (by
 * faculty id or slug), as `JointDegreeBadge` shows them. Degrees taught by one school
 * get no entry (skill `joint-degrees`).
 */
export async function loadJointSchools(
  degreeIds: number[],
  lang: Lang
): Promise<
  (
    degreeId: number,
    row: { id?: number; slug?: string | null }
  ) => JointSchool[]
> {
  const byDegree = await getDegreeSchools(degreeIds)
  return (degreeId, row) =>
    (byDegree.get(degreeId) ?? [])
      .filter(
        (s) =>
          !s.faculty ||
          (s.faculty.id !== row.id &&
            (row.slug == null || s.faculty.slug !== row.slug))
      )
      .map((s) => toJointSchool(s, lang))
}

/** One school as `JointDegreeBadge` shows it */
export function toJointSchool(school: DegreeSchool, lang: Lang): JointSchool {
  if (school.faculty) {
    const f = school.faculty
    return {
      slug: f.slug,
      label: f.shortName,
      name: (lang === 'en' && f.nameEn) || f.name,
      logo: f.logo
    }
  }
  // A unit already named after its university (a campus) doesn't repeat it,
  // as in `JointDegreeNote`
  const label =
    school.universityName && !school.name.includes(school.universityName)
      ? `${school.name} (${school.universityName})`
      : school.name
  return { slug: null, label, name: label, logo: null }
}
