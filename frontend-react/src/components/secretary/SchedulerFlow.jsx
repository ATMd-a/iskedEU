import React, { useState, useEffect, useRef } from 'react'
import {
  BookOpen, FolderOpen, Blocks, Users, Building, CheckCircle, ChevronRight,
  UploadCloud, X, Trash2, Edit2, Edit3, Plus, Layers
} from 'lucide-react'
import API from '../../api'
import EditCourseModal from './EditCourseModal'

const STEPS = [
  { id: 0, label: 'Curriculum', icon: BookOpen },
  { id: 1, label: 'Pattern', icon: FolderOpen },
  { id: 2, label: 'Blocks', icon: Blocks },
  { id: 3, label: 'Faculty', icon: Users },
  { id: 4, label: 'Rooms', icon: Building },
  { id: 5, label: 'Review', icon: CheckCircle },
]

export default function SchedulerFlow({ dept }) {
  const [currentStep, setCurrentStep] = useState(0)

  // --- Curriculum Step ---
  const [curricula, setCurricula] = useState([])
  const [activeCurriculaCodes, setActiveCurriculaCodes] = useState([])
  const [selectedCurriculumCode, setSelectedCurriculumCode] = useState(null)
  const [courses, setCourses] = useState([])
  const [showLoadModal, setShowLoadModal] = useState(false)
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [editingCourse, setEditingCourse] = useState(null)
  const [modalSelectedCodes, setModalSelectedCodes] = useState([])
  const [yearFilter, setYearFilter] = useState(1)
  const [semFilter, setSemFilter] = useState(1)
  const [currPage, setCurrPage] = useState(1)
  const itemsPerPage = 5
  const [uploading, setUploading] = useState(false)
  const fileInputRef = useRef(null)

  // --- Pattern Step ---
  const [selectedPattern, setSelectedPattern] = useState('mw-tth-f')
  const [lectureDays, setLectureDays] = useState(['Monday', 'Tuesday', 'Friday'])
  const [labDays, setLabDays] = useState(['Wednesday', 'Thursday'])

  // --- Blocks Step ---
  const [selectedBlockCurriculum, setSelectedBlockCurriculum] = useState(null)
  const [selectedBlockYear, setSelectedBlockYear] = useState(1)
  const [blocksData, setBlocksData] = useState({}) // { [program_code]: { [year]: [ { code, students } ] } }
  const [showAddBlockModal, setShowAddBlockModal] = useState(false)
  const [blockForm, setBlockForm] = useState({ code: '', students: '' })

  // --- Faculty Step ---
  const [faculty, setFaculty] = useState([])
  const [facultyLoading, setFacultyLoading] = useState(false)
  const [selectedFacultyType, setSelectedFacultyType] = useState('All')
  const [showFacultyUpload, setShowFacultyUpload] = useState(false)
  const facultyFileRef = useRef(null)
  const [facultyPage, setFacultyPage] = useState(1)
  const facultyRowsPerPage = 8

  // --- Rooms Step ---
  const [rooms, setRooms] = useState([])
  const [roomsLoading, setRoomsLoading] = useState(false)
  const [showRoomsUpload, setShowRoomsUpload] = useState(false)
  const roomsFileRef = useRef(null)
  const [roomPage, setRoomPage] = useState(1)
  const roomRowsPerPage = 8

  // ----------------------
  // FETCHERS
  // ----------------------
  const fetchCurricula = async () => {
    try {
      const res = await API.get(`/dept/${dept}/programs`)
      setCurricula(res.data)
    } catch (err) { console.error(err) }
  }

  const fetchFaculty = async () => {
    setFacultyLoading(true)
    try {
      const res = await API.get(`/dept/${dept}/faculty`)
      setFaculty(res.data)
    } catch (err) { console.error(err) }
    finally { setFacultyLoading(false) }
  }

  const fetchRooms = async () => {
    setRoomsLoading(true)
    try {
      const res = await API.get(`/dept/${dept}/rooms`)
      setRooms(res.data)
    } catch (err) { console.error(err) }
    finally { setRoomsLoading(false) }
  }

  useEffect(() => { fetchCurricula() }, [dept])
  useEffect(() => { setCurrPage(1) }, [selectedCurriculumCode, yearFilter, semFilter])
  useEffect(() => {
    if (currentStep === 3) fetchFaculty()
    if (currentStep === 4) fetchRooms()
  }, [currentStep])

  // Build the visible course list whenever the set of loaded curricula
  // changes, and default the sidebar tab to the first one loaded.
  useEffect(() => {
    if (activeCurriculaCodes.length > 0) {
      let combined = []
      activeCurriculaCodes.forEach(code => {
        const prog = curricula.find(c => c.program_code === code)
        if (prog?.subjects) {
          combined = [...combined, ...prog.subjects.map(s => ({ ...s, _sourceProgram: code }))]
        }
      })
      setCourses(combined)
      setSelectedCurriculumCode(prev =>
        prev && activeCurriculaCodes.includes(prev) ? prev : activeCurriculaCodes[0]
      )
    } else {
      setCourses([])
      setSelectedCurriculumCode(null)
    }
  }, [activeCurriculaCodes, curricula])

  // ----------------------
  // SHARED HELPERS
  // ----------------------
  // Specializations/room_tags come back as an array from file-uploaded
  // records, but as a raw string from manually-added ones (schema
  // mismatch on the backend) — handle both so tables never crash.
  const tagsToText = (val) => {
    if (Array.isArray(val)) return val.length ? val.join(', ') : '—'
    if (typeof val === 'string') return val.trim() ? val : '—'
    return '—'
  }

  const formatAvailability = (avail) => {
    if (!Array.isArray(avail) || avail.length === 0) return '—'
    return avail.map(a => `${a.day} ${a.start}-${a.end}`).join(', ')
  }

  // ----------------------
  // CURRICULUM HANDLERS
  // ----------------------
  const handleDeleteCourse = (code) => setCourses(prev => prev.filter(c => c.code !== code))
  const handleSaveEdit = (updated) => {
    setCourses(prev => prev.map(c => c.code === editingCourse.code ? { ...c, ...updated } : c))
    setEditingCourse(null)
  }

  const handleCurriculumUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    try {
      await API.post(`/dept/${dept}/upload/subjects`, form)
      await fetchCurricula()
      setShowUploadModal(false)
    } catch { alert('Failed to upload file') }
    finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const filteredCourses = courses.filter(c => {
    if (selectedCurriculumCode && c._sourceProgram !== selectedCurriculumCode) return false
    if (yearFilter && c.year !== yearFilter) return false
    if (semFilter && c.sem !== semFilter) return false
    return true
  })
  const totalCurrPages = Math.max(1, Math.ceil(filteredCourses.length / itemsPerPage))
  const paginatedCourses = filteredCourses.slice((currPage - 1) * itemsPerPage, currPage * itemsPerPage)

  // ----------------------
  // FACULTY HANDLERS
  // ----------------------
  const handleFacultyUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    try {
      await API.post(`/dept/${dept}/upload/faculty`, form)
      setShowFacultyUpload(false)
      fetchFaculty()
    } catch { alert('Failed to upload faculty') }
    if (facultyFileRef.current) facultyFileRef.current.value = ''
  }

  // Categories are derived from whatever `type` values actually exist in
  // the uploaded data — not a hardcoded list — so this reflects real data.
  const facultyTypeCounts = {}
  faculty.forEach(f => {
    const t = f.type || 'Unspecified'
    facultyTypeCounts[t] = (facultyTypeCounts[t] || 0) + 1
  })
  const facultyTypes = ['All', ...Object.keys(facultyTypeCounts)]

  const facultyFiltered = selectedFacultyType === 'All'
    ? faculty
    : faculty.filter(f => (f.type || 'Unspecified') === selectedFacultyType)
  const totalFacultyPages = Math.max(1, Math.ceil(facultyFiltered.length / facultyRowsPerPage))
  const facultyPaginated = facultyFiltered.slice((facultyPage - 1) * facultyRowsPerPage, facultyPage * facultyRowsPerPage)

  // ----------------------
  // ROOMS HANDLERS
  // ----------------------
  const handleRoomsUpload = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const form = new FormData()
    form.append('file', file)
    try {
      await API.post(`/dept/${dept}/upload/rooms`, form)
      setShowRoomsUpload(false)
      fetchRooms()
    } catch { alert('Failed to upload rooms') }
    if (roomsFileRef.current) roomsFileRef.current.value = ''
  }

  const totalRoomPages = Math.max(1, Math.ceil(rooms.length / roomRowsPerPage))
  const roomsPaginated = rooms.slice((roomPage - 1) * roomRowsPerPage, roomPage * roomRowsPerPage)

  // ----------------------
  // SUBMIT READY
  // ----------------------
  const handleMarkReady = async () => {
    const program_block_counts = {}
    Object.entries(blocksData).forEach(([prog, years]) => {
      program_block_counts[prog] = Object.fromEntries(
        Object.entries(years).map(([year, list]) => [year, Math.max(1, (list || []).length)])
      )
    })
    try {
      await API.post(`/dept/${dept}/ready`, { program_block_counts })
      alert(`✅ ${dept} marked as Ready! Admin can now run the schedule.`)
    } catch { alert('Failed to mark ready') }
  }

  const totalBlocks = Object.values(blocksData).reduce(
    (sum, years) => sum + Object.values(years).reduce((s2, list) => s2 + (list?.length || 0), 0), 0
  )

  // ----------------------
  // STEP NAVIGATION
  // ----------------------
  const canAdvance = () => {
    if (currentStep === 0) return activeCurriculaCodes.length > 0
    if (currentStep === 3) return faculty.length > 0
    if (currentStep === 4) return rooms.length > 0
    return true
  }

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-[#111] animate-in fade-in duration-300">

      {/* Stepper */}
      <div className="bg-white dark:bg-[#1a1a1a] border-b border-gray-200 dark:border-[#333] px-8 py-4 flex flex-col items-center shrink-0">
        <div className="flex items-center w-full max-w-4xl justify-between relative">
          <div className="absolute top-1/2 left-0 right-0 h-[2px] bg-gray-200 dark:bg-[#333] -z-10 -translate-y-1/2" />
          {STEPS.map((step, idx) => {
            const isActive = idx === currentStep
            const isPast = idx < currentStep
            const Icon = step.icon
            return (
              <div key={step.id} className="flex flex-col items-center gap-2 bg-white dark:bg-[#1a1a1a] px-2 z-10">
                <div className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors duration-300 ${
                  isActive ? 'bg-maroon-800 text-white shadow-lg' :
                  isPast ? 'bg-red-100 text-maroon-800 dark:bg-red-900/30' :
                  'bg-gray-100 text-gray-400 dark:bg-[#222]'
                }`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className={`text-xs font-semibold ${isActive ? 'text-maroon-800 dark:text-red-400' : 'text-gray-400 dark:text-gray-600'}`}>
                  {step.label}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-auto p-6 flex justify-center">
        <div className="w-full max-w-6xl flex flex-col">

          {/* Back Button */}
          {(currentStep > 0 || activeCurriculaCodes.length > 0) && (
            <button
              onClick={() => {
                if (currentStep > 0) setCurrentStep(s => s - 1)
                else setActiveCurriculaCodes([])
              }}
              className="self-start mb-5 px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm"
            >
              ← Back
            </button>
          )}

          {/* ===================== STEP 0: CURRICULUM ===================== */}
          {currentStep === 0 && activeCurriculaCodes.length === 0 && (
            <div className="mt-6 max-w-2xl">
              <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-3">Select Curriculum</h1>
              <p className="text-gray-500 dark:text-gray-400 mb-8 leading-relaxed">
                Load existing curriculum data or upload a new Excel file to get started.
              </p>
              <div className="flex gap-4">
                <button
                  onClick={() => { setModalSelectedCodes([...activeCurriculaCodes]); setShowLoadModal(true) }}
                  className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-3 rounded-xl font-bold transition flex items-center gap-2 shadow-sm"
                >
                  <FolderOpen className="w-5 h-5" /> Load Data
                </button>
                <button
                  onClick={() => setShowUploadModal(true)}
                  className="bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 px-6 py-3 rounded-xl font-bold transition flex items-center gap-2 shadow-sm hover:bg-gray-50"
                >
                  <Plus className="w-5 h-5" /> Add Curriculum
                </button>
              </div>
            </div>
          )}

          {currentStep === 0 && activeCurriculaCodes.length > 0 && (
            <div className="flex flex-col lg:flex-row gap-6 w-full">
              {/* Sidebar — clickable list to switch which curriculum's courses are shown */}
              <div className="w-full lg:w-64 shrink-0 flex flex-col gap-4">
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Review Courses</h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">Review subjects, correct AI suggestions, and confirm lab/lecture hours.</p>
                <div className="flex gap-2">
                  <button onClick={() => setShowLoadModal(true)} className="flex-1 bg-maroon-800 text-white px-3 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 shadow-sm">
                    <FolderOpen className="w-4 h-4" /> Load
                  </button>
                  <button onClick={() => setShowUploadModal(true)} className="flex-1 bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 px-3 py-2 rounded-lg font-bold text-sm flex items-center justify-center gap-1 shadow-sm">
                    <Plus className="w-4 h-4" /> Add
                  </button>
                </div>
                <div className="space-y-3">
                  {curricula.filter(c => activeCurriculaCodes.includes(c.program_code)).map(prog => {
                    const isSelected = selectedCurriculumCode === prog.program_code
                    return (
                      <button
                        key={prog.program_code}
                        onClick={() => setSelectedCurriculumCode(prog.program_code)}
                        className={`w-full text-left p-4 rounded-xl border transition ${
                          isSelected
                            ? 'bg-maroon-800 border-maroon-800 shadow-sm'
                            : 'bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-900/50 hover:border-maroon-400'
                        }`}
                      >
                        <h3 className={`font-bold ${isSelected ? 'text-white' : 'text-maroon-800 dark:text-red-400'}`}>{prog.program_code}</h3>
                        <p className={`text-xs mt-1 ${isSelected ? 'text-red-100' : 'text-gray-500'}`}>{prog.subjects?.length || 0} courses</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Main Panel */}
              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden">
                <div className="p-5 border-b border-gray-100 dark:border-[#333]">
                  <div className="flex justify-between items-start mb-4">
                    <div>
                      <h2 className="text-lg font-bold text-gray-900 dark:text-white">{selectedCurriculumCode || activeCurriculaCodes.join(', ')}</h2>
                      <p className="text-sm text-gray-500">{filteredCourses.length} of {courses.filter(c => c._sourceProgram === selectedCurriculumCode).length} courses shown</p>
                    </div>
                    <button onClick={() => setActiveCurriculaCodes([])} className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      {[1,2,3,4].map(y => (
                        <button key={y} onClick={() => { setYearFilter(yearFilter === y ? null : y); setCurrPage(1) }}
                          className={`flex-1 py-1.5 px-3 rounded-full border text-sm font-semibold transition ${yearFilter === y ? 'bg-maroon-800 text-white border-maroon-800' : 'bg-white dark:bg-[#222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#444]'}`}>
                          {y}{y===1?'st':y===2?'nd':y===3?'rd':'th'} year
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      {[1,2,3].map(s => (
                        <button key={s} onClick={() => { setSemFilter(semFilter === s ? null : s); setCurrPage(1) }}
                          className={`flex-1 py-1.5 px-3 rounded-full border text-sm font-semibold transition ${semFilter === s ? 'bg-maroon-800 text-white border-maroon-800' : 'bg-white dark:bg-[#222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#444]'}`}>
                          {s === 1 ? '1st Sem' : s === 2 ? '2nd Sem' : 'Summer'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="flex-1 overflow-auto">
                  <div className="flex justify-between items-center p-4 bg-gray-50 dark:bg-[#111] border-b border-gray-100 dark:border-[#333]">
                    <span className="font-semibold text-gray-700 dark:text-gray-300 text-sm">Courses</span>
                    <button onClick={() => setCurrentStep(1)} className="bg-maroon-800 hover:bg-maroon-900 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                      Confirm & Next →
                    </button>
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="text-gray-500 dark:text-gray-400 bg-white dark:bg-[#1a1a1a] sticky top-0 border-b border-gray-100 dark:border-[#333]">
                      <tr>
                        <th className="px-5 py-3 font-semibold w-24">Code</th>
                        <th className="px-5 py-3 font-semibold">Name</th>
                        <th className="px-5 py-3 font-semibold text-yellow-600 dark:text-yellow-500">✨ Specialization</th>
                        <th className="px-5 py-3 font-semibold text-yellow-600 dark:text-yellow-500">✨ Type</th>
                        <th className="px-5 py-3 font-semibold text-yellow-600 dark:text-yellow-500">✨ Room tag</th>
                        <th className="px-5 py-3 w-16"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {paginatedCourses.length > 0 ? paginatedCourses.map(c => (
                        <tr key={c.code} className="hover:bg-gray-50 dark:hover:bg-[#222] transition group">
                          <td className="px-5 py-3 font-semibold text-gray-900 dark:text-white">{c.code}</td>
                          <td className="px-5 py-3">
                            <div className="font-medium text-gray-800 dark:text-gray-200">{c.name}</div>
                            <div className="text-xs text-gray-500">{c.units} units</div>
                          </td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{tagsToText(c.specializations)}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{c.subject_type || '—'}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{tagsToText(c.room_tags)}</td>
                          <td className="px-5 py-3 flex gap-1 opacity-0 group-hover:opacity-100 transition">
                            <button onClick={() => setEditingCourse(c)} className="p-1 text-gray-400 hover:text-blue-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444]"><Edit2 className="w-3 h-3" /></button>
                            <button onClick={() => handleDeleteCourse(c.code)} className="p-1 text-gray-400 hover:text-red-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444]"><Trash2 className="w-3 h-3" /></button>
                          </td>
                        </tr>
                      )) : (
                        <tr><td colSpan={6} className="px-5 py-10 text-center text-gray-400">No courses for this filter.</td></tr>
                      )}
                    </tbody>
                  </table>
                  {filteredCourses.length > 0 && (
                    <div className="flex justify-between items-center p-4 border-t border-gray-100 dark:border-[#333]">
                      <span className="text-xs text-gray-500">Showing {(currPage-1)*itemsPerPage+1}–{Math.min(currPage*itemsPerPage, filteredCourses.length)} of {filteredCourses.length}</span>
                      <div className="flex gap-2">
                        <button onClick={() => setCurrPage(p => Math.max(1,p-1))} disabled={currPage===1} className="px-3 py-1 text-xs border border-gray-200 dark:border-[#333] rounded disabled:opacity-50">Previous</button>
                        <button onClick={() => setCurrPage(p => Math.min(totalCurrPages,p+1))} disabled={currPage===totalCurrPages} className="px-3 py-1 text-xs border border-gray-200 dark:border-[#333] rounded disabled:opacity-50">Next</button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===================== STEP 1: PATTERN ===================== */}
          {currentStep === 1 && (
            <div className="flex flex-col lg:flex-row gap-12 w-full mt-4">
              <div className="w-full lg:w-96 shrink-0 flex flex-col">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-4">Choose a pattern</h1>
                <p className="text-gray-600 dark:text-gray-400 mb-8 leading-relaxed">
                  Choose a scheduling pattern for your department. You can use the MW-TTh-F setup or assign separate days for lectures and laboratory sessions.
                </p>

                <div className="flex flex-col gap-4">
                  <button
                    onClick={() => setSelectedPattern('mw-tth-f')}
                    className={`p-6 text-left rounded-xl border transition-all ${
                      selectedPattern === 'mw-tth-f'
                        ? 'border-maroon-800 bg-red-50 dark:bg-red-900/10'
                        : 'border-gray-300 dark:border-gray-700 bg-white dark:bg-[#222] hover:border-maroon-800/50'
                    }`}
                  >
                    <h3 className="font-bold text-gray-900 dark:text-white text-lg mb-1">MW / TTh - F</h3>
                    <p className="text-sm text-gray-500">Same subjects on Mon-Wed, different on Tue-Thu. Extras on Fridays</p>
                  </button>

                  <button
                    onClick={() => setSelectedPattern('lab-lec-split')}
                    className={`p-6 text-left rounded-xl border transition-all ${
                      selectedPattern === 'lab-lec-split'
                        ? 'border-maroon-800 bg-red-50 dark:bg-red-900/10'
                        : 'border-gray-300 dark:border-gray-700 bg-white dark:bg-[#222] hover:border-maroon-800/50'
                    }`}
                  >
                    <h3 className="font-bold text-gray-900 dark:text-white text-lg mb-1">Lab/Lec Split</h3>
                    <p className="text-sm text-gray-500">Separate days for lab classes and lecture classes</p>
                  </button>
                </div>
              </div>

              <div className="flex-1 mt-4 lg:mt-16">
                {selectedPattern === 'mw-tth-f' ? (
                  <div className="animate-in fade-in slide-in-from-right-4 duration-500">
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">How it works</h3>
                    <p className="text-gray-600 dark:text-gray-400 mb-8 text-sm leading-relaxed max-w-2xl">
                      Subjects assigned to Mon & Wed share the same schedule, and subjects on Tue & Thu share theirs. Friday is used for overflow or mixed classes. Weekend classes are assigned depending on the subject requirement.
                    </p>
                    <div className="flex flex-wrap gap-4">
                      <div className="w-32 h-20 bg-maroon-800 rounded-xl flex flex-col items-center justify-center text-white shadow-sm">
                        <span className="font-bold text-sm">Monday</span>
                        <span className="text-xs mt-1">Group A</span>
                      </div>
                      <div className="w-32 h-20 bg-[#FACC15] rounded-xl flex flex-col items-center justify-center text-gray-900 shadow-sm">
                        <span className="font-bold text-sm">Tuesday</span>
                        <span className="text-xs mt-1 font-medium">Group B</span>
                      </div>
                      <div className="w-32 h-20 bg-maroon-800 rounded-xl flex flex-col items-center justify-center text-white shadow-sm">
                        <span className="font-bold text-sm">Wednesday</span>
                        <span className="text-xs mt-1">Group A</span>
                      </div>
                      <div className="w-32 h-20 bg-[#FACC15] rounded-xl flex flex-col items-center justify-center text-gray-900 shadow-sm">
                        <span className="font-bold text-sm">Thursday</span>
                        <span className="text-xs mt-1 font-medium">Group B</span>
                      </div>
                      <div className="w-32 h-20 bg-white dark:bg-[#222] border border-maroon-800 rounded-xl flex flex-col items-center justify-center text-gray-900 dark:text-white shadow-sm">
                        <span className="font-bold text-sm">Friday</span>
                        <span className="text-xs mt-1">Flex</span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="animate-in fade-in slide-in-from-right-4 duration-500">
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Select a day</h3>
                    <p className="text-gray-600 dark:text-gray-400 mb-8 text-sm">
                      Which days should be for Lab classes and which for Lecture? Tap the days below.
                    </p>

                    <div className="mb-6">
                      <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-3">Lecture Days</h4>
                      <div className="flex flex-wrap gap-3">
                        {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(day => {
                          const isActive = lectureDays.includes(day)
                          return (
                            <button
                              key={`lec-${day}`}
                              onClick={() => {
                                if (isActive) {
                                  setLectureDays(prev => prev.filter(d => d !== day))
                                } else {
                                  setLectureDays(prev => [...prev, day])
                                  setLabDays(prev => prev.filter(d => d !== day))
                                }
                              }}
                              className={`w-32 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-colors border ${
                                isActive
                                  ? 'bg-maroon-800 text-white border-maroon-800'
                                  : 'bg-white dark:bg-[#222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50'
                              }`}
                            >
                              {day}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="mb-10">
                      <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-3">Laboratory Days</h4>
                      <div className="flex flex-wrap gap-3">
                        {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(day => {
                          const isActive = labDays.includes(day)
                          return (
                            <button
                              key={`lab-${day}`}
                              onClick={() => {
                                if (isActive) {
                                  setLabDays(prev => prev.filter(d => d !== day))
                                } else {
                                  setLabDays(prev => [...prev, day])
                                  setLectureDays(prev => prev.filter(d => d !== day))
                                }
                              }}
                              className={`w-32 py-2.5 rounded-xl text-sm font-bold shadow-sm transition-colors border ${
                                isActive
                                  ? 'bg-[#FACC15] text-gray-900 border-[#FACC15]'
                                  : 'bg-white dark:bg-[#222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50'
                              }`}
                            >
                              {day}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="pt-6 border-t border-gray-200 dark:border-gray-700">
                      <h4 className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-4">Schedule Preview</h4>
                      <div className="flex flex-wrap gap-4">
                        {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'].map(day => {
                          const isLec = lectureDays.includes(day)
                          const isLab = labDays.includes(day)
                          if (!isLec && !isLab) {
                            return (
                              <div key={`prev-${day}`} className="w-32 h-20 bg-gray-100 dark:bg-[#222] rounded-xl flex flex-col items-center justify-center text-gray-500 shadow-sm border border-dashed border-gray-300 dark:border-gray-600">
                                <span className="font-bold text-sm">{day}</span>
                                <span className="text-xs mt-1">Unassigned</span>
                              </div>
                            )
                          }
                          return (
                            <div
                              key={`prev-${day}`}
                              className={`w-32 h-20 rounded-xl flex flex-col items-center justify-center shadow-sm ${
                                isLec ? 'bg-maroon-800 text-white' : 'bg-[#FACC15] text-gray-900'
                              }`}
                            >
                              <span className="font-bold text-sm">{day}</span>
                              <span className="text-xs mt-1 font-medium">{isLec ? 'Lecture' : 'Laboratory'}</span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== STEP 2: BLOCKS ===================== */}
          {currentStep === 2 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Add a block</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4 leading-relaxed">
                  Here, you can add blocks for the selected curriculum. Enter the block code and number of students for each year level.
                </p>

                <div className="space-y-3">
                  {curricula.filter(c => activeCurriculaCodes.includes(c.program_code)).map(prog => {
                    const isActive = (selectedBlockCurriculum || activeCurriculaCodes[0]) === prog.program_code
                    return (
                      <button
                        key={prog.program_code}
                        onClick={() => {
                          setSelectedBlockCurriculum(prog.program_code)
                          setSelectedBlockYear(1)
                        }}
                        className={`w-full text-left p-4 rounded-xl transition-all border ${
                          isActive
                            ? 'bg-red-50 dark:bg-red-900/10 border-maroon-800'
                            : 'bg-white dark:bg-[#222] border-gray-200 dark:border-gray-700 hover:border-maroon-800/50'
                        }`}
                      >
                        <h3 className="font-bold text-gray-900 dark:text-white">{prog.program_name || prog.program_code}</h3>
                        <p className="text-xs text-gray-500 mt-1">{prog.major || 'General'}</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                {(() => {
                  const activeProgCode = selectedBlockCurriculum || activeCurriculaCodes[0]
                  const activeProg = curricula.find(c => c.program_code === activeProgCode)
                  const progBlocks = blocksData[activeProgCode] || {}
                  const yearBlocks = progBlocks[selectedBlockYear] || []

                  return (
                    <>
                      <div className="p-6 border-b border-gray-100 dark:border-[#333] flex justify-between items-start">
                        <div>
                          <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                            {activeProg?.program_name || activeProgCode}
                          </h2>
                          <div className="text-sm text-gray-500">
                            {activeProg?.major || 'General'} <span className="ml-2 font-medium">{yearBlocks.length} Blocks</span>
                          </div>
                        </div>
                        <button className="text-gray-400 hover:text-red-500 transition-colors">
                          <Trash2 className="w-5 h-5" />
                        </button>
                      </div>

                      <div className="px-6 py-4 border-b border-gray-100 dark:border-[#333] bg-gray-50/50 dark:bg-[#222]">
                        <div className="flex gap-3">
                          {[1, 2, 3, 4].map(year => (
                            <button
                              key={year}
                              onClick={() => setSelectedBlockYear(year)}
                              className={`flex-1 py-2 rounded-full text-sm font-bold transition-all border ${
                                selectedBlockYear === year
                                  ? 'bg-maroon-800 text-white border-maroon-800'
                                  : 'bg-white dark:bg-[#333] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-red-50 dark:hover:bg-red-900/20'
                              }`}
                            >
                              {year}{year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th'} year
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="p-6 flex-1 flex flex-col min-h-[300px]">
                        <div className="flex justify-between items-center mb-6">
                          <h3 className="font-bold text-gray-800 dark:text-gray-200">Blocks</h3>
                          <button
                            onClick={() => {
                              setBlockForm({ code: '', students: '' })
                              setShowAddBlockModal(true)
                            }}
                            className="bg-maroon-800 hover:bg-maroon-900 text-white px-4 py-2 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors shadow-sm"
                          >
                            + Add Block
                          </button>
                        </div>

                        {yearBlocks.length === 0 ? (
                          <div className="flex-1 flex flex-col items-center justify-center text-center">
                            <Layers className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
                            <h4 className="text-lg font-bold text-gray-900 dark:text-white mb-2">No blocks yet</h4>
                            <p className="text-gray-500 text-sm max-w-sm">
                              No blocks added yet. Click "Add Block" to create your first student section.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {yearBlocks.map((block, idx) => (
                              <div key={idx} className="flex justify-between items-center p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-gray-300 dark:hover:border-[#444] transition-colors">
                                <div>
                                  <div className="font-bold text-gray-900 dark:text-white">{block.code}</div>
                                  <div className="text-sm text-gray-500 mt-1">{block.students} students</div>
                                </div>
                                <div className="flex items-center gap-3">
                                  <button className="text-gray-400 hover:text-maroon-800 transition-colors">
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => {
                                      setBlocksData(prev => {
                                        const newBlocks = [...(prev[activeProgCode]?.[selectedBlockYear] || [])]
                                        newBlocks.splice(idx, 1)
                                        return {
                                          ...prev,
                                          [activeProgCode]: {
                                            ...prev[activeProgCode],
                                            [selectedBlockYear]: newBlocks
                                          }
                                        }
                                      })
                                    }}
                                    className="text-gray-400 hover:text-red-500 transition-colors"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )
                })()}
              </div>
            </div>
          )}

          {/* ===================== STEP 3: FACULTY ===================== */}
          {currentStep === 3 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Faculty</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  Upload your department's faculty list. Faculty are matched to subjects based on specialization tags.
                </p>

                <button
                  onClick={() => setShowFacultyUpload(true)}
                  className="w-full flex items-center justify-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold transition-colors mb-6"
                >
                  <UploadCloud className="w-4 h-4" /> Load Data
                </button>

                <div className="space-y-3">
                  {facultyTypes.map(type => {
                    const isActive = selectedFacultyType === type
                    const count = type === 'All' ? faculty.length : (facultyTypeCounts[type] || 0)
                    return (
                      <button
                        key={type}
                        onClick={() => { setSelectedFacultyType(type); setFacultyPage(1) }}
                        className={`w-full flex justify-between items-center p-4 rounded-xl transition-all border ${
                          isActive
                            ? 'bg-red-50 dark:bg-red-900/10 border-maroon-800 text-maroon-800'
                            : 'bg-white dark:bg-[#222] border-gray-200 dark:border-gray-700 hover:border-maroon-800/50 text-gray-900 dark:text-white'
                        }`}
                      >
                        <div className="text-left">
                          <div className="font-bold">{type}</div>
                          <div className="text-xs text-gray-500 mt-1">{count} Facult{count === 1 ? 'y' : 'ies'}</div>
                        </div>
                        <ChevronRight className={`w-4 h-4 ${isActive ? 'text-maroon-800' : 'text-gray-400'}`} />
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                <div className="p-6 border-b border-gray-100 dark:border-[#333] flex justify-between items-start">
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                      {selectedFacultyType} Faculties
                    </h2>
                    <div className="text-sm text-gray-500">
                      {facultyLoading ? 'Loading…' : `${facultyFiltered.length} shown`}
                    </div>
                  </div>
                  <button onClick={() => setCurrentStep(4)} disabled={faculty.length === 0} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                    Confirm & Next →
                  </button>
                </div>

                <div className="overflow-auto flex-1">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Name</th>
                        <th className="px-5 py-3 font-semibold">Specialization</th>
                        <th className="px-5 py-3 font-semibold">Load</th>
                        <th className="px-5 py-3 font-semibold">Availability</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {facultyLoading ? (
                        <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">Loading faculty...</td></tr>
                      ) : facultyPaginated.length === 0 ? (
                        <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">No faculty found. Click "Load Data" to upload an Excel file.</td></tr>
                      ) : facultyPaginated.map((f, i) => (
                        <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition">
                          <td className="px-5 py-3">
                            <div className="font-bold text-gray-900 dark:text-white">{f.name}</div>
                            <div className="text-xs text-gray-500">{f.faculty_code}</div>
                          </td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{tagsToText(f.specializations)}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{f.current_load ?? 0}/{f.max_load ?? '—'}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400 text-xs">{formatAvailability(f.availability)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {facultyFiltered.length > 0 && (
                  <div className="p-4 border-t border-gray-200 dark:border-[#333] flex justify-between items-center bg-gray-50 dark:bg-[#1a1a1a]">
                    <span className="text-xs text-gray-400">{facultyFiltered.length} faculty</span>
                    <div className="flex gap-2">
                      <button onClick={() => setFacultyPage(p => Math.max(1,p-1))} disabled={facultyPage===1} className="px-3 py-1 text-xs border border-gray-200 dark:border-[#333] rounded disabled:opacity-50 bg-white dark:bg-[#222]">Previous</button>
                      <button onClick={() => setFacultyPage(p => Math.min(totalFacultyPages,p+1))} disabled={facultyPage===totalFacultyPages} className="px-3 py-1 text-xs bg-maroon-800 text-white rounded disabled:opacity-50">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== STEP 4: ROOMS ===================== */}
          {currentStep === 4 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Rooms</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  Upload your department's available rooms. Rooms are matched to subjects using room tags.
                </p>
                <button
                  onClick={() => setShowRoomsUpload(true)}
                  className="w-full flex items-center justify-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold transition-colors"
                >
                  <UploadCloud className="w-4 h-4" /> Load Data
                </button>
                <p className="text-xs text-gray-400 mt-1">
                  {rooms.length > 0 ? `${rooms.length} rooms loaded.` : 'No rooms uploaded yet.'}
                </p>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                <div className="p-6 border-b border-gray-100 dark:border-[#333] flex justify-between items-start">
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">All Rooms</h2>
                    <div className="text-sm text-gray-500">{roomsLoading ? 'Loading…' : `${rooms.length} rooms`}</div>
                  </div>
                  <button onClick={() => setCurrentStep(5)} disabled={rooms.length === 0} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                    Confirm & Next →
                  </button>
                </div>

                <div className="p-6 flex-1 flex flex-col gap-3 overflow-auto">
                  {roomsLoading ? (
                    <div className="text-center text-gray-400 py-10">Loading rooms...</div>
                  ) : roomsPaginated.length === 0 ? (
                    <div className="flex flex-col items-center justify-center h-full min-h-[240px] text-center">
                      <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">No rooms yet</h3>
                      <p className="text-sm text-gray-500 max-w-sm">No rooms uploaded yet. Click "Load Data" to upload your rooms Excel file.</p>
                    </div>
                  ) : roomsPaginated.map((r, i) => (
                    <div key={i} className="flex justify-between items-center p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-gray-300 dark:hover:border-[#444] transition-colors">
                      <div>
                        <div className="font-bold text-gray-900 dark:text-white">{r.name || r.room_code}</div>
                        <div className="text-sm text-gray-500 mt-1">
                          {r.building || '—'} · {r.capacity ?? '—'} capacity · tags: {tagsToText(r.room_tags)}
                        </div>
                        {r.authorized_subjects && (r.authorized_subjects.length > 0) && (
                          <div className="text-xs text-gray-400 mt-1">Authorized: {tagsToText(r.authorized_subjects)}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {r.cross_dept_allowed && (
                          <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-green-100 text-green-700">Cross-dept OK</span>
                        )}
                        {r.can_share && (
                          <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-blue-100 text-blue-700">Shareable</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {rooms.length > 0 && (
                  <div className="p-4 border-t border-gray-200 dark:border-[#333] flex justify-between items-center bg-gray-50 dark:bg-[#1a1a1a]">
                    <span className="text-xs text-gray-400">{rooms.length} rooms</span>
                    <div className="flex gap-2">
                      <button onClick={() => setRoomPage(p => Math.max(1,p-1))} disabled={roomPage===1} className="px-3 py-1 text-xs border border-gray-200 dark:border-[#333] rounded disabled:opacity-50 bg-white dark:bg-[#222]">Previous</button>
                      <button onClick={() => setRoomPage(p => Math.min(totalRoomPages,p+1))} disabled={roomPage===totalRoomPages} className="px-3 py-1 text-xs bg-maroon-800 text-white rounded disabled:opacity-50">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ===================== STEP 5: REVIEW ===================== */}
          {currentStep === 5 && (
            <div className="flex flex-col lg:flex-row gap-8 animate-in fade-in slide-in-from-right-4 duration-500 max-w-7xl mx-auto w-full">
              <div className="w-full lg:w-96 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Review</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  Review your inputted data and check if everything is ready for scheduling. Click "Mark as Ready" if you're done.
                </p>

                <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm overflow-hidden">
                  <div className="p-5 border-b border-gray-100 dark:border-[#333]">
                    <h2 className="text-lg font-bold text-gray-900 dark:text-white">Summary</h2>
                  </div>
                  <div className="p-5 flex flex-col gap-4 text-sm">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 dark:text-gray-400">Pattern</span>
                      <span className="font-bold text-gray-900 dark:text-white">{selectedPattern === 'mw-tth-f' ? 'MW-TTh-F' : 'Lab/Lec Split'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 dark:text-gray-400">Number of Curriculum</span>
                      <span className="font-bold text-gray-900 dark:text-white">{activeCurriculaCodes.length}</span>
                    </div>
                    <div className="pt-3 mt-1 border-t border-gray-100 dark:border-[#333]">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-gray-700 dark:text-gray-300">Number of Blocks</span>
                        <span className="font-bold text-gray-900 dark:text-white">{totalBlocks}</span>
                      </div>
                    </div>
                    <div className="pt-3 mt-1 border-t border-gray-100 dark:border-[#333]">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-gray-700 dark:text-gray-300">Number of Faculty</span>
                        <span className="font-bold text-gray-900 dark:text-white">{faculty.length}</span>
                      </div>
                    </div>
                    <div className="pt-3 mt-1 border-t border-gray-100 dark:border-[#333]">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-gray-700 dark:text-gray-300">Number of Rooms</span>
                        <span className="font-bold text-gray-900 dark:text-white">{rooms.length}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <button
                  onClick={handleMarkReady}
                  className="w-full bg-green-600 hover:bg-green-700 text-white px-4 py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm transition mt-2"
                >
                  <CheckCircle className="w-5 h-5" /> Mark as Ready
                </button>
              </div>

              <div className="flex-1 space-y-4">
                <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm p-6">
                  <h3 className="font-bold text-gray-800 dark:text-white mb-4 flex items-center gap-2">
                    <BookOpen className="w-5 h-5 text-maroon-600" /> Curriculum
                  </h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {activeCurriculaCodes.map(code => {
                      const prog = curricula.find(c => c.program_code === code)
                      return (
                        <div key={code} className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-900/30 rounded-xl p-4">
                          <div className="font-bold text-maroon-800 dark:text-red-400">{code}</div>
                          <div className="text-xs text-gray-500 mt-1">{prog?.subjects?.length || 0} subjects</div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm p-6">
                  <h3 className="font-bold text-gray-800 dark:text-white mb-4 flex items-center gap-2">
                    <Blocks className="w-5 h-5 text-maroon-600" /> Blocks
                  </h3>
                  <div className="space-y-3">
                    {Object.entries(blocksData).map(([prog, years]) => (
                      <div key={prog}>
                        <div className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">{prog}</div>
                        <div className="flex flex-wrap gap-2">
                          {Object.entries(years).map(([year, list]) => (
                            <div key={year} className="bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-lg px-3 py-2 text-sm">
                              <span className="font-medium">Year {year}:</span> <span className="text-maroon-600">{(list || []).length} block{(list || []).length !== 1 ? 's' : ''}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                    {Object.keys(blocksData).length === 0 && (
                      <p className="text-sm text-gray-400">No blocks added yet.</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm p-6">
                    <h3 className="font-bold text-gray-800 dark:text-white mb-3 flex items-center gap-2">
                      <Users className="w-5 h-5 text-maroon-600" /> Faculty
                    </h3>
                    <div className="text-3xl font-bold text-gray-900 dark:text-white">{faculty.length}</div>
                    <div className="text-sm text-gray-500 mt-1">faculty members loaded</div>
                  </div>
                  <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm p-6">
                    <h3 className="font-bold text-gray-800 dark:text-white mb-3 flex items-center gap-2">
                      <Building className="w-5 h-5 text-maroon-600" /> Rooms
                    </h3>
                    <div className="text-3xl font-bold text-gray-900 dark:text-white">{rooms.length}</div>
                    <div className="text-sm text-gray-500 mt-1">rooms available</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Global Next button — only for steps without their own inline confirm button */}
          {(currentStep === 1 || currentStep === 2) && (
            <div className="mt-8 flex justify-end w-full">
              <button
                onClick={() => setCurrentStep(prev => Math.min(5, prev + 1))}
                disabled={!canAdvance()}
                className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-10 py-3 rounded-lg font-bold text-lg shadow-md transition-colors"
              >
                Next
              </button>
            </div>
          )}

        </div>
      </div>

      {/* ===================== MODALS ===================== */}

      {/* Load Curriculum Modal */}
      {showLoadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Load a Curriculum</h2>
              <button onClick={() => setShowLoadModal(false)} className="text-maroon-800 border border-maroon-800 px-4 py-1.5 rounded-lg font-bold hover:bg-red-50 transition text-sm">Close</button>
            </div>
            <div className="p-6 overflow-y-auto">
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">Select one or more curricula to include in this scheduling run.</p>
              <label className="flex items-center gap-3 p-3 border-b border-gray-200 dark:border-[#333] cursor-pointer hover:bg-gray-50 dark:hover:bg-[#222]">
                <input type="checkbox"
                  className="w-5 h-5 accent-red-700"
                  checked={curricula.length > 0 && modalSelectedCodes.length === curricula.length}
                  onChange={e => setModalSelectedCodes(e.target.checked ? curricula.map(c => c.program_code) : [])}
                />
                <span className="font-bold text-red-600">Select all</span>
              </label>
              <div className="mt-2 space-y-2">
                {curricula.map(c => (
                  <label key={c.program_code} className="flex items-start gap-4 p-4 rounded-xl border border-gray-200 dark:border-[#333] cursor-pointer hover:border-red-300 transition">
                    <input type="checkbox"
                      className="w-5 h-5 mt-1 accent-red-700"
                      checked={modalSelectedCodes.includes(c.program_code)}
                      onChange={e => setModalSelectedCodes(prev =>
                        e.target.checked ? [...prev, c.program_code] : prev.filter(x => x !== c.program_code)
                      )}
                    />
                    <div>
                      <div className="font-bold text-gray-900 dark:text-white">{c.program_code}</div>
                      <div className="text-sm text-gray-500">{c.subjects?.length || 0} subjects</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
            <div className="p-6 border-t border-gray-100 dark:border-[#333]">
              <button
                onClick={() => { setActiveCurriculaCodes(modalSelectedCodes); setShowLoadModal(false) }}
                disabled={modalSelectedCodes.length === 0}
                className="w-full bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-xl font-bold transition disabled:opacity-50"
              >
                Load Selected ({modalSelectedCodes.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Curriculum Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Curriculum File</h2>
              <button onClick={() => setShowUploadModal(false)} className="text-maroon-800 border border-maroon-800 px-4 py-1.5 rounded-lg font-bold hover:bg-red-50 transition text-sm">Close</button>
            </div>
            <div className="p-6">
              <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-10 flex flex-col items-center bg-red-50/50 dark:bg-red-900/5 mb-6">
                <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">Click to Upload</h3>
                <p className="text-sm text-gray-500 mb-4">Excel file (.xlsx)</p>
                <input type="file" accept=".xlsx" className="hidden" ref={fileInputRef} onChange={handleCurriculumUpload} />
                <button onClick={() => fileInputRef.current?.click()} disabled={uploading}
                  className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2.5 rounded-lg font-bold shadow-sm transition">
                  {uploading ? 'Uploading...' : 'Browse Files'}
                </button>
              </div>
              <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-gray-50 dark:bg-[#222]">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-gray-100 dark:bg-[#333] text-gray-600 dark:text-gray-300">
                    <tr>
                      {['year','sem','category','specialization','code','name','units','lab_hours','lec_hours','room_tag'].map(h => (
                        <th key={h} className="p-2 border-r dark:border-[#444] last:border-r-0">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-gray-500">
                    <tr>
                      {['1','1','Core','programming','CP101','Computer Programming 1','5','3','2','computer_lab'].map((v,i) => (
                        <td key={i} className="p-2 border-r dark:border-[#444] border-t last:border-r-0">{v}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Block Modal */}
      {showAddBlockModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add a Block</h2>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowAddBlockModal(false)}
                  className="px-5 py-2 border border-gray-300 dark:border-gray-600 rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222] transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    const prog = selectedBlockCurriculum || activeCurriculaCodes[0]
                    if (blockForm.code && blockForm.students) {
                      setBlocksData(prev => ({
                        ...prev,
                        [prog]: {
                          ...(prev[prog] || {}),
                          [selectedBlockYear]: [
                            ...((prev[prog] || {})[selectedBlockYear] || []),
                            { code: blockForm.code, students: blockForm.students }
                          ]
                        }
                      }))
                      setShowAddBlockModal(false)
                      setBlockForm({ code: '', students: '' })
                    }
                  }}
                  disabled={!blockForm.code || !blockForm.students}
                  className="px-5 py-2 bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-lg font-bold shadow-sm transition-colors disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
            <div className="p-8">
              <div className="flex gap-6">
                <div className="flex-1">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Code</label>
                  <input
                    type="text"
                    placeholder="CSSTSE01"
                    value={blockForm.code}
                    onChange={(e) => setBlockForm(prev => ({...prev, code: e.target.value}))}
                    className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white"
                  />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Number of Students</label>
                  <input
                    type="number"
                    placeholder="40"
                    value={blockForm.students}
                    onChange={(e) => setBlockForm(prev => ({...prev, students: e.target.value}))}
                    className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Upload Faculty Modal */}
      {showFacultyUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Faculty Excel</h2>
              <button onClick={() => setShowFacultyUpload(false)} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
            </div>
            <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-xl p-8 flex flex-col items-center bg-red-50/50 mb-2">
              <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
              <p className="text-xs text-gray-500 mb-4 text-center">faculty_code, name, dept_code, specializations, max_load, current_load, availability, type</p>
              <input type="file" accept=".xlsx" className="hidden" ref={facultyFileRef} onChange={handleFacultyUpload} />
              <button onClick={() => facultyFileRef.current?.click()} className="bg-maroon-800 hover:bg-maroon-900 text-white px-5 py-2 rounded-lg font-bold transition">Browse Files</button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Rooms Modal */}
      {showRoomsUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Rooms Excel</h2>
              <button onClick={() => setShowRoomsUpload(false)} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
            </div>
            <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-xl p-8 flex flex-col items-center bg-red-50/50 mb-2">
              <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
              <p className="text-xs text-gray-500 mb-4 text-center">room_code, name, dept_code, building, capacity, room_tags, can_share, authorized_subjects, cross_dept_allowed</p>
              <input type="file" accept=".xlsx" className="hidden" ref={roomsFileRef} onChange={handleRoomsUpload} />
              <button onClick={() => roomsFileRef.current?.click()} className="bg-maroon-800 hover:bg-maroon-900 text-white px-5 py-2 rounded-lg font-bold transition">Browse Files</button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Course Modal */}
      {editingCourse && (
        <EditCourseModal course={editingCourse} onClose={() => setEditingCourse(null)} onSave={handleSaveEdit} allPrograms={curricula.map(c => c.program_code)} />
      )}

    </div>
  )
}