import { useState, useEffect } from 'react'
import API from '../../api'
import { AlertTriangle, Download, ChevronRight, ChevronLeft } from 'lucide-react'
import { exportToCsv } from '../../utils/exportCsv'

export default function AuditTab({ dept }) {
  const [logs, setLogs] = useState([])
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const limit = 10
  // no `dept` prop means the admin-wide view: hits the system-wide endpoint, shows a Dept column
  const isAdminWide = !dept

  useEffect(() => {
    const fetchLogs = async () => {
      try {
        setLoading(true)
        const skip = page * limit
        const url = isAdminWide
          ? `/admin/audit-logs?skip=${skip}&limit=${limit}`
          : `/dept/${dept}/audit-logs?skip=${skip}&limit=${limit}`
        const res = await API.get(url)
        setLogs(res.data.items || [])
        setTotal(res.data.total || 0)
      } catch (err) {
        console.error("Failed to fetch audit logs", err)
      } finally {
        setLoading(false)
      }
    }
    fetchLogs()
  }, [dept, page])

  const [exporting, setExporting] = useState(false)

  // fetches every log (not just the current page) before exporting
  const handleExport = async () => {
    setExporting(true)
    try {
      const url = isAdminWide ? `/admin/audit-logs?skip=0&limit=${total}` : `/dept/${dept}/audit-logs?skip=0&limit=${total}`
      const res = await API.get(url)
      const allLogs = res.data.items || []
      exportToCsv(
        isAdminWide ? 'audit_trail_all_departments.csv' : `${dept}_audit_trail.csv`,
        [
          { key: 'time', label: 'Time' },
          { key: 'actor', label: 'Actor' },
          ...(isAdminWide ? [{ key: 'dept', label: 'Dept' }] : []),
          { key: 'type', label: 'Type' },
          { key: 'description', label: 'Description' },
        ],
        allLogs.map(l => ({ ...l, actor: displayActor(l) }))
      )
    } catch (err) {
      console.error("Failed to export audit logs", err)
    } finally {
      setExporting(false)
    }
  }
  // "admin (Admin)" -> "Admin"; any secretary -> their department (e.g. "CCMS")
  const displayActor = (log) =>
    /\(admin\)\s*$/i.test(log.actor || '') ? 'Admin' : (log.dept || dept || log.actor)


  const formatTime = (timeStr) => {
    const date = new Date(timeStr)
    if (isNaN(date.getTime())) return timeStr
    const options = { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    return date.toLocaleDateString('en-US', options)
  }

  if (loading && logs.length === 0) {
    return (
      <div className="flex justify-center items-center h-[400px]">
        <div className="text-gray-500 animate-pulse flex flex-col items-center">
          <AlertTriangle className="w-10 h-10 mb-4 opacity-50 text-maroon-500" />
          Loading Audit Trail...
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300 h-full flex flex-col">
      {/* Header */}
      <div className="flex justify-between items-start">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Audit Trail</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 max-w-2xl leading-relaxed">
            {isAdminWide
              ? 'Audit trail tracks every CRUD and scheduling action, across all departments'
              : 'Audit trail tracks all activities from this department'}
          </p>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting || total === 0}
          className="bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-colors shadow-sm flex items-center gap-2 disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          {exporting ? 'Exporting...' : 'Export'}
        </button>
      </div>

      {/* Main Panel */}
      <div className="flex-1 w-full bg-white dark:bg-[#1a1a1a] rounded-2xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-col overflow-hidden">
        
        {/* Table Container */}
        <div className="flex-1 overflow-x-auto">
          <table className="w-full text-sm text-left whitespace-nowrap">
            <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider bg-gray-50 dark:bg-[#222] sticky top-0 border-b border-gray-200 dark:border-[#333]">
              <tr>
                <th className="px-6 py-4 font-semibold w-48">Time</th>
                <th className="px-6 py-4 font-semibold w-48">Actor</th>
                {isAdminWide && <th className="px-6 py-4 font-semibold w-32">Dept</th>}
                <th className="px-6 py-4 font-semibold w-48">Type</th>
                <th className="px-6 py-4 font-semibold min-w-[300px]">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {logs.length > 0 ? (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                    <td className="px-6 py-4 text-gray-500 dark:text-gray-400">{formatTime(log.time)}</td>
                    <td className="px-6 py-4 text-gray-800 dark:text-gray-200 font-medium">{displayActor(log)}</td>
                    {isAdminWide && <td className="px-6 py-4 text-gray-600 dark:text-gray-300">{log.dept || '—'}</td>}
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-300">{log.type}</td>
                    <td className="px-6 py-4 text-gray-500 dark:text-gray-400 whitespace-normal">
                      {log.description}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={isAdminWide ? 5 : 4} className="px-6 py-12 text-center text-gray-500 dark:text-gray-400">
                    No activities recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer / Pagination */}
        <div className="px-6 py-4 border-t border-gray-100 dark:border-[#333] flex justify-between items-center bg-gray-50 dark:bg-[#1f1f1f]">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            Showing {logs.length > 0 ? (page * limit) + 1 : 0} out {total} entries
          </span>
          <div className="flex items-center gap-2">
            <button 
              onClick={() => setPage(p => Math.max(0, p - 1))}
              disabled={page === 0}
              className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50 dark:bg-[#111] dark:border-[#444] dark:text-gray-300 dark:hover:bg-[#222]"
            >
              Previous
            </button>
            <button 
              onClick={() => setPage(p => p + 1)}
              disabled={(page + 1) * limit >= total}
              className="px-4 py-2 text-sm font-bold text-white bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 transition-colors shadow-sm disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
