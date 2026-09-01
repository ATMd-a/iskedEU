import React, { useState, useEffect, useRef } from 'react'
import {
  BookOpen, FolderOpen, Blocks, Users, Building, CheckCircle,
  UploadCloud, X, Trash2, Edit2, Search, Plus
} from 'lucide-react'
import API from '../api'
import EditCourseModal from './EditCourseModal'

const STEPS = [
  { id: 0, label: 'Curriculum', icon: BookOpen },
  { id: 1, label: 'Blocks', icon: Blocks },
  { id: 2, label: 'Faculty', icon: Users },
  { id: 3, label: 'Rooms', icon: Building },
  { id: 4, label: 'Review', icon: CheckCircle },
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

  // --- Blocks Step ---
  // blockCounts: { [programCode]: { [year]: number } }
  const [blockCounts, setBlockCounts] = useState({})
  const [selectedBlockCode, setSelectedBlockCode] = useState(null)

  // --- Faculty Step ---
  const [faculty, setFaculty] = useState([])
  const [facultyLoading, setFacultyLoading] = useState(false)
  const [facultySearch, setFacultySearch] = useState('')
  const [facultyPage, setFacultyPage] = useState(1)
  const [showFacultyUpload, setShowFacultyUpload] = useState(false)
  const facultyFileRef = useRef(null)

  // --- Rooms Step ---
  const [rooms, setRooms] = useState([])
  const [roomsLoading, setRoomsLoading] = useState(false)
  const [roomSearch, setRoomSearch] = useState('')
  const [roomPage, setRoomPage] = useState(1)
  const [showRoomsUpload, setShowRoomsUpload] = useState(false)
  const roomsFileRef = useRef(null)

  const rowsPerPage = 8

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
    if (currentStep === 2) fetchFaculty()
    if (currentStep === 3) fetchRooms()
  }, [currentStep])

  // Build courses from selected curricula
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

      // Default the active tab to the first loaded curriculum, or keep the
      // current one if it's still in the loaded set.
      setSelectedCurriculumCode(prev =>
        prev && activeCurriculaCodes.includes(prev) ? prev : activeCurriculaCodes[0]
      )

      // Init block counts from year levels found in courses
      const newCounts = {}
      activeCurriculaCodes.forEach(code => {
        const prog = curricula.find(c => c.program_code === code)
        if (prog?.subjects) {
          const years = [...new Set(prog.subjects.map(s => s.year).filter(Boolean))].sort()
          newCounts[code] = Object.fromEntries(years.map(y => [y, blockCounts[code]?.[y] || 1]))
        }
      })
      setBlockCounts(newCounts)

      // Default the blocks-step tab too, same rule as the curriculum tab.
      setSelectedBlockCode(prev =>
        prev && activeCurriculaCodes.includes(prev) ? prev : activeCurriculaCodes[0]
      )
    } else {
      setCourses([])
      setSelectedCurriculumCode(null)
      setSelectedBlockCode(null)
    }
  }, [activeCurriculaCodes, curricula])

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

  // Specializations/room_tags come back as an array from file-uploaded
  // subjects, but as a raw string from manually-added ones (schema
  // mismatch on the backend) — handle both so the table never crashes.
  const tagsToText = (val) => {
    if (Array.isArray(val)) return val.length ? val.join(', ') : '—'
    if (typeof val === 'string') return val.trim() ? val : '—'
    return '—'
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

  const filteredFaculty = faculty.filter(f =>
    !facultySearch ||
    f.name?.toLowerCase().includes(facultySearch.toLowerCase()) ||
    f.faculty_code?.toLowerCase().includes(facultySearch.toLowerCase())
  )
  const totalFacultyPages = Math.max(1, Math.ceil(filteredFaculty.length / rowsPerPage))
  const paginatedFaculty = filteredFaculty.slice((facultyPage - 1) * rowsPerPage, facultyPage * rowsPerPage)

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

  const filteredRooms = rooms.filter(r =>
    !roomSearch ||
    r.name?.toLowerCase().includes(roomSearch.toLowerCase()) ||
    r.room_code?.toLowerCase().includes(roomSearch.toLowerCase())
  )
  const totalRoomPages = Math.max(1, Math.ceil(filteredRooms.length / rowsPerPage))
  const paginatedRooms = filteredRooms.slice((roomPage - 1) * rowsPerPage, roomPage * rowsPerPage)

  // ----------------------
  // SUBMIT READY
  // ----------------------
  const handleMarkReady = async () => {
    const program_block_counts = {}
    Object.entries(blockCounts).forEach(([prog, counts]) => {
      program_block_counts[prog] = counts
    })
    try {
      await API.post(`/dept/${dept}/ready`, { program_block_counts })
      alert(`✅ ${dept} marked as Ready! Admin can now run the schedule.`)
    } catch { alert('Failed to mark ready') }
  }

  // ----------------------
  // STEP NAVIGATION
  // ----------------------
  const canAdvance = () => {
    if (currentStep === 0) return activeCurriculaCodes.length > 0
    if (currentStep === 1) return Object.keys(blockCounts).length > 0
    if (currentStep === 2) return faculty.length > 0
    if (currentStep === 3) return rooms.length > 0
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
              {/* Sidebar */}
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

          {/* ===================== STEP 1: BLOCKS ===================== */}
          {currentStep === 1 && (
            <div className="flex flex-col lg:flex-row gap-6 w-full">
              <div className="w-full lg:w-64 shrink-0">
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">Set Block Counts</h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">Enter how many blocks (sections) exist per year level for each program. The scheduler will generate one block per letter (A, B, C...).</p>
                <div className="space-y-3">
                  {activeCurriculaCodes.map(code => {
                    const prog = curricula.find(c => c.program_code === code)
                    const years = [...new Set((prog?.subjects || []).map(s => s.year).filter(Boolean))].sort()
                    const isSelected = selectedBlockCode === code
                    return (
                      <button
                        key={code}
                        onClick={() => setSelectedBlockCode(code)}
                        className={`w-full text-left p-4 rounded-xl border transition ${
                          isSelected
                            ? 'bg-maroon-800 border-maroon-800 shadow-sm'
                            : 'bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-900/50 hover:border-maroon-400'
                        }`}
                      >
                        <h3 className={`font-bold ${isSelected ? 'text-white' : 'text-maroon-800 dark:text-red-400'}`}>{code}</h3>
                        <p className={`text-xs ${isSelected ? 'text-red-100' : 'text-gray-500'}`}>{years.length} year levels</p>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm overflow-hidden">
                <div className="flex justify-between items-center p-5 border-b border-gray-100 dark:border-[#333]">
                  <h2 className="font-bold text-gray-900 dark:text-white">Blocks per Year Level — {selectedBlockCode}</h2>
                  <button onClick={() => setCurrentStep(2)} disabled={!canAdvance()} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                    Confirm & Next →
                  </button>
                </div>
                <div className="p-6">
                  {(() => {
                    const code = selectedBlockCode
                    const prog = curricula.find(c => c.program_code === code)
                    const years = [...new Set((prog?.subjects || []).map(s => s.year).filter(Boolean))].sort()
                    if (!code) return <p className="text-sm text-gray-400">No curriculum selected.</p>
                    return (
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        {years.map(y => (
                          <div key={y} className="bg-gray-50 dark:bg-[#222] rounded-xl border border-gray-200 dark:border-[#333] p-4 flex flex-col items-center gap-3">
                            <span className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                              Year {y} {y===1?'(1st)':y===2?'(2nd)':y===3?'(3rd)':'(4th)'}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => {
                                  const cur = blockCounts[code]?.[y] || 1
                                  if (cur <= 1) return
                                  setBlockCounts(prev => ({ ...prev, [code]: { ...prev[code], [y]: cur - 1 } }))
                                }}
                                className="w-8 h-8 rounded-full bg-white dark:bg-[#333] border border-gray-300 dark:border-[#444] font-bold text-lg flex items-center justify-center hover:bg-gray-100 transition"
                              >−</button>
                              <input
                                type="number"
                                min={1}
                                value={blockCounts[code]?.[y] || 1}
                                onChange={e => {
                                  const val = Math.max(1, parseInt(e.target.value) || 1)
                                  setBlockCounts(prev => ({ ...prev, [code]: { ...prev[code], [y]: val } }))
                                }}
                                className="w-14 text-center border border-gray-300 dark:border-[#444] rounded-lg py-1.5 text-sm font-bold dark:bg-[#111] dark:text-white focus:outline-none focus:ring-2 focus:ring-maroon-500"
                              />
                              <button
                                onClick={() => {
                                  const cur = blockCounts[code]?.[y] || 1
                                  setBlockCounts(prev => ({ ...prev, [code]: { ...prev[code], [y]: cur + 1 } }))
                                }}
                                className="w-8 h-8 rounded-full bg-white dark:bg-[#333] border border-gray-300 dark:border-[#444] font-bold text-lg flex items-center justify-center hover:bg-gray-100 transition"
                              >+</button>
                            </div>
                            <span className="text-xs text-gray-400">
                              {blockCounts[code]?.[y] || 1} block{(blockCounts[code]?.[y] || 1) > 1 ? 's' : ''}
                              {' '}(A{blockCounts[code]?.[y] > 1 ? `–${String.fromCharCode(64+(blockCounts[code]?.[y]||1))}` : ''})
                            </span>
                          </div>
                        ))}
                      </div>
                    )
                  })()}
                </div>
              </div>
            </div>
          )}

          {/* ===================== STEP 2: FACULTY ===================== */}
          {currentStep === 2 && (
            <div className="flex flex-col lg:flex-row gap-6 w-full">
              <div className="w-full lg:w-64 shrink-0">
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">Faculty</h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">Upload or verify your department's faculty list. Faculty are matched to subjects based on specialization tags.</p>
                <button
                  onClick={() => setShowFacultyUpload(true)}
                  className="w-full bg-maroon-800 hover:bg-maroon-900 text-white px-4 py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm transition"
                >
                  <UploadCloud className="w-5 h-5" /> Upload Faculty Excel
                </button>
                <p className="text-xs text-gray-400 mt-3">
                  {faculty.length > 0 ? `${faculty.length} faculty loaded.` : 'No faculty uploaded yet.'}
                </p>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden">
                <div className="flex justify-between items-center p-5 border-b border-gray-100 dark:border-[#333] gap-4">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      value={facultySearch}
                      onChange={e => { setFacultySearch(e.target.value); setFacultyPage(1) }}
                      placeholder="Search faculty..."
                      className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-[#111] dark:text-white"
                    />
                  </div>
                  <button onClick={() => setCurrentStep(3)} disabled={faculty.length === 0} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition whitespace-nowrap">
                    Confirm & Next →
                  </button>
                </div>
                <div className="overflow-auto flex-1">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Name</th>
                        <th className="px-5 py-3 font-semibold">Code</th>
                        <th className="px-5 py-3 font-semibold">Specialization</th>
                        <th className="px-5 py-3 font-semibold">Load</th>
                        <th className="px-5 py-3 font-semibold">Type</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {facultyLoading ? (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-gray-400">Loading faculty...</td></tr>
                      ) : paginatedFaculty.length === 0 ? (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-gray-400">No faculty found. Upload an Excel file to get started.</td></tr>
                      ) : paginatedFaculty.map((f, i) => (
                        <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition">
                          <td className="px-5 py-3 font-medium text-gray-900 dark:text-white">{f.name}</td>
                          <td className="px-5 py-3 text-gray-500">{f.faculty_code}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{(f.specialization || []).join(', ') || '—'}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{f.current_load}/{f.max_load}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{f.type}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-4 border-t border-gray-200 dark:border-[#333] flex justify-between items-center bg-gray-50 dark:bg-[#1a1a1a]">
                  <span className="text-xs text-gray-400">{filteredFaculty.length} faculty</span>
                  <div className="flex gap-2">
                    <button onClick={() => setFacultyPage(p => Math.max(1,p-1))} disabled={facultyPage===1} className="px-3 py-1 text-xs border border-gray-200 dark:border-[#333] rounded disabled:opacity-50 bg-white dark:bg-[#222]">Previous</button>
                    <button onClick={() => setFacultyPage(p => Math.min(totalFacultyPages,p+1))} disabled={facultyPage===totalFacultyPages} className="px-3 py-1 text-xs bg-red-800 text-white rounded disabled:opacity-50">Next</button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================== STEP 3: ROOMS ===================== */}
          {currentStep === 3 && (
            <div className="flex flex-col lg:flex-row gap-6 w-full">
              <div className="w-full lg:w-64 shrink-0">
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">Rooms</h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">Upload or verify your department's available rooms. Rooms are matched to subjects using room tags.</p>
                <button
                  onClick={() => setShowRoomsUpload(true)}
                  className="w-full bg-maroon-800 hover:bg-maroon-900 text-white px-4 py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm transition"
                >
                  <UploadCloud className="w-5 h-5" /> Upload Rooms Excel
                </button>
                <p className="text-xs text-gray-400 mt-3">
                  {rooms.length > 0 ? `${rooms.length} rooms loaded.` : 'No rooms uploaded yet.'}
                </p>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden">
                <div className="flex justify-between items-center p-5 border-b border-gray-100 dark:border-[#333] gap-4">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      value={roomSearch}
                      onChange={e => { setRoomSearch(e.target.value); setRoomPage(1) }}
                      placeholder="Search rooms..."
                      className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 dark:bg-[#111] dark:text-white"
                    />
                  </div>
                  <button onClick={() => setCurrentStep(4)} disabled={rooms.length === 0} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition whitespace-nowrap">
                    Confirm & Next →
                  </button>
                </div>
                <div className="overflow-auto flex-1">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Name</th>
                        <th className="px-5 py-3 font-semibold">Building</th>
                        <th className="px-5 py-3 font-semibold">Capacity</th>
                        <th className="px-5 py-3 font-semibold">Room Tags</th>
                        <th className="px-5 py-3 font-semibold">Cross Dept</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {roomsLoading ? (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-gray-400">Loading rooms...</td></tr>
                      ) : paginatedRooms.length === 0 ? (
                        <tr><td colSpan={5} className="px-5 py-10 text-center text-gray-400">No rooms found. Upload an Excel file to get started.</td></tr>
                      ) : paginatedRooms.map((r, i) => (
                        <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition">
                          <td className="px-5 py-3 font-medium text-gray-900 dark:text-white">{r.name || r.room_code}</td>
                          <td className="px-5 py-3 text-gray-500">{r.building}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{r.capacity}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{(r.room_tag || []).join(', ') || '—'}</td>
                          <td className="px-5 py-3">
                            <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${r.cross_dept_allowed ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                              {r.cross_dept_allowed ? 'Yes' : 'No'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="p-4 border-t border-gray-200 dark:border-[#333] flex justify-between items-center bg-gray-50 dark:bg-[#1a1a1a]">
                  <span className="text-xs text-gray-400">{filteredRooms.length} rooms</span>
                  <div className="flex gap-2">
                    <button onClick={() => setRoomPage(p => Math.max(1,p-1))} disabled={roomPage===1} className="px-3 py-1 text-xs border border-gray-200 dark:border-[#333] rounded disabled:opacity-50 bg-white dark:bg-[#222]">Previous</button>
                    <button onClick={() => setRoomPage(p => Math.min(totalRoomPages,p+1))} disabled={roomPage===totalRoomPages} className="px-3 py-1 text-xs bg-red-800 text-white rounded disabled:opacity-50">Next</button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ===================== STEP 4: REVIEW ===================== */}
          {currentStep === 4 && (
            <div className="flex flex-col lg:flex-row gap-6 w-full">
              <div className="w-full lg:w-64 shrink-0">
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-3">Review & Submit</h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">Everything looks good? Mark your department as Ready. The Admin will run the schedule once all departments are ready.</p>
                <button
                  onClick={handleMarkReady}
                  className="w-full bg-green-600 hover:bg-green-700 text-white px-4 py-3 rounded-xl font-bold flex items-center justify-center gap-2 shadow-sm transition"
                >
                  <CheckCircle className="w-5 h-5" /> Mark as Ready
                </button>
              </div>

              <div className="flex-1 space-y-4">
                {/* Curriculum Summary */}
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

                {/* Blocks Summary */}
                <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm p-6">
                  <h3 className="font-bold text-gray-800 dark:text-white mb-4 flex items-center gap-2">
                    <Blocks className="w-5 h-5 text-maroon-600" /> Blocks
                  </h3>
                  <div className="space-y-3">
                    {Object.entries(blockCounts).map(([prog, counts]) => (
                      <div key={prog}>
                        <div className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">{prog}</div>
                        <div className="flex flex-wrap gap-2">
                          {Object.entries(counts).map(([year, count]) => (
                            <div key={year} className="bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-lg px-3 py-2 text-sm">
                              <span className="font-medium">Year {year}:</span> <span className="text-maroon-600">{count} block{count>1?'s':''}</span>
                              <span className="text-gray-400 ml-1">(A{count>1?`–${String.fromCharCode(64+count)}`:''})</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Faculty & Rooms Summary */}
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

      {/* Upload Faculty Modal */}
      {showFacultyUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-md p-6">
            <div className="flex justify-between items-center mb-5">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Faculty Excel</h2>
              <button onClick={() => setShowFacultyUpload(false)} className="text-gray-400 hover:text-gray-700"><X className="w-5 h-5" /></button>
            </div>
            <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-xl p-8 flex flex-col items-center bg-red-50/50 mb-4">
              <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
              <p className="text-sm text-gray-500 mb-4">faculty_code, name, dept_code, specializations, max_load, availability, type</p>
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
            <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-xl p-8 flex flex-col items-center bg-red-50/50 mb-4">
              <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
              <p className="text-sm text-gray-500 mb-4">room_code, name, dept_code, building, capacity, room_tags, cross_dept_allowed</p>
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