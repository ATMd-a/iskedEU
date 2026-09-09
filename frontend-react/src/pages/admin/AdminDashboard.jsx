import { useState, useEffect, useMemo } from 'react'
import Navbar from '../../components/shared/Navbar'
import ScheduleTabs from '../../components/admin/ScheduleTabs'
import AgentInsights from '../../components/admin/AgentInsights'
import API from '../../api'
import logo from '../../assets/logoisked.png'
import CoursesTab from '../../components/secretary/CoursesTab'
import BlocksTab from '../../components/secretary/BlocksTab'
import FacultyTab from '../../components/secretary/FacultyTab'
import RoomTab from '../../components/secretary/RoomTab'
import {
  RefreshCw, Play, Plus, Trash2, Users, Calendar, BarChart3,
  Home, Building, BookOpen, Layers, Clock, Settings, Moon, Sun, LogOut,
  MessageSquare, ChevronRight, Menu
} from 'lucide-react'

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
  const [msg, setMsg] = useState('')
  const [resetConfirm, setResetConfirm] = useState('')
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'secretary', dept_code: '' })

  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [isDarkMode, setIsDarkMode] = useState(false)
  const [selectedRecordDept, setSelectedRecordDept] = useState('')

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


  useEffect(() => {
    loadStatus()
    loadLatestSchedule()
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

  const saveGEProvider = async (dept, isGEProvider) => {
    try {
      await API.post(`/admin/dept/${dept}/ge_provider`, { is_ge_provider: isGEProvider })
      setMsg(`${dept} ${isGEProvider ? 'is now' : 'is no longer'} a GE Faculty Provider`)
      loadStatus()
    } catch { setMsg('Failed to save GE Faculty Provider setting') }
  }

  const runSchedule = async (semester) => {
    setLoading(true)
    setMsg(`Running semester ${semester}...`)
    try {
      const res = await API.post('/admin/run_schedule', { semester })
      setScheduleData(res.data)
      setMsg(`Schedule complete — ${res.data.label}`)
      loadRuns()
      setTab('Schedule')
    } catch { setMsg('Scheduling failed') }
    finally { setLoading(false) }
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

  const deleteUser = async (id) => {
    try {
      await API.delete(`/admin/users/${id}`)
      setMsg('🗑 User deleted')
      loadUsers()
    } catch { setMsg('Failed to delete user') }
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

  const resetScheduleData = async () => {
    if (resetConfirm !== 'RESET') {
      setMsg('Type RESET in the confirmation box first')
      return
    }
    try {
      await API.delete('/admin/reset/schedule_data')
      setMsg('🗑 All schedule runs cleared')
      setScheduleData(null)
      setRuns([])
      setResetConfirm('')
    } catch { setMsg('Reset failed') }
  }

  const resetAll = async () => {
    if (resetConfirm !== 'RESET ALL') {
      setMsg('Type RESET ALL in the confirmation box first')
      return
    }
    try {
      await API.delete('/admin/reset/all')
      setMsg('🗑 All data cleared — departments must re-upload faculty and rooms')
      setScheduleData(null)
      setRuns([])
      setResetConfirm('')
      loadStatus()
    } catch { setMsg('Reset failed') }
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

            {msg && (
              <div className="mb-4 bg-maroon-50 dark:bg-red-900/30 border border-maroon-200 dark:border-red-800 text-maroon-800 dark:text-red-400 rounded-lg px-4 py-2 text-sm flex items-center justify-between">
                {msg}
                <button onClick={() => setMsg('')} className="text-maroon-500 dark:text-red-300 hover:text-maroon-700 dark:hover:text-red-100">✕</button>
              </div>
            )}

            {/* ROUTING LOGIC */}
            {tab === 'Home' && (
              <div className="space-y-8 max-w-6xl">
                {/* Home Header */}
                <div>
                  <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Welcome, Admin</h1>
                  <p className="text-gray-500 dark:text-gray-400 mt-1">Your AI-powered class scheduling assistant. Let's build your department's schedule together.</p>
                  <div className="mt-6 font-bold text-gray-800 dark:text-white">1st Semester – SY 2026-2027</div>
                </div>

                {/* Stats Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <StatCard value={totalSubjects || '0'} label="Sections" />
                  <StatCard value={totalBlocks || '0'} label="Blocks" />
                  <StatCard value={totalFaculty || '0'} label="Faculties" />
                  <StatCard value={totalRooms || '0'} label="Rooms" />
                </div>

                {/* Main Content Layout: Left = Department Readiness (Top) + Recent Activity (Bottom), Right = Thin Quick Setup & Export */}
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

                  {/* LEFT SECTION (Row-by-Row Stack) — Takes 3 columns */}
                  <div className="lg:col-span-3 flex flex-col gap-6">

                    {/* 1. Department Readiness (Top) */}
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm transition-colors duration-300">
                      <div className="flex justify-between items-center mb-4">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Department Readiness</h3>
                        <button onClick={loadStatus} className="text-gray-400 dark:text-gray-500 hover:text-maroon-600 dark:hover:text-white transition">
                          <RefreshCw className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="space-y-3">
                        {Object.entries(status).length === 0 && (
                          <div className="text-sm text-gray-400 dark:text-gray-500 py-4 text-center">No department data.</div>
                        )}
                        {Object.entries(status).map(([dept, d]) => (
                          <div key={dept} className="flex items-center justify-between p-3 border border-gray-100 dark:border-[#333] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition">
                            <div>
                              <div className="font-bold text-gray-800 dark:text-white">{dept}</div>
                              <div className="text-xs text-gray-500 dark:text-gray-400">
                                {d.programs?.join(', ') || 'Department'}
                              </div>
                            </div>
                            <span className={`text-xs px-3 py-1 rounded-full font-bold ${d.ready ? 'bg-green-600 dark:bg-green-900/50 text-white dark:text-green-400' : 'bg-red-700 dark:bg-red-900/50 text-white dark:text-red-400'
                              }`}>
                              {d.ready ? 'Ready' : 'Not Ready'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 2. Recent Activity (Bottom) */}
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm transition-colors duration-300">
                      <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Recent Activity</h3>
                      <div className="space-y-4">
                        <ActivityItem title="Department set the status as Ready" date="Mar 12, 2025 11:00 am" />
                        <ActivityItem title="Fix the lack of faculty in Animation" date="Mar 12, 2025 11:00 am" />
                        <ActivityItem title="Uploaded a Faculty File" date="Mar 12, 2025 11:00 am" />
                      </div>
                    </div>

                  </div>

                  {/* RIGHT SECTION: Quick Set up & Quick Export — Takes 1 column */}
                  <div className="lg:col-span-1 space-y-6">
                    {/* Quick Set up */}
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-4 shadow-sm transition-colors duration-300">
                      <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Quick Set up</h3>
                      <div className="space-y-2">
                        <QuickLink title="Academic Term" subtitle="Manage in Settings" />
                        <QuickLink title="LLM API" subtitle="Manage in Settings" />
                        <QuickLink title="Others" subtitle="Manage in Settings" />
                      </div>
                    </div>

                    {/* Quick Export */}
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-4 shadow-sm transition-colors duration-300">
                      <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Quick Export</h3>
                      <div className="space-y-2">
                        <QuickLink title="Courses" subtitle="Recorded data" icon={<BookOpen className="w-4 h-4 text-red-500 dark:text-red-400" />} />
                        <QuickLink title="Faculty" subtitle="Recorded data" icon={<Users className="w-4 h-4 text-red-500 dark:text-red-400" />} />
                        <QuickLink title="Block" subtitle="Recorded data" icon={<Layers className="w-4 h-4 text-red-500 dark:text-red-400" />} />
                        <QuickLink title="Room" subtitle="Recorded data" icon={<Building className="w-4 h-4 text-red-500 dark:text-red-400" />} />
                      </div>
                    </div>
                  </div>

                </div>
              </div>
            )}

            {tab === 'Scheduler' && (
              <div className="space-y-6 max-w-4xl">
                <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Scheduler Engine</h2>

                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                  <h3 className="font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center gap-2">
                    <Play className="w-5 h-5 text-maroon-600 dark:text-red-400" /> Run Schedule Generation
                  </h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                    Ensure all departments are marked as "Ready" before running the scheduling algorithm.
                    This process might take a few moments.
                  </p>
                  <div className="flex flex-wrap gap-4">
                    {[['1st Semester', 1], ['2nd Semester', 2], ['Summer', 3]].map(([label, sem]) => (
                      <button
                        key={sem}
                        onClick={() => runSchedule(sem)}
                        disabled={loading}
                        className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white px-6 py-3 rounded-lg text-sm font-medium transition shadow-sm"
                      >
                        <Play className="w-4 h-4 fill-current" /> {label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* EXPORT SECTION */}
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                  <h3 className="font-semibold text-gray-700 dark:text-gray-200 mb-4 flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-maroon-600 dark:text-red-400" /> Export Schedule Data
                  </h3>
                  <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">
                    Download the latest generated schedule as a formatted ZIP file containing the Master Schedule and departmental breakdowns.
                  </p>
                  <div className="flex flex-wrap gap-4">
                      <button
                        onClick={() => runs.length > 0 ? handleExportZip(runs[0].run_id) : setMsg('No runs available to export')}
                        disabled={loading || runs.length === 0}
                        className="flex items-center gap-2 bg-maroon-600 hover:bg-maroon-700 disabled:opacity-50 text-white px-6 py-3 rounded-lg text-sm font-medium transition shadow-sm"
                      >
                        Export Latest Schedule (ZIP)
                      </button>
                  </div>
                </div>

                {/* DANGER ZONE */}
                <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-red-200 dark:border-red-900/50 p-6 shadow-sm transition-colors duration-300">
                  <h3 className="font-semibold text-red-700 dark:text-red-400 mb-2 flex items-center gap-2">
                    ⚠️ Danger Zone
                  </h3>
                  <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                    These actions cannot be undone. Subjects, programs, and block counts are preserved.
                    Faculty and rooms must be re-uploaded by each department at the start of each semester.
                  </p>

                  <div className="space-y-6">
                    <div className="flex items-center justify-between gap-4 flex-wrap">
                      <div>
                        <p className="font-medium text-gray-800 dark:text-white">Clear Schedule Runs</p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Deletes all past schedule results. Faculty, rooms, and subjects stay intact.</p>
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
                          Clears schedule runs, faculty, rooms, and ready status. Use at the start of each new semester.
                        </p>
                      </div>
                      <button
                        onClick={resetAll}
                        className="flex-shrink-0 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition shadow-sm"
                      >
                        New Semester Reset
                      </button>
                    </div>

                    <div className="mt-4 p-4 bg-red-50 dark:bg-red-900/10 rounded-lg border border-red-100 dark:border-red-900/30">
                      <label className="block text-sm text-gray-700 dark:text-gray-300 mb-2 font-medium">
                        Type <code className="bg-white dark:bg-[#111] border border-red-200 dark:border-red-800 px-1.5 py-0.5 rounded text-red-600 dark:text-red-400 font-mono text-xs">RESET</code> or <code className="bg-white dark:bg-[#111] border border-red-200 dark:border-red-800 px-1.5 py-0.5 rounded text-red-600 dark:text-red-400 font-mono text-xs">RESET ALL</code> to confirm:
                      </label>
                      <input
                        className="border border-red-200 dark:border-red-900/50 rounded-lg px-4 py-2 w-full max-w-sm focus:outline-none focus:ring-2 focus:ring-red-400 dark:focus:ring-red-600 bg-white dark:bg-[#111] dark:text-white transition-colors"
                        placeholder="Type to confirm..."
                        value={resetConfirm}
                        onChange={e => setResetConfirm(e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === 'Departments' && (
              <div className="space-y-6 max-w-6xl">
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Departments Config</h2>
                  <button
                    onClick={loadStatus}
                    className="flex items-center gap-2 bg-maroon-500 hover:bg-maroon-600 text-white px-4 py-2 rounded-lg text-sm transition shadow-sm"
                  >
                    <RefreshCw className="w-4 h-4" /> Refresh
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {Object.entries(status).map(([dept, d]) => (
                    <div key={dept} className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-5 transition-colors duration-300">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-maroon-800 dark:text-white text-xl">{dept}</h3>
                        <span className={`text-xs px-3 py-1 rounded-full font-medium ${d.ready ? 'bg-green-100 text-green-700 dark:bg-green-900/50 dark:text-green-400' : 'bg-yellow-100 text-yellow-700 dark:bg-yellow-900/50 dark:text-yellow-400'
                          }`}>
                          {d.ready ? '✅ Ready' : '⏳ Not Ready'}
                        </span>
                      </div>
                      <div className="space-y-2 text-sm text-gray-600 dark:text-gray-400 mb-5 bg-gray-50 dark:bg-[#222] p-3 rounded-lg transition-colors duration-300">
                        <div className="flex justify-between"><span>Programs:</span> <span className="font-medium text-gray-800 dark:text-gray-200">{d.programs?.join(', ') || '—'}</span></div>
                        <div className="flex justify-between"><span>Subjects:</span> <span className="font-medium text-gray-800 dark:text-gray-200">{d.total_subjects}</span></div>
                        <div className="flex justify-between"><span>Faculty:</span> <span className="font-medium text-gray-800 dark:text-gray-200">{d.faculty}</span></div>
                        {d.ge_provider && (
                          <div className="flex justify-between"><span>GE Faculty:</span> <span className="font-medium text-gray-800 dark:text-gray-200">{d.ge_faculty}</span></div>
                        )}
                        <div className="flex justify-between"><span>Rooms:</span> <span className="font-medium text-gray-800 dark:text-gray-200">{d.rooms}</span></div>
                      </div>
                      <div className="space-y-3">
                        <div>
                          <label className="text-sm font-medium text-gray-700 dark:text-gray-300 block mb-1.5">Scheduling Pattern</label>
                          <select
                            defaultValue={d.pattern || 'standard'}
                            onChange={e => savePattern(dept, e.target.value)}
                            className="w-full text-sm border border-gray-300 dark:border-[#444] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white transition-colors"
                          >
                            <option value="standard">Standard (MW/TTH/F)</option>
                            <option value="lecture_lab_split">Lecture/Lab Split</option>
                          </select>
                        </div>
                        <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
                          <input
                            type="checkbox"
                            defaultChecked={d.ge_provider || false}
                            onChange={e => saveGEProvider(dept, e.target.checked)}
                            className="w-4 h-4 rounded border-gray-300 dark:border-[#444] text-maroon-600 focus:ring-maroon-400"
                          />
                          GE Faculty Provider — this department's GE roster teaches minor subjects for every department
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {tab === 'Schedule' && (
              <div className="space-y-6 max-w-6xl">
                <h2 className="text-2xl font-bold text-gray-800 dark:text-white">Schedule Results</h2>
                {scheduleData ? (
                  (() => {
                    // Every department here is a real secretary account
                    // (see get_all_dept_codes on the backend) — filtering
                    // by dept means filtering by which secretary's data
                    // an assignment/conflict belongs to.
                    const deptOptions = Object.keys(status).sort()

                    return (
                      <>
                        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                          <div className="flex flex-wrap items-center justify-between gap-3 mb-6 border-b border-gray-100 dark:border-[#333] pb-4">
                            <h3 className="text-lg font-bold text-gray-800 dark:text-white flex items-center gap-2">
                              <BarChart3 className="w-5 h-5 text-maroon-600 dark:text-red-400" /> {scheduleData.label}
                            </h3>
                            <div className="flex items-center gap-3">
                              <div className="text-sm text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#222] px-3 py-1 rounded-lg border border-gray-200 dark:border-[#333]">
                                <span className="font-medium text-gray-700 dark:text-gray-200">{filteredAssignments.length}</span> assignments ·{' '}
                                <span className="font-medium text-red-600 dark:text-red-400">{filteredConflicts.length}</span> conflicts
                              </div>
                              <select
                                value={scheduleDeptFilter}
                                onChange={e => setScheduleDeptFilter(e.target.value)}
                                className="text-sm border border-gray-300 dark:border-[#444] rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-maroon-400 bg-white dark:bg-[#111] dark:text-white"
                              >
                                <option value="ALL">All Departments</option>
                                {deptOptions.map(d => <option key={d} value={d}>{d}</option>)}
                              </select>
                            </div>
                          </div>
                          <ScheduleTabs
                            assignments={filteredAssignments}
                            conflicts={filteredConflicts}
                          />
                        </div>
                        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-sm border border-gray-200 dark:border-[#333] p-6 transition-colors duration-300">
                          <AgentInsights data={scheduleData} />
                        </div>
                      </>
                    )
                  })()
                ) : (
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-12 text-center flex flex-col items-center justify-center transition-colors duration-300">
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
                            <td className="px-6 py-4 text-gray-500 dark:text-gray-400 font-mono text-xs">{r.run_id.slice(0, 8)}...</td>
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
                                  onClick={() => deleteUser(u.id)}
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
                      onClick={() => runDevAction('mark_all_ready', 'Marking all departments Ready')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">4. Mark All Departments Ready</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Ready-flags every department that has at least one uploaded program.</div>
                      {devLoading === 'mark_all_ready' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
                    <button
                      onClick={() => runDevAction('seed_ccms_blocks', 'Seeding CCMS only — 24 blocks, 1st sem')}
                      disabled={devLoading !== null}
                      className="text-left p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-maroon-400 disabled:opacity-50 transition"
                    >
                      <div className="font-semibold text-sm text-gray-800 dark:text-white mb-1">5. Seed CCMS Only — 24 Blocks</div>
                      <div className="text-xs text-gray-500 dark:text-gray-400">Loads only CCMS's curriculum/faculty/rooms, spreads a total of 24 blocks across its curriculum, and marks CCMS Ready — for a fast 1st-sem test run.</div>
                      {devLoading === 'seed_ccms_blocks' && <div className="text-xs text-maroon-600 mt-2">Running…</div>}
                    </button>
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

function StatCard({ value, label }) {
  return (
    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm flex flex-col justify-center transition-colors duration-300">
      <div className="text-3xl font-bold text-gray-900 dark:text-white">{value}</div>
      <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">{label}</div>
    </div>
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

function QuickLink({ title, subtitle, icon }) {
  return (
    <button className="w-full flex items-center justify-between p-3 border border-gray-100 dark:border-[#333] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition text-left group">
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