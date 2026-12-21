import { useQuery } from '@tanstack/react-query'
import { getPerkClaims } from '@uni-feedback/api-client'

/** The student's perk codes ("Os meus códigos"), always fresh: uses change. */
export function usePerkCodes() {
  return useQuery({
    queryKey: ['user', 'perk-codes'],
    queryFn: () => getPerkClaims(),
    staleTime: 0,
    refetchOnMount: 'always'
  })
}
