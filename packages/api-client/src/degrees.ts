import { type DegreeSearchResponse, type SearchDegreesParams } from './types'
import { apiGet } from './utils'

export async function searchDegrees(
  params: SearchDegreesParams
): Promise<DegreeSearchResponse> {
  const queryString = Object.entries(params)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
    .join('&')

  return apiGet<DegreeSearchResponse>(
    `/degrees/search${queryString ? `?${queryString}` : ''}`,
    { requiresAuth: false }
  )
}
