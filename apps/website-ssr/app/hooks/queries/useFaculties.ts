import { useQuery } from '@tanstack/react-query'
import {
  getFaculties,
  getFacultyDegreeOptions,
  getFacultyDetails
} from '@uni-feedback/api-client'
import { infrequentDataConfig } from './config'

export function useFaculties() {
  return useQuery({
    queryKey: ['faculties'],
    queryFn: () => getFaculties(),
    ...infrequentDataConfig
  })
}

export function useFacultyDetails(facultyId: number | null) {
  return useQuery({
    queryKey: ['faculties', facultyId],
    queryFn: () => (facultyId ? getFacultyDetails(facultyId) : null),
    enabled: !!facultyId,
    ...infrequentDataConfig
  })
}

/** The options of a degree dropdown. */
export function useFacultyDegreeOptions(facultyId: number | null) {
  return useQuery({
    queryKey: ['faculties', facultyId, 'degree-options'],
    queryFn: () => {
      if (!facultyId) {
        return Promise.resolve([])
      }
      return getFacultyDegreeOptions(facultyId)
    },
    ...infrequentDataConfig
  })
}
