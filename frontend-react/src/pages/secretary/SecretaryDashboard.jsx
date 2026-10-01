import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import API from '../../api'
import {
  Home, Play, BookOpen, Layers, Users, Building,
  Calendar, AlertTriangle, Clock, Moon, Sun, LogOut, Menu,
  Plus, ChevronRight, MessageSquare, Download, Pencil, Trash2, ChevronDown, Search, X, Upload,
  CheckCircle2, XCircle
} from 'lucide-react'
import FacultyTab from '../../components/secretary/FacultyTab'
import RoomTab from '../../components/secretary/RoomTab'
import BlocksTab from '../../components/secretary/BlocksTab'
import CoursesTab from "../../components/secretary/CoursesTab";

import ScheduleTab from '../../components/shared/ScheduleTab'
import ConflictsTab from '../../components/secretary/ConflictsTab'
import AuditTab from '../../components/shared/AuditTab'
import SchedulerFlow from '../../components/secretary/SchedulerFlow'
import logo from '../../assets/logoisked.png'

const DEPT_NAMES = {
  'CCMS': 'College of Computing and Multimedia Studies',
  'CASCED': 'College of Arts and Sciences / College of Education',
}

export default function SecretaryDashboard() {
  const { user, logout } = useAuth()
  const dept = user?.dept || 'CCMS'
  const deptFullName = DEPT_NAMES[dept?.toUpperCase()] || dept?.toUpperCase()

  const [tab, setTab] = useState('Home')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [isDarkMode, setIsDarkMode] = useState(false)

  // --- Home tab: real counts, real recent activity, real setup status —
  // replaces what used to be hardcoded "0"s and a hardcoded activity feed.
  const [homeCounts, setHomeCounts] = useState({ subjects: 0, blocks: 0, faculty: 0, rooms: 0 })
  const [homeStatus, setHomeStatus] = useState(null) // { faculty_uploaded, rooms_uploaded, ready, programs }
  const [homeActivity, setHomeActivity] = useState([])
  const [homeLatestRun, setHomeLatestRun] = useState(null)
  const [homeLoading, setHomeLoading] = useState(true)

  const loadHomeData = async () => {
    setHomeLoading(true)
    try {
      const [subjectsRes, blocksRes, facultyRes, roomsRes, statusRes, activityRes, runsRes] = await Promise.all([
        API.get(`/dept/${dept}/subjects`).catch(() => ({ data: [] })),
        API.get(`/dept/${dept}/blocks`).catch(() => ({ data: [] })),
        API.get(`/dept/${dept}/faculty`).catch(() => ({ data: [] })),
        API.get(`/dept/${dept}/rooms`).catch(() => ({ data: [] })),
        API.get(`/dept/${dept}/status`).catch(() => ({ data: null })),
        API.get(`/dept/${dept}/audit-logs?limit=6`).catch(() => ({ data: { items: [] } })),
        API.get(`/dept/${dept}/schedule/runs`).catch(() => ({ data: [] })),
      ])
      setHomeCounts({
        subjects: subjectsRes.data?.length || 0,
        blocks: blocksRes.data?.length || 0,
        faculty: facultyRes.data?.length || 0,
        rooms: roomsRes.data?.length || 0,
      })
      setHomeStatus(statusRes.data)
      setHomeActivity(activityRes.data?.items || [])
      setHomeLatestRun(runsRes.data?.[0] || null)
    } finally {
      setHomeLoading(false)
    }
  }

  useEffect(() => {
    loadHomeData()
  }, [dept])

  useEffect(() => {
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

  // Handlers for later
  const handleTabChange = (newTab) => {
    setTab(newTab)
  }

  return (
    <div className={`min-h-screen font-sans`}>
      <div className="flex h-screen bg-gray-50 dark:bg-[#111111] overflow-hidden transition-colors duration-300">
        
        {/* SIDEBAR */}
        <div className={`${sidebarOpen ? 'w-64' : 'w-20'} bg-maroon-800 dark:bg-[#1a1a1a] text-white transition-all duration-300 flex flex-col shrink-0 z-20 border-r border-transparent dark:border-[#222]`}>
          {/* Logo / Header */}
          <div className="h-16 flex items-center px-4 gap-3 border-b border-maroon-700 dark:border-[#333]">
            <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1 hover:bg-maroon-700 dark:hover:bg-[#333] rounded transition">
              <Menu className="w-5 h-5 text-white" />
            </button>
            {sidebarOpen && (
              <div className="flex-1 flex items-center justify-start overflow-hidden">
                <img src={logo} alt="IskedEU Logo" className="h-8 w-auto object-contain max-w-full" />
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
                <SidebarItem icon={AlertTriangle} label="Conflicts" active={tab === 'Conflicts'} onClick={() => handleTabChange('Conflicts')} expanded={sidebarOpen} />
                <SidebarItem icon={Clock} label="Audit Trail" active={tab === 'Audit Trail'} onClick={() => handleTabChange('Audit Trail')} expanded={sidebarOpen} />
              </div>
            </div>
          </div>

          {/* Bottom Section */}
          <div className="p-4 border-t border-maroon-700 dark:border-[#333] space-y-1 shrink-0">
            <SidebarItem 
              icon={isDarkMode ? Sun : Moon} 
              label={isDarkMode ? "Light Mode" : "Dark Mode"} 
              onClick={toggleDarkMode} 
              expanded={sidebarOpen} 
            />
            <SidebarItem icon={LogOut} label="Sign out" onClick={() => logout ? logout() : (window.location.href = '/')} expanded={sidebarOpen} />
          </div>
        </div>

        {/* MAIN CONTENT AREA */}
        <div className="flex-1 flex flex-col h-full overflow-hidden relative">
          {/* Top Header */}
          <header className="h-16 bg-white dark:bg-[#1a1a1a] border-b border-gray-200 dark:border-[#222] shrink-0 flex items-center px-6 transition-colors duration-300">
            <h2 className="text-sm font-medium text-gray-600 dark:text-gray-400">{deptFullName}</h2>
          </header>

          {/* Scrollable Content */}
          <main className="flex-1 overflow-y-auto p-6 md:p-8">
            
            {tab === 'Home' && (
              <div className="max-w-7xl mx-auto flex flex-col xl:flex-row gap-6">

                {/* Left Main Area (approx 3/4 width) */}
                <div className="flex-1 space-y-6">

                  {/* Welcome & Action Cards */}
                  <div>
                    <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
                      <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Welcome, {dept?.toUpperCase()}</h1>
                      <button onClick={loadHomeData} className="text-xs text-gray-400 dark:text-gray-500 hover:text-maroon-600 dark:hover:text-white transition flex items-center gap-1">
                        Refresh
                      </button>
                    </div>
                    <p className="text-gray-500 dark:text-gray-400 mb-6">Your AI-powered class scheduling assistant. Let's build your department's schedule together.</p>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <ActionCard
                        title="Start Schedule"
                        description="I'll guide you step-by-step and it will only takes a few minutes."
                        onClick={() => setTab('Scheduler')}
                      />
                      <ActionCard
                        title="Manual Schedule"
                        description="Manually assign a faculty, room & time for an unresolved conflict"
                        onClick={() => setTab('Conflicts')}
                      />
                      <ActionCard
                        title="See Reports"
                        description="See reports from the generated schedule"
                        onClick={() => setTab('Schedule')}
                      />
                    </div>
                  </div>

                  {/* Semester & Stats */}
                  <div className="pt-2">
                    <h2 className="text-sm font-bold text-gray-900 dark:text-white mb-3">1st Semester – SY 2026-2027</h2>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <StatCard value={homeCounts.subjects} label="Courses" onClick={() => setTab('Courses')} />
                      <StatCard value={homeCounts.blocks} label="Blocks" onClick={() => setTab('Blocks')} />
                      <StatCard value={homeCounts.faculty} label="Faculty" onClick={() => setTab('Faculty')} />
                      <StatCard value={homeCounts.rooms} label="Rooms" onClick={() => setTab('Room')} />
                    </div>
                  </div>

                  {/* Bottom Panels: Activity & Readiness */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-col h-[300px] transition-colors duration-300">
                      <div className="px-5 py-4 border-b border-gray-100 dark:border-[#333]">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Recent Activity</h3>
                      </div>
                      <div className="p-5 flex-1 overflow-y-auto">
                        {homeLoading ? (
                          <div className="h-full text-gray-400 text-sm flex items-center justify-center">Loading…</div>
                        ) : homeActivity.length === 0 ? (
                          <div className="h-full text-gray-400 text-sm flex items-center justify-center text-center px-4">
                            No activity recorded yet — it'll show up here once you upload data or run a schedule.
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {homeActivity.map(log => (
                              <div key={log.id} className="border-l-2 border-gray-200 dark:border-[#444] pl-4 py-1">
                                <div className="text-sm text-gray-800 dark:text-gray-200">{log.description}</div>
                                <div className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{homeTimeAgo(log.time)} · {log.actor}</div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-col h-[300px] transition-colors duration-300">
                      <div className="px-5 py-4 border-b border-gray-100 dark:border-[#333] flex items-center justify-between">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Data Readiness Check</h3>
                        {homeStatus && (
                          <span className={`text-[10px] px-2.5 py-1 rounded-full font-bold ${homeStatus.ready
                            ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                            : 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400'}`}>
                            {homeStatus.ready ? 'Ready' : 'Not Ready'}
                          </span>
                        )}
                      </div>
                      <div className="p-5 flex-1 overflow-y-auto">
                        {homeLoading ? (
                          <div className="h-full text-gray-400 text-sm flex items-center justify-center">Loading…</div>
                        ) : (
                          <div className="space-y-3">
                            <ReadinessCheckItem ok={homeCounts.subjects > 0} label="Curriculum uploaded" onClick={() => setTab('Courses')} />
                            <ReadinessCheckItem ok={!!homeStatus?.faculty_uploaded} label="Faculty uploaded" onClick={() => setTab('Faculty')} />
                            <ReadinessCheckItem ok={!!homeStatus?.rooms_uploaded} label="Rooms uploaded" onClick={() => setTab('Room')} />
                            <ReadinessCheckItem ok={homeCounts.blocks > 0} label="Blocks added" onClick={() => setTab('Blocks')} />
                            <ReadinessCheckItem ok={!!homeStatus?.ready} label="Marked Ready for scheduling" onClick={() => setTab('Scheduler')} />
                            {homeLatestRun && (
                              <div className="text-xs text-gray-400 dark:text-gray-500 pt-2 mt-2 border-t border-gray-100 dark:border-[#333]">
                                Last schedule: {homeLatestRun.label} · {homeTimeAgo(homeLatestRun.created_at)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                </div>

                {/* Right Sidebar (approx 1/4 width) */}
                <div className="w-full xl:w-[320px] flex flex-col gap-6 shrink-0 mt-6 xl:mt-0 pt-2">

                  {/* Set up Shortcuts */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm p-5 transition-colors duration-300">
                    <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Set up Shortcuts</h3>
                    <div className="space-y-3">
                      <ShortcutLink title="Curriculum" subtitle="Manage courses" icon={<BookOpen className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Courses')} />
                      <ShortcutLink title="Faculty" subtitle="Manage faculties" icon={<Users className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Faculty')} />
                      <ShortcutLink title="Blocks" subtitle="Manage blocks" icon={<Layers className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Blocks')} />
                      <ShortcutLink title="Rooms" subtitle="Manage room" icon={<Building className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Room')} />
                    </div>
                  </div>

                  {/* Quick Links */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm p-5 transition-colors duration-300">
                    <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Reports</h3>
                    <div className="space-y-3">
                      <ShortcutLink title="Schedule" subtitle="View generated schedule" icon={<Calendar className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Schedule')} />
                      <ShortcutLink title="Conflicts" subtitle="Resolve scheduling issues" icon={<AlertTriangle className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Conflicts')} />
                      <ShortcutLink title="Audit Trail" subtitle="See all activity" icon={<Clock className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} onClick={() => setTab('Audit Trail')} />
                    </div>
                  </div>

                </div>

              </div>
            )}

            {tab === 'Courses' && <CoursesTab dept={dept} />}
            {tab === 'Faculty' && <FacultyTab dept={dept} isGEProvider={user?.isGEProvider} />}
            {tab === 'Room' && <RoomTab dept={dept} />}
            {tab === 'Blocks' && <BlocksTab dept={dept} />}
            {tab === 'Schedule' && <ScheduleTab dept={dept} isGEProvider={user?.isGEProvider} />}
            {tab === 'Conflicts' && <ConflictsTab dept={dept} />}
            {tab === 'Audit Trail' && <AuditTab dept={dept} />}

            {tab === 'Scheduler' && <SchedulerFlow dept={dept} isGEProvider={user?.isGEProvider} />}
            {tab !== 'Home' && tab !== 'Courses' && tab !== 'Faculty' && tab !== 'Room' && tab !== 'Blocks' && tab !== 'Schedule' && tab !== 'Conflicts' && tab !== 'Audit Trail' && tab !== 'Scheduler' && (
              <div className="flex flex-col items-center justify-center h-full min-h-[400px] text-gray-400">
                <div className="w-20 h-20 bg-gray-100 dark:bg-[#1a1a1a] rounded-full flex items-center justify-center mb-4 transition-colors duration-300">
                  <Play className="w-8 h-8 text-gray-300 dark:text-gray-600" />
                </div>
                <h2 className="text-2xl font-semibold text-gray-600 dark:text-gray-300 mb-2">{tab}</h2>
                <p className="text-sm dark:text-gray-500">This section is currently under construction for future UI/UX development.</p>
              </div>
            )}
          </main>
        </div>

        {/* Floating Chat Button Placeholder */}
        <button 
          type="button" 
          className="fixed bottom-8 right-8 bg-yellow-400 hover:bg-yellow-500 text-maroon-900 w-14 h-14 rounded-2xl shadow-lg flex items-center justify-center transition-transform hover:scale-105 z-50 cursor-pointer"
          aria-label="Chat placeholder"
        >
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
      className={`w-full flex items-center gap-3 px-5 py-2.5 transition-colors ${
        active
          ? 'bg-gradient-to-r from-orange-500 to-orange-400 text-white font-medium shadow-sm'
          : 'text-maroon-200 dark:text-gray-400 hover:bg-maroon-700 dark:hover:bg-[#333] hover:text-white'
      }`}
    >
      <Icon className={`w-5 h-5 flex-shrink-0 ${active ? 'text-white' : 'text-maroon-300 dark:text-gray-500'}`} />
      {expanded && <span className="text-sm whitespace-nowrap">{label}</span>}
    </button>
  )
}

function ActionCard({ title, description, onClick }) {
  return (
    <button onClick={onClick} className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm hover:shadow-md hover:border-maroon-300 dark:hover:border-gray-500 transition text-left flex gap-4 items-start group min-h-[120px]">
      <div className="bg-red-800 text-white p-1.5 rounded shrink-0 group-hover:bg-red-700 transition">
        <Plus className="w-5 h-5" strokeWidth={3} />
      </div>
      <div>
        <h3 className="font-bold text-gray-900 dark:text-white text-sm mb-1 group-hover:text-red-800 dark:group-hover:text-red-400 transition">{title}</h3>
        <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed pr-2">{description}</p>
      </div>
    </button>
  )
}

function StatCard({ value, label, onClick }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={`w-full text-left bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm flex flex-col justify-center h-[100px] transition-colors duration-300 ${onClick ? 'hover:border-maroon-300 dark:hover:border-gray-500 hover:shadow-md transition' : ''}`}>
      <div className="text-3xl font-bold text-gray-900 dark:text-white">{value}</div>
      <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">{label}</div>
    </Tag>
  )
}

function ShortcutLink({ title, subtitle, icon, onClick }) {
  return (
    <button onClick={onClick} className="w-full flex items-center justify-between p-3 border border-gray-200 dark:border-[#333] rounded-lg hover:border-maroon-400 dark:hover:border-gray-500 hover:bg-maroon-50 dark:hover:bg-[#222] transition text-left group">
      <div className="flex items-center gap-4">
        <div className="text-red-800 bg-red-50 dark:bg-red-900/30 p-1.5 rounded-lg group-hover:bg-red-100 dark:group-hover:bg-red-900/50 transition">
          {icon}
        </div>
        <div>
          <div className="text-sm font-bold text-gray-800 dark:text-white group-hover:text-maroon-700 dark:group-hover:text-white transition">{title}</div>
          <div className="text-[11px] text-gray-500 dark:text-gray-400">{subtitle}</div>
        </div>
      </div>
      <ChevronRight className="w-4 h-4 text-gray-400 dark:text-gray-500 group-hover:text-maroon-500 dark:group-hover:text-white transition" />
    </button>
  )
}

function ReadinessCheckItem({ ok, label, onClick }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 text-left group">
      {ok ? (
        <CheckCircle2 className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0" />
      ) : (
        <XCircle className="w-4 h-4 text-gray-300 dark:text-gray-600 shrink-0" />
      )}
      <span className={`text-sm ${ok ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400 dark:text-gray-500'} group-hover:text-maroon-700 dark:group-hover:text-red-400 transition`}>
        {label}
      </span>
    </button>
  )
}

// Renders a past DB timestamp as a friendly relative time ("5m ago", "3h
// ago", "2d ago"), falling back to a plain date once that stops being
// useful at a glance.
function homeTimeAgo(dateStr) {
  if (!dateStr) return ''
  const then = new Date(dateStr.includes('T') || dateStr.endsWith('Z') ? dateStr : dateStr.replace(' ', 'T') + 'Z')
  if (isNaN(then.getTime())) return dateStr
  const diffMin = Math.floor((Date.now() - then.getTime()) / 60000)
  if (diffMin < 1) return 'just now'
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h ago`
  const diffDay = Math.floor(diffHr / 24)
  if (diffDay < 7) return `${diffDay}d ago`
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

