import React, { useState, useEffect, useRef } from 'react'
import { BookOpen, FolderOpen, Blocks, Users, Building, CheckCircle, ChevronRight, UploadCloud, X, Trash2, Edit2 } from 'lucide-react'
import API from '../api'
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
          
          {/* Next Button Positioned at bottom right if step > 0 or data confirmed */}
          {currentStep > 0 && (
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

    </div>
  )
}
