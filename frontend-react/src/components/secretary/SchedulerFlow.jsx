import React, { useState, useEffect, useRef } from 'react'
import { BookOpen, FolderOpen, Blocks, Users, Building, CheckCircle, ChevronRight, UploadCloud, X, Trash2, Edit2, Layers, Edit3 } from 'lucide-react'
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

  // -- Curriculum Step State --
  const [curricula, setCurricula] = useState([]) // from backend /programs
  const [activeCurriculaCodes, setActiveCurriculaCodes] = useState([])
  const [courses, setCourses] = useState([]) // extracted subjects for the active curricula
  
  // -- Pattern Step State --
  const [selectedPattern, setSelectedPattern] = useState('mw-tth-f')
  const [lectureDays, setLectureDays] = useState(['Monday', 'Tuesday', 'Friday'])
  const [labDays, setLabDays] = useState(['Wednesday', 'Thursday'])

  // -- Blocks Step State --
  const [selectedBlockCurriculum, setSelectedBlockCurriculum] = useState(null)
  const [selectedBlockYear, setSelectedBlockYear] = useState(1) // 1, 2, 3, 4
  const [blocksData, setBlocksData] = useState({}) // { [program_code]: { [year]: [ { code, students } ] } }
  const [showAddBlockModal, setShowAddBlockModal] = useState(false)
  const [blockForm, setBlockForm] = useState({ code: '', students: '' })

  // -- Faculty Step State --
  const [selectedFacultyType, setSelectedFacultyType] = useState('Full-time')
  const [showFacultyLoadModal, setShowFacultyLoadModal] = useState(false)
  const [facultyLoadModalTab, setFacultyLoadModalTab] = useState('Load') // 'Load' | 'Upload'
  const [facultyLoadModalView, setFacultyLoadModalView] = useState('grid') // 'grid' | 'list'

  // -- Rooms Step State --
  const [showRoomLoadModal, setShowRoomLoadModal] = useState(false)
  const [roomLoadModalTab, setRoomLoadModalTab] = useState('Load')
  const [roomLoadModalView, setRoomLoadModalView] = useState('grid')
  const [showAddRoomModal, setShowAddRoomModal] = useState(false)
  const [isAddingBuilding, setIsAddingBuilding] = useState(false)
  const [newBuildingName, setNewBuildingName] = useState('')
  const [buildingsList, setBuildingsList] = useState([{ name: 'CCMS Building', rooms: [
    "CL01 - DIGITAL ANIMATION & GAME DEVELOPMENT LAB",
    "CL02 - GRAPHICS & MULTIMEDIA LAB",
    "CL03 - WEB MOBILE APP SOFTWARE DEVELOPMENT & DATA SCIENCE LAB",
    "CL03 - WEB MOBILE APP SOFTWARE DEVELOPMENT & DATA SCIENCE LAB",
  ] }])

  // Modals
  const [showLoadModal, setShowLoadModal] = useState(false)
  const [showUploadModal, setShowUploadModal] = useState(false)
  const [editingCourse, setEditingCourse] = useState(null)
  
  // Load Modal State
  const [modalSelectedCodes, setModalSelectedCodes] = useState([])

  // Review Courses Filters
  const [yearFilter, setYearFilter] = useState(1)
  const [semFilter, setSemFilter] = useState(1) // 1, 2, or 3 (Summer)
  
  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 5
  
  const [loading, setLoading] = useState(false)
  
  // Load curricula from backend
  const fetchCurricula = async () => {
    try {
      const res = await API.get(`/dept/${dept}/programs`)
      setCurricula(res.data)
    } catch (err) {
      console.error("Failed to fetch programs:", err)
    }
  }

  useEffect(() => {
    fetchCurricula()
  }, [dept])

  // Process data when curricula are selected
  useEffect(() => {
    if (activeCurriculaCodes.length > 0) {
      let combinedCourses = []
      activeCurriculaCodes.forEach(code => {
        const prog = curricula.find(c => c.program_code === code)
        if (prog && prog.subjects) {
          // Add a property to identify which curriculum this course came from if needed
          const progCourses = prog.subjects.map(s => ({ ...s, _sourceProgram: code }))
          combinedCourses = [...combinedCourses, ...progCourses]
        }
      })
      // Optional: remove duplicates by code if courses overlap between programs?
      // For now we just concatenate them.
      setCourses(combinedCourses)
    } else {
      setCourses([])
    }
  }, [activeCurriculaCodes, curricula])

  // Delete course locally
  const handleDeleteCourse = (code) => {
    setCourses(prev => prev.filter(c => c.code !== code))
  }

  const handleSaveEdit = (updatedData) => {
    // In a real implementation this might call an API endpoint first.
    // For now, we update local state.
    setCourses(prev => prev.map(c => c.code === editingCourse.code ? { ...c, ...updatedData } : c))
    setEditingCourse(null)
  }

  // File Upload Handlers
  const fileInputRef = useRef(null)
  const handleFileUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    setLoading(true)
    const formData = new FormData()
    formData.append('file', file)
    try {
      await API.post(`/dept/${dept}/upload/subjects`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      })
      await fetchCurricula()
      setShowUploadModal(false)
    } catch (err) {
      alert("Failed to upload file")
      console.error(err)
    } finally {
      setLoading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // Helper to get filtered courses
  const filteredCourses = courses.filter(c => {
    if (yearFilter && c.year !== yearFilter) return false
    if (semFilter && c.sem !== semFilter) return false
    return true
  }).sort((a, b) => {
    if (a.year !== b.year) return (a.year || 0) - (b.year || 0)
    return (a.sem || 0) - (b.sem || 0)
  })

  const totalPages = Math.max(1, Math.ceil(filteredCourses.length / itemsPerPage))
  const paginatedCourses = filteredCourses.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage)

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-[#111] animate-in fade-in duration-300">
      {/* Top Stepper Header */}
      <div className="bg-white dark:bg-[#1a1a1a] border-b border-gray-200 dark:border-[#333] px-8 py-6 flex flex-col items-center shrink-0">
        <h2 className="text-gray-500 dark:text-gray-400 text-sm font-medium self-start mb-6">
          College of Computing and Multimedia Studies
        </h2>
        
        <div className="flex items-center w-full max-w-5xl justify-between relative">
          {/* Connecting line */}
          <div className="absolute top-1/2 left-0 right-0 h-[2px] bg-gray-200 dark:bg-[#333] -z-10 -translate-y-1/2" />
          
          {STEPS.map((step, idx) => {
            const isActive = idx === currentStep
            const isPast = idx < currentStep
            const Icon = step.icon
            
            return (
              <div key={step.id} className="flex flex-col items-center gap-2 bg-white dark:bg-[#1a1a1a] px-2 z-10">
                <div className={`w-12 h-12 rounded-full flex items-center justify-center transition-colors duration-300
                  ${isActive ? 'bg-maroon-800 text-white shadow-lg' : 
                    isPast ? 'bg-red-100 text-maroon-800 dark:bg-red-900/30' : 'bg-gray-100 text-gray-400 dark:bg-[#222]'}`}>
                  <Icon className="w-5 h-5" />
                </div>
                <span className={`text-xs font-semibold ${isActive ? 'text-maroon-800 dark:text-red-400' : 'text-gray-500 dark:text-gray-500'}`}>
                  {step.label}
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 overflow-auto p-8 flex justify-center">
        <div className="w-full max-w-6xl flex flex-col">
          
          {/* Back Button */}
          {currentStep > 0 && (
            <button 
              onClick={() => setCurrentStep(prev => prev - 1)}
              className="self-start mb-6 px-6 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
            >
              Back
            </button>
          )}
          {currentStep === 0 && activeCurriculaCodes.length > 0 && (
             <button 
             onClick={() => setActiveCurriculaCodes([])}
             className="self-start mb-6 px-6 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
           >
             Back
           </button>
          )}

          {/* STEP 0: CURRICULUM */}
          {currentStep === 0 && activeCurriculaCodes.length === 0 && (
            <div className="mt-8 max-w-2xl">
              <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-4">Create a Curriculum</h1>
              <p className="text-gray-600 dark:text-gray-400 mb-8 leading-relaxed">
                Here, you can manage your curriculum records for scheduling. You can upload a new curriculum, create one manually, or reuse existing data.
              </p>
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => {
                    setModalSelectedCodes([...activeCurriculaCodes])
                    setShowLoadModal(true)
                  }}
                  className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-3 rounded-xl font-bold transition-colors flex items-center gap-2 shadow-sm"
                >
                  <FolderOpen className="w-5 h-5" />
                  Load Data
                </button>
                <button 
                  onClick={() => setShowUploadModal(true)}
                  className="bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-[#333] px-6 py-3 rounded-xl font-bold transition-colors flex items-center gap-2 shadow-sm"
                >
                  + Add Curriculum
                </button>
              </div>
            </div>
          )}

          {currentStep === 0 && activeCurriculaCodes.length > 0 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              
              {/* Left Sidebar */}
              <div className="w-full lg:w-72 shrink-0 flex flex-col gap-4">
                <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Review Courses</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                  Here, you can review subjects to your curriculum. Check if the AI suggestion is align with subject. Correct the Lab hours and Lecture Hours that the course will partake thoughout the sem.
                </p>
                
                <div className="flex items-center gap-2 mb-6">
                  <button 
                    onClick={() => setShowLoadModal(true)}
                    className="flex-1 bg-maroon-800 hover:bg-maroon-900 text-white px-3 py-2.5 rounded-lg font-bold text-sm transition-colors flex items-center justify-center gap-2 shadow-sm"
                  >
                    <FolderOpen className="w-4 h-4" /> Load Data
                  </button>
                  <button 
                    onClick={() => setShowUploadModal(true)}
                    className="flex-1 bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 hover:bg-gray-50 px-3 py-2.5 rounded-lg font-bold text-sm transition-colors flex items-center justify-center gap-1 shadow-sm"
                  >
                    + Add Curriculum
                  </button>
                </div>

                {/* Curriculum List */}
                <div className="space-y-3">
                  {curricula.filter(c => activeCurriculaCodes.includes(c.program_code)).map(prog => (
                    <div 
                      key={prog.program_code}
                      className="p-4 rounded-xl transition-all border bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-900/50"
                    >
                      <h3 className="font-bold text-maroon-800 dark:text-red-400">{prog.program_code}</h3>
                      <p className="text-xs text-gray-500 mt-1">{prog.subjects?.length || 0} courses</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Main Panel */}
              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                {/* Header Actions */}
                <div className="p-6 border-b border-gray-100 dark:border-[#333]">
                  <div className="flex justify-between items-start mb-6">
                    <div>
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                        {activeCurriculaCodes.length > 0 ? activeCurriculaCodes.join(', ') : 'No Curriculum Loaded'}
                      </h2>
                      <p className="text-sm text-gray-500 mt-1">{courses.length} courses total</p>
                    </div>
                    <button 
                      onClick={() => setActiveCurriculaCodes([])}
                      className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Year / Sem Filters */}
                  <div className="flex flex-col gap-3">
                    <div className="flex gap-2">
                      {[1, 2, 3, 4].map(y => (
                        <button 
                          key={y} onClick={() => {
                            setYearFilter(yearFilter === y ? null : y)
                            setCurrentPage(1)
                          }}
                          className={`flex-1 py-2 px-4 rounded-full border text-sm font-semibold transition-colors ${yearFilter === y ? 'bg-maroon-800 text-white border-maroon-800' : 'bg-white dark:bg-[#222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#444] hover:bg-gray-50'}`}
                        >
                          {y}{y===1?'st':y===2?'nd':y===3?'rd':'th'} year
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      {[1, 2, 3].map(s => (
                        <button 
                          key={s} onClick={() => {
                            setSemFilter(semFilter === s ? null : s)
                            setCurrentPage(1)
                          }}
                          className={`flex-1 py-2 px-4 rounded-full border text-sm font-semibold transition-colors ${semFilter === s ? 'bg-maroon-800 text-white border-maroon-800' : 'bg-white dark:bg-[#222] text-gray-700 dark:text-gray-300 border-gray-300 dark:border-[#444] hover:bg-gray-50'}`}
                        >
                          {s === 1 ? '1st semester' : s === 2 ? '2nd semester' : 'Summer'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Table */}
                <div className="flex-1 overflow-auto">
                  <div className="flex justify-between items-center p-4 bg-gray-50 dark:bg-[#111] border-b border-gray-100 dark:border-[#333]">
                    <span className="font-semibold text-gray-700 dark:text-gray-300">Courses</span>
                    <button 
                      onClick={() => setCurrentStep(1)}
                      className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold text-sm transition-colors shadow-sm"
                    >
                      Confirm Data
                    </button>
                  </div>
                  
                  <table className="w-full text-left text-sm">
                    <thead className="text-gray-500 dark:text-gray-400 bg-white dark:bg-[#1a1a1a] sticky top-0 border-b border-gray-100 dark:border-[#333] z-10">
                      <tr>
                        <th className="px-6 py-4 font-semibold w-24">Code</th>
                        <th className="px-6 py-4 font-semibold min-w-[200px]">Name</th>
                        <th className="px-6 py-4 font-semibold text-yellow-600 dark:text-yellow-500"><span className="text-lg leading-none mr-1">✨</span>Specialization</th>
                        <th className="px-6 py-4 font-semibold text-yellow-600 dark:text-yellow-500"><span className="text-lg leading-none mr-1">✨</span>Skill Type</th>
                        <th className="px-6 py-4 font-semibold text-yellow-600 dark:text-yellow-500"><span className="text-lg leading-none mr-1">✨</span>Room tag</th>
                        <th className="px-6 py-4 w-20"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {paginatedCourses.length > 0 ? (
                        paginatedCourses.map(c => (
                          <tr key={c.code} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors group">
                            <td className="px-6 py-4 font-semibold text-gray-900 dark:text-white">{c.code}</td>
                            <td className="px-6 py-4">
                              <div className="font-medium text-gray-800 dark:text-gray-200">{c.name}</div>
                              <div className="text-xs text-gray-500 mt-1">{c.units} Units · {c.lab_hours}h lab, {c.lec_hours}h lec</div>
                            </td>
                            <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{c.specialization || '—'}</td>
                            <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{c.subject_type || '—'}</td>
                            <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{c.room_tag || '—'}</td>
                            <td className="px-6 py-4 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
                              <button onClick={() => setEditingCourse(c)} className="p-1.5 text-gray-400 hover:text-blue-500 bg-white dark:bg-[#333] rounded shadow-sm border border-gray-200 dark:border-[#444]"><Edit2 className="w-4 h-4" /></button>
                              <button onClick={() => handleDeleteCourse(c.code)} className="p-1.5 text-gray-400 hover:text-red-500 bg-white dark:bg-[#333] rounded shadow-sm border border-gray-200 dark:border-[#444]"><Trash2 className="w-4 h-4" /></button>
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={6} className="px-6 py-12 text-center text-gray-500">No courses found for this filter.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  
                  {/* Pagination Controls */}
                  {filteredCourses.length > 0 && (
                    <div className="flex items-center justify-between p-4 border-t border-gray-100 dark:border-[#333] bg-white dark:bg-[#1a1a1a]">
                      <span className="text-sm text-gray-500">
                        Showing {(currentPage - 1) * itemsPerPage + 1} to {Math.min(currentPage * itemsPerPage, filteredCourses.length)} of {filteredCourses.length} courses
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                          disabled={currentPage === 1}
                          className="px-3 py-1 text-sm border border-gray-200 dark:border-[#333] rounded-lg disabled:opacity-50 hover:bg-gray-50 dark:hover:bg-[#222]"
                        >
                          Previous
                        </button>
                        <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                          Page {currentPage} of {totalPages}
                        </span>
                        <button
                          onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                          disabled={currentPage === totalPages}
                          className="px-3 py-1 text-sm border border-gray-200 dark:border-[#333] rounded-lg disabled:opacity-50 hover:bg-gray-50 dark:hover:bg-[#222]"
                        >
                          Next
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>

            </div>
          )}

          {/* STEP 1: PATTERN */}
          {currentStep === 1 && (
            <div className="flex flex-col lg:flex-row gap-12 w-full mt-4">
              
              {/* Left Side: Choose Pattern */}
              <div className="w-full lg:w-96 shrink-0 flex flex-col">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-4">Choose a pattern</h1>
                <p className="text-gray-600 dark:text-gray-400 mb-8 leading-relaxed">
                  Choose a scheduling pattern for your department. You can use the MW-TTh-F setup or assign separate days for lectures and laboratory sessions.
                </p>

                <div className="flex flex-col gap-4">
                  {/* MW/TTh-F Button */}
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

                  {/* Lab/Lec Split Button */}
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

              {/* Right Side: Pattern Details */}
              <div className="flex-1 mt-4 lg:mt-16">
                {selectedPattern === 'mw-tth-f' ? (
                  <div className="animate-in fade-in slide-in-from-right-4 duration-500">
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">How it works</h3>
                    <p className="text-gray-600 dark:text-gray-400 mb-8 text-sm leading-relaxed max-w-2xl">
                      Subjects assigned to Mon & Wed share the same schedule, and subjects on Tue & Thu share theirs. Friday is used for overflow or mixed classes. Weekend classes are assigned depending on the subject requirement.
                    </p>
                    
                    <div className="flex flex-wrap gap-4">
                      {/* Mon */}
                      <div className="w-32 h-20 bg-maroon-800 rounded-xl flex flex-col items-center justify-center text-white shadow-sm">
                        <span className="font-bold text-sm">Monday</span>
                        <span className="text-xs mt-1">Group A</span>
                      </div>
                      {/* Tue */}
                      <div className="w-32 h-20 bg-[#FACC15] rounded-xl flex flex-col items-center justify-center text-gray-900 shadow-sm">
                        <span className="font-bold text-sm">Tuesday</span>
                        <span className="text-xs mt-1 font-medium">Group B</span>
                      </div>
                      {/* Wed */}
                      <div className="w-32 h-20 bg-maroon-800 rounded-xl flex flex-col items-center justify-center text-white shadow-sm">
                        <span className="font-bold text-sm">Wednesday</span>
                        <span className="text-xs mt-1">Group A</span>
                      </div>
                      {/* Thu */}
                      <div className="w-32 h-20 bg-[#FACC15] rounded-xl flex flex-col items-center justify-center text-gray-900 shadow-sm">
                        <span className="font-bold text-sm">Thursday</span>
                        <span className="text-xs mt-1 font-medium">Group B</span>
                      </div>
                      {/* Fri */}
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
                                  setLabDays(prev => prev.filter(d => d !== day)) // ensure mutually exclusive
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
                                  setLectureDays(prev => prev.filter(d => d !== day)) // ensure mutually exclusive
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

                    {/* Schedule Preview */}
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

          {/* STEP 2: BLOCKS */}
          {currentStep === 2 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              
              {/* Left Sidebar: Curricula List */}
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
                          setSelectedBlockYear(1) // reset year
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

              {/* Main Panel: Blocks Editor */}
              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                {(() => {
                  const activeProgCode = selectedBlockCurriculum || activeCurriculaCodes[0]
                  const activeProg = curricula.find(c => c.program_code === activeProgCode)
                  const progBlocks = blocksData[activeProgCode] || {}
                  const yearBlocks = progBlocks[selectedBlockYear] || []
                  
                  return (
                    <>
                      {/* Header */}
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

                      {/* Year Tabs */}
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

                      {/* Blocks List Area */}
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

          {/* STEP 3: FACULTY */}
          {currentStep === 3 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              
              {/* Left Sidebar: Add a Faculty & Categories */}
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Add a Faculty</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  You can add faculty to your system. You can upload a file, use existing records, or add faculty manually.
                </p>

                <div className="flex gap-3 mb-6">
                  <button 
                    onClick={() => {
                      setShowFacultyLoadModal(true)
                      setFacultyLoadModalTab('Load')
                      setFacultyLoadModalView('grid')
                    }}
                    className="flex-1 flex items-center justify-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold transition-colors"
                  >
                    <UploadCloud className="w-4 h-4" /> Load Data
                  </button>
                  <button className="flex-1 flex items-center justify-center gap-2 bg-white dark:bg-[#333] hover:bg-gray-50 dark:hover:bg-[#444] text-gray-900 dark:text-white border border-gray-300 dark:border-gray-600 py-3 rounded-lg font-bold transition-colors">
                    <span className="text-red-500 font-bold">+</span> Add Faculty
                  </button>
                </div>

                <div className="space-y-3">
                  {['Full-time', 'Part-time', 'Adjunct', 'Contractual', 'Provisional'].map(type => {
                    const isActive = selectedFacultyType === type
                    return (
                      <button 
                        key={type}
                        onClick={() => setSelectedFacultyType(type)}
                        className={`w-full flex justify-between items-center p-4 rounded-xl transition-all border ${
                          isActive 
                            ? 'bg-red-50 dark:bg-red-900/10 border-maroon-800 text-maroon-800' 
                            : 'bg-white dark:bg-[#222] border-gray-200 dark:border-gray-700 hover:border-maroon-800/50 text-gray-900 dark:text-white'
                        }`}
                      >
                        <div className="text-left">
                          <div className="font-bold">{type}</div>
                          <div className="text-xs text-gray-500 mt-1">1 Faculties</div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Trash2 className="w-4 h-4 text-gray-400" />
                          <ChevronRight className={`w-4 h-4 ${isActive ? 'text-maroon-800' : 'text-gray-400'}`} />
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Main Panel: Faculty List */}
              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                {/* Header */}
                <div className="p-6 border-b border-gray-100 dark:border-[#333] flex justify-between items-start">
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                      {selectedFacultyType} Faculties
                    </h2>
                    <div className="text-sm text-gray-500">1 active</div>
                  </div>
                  <button className="text-gray-400 hover:text-red-500 transition-colors">
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>

                {/* Subheader */}
                <div className="px-6 py-4 flex justify-between items-center border-b border-gray-100 dark:border-[#333]">
                  <span className="font-medium text-gray-700 dark:text-gray-300">Courses</span>
                  <button className="flex items-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white px-4 py-2 rounded-lg font-bold text-sm transition-colors">
                    <span>+</span> Add Faculty
                  </button>
                </div>

                {/* List */}
                <div className="p-6 flex-1 flex flex-col gap-3">
                  {[1, 2, 3].map(item => (
                    <div key={item} className={`flex justify-between items-center p-4 rounded-xl border ${item === 1 ? 'border-red-500 bg-red-50/20' : 'border-gray-200 dark:border-[#333] hover:border-gray-300 dark:hover:border-[#444]'} transition-colors`}>
                      <div className="flex gap-4 items-center">
                        {item === 1 && <div className="text-red-500 font-bold w-5 h-5 flex items-center justify-center border-2 border-red-500 rounded-full text-xs">!</div>}
                        <div>
                          <div className="font-bold text-gray-900 dark:text-white">Maria Santos</div>
                          {item === 1 ? (
                            <div className="text-sm text-gray-500 mt-1">Please check all details before proceeding.</div>
                          ) : (
                            <div className="text-sm text-gray-500 mt-1">3 Units - 2h lab , 3h lec - Programming, Python</div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <button className="text-gray-400 hover:text-maroon-800 transition-colors">
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button className="text-gray-400 hover:text-red-500 transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: ROOMS */}
          {currentStep === 4 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              
              {/* Left Sidebar */}
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Add a Room</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  Here, you can add rooms by uploading data, reusing existing records, or entering them manually. For manual entry, fill what building does your department has.
                </p>

                <div className="flex gap-3 mb-6">
                  <button 
                    onClick={() => {
                      setShowRoomLoadModal(true)
                      setRoomLoadModalTab('Load')
                      setRoomLoadModalView('grid')
                    }}
                    className="flex-1 flex items-center justify-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold transition-colors"
                  >
                    <UploadCloud className="w-4 h-4" /> Load Data
                  </button>
                  <button 
                    onClick={() => setIsAddingBuilding(true)}
                    className="flex-1 flex items-center justify-center gap-2 bg-white dark:bg-[#333] hover:bg-gray-50 dark:hover:bg-[#444] text-gray-900 dark:text-white border border-gray-300 dark:border-gray-600 py-3 rounded-lg font-bold transition-colors"
                  >
                    <span className="text-red-500 font-bold">+</span> Add Building
                  </button>
                </div>
              </div>

              {/* Main Panel: Rooms List or Add Building Form */}
              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                {isAddingBuilding ? (
                  <>
                    <div className="p-6 border-b border-gray-100 dark:border-[#333]">
                      <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                        Add a Building
                      </h2>
                    </div>
                    <div className="p-8 flex flex-col gap-6">
                      <div>
                        <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Name</label>
                        <input 
                          type="text" 
                          placeholder="AEC Building" 
                          value={newBuildingName}
                          onChange={(e) => setNewBuildingName(e.target.value)}
                          className="w-full p-4 bg-white dark:bg-[#222] border border-gray-200 dark:border-[#444] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white"
                        />
                      </div>
                      <button 
                        onClick={() => {
                          if(newBuildingName.trim()) {
                            setBuildingsList(prev => [...prev, { name: newBuildingName.trim(), rooms: [] }])
                            setNewBuildingName('')
                          }
                          setIsAddingBuilding(false)
                        }}
                        className="w-full bg-maroon-800 hover:bg-maroon-900 text-white py-4 rounded-xl font-bold text-lg transition-colors mt-2"
                      >
                        Add
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Header */}
                    <div className="p-6 border-b border-gray-100 dark:border-[#333] flex justify-between items-start">
                      <div>
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                          {buildingsList[buildingsList.length - 1]?.name || 'CCMS Building'}
                        </h2>
                        <div className="text-sm text-gray-500">
                          {buildingsList[buildingsList.length - 1]?.rooms.length || 0} rooms
                        </div>
                      </div>
                      <button className="text-gray-400 hover:text-red-500 transition-colors">
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>

                    {/* Subheader */}
                    <div className="px-6 py-4 flex justify-between items-center border-b border-gray-100 dark:border-[#333]">
                      <span className="font-medium text-gray-700 dark:text-gray-300">Rooms</span>
                      <button 
                        onClick={() => setShowAddRoomModal(true)}
                        className="flex items-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white px-4 py-2 rounded-lg font-bold text-sm transition-colors"
                      >
                        <span>+</span> Add Room
                      </button>
                    </div>

                    {/* List */}
                    <div className="p-6 flex-1 flex flex-col gap-3">
                      {buildingsList[buildingsList.length - 1]?.rooms.length > 0 ? (
                        buildingsList[buildingsList.length - 1].rooms.map((roomName, idx) => (
                          <div key={idx} className="flex justify-between items-center p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-gray-300 dark:hover:border-[#444] transition-colors">
                            <div className="flex gap-4 items-center">
                              <div>
                                <div className="font-bold text-gray-900 dark:text-white">{roomName}</div>
                                <div className="text-sm text-gray-500 mt-1">Active • 40 capacity</div>
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <button className="text-gray-400 hover:text-maroon-800 transition-colors">
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button className="text-gray-400 hover:text-red-500 transition-colors">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="flex flex-col items-center justify-center h-full min-h-[300px] text-center">
                          <div className="mb-4">
                            <svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
                              <path d="M10 40V14C10 12.9391 10.4214 11.9217 11.1716 11.1716C11.9217 10.4214 12.9391 10 14 10H34C35.0609 10 36.0783 10.4214 36.8284 11.1716C37.5786 11.9217 38 12.9391 38 14V40" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M6 40H42" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M24 10V40" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M30 25H30.02" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M18 10V40" stroke="white" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M18 10V40" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M14 10H24" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              <path d="M30 10V10C30 9.46957 29.7893 8.96086 29.4142 8.58579C29.0391 8.21071 28.5304 8 28 8H20C19.4696 8 18.9609 8.21071 18.5858 8.58579C18.2107 8.96086 18 9.46957 18 10" stroke="black" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                            </svg>
                          </div>
                          <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">No rooms yet</h3>
                          <p className="text-sm text-gray-500 max-w-sm">No rooms added yet. Click "Add Room" to create your first room.</p>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
          
          {/* Step 5: Review */}
          {currentStep === 5 && (
            <div className="flex flex-col lg:flex-row gap-8 animate-in fade-in slide-in-from-right-4 duration-500 max-w-7xl mx-auto w-full">
              {/* Left Sidebar: Summary */}
              <div className="w-full lg:w-96 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Review</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  Here, you can review your inputted data and check if everything is ready for scheduling. The system analyzes your data and highlights any issues that need attention. Click "Mark as Ready" if you are done with the needed data.
                </p>

                <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm overflow-hidden">
                  <div className="p-5 border-b border-gray-100 dark:border-[#333]">
                    <h2 className="text-lg font-bold text-gray-900 dark:text-white">Summary</h2>
                  </div>
                  <div className="p-5 flex flex-col gap-4 text-sm">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 dark:text-gray-400">Semester</span>
                      <span className="font-bold text-gray-900 dark:text-white">1st Semester</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 dark:text-gray-400">Pattern</span>
                      <span className="font-bold text-gray-900 dark:text-white">MW-TTh</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-gray-600 dark:text-gray-400">Number of Curriculum</span>
                      <span className="font-bold text-gray-900 dark:text-white">6</span>
                    </div>
                    
                    <div className="pt-3 mt-1 border-t border-gray-100 dark:border-[#333]">
                      <div className="flex justify-between items-center mb-2">
                        <span className="font-bold text-gray-700 dark:text-gray-300">Number of Blocks</span>
                        <span className="font-bold text-gray-900 dark:text-white">10</span>
                      </div>
                      <div className="flex flex-col gap-2 pl-4 text-gray-500">
                        <div className="flex justify-between"><span>1st year</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>2nd year</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>3rd year</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>4th year</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                      </div>
                    </div>

                    <div className="pt-3 mt-1 border-t border-gray-100 dark:border-[#333]">
                      <div className="flex justify-between items-center mb-2">
                        <span className="font-bold text-gray-700 dark:text-gray-300">Number of Faculty</span>
                        <span className="font-bold text-gray-900 dark:text-white">10</span>
                      </div>
                      <div className="flex flex-col gap-2 pl-4 text-gray-500">
                        <div className="flex justify-between"><span>Full-time</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>Part-time</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>Adjunct</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>Contractual</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>Provisionary</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                      </div>
                    </div>

                    <div className="pt-3 mt-1 border-t border-gray-100 dark:border-[#333]">
                      <div className="flex justify-between items-center mb-2">
                        <span className="font-bold text-gray-700 dark:text-gray-300">Number of Rooms</span>
                        <span className="font-bold text-gray-900 dark:text-white">10</span>
                      </div>
                      <div className="flex flex-col gap-2 pl-4 text-gray-500">
                        <div className="flex justify-between"><span>Lecture rooms</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>Laboratory</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                        <div className="flex justify-between"><span>Others</span><span className="text-gray-900 dark:text-white font-medium">2</span></div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Panel: Readiness Check */}
              <div className="flex-1 flex flex-col gap-6">
                <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden">
                  <div className="p-6 border-b border-gray-100 dark:border-[#333]">
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white">Data Readiness Check</h2>
                  </div>
                  
                  <div className="p-8 flex flex-col gap-8">
                    {/* Needs Fixing */}
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-4">Needs Fixing</h3>
                      <div className="flex flex-col gap-3">
                        <div className="bg-gray-50 dark:bg-[#222] border-l-4 border-l-red-600 rounded-r-xl p-5 shadow-sm">
                          <h4 className="font-bold text-gray-900 dark:text-white text-base mb-2">Pathology has no teacher assigned</h4>
                          <p className="text-gray-600 dark:text-gray-400 text-sm mb-3">Nobody in your faculty list can teach this subject. It will not be scheduled at all.</p>
                          <button className="text-red-600 hover:text-red-700 font-medium text-sm flex items-center gap-1 transition-colors">
                            <span className="text-lg leading-none">&rarr;</span> Add a qualified faculty member
                          </button>
                        </div>
                        <div className="bg-gray-50 dark:bg-[#222] border-l-4 border-l-red-600 rounded-r-xl p-5 shadow-sm">
                          <h4 className="font-bold text-gray-900 dark:text-white text-base mb-2">Chemistry lacks faculty</h4>
                          <p className="text-gray-600 dark:text-gray-400 text-sm mb-3">Dr. Reyes cannot take all chemistry section due to full units.</p>
                          <button className="text-red-600 hover:text-red-700 font-medium text-sm flex items-center gap-1 transition-colors">
                            <span className="text-lg leading-none">&rarr;</span> Assign or add another qualified teacher.
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Be Aware */}
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-4">Be aware — system will handle these</h3>
                      <div className="bg-gray-50 dark:bg-[#222] border-l-4 border-l-yellow-400 rounded-r-xl p-5 shadow-sm">
                        <h4 className="font-bold text-gray-900 dark:text-white text-base mb-2">Science lab is in high demand</h4>
                        <p className="text-gray-600 dark:text-gray-400 text-sm mb-3">8 subjects need it but only 3 slots are available at once. Some subjects will end up at less ideal hours.</p>
                        <button className="text-red-600 hover:text-red-700 font-medium text-sm flex items-center gap-1 transition-colors">
                          <span className="text-lg leading-none">&rarr;</span> No action needed. Expect some afternoon or evening lab slots.
                        </button>
                      </div>
                    </div>

                    {/* All Good */}
                    <div>
                      <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-4">All Good</h3>
                      <div className="bg-gray-50 dark:bg-[#222] border-l-4 border-l-green-500 rounded-r-xl p-5 shadow-sm">
                        <h4 className="font-bold text-gray-900 dark:text-white text-base mb-2">Rooms capacity is sufficient</h4>
                        <p className="text-gray-600 dark:text-gray-400 text-sm mb-3">You have ample lecture and laboratory rooms to accommodate all scheduled blocks comfortably.</p>
                        <button className="text-green-600 hover:text-green-700 font-medium text-sm flex items-center gap-1 transition-colors">
                          <span className="text-lg leading-none">&check;</span> Looks great!
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <button 
                  onClick={() => alert('Marked as ready! Backend logic goes here.')}
                  className="w-full bg-maroon-800 hover:bg-maroon-900 text-white py-4 rounded-xl font-bold text-lg shadow-md transition-colors"
                >
                  Mark as ready
                </button>
              </div>
            </div>
          )}
          
          {/* Next Button Positioned at bottom right if step > 0 or data confirmed */}
          {currentStep > 0 && currentStep < 5 && (
            <div className="mt-8 flex justify-end w-full">
              <button 
                onClick={() => setCurrentStep(prev => Math.min(5, prev + 1))}
                className="bg-maroon-800 hover:bg-maroon-900 text-white px-10 py-3 rounded-lg font-bold text-lg shadow-md transition-colors"
              >
                Next
              </button>
            </div>
          )}

        </div>
      </div>

      {/* --- MODALS --- */}
      
      {/* Load Modal */}
      {showLoadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Load a Curriculum</h2>
              <button onClick={() => setShowLoadModal(false)} className="text-maroon-800 border border-maroon-800 px-4 py-1.5 rounded-lg font-bold hover:bg-red-50 transition-colors">Back</button>
            </div>
            <div className="p-6 overflow-y-auto">
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">Use save data to use it again this time. Check all curriculum you want to include in the schedule</p>
              
              <label className="flex items-center gap-3 p-3 border-b border-gray-200 dark:border-[#333] cursor-pointer hover:bg-gray-50 dark:hover:bg-[#222]">
                <input 
                  type="checkbox" 
                  className="w-5 h-5 text-red-600 rounded border-gray-300 focus:ring-red-500"
                  checked={curricula.length > 0 && modalSelectedCodes.length === curricula.length}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setModalSelectedCodes(curricula.map(c => c.program_code))
                    } else {
                      setModalSelectedCodes([])
                    }
                  }}
                />
                <span className="font-bold text-red-600">Select all</span>
              </label>

              <div className="mt-2 space-y-2">
                {curricula.map(c => (
                  <label key={c.program_code} className="flex items-start gap-4 p-4 rounded-xl border border-gray-200 dark:border-[#333] cursor-pointer hover:border-red-300 dark:hover:border-red-900/50 transition-colors">
                    <input 
                      type="checkbox" 
                      className="w-5 h-5 mt-1 text-red-600 rounded border-gray-300 focus:ring-red-500" 
                      checked={modalSelectedCodes.includes(c.program_code)}
                      onChange={(e) => {
                        if (e.target.checked) {
                          setModalSelectedCodes(prev => [...prev, c.program_code])
                        } else {
                          setModalSelectedCodes(prev => prev.filter(code => code !== c.program_code))
                        }
                      }}
                    />
                    <div>
                      <div className="font-bold text-gray-900 dark:text-white text-lg">{c.program_code}</div>
                      <div className="text-sm text-gray-500">{c.subjects?.length || 0} courses</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
            <div className="p-6 border-t border-gray-100 dark:border-[#333]">
              <button 
                onClick={() => {
                  setActiveCurriculaCodes(modalSelectedCodes)
                  setShowLoadModal(false)
                }}
                disabled={modalSelectedCodes.length === 0}
                className="w-full bg-maroon-800 hover:bg-maroon-900 text-white py-4 rounded-xl font-bold text-lg transition-colors disabled:opacity-50"
              >
                Upload
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Curriculum File</h2>
              <button onClick={() => setShowUploadModal(false)} className="text-maroon-800 border border-maroon-800 px-4 py-1.5 rounded-lg font-bold hover:bg-red-50 transition-colors">Back</button>
            </div>
            <div className="p-6 overflow-y-auto">
              <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                Strictly follow the file format and headers. Blank cells are acceptable for now, as these can be edited later.
              </p>
              
              <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-12 flex flex-col items-center justify-center bg-red-50/50 dark:bg-red-900/5 mb-8">
                <UploadCloud className="w-12 h-12 text-maroon-800 dark:text-red-500 mb-4" />
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Click To Upload or Drag And Drop</h3>
                <p className="text-sm text-gray-500 mb-6">Choose an Excel file (.xlsx)</p>
                <input type="file" accept=".xlsx" className="hidden" ref={fileInputRef} onChange={handleFileUpload} />
                <button 
                  onClick={() => fileInputRef.current?.click()}
                  disabled={loading}
                  className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-3 rounded-lg font-bold shadow-sm transition-colors"
                >
                  {loading ? 'Uploading...' : 'Browse Files'}
                </button>
              </div>

              <h3 className="text-lg font-bold text-center mb-4">Expected Format</h3>
              <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-gray-50 dark:bg-[#222]">
                 <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-gray-100 dark:bg-[#333] text-gray-600 dark:text-gray-300">
                    <tr>
                      <th className="p-2 border-r dark:border-[#444]">year</th>
                      <th className="p-2 border-r dark:border-[#444]">sem</th>
                      <th className="p-2 border-r dark:border-[#444]">category</th>
                      <th className="p-2 border-r dark:border-[#444]">specialization</th>
                      <th className="p-2 border-r dark:border-[#444]">code</th>
                      <th className="p-2 border-r dark:border-[#444]">name</th>
                      <th className="p-2 border-r dark:border-[#444]">units</th>
                      <th className="p-2 border-r dark:border-[#444]">lab_hours</th>
                      <th className="p-2 border-r dark:border-[#444]">lec_hours</th>
                      <th className="p-2">room_tag</th>
                    </tr>
                  </thead>
                  <tbody className="text-gray-500">
                    <tr>
                      <td className="p-2 border-r dark:border-[#444] border-t">1</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">1</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">Core</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">programming</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">CP101</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">Computer Programming 1</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">5</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">3</td>
                      <td className="p-2 border-r dark:border-[#444] border-t">2</td>
                      <td className="p-2 border-t">computer_lab</td>
                    </tr>
                  </tbody>
                 </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Course Modal */}
      {editingCourse && (
        <EditCourseModal 
          course={editingCourse}
          onClose={() => setEditingCourse(null)}
          onSave={handleSaveEdit}
          allPrograms={curricula.map(c => c.program_code)}
        />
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

      {/* Faculty Load Modal */}
      {showFacultyLoadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col min-h-[60vh] max-h-[90vh]">
            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                {facultyLoadModalTab === 'Load' ? 'Load a Faculty' : 'Upload Faculty File'}
              </h2>
              <button onClick={() => setShowFacultyLoadModal(false)} className="text-maroon-800 border border-maroon-800 px-6 py-1.5 rounded-lg font-bold hover:bg-red-50 transition-colors">Back</button>
            </div>
            
            <div className="flex flex-1 overflow-hidden">
              {/* Left Tabs */}
              <div className="w-48 border-r border-gray-100 dark:border-[#333] flex flex-col">
                <button 
                  onClick={() => setFacultyLoadModalTab('Load')}
                  className={`p-4 text-center font-bold transition-colors ${facultyLoadModalTab === 'Load' ? 'bg-red-50 text-maroon-800' : 'text-gray-600 hover:bg-gray-50'}`}
                >
                  Load
                </button>
                <button 
                  onClick={() => setFacultyLoadModalTab('Upload')}
                  className={`p-4 text-center font-bold transition-colors ${facultyLoadModalTab === 'Upload' ? 'bg-red-50 text-maroon-800' : 'text-gray-600 hover:bg-gray-50'}`}
                >
                  Upload
                </button>
              </div>

              {/* Main Content Area */}
              <div className="flex-1 flex flex-col relative overflow-hidden bg-white dark:bg-[#1a1a1a]">
                
                {/* LOAD TAB */}
                {facultyLoadModalTab === 'Load' && (
                  <div className="flex flex-col h-full">
                    <div className="p-6">
                      <p className="text-sm text-gray-600 dark:text-gray-400">Use save data to use it again this time. You can edit the employee status once uploaded.</p>
                      {facultyLoadModalView === 'grid' && <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">Click to open.</p>}
                    </div>

                    <div className="p-6 overflow-y-auto flex-1">
                      {facultyLoadModalView === 'grid' ? (
                        <div className="grid grid-cols-2 gap-4">
                          {[
                            { name: 'Full-Time', count: 22, sel: 22 },
                            { name: 'Part-Time', count: 22, sel: 2 },
                            { name: 'Part-Time', count: 22, sel: 1 },
                            { name: 'Part-Time', count: 22, sel: 1 },
                            { name: 'Adjunct', count: 22, sel: 2 },
                          ].map((cat, idx) => (
                            <div 
                              key={idx} 
                              onClick={() => setFacultyLoadModalView('list')}
                              className="border border-gray-300 dark:border-[#444] rounded-xl p-4 cursor-pointer hover:border-gray-400 transition-all flex justify-between items-center"
                            >
                              <div>
                                <div className="font-bold text-gray-900 dark:text-white mb-1">{cat.name}</div>
                                <div className="text-xs text-gray-500">{cat.count} Faculties</div>
                              </div>
                              <div className="flex items-center gap-2 text-sm text-gray-500">
                                {cat.sel} selected <ChevronRight className="w-4 h-4" />
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="flex flex-col h-full">
                          <label className="flex items-center gap-3 pb-4 border-b border-gray-200 dark:border-[#333] cursor-pointer">
                            <input type="checkbox" className="w-5 h-5 text-red-600 rounded border-gray-300 focus:ring-red-500" checked={true} readOnly />
                            <span className="font-bold text-red-600">Select all</span>
                          </label>
                          <div className="mt-4 space-y-4">
                            {[1,2,3].map((item) => (
                              <label key={item} className="flex items-start gap-4 cursor-pointer">
                                <input type="checkbox" className="w-5 h-5 mt-1 text-red-600 rounded border-gray-300 focus:ring-red-500" />
                                <div>
                                  <div className="font-bold text-gray-900 dark:text-white">Prof A. First Last Name</div>
                                  <div className="text-sm text-gray-500 mt-0.5">{['Software Engineering', 'Data Science', 'Cisco Networking'][item-1]}</div>
                                </div>
                              </label>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                    
                    {facultyLoadModalView === 'list' && (
                      <div className="p-6 border-t border-gray-100 dark:border-[#333]">
                        <button 
                          onClick={() => {
                            setFacultyLoadModalView('grid') // back to grid after 'Done' for placeholder functionality
                          }}
                          className="w-full bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold text-lg transition-colors"
                        >
                          Done
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* UPLOAD TAB */}
                {facultyLoadModalTab === 'Upload' && (
                  <div className="flex flex-col h-full p-6 overflow-y-auto">
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                      Strictly follow the file format and headers. Blank cells are acceptable for now, as these can be edited later. Here's the sample: <span className="font-bold cursor-pointer underline">SAMPLE</span>
                    </p>
                    
                    <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-12 flex flex-col items-center justify-center mb-8 mx-auto w-full max-w-lg">
                      <UploadCloud className="w-10 h-10 text-black dark:text-white mb-4" />
                      <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Click To Upload or Drag And Drop</h3>
                      <p className="text-sm text-gray-500 mb-6">Choose a file</p>
                      <button className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2.5 rounded-lg font-bold shadow-sm transition-colors">
                        Browse Files
                      </button>
                    </div>

                    <h3 className="text-md font-bold text-center mb-4">Expected Format</h3>
                    <div className="mx-auto w-full max-w-lg border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-gray-50 dark:bg-[#222]">
                       <table className="w-full text-left text-xs whitespace-nowrap">
                        <thead className="bg-gray-100 dark:bg-[#333] text-gray-600 dark:text-gray-300">
                          <tr>
                            <th className="p-2 border-r dark:border-[#444] border-b">A</th>
                            <th className="p-2 border-r dark:border-[#444] border-b">B</th>
                            <th className="p-2 border-r dark:border-[#444] border-b">C</th>
                            <th className="p-2 border-b">D</th>
                          </tr>
                          <tr>
                            <th className="p-2 border-r dark:border-[#444]">name</th>
                            <th className="p-2 border-r dark:border-[#444]">status</th>
                            <th className="p-2 border-r dark:border-[#444]">specialization</th>
                            <th className="p-2">units</th>
                          </tr>
                        </thead>
                        <tbody className="text-gray-500">
                          <tr>
                            <td className="p-2 border-r dark:border-[#444] border-t">Maria Santos</td>
                            <td className="p-2 border-r dark:border-[#444] border-t">Full-time</td>
                            <td className="p-2 border-r dark:border-[#444] border-t">Cisco</td>
                            <td className="p-2 border-t text-right">24</td>
                          </tr>
                        </tbody>
                       </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Room Load Modal */}
      {showRoomLoadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col min-h-[60vh] max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">
                Load a Room
              </h2>
              <button onClick={() => setShowRoomLoadModal(false)} className="text-maroon-800 border border-maroon-800 px-6 py-1.5 rounded-lg font-bold hover:bg-red-50 transition-colors">Back</button>
            </div>
            
            <div className="flex flex-1 overflow-hidden">
              <div className="w-48 border-r border-gray-100 dark:border-[#333] flex flex-col">
                <button 
                  onClick={() => setRoomLoadModalTab('Load')}
                  className={`p-4 text-center font-bold transition-colors ${roomLoadModalTab === 'Load' ? 'bg-red-50 text-maroon-800' : 'text-gray-600 hover:bg-gray-50'}`}
                >
                  Load
                </button>
                <button 
                  onClick={() => setRoomLoadModalTab('Upload')}
                  className={`p-4 text-center font-bold transition-colors ${roomLoadModalTab === 'Upload' ? 'bg-red-50 text-maroon-800' : 'text-gray-600 hover:bg-gray-50'}`}
                >
                  Upload
                </button>
              </div>

              <div className="flex-1 flex flex-col relative overflow-hidden bg-white dark:bg-[#1a1a1a]">
                
                {roomLoadModalTab === 'Load' && (
                  <div className="flex flex-col h-full">
                    {roomLoadModalView === 'grid' ? (
                      <>
                        <div className="p-6">
                          <p className="text-sm text-gray-600 dark:text-gray-400">Use save data to use it again this time. You can edit the employee status once uploaded.</p>
                          <p className="text-sm text-gray-600 dark:text-gray-400 mt-2">Click to open.</p>
                        </div>
                        <div className="p-6 overflow-y-auto flex-1">
                          <div 
                            onClick={() => setRoomLoadModalView('list')}
                            className="border border-gray-300 dark:border-[#444] rounded-xl p-4 cursor-pointer hover:border-gray-400 transition-all flex justify-between items-center max-w-sm"
                          >
                            <div>
                              <div className="font-bold text-gray-900 dark:text-white mb-1">CCMS Bldg.</div>
                              <div className="text-xs text-gray-500">10 Rooms</div>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-gray-500">
                              10 selected <ChevronRight className="w-4 h-4" />
                            </div>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="p-6">
                          <button onClick={() => setRoomLoadModalView('grid')} className="text-maroon-800 font-bold mb-2 flex items-center gap-1"><ChevronRight className="w-4 h-4 rotate-180" /> Back</button>
                          <p className="text-sm text-gray-600 dark:text-gray-400">Use save data to use it again this time. Check a room you want to include in the schedule</p>
                        </div>
                        <div className="p-6 overflow-y-auto flex-1 border-t border-gray-100 dark:border-[#333]">
                          <div className="flex flex-col h-full">
                            <label className="flex items-center gap-3 pb-4 border-b border-gray-200 dark:border-[#333] cursor-pointer">
                              <input type="checkbox" className="w-5 h-5 text-red-600 rounded border-gray-300 focus:ring-red-500" checked={true} readOnly />
                              <span className="font-bold text-red-600">Select all</span>
                            </label>
                            <div className="mt-4 space-y-4">
                              {[
                                "CL01 - DIGITAL ANIMATION & GAME DEVELOPMENT LAB",
                                "CL02 - GRAPHICS & MULTIMEDIA LAB",
                                "CL03 - WEB MOBILE APP SOFTWARE DEVELOPMENT & DATA SCIENCE LAB",
                              ].map((item, idx) => (
                                <label key={idx} className="flex items-start gap-4 cursor-pointer">
                                  <input type="checkbox" className="w-5 h-5 mt-1 text-red-600 rounded border-gray-300 focus:ring-red-500" />
                                  <div>
                                    <div className="font-bold text-gray-900 dark:text-white">{item}</div>
                                    <div className="text-sm text-gray-500 mt-0.5">Active • 40 capacity</div>
                                  </div>
                                </label>
                              ))}
                            </div>
                          </div>
                        </div>
                        <div className="p-6 border-t border-gray-100 dark:border-[#333]">
                          <button 
                            onClick={() => {
                              setRoomLoadModalView('grid')
                            }}
                            className="w-full bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold text-lg transition-colors"
                          >
                            Done
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {roomLoadModalTab === 'Upload' && (
                  <div className="flex flex-col h-full p-6 overflow-y-auto">
                    <p className="text-sm text-gray-600 dark:text-gray-400 mb-6">
                      Strictly follow the file format and headers. Blank cells are acceptable for now, as these can be edited later. Here's the sample: <span className="font-bold cursor-pointer underline">SAMPLE</span>
                    </p>
                    
                    <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-12 flex flex-col items-center justify-center mb-8 mx-auto w-full max-w-lg">
                      <UploadCloud className="w-10 h-10 text-black dark:text-white mb-4" />
                      <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">Click To Upload or Drag And Drop</h3>
                      <p className="text-sm text-gray-500 mb-6">Choose a file</p>
                      <button className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2.5 rounded-lg font-bold shadow-sm transition-colors">
                        Browse Files
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Room Modal */}
      {showAddRoomModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add Room</h2>
              <div className="flex gap-3">
                <button 
                  onClick={() => setShowAddRoomModal(false)}
                  className="px-5 py-2 border border-gray-300 dark:border-gray-600 rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222] transition-colors"
                >
                  Cancel
                </button>
                <button 
                  onClick={() => setShowAddRoomModal(false)}
                  className="px-5 py-2 bg-maroon-800 hover:bg-maroon-900 text-white rounded-lg font-bold shadow-sm transition-colors"
                >
                  Save
                </button>
              </div>
            </div>
            <div className="p-8 space-y-6">
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Category</label>
                <select className="w-full p-3 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 outline-none transition-all dark:text-white">
                  <option>Laboratory</option>
                  <option>Lecture</option>
                </select>
              </div>
              <div className="flex gap-4">
                <div className="flex-[2]">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">ID/Name</label>
                  <input type="text" placeholder="Programming 1" className="w-full p-3 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 outline-none transition-all dark:text-white" />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Capacity</label>
                  <input type="number" placeholder="3" className="w-full p-3 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 outline-none transition-all dark:text-white" />
                </div>
                <div className="flex-1">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Status</label>
                  <select className="w-full p-3 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 outline-none transition-all dark:text-white">
                    <option>Active</option>
                    <option>Inactive</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Room Tags</label>
                <div className="w-full p-3 bg-white dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="bg-maroon-800 text-white px-3 py-1 rounded-full text-xs font-bold flex items-center gap-2">
                      comp_lab <span className="cursor-pointer hover:text-red-300">X</span>
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-gray-400 rotate-90" />
                </div>
              </div>
              
              <div className="pt-4">
                <button className="text-gray-500 text-sm font-medium hover:text-gray-700">Advance</button>
              </div>
            </div>
          </div>
        </div>
      )}




    </div>
  )
}
