import { useState, useEffect, useRef } from "react";
import API from "../../api";
import { Download, Pencil, Trash2, ChevronDown, Search, X, Upload, Plus } from "lucide-react";
import { exportToCsv } from "../../utils/exportCsv";
import { getErrorMessage } from "../../utils/errorMessage";
import Toast from "../shared/Toast";
import ConfirmDialog from "../shared/ConfirmDialog";

export default function CoursesTab({ dept }) {
  const [courses, setCourses] = useState([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState(null)
  const [confirmState, setConfirmState] = useState(null)

  // Real specialization/room tag values already used across this
  // department's own curriculum, so the Add/Edit forms can suggest a real,
  // consistent value instead of the secretary having to remember or
  // re-type one exactly.
  const specSuggestions = [...new Set(courses.flatMap(c => c.spec || []))].sort()
  const roomTagSuggestions = [...new Set(courses.flatMap(c => c.tags || []))].sort()

  // specializations/room_tags come back as an array from Excel-uploaded
  // subjects, but as a plain comma-separated string from manually-added
  // ones (the manual-add form stores them as a raw string). Rendering an
  // array directly in JSX concatenates its items with no separator at all
  // (e.g. ["python","programming"] shows as "pythonprogramming") — this
  // normalizes either shape into a readable, comma-joined string.
  const tagsToText = (val) => {
    if (Array.isArray(val)) return val.length ? val.join(', ') : '—'
    if (typeof val === 'string') return val.trim() ? val : '—'
    return '—'
  }

  // Shared chip-tag helpers for the Specialization/Room Tags fields in both
  // the Add and Edit forms below — each stores its value as a comma-joined
  // string, rendered as removable chips, same pattern as EditCourseModal.
  const addTag = (value, setValue, field, tag) => {
    const current = value[field] ? value[field].split(',').map(s => s.trim()) : []
    if (tag && !current.includes(tag)) setValue({ ...value, [field]: [...current, tag].join(', ') })
  }
  const removeTag = (value, setValue, field, tag) => {
    const current = value[field] ? value[field].split(',').map(s => s.trim()) : []
    setValue({ ...value, [field]: current.filter(t => t !== tag).join(', ') })
  }
  const renderTagChips = (value, setValue, field) => {
    const current = value[field] ? value[field].split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(tag => (
      <span key={tag} className="inline-flex items-center gap-1 bg-maroon-800 text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {tag}
        <button type="button" onClick={() => removeTag(value, setValue, field, tag)}><X className="w-3 h-3" /></button>
      </span>
    ))
  }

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
  const [showEditModal, setShowEditModal] = useState(false)
  const [editingSubject, setEditingSubject] = useState(null)
  const [editFormData, setEditFormData] = useState(null)
  // Collapsed by default, same as the Schedule tab's curriculum editor --
  // scheduling exclusion is rarely toggled, so it's tucked behind this
  // instead of always taking up space.
  const [showEditAdvance, setShowEditAdvance] = useState(false)
  const [showAddAdvance, setShowAddAdvance] = useState(false)

  // The scheduler only ever sorts by these three exact values
  // (core/cnp_scheduler.py's PRIORITY_MAP: major/ge/elective) -- any other
  // typed-in category silently falls through to "unranked" at schedule
  // time with zero warning, so Edit offers only these instead of a free
  // text box a secretary could mistype.
  const CATEGORY_OPTIONS = ['Major', 'GE', 'Elective']

  // File upload
  const fileInputRef = useRef(null)
  
  // Form Data
  const [formData, setFormData] = useState({
    code: '', name: '', units: '', additional_units: '', subject_type: 'Lecture',
    specializations: '', room_tags: '', priority: '', program: '', year: '', sem: '',
    requires_scheduling: true
  })

  // Dropdown options
  const programs = [...new Set(courses.map(c => c.program))]
  
  const getYearLabel = (y) => {
    if (y === 1) return '1st year';
    if (y === 2) return '2nd year';
    if (y === 3) return '3rd year';
    return `${y}th year`;
  }
  
  const getSemLabel = (s) => {
    if (s === 1) return '1st Semester';
    if (s === 2) return '2nd Semester';
    if (s === 3) return 'Summer';
    return `${s}th Semester`;
  }

  // Sync available years and semesters with the selected program
  const availableCourses = selectedProgram 
    ? courses.filter(c => c.program === selectedProgram)
    : courses;

  const years = [...new Set(availableCourses.map(c => c.year))].filter(Boolean).sort().map(getYearLabel);
  const semesters = [...new Set(availableCourses.map(c => c.sem))].filter(Boolean).sort().map(getSemLabel);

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
      setShowAddAdvance(false)
      setFormData({
        code: '', name: '', units: '', additional_units: '', subject_type: 'Lecture',
        specializations: '', room_tags: '', priority: '', program: '', year: '', sem: '',
        requires_scheduling: true
      })
      fetchCourses()
      setToast({ type: 'success', message: `Subject "${formData.code}" added.` })
    } catch (err) {
      console.error("Failed to add subject:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to add subject.') })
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
      setToast({ type: 'success', message: 'Subjects uploaded.' })
    } catch (err) {
      console.error("Failed to upload excel:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to upload Excel file.') })
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDeleteAll = () => {
    setConfirmState({
      title: `Delete ALL subjects for ${dept}?`,
      message: 'This cannot be undone.',
      requireText: dept,
      confirmLabel: 'Delete All',
      onConfirm: async (typed) => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/subjects`, { data: { confirm: typed } })
          fetchCourses()
          setToast({ type: 'success', message: 'All subjects deleted.' })
        } catch (err) {
          console.error("Failed to delete subjects:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete subjects.') })
        }
      }
    })
  }

  // Matches whatever category is already on file to one of the dropdown's
  // exact options, case-insensitively, so opening Edit shows the subject's
  // real category pre-selected instead of defaulting to "-Select-" just
  // because the stored casing ("major" vs "Major") doesn't match exactly.
  const detectCategory = (cat) => {
    const found = CATEGORY_OPTIONS.find(opt => opt.toLowerCase() === (cat || '').trim().toLowerCase())
    return found || ''
  }

  const openEditModal = (subject) => {
    setEditingSubject(subject)
    setShowEditAdvance(false)
    setEditFormData({
      name: subject.name || '',
      units: subject.units ?? '',
      additional_units: subject.additional_units ?? '',
      subject_type: subject.subject_type === 'Laboratory' ? 'Laboratory' : 'Lecture',
      specializations: tagsToText(subject.spec) === '—' ? '' : tagsToText(subject.spec),
      room_tags: tagsToText(subject.tags) === '—' ? '' : tagsToText(subject.tags),
      priority: detectCategory(subject.cat),
      year: subject.year || '',
      sem: subject.sem || '',
      requires_scheduling: subject.requires_scheduling !== false
    })
    setShowEditModal(true)
  }

  const handleEditSubject = async (e) => {
    e.preventDefault()
    try {
      const res = await API.put(`/dept/${dept}/subjects/${editingSubject.program}/${editingSubject.code}`, editFormData)
      setShowEditModal(false)
      setEditingSubject(null)
      setEditFormData(null)
      fetchCourses()
      // The same subject code often appears in more than one of this
      // department's curricula (shared GEs, cross-listed courses) -- the
      // backend keeps every copy's shared fields in sync, so say so when
      // that actually happened instead of looking like only one changed.
      const others = res.data?.also_updated_in || []
      setToast({
        type: 'success',
        message: others.length
          ? `Subject updated — also synced to ${others.join(', ')}.`
          : 'Subject updated.'
      })
    } catch (err) {
      console.error("Failed to update subject:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to update subject.') })
    }
  }

  const handleDeleteSubject = (subject) => {
    setConfirmState({
      title: `Delete subject "${subject.code}"?`,
      message: `From ${subject.program}. This cannot be undone.`,
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/subjects/${subject.program}/${subject.code}`)
          fetchCourses()
          setToast({ type: 'success', message: `Subject "${subject.code}" deleted.` })
        } catch (err) {
          console.error("Failed to delete subject:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete subject.') })
        }
      }
    })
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

  const handleExport = () => {
    exportToCsv(`${dept}_courses.csv`, [
      { key: 'program', label: 'Program' },
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Name' },
      { key: 'units', label: 'Units' },
      { key: 'additional_units', label: "ADD'L" },
      { key: 'lab', label: 'Lab Hours' },
      { key: 'lec', label: 'Lec Hours' },
      { key: 'year', label: 'Year' },
      { key: 'sem', label: 'Semester' },
      { key: 'spec', label: 'Specialization' },
      { key: 'tags', label: 'Room Tags' },
      { key: 'cat', label: 'Category' },
    ], filteredCourses)
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Department Courses</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your courses here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-4 md:mt-0">
          <button onClick={handleExport} className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-800 dark:text-red-400 border border-red-800 dark:border-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition shadow-sm">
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
                <th className="px-6 py-4 font-semibold tracking-wider" title="Additional units">ADD'L</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Lab Hours</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Lec Hours</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Year</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Semester</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Specialization</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Room Tags</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Category</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Scheduling</th>
                <th className="px-6 py-4 font-semibold tracking-wider text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {loading ? (
                <tr>
                  <td colSpan="13" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    Loading courses...
                  </td>
                </tr>
              ) : filteredCourses.length === 0 ? (
                <tr>
                  <td colSpan="13" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 bg-gray-50/50 dark:bg-[#1a1a1a]">
                    No data found
                  </td>
                </tr>
              ) : (
                currentTableData.map((d, i) => (
                  <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                    <td className="px-6 py-4 font-medium text-gray-800 dark:text-gray-200">{d.code}</td>
                    <td className="px-6 py-4 text-gray-800 dark:text-gray-200">{d.name}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.units}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.additional_units || ''}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.lab}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.lec}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.year > 0 ? getYearLabel(d.year) : ''}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.sem > 0 ? getSemLabel(d.sem) : ''}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{tagsToText(d.spec)}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{tagsToText(d.tags)}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.cat}</td>
                    <td className="px-6 py-4">
                      {d.requires_scheduling === false ? (
                        <span className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400">
                          Not scheduled
                        </span>
                      ) : (
                        <span className="text-gray-400 dark:text-gray-500 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 flex justify-center gap-3">
                      <button onClick={() => openEditModal(d)} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDeleteSubject(d)} className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition">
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

      {/* Add Subject Modal — mirrors the Edit Subject modal's chrome below
          it (Cancel/Save in the header, same Category/Code-Name-Units/
          Specialization-Room Tag/Advance layout), plus a Curriculum field
          up top since Add -- unlike Edit -- doesn't already have a program
          in context. */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">

            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add Subject</h2>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { setShowAddModal(false); setShowAddAdvance(false) }}
                  className="px-6 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]"
                >
                  Cancel
                </button>
                <button onClick={handleAddSubject} className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold">
                  Save
                </button>
              </div>
            </div>

            {/* Body */}
            <form onSubmit={handleAddSubject} className="p-6 overflow-y-auto space-y-6">

              {/* Curriculum — which program this subject is being added to.
                  Free-typing a program that doesn't exist yet is allowed on
                  purpose (add_subject_manual creates it), with suggestions
                  from real existing programs so the common case (adding to
                  an already-uploaded curriculum) doesn't need exact retyping. */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Curriculum</label>
                <input
                  required type="text" list="add-subject-program-suggestions"
                  value={formData.program} onChange={e => setFormData({ ...formData, program: e.target.value })}
                  placeholder="e.g. BSCS-STSE"
                  className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
                />
                <datalist id="add-subject-program-suggestions">
                  {programs.map(p => <option key={p} value={p} />)}
                </datalist>
              </div>

              {/* Category */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Category</label>
                <div className="relative w-full">
                  <select
                    value={formData.priority}
                    onChange={e => setFormData({ ...formData, priority: e.target.value })}
                    className="w-full appearance-none px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold"
                  >
                    <option value="">-Select-</option>
                    {CATEGORY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                </div>
              </div>

              {/* Code & Name & Units */}
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Code</label>
                  <input required type="text" value={formData.code} onChange={e => setFormData({ ...formData, code: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold" placeholder="e.g. CS101" />
                </div>
                <div className="col-span-5">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Course Name</label>
                  <input required type="text" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold" placeholder="e.g. Introduction to Programming" />
                </div>
                <div className="col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Units</label>
                  <input required type="number" min="0" value={formData.units} onChange={e => setFormData({ ...formData, units: e.target.value })} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
                </div>
                <div className="col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="Additional units">ADD'L</label>
                  <input type="number" min="0" value={formData.additional_units} onChange={e => setFormData({ ...formData, additional_units: e.target.value })} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
                </div>
                <div className="col-span-3">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="Laboratory subjects can only be placed in rooms tagged as a lab room.">Subject Type</label>
                  <select
                    value={formData.subject_type}
                    onChange={e => setFormData({ ...formData, subject_type: e.target.value })}
                    className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-bold"
                  >
                    <option value="Lecture">Lecture</option>
                    <option value="Laboratory">Laboratory</option>
                  </select>
                </div>
              </div>

              {/* Year & Semester */}
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Year</label>
                  <input required type="number" min="1" max="5" value={formData.year} onChange={e => setFormData({ ...formData, year: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" placeholder="e.g. 1" />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Semester</label>
                  <input required type="number" min="1" max="3" value={formData.sem} onChange={e => setFormData({ ...formData, sem: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" placeholder="e.g. 1" />
                </div>
              </div>

              {/* Specialization & Room Tag */}
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Specialization</label>
                  <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
                    {renderTagChips(formData, setFormData, 'specializations')}
                    <input type="text" list="add-subject-spec-suggestions" placeholder="Add..." className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold dark:text-white" onKeyDown={e => {
                      if (e.key === 'Enter') { e.preventDefault(); addTag(formData, setFormData, 'specializations', e.target.value.trim()); e.target.value = '' }
                    }} />
                    <datalist id="add-subject-spec-suggestions">
                      {specSuggestions.map(s => <option key={s} value={s} />)}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Room Tag</label>
                  <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
                    {renderTagChips(formData, setFormData, 'room_tags')}
                    <input type="text" list="add-subject-roomtag-suggestions" placeholder="Add..." className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold dark:text-white" onKeyDown={e => {
                      if (e.key === 'Enter') { e.preventDefault(); addTag(formData, setFormData, 'room_tags', e.target.value.trim()); e.target.value = '' }
                    }} />
                    <datalist id="add-subject-roomtag-suggestions">
                      {roomTagSuggestions.map(t => <option key={t} value={t} />)}
                    </datalist>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-[#333] pt-4">
                <button
                  type="button"
                  onClick={() => setShowAddAdvance(!showAddAdvance)}
                  className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 text-sm font-semibold hover:text-gray-700 dark:hover:text-gray-200 transition"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${showAddAdvance ? 'rotate-180' : ''}`} />
                  Advance
                </button>
              </div>

              {/* Advance */}
              {showAddAdvance && (
                <div className="animate-in fade-in duration-150">
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      id="requires_scheduling"
                      checked={!formData.requires_scheduling}
                      onChange={e => setFormData({ ...formData, requires_scheduling: !e.target.checked })}
                      className="mt-1 w-4 h-4 accent-red-700"
                    />
                    <label htmlFor="requires_scheduling" className="text-sm text-gray-700 dark:text-gray-300">
                      No room/faculty scheduling needed
                      <span className="block text-xs text-gray-500 dark:text-gray-400">e.g. OJT, internship, practicum — the scheduler will skip this subject entirely</span>
                    </label>
                  </div>
                </div>
              )}

            </form>
          </div>
        </div>
      )}

      {/* Edit Subject Modal — mirrors the Schedule tab's curriculum editor
          (EditCourseModal.jsx): Cancel/Save in the header, a Category
          select up top, a 12-col Code/Name/Units row, then Specialization
          and Room Tag chip editors side by side, with rarely-needed
          settings tucked behind an "Advance" toggle. */}
      {showEditModal && editFormData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">

            {/* Header */}
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Edit Subject — {editingSubject?.code}</h2>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { setShowEditModal(false); setEditingSubject(null); setEditFormData(null) }}
                  className="px-6 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]"
                >
                  Cancel
                </button>
                <button onClick={handleEditSubject} className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold">
                  Save
                </button>
              </div>
            </div>

            {/* Body */}
            <form onSubmit={handleEditSubject} className="p-6 overflow-y-auto space-y-6">

              {/* Category — auto-detected from the subject's existing
                  priority value (case-insensitive match against the
                  scheduler's real Major/GE/Elective buckets) so this opens
                  already showing what the subject actually is, instead of
                  a blank "-Select-" the secretary has to re-figure out. */}
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Category</label>
                <div className="relative w-full">
                  <select
                    value={editFormData.priority}
                    onChange={e => setEditFormData({ ...editFormData, priority: e.target.value })}
                    className="w-full appearance-none px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold"
                  >
                    <option value="">-Select-</option>
                    {CATEGORY_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                  </select>
                  <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                </div>
              </div>

              {/* Code & Name & Units */}
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="The subject code is fixed — delete and re-add the subject to change it.">Code</label>
                  <input type="text" disabled value={editingSubject?.code || ''} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-gray-100 dark:bg-[#222] text-gray-500 dark:text-gray-400 font-semibold cursor-not-allowed" />
                </div>
                <div className="col-span-5">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Course Name</label>
                  <input required type="text" value={editFormData.name} onChange={e => setEditFormData({ ...editFormData, name: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold" />
                </div>
                <div className="col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Units</label>
                  <input required type="number" min="0" value={editFormData.units} onChange={e => setEditFormData({ ...editFormData, units: e.target.value })} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
                </div>
                <div className="col-span-1">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="Additional units">ADD'L</label>
                  <input type="number" min="0" value={editFormData.additional_units} onChange={e => setEditFormData({ ...editFormData, additional_units: e.target.value })} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
                </div>
                <div className="col-span-3">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="Laboratory subjects can only be placed in rooms tagged as a lab room.">Subject Type</label>
                  <select
                    value={editFormData.subject_type}
                    onChange={e => setEditFormData({ ...editFormData, subject_type: e.target.value })}
                    className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-bold"
                  >
                    <option value="Lecture">Lecture</option>
                    <option value="Laboratory">Laboratory</option>
                  </select>
                </div>
              </div>

              {/* Year & Semester — this subject's actual curriculum bucket.
                  The Schedule-tab version of this modal doesn't expose
                  these (a subject there is already nested under one fixed
                  year/sem step); here in Records a subject can move
                  between buckets, so it has to stay editable. */}
              <div className="grid grid-cols-12 gap-4">
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Year</label>
                  <input type="number" min="1" max="5" value={editFormData.year} onChange={e => setEditFormData({ ...editFormData, year: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
                </div>
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Semester</label>
                  <input type="number" min="1" max="3" value={editFormData.sem} onChange={e => setEditFormData({ ...editFormData, sem: e.target.value })} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
                </div>
              </div>

              {/* Specialization & Room Tag */}
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Specialization</label>
                  <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
                    {renderTagChips(editFormData, setEditFormData, 'specializations')}
                    <input type="text" list="edit-subject-spec-suggestions" placeholder="Add..." className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold dark:text-white" onKeyDown={e => {
                      if (e.key === 'Enter') { e.preventDefault(); addTag(editFormData, setEditFormData, 'specializations', e.target.value.trim()); e.target.value = '' }
                    }} />
                    <datalist id="edit-subject-spec-suggestions">
                      {specSuggestions.map(s => <option key={s} value={s} />)}
                    </datalist>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Room Tag</label>
                  <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
                    {renderTagChips(editFormData, setEditFormData, 'room_tags')}
                    <input type="text" list="edit-subject-roomtag-suggestions" placeholder="Add..." className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold dark:text-white" onKeyDown={e => {
                      if (e.key === 'Enter') { e.preventDefault(); addTag(editFormData, setEditFormData, 'room_tags', e.target.value.trim()); e.target.value = '' }
                    }} />
                    <datalist id="edit-subject-roomtag-suggestions">
                      {roomTagSuggestions.map(t => <option key={t} value={t} />)}
                    </datalist>
                  </div>
                </div>
              </div>

              <div className="border-t border-gray-200 dark:border-[#333] pt-4">
                <button
                  type="button"
                  onClick={() => setShowEditAdvance(!showEditAdvance)}
                  className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 text-sm font-semibold hover:text-gray-700 dark:hover:text-gray-200 transition"
                >
                  <ChevronDown className={`w-4 h-4 transition-transform ${showEditAdvance ? 'rotate-180' : ''}`} />
                  Advance
                </button>
              </div>

              {/* Advance */}
              {showEditAdvance && (
                <div className="animate-in fade-in duration-150">
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      id="edit_requires_scheduling"
                      checked={!editFormData.requires_scheduling}
                      onChange={e => setEditFormData({ ...editFormData, requires_scheduling: !e.target.checked })}
                      className="mt-1 w-4 h-4 accent-red-700"
                    />
                    <label htmlFor="edit_requires_scheduling" className="text-sm text-gray-700 dark:text-gray-300">
                      No room/faculty scheduling needed
                      <span className="block text-xs text-gray-500 dark:text-gray-400">e.g. OJT, internship, practicum — the scheduler will skip this subject entirely</span>
                    </label>
                  </div>
                </div>
              )}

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