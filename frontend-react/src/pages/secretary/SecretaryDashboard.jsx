import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../../context/AuthContext'
import API from '../../api'
import {
  Home, Play, BookOpen, Layers, Users, Building,
  Calendar, AlertTriangle, Clock, Moon, Sun, LogOut, Menu,
  Plus, ChevronRight, MessageSquare, Download, Pencil, Trash2, ChevronDown, Search, X, Upload
} from 'lucide-react'
import FacultyTab from '../../components/secretary/FacultyTab'
import RoomTab from '../../components/secretary/RoomTab'
import BlocksTab from '../../components/secretary/BlocksTab'
import ScheduleTab from '../../components/shared/ScheduleTab'
import ConflictsTab from '../../components/secretary/ConflictsTab'
import AuditTab from '../../components/shared/AuditTab'
import SchedulerFlow from '../../components/secretary/SchedulerFlow'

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
              <div className="font-bold text-lg flex items-center gap-1">
                Isked <span className="text-yellow-400">⚡</span> EU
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
                    <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Welcome, {dept?.toUpperCase()}</h1>
                    <p className="text-gray-500 dark:text-gray-400 mb-6">Your AI-powered class scheduling assistant. Let's build your department's schedule together.</p>
                    
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <ActionCard 
                        title="Start Schedule" 
                        description="I'll guide you step-by-step and it will only takes a few minutes."
                      />
                      <ActionCard 
                        title="Manual Schedule" 
                        description="Manually create a schedule for outside the university purposes"
                      />
                      <ActionCard 
                        title="See Reports" 
                        description="See reports from the generated schedule"
                      />
                    </div>
                  </div>

                  {/* Semester & Stats */}
                  <div className="pt-2">
                    <h2 className="text-sm font-bold text-gray-900 dark:text-white mb-3">1st Semester – SY 2026-2027</h2>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <StatCard value="0" label="Sections" />
                      <StatCard value="0" label="Courses" />
                      <StatCard value="0" label="Block" />
                      <StatCard value="0" label="Faculties" />
                    </div>
                  </div>

                  {/* Bottom Panels: Activity & Readiness */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-col h-[300px] transition-colors duration-300">
                      <div className="px-5 py-4 border-b border-gray-100 dark:border-[#333]">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Recent Activity</h3>
                      </div>
                      <div className="p-5 flex-1 overflow-y-auto text-gray-400 text-sm flex items-center justify-center">
                        
                      </div>
                    </div>
                    
                    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-col h-[300px] transition-colors duration-300">
                      <div className="px-5 py-4 border-b border-gray-100 dark:border-[#333]">
                        <h3 className="font-bold text-gray-800 dark:text-white text-sm">Data Readiness Check</h3>
                      </div>
                      <div className="p-5 flex-1 overflow-y-auto text-gray-400 text-sm flex items-center justify-center">
                        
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
                      <ShortcutLink title="Curriculum" subtitle="Manage courses" icon={<BookOpen className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                      <ShortcutLink title="Faculty" subtitle="Manage faculties" icon={<Users className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                      <ShortcutLink title="Blocks" subtitle="Manage blocks" icon={<Layers className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                      <ShortcutLink title="Rooms" subtitle="Manage room" icon={<Building className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                    </div>
                  </div>

                  {/* Quick Export */}
                  <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] shadow-sm p-5 transition-colors duration-300">
                    <h3 className="font-bold text-gray-800 dark:text-white mb-4 text-sm">Quick Export</h3>
                    <div className="space-y-3">
                      <ShortcutLink title="Courses" subtitle="Recorded data" icon={<BookOpen className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                      <ShortcutLink title="Faculty" subtitle="Recorded data" icon={<Users className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                      <ShortcutLink title="Block" subtitle="Recorded data" icon={<Layers className="w-5 h-5 text-red-700 dark:text-red-400" strokeWidth={1.5} />} />
                    </div>
                  </div>

                </div>

              </div>
            )}

            {tab === 'Courses' && <CoursesTab dept={dept} />}
            {tab === 'Faculty' && <FacultyTab dept={dept} />}
            {tab === 'Room' && <RoomTab dept={dept} />}
            {tab === 'Blocks' && <BlocksTab dept={dept} />}
            {tab === 'Schedule' && <ScheduleTab dept={dept} />}
            {tab === 'Conflicts' && <ConflictsTab dept={dept} />}
            {tab === 'Audit Trail' && <AuditTab dept={dept} />}

            {tab === 'Scheduler' && <SchedulerFlow dept={dept} />}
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

function ActionCard({ title, description }) {
  return (
    <button className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm hover:shadow-md transition text-left flex gap-4 items-start group min-h-[120px]">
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

function StatCard({ value, label }) {
  return (
    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm flex flex-col justify-center h-[100px] transition-colors duration-300">
      <div className="text-3xl font-bold text-gray-900 dark:text-white">{value}</div>
      <div className="text-sm text-gray-500 dark:text-gray-400 mt-1">{label}</div>
    </div>
  )
}

function ShortcutLink({ title, subtitle, icon }) {
  return (
    <button className="w-full flex items-center justify-between p-3 border border-gray-200 dark:border-[#333] rounded-lg hover:border-maroon-400 dark:hover:border-gray-500 hover:bg-maroon-50 dark:hover:bg-[#222] transition text-left group">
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

function CoursesTab({ dept }) {
  const [courses, setCourses] = useState([])
  const [loading, setLoading] = useState(true)

  // Filters
  const [selectedProgram, setSelectedProgram] = useState('')
  const [selectedYear, setSelectedYear] = useState('')
  const [selectedSemester, setSelectedSemester] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const rowsPerPage = 10

  // Modals
  const [showAddModal, setShowAddModal] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  
  // File upload
  const fileInputRef = useRef(null)
  
  // Form Data
  const [formData, setFormData] = useState({
    code: '', name: '', units: '', lab_hours: '', lec_hours: '',
    specializations: '', room_tags: '', priority: '', program: ''
  })

  // Dropdown options
  const programs = [...new Set(courses.map(c => c.program))]
  const years = ['1st year', '2nd year', '3rd year', '4th year']
  const semesters = ['1st Semester', '2nd Semester', 'Summer']

  const fetchCourses = async () => {
    try {
      const res = await API.get(`/dept/${dept}/subjects`)
      setCourses(res.data)
    } catch (err) {
      console.error("Failed to load courses:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchCourses()
  }, [dept])

  const handleAddSubject = async (e) => {
    e.preventDefault()
    try {
      await API.post(`/dept/${dept}/subjects/manual`, formData)
      setShowAddModal(false)
      setFormData({
        code: '', name: '', units: '', lab_hours: '', lec_hours: '',
        specializations: '', room_tags: '', priority: '', program: ''
      })
      fetchCourses()
    } catch (err) {
      console.error("Failed to add subject:", err)
      alert("Failed to add subject.")
    }
  }

  const handleImportExcel = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const formDataUpload = new FormData()
    formDataUpload.append("file", file)
    
    try {
      await API.post(`/dept/${dept}/upload/subjects`, formDataUpload)
      setShowImportModal(false)
      fetchCourses()
    } catch (err) {
      console.error("Failed to upload excel:", err)
      alert("Failed to upload Excel file.")
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDeleteAll = async () => {
    if (!window.confirm("Are you sure you want to delete all uploaded subjects? This action cannot be undone.")) return;
    try {
      await API.delete(`/dept/${dept}/subjects`)
      fetchCourses()
    } catch (err) {
      console.error("Failed to delete subjects:", err)
      alert("Failed to delete subjects.")
    }
  }

  const filteredCourses = courses.filter(c => {
    if (selectedProgram && c.program !== selectedProgram) return false
    
    if (selectedYear) {
      const yearInt = parseInt(selectedYear.charAt(0));
      if (c.year !== yearInt) return false;
    }
    
    if (selectedSemester) {
      let semInt = 1;
      if (selectedSemester === '2nd Semester') semInt = 2;
      if (selectedSemester === 'Summer') semInt = 3;
      if (c.sem !== semInt) return false;
    }

    if (searchQuery && !c.code.toLowerCase().includes(searchQuery.toLowerCase()) && !c.name.toLowerCase().includes(searchQuery.toLowerCase())) return false
    return true
  })

  const totalPages = Math.ceil(filteredCourses.length / rowsPerPage)
  const currentTableData = filteredCourses.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  )

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, selectedProgram, selectedYear, selectedSemester])

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Department Courses</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your courses here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-4 md:mt-0">
          <button className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-800 dark:text-red-400 border border-red-800 dark:border-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition shadow-sm">
            <Download className="w-4 h-4" />
            Export
          </button>
          <button 
            onClick={handleDeleteAll}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-800 dark:text-red-400 border border-red-800 dark:border-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition shadow-sm"
          >
            <Trash2 className="w-4 h-4" />
            Clear Data
          </button>
          <button 
            onClick={() => setShowImportModal(true)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-800 dark:text-red-400 border border-red-800 dark:border-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition shadow-sm"
          >
            <Upload className="w-4 h-4" />
            Import Excel
          </button>
          <button 
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Add Subject
          </button>
        </div>
      </div>

      {/* Main Table Card */}
      <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm overflow-hidden flex flex-col transition-colors duration-300">
        
        {/* Filters */}
        <div className="p-4 border-b border-gray-200 dark:border-[#333] flex flex-wrap gap-4 bg-white dark:bg-[#1a1a1a]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input 
              type="text" 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Course..." 
              className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors"
            />
          </div>
          
          <div className="relative min-w-[140px]">
            <select 
              value={selectedProgram}
              onChange={(e) => setSelectedProgram(e.target.value)}
              className={`w-full appearance-none pl-4 pr-10 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors cursor-pointer ${selectedProgram ? 'border-red-500' : 'border-gray-300 dark:border-[#444]'}`}
            >
              <option value="">-Select- (Program)</option>
              {programs.map((p, i) => <option key={i} value={p}>{p}</option>)}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          </div>

          <div className="relative min-w-[120px]">
            <select 
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className={`w-full appearance-none pl-4 pr-10 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors cursor-pointer ${selectedYear ? 'border-red-500' : 'border-gray-300 dark:border-[#444]'}`}
            >
              <option value="">-Select- (Year)</option>
              {years.map((y, i) => <option key={i} value={y}>{y}</option>)}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          </div>

          <div className="relative min-w-[140px]">
            <select 
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value)}
              className={`w-full appearance-none pl-4 pr-10 py-2 text-sm border rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors cursor-pointer ${selectedSemester ? 'border-red-500' : 'border-gray-300 dark:border-[#444]'}`}
            >
              <option value="">-Select- (Semester)</option>
              {semesters.map((s, i) => <option key={i} value={s}>{s}</option>)}
            </select>
            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wider">Code</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Name</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Units</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Lab Hours</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Lec Hours</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Specialization</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Room Tags</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Category</th>
                <th className="px-6 py-4 font-semibold tracking-wider text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {loading ? (
                <tr>
                  <td colSpan="9" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    Loading courses...
                  </td>
                </tr>
              ) : filteredCourses.length === 0 ? (
                <tr>
                  <td colSpan="9" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 bg-gray-50/50 dark:bg-[#1a1a1a]">
                    No data found
                  </td>
                </tr>
              ) : (
                currentTableData.map((d, i) => (
                  <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                    <td className="px-6 py-4 font-medium text-gray-800 dark:text-gray-200">{d.code}</td>
                    <td className="px-6 py-4 text-gray-800 dark:text-gray-200">{d.name}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.units}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.lab}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.lec}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.spec}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.tags}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.cat}</td>
                    <td className="px-6 py-4 flex justify-center gap-3">
                      <button className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination / Footer */}
        <div className="p-4 border-t border-gray-200 dark:border-[#333] flex justify-between items-center bg-gray-50 dark:bg-[#1a1a1a] transition-colors">
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {filteredCourses.length > 0 
              ? `Showing ${(currentPage - 1) * rowsPerPage + 1} to ${Math.min(currentPage * rowsPerPage, filteredCourses.length)} of ${filteredCourses.length} entries` 
              : 'No entries'}
          </span>
          <div className="flex gap-2">
            <button 
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1 || filteredCourses.length === 0}
              className="bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#333] text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button 
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages || filteredCourses.length === 0}
              className="bg-red-800 dark:bg-red-700 hover:bg-red-900 dark:hover:bg-red-600 text-white text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Add Subject Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-xl w-full max-w-2xl border border-gray-200 dark:border-[#333]">
            <div className="flex justify-between items-center p-6 border-b border-gray-200 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add Subject</h2>
              <button onClick={() => setShowAddModal(false)} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddSubject} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Program (Required)</label>
                  <input required type="text" value={formData.program} onChange={e => setFormData({...formData, program: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. BSCS-STSE" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Code</label>
                  <input required type="text" value={formData.code} onChange={e => setFormData({...formData, code: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. CS101" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Name</label>
                  <input required type="text" value={formData.name} onChange={e => setFormData({...formData, name: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. Introduction to Programming" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Units</label>
                  <input required type="number" min="0" value={formData.units} onChange={e => setFormData({...formData, units: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Lab Hours</label>
                  <input type="number" min="0" value={formData.lab_hours} onChange={e => setFormData({...formData, lab_hours: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Lec Hours</label>
                  <input type="number" min="0" value={formData.lec_hours} onChange={e => setFormData({...formData, lec_hours: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Category / Priority</label>
                  <input type="text" value={formData.priority} onChange={e => setFormData({...formData, priority: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. Core, GE" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Specialization</label>
                  <input type="text" value={formData.specializations} onChange={e => setFormData({...formData, specializations: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. python, programming" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Room Tags</label>
                  <input type="text" value={formData.room_tags} onChange={e => setFormData({...formData, room_tags: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. comp_lab" />
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-[#333]">
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#222] rounded-lg transition">Cancel</button>
                <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm">Save Subject</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import Excel Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-xl w-full max-w-md border border-gray-200 dark:border-[#333] p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Import Excel</h2>
              <button onClick={() => setShowImportModal(false)} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                  Upload an Excel file containing subjects. Each tab/sheet in the file should be named after the program (e.g., BSCS-STSE) and contain the subjects for that program.
                </p>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Select Excel File</label>
                <input 
                  type="file" 
                  accept=".xlsx, .xls"
                  ref={fileInputRef}
                  onChange={handleImportExcel}
                  className="w-full text-sm text-gray-500 dark:text-gray-400 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-red-50 file:text-red-700 hover:file:bg-red-100 dark:file:bg-red-900/30 dark:file:text-red-400 dark:hover:file:bg-red-900/50"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}