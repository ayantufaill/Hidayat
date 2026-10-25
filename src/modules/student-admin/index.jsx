import { Routes, Route, useNavigate, useParams } from 'react-router-dom'
import { StudentSearch } from './StudentSearch'
import { StudentProfile } from './StudentProfile'
import { BulkStudentUpdate } from './BulkStudentUpdate'
import { Tabs, PageWrapper, PageHeader } from '../../shared/ui'

function StudentAdminHome() {
  const navigate = useNavigate()

  const tabItems = [
    {
      label: 'Search & Manage',
      content: <StudentSearch onSelectStudent={s => navigate(`/student-admin/${s.id}`)} />,
    },
    {
      label: 'Bulk Operations',
      content: <BulkStudentUpdate onComplete={() => {}} />,
    },
  ]

  return (
    <PageWrapper>
      <PageHeader title="Student Administration" subtitle="Manage student records and enrollments" />
      <Tabs items={tabItems} />
    </PageWrapper>
  )
}

function StudentProfileRoute() {
  const { studentId } = useParams()
  const navigate = useNavigate()

  return (
    <PageWrapper>
      <PageHeader title="Student Profile" subtitle="Manage student record, enrollments, and status" />
      <StudentProfile
        student={{ id: studentId }}
        onBack={() => navigate('/student-admin')}
        onStatusChange={() => {}}
      />
    </PageWrapper>
  )
}

export default function StudentAdminModule() {
  return (
    <Routes>
      <Route path=":studentId" element={<StudentProfileRoute />} />
      <Route index element={<StudentAdminHome />} />
    </Routes>
  )
}
