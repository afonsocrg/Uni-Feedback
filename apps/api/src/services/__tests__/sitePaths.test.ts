import {
  getCoursePath,
  getDegreeAdmissionPath,
  getDegreeCareersPath,
  getDegreeCoursesPath,
  getDegreePath,
  getFacultyAdmissionsPath,
  getFacultyFeesPath,
  getFacultyPath,
  getSiteUrl,
  getUniversityPath,
  siteEntityType,
  stripLangPrefix
} from '@uni-feedback/utils'
import { describe, expect, it } from 'vitest'

/**
 * The shared page paths (@uni-feedback/utils, sitePaths.ts) the chat links
 * with. The expected paths are the slugs in the site's route-map.ts: if a route
 * changes there, these must change with it.
 */
describe('site paths', () => {
  it('builds Portuguese and English resource paths like the site routes', () => {
    expect(getCoursePath('pt', 12)).toBe('/cadeiras/12')
    expect(getCoursePath('en', 12)).toBe('/en/courses/12')
    expect(getFacultyPath('pt', 'ist')).toBe('/ist')
    expect(getFacultyPath('en', 'ist')).toBe('/en/ist')
    expect(getDegreePath('pt', 'ist', 'leic-a')).toBe('/ist/leic-a')
    expect(getDegreePath('en', 'ist', 'leic-a')).toBe('/en/ist/leic-a')
    expect(getDegreeCoursesPath('pt', 'ist', 'leic-a')).toBe(
      '/ist/leic-a/cadeiras'
    )
    expect(getDegreeCoursesPath('en', 'ist', 'leic-a')).toBe(
      '/en/ist/leic-a/courses'
    )
    expect(getDegreeAdmissionPath('pt', 'ist', 'leic-a')).toBe(
      '/ist/leic-a/ingresso'
    )
    expect(getDegreeAdmissionPath('en', 'ist', 'leic-a')).toBe(
      '/en/ist/leic-a/admission'
    )
    expect(getDegreeCareersPath('pt', 'ist', 'leic-a')).toBe(
      '/ist/leic-a/saidas-profissionais'
    )
    expect(getDegreeCareersPath('en', 'ist', 'leic-a')).toBe(
      '/en/ist/leic-a/careers'
    )
    expect(getFacultyFeesPath('pt', 'ist')).toBe('/ist/propinas')
    expect(getFacultyFeesPath('en', 'ist', 'mestrados')).toBe(
      '/en/ist/tuition-fees#mestrados'
    )
    expect(getFacultyAdmissionsPath('pt', 'nova-sbe')).toBe(
      '/nova-sbe/candidaturas'
    )
    expect(getFacultyAdmissionsPath('en', 'nova-sbe')).toBe(
      '/en/nova-sbe/admissions'
    )
    expect(getUniversityPath('pt', 'ulisboa')).toBe('/unis/ulisboa')
    expect(getUniversityPath('en', 'ulisboa')).toBe('/en/unis/ulisboa')
  })

  it('joins an origin and a path without doubling slashes', () => {
    expect(getSiteUrl('https://uni-feedback.com/', '/en/ist')).toBe(
      'https://uni-feedback.com/en/ist'
    )
  })

  it('strips only a leading /en segment', () => {
    expect(stripLangPrefix('/en/ist/leic-a')).toBe('/ist/leic-a')
    expect(stripLangPrefix('/en')).toBe('/')
    expect(stripLangPrefix('/engenharia')).toBe('/engenharia')
    expect(stripLangPrefix('/ist')).toBe('/ist')
  })

  it('tells course, degree and faculty links apart in either language', () => {
    const site = 'https://uni-feedback.com'
    expect(siteEntityType(`${site}/cadeiras/12`)).toBe('course')
    expect(siteEntityType(`${site}/en/courses/12`)).toBe('course')
    expect(siteEntityType(`${site}/ist/leic-a`)).toBe('degree')
    expect(siteEntityType(`${site}/en/ist/leic-a`)).toBe('degree')
    expect(siteEntityType(`${site}/ist`)).toBe('faculty')
    // The case the old check got wrong: two segments, but a faculty.
    expect(siteEntityType(`${site}/en/ist`)).toBe('faculty')
    expect(siteEntityType('/en/ist/')).toBe('faculty')
  })
})
