import React, { useState, useEffect, useRef } from 'react'
import {
  BookOpen, FolderOpen, Blocks, Users, Building, CheckCircle, ChevronRight,
  UploadCloud, X, Trash2, Edit2, Edit3, Plus, Layers, AlertTriangle, RefreshCw, Clock
} from 'lucide-react'
import API from '../../api'
import EditCourseModal from './EditCourseModal'
import EditFacultyModal from './EditFacultyModal'
import EditRoomModal from './EditRoomModal'
import { getErrorMessage } from '../../utils/errorMessage'
import Toast from '../shared/Toast'
import ConfirmDialog from '../shared/ConfirmDialog'

// Setup order: Subjects (Curriculum) -> Blocks -> Rooms -> Faculty -> Review.
// Faculty is deliberately second-to-last, right before Mark as Ready — the
// scheduling algorithm itself (CNP) is unaffected by this; it just reads
// whatever's on file once a run starts, regardless of input order.
const STEPS = [
  { id: 0, label: 'Curriculum', icon: BookOpen },
  { id: 1, label: 'Blocks', icon: Blocks },
  { id: 2, label: 'Rooms', icon: Building },
  { id: 3, label: 'Faculty', icon: Users },
  { id: 4, label: 'Review', icon: CheckCircle },
]

export default function SchedulerFlow({ dept }) {
  const [currentStep, setCurrentStep] = useState(0)
  const [toast, setToast] = useState(null)
  const [confirmState, setConfirmState] = useState(null)

  // --- Ready / waiting-for-admin state ---
  // Once marked Ready, the secretary sees a dedicated waiting screen
  // instead of the editable wizard, so it's obvious the schedule is now
  // out of their hands until they explicitly choose to go back in.
  const [isReady, setIsReady] = useState(false)

  const fetchReadyStatus = async () => {
    try {
      const res = await API.get(`/dept/${dept}/status`)
      setIsReady(!!res.data?.ready)
    } catch (err) { console.error(err) }
  }
  useEffect(() => { fetchReadyStatus() }, [dept])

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
  const [uploadingRooms, setUploadingRooms] = useState(false)
  const fileInputRef = useRef(null)

  // --- Blocks Step ---
  const [selectedBlockCurriculum, setSelectedBlockCurriculum] = useState(null)
  const [selectedBlockYear, setSelectedBlockYear] = useState(1)
  const [blocksData, setBlocksData] = useState({}) // { [program_code]: { [year]: [ { code, students } ] } }

  // --- Faculty Step ---
  const [faculty, setFaculty] = useState([])
  const [facultyLoading, setFacultyLoading] = useState(false)
  const [selectedFacultyType, setSelectedFacultyType] = useState('All')
  const [showFacultyUpload, setShowFacultyUpload] = useState(false)
  const facultyFileRef = useRef(null)
  const [facultyPage, setFacultyPage] = useState(1)
  const facultyRowsPerPage = 8
  const [editingFaculty, setEditingFaculty] = useState(null)
  const [showAddFaculty, setShowAddFaculty] = useState(false)

  // --- Rooms Step ---
  const [rooms, setRooms] = useState([])
  const [roomsLoading, setRoomsLoading] = useState(false)
  const [showRoomsUpload, setShowRoomsUpload] = useState(false)
  const roomsFileRef = useRef(null)
  const [roomPage, setRoomPage] = useState(1)
  const roomRowsPerPage = 8
  const [editingRoom, setEditingRoom] = useState(null)
  const [showAddRoom, setShowAddRoom] = useState(false)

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

  const handleSaveFacultyEdit = async (updated) => {
    try {
      await API.put(`/dept/${dept}/faculty/${editingFaculty.faculty_code}`, updated)
      setEditingFaculty(null)
      fetchFaculty()
      setToast({ type: 'success', message: 'Faculty updated.' })
    } catch (err) {
      console.error(err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to save faculty changes.') })
    }
  }

  const handleDeleteFaculty = (f) => {
    setConfirmState({
      title: `Delete faculty "${f.name}"?`,
      message: 'This cannot be undone.',
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/faculty/${f.faculty_code}`)
          fetchFaculty()
          setToast({ type: 'success', message: `Faculty "${f.name}" deleted.` })
        } catch (err) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete faculty') })
        }
      }
    })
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
    if (currentStep === 1) fetchBlocks()
    if (currentStep === 2) fetchRooms()
    if (currentStep === 3) fetchFaculty()
  }, [currentStep, semFilter])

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

  // ----------------------
  // CURRICULUM HANDLERS
  // ----------------------
  const handleDeleteCourse = (course) => {
    setConfirmState({
      title: `Delete subject "${course.code}"?`,
      message: 'This cannot be undone.',
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/subjects/${course._sourceProgram}/${course.code}`)
          await fetchCurricula()
          setToast({ type: 'success', message: `Subject "${course.code}" deleted.` })
        } catch (err) {
          console.error(err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete subject.') })
        }
      }
    })
  }

  const handleSaveEdit = async (updated) => {
    try {
      const res = await API.put(`/dept/${dept}/subjects/${editingCourse._sourceProgram}/${editingCourse.code}`, {
        name: updated.name,
        units: Number(updated.units) || 0,
        additional_units: Number(updated.additional_units) || 0,
        subject_type: updated.subject_type === 'Laboratory' ? 'Laboratory' : 'Lecture',
        // The modal's fields are named singular (specialization/room_tag) and
        // store a plain comma-joined string -- the backend's request model
        // already accepts specializations/room_tags as a plain string too
        // (manually-edited subjects have always stored it that way; only
        // Excel-uploaded ones store a real array -- see tagsToText() above),
        // so no array conversion is needed, just the plural field names.
        specializations: updated.specialization || '',
        room_tags: updated.room_tag || '',
        // Not exposed in this modal -- keep whatever the subject already had.
        priority: editingCourse.priority || '',
        year: editingCourse.year || 0,
        sem: editingCourse.sem || 0,
        requires_scheduling: editingCourse.requires_scheduling !== false,
      })
      await fetchCurricula()
      setEditingCourse(null)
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
      console.error(err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to save subject changes.') })
    }
  }

  const handleCurriculumUpload = async (e) => {
    const file = e.target.files[0]
    if (!file) return
    setUploading(true)
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await API.post(`/dept/${dept}/upload/subjects`, form)
      await fetchCurricula()
      // Show what was just uploaded right away instead of making the
      // secretary open the separate Load modal and re-select it.
      const uploadedCodes = (res.data?.programs || []).map(p => String(p).toUpperCase())
      setActiveCurriculaCodes(prev => [...new Set([...prev, ...uploadedCodes])])
      setModalSelectedCodes(prev => [...new Set([...prev, ...uploadedCodes])])
      setShowUploadModal(false)
      setToast({ type: 'success', message: 'Curriculum uploaded.' })
    } catch (err) { setToast({ type: 'error', message: getErrorMessage(err, 'Failed to upload file') }) }
    finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleDeleteCurriculum = (programCode) => {
    if (!programCode) return
    setConfirmState({
      title: `Delete curriculum "${programCode}"?`,
      message: 'And all its subjects. This cannot be undone.',
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/programs/${programCode}`)
          setCurricula(prev => prev.filter(c => c.program_code !== programCode))
          setActiveCurriculaCodes(prev => prev.filter(code => code !== programCode))
          setModalSelectedCodes(prev => prev.filter(code => code !== programCode))
          setToast({ type: 'success', message: `Curriculum "${programCode}" deleted.` })
        } catch (err) {
          console.error(err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete curriculum.') })
        }
      }
    })
  }

  // Only show a year-level button for a year this curriculum actually has
  // subjects in -- most programs stop at 4th year, so a 5th-year button
  // would otherwise always show up empty.
  const availableYears = [1, 2, 3, 4, 5].filter(y =>
    courses.some(c => c._sourceProgram === selectedCurriculumCode && c.year === y)
  )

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
      setToast({ type: 'success', message: 'Faculty uploaded.' })
    } catch (err) { setToast({ type: 'error', message: getErrorMessage(err, 'Failed to upload faculty') }) }
    if (facultyFileRef.current) facultyFileRef.current.value = ''
  }

  const handleCreateFaculty = async (payload) => {
    try {
      await API.post(`/dept/${dept}/faculty`, payload)
      setShowAddFaculty(false)
      fetchFaculty()
      setToast({ type: 'success', message: `Faculty "${payload?.name || ''}" added.` })
    } catch (err) {
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to add faculty') })
    }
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
    setUploadingRooms(true)
    const form = new FormData()
    form.append('file', file)
    try {
      await API.post(`/dept/${dept}/upload/rooms`, form)
      setShowRoomsUpload(false)
      fetchRooms()
      setToast({ type: 'success', message: 'Rooms uploaded.' })
    } catch (err) { setToast({ type: 'error', message: getErrorMessage(err, 'Failed to upload rooms') }) }
    finally { setUploadingRooms(false) }
    if (roomsFileRef.current) roomsFileRef.current.value = ''
  }

  const handleCreateRoom = async (payload) => {
    try {
      await API.post(`/dept/${dept}/rooms`, payload)
      setShowAddRoom(false)
      fetchRooms()
      setToast({ type: 'success', message: `Room "${payload?.room_code || ''}" added.` })
    } catch (err) {
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to add room') })
    }
  }

  const handleSaveRoomEdit = async (payload) => {
    try {
      await API.put(`/dept/${dept}/rooms/${editingRoom.room_code}`, payload)
      setEditingRoom(null)
      fetchRooms()
      setToast({ type: 'success', message: 'Room updated.' })
    } catch (err) {
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to save room changes') })
    }
  }

  const handleDeleteRoom = (room) => {
    setConfirmState({
      title: `Delete room "${room.name || room.room_code}"?`,
      message: 'This cannot be undone.',
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/rooms/${room.room_code}`)
          fetchRooms()
          setToast({ type: 'success', message: `Room "${room.name || room.room_code}" deleted.` })
        } catch (err) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete room') })
        }
      }
    })
  }

  const totalRoomPages = Math.max(1, Math.ceil(rooms.length / roomRowsPerPage))
  const roomsPaginated = rooms.slice((roomPage - 1) * roomRowsPerPage, roomPage * roomRowsPerPage)

  // ----------------------
  // BLOCKS HANDLERS
  // ----------------------
  // Blocks now carry a real, persisted enrollment count (and an optional
  // link to a "parent" block for the Major-split/GE-merge feature) — see
  // BlockData on the backend. blocksData mirrors the server shape locally:
  // { [program_code]: { [year]: [ { code, students, parent_block } ] } }
  const fetchBlocks = async () => {
    try {
      const res = await API.get(`/dept/${dept}/blocks`)
      const grouped = {}
      // The same block code has one real row per semester (e.g. "CSSTSE-1A"
      // for Sem 1 and again for Sem 2) — without filtering to the semester
      // this wizard is actually working in, every one of those rows piles
      // into the same list, showing up as several entries with the same
      // name instead of one.
      const activeSemester = semFilter || 1
      for (const b of res.data || []) {
        if (b.semester !== activeSemester) continue
        const prog = b.program
        const year = b.year_level
        if (!grouped[prog]) grouped[prog] = {}
        if (!grouped[prog][year]) grouped[prog][year] = []
        grouped[prog][year].push({
          code: b.block_code,
          students: b.students,
          parent_block: b.parent_block || '',
          semester: b.semester
        })
      }
      setBlocksData(grouped)
    } catch (err) {
      console.error('Failed to load blocks:', err)
    }
  }

  // Blocks are generated automatically now — the secretary just enters how
  // many students are enrolled for this program/year, and the system works
  // out how many blocks that needs (each capped at 40) and creates them,
  // auto-lettered, with enrollment spread as evenly as possible.
  const [totalStudentsInput, setTotalStudentsInput] = useState('')
  const [generatingBlocks, setGeneratingBlocks] = useState(false)

  const handleGenerateBlocks = async () => {
    const total = parseInt(totalStudentsInput, 10)
    if (!total || total < 1) return
    const activeProgCode = selectedBlockCurriculum || activeCurriculaCodes[0]
    if (!activeProgCode) return

    setGeneratingBlocks(true)
    try {
      const res = await API.post(`/dept/${dept}/blocks/auto`, {
        program: activeProgCode,
        track: '',
        year_level: selectedBlockYear,
        semester: semFilter || 1,
        total_students: total
      })
      const newBlocks = (res.data.blocks || []).map(b => ({ code: b.block_code, students: b.students, parent_block: '' }))
      setBlocksData(prev => ({
        ...prev,
        [activeProgCode]: {
          ...prev[activeProgCode],
          [selectedBlockYear]: [...(prev[activeProgCode]?.[selectedBlockYear] || []), ...newBlocks]
        }
      }))
      setTotalStudentsInput('')
      setToast({ type: 'success', message: `${(res.data.blocks || []).length} block(s) generated.` })
    } catch (err) {
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to generate blocks') })
    } finally {
      setGeneratingBlocks(false)
    }
  }

  // --- Edit block (enrollment + optional parent link) ---
  const [editingBlock, setEditingBlock] = useState(null) // { progCode, year, code, students, parent_block }

  const handleDeleteBlock = (progCode, year, block) => {
    setConfirmState({
      title: `Delete block "${block.code}"?`,
      message: `Semester ${block.semester}. This cannot be undone.`,
      onConfirm: async () => {
        setConfirmState(null)
        try {
          // Pass the real semester — the same block code has one row
          // per semester, and omitting it would delete every row
          // sharing that code across all semesters at once (see
          // BlocksTab.jsx's delete, which already does this correctly).
          await API.delete(`/dept/${dept}/blocks/${encodeURIComponent(block.code)}`, { params: { semester: block.semester } })
          setBlocksData(prev => ({
            ...prev,
            [progCode]: {
              ...prev[progCode],
              [year]: (prev[progCode]?.[year] || []).filter(b => b.code !== block.code)
            }
          }))
          setToast({ type: 'success', message: `Block "${block.code}" deleted.` })
        } catch (err) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete block') })
        }
      }
    })
  }

  const handleSaveBlockEdit = async () => {
    if (!editingBlock) return
    const { progCode, year, code, students, parent_block } = editingBlock
    try {
      await API.put(`/dept/${dept}/blocks/${encodeURIComponent(code)}`, {
        students: Number(students) || 0,
        parent_block: parent_block || ''
      })
      setBlocksData(prev => ({
        ...prev,
        [progCode]: {
          ...prev[progCode],
          [year]: (prev[progCode]?.[year] || []).map(b =>
            b.code === code ? { ...b, students: Number(students) || 0, parent_block: parent_block || '' } : b
          )
        }
      }))
      setEditingBlock(null)
      setToast({ type: 'success', message: 'Block updated.' })
    } catch (err) {
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to update block') })
    }
  }

  // ----------------------
  // SUBMIT READY
  // ----------------------
  const handleMarkReady = async () => {
    try {
      await API.post(`/dept/${dept}/ready`, {})
      setIsReady(true)
    } catch (err) {
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to mark ready') })
    }
  }

  const handleUnready = () => {
    setConfirmState({
      title: 'Edit your data now?',
      message: 'This will unmark your department as Ready — the admin will see it as not ready until you mark it Ready again.',
      confirmLabel: 'Edit Data',
      danger: false,
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.post(`/dept/${dept}/unready`, {})
          setIsReady(false)
        } catch (err) {
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to unmark ready') })
        }
      }
    })
  }

  // ----------------------
  // READINESS CHECK (Review step) — a fast, deterministic dry-run against
  // THIS department's own faculty/rooms only (no GE subjects, no
  // cross-department pooling), so the secretary can see obvious problems
  // before an admin ever runs the real scheduler.
  // ----------------------
  const [readinessResult, setReadinessResult] = useState(null)
  const [readinessLoading, setReadinessLoading] = useState(false)

  const runReadinessCheck = async () => {
    setReadinessLoading(true)
    try {
      const res = await API.post(`/dept/${dept}/schedule/readiness_check`, {
        semester: semFilter || 1
      })
      setReadinessResult(res.data)
    } catch (err) {
      console.error(err)
      setReadinessResult(null)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to run readiness check') })
    } finally {
      setReadinessLoading(false)
    }
  }

  const totalBlocks = Object.values(blocksData).reduce(
    (sum, years) => sum + Object.values(years).reduce((s2, list) => s2 + (list?.length || 0), 0), 0
  )

  // ----------------------
  // STEP NAVIGATION
  // ----------------------
  const canAdvance = () => {
    if (currentStep === 0) return activeCurriculaCodes.length > 0
    if (currentStep === 2) return rooms.length > 0
    if (currentStep === 3) return faculty.length > 0
    return true
  }

  if (isReady) {
    return (
      <div className="flex flex-col h-full items-center justify-center bg-gray-50 dark:bg-[#111] p-8 text-center animate-in fade-in duration-300">
        <Toast toast={toast} onClose={() => setToast(null)} />
        <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />
        <div className="max-w-md w-full bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm p-10 flex flex-col items-center">
          <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/20 flex items-center justify-center mb-5">
            <Clock className="w-8 h-8 text-green-600 dark:text-green-400" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">Waiting for Admin</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed mb-8">
            {dept} has been marked Ready. Your curriculum, blocks, rooms, and faculty are submitted
            and waiting for the admin to run the schedule. If you need to fix something before that
            happens, click below to go back in.
          </p>
          <button
            onClick={handleUnready}
            className="w-full bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 px-6 py-3 rounded-xl font-bold transition hover:bg-gray-50 dark:hover:bg-[#2a2a2a] flex items-center justify-center gap-2"
          >
            <Edit2 className="w-4 h-4" /> Edit My Data
          </button>
          <p className="text-xs text-gray-400 mt-3">
            This unmarks Ready so you can make changes — you'll need to mark it Ready again when you're done.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-[#111] animate-in fade-in duration-300">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />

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

          {/* Back / Next Button Row */}
          {(currentStep > 0 || activeCurriculaCodes.length > 0) && (
            <div className="flex items-center justify-between mb-5">
              <button
                onClick={() => {
                  if (currentStep > 0) setCurrentStep(s => s - 1)
                  else setActiveCurriculaCodes([])
                }}
                className="px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm"
              >
                ← Back
              </button>
              {currentStep === 0 && activeCurriculaCodes.length > 0 && (
                <button onClick={() => setCurrentStep(1)} className="bg-maroon-800 hover:bg-maroon-900 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                  Confirm & Next →
                </button>
              )}
              {currentStep === 1 && (
                <button onClick={() => setCurrentStep(2)} disabled={!canAdvance()} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                  Confirm & Next →
                </button>
              )}
              {currentStep === 2 && (
                <button onClick={() => setCurrentStep(3)} disabled={rooms.length === 0} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                  Confirm & Next →
                </button>
              )}
              {currentStep === 3 && (
                <button onClick={() => setCurrentStep(4)} disabled={faculty.length === 0} className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-5 py-2 rounded-lg font-bold text-sm shadow-sm transition">
                  Confirm & Next →
                </button>
              )}
            </div>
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
                    <button onClick={() => handleDeleteCurriculum(selectedCurriculumCode)} title="Delete this curriculum" className="p-2 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      {availableYears.map(y => (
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
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="text-gray-500 dark:text-gray-400 bg-white dark:bg-[#1a1a1a] sticky top-0 border-b border-gray-100 dark:border-[#333]">
                      <tr>
                        <th className="px-5 py-3 font-semibold w-24">Code</th>
                        <th className="px-5 py-3 font-semibold">Name</th>
                        <th className="px-5 py-3 font-semibold text-center w-16">Units</th>
                        <th className="px-5 py-3 font-semibold text-center w-16" title="Additional units">ADD'L</th>
                        <th className="px-5 py-3 font-semibold">Specialization</th>
                        <th className="px-5 py-3 font-semibold">Type</th>
                        <th className="px-5 py-3 font-semibold">Room tag</th>
                        <th className="px-5 py-3 w-16"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {paginatedCourses.length > 0 ? paginatedCourses.map(c => (
                        <tr key={c.code} className="hover:bg-gray-50 dark:hover:bg-[#222] transition group">
                          <td className="px-5 py-3 font-semibold text-gray-900 dark:text-white">{c.code}</td>
                          <td className="px-5 py-3">
                            <div className="font-medium text-gray-800 dark:text-gray-200">{c.name}</div>
                          </td>
                          <td className="px-5 py-3 text-center text-gray-600 dark:text-gray-400">{c.units ?? '—'}</td>
                          <td className="px-5 py-3 text-center text-gray-600 dark:text-gray-400">{c.additional_units || ''}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{tagsToText(c.specializations)}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{c.subject_type || '—'}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{tagsToText(c.room_tags)}</td>
                          <td className="px-5 py-3 flex gap-1 opacity-0 group-hover:opacity-100 transition">
                            <button onClick={() => setEditingCourse(c)} className="p-1 text-gray-400 hover:text-blue-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444]"><Edit2 className="w-3 h-3" /></button>
                            <button onClick={() => handleDeleteCourse(c)} className="p-1 text-gray-400 hover:text-red-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444]"><Trash2 className="w-3 h-3" /></button>
                          </td>
                        </tr>
                      )) : (
                        <tr><td colSpan={8} className="px-5 py-10 text-center text-gray-400">No courses for this filter.</td></tr>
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
                  // Only show a year this curriculum actually has subjects
                  // in — most programs stop at 4th year, so a 5th-year
                  // button would otherwise always show up empty.
                  const blockAvailableYears = [1, 2, 3, 4, 5].filter(y =>
                    (activeProg?.subjects || []).some(s => s.year === y)
                  )

                  return (
                    <>
                      <div className="p-6 border-b border-gray-100 dark:border-[#333]">
                        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                          {activeProg?.program_name || activeProgCode}
                        </h2>
                        <div className="text-sm text-gray-500">
                          {activeProg?.major || 'General'} <span className="ml-2 font-medium">{yearBlocks.length} Blocks</span>
                        </div>
                      </div>

                      <div className="px-6 py-4 border-b border-gray-100 dark:border-[#333] bg-gray-50/50 dark:bg-[#222]">
                        <div className="flex gap-3">
                          {blockAvailableYears.map(year => (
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
                        <div className="flex flex-wrap justify-between items-center mb-2 gap-3">
                          <h3 className="font-bold text-gray-800 dark:text-gray-200 shrink-0">Blocks</h3>
                          <div className="flex items-center gap-2">
                            <input
                              type="number" min="1"
                              value={totalStudentsInput}
                              onChange={e => setTotalStudentsInput(e.target.value)}
                              onKeyDown={e => { if (e.key === 'Enter') handleGenerateBlocks() }}
                              placeholder="Total students"
                              className="px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white focus:ring-2 focus:ring-red-500 outline-none w-36"
                            />
                            <button
                              onClick={handleGenerateBlocks}
                              disabled={!totalStudentsInput || generatingBlocks}
                              className="bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-4 h-9 rounded-lg flex items-center gap-1.5 text-sm font-semibold transition-colors shadow-sm shrink-0 whitespace-nowrap"
                            >
                              <Plus className="w-4 h-4" /> {generatingBlocks ? 'Generating…' : 'Generate Blocks'}
                            </button>
                          </div>
                        </div>
                        <p className="text-xs text-gray-400 mb-4">
                          Enter how many students are enrolled for this program/year — blocks are created automatically, capped at 40 students each.
                        </p>

                        {yearBlocks.length === 0 ? (
                          <div className="flex-1 flex flex-col items-center justify-center text-center">
                            <Layers className="w-12 h-12 text-gray-300 dark:text-gray-600 mb-4" />
                            <h4 className="text-lg font-bold text-gray-900 dark:text-white mb-2">No blocks yet</h4>
                            <p className="text-gray-500 text-sm max-w-sm">
                              Enter the total number of enrolled students above and click "Generate Blocks."
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {yearBlocks.map((block, idx) => (
                              <div key={idx} className="flex justify-between items-center p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-gray-300 dark:hover:border-[#444] transition-colors">
                                <div>
                                  <div className="font-bold text-gray-900 dark:text-white">{block.code}</div>
                                  <div className="text-sm text-gray-500 mt-1">
                                    {block.students || 0} students
                                    {block.parent_block && (
                                      <span className="ml-2 text-xs font-semibold text-maroon-800 dark:text-red-400">
                                        linked to {block.parent_block}
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-3">
                                  <button
                                    onClick={() => setEditingBlock({
                                      progCode: activeProgCode, year: selectedBlockYear,
                                      code: block.code, students: block.students || 0,
                                      parent_block: block.parent_block || ''
                                    })}
                                    className="text-gray-400 hover:text-maroon-800 transition-colors"
                                    title="Edit enrollment / link"
                                  >
                                    <Edit3 className="w-4 h-4" />
                                  </button>
                                  <button
                                    onClick={() => handleDeleteBlock(activeProgCode, selectedBlockYear, block)}
                                    className="text-gray-400 hover:text-red-500 transition-colors"
                                    title="Delete block"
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

                <div className="flex gap-2 mb-6">
                  <button
                    onClick={() => setShowFacultyUpload(true)}
                    className="flex-1 flex items-center justify-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold transition-colors"
                  >
                    <UploadCloud className="w-4 h-4" /> Load Data
                  </button>
                  <button
                    onClick={() => setShowAddFaculty(true)}
                    className="flex-1 flex items-center justify-center gap-2 bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 py-3 rounded-lg font-bold transition-colors hover:bg-gray-50 dark:hover:bg-[#333]"
                  >
                    <Plus className="w-4 h-4" /> Add Faculty
                  </button>
                </div>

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
                <div className="p-6 border-b border-gray-100 dark:border-[#333]">
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                    {selectedFacultyType} Faculties
                  </h2>
                  <div className="text-sm text-gray-500">
                    {facultyLoading ? 'Loading…' : `${facultyFiltered.length} shown`}
                  </div>
                </div>

                <div className="overflow-auto flex-1">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Name</th>
                        <th className="px-5 py-3 font-semibold">Type</th>
                        <th className="px-5 py-3 font-semibold">Load</th>
                        <th className="px-5 py-3 font-semibold"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
                      {facultyLoading ? (
                        <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">Loading faculty...</td></tr>
                      ) : facultyPaginated.length === 0 ? (
                        <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-400">No faculty found. Click "Load Data" to upload an Excel file.</td></tr>
                      ) : facultyPaginated.map((f, i) => (
                        <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition group">
                          <td className="px-5 py-3">
                            <div className="font-bold text-gray-900 dark:text-white">{f.name}</div>
                            <div className="text-xs text-gray-500">{f.faculty_code} · {tagsToText(f.specialization)}</div>
                          </td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{f.type || '—'}</td>
                          <td className="px-5 py-3 text-gray-600 dark:text-gray-400">{f.current_load ?? 0}/{f.max_load ?? '—'}</td>
                          <td className="px-5 py-3 text-right opacity-0 group-hover:opacity-100 transition flex gap-1 justify-end">
                            <button
                              onClick={() => setEditingFaculty(f)}
                              className="p-1 text-gray-400 hover:text-blue-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444]"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>
                            <button
                              onClick={() => handleDeleteFaculty(f)}
                              className="p-1 text-gray-400 hover:text-red-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </td>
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

          {/* ===================== STEP 2: ROOMS ===================== */}
          {currentStep === 2 && (
            <div className="flex flex-col lg:flex-row gap-8 w-full mt-4">
              <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
                <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-2">Rooms</h1>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 leading-relaxed">
                  Upload your department's available rooms. Rooms are matched to subjects using room tags.
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setShowRoomsUpload(true)}
                    className="flex-1 flex items-center justify-center gap-2 bg-maroon-800 hover:bg-maroon-900 text-white py-3 rounded-lg font-bold transition-colors"
                  >
                    <UploadCloud className="w-4 h-4" /> Load Data
                  </button>
                  <button
                    onClick={() => setShowAddRoom(true)}
                    className="flex-1 flex items-center justify-center gap-2 bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-800 dark:text-gray-200 py-3 rounded-lg font-bold transition-colors hover:bg-gray-50 dark:hover:bg-[#333]"
                  >
                    <Plus className="w-4 h-4" /> Add Room
                  </button>
                </div>
                <p className="text-xs text-gray-400 mt-1">
                  {rooms.length > 0 ? `${rooms.length} rooms loaded.` : 'No rooms uploaded yet.'}
                </p>
              </div>

              <div className="flex-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-2xl shadow-sm flex flex-col overflow-hidden relative">
                <div className="p-6 border-b border-gray-100 dark:border-[#333]">
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">All Rooms</h2>
                  <div className="text-sm text-gray-500">{roomsLoading ? 'Loading…' : `${rooms.length} rooms`}</div>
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
                    <div key={i} className="flex justify-between items-center p-4 rounded-xl border border-gray-200 dark:border-[#333] hover:border-gray-300 dark:hover:border-[#444] transition-colors group">
                      <div>
                        <div className="font-bold text-gray-900 dark:text-white">{r.name || r.room_code}</div>
                        <div className="text-sm text-gray-500 mt-1">
                          {r.building || '—'} · {r.capacity ?? '—'} capacity · tags: {tagsToText(r.room_tag)}
                        </div>
                        {r.authorized_subjects && (r.authorized_subjects.length > 0) && (
                          <div className="text-xs text-gray-400 mt-1">Authorized: {tagsToText(r.authorized_subjects)}</div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          r.is_available === false ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'
                        }`}>
                          {r.is_available === false ? 'Unavailable' : 'Available'}
                        </span>
                        {r.cross_dept_allowed && (
                          <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-blue-100 text-blue-700">Cross-dept OK</span>
                        )}
                        {r.can_share && (
                          <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-purple-100 text-purple-700">Shareable</span>
                        )}
                        <button
                          onClick={() => setEditingRoom(r)}
                          className="p-1 text-gray-400 hover:text-blue-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444] opacity-0 group-hover:opacity-100 transition"
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => handleDeleteRoom(r)}
                          className="p-1 text-gray-400 hover:text-red-500 bg-white dark:bg-[#333] rounded border border-gray-200 dark:border-[#444] opacity-0 group-hover:opacity-100 transition"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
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

          {/* ===================== STEP 4: REVIEW ===================== */}
          {currentStep === 4 && (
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
                  <div className="flex items-start justify-between gap-4 mb-1">
                    <div>
                      <h3 className="font-bold text-gray-800 dark:text-white flex items-center gap-2">
                        <CheckCircle className="w-5 h-5 text-maroon-600" /> Data Readiness Check
                      </h3>
                      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 max-w-xl">
                        A quick, rule-based check — not the real scheduler — for whether every major subject in
                        your blocks has at least one qualified faculty member and one fitting room in your own
                        department's rosters. GE subjects aren't included here; they depend on a cross-department
                        faculty pool this check doesn't have visibility into.
                      </p>
                    </div>
                    <button
                      onClick={runReadinessCheck}
                      disabled={readinessLoading}
                      className="shrink-0 bg-maroon-800 hover:bg-maroon-900 disabled:opacity-50 text-white px-4 py-2.5 rounded-lg text-sm font-bold flex items-center gap-2 transition-colors shadow-sm"
                    >
                      <RefreshCw className={`w-4 h-4 ${readinessLoading ? 'animate-spin' : ''}`} />
                      {readinessResult ? 'Re-check' : 'Run Check'}
                    </button>
                  </div>

                  {readinessLoading && (
                    <div className="mt-5 text-sm text-gray-400 text-center py-6">Checking...</div>
                  )}

                  {!readinessLoading && !readinessResult && (
                    <div className="mt-5 text-sm text-gray-400 text-center py-6 border border-dashed border-gray-200 dark:border-[#333] rounded-xl">
                      Not run yet — click "Run Check" to see if your blocks are ready.
                    </div>
                  )}

                  {!readinessLoading && readinessResult && (
                    <div className="mt-5">
                      <div className={`flex items-center gap-3 p-4 rounded-xl border mb-4 ${
                        readinessResult.is_ready
                          ? 'bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-900/30'
                          : 'bg-red-50 dark:bg-red-900/10 border-red-200 dark:border-red-900/30'
                      }`}>
                        {readinessResult.is_ready
                          ? <CheckCircle className="w-6 h-6 text-green-600 shrink-0" />
                          : <AlertTriangle className="w-6 h-6 text-red-600 shrink-0" />}
                        <div>
                          <div className={`font-bold ${readinessResult.is_ready ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}>
                            {readinessResult.is_ready ? 'Looks good — no issues found' : `${readinessResult.issues.length} issue${readinessResult.issues.length !== 1 ? 's' : ''} found`}
                          </div>
                          <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            {readinessResult.subjects_checked} subject{readinessResult.subjects_checked !== 1 ? 's' : ''} checked across your configured blocks
                          </div>
                        </div>
                      </div>

                      {readinessResult.issues.length > 0 && (
                        <div className="space-y-2 max-h-96 overflow-y-auto">
                          {readinessResult.issues.map((issue, idx) => (
                            <div key={idx} className="flex items-start gap-3 p-3 rounded-lg border border-red-100 dark:border-red-900/20 bg-red-50/50 dark:bg-red-900/5">
                              <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                              <div className="text-sm">
                                <div className="font-semibold text-gray-800 dark:text-gray-200">
                                  {issue.program}{issue.year ? ` · Year ${issue.year}` : ''}{issue.subject ? ` · ${issue.subject}` : ''}
                                </div>
                                <div className="text-gray-600 dark:text-gray-400">{issue.message}</div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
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
              <button onClick={() => setShowLoadModal(false)} className="px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm">Close</button>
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
              <button onClick={() => setShowUploadModal(false)} className="px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm">Close</button>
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
                      {['year','sem','category','specialization','code','name','units','addl_units','lab_hours','lec_hours','room_tag'].map(h => (
                        <th key={h} className="p-2 border-r dark:border-[#444] last:border-r-0">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-gray-500">
                    <tr>
                      {['1','1','Core','programming','CP101','Computer Programming 1','5','0','3','2','computer_lab'].map((v,i) => (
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
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Faculty File</h2>
              <button onClick={() => setShowFacultyUpload(false)} className="px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm">Close</button>
            </div>
            <div className="p-6">
              <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-10 flex flex-col items-center bg-red-50/50 dark:bg-red-900/5 mb-6">
                <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">Click to Upload</h3>
                <p className="text-sm text-gray-500 mb-4">Excel file (.xlsx)</p>
                <input type="file" accept=".xlsx" className="hidden" ref={facultyFileRef} onChange={handleFacultyUpload} />
                <button onClick={() => facultyFileRef.current?.click()}
                  className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2.5 rounded-lg font-bold shadow-sm transition">
                  Browse Files
                </button>
              </div>
              <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-gray-50 dark:bg-[#222]">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-gray-100 dark:bg-[#333] text-gray-600 dark:text-gray-300">
                    <tr>
                      {['faculty_code', 'name', 'dept_code', 'specializations', 'max_load', 'current_load', 'availability', 'type'].map(h => (
                        <th key={h} className="p-2 border-r dark:border-[#444] last:border-r-0">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-gray-500">
                    <tr>
                      {['F001', 'Dr. Juan Dela Cruz', dept, 'programming, database', '24', '0', 'M:07:30-20:30|T:07:30-20:30', 'Full-time'].map((v, i) => (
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

      {/* Upload Rooms Modal — matches the Curriculum/Faculty upload modals'
          look (dashed drop zone + sample-columns table) instead of the
          old cramped single-line-of-column-names version. The old hint
          text also listed a "can_share" column that the backend loader
          (data/loader.py's load_rooms_from_excel) has never actually read
          — the real field is cross_dept_allowed, and is_available was
          missing entirely; both are corrected here. */}
      {showRoomsUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Upload Rooms File</h2>
              <button onClick={() => setShowRoomsUpload(false)} className="px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm">Close</button>
            </div>
            <div className="p-6">
              <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-10 flex flex-col items-center bg-red-50/50 dark:bg-red-900/5 mb-6">
                <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">Click to Upload</h3>
                <p className="text-sm text-gray-500 mb-4">Excel file (.xlsx)</p>
                <input type="file" accept=".xlsx" className="hidden" ref={roomsFileRef} onChange={handleRoomsUpload} />
                <button onClick={() => roomsFileRef.current?.click()} disabled={uploadingRooms}
                  className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2.5 rounded-lg font-bold shadow-sm transition">
                  {uploadingRooms ? 'Uploading...' : 'Browse Files'}
                </button>
              </div>
              <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-gray-50 dark:bg-[#222]">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-gray-100 dark:bg-[#333] text-gray-600 dark:text-gray-300">
                    <tr>
                      {['room_code', 'name', 'dept_code', 'building', 'capacity', 'room_tags', 'authorized_subjects', 'cross_dept_allowed', 'is_available'].map(h => (
                        <th key={h} className="p-2 border-r dark:border-[#444] last:border-r-0">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-gray-500">
                    <tr>
                      {['R101', 'Room 101', dept, 'Main Building', '45', 'lecture, computer_lab', '', '0', '1'].map((v, i) => (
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

      {/* Edit Block Modal — real enrollment + optional link to another block
          (used to split an oversized block into a parent + child, or to
          mark two blocks as combinable for GE subjects; see the scheduler's
          Major-split / GE-merge behavior). */}
      {editingBlock && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">Edit {editingBlock.code}</h2>
              <button onClick={() => setEditingBlock(null)} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Number of Students</label>
                <input
                  type="number" min="0" value={editingBlock.students}
                  onChange={e => setEditingBlock(prev => ({ ...prev, students: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="For a Major subject, a linked pair is scheduled as two separate sections. For a GE subject, they're merged into one shared class if the combined enrollment fits a room.">
                  Link to (optional)
                </label>
                <select
                  value={editingBlock.parent_block}
                  onChange={e => setEditingBlock(prev => ({ ...prev, parent_block: e.target.value }))}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
                >
                  <option value="">— None —</option>
                  {(blocksData[editingBlock.progCode]?.[editingBlock.year] || [])
                    .filter(b => b.code !== editingBlock.code)
                    .map(b => <option key={b.code} value={b.code}>{b.code}</option>)}
                </select>
                <p className="text-xs text-gray-400 mt-1">
                  Splits a Major subject into two separate sections; merges a GE subject into one shared class when it fits.
                </p>
              </div>
            </div>
            <div className="p-6 pt-0 flex justify-end gap-3">
              <button onClick={() => setEditingBlock(null)} className="px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]">
                Cancel
              </button>
              <button onClick={handleSaveBlockEdit} className="bg-maroon-800 hover:bg-maroon-900 text-white px-4 py-2 rounded-lg font-bold">
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Course Modal */}
      {editingCourse && (
        <EditCourseModal course={editingCourse} onClose={() => setEditingCourse(null)} onSave={handleSaveEdit} dept={dept} />
      )}

      {editingFaculty && (
        <EditFacultyModal faculty={editingFaculty} onClose={() => setEditingFaculty(null)} onSave={handleSaveFacultyEdit} dept={dept} />
      )}

      {showAddFaculty && (
        <EditFacultyModal
          mode="create"
          faculty={{ faculty_code: '', name: '', specialization: [], type: 'Full-time', max_load: 24, availability: [] }}
          onClose={() => setShowAddFaculty(false)}
          onSave={handleCreateFaculty}
          dept={dept}
        />
      )}

      {editingRoom && (
        <EditRoomModal room={editingRoom} onClose={() => setEditingRoom(null)} onSave={handleSaveRoomEdit} dept={dept} />
      )}

      {showAddRoom && (
        <EditRoomModal
          mode="create"
          room={{ room_code: '', name: '', building: '', capacity: '', room_tag: [], cross_dept_allowed: false, is_available: true }}
          onClose={() => setShowAddRoom(false)}
          onSave={handleCreateRoom}
          dept={dept}
        />
      )}

    </div>
  )
}