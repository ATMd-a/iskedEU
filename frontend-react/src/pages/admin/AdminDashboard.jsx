import { useState, useEffect, useMemo } from 'react'
import Navbar from '../../components/shared/Navbar'
import ScheduleReportView from '../../components/shared/ScheduleReportView'
import AgentInsights from '../../components/admin/AgentInsights'
import API from '../../api'
import logo from '../../assets/logoisked.png'
import CoursesTab from '../../components/secretary/CoursesTab'
import BlocksTab from '../../components/secretary/BlocksTab'
import FacultyTab from '../../components/secretary/FacultyTab'
import RoomTab from '../../components/secretary/RoomTab'
import ConfirmDialog from '../../components/shared/ConfirmDialog'
import { getErrorMessage } from '../../utils/errorMessage'
import {
  RefreshCw, Play, Plus, Trash2, Users, Calendar,
  Home, Building, BookOpen, Layers, Clock, Settings, Moon, Sun, LogOut,
  MessageSquare, ChevronRight, Menu, CheckCircle2, AlertCircle, Download, Search, Loader2
} from 'lucide-react'

// Plain-language translation of the scheduler's internal conflict reason
// codes, for the Home tab's "what's lacking, by department" breakdown.
const REASON_LABELS = {
  NO_FACULTY_AVAILABLE: 'faculty availability',
  NO_VALID_SLOT: 'room/time availability',
  NO_BIDS: 'qualified faculty',
  CURRICULUM_NOT_FOUND: 'curriculum setup',
  SUBJECT_NOT_FOUND: 'subject data',
}

// Plain-language list of what's still missing before a department can be
// marked Ready — shown on its card so a non-technical admin knows exactly
// what to chase up, instead of just seeing an unexplained "Not Ready" badge.
function deptNeeds(d) {
  const needs = []
  if (!d.programs?.length) needs.push('a curriculum')
  if (!d.faculty) needs.push('faculty')
  if (!d.rooms) needs.push('rooms')
  if (!d.total_blocks) needs.push('blocks')
  return needs
}

export default function AdminDashboard() {
  const [tab, setTab] = useState('Home')
  const [status, setStatus] = useState({})
  const [scheduleData, setScheduleData] = useState(null)
  const [scheduleDeptFilter, setScheduleDeptFilter] = useState('ALL')
  const [devLoading, setDevLoading] = useState(null)
  const [devResult, setDevResult] = useState(null)
  const [runs, setRuns] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [runningSemester, setRunningSemester] = useState(null)
  const [msg, setMsg] = useState('')
  const [confirmState, setConfirmState] = useState(null)
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'secretary', dept_code: '' })

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [isDarkMode, setIsDarkMode] = useState(false)
  const [selectedRecordDept, setSelectedRecordDept] = useState('')
  const [deptSearch, setDeptSearch] = useState('')

  useEffect(() => {
    if (Object.keys(status).length > 0 && !selectedRecordDept) {
      setSelectedRecordDept(Object.keys(status).sort()[0])
    }
  }, [status, selectedRecordDept])
  const filteredAssignments = useMemo(() => {
    const assignments = scheduleData?.assignments || []
    return scheduleDeptFilter === 'ALL'
      ? assignments
      : assignments.filter(a => a.dept === scheduleDeptFilter)
  }, [scheduleData, scheduleDeptFilter])

  const filteredConflicts = useMemo(() => {
    const conflicts = scheduleData?.conflicts || []
    return scheduleDeptFilter === 'ALL'
      ? conflicts
      : conflicts.filter(c => c.dept_code === scheduleDeptFilter)
  }, [scheduleData, scheduleDeptFilter])

  // Every department with at least one conflict in the latest run, sorted
  // worst-first, with a plain-language breakdown of WHY (not just how many)
  // — e.g. "Lacks: room/time availability (12), faculty availability (3)".
  const conflictsByDept = useMemo(() => {
    const byDept = {}
    for (const c of (scheduleData?.conflicts || [])) {
      const dept = c.dept_code || 'Unassigned'
      if (!byDept[dept]) byDept[dept] = { total: 0, reasons: {} }
      byDept[dept].total += 1
      byDept[dept].reasons[c.reason] = (byDept[dept].reasons[c.reason] || 0) + 1
    }
    return Object.entries(byDept).sort((a, b) => b[1].total - a[1].total)
  }, [scheduleData])


  const [auditLogs, setAuditLogs] = useState([])

  const loadAuditLogs = async () => {
    try {
      const res = await API.get('/admin/audit-logs?limit=6')
      setAuditLogs(res.data.items || [])
    } catch { /* keep whatever was last loaded */ }
  }

  useEffect(() => {
    loadStatus()
    loadLatestSchedule()
    loadAuditLogs()
    loadRuns()
    // Check local storage for dark mode
    const saved = localStorage.getItem('theme')
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    if (saved === 'dark' || (!saved && prefersDark)) {
      setIsDarkMode(true)
      document.documentElement.classList.add('dark')
    } else {
      setIsDarkMode(false)
      document.documentElement.classList.remove('dark')
    }
  }, [])

  const refreshRunDetail = async (runId) => {
    if (!runId) return
    try {
      const res = await API.get(`/admin/schedule/runs/${runId}`)
      setScheduleData(res.data)
    } catch { /* keep whatever was last loaded */ }
  }

  // The Scheduling Brief and Reflection are generated by a local AI model
  // in the background (each can take a couple of minutes) — while a run's
  // reflection is still marked "generating", poll for the finished result
  // instead of leaving the Agent Insights panel stuck showing nothing.
  useEffect(() => {
    if (scheduleData?.reflection?.status !== 'generating') return
    const runId = scheduleData.run_id
    const interval = setInterval(() => refreshRunDetail(runId), 8000)
    return () => clearInterval(interval)
  }, [scheduleData?.run_id, scheduleData?.reflection?.status])

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev
      if (next) {
        document.documentElement.classList.add('dark')
        localStorage.setItem('theme', 'dark')
      } else {
        document.documentElement.classList.remove('dark')
        localStorage.setItem('theme', 'light')
      }
      return next
    })
  }

  const loadStatus = async () => {
    try {
      const res = await API.get('/admin/status')
      setStatus(res.data)
    } catch { setMsg('Failed to load status') }
  }

  const savePattern = async (dept, pattern) => {
    try {
      await API.post(`/admin/dept/${dept}/pattern`, { pattern })
      setMsg(`Pattern saved for ${dept}`)
      loadStatus()
    } catch { setMsg('Failed to save pattern') }
  }

  const runSchedule = async (semester) => {
    setLoading(true)
    setRunningSemester(semester)
    setMsg(`Running semester ${semester}...`)
    try {
      const res = await API.post('/admin/run_schedule', { semester })
      setScheduleData(res.data)
      setMsg(`Schedule complete — ${res.data.label}`)
      loadRuns()
      setTab('Schedule')
    } catch { setMsg('Scheduling failed') }
    finally {
      setLoading(false)
      setRunningSemester(null)
    }
  }

  const handleExportZip = async (runId) => {
    if (!runId) {
      setMsg('No run selected to export');
      return;
    }
    setLoading(true);
    setMsg('Generating export zip...');
    try {
      const response = await API.get(`/admin/schedule/export/${runId}`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Schedule_Export_Run_${runId}.zip`);
      document.body.appendChild(link);
      link.click();
      link.parentNode.removeChild(link);
      setMsg('Export downloaded');
    } catch (error) {
      setMsg('Export failed');
    } finally {
      setLoading(false);
    }
  }

  const loadLatestSchedule = async () => {
    try {
      const res = await API.get('/admin/schedule/runs')
      if (res.data.length > 0) {
        const detail = await API.get(`/admin/schedule/runs/${res.data[0].run_id}`)
        setScheduleData(detail.data)
      }
    } catch { /* no prior schedule to restore, or not reachable — ignore */ }
  }

  const loadRuns = async () => {
    try {
      const res = await API.get('/admin/schedule/runs')
      setRuns(res.data)
      // Keep the Home dashboard's assignment/conflict counts in sync with
      // whatever run is actually newest. loadRuns() runs independently of
      // scheduleData (e.g. every time Audit Trail is opened) — without
      // this, the Home card could show a new run's label/date while still
      // displaying an older run's counts.
      if (res.data.length > 0 && res.data[0].run_id !== scheduleData?.run_id) {
        refreshRunDetail(res.data[0].run_id)
      }
    } catch { setMsg('Failed to load runs') }
  }

  const loadUsers = async () => {
    try {
      const res = await API.get('/admin/users')
      setUsers(res.data)
    } catch { setMsg('Failed to load users') }
  }

  const createUser = async () => {
    try {
      await API.post('/admin/users/create', newUser)
      setMsg(`User created: ${newUser.username}`)
      setNewUser({ username: '', password: '', role: 'secretary', dept_code: '' })
      loadUsers()
    } catch { setMsg('Failed to create user') }
  }

  const deleteUser = (user) => {
    setConfirmState({
      title: `Delete account "${user.username}"?`,
      message: 'This cannot be undone.',
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/admin/users/${user.id}`)
          setMsg('🗑 User deleted')
          loadUsers()
        } catch (err) {
          // Surfaces the real reason (e.g. "You can't delete your own
          // account" or "Can't delete the last remaining admin account")
          // instead of a generic failure message.
          setMsg(getErrorMessage(err, 'Failed to delete user'))
        }
      }
    })
  }

  // Developer-only setup actions — see backend/routers/dev_router.py for
  // exactly what each one does and where it reads files from
  // (backend/dev_data/<DEPT_CODE>/).
  const runDevAction = async (action, label) => {
    setDevLoading(action)
    setMsg(`${label}...`)
    try {
      const res = await API.post(`/admin/dev/${action}`)
      setDevResult({ action, data: res.data })
      setMsg(`${label} — done`)
      loadUsers()
      loadStatus()
    } catch (err) {
      setDevResult({ action, error: err?.response?.data?.detail || 'Request failed' })
      setMsg(`${label} — failed`)
    } finally {
      setDevLoading(null)
    }
  }

  // Button 7 — blocks sized from real registrar enrollment counts, not the
  // flat 40-student default the buttons above use. Accepts the registrar's
  // own "Summary of Enrollment by Course" .xlsx export directly (parsed
  // server-side by /admin/dev/parse_enrollment_excel), or a pre-built rows
  // JSON (dept_code, program_code, year_level, semester, total_students)
  // as a fallback -- see backend/routers/dev_router.py's
  // parse_enrollment_excel / apply_enrollment_blocks docstrings.
  const [enrollmentRows, setEnrollmentRows] = useState(null)
  const [enrollmentFileName, setEnrollmentFileName] = useState('')
  const [enrollmentSemester, setEnrollmentSemester] = useState('auto')

  const handleEnrollmentFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setEnrollmentRows(null)
    setEnrollmentFileName('')
    setDevResult(null)

    const isExcel = /\.xlsx$/i.test(file.name)
    if (isExcel) {
      const formData = new FormData()
      formData.append('file', file)
      if (enrollmentSemester !== 'auto') formData.append('semester', enrollmentSemester)
      setMsg(`Reading ${file.name}…`)
      try {
        const res = await API.post('/admin/dev/parse_enrollment_excel', formData)
        const { rows, row_count, detected_semester, warnings } = res.data
        setEnrollmentRows(rows)
        setEnrollmentFileName(file.name)
        const semNote = detected_semester ? `semester ${detected_semester}` : 'semester NOT detected'
        setMsg(
          (warnings && warnings.length ? `⚠ ${warnings.join(' ')} — ` : '') +
          `Read ${row_count} row(s) from ${file.name} (${semNote}) — click Preview before applying.`
        )
      } catch (err) {
        setMsg(getErrorMessage(err, 'Could not read that Excel file.'))
      }
      return
    }

    try {
      const parsed = JSON.parse(await file.text())
      const rows = Array.isArray(parsed) ? parsed : parsed.rows
      if (!Array.isArray(rows)) throw new Error('no rows array')
      setEnrollmentRows(rows)
      setEnrollmentFileName(file.name)
      setMsg(`Loaded ${rows.length} row(s) from ${file.name} — click Preview before applying.`)
    } catch (err) {
      setMsg('Could not read that file — it needs to be the registrar .xlsx export, or JSON with a "rows" array.')
    }
  }

  const runEnrollmentBlocks = async (confirm) => {
    if (!enrollmentRows || enrollmentRows.length === 0) {
      setMsg('Choose a rows JSON file first.')
      return
    }
    const action = 'apply_enrollment_blocks'
    setDevLoading(action)
    setMsg(confirm ? 'Applying enrollment-based blocks…' : 'Previewing enrollment-based blocks…')
    try {
      const res = await API.post(`/admin/dev/${action}`, { rows: enrollmentRows, confirm })
      setDevResult({ action, data: res.data })
      setMsg(confirm ? 'Enrollment-based blocks applied — review the result below.' : 'Preview ready — review below, then Apply if it looks right.')
      if (confirm) { loadUsers(); loadStatus() }
    } catch (err) {
      setDevResult({ action, error: err?.response?.data?.detail || 'Request failed' })
      setMsg('Enrollment block request failed')
    } finally {
      setDevLoading(null)
    }
  }

  const resetScheduleData = () => {
    setConfirmState({
      title: 'Clear all schedule runs?',
      message: 'Deletes all past schedule results and blocks for every department (blocks are cleared too, to avoid duplicates when re-adding them for a fresh attempt). Faculty, rooms, and subjects stay intact. This cannot be undone.',
      requireText: 'RESET',
      confirmLabel: 'Clear Runs',
      onConfirm: async (typed) => {
        setConfirmState(null)
        try {
          // The server enforces this same phrase itself (not just this
          // dialog) — still sent here so a correct request passes on
          // the first try instead of getting a 400 back.
          await API.delete('/admin/reset/schedule_data', { data: { confirm: typed } })
          setMsg('🗑 All schedule runs and blocks cleared')
          setScheduleData(null)
          setRuns([])
        } catch (err) { setMsg(getErrorMessage(err, 'Reset failed')) }
      }
    })
  }

  const resetAll = () => {
    setConfirmState({
      title: 'New Semester Reset — clear EVERYTHING?',
      message: 'Clears schedule runs, faculty, rooms, blocks, and ready status for every department. Each department must re-upload from scratch. This cannot be undone.',
      requireText: 'RESET ALL',
      confirmLabel: 'Reset Everything',
      onConfirm: async (typed) => {
        setConfirmState(null)
        try {
          await API.delete('/admin/reset/all', { data: { confirm: typed } })
          setMsg('🗑 All data cleared — departments must re-upload faculty, rooms, and blocks')
          setScheduleData(null)
          setRuns([])
          loadStatus()
        } catch (err) { setMsg(getErrorMessage(err, 'Reset failed')) }
      }
    })
  }

  const handleTabChange = (newTab) => {
    setTab(newTab)
    if (newTab === 'Audit Trail') loadRuns()
    if (newTab === 'Settings') loadUsers()
  }

  // Derive stats from status
  const totalSubjects = Object.values(status).reduce((acc, curr) => acc + (curr.total_subjects || 0), 0)
  const totalFaculty = Object.values(status).reduce((acc, curr) => acc + (curr.faculty || 0), 0)
  const totalRooms = Object.values(status).reduce((acc, curr) => acc + (curr.rooms || 0), 0)
  const totalBlocks = Object.values(status).reduce((acc, curr) => acc + (curr.total_blocks || 0), 0)
  const deptEntries = Object.entries(status)
  const readyDeptCount = deptEntries.filter(([, d]) => d.ready).length
  const totalDeptCount = deptEntries.length
  const latestRunSummary = runs.length > 0 ? runs[0] : null

  return (
    <div className={`min-h-screen font-sans`}>
      <div className="flex h-screen bg-gray-50 dark:bg-[#111111] overflow-hidden transition-colors duration-300">

        {/* SIDEBAR */}
        <div className={`${sidebarOpen ? 'w-64' : 'w-20'} bg-maroon-800 text-white transition-all duration-300 flex flex-col`}>
          <div className="h-16 flex items-center px-4 gap-3 border-b border-maroon-700">
            <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1 hover:bg-maroon-700 rounded transition shrink-0">
              <Menu className="w-5 h-5 text-white" />
            </button>
            {sidebarOpen && (
              <div className="flex-1 flex items-center justify-start overflow-hidden">
                <img 
                  src={logo} 
                  alt="IskedEU Logo" 
                  className="h-8 w-auto object-contain max-w-full" 
                />
              </div>
            )}
          </div>

          {/* Navigation Links */}
          <div className="flex-1 overflow-y-auto py-4 [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
            <div className="space-y-6">
              {/* Main Section */}
              <div className="space-y-1">
                <SidebarItem icon={Home} label="Home" active={tab === 'Home'} onClick={() => handleTabChange('Home')} expanded={sidebarOpen} />
                <SidebarItem icon={Play} label="Scheduler" active={tab === 'Scheduler'} onClick={() => handleTabChange('Scheduler')} expanded={sidebarOpen} />
                <SidebarItem icon={Building} label="Departments" active={tab === 'Departments'} onClick={() => handleTabChange('Departments')} expanded={sidebarOpen} />
              </div>

              {/* Records Section */}
              <div className="space-y-1">
                {sidebarOpen && <div className="px-5 text-xs font-semibold text-maroon-300 dark:text-gray-500 uppercase tracking-wider mb-2 mt-4">Records</div>}
                <SidebarItem icon={BookOpen} label="Courses" active={tab === 'Courses'} onClick={() => handleTabChange('Courses')} expanded={sidebarOpen} />
                <SidebarItem icon={Layers} label="Blocks" active={tab === 'Blocks'} onClick={() => handleTabChange('Blocks')} expanded={sidebarOpen} />
                <SidebarItem icon={Users} label="Faculty" active={tab === 'Faculty'} onClick={() => handleTabChange('Faculty')} expanded={sidebarOpen} />
                <SidebarItem icon={Building} label="Room" active={tab === 'Room'} onClick={() => handleTabChange('Room')} expanded={sidebarOpen} />
              </div>

              {/* Reports Section */}
              <div className="space-y-1">
                {sidebarOpen && <div className="px-5 text-xs font-semibold text-maroon-300 dark:text-gray-500 uppercase tracking-wider mb-2 mt-4">Reports</div>}
                <SidebarItem icon={Calendar} label="Schedule" active={tab === 'Schedule'} onClick={() => handleTabChange('Schedule')} expanded={sidebarOpen} />
                <SidebarItem icon={Clock} label="Audit Trail" active={tab === 'Audit Trail'} onClick={() => handleTabChange('Audit Trail')} expanded={sidebarOpen} />
              </div>
            </div>
          </div>

          {/* Bottom Section */}
          <div className="p-4 border-t border-maroon-700 dark:border-[#333] space-y-1 shrink-0">
            <SidebarItem icon={Settings} label="Settings" active={tab === 'Settings'} onClick={() => handleTabChange('Settings')} expanded={sidebarOpen} />
            <SidebarItem 
              icon={isDarkMode ? Sun : Moon} 
              label={isDarkMode ? "Light Mode" : "Dark Mode"} 
              onClick={toggleDarkMode} 
              expanded={sidebarOpen} 
            />
            <SidebarItem icon={LogOut} label="Sign out" onClick={() => { window.location.href = '/' }} expanded={sidebarOpen} />
          </div>
        </div>

        {/* MAIN CONTENT AREA */}
        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
          {/* Top Header */}
          <header className="h-16 bg-white dark:bg-[#1a1a1a] border-b border-gray-200 dark:border-[#222] shrink-0 flex items-center px-6 transition-colors duration-300">
            <h2 className="text-sm font-medium text-gray-600 dark:text-gray-400">Admin Control Panel</h2>
          </header>

          {/* Scrollable Content */}
          <main className="flex-1 overflow-y-auto p-6 md:p-8">
            <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />

            {msg && (
              <div className="mb-4 bg-maroon-50 dark:bg-red-900/30 border border-maroon-200 dark:border-red-800 text-maroon-800 dark:text-red-400 rounded-lg px-4 py-2 text-sm flex items-center justify-between">
                {msg}
                <button onClick={() => setMsg('')} className="text-maroon-500 dark:text-red-300 hover:text-maroon-700 dark:hover:text-red-100">✕</button>
              </div>
            )}

            {/* ROUTING LOGIC */}
            {tab === 'Home' && (
              <div className="space-y-6 max-w-6xl">
                {/* Header */}
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
                  <div>
                    <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Welcome back, Admin</h1>
                    <p className="text-gray-500 dark:text-gray-400 mt-1">Here's what's happening across all departments right now.</p>
                  </div>
                  <span className="text-sm font-bold text-white bg-maroon-800 dark:bg-maroon-700 px-4 py-2 rounded-full shadow-sm w-fit">
                    1st Semester – SY 2026-2027
                  </span>
                </div>

                {/* Readiness hero */}
                <div className="bg-gradient-to-br from-maroon-800 to-red-950 rounded-2xl p-6 md:p-8 shadow-sm text-white">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-red-200 mb-2">Scheduling Readiness</div>
                      <div className="text-4xl font-bold">
                        {totalDeptCount === 0 ? 'No departments yet' : `${readyDeptCount} of ${totalDeptCount} departments ready`}
                      </div>
                      <p className="text-red-100/90 text-sm mt-2 max-w-md">
                        {totalDeptCount === 0
                          ? 'Create a secretary account for a department to get started.'
                          : readyDeptCount === totalDeptCount
                            ? "Everyone's set — you can run the scheduler whenever you're ready."
                            : `${totalDeptCount - readyDeptCount} department${totalDeptCount - readyDeptCount === 1 ? '' : 's'} still finishing setup (faculty, rooms, or blocks).`}
                      </p>
                    </div>
                    <div className="flex items-center gap-5 shrink-0">
                      <ReadinessRing ready={readyDeptCount} total={totalDeptCount} />
                      <button
                        onClick={() => handleTabChange('Scheduler')}
                        className="bg-white text-maroon-800 hover:bg-red-50 px-5 py-3 rounded-xl font-bold text-sm shadow-sm transition flex items-center gap-2 whitespace-nowrap"
                      >
                        <Play className="w-4 h-4 fill-current" /> Run Scheduler
                      </button>
                    </div>
                  </div>
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <StatCard icon={<BookOpen className="w-5 h-5" />} value={totalSubjects || 0} label="Sections" onClick={() => handleTabChange('Departments')} />
                  <StatCard icon={<Layers className="w-5 h-5" />} value={totalBlocks || 0} label="Blocks" onClick={() => handleTabChange('Departments')} />
                  <StatCard icon={<Users className="w-5 h-5" />} value={totalFaculty || 0} label="Faculty" onClick={() => handleTabChange('Departments')} />
                  <StatCard icon={<Building className="w-5 h-5" />} value={totalRooms || 0} label="Rooms" onClick={() => handleTabChange('Departments')} />
                </div>

                {/* Main grid */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                  {/* LEFT — Department readiness + latest run */}
                  <div className="lg:col-span-2 flex flex-col gap-6">

                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm transition-colors duration-300">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Department Readiness</h3>
                        <button onClick={loadStatus} className="text-gray-400 dark:text-gray-500 hover:text-maroon-600 dark:hover:text-white transition" title="Refresh">
                          <RefreshCw className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="space-y-2">
                        {Object.entries(status).length === 0 && (
                          <div className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No department data yet.</div>
                        )}
                        {Object.entries(status).map(([dept, d]) => (
                          <button
                            key={dept}
                            onClick={() => handleTabChange('Departments')}
                            className="w-full flex items-center justify-between p-3 border border-gray-100 dark:border-[#333] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition text-left"
                          >
                            <div className="flex items-center gap-3">
                              {d.ready ? (
                                <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400 shrink-0" />
                              ) : (
                                <AlertCircle className="w-5 h-5 text-amber-500 dark:text-amber-400 shrink-0" />
                              )}
                              <div>
                                <div className="font-bold text-gray-800 dark:text-white">{dept}</div>
                                <div className="text-xs text-gray-500 dark:text-gray-400">
                                  {d.programs?.length ? `${d.programs.length} program${d.programs.length === 1 ? '' : 's'}` : 'No programs yet'}
                                  {' · '}{d.faculty || 0} faculty · {d.rooms || 0} rooms
                                </div>
                              </div>
                            </div>
                            <span className={`text-xs px-3 py-1 rounded-full font-bold shrink-0 ${d.ready
                              ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                              : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                              }`}>
                              {d.ready ? 'Ready' : 'Not Ready'}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Latest run summary */}
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm transition-colors duration-300">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Latest Schedule Run</h3>
                        {latestRunSummary && (
                          <button
                            onClick={() => handleTabChange('Schedule')}
                            className="text-sm font-bold text-maroon-700 dark:text-red-400 hover:underline flex items-center gap-1"
                          >
                            View full report <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {latestRunSummary ? (
                        <>
                          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-8 pb-4 mb-4 border-b border-gray-100 dark:border-[#292929]">
                            <div>
                              <div className="font-bold text-gray-900 dark:text-white">{latestRunSummary.label}</div>
                              <div className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                                {timeAgo(latestRunSummary.created_at)} · by {latestRunSummary.created_by}
                              </div>
                            </div>
                            <div className="flex items-center gap-6 sm:ml-auto">
                              <div className="text-center">
                                <div className="text-2xl font-bold text-green-600 dark:text-green-400">{scheduleData?.assignments?.length ?? '—'}</div>
                                <div className="text-[11px] text-gray-500 dark:text-gray-400">assigned</div>
                              </div>
                              <div className="text-center">
                                <div className="text-2xl font-bold text-amber-600 dark:text-amber-400">{scheduleData?.conflicts?.length ?? '—'}</div>
                                <div className="text-[11px] text-gray-500 dark:text-gray-400">conflicts</div>
                              </div>
                            </div>
                          </div>

                          {conflictsByDept.length > 0 ? (
                            <div>
                              <h4 className="text-xs font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-3 flex items-center gap-1.5">
                                <AlertCircle className="w-3.5 h-3.5" /> What's lacking, by department
                              </h4>
                              <div className="space-y-2">
                                {conflictsByDept.map(([dept, info]) => (
                                  <div key={dept} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 p-3 border border-gray-100 dark:border-[#292929] rounded-lg">
                                    <div className="flex items-center gap-2 sm:w-40 shrink-0">
                                      <span className="font-bold text-gray-800 dark:text-white">{dept}</span>
                                      <span className="text-xs font-bold text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-900/30 px-2 py-0.5 rounded-full">
                                        {info.total} conflict{info.total === 1 ? '' : 's'}
                                      </span>
                                    </div>
                                    <div className="text-xs text-gray-500 dark:text-gray-400">
                                      Lacks: {Object.entries(info.reasons)
                                        .sort((a, b) => b[1] - a[1])
                                        .map(([reason, count]) => `${REASON_LABELS[reason] || reason} (${count})`)
                                        .join(', ')}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="text-sm text-green-600 dark:text-green-400 flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4" /> No conflicts in this run.
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="text-sm text-gray-400 dark:text-gray-500 py-2 text-center">No schedule has been generated yet.</div>
                      )}
                    </div>

                  </div>

                  {/* RIGHT — Recent activity + quick actions */}
                  <div className="lg:col-span-1 flex flex-col gap-6">

                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm transition-colors duration-300">
                      <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Recent Activity</h3>
                      <div className="space-y-4">
                        {auditLogs.length === 0 && (
                          <div className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No activity recorded yet.</div>
                        )}
                        {auditLogs.map(log => (
                          <ActivityItem
                            key={log.id}
                            title={`${log.description}${log.dept ? ` — ${log.dept}` : ''}`}
                            date={timeAgo(log.time)}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-4 shadow-sm transition-colors duration-300">
                      <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Quick Actions</h3>
                      <div className="space-y-2">
                        <QuickLink title="Run the Scheduler" subtitle="Generate a new schedule" icon={<Play className="w-4 h-4 text-red-500 dark:text-red-400" />} onClick={() => handleTabChange('Scheduler')} />
                        <QuickLink title="Manage Departments" subtitle="Faculty, rooms & patterns" icon={<Building className="w-4 h-4 text-red-500 dark:text-red-400" />} onClick={() => handleTabChange('Departments')} />
                        <QuickLink
                          title="Export Latest Schedule"
                          subtitle="Download as ZIP"
                          icon={<Download className="w-4 h-4 text-red-500 dark:text-red-400" />}
                          onClick={() => runs.length > 0 ? handleExportZip(runs[0].run_id) : setMsg('No runs available to export')}
                        />
                        <QuickLink title="Settings & Users" subtitle="Manage accounts" icon={<Settings className="w-4 h-4 text-red-500 dark:text-red-400" />} onClick={() => handleTabChange('Settings')} />
                      </div>
                    </div>
                  </div>

                </div>
              </div>
            )}

            {tab === 'Scheduler' && (
              <div className="space-y-6 max-w-4xl">
                <div>
                  <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Scheduler Engine</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Generate the class schedule once your departments are ready.</p>
                </div>

                {/* Run hero */}
                <div className="bg-gradient-to-br from-maroon-800 to-red-950 rounded-2xl p-6 md:p-8 shadow-sm text-white">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-red-200 mb-2">
                    <Play className="w-3.5 h-3.5 fill-current" /> Run Schedule Generation
                  </div>
                  <p className="text-red-100/90 text-sm mb-1 max-w-lg">
                    {totalDeptCount === 0
                      ? 'No departments have been created yet.'
                      : `${readyDeptCount} of ${totalDeptCount} departments are marked Ready. `}
                    {totalDeptCount > 0 && readyDeptCount < totalDeptCount &&
                      "Departments that aren't ready yet will be skipped."}
                  </p>
                  <p className="text-red-100/70 text-xs mb-6">This runs the actual scheduling algorithm and may take a few moments — you'll be moved to the Schedule report when it's done.</p>
                  <div className="flex flex-wrap gap-3">
                    {[['1st Semester', 1], ['2nd Semester', 2], ['Summer', 3]].map(([label, sem]) => (
                      <button
                        key={sem}
                        onClick={() => runSchedule(sem)}
                        disabled={loading || readyDeptCount === 0}
                        className="flex items-center gap-2 bg-white text-maroon-800 hover:bg-red-50 disabled:opacity-50 disabled:cursor-not-allowed px-6 py-3 rounded-xl text-sm font-bold transition shadow-sm"
                      >
                        {runningSemester === sem
                          ? <Loader2 className="w-4 h-4 animate-spin" />
                          : <Play className="w-4 h-4 fill-current" />}
                        {runningSemester === sem ? 'Running…' : label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Recent runs */}
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-gray-700 dark:text-gray-200 flex items-center gap-2">
                      <Clock className="w-5 h-5 text-maroon-600 dark:text-red-400" /> Recent Runs
                    </h3>
                    <button onClick={loadRuns} className="text-gray-400 dark:text-gray-500 hover:text-maroon-600 dark:hover:text-white transition" title="Refresh">
                      <RefreshCw className="w-4 h-4" />
                    </button>
                  </div>
                  {runs.length === 0 ? (
                    <p className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No runs yet — generate one above to see it here.</p>
                  ) : (
                    <div className="space-y-2">
                      {runs.slice(0, 5).map(r => (
                        <button
                          key={r.run_id}
                          onClick={() => handleTabChange('Schedule')}
                          className="w-full flex items-center justify-between p-3 border border-gray-100 dark:border-[#333] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition text-left"
                        >
                          <div>
                            <div className="font-bold text-gray-800 dark:text-white text-sm">{r.label}</div>
                            <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{timeAgo(r.created_at)} · by {r.created_by}</div>
                          </div>
                          <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-500" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* DANGER ZONE */}
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-red-200 dark:border-red-900/50 p-6 shadow-sm transition-colors duration-300">
                  <h3 className="font-semibold text-red-700 dark:text-red-400 mb-2 flex items-center gap-2">
                    ⚠️ Danger Zone
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                    These actions cannot be undone. Subjects and programs are preserved; blocks are cleared
                    by both actions below to avoid duplicates when they're re-added. Faculty and rooms must
                    be re-uploaded by each department at the start of each semester.
                  </p>

                  <div className="space-y-6">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div>
                        <p className="font-medium text-gray-800 dark:text-white">Clear Schedule Runs</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Deletes all past schedule results and blocks. Faculty, rooms, and subjects stay intact.</p>
                      </div>
                      <button
                        onClick={resetScheduleData}
                        className="flex-shrink-0 border border-orange-500 text-orange-600 dark:text-orange-400 hover:bg-orange-50 dark:hover:bg-[#222] px-4 py-2 rounded-lg text-sm font-medium transition"
                      >
                        Clear Runs
                      </button>
                    </div>

                    <hr className="border-red-100 dark:border-red-900/30" />

                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div>
                        <p className="font-medium text-gray-800 dark:text-white">New Semester Reset</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                          Clears schedule runs, faculty, rooms, blocks, and ready status. Use at the start of each new semester.
                        </p>
                      </div>
                      <button
                        onClick={resetAll}
                        className="flex-shrink-0 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition shadow-sm"
                      >
                        New Semester Reset
                      </button>
                    </div>

                  </div>
                </div>
              </div>
            )}

            {tab === 'Departments' && (
              <div className="space-y-6 max-w-6xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Departments</h2>
                    <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                      {totalDeptCount === 0 ? 'No departments yet' : `${readyDeptCount} of ${totalDeptCount} ready to schedule`}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="relative">
                      <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={deptSearch}
                        onChange={e => setDeptSearch(e.target.value)}
                        placeholder="Search departments..."
                        className="pl-9 pr-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white focus:ring-2 focus:ring-maroon-400 outline-none w-56"
                      />
                    </div>
                    <button
                      onClick={loadStatus}
                      className="flex items-center gap-2 bg-maroon-500 hover:bg-maroon-600 text-white px-4 py-2 rounded-lg text-sm transition shadow-sm shrink-0"
                    >
                      <RefreshCw className="w-4 h-4" /> Refresh
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {Object.entries(status)
                    .filter(([dept, d]) => {
                      const q = deptSearch.trim().toLowerCase()
                      if (!q) return true
                      return dept.toLowerCase().includes(q) || (d.programs || []).some(p => p.toLowerCase().includes(q))
                    })
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([dept, d]) => (
                    <div key={dept} className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] overflow-hidden transition-colors duration-300 flex flex-col">
                      {/* Card header */}
                      <div className="p-5 pb-4 flex items-center justify-between">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-11 h-11 rounded-xl bg-maroon-800 dark:bg-maroon-700 text-white font-bold flex items-center justify-center text-sm shrink-0">
                            {dept.slice(0, 4)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="font-bold text-gray-900 dark:text-white text-base truncate" title={dept}>{dept}</h3>
                            <p className="text-xs text-gray-500 dark:text-gray-400 truncate" title={d.programs?.join(', ')}>
                              {d.programs?.length ? `${d.programs.length} program${d.programs.length === 1 ? '' : 's'}` : 'No programs yet'}
                            </p>
                          </div>
                        </div>
                        <span className={`flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full font-bold shrink-0 ${d.ready
                          ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                          : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'
                          }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${d.ready ? 'bg-green-500' : 'bg-amber-500'}`} />
                          {d.ready ? 'Ready' : 'Not Ready'}
                        </span>
                      </div>

                      {/* What's missing, in plain language — only shown while not ready */}
                      {!d.ready && deptNeeds(d).length > 0 && (
                        <div className="px-5 mb-4 -mt-1">
                          <p className="text-xs text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 rounded-lg px-3 py-2 flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            Still needs: {deptNeeds(d).join(', ')}
                          </p>
                        </div>
                      )}

                      {/* Stat chips */}
                      <div className="px-5 grid grid-cols-4 gap-2 mb-4">
                        <div className="bg-gray-50 dark:bg-[#222] rounded-lg py-2.5 flex flex-col items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                          <div className="text-sm font-bold text-gray-900 dark:text-white leading-none">{d.total_subjects ?? 0}</div>
                          <div className="text-[10px] text-gray-500 dark:text-gray-400">Subjects</div>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#222] rounded-lg py-2.5 flex flex-col items-center gap-1">
                          <Layers className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                          <div className="text-sm font-bold text-gray-900 dark:text-white leading-none">{d.total_blocks ?? 0}</div>
                          <div className="text-[10px] text-gray-500 dark:text-gray-400">Blocks</div>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#222] rounded-lg py-2.5 flex flex-col items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                          <div className="text-sm font-bold text-gray-900 dark:text-white leading-none">{d.faculty ?? 0}</div>
                          <div className="text-[10px] text-gray-500 dark:text-gray-400">Faculty</div>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#222] rounded-lg py-2.5 flex flex-col items-center gap-1">
                          <Building className="w-3.5 h-3.5 text-gray-400 dark:text-gray-500" />
                          <div className="text-sm font-bold text-gray-900 dark:text-white leading-none">{d.rooms ?? 0}</div>
                          <div className="text-[10px] text-gray-500 dark:text-gray-400">Rooms</div>
                        </div>
                      </div>

                      {/* Settings */}
                      <div className="mt-auto p-5 pt-4 border-t border-gray-100 dark:border-[#333] space-y-4 bg-gray-50/50 dark:bg-[#161616]">
                        <div>
                          <label className="text-xs font-semibold text-gray-700 dark:text-gray-300 block mb-1.5">How classes are laid out across the week</label>
                          <select
                            defaultValue={d.pattern || 'standard'}
                            onChange={e => savePattern(dept, e.target.value)}
                            className="w-full text-sm border border-gray-300 dark:border-[#444] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white transition-colors"
                          >
                            <option value="standard">Standard — Mon/Wed, Tue/Thu, or Fri</option>
                            <option value="lecture_lab_split">Lecture/Lab Split — lecture and lab on separate days</option>
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                  {Object.keys(status).length > 0 && Object.entries(status).filter(([dept, d]) => {
                    const q = deptSearch.trim().toLowerCase()
                    if (!q) return true
                    return dept.toLowerCase().includes(q) || (d.programs || []).some(p => p.toLowerCase().includes(q))
                  }).length === 0 && (
                    <div className="col-span-full text-center text-gray-400 dark:text-gray-500 py-12 text-sm">
                      No departments match "{deptSearch}".
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'Schedule' && (
              <div className="space-y-6">
                {scheduleData ? (
                  (() => {
                    // Every department here is a real secretary account
                    // (see get_all_dept_codes on the backend) — filtering
                    // by dept means filtering by which secretary's data
                    // an assignment/conflict belongs to.
                    const deptOptions = Object.keys(status).sort()
                    const deptDropdown = (
                      <div className="relative">
                        <select
                          value={scheduleDeptFilter}
                          onChange={e => setScheduleDeptFilter(e.target.value)}
                          className="appearance-none pl-4 pr-10 py-2.5 text-sm font-medium border border-gray-300 dark:border-[#444] rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#1a1a1a] dark:text-gray-200 shadow-sm min-w-[180px]"
                        >
                          <option value="ALL">All Departments</option>
                          {deptOptions.map(d => <option key={d} value={d}>{d}</option>)}
                        </select>
                        <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-gray-500">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
                        </div>
                      </div>
                    )

                    return (
                      <>
                        <ScheduleReportView
                          subtitle={`${scheduleData.label} · ${filteredAssignments.length} assignments · ${filteredConflicts.length} conflicts`}
                          assignments={filteredAssignments}
                          dept={scheduleDeptFilter === 'ALL' ? null : scheduleDeptFilter}
                          runId={scheduleData.run_id}
                          extraFilter={deptDropdown}
                        />
                        <div className="max-w-7xl mx-auto bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                          <AgentInsights data={scheduleData} onRefresh={() => refreshRunDetail(scheduleData.run_id)} />
                        </div>
                      </>
                    )
                  })()
                ) : (
                  <div className="max-w-6xl bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-12 text-center flex flex-col items-center justify-center transition-colors duration-300">
                    <div className="w-16 h-16 bg-gray-50 dark:bg-[#222] rounded-full flex items-center justify-center mb-4 transition-colors">
                      <Calendar className="w-8 h-8 text-gray-300 dark:text-gray-600" />
                    </div>
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-1">No Schedule Data</h3>
                    <p className="text-gray-500 dark:text-gray-400">Run a schedule from the Scheduler tab to see results here.</p>
                  </div>
                )}
              </div>
            )}

            {tab === 'Audit Trail' && (
              <div className="space-y-6 max-w-5xl">
                <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Audit Trail</h2>
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] overflow-hidden transition-colors duration-300">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333] text-gray-600 dark:text-gray-400">
                        <tr>
                          <th className="px-6 py-4 font-semibold">Run ID</th>
                          <th className="px-6 py-4 font-semibold">Label</th>
                          <th className="px-6 py-4 font-semibold">Semester</th>
                          <th className="px-6 py-4 font-semibold">Created At</th>
                          <th className="px-6 py-4 font-semibold">By</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                        {runs.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-6 py-12 text-center text-gray-400 dark:text-gray-500">
                              No runs recorded yet.
                            </td>
                          </tr>
                        ) : runs.map(r => (
                          <tr key={r.run_id} className="hover:bg-gray-50 dark:hover:bg-[#222] transition">
                            <td className="px-6 py-4 text-gray-500 dark:text-gray-400 font-mono text-xs">#{r.run_id}</td>
                            <td className="px-6 py-4 font-medium text-gray-900 dark:text-white">{r.label}</td>
                            <td className="px-6 py-4">
                              <span className="bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-2.5 py-1 rounded-full text-xs font-medium">
                                Semester {r.semester}
                              </span>
                            </td>
                            <td className="px-6 py-4 text-gray-500 dark:text-gray-400">{new Date(r.created_at).toLocaleString()}</td>
                            <td className="px-6 py-4 text-gray-700 dark:text-gray-300">{r.created_by}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {tab === 'Settings' && (
              <div className="space-y-8 max-w-5xl">
                <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Settings & Users</h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Create User Card */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 h-fit transition-colors duration-300">
                    <h3 className="font-semibold text-gray-800 dark:text-white mb-5 flex items-center gap-2 border-b border-gray-100 dark:border-[#333] pb-3">
                      <Plus className="w-5 h-5 text-maroon-600 dark:text-red-400" /> Create New User
                    </h3>
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Username</label>
                        <input
                          className="w-full border border-gray-300 dark:border-[#444] rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white transition-colors"
                          placeholder="e.g. jdoe"
                          value={newUser.username}
                          onChange={e => setNewUser({ ...newUser, username: e.target.value })}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Password</label>
                        <input
                          type="password"
                          className="w-full border border-gray-300 dark:border-[#444] rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white transition-colors"
                          placeholder="••••••••"
                          value={newUser.password}
                          onChange={e => setNewUser({ ...newUser, password: e.target.value })}
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Role</label>
                          <select
                            className="w-full border border-gray-300 dark:border-[#444] rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white transition-colors"
                            value={newUser.role}
                            onChange={e => setNewUser({ ...newUser, role: e.target.value })}
                          >
                            <option value="secretary">Secretary</option>
                            <option value="admin">Admin</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Dept Code</label>
                          <input
                            className="w-full border border-gray-300 dark:border-[#444] rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white transition-colors"
                            placeholder="e.g. CCMS"
                            value={newUser.dept_code}
                            onChange={e => setNewUser({ ...newUser, dept_code: e.target.value.toUpperCase() })}
                          />
                        </div>
                      </div>
                      <button
                        onClick={createUser}
                        className="w-full mt-2 bg-maroon-600 hover:bg-maroon-700 text-white px-4 py-2.5 rounded-lg text-sm font-medium transition shadow-sm"
                      >
                        Create User
                      </button>
                    </div>
                  </div>

                  {/* Users List Card */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] overflow-hidden flex flex-col transition-colors duration-300">
                    <div className="p-5 border-b border-gray-100 dark:border-[#333] flex items-center justify-between bg-gray-50 dark:bg-[#222]">
                      <h3 className="font-semibold text-gray-800 dark:text-white flex items-center gap-2">
                        <Users className="w-5 h-5 text-maroon-600 dark:text-red-400" /> Managed Users
                      </h3>
                      <button
                        onClick={loadUsers}
                        className="text-gray-500 dark:text-gray-400 hover:text-maroon-600 dark:hover:text-white transition p-1"
                        title="Refresh Users"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="overflow-y-auto max-h-[400px]">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-white dark:bg-[#1a1a1a] border-b border-gray-100 dark:border-[#333] text-gray-500 dark:text-gray-400 sticky top-0 z-10 transition-colors">
                          <tr>
                            <th className="px-4 py-3 font-medium">Username</th>
                            <th className="px-4 py-3 font-medium">Role</th>
                            <th className="px-4 py-3 font-medium">Dept</th>
                            <th className="px-4 py-3"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50 dark:divide-[#333]">
                          {users.map(u => (
                            <tr key={u.id} className="hover:bg-gray-50 dark:hover:bg-[#222] transition group">
                              <td className="px-4 py-3 font-medium text-gray-900 dark:text-white">{u.username}</td>
                              <td className="px-4 py-3">
                                <span className={`text-[10px] uppercase tracking-wider px-2 py-1 rounded font-bold ${u.role === 'admin'
                                  ? 'bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-400'
                                  : 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
                                  }`}>
                                  {u.role}
                                </span>
                              </td>
                              <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{u.dept_code || '—'}</td>
                              <td className="px-4 py-3 text-right">
                                <button
                                  onClick={() => deleteUser(u)}
                                  className="text-gray-300 dark:text-gray-600 hover:text-red-500 dark:hover:text-red-400 transition opacity-0 group-hover:opacity-100"
                                  title="Delete user"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Developer Tools */}
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                  <h3 className="font-semibold text-gray-800 dark:text-white mb-1 flex items-center gap-2">
                    <Settings className="w-5 h-5 text-maroon-600 dark:text-red-400" /> Developer Setup Tools
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mb-5">
                    Fast-forwards through manual setup for testing. Reads from files placed in{' '}
                    <code className="bg-gray-100 dark:bg-[#222] px-1 py-0.5 rounded">backend/dev_data/&lt;DEPT_CODE&gt;/</code>{' '}
                    on disk — not for normal day-to-day use.
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                    <button
                      onClick={() => runDevAction('seed_accounts', 'Creating 10 department accounts')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">1. Seed 10 Department Accounts</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Creates a secretary account for CAFA, CAS, CBA, CCMS, CCJC, CED, CENG, CIHTM, CME, CNAHS.</div>
                      {devLoading === 'seed_accounts' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                    <button
                      onClick={() => runDevAction('seed_curricula', 'Loading curriculum/subject files')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">2. Load All Curriculum Files</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Uploads every subject/curriculum file for every department in one click.</div>
                      {devLoading === 'seed_curricula' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                    <button
                      onClick={() => runDevAction('seed_faculty_rooms', 'Loading faculty & room files')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">3. Load All Faculty & Rooms</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Uploads each department's faculty file and rooms file in one click.</div>
                      {devLoading === 'seed_faculty_rooms' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                    <button
                      onClick={() => runDevAction('seed_default_blocks', 'Creating default blocks')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">4. Create Default Blocks</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Adds 1 default block per year level, all 3 semesters, for every uploaded program that doesn't already have blocks.</div>
                      {devLoading === 'seed_default_blocks' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                    <button
                      onClick={() => runDevAction('mark_all_ready', 'Marking all departments Ready')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">5. Mark All Departments Ready</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Ready-flags every department that has at least one uploaded program. Doesn't create blocks itself anymore — use step 4 first.</div>
                      {devLoading === 'mark_all_ready' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                    <button
                      onClick={() => runDevAction('seed_ccms_blocks', 'Seeding CCMS only — 24 blocks, 1st sem')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">6. Seed CCMS Only — 24 Blocks</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Loads only CCMS's curriculum/faculty/rooms, spreads a total of 24 blocks across its curriculum, and marks CCMS Ready — for a fast 1st-sem test run.</div>
                      {devLoading === 'seed_ccms_blocks' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                  </div>

                  <div className="mt-4 p-4 rounded-xl border border-gray-200 dark:border-[#333]">
                    <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">7. Apply Real Enrollment Blocks</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mb-3">
                      Replaces blocks with real headcounts from the registrar's "Summary of Enrollment by Course"
                      export (1st/2nd sem only — Summer isn't part of that data). Choose that .xlsx file directly
                      (or a pre-built rows JSON as a fallback), Preview to see exactly what would be
                      created/replaced/skipped, then Apply once it looks right.
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={enrollmentSemester}
                        onChange={e => setEnrollmentSemester(e.target.value)}
                        className="text-xs border border-gray-300 dark:border-[#333] rounded-lg px-2 py-1.5 bg-white dark:bg-[#111] text-gray-600 dark:text-gray-300"
                        title="Semester isn't a column in the registrar export — one workbook is one semester. Auto-detects from the sheet's title text; override here if that fails."
                      >
                        <option value="auto">Semester: auto-detect</option>
                        <option value="1">Semester: 1st</option>
                        <option value="2">Semester: 2nd</option>
                      </select>
                      <input
                        type="file"
                        accept=".xlsx,application/json"
                        onChange={handleEnrollmentFile}
                        className="text-xs text-gray-600 dark:text-gray-300"
                      />
                      {enrollmentFileName && (
                        <span className="text-xs text-gray-500 dark:text-gray-400">
                          {enrollmentRows?.length || 0} row(s) from {enrollmentFileName}
                        </span>
                      )}
                      <button
                        onClick={() => runEnrollmentBlocks(false)}
                        disabled={devLoading !== null || !enrollmentRows}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-gray-300 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                      >
                        Preview
                      </button>
                      <button
                        onClick={() => runEnrollmentBlocks(true)}
                        disabled={devLoading !== null || !enrollmentRows}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-maroon-600 text-white hover:bg-maroon-700 disabled:opacity-50 transition"
                      >
                        Apply (Confirm)
                      </button>
                      {devLoading === 'apply_enrollment_blocks' && <span className="text-xs text-maroon-600">Running…</span>}
                    </div>
                  </div>

                  {devResult && (
                    <div className="mt-5 bg-gray-50 dark:bg-[#111] border border-gray-200 dark:border-[#333] rounded-lg p-4">
                      <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-2 uppercase tracking-wide">
                        Result — {devResult.action}
                      </div>
                      {devResult.error ? (
                        <div className="text-sm text-red-600">{devResult.error}</div>
                      ) : (
                        <pre className="text-xs text-gray-700 dark:text-gray-300 overflow-x-auto whitespace-pre-wrap">
                          {JSON.stringify(devResult.data, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Records for Admin */}
            {['Courses', 'Blocks', 'Faculty', 'Room'].includes(tab) && (
              <div className="space-y-6">
                <div className="flex justify-between items-center bg-white dark:bg-[#1a1a1a] p-4 rounded-xl border border-gray-200 dark:border-[#333] shadow-sm">
                  <div className="flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-gray-400">
                    <Building className="w-4 h-4" /> Select Department to View:
                  </div>
                  <select 
                    value={selectedRecordDept} 
                    onChange={e => setSelectedRecordDept(e.target.value)}
                    className="border border-gray-300 dark:border-[#444] rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-gray-50 dark:bg-[#111] dark:text-white"
                  >
                    {Object.keys(status).length > 0 ? Object.keys(status).sort().map(d => (
                      <option key={d} value={d}>{d}</option>
                    )) : <option value="">Loading...</option>}
                  </select>
                </div>
                
                {selectedRecordDept ? (
                  <>
                    {tab === 'Courses' && <CoursesTab dept={selectedRecordDept} />}
                    {tab === 'Blocks' && <BlocksTab dept={selectedRecordDept} />}
                    {tab === 'Faculty' && <FacultyTab dept={selectedRecordDept} />}
                    {tab === 'Room' && <RoomTab dept={selectedRecordDept} />}
                  </>
                ) : (
                  <div className="text-center p-8 text-gray-500">Please select a department above to view {tab} data.</div>
                )}
              </div>
            )}

          </main>
        </div>

        {/* Floating Chat Button */}
        <button className="fixed bottom-8 right-8 bg-yellow-400 hover:bg-yellow-500 text-maroon-900 w-14 h-14 rounded-2xl shadow-lg flex items-center justify-center transition-transform hover:scale-105 z-50">
          <MessageSquare className="w-6 h-6" />
        </button>

      </div>
    </div>
  )
}

/* --- Sub-Components --- */

function SidebarItem({ icon: Icon, label, active, onClick, expanded }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 px-5 py-2.5 transition-colors ${active
        ? 'bg-gradient-to-r from-orange-500 to-orange-400 text-white font-medium shadow-sm'
        : 'text-maroon-200 dark:text-gray-400 hover:bg-maroon-700 dark:hover:bg-[#333] hover:text-white'
        }`}
    >
      <Icon className={`w-5 h-5 flex-shrink-0 ${active ? 'text-white' : 'text-maroon-300 dark:text-gray-500'}`} />
      {expanded && <span className="text-sm whitespace-nowrap">{label}</span>}
    </button>
  )
}

function StatCard({ value, label, icon, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={`w-full bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm flex flex-col justify-center transition-colors duration-300 text-left ${onClick ? 'hover:border-maroon-300 dark:hover:border-gray-500 hover:shadow-md transition' : ''}`}
    >
      {icon && <div className="text-maroon-600 dark:text-red-400 mb-2">{icon}</div>}
      <div className="text-3xl font-bold text-gray-900 dark:text-white">{value}</div>
      <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">{label}</div>
    </Tag>
  )
}

function ActivityItem({ title, date }) {
  return (
    <div className="border-l-2 border-gray-200 dark:border-[#444] pl-4 py-1 transition-colors">
      <div className="text-sm text-gray-800 dark:text-gray-200">{title}</div>
      <div className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{date}</div>
    </div>
  )
}

function QuickLink({ title, subtitle, icon, onClick }) {
  return (
    <button onClick={onClick} className="w-full flex items-center justify-between p-3 border border-gray-100 dark:border-[#333] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition text-left group">
      <div className="flex items-center gap-3">
        {icon}
        <div>
          <div className="text-sm font-medium text-gray-800 dark:text-white group-hover:text-maroon-700 dark:group-hover:text-white transition">{title}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400">{subtitle}</div>
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-gray-300 dark:text-gray-500 group-hover:text-maroon-500 dark:group-hover:text-white transition" />
    </button>
  )
}

// Small circular progress ring for the readiness hero card.
function ReadinessRing({ ready, total }) {
  const pct = total ? ready / total : 0
  const radius = 42
  const circumference = 2 * Math.PI * radius
  return (
    <div className="w-24 h-24 relative shrink-0">
      <svg className="w-24 h-24 -rotate-90" viewBox="0 0 96 96">
        <circle cx="48" cy="48" r={radius} stroke="white" strokeOpacity="0.2" strokeWidth="8" fill="none" />
        <circle
          cx="48" cy="48" r={radius} stroke="white" strokeWidth="8" fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - pct)}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-xl font-bold text-white">
        {total ? Math.round(pct * 100) : 0}%
      </div>
    </div>
  )
}

// Renders a past ISO/DB timestamp as a friendly relative time ("5m ago",
// "3h ago", "2d ago"), falling back to a plain date once it's old enough
// that "X days ago" stops being useful at a glance.
function timeAgo(dateStr) {
  if (!dateStr) return ''
  const then = new Date(dateStr.includes('T') || dateStr.endsWith('Z') ? dateStr : dateStr.replace(' ', 'T') + 'Z')
  if (isNaN(then.getTime())) return dateStr
  const diffMs = Date.now() - then.getTime()
  const diffMin = Math.floor(diffMs / 60000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay}d ago`
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}