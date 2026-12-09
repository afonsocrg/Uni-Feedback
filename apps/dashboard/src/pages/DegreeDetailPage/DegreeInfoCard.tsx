import { EditableField, EditableSelect } from '@components'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AdminDegreeDetail,
  getAdminDegreeTypes,
  updateDegree
} from '@uni-feedback/api-client'
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle
} from '@uni-feedback/ui'
import { Edit3, FileText } from 'lucide-react'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'
import { DegreeEditDialog } from './DegreeEditDialog'
import { GenerateReportDialog } from './GenerateReportDialog'

interface DegreeInfoCardProps {
  degree: AdminDegreeDetail
}
export function DegreeInfoCard({ degree }: DegreeInfoCardProps) {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [isDegreeEditDialogOpen, setIsDegreeEditDialogOpen] = useState(false)
  const [isGenerateReportDialogOpen, setIsGenerateReportDialogOpen] =
    useState(false)

  const degreeId = id ? parseInt(id, 10) : 0
  // Every valid type, not only the ones this faculty already uses
  const { data: degreeTypesResponse } = useQuery({
    queryKey: ['degree-types'],
    queryFn: () => getAdminDegreeTypes(),
    enabled: !!degree
  })

  const updateMutation = useMutation({
    mutationFn: (updates: {
      name?: string
      acronym?: string
      type?: string
      description?: string | null
    }) => updateDegree(degreeId, updates),
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: ['degree-details', degreeId]
      })
      queryClient.invalidateQueries({ queryKey: ['admin-degrees'] })
      toast.success('Degree updated successfully')
    },
    onError: (error) => {
      toast.error(
        error instanceof Error ? error.message : 'Failed to update degree'
      )
    }
  })

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between">
            Degree Information
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsGenerateReportDialogOpen(true)}
              >
                <FileText className="h-4 w-4 mr-2" />
                Generate Report
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setIsDegreeEditDialogOpen(true)}
              >
                <Edit3 className="h-4 w-4 mr-2" />
                Edit All
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6">
          <div className="space-y-4">
            {/* Faculty (non-editable, clickable) - moved to top */}
            <div className="space-y-2">
              <dt className="font-medium text-sm">Faculty</dt>
              <dd>
                <Badge
                  variant="secondary"
                  className="cursor-pointer hover:bg-secondary/80"
                  onClick={() => navigate(`/faculties/${degree.facultyId}`)}
                >
                  {degree.facultyShortName} - {degree.facultyName}
                </Badge>
              </dd>
            </div>

            {degree.partners.length > 0 && (
              <div className="space-y-2">
                <dt className="font-medium text-sm">
                  Joint degree with (edited in SQL)
                </dt>
                <dd className="flex flex-wrap gap-2">
                  {degree.partners.map((partner) =>
                    partner.facultyId !== null ? (
                      <Badge
                        key={partner.institutionId}
                        variant={
                          partner.facultyId === degree.facultyId
                            ? 'destructive'
                            : 'secondary'
                        }
                        className="cursor-pointer hover:bg-secondary/80"
                        title={`${partner.simgesKey ?? 'no SIMGES key'} (${partner.source})`}
                        onClick={() =>
                          navigate(`/faculties/${partner.facultyId}`)
                        }
                      >
                        {partner.shortName} - {partner.name}
                        {/* A unit of the primary itself is bad data: the
                            primary is degrees.faculty_id, never a partner */}
                        {partner.facultyId === degree.facultyId &&
                          ' (own faculty: remove this row)'}
                      </Badge>
                    ) : (
                      <Badge
                        key={partner.institutionId}
                        variant="outline"
                        title={`${partner.simgesKey ?? 'no SIMGES key'} (${partner.source})`}
                      >
                        {partner.externalUrl ? (
                          <a
                            href={partner.externalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline"
                          >
                            {partner.name}
                          </a>
                        ) : (
                          partner.name
                        )}
                        {partner.universityName &&
                          ` (${partner.universityName})`}
                      </Badge>
                    )
                  )}
                </dd>
              </div>
            )}

            <EditableField
              label="Name"
              value={degree.name}
              onSave={(newValue) => {
                updateMutation.mutate({ name: newValue })
              }}
              disabled={updateMutation.isPending}
            />
            <EditableField
              label="Acronym"
              value={degree.acronym}
              onSave={(newValue) => {
                updateMutation.mutate({ acronym: newValue })
              }}
              disabled={updateMutation.isPending}
            />
            <EditableSelect
              label="Type"
              value={degree.type}
              options={
                degreeTypesResponse?.types.map((type) => ({
                  value: type,
                  label: type
                })) || []
              }
              onSave={(newValue) => {
                updateMutation.mutate({ type: newValue })
              }}
              disabled={updateMutation.isPending}
            />
          </div>
        </CardContent>
      </Card>

      <GenerateReportDialog
        open={isGenerateReportDialogOpen}
        onOpenChange={setIsGenerateReportDialogOpen}
        degree={degree}
      />

      <DegreeEditDialog
        degree={degree}
        open={isDegreeEditDialogOpen}
        onOpenChange={setIsDegreeEditDialogOpen}
      />
    </>
  )
}
