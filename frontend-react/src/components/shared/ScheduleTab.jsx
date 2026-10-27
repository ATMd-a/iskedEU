import { useState, useEffect, memo } from 'react'
import API from '../../api'
import { Calendar } from 'lucide-react'
import ScheduleReportView from './ScheduleReportView'

// Secretary's Schedule Report tab — fetches this department's own runs and
// hands the data to the shared ScheduleReportView. The admin side (Reports
// > Schedule in AdminDashboard.jsx) renders the same ScheduleReportView
// directly, fed from its own all-departments data plus a department filter.
function ScheduleTab({ dept }) {
  const [runs, setRuns] = useState([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const fetchRuns = async () => {
      try {
        setLoading(true)
        const res = await API.get(`/dept/${dept}/schedule/runs`)
        setRuns(res.data || [])
      } catch (err) {
        console.error("Failed to fetch schedule runs", err)
      } finally {
        setLoading(false)
      }
    }
    fetchRuns()
  }, [dept])

  const latestRun = runs.length > 0 ? runs[0] : null

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[400px]">
        <div className="text-gray-500 animate-pulse flex flex-col items-center">
          <Calendar className="w-10 h-10 mb-4 opacity-50" />
          Loading Schedule Data...
        </div>
      </div>
    )
  }

  if (!latestRun) {
    return (
      <div className="flex flex-col items-center justify-center h-[400px] text-gray-500 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
        <Calendar className="w-16 h-16 mb-4 opacity-30" />
        <h2 className="text-xl font-semibold text-gray-700 dark:text-gray-300">No Schedule Available</h2>
        <p className="mt-2 text-sm text-gray-500">Please generate a schedule from the Scheduler tab first.</p>
      </div>
    )
  }

  return (
    <ScheduleReportView
      subtitle={`${latestRun.semester} (Generated ${new Date(latestRun.created_at).toLocaleDateString()})`}
      assignments={latestRun.assignments || []}
      crossDeptAssignments={latestRun.cross_dept_assignments || []}
      roomsUsedByOthers={latestRun.rooms_used_by_others || []}
      dept={dept}
      runId={latestRun.run_id}
    />
  )
}

export default memo(ScheduleTab)
