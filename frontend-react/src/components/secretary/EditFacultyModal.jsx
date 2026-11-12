import { useState, useEffect } from 'react'
import { X, ChevronDown } from 'lucide-react'
import API from '../../api'

const TYPE_OPTIONS = ['Full-time', 'Part-time', 'Contractual']
const DAYS = [
  { code: 'M', label: 'Monday' },
  { code: 'T', label: 'Tuesday' },
  { code: 'W', label: 'Wednesday' },
  { code: 'TH', label: 'Thursday' },
  { code: 'F', label: 'Friday' },
]

export default function EditFacultyModal({ faculty, onClose, onSave, mode = 'edit', dept }) {
  const isCreate = mode === 'create'

  // real codes/tags, so Assigned Subjects and Specialization suggest matchable values
  const [subjectCodes, setSubjectCodes] = useState([])
  const [specSuggestions, setSpecSuggestions] = useState([])
  useEffect(() => {
    if (!dept) return
    API.get(`/dept/${dept}/subjects`)
      .then(res => {
        setSubjectCodes([...new Set((res.data || []).map(s => s.code))].sort())
        const specs = new Set()
        for (const s of (res.data || [])) {
          for (const v of (s.spec || [])) specs.add(v)
        }
        setSpecSuggestions([...specs].sort())
      })
      .catch(() => {})
  }, [dept])
  const initialType = TYPE_OPTIONS.includes(faculty.type) ? faculty.type : 'Full-time'

  const [facultyCode, setFacultyCode] = useState(faculty.faculty_code || '')
  const [name, setName] = useState(faculty.name || '')
  const [specialization, setSpecialization] = useState(
    (faculty.specialization || faculty.specializations || []).join(', ')
  )
  const [assignedSubjects, setAssignedSubjects] = useState(
    (faculty.assigned_subjects || []).join(', ')
  )
  const [type, setType] = useState(initialType)
  const [maxLoad, setMaxLoad] = useState(faculty.max_load ?? '')

  const initialAvailByDay = {}
  for (const a of (faculty.availability || [])) {
    if (a?.day) initialAvailByDay[a.day] = { start: a.start || '', end: a.end || '' }
  }
  const [availByDay, setAvailByDay] = useState(initialAvailByDay)

  // "CP101, CP102, cp103" -> adds each code once (case-insensitive duplicates ignored)
  const mergeList = (currentStr, input) => {
    const cur = currentStr ? currentStr.split(',').map(s => s.trim()).filter(Boolean) : []
    for (const t of String(input || '').split(',').map(s => s.trim()).filter(Boolean)) {
      if (!cur.some(c => c.toLowerCase() === t.toLowerCase())) cur.push(t)
    }
    return cur.join(', ')
  }

  const handleAddTag = (tag) => setSpecialization(mergeList(specialization, tag))

  const handleRemoveTag = (tag) => {
    const current = specialization ? specialization.split(',').map(s => s.trim()).filter(Boolean) : []
    setSpecialization(current.filter(t => t !== tag).join(', '))
  }

  const renderTags = () => {
    const current = specialization ? specialization.split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(tag => (
      <span key={tag} className="inline-flex items-center gap-1 bg-maroon-light dark:bg-maroon-800 text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {tag}
        <button type="button" onClick={() => handleRemoveTag(tag)}><X className="w-3 h-3" /></button>
      </span>
    ))
  }

  const handleAddAssignedSubject = (code) => setAssignedSubjects(mergeList(assignedSubjects, code))

  const handleRemoveAssignedSubject = (code) => {
    const current = assignedSubjects ? assignedSubjects.split(',').map(s => s.trim()).filter(Boolean) : []
    setAssignedSubjects(current.filter(c => c !== code).join(', '))
  }

  const renderAssignedSubjectTags = () => {
    const current = assignedSubjects ? assignedSubjects.split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(code => (
      <span key={code} className="inline-flex items-center gap-1 bg-maroon-light text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {code}
        <button type="button" onClick={() => handleRemoveAssignedSubject(code)}><X className="w-3 h-3" /></button>
      </span>
    ))
  }

  const handleDayTimeChange = (dayCode, field, value) => {
    setAvailByDay(prev => ({
      ...prev,
      [dayCode]: { ...(prev[dayCode] || { start: '', end: '' }), [field]: value }
    }))
  }

  const handleSave = () => {
    const specList = specialization ? specialization.split(',').map(s => s.trim()).filter(Boolean) : []
    const loadToSend = maxLoad === '' ? 0 : parseInt(maxLoad, 10)
    const availability = DAYS
      .map(d => ({ day: d.code, ...(availByDay[d.code] || {}) }))
      .filter(a => a.start && a.end)
    const assignedList = assignedSubjects ? assignedSubjects.split(',').map(s => s.trim()).filter(Boolean) : []
    const payload = { specialization: specList, type, max_load: loadToSend, availability, assigned_subjects: assignedList }
    if (isCreate) {
      payload.faculty_code = facultyCode.trim()
      payload.name = name.trim()
    }
    onSave(payload)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">{isCreate ? 'Add Faculty' : 'Edit Faculty'}</h2>
          <div className="flex gap-3">
            <button onClick={onClose} className="px-6 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]">
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isCreate && (!facultyCode.trim() || !name.trim())}
              className="bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Save
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">

          {/* Name & Faculty Code — editable only when creating; once a
              record exists these are its identity (faculty_code is the
              lookup key the backend edits by, and EditFacultyRequest
              doesn't accept either field), so Edit shows them disabled
              instead of hiding them, the same way Edit Subject shows a
              disabled Code field. */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Name</label>
              <input
                type="text" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Dr. Juan Dela Cruz"
                disabled={!isCreate}
                className={`w-full px-4 py-2 border rounded-lg font-semibold ${isCreate ? 'border-gray-300 dark:border-[#444] bg-white dark:bg-[#111] dark:text-white' : 'border-gray-300 dark:border-[#444] bg-gray-100 dark:bg-[#222] text-gray-500 dark:text-gray-400 cursor-not-allowed'}`}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Faculty Code</label>
              <input
                type="text" value={facultyCode} onChange={(e) => setFacultyCode(e.target.value)}
                placeholder="F001"
                disabled={!isCreate}
                title={!isCreate ? 'The faculty code is fixed — delete and re-add the faculty to change it.' : undefined}
                className={`w-full px-4 py-2 border rounded-lg font-semibold ${isCreate ? 'border-gray-300 dark:border-[#444] bg-white dark:bg-[#111] dark:text-white' : 'border-gray-300 dark:border-[#444] bg-gray-100 dark:bg-[#222] text-gray-500 dark:text-gray-400 cursor-not-allowed'}`}
              />
            </div>
          </div>

          {/* Specialization */}
          <div className="relative">
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Specialization</label>
            <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
              {renderTags()}
              <input
                type="text"
                list="edit-faculty-spec-suggestions"
                placeholder="Add..."
                className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                onBlur={(e) => { const v = e.target.value.trim(); if (v) { handleAddTag(v); e.target.value = '' } }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = e.target.value.trim(); handleAddTag(v); e.target.value = '' } }}
              />
              <datalist id="edit-faculty-spec-suggestions">
                {specSuggestions.map(s => <option key={s} value={s} />)}
              </datalist>
            </div>
          </div>

          {/* Assigned Subjects — priority override: this faculty gets first
              pick at these exact subject codes, even without a matching
              specialization, as long as they're actually free to teach it. */}
          <div className="relative">
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
              Assigned Subjects <span className="text-gray-400 font-normal">— must teach (priority, not exclusive)</span>
            </label>
            <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
              {renderAssignedSubjectTags()}
              <input
                type="text"
                list="edit-faculty-subject-codes"
                placeholder="Subject code, e.g. CP101"
                className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                onBlur={(e) => { const v = e.target.value.trim(); if (v) { handleAddAssignedSubject(v); e.target.value = '' } }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = e.target.value.trim(); handleAddAssignedSubject(v); e.target.value = '' } }}
              />
              <datalist id="edit-faculty-subject-codes">
                {subjectCodes.map(code => <option key={code} value={code} />)}
              </datalist>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              This professor will be prioritized to teach these subjects. It doesn't block other faculty if they're unavailable.
            </p>
          </div>

          {/* Type & Load — type is just a label now; load and availability
              are always secretary-set, the same for every type. */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Type</label>
              <div className="relative">
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="w-full appearance-none px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-maroon-500 bg-white dark:bg-[#111] dark:text-white font-semibold"
                >
                  {TYPE_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Units</label>
              <input
                type="number"
                value={maxLoad}
                onChange={(e) => setMaxLoad(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-2">Availability</label>
            <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-hidden">
              {DAYS.map(d => (
                <div key={d.code} className="flex items-center gap-3 px-3 py-2 border-b last:border-b-0 border-gray-100 dark:border-[#333]">
                  <span className="w-24 text-sm font-medium text-gray-700 dark:text-gray-300">{d.label}</span>
                  <input
                    type="time"
                    value={availByDay[d.code]?.start || ''}
                    onChange={(e) => handleDayTimeChange(d.code, 'start', e.target.value)}
                    className="px-2 py-1 border border-gray-300 dark:border-[#444] rounded bg-white dark:bg-[#111] dark:text-white text-sm"
                  />
                  <span className="text-gray-400 text-sm">to</span>
                  <input
                    type="time"
                    value={availByDay[d.code]?.end || ''}
                    onChange={(e) => handleDayTimeChange(d.code, 'end', e.target.value)}
                    className="px-2 py-1 border border-gray-300 dark:border-[#444] rounded bg-white dark:bg-[#111] dark:text-white text-sm"
                  />
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}
