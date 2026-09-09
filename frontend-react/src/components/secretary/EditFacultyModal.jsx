import { useState } from 'react'
import { X, ChevronDown } from 'lucide-react'

const TYPE_OPTIONS = ['Full-time', 'Part-time', 'Contractual']
const FIXED_LOAD = { 'Full-time': 24, 'Part-time': 14 }
const DAYS = [
  { code: 'M', label: 'Monday' },
  { code: 'T', label: 'Tuesday' },
  { code: 'W', label: 'Wednesday' },
  { code: 'TH', label: 'Thursday' },
  { code: 'F', label: 'Friday' },
]

export default function EditFacultyModal({ faculty, onClose, onSave, mode = 'edit' }) {
  const isCreate = mode === 'create'
  const initialType = TYPE_OPTIONS.includes(faculty.type) ? faculty.type : 'Full-time'

  const [facultyCode, setFacultyCode] = useState(faculty.faculty_code || '')
  const [name, setName] = useState(faculty.name || '')
  const [specialization, setSpecialization] = useState(
    (faculty.specialization || faculty.specializations || []).join(', ')
  )
  const [type, setType] = useState(initialType)
  const [maxLoad, setMaxLoad] = useState(faculty.max_load ?? (FIXED_LOAD[initialType] || ''))
  const [showSpecDropdown, setShowSpecDropdown] = useState(false)

  const initialAvailByDay = {}
  for (const a of (faculty.availability || [])) {
    if (a?.day) initialAvailByDay[a.day] = { start: a.start || '', end: a.end || '' }
  }
  const [availByDay, setAvailByDay] = useState(initialAvailByDay)

  const isLocked = type === 'Full-time' || type === 'Part-time'

  const handleTypeChange = (e) => {
    const next = e.target.value
    setType(next)
    if (FIXED_LOAD[next]) setMaxLoad(FIXED_LOAD[next])
  }

  const handleAddTag = (tag) => {
    const current = specialization ? specialization.split(',').map(s => s.trim()).filter(Boolean) : []
    if (tag && !current.includes(tag)) {
      setSpecialization([...current, tag].join(', '))
    }
  }

  const handleRemoveTag = (tag) => {
    const current = specialization ? specialization.split(',').map(s => s.trim()).filter(Boolean) : []
    setSpecialization(current.filter(t => t !== tag).join(', '))
  }

  const renderTags = () => {
    const current = specialization ? specialization.split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(tag => (
      <span key={tag} className="inline-flex items-center gap-1 bg-maroon-800 text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {tag}
        <button type="button" onClick={() => handleRemoveTag(tag)}><X className="w-3 h-3" /></button>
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
    let availability = null
    let loadToSend = null
    if (!isLocked) {
      loadToSend = maxLoad === '' ? 0 : parseInt(maxLoad, 10)
      availability = DAYS
        .map(d => ({ day: d.code, ...(availByDay[d.code] || {}) }))
        .filter(a => a.start && a.end)
    }
    const payload = { specialization: specList, type, max_load: loadToSend, availability }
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
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{isCreate ? 'Add Faculty' : 'Edit Faculty'}</h2>
            {!isCreate && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{faculty.name} · {faculty.faculty_code}</p>}
          </div>
          <div className="flex gap-3">
            <button onClick={onClose} className="px-6 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]">
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isCreate && (!facultyCode.trim() || !name.trim())}
              className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Save
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">

          {/* Name & Faculty Code — only editable when creating a new record */}
          {isCreate && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Name</label>
                <input
                  type="text" value={name} onChange={(e) => setName(e.target.value)}
                  placeholder="Dr. Juan Dela Cruz"
                  className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Faculty Code</label>
                <input
                  type="text" value={facultyCode} onChange={(e) => setFacultyCode(e.target.value)}
                  placeholder="F001"
                  className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
                />
              </div>
            </div>
          )}

          {/* Specialization */}
          <div className="relative">
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Specialization</label>
            <div
              className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center relative cursor-text"
              onClick={() => setShowSpecDropdown(false)}
            >
              {renderTags()}
              <input
                type="text"
                placeholder="Add..."
                className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); handleAddTag(e.target.value.trim()); e.target.value = '' }
                }}
              />
            </div>
          </div>

          {/* Type & Load */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Type</label>
              <div className="relative">
                <select
                  value={type}
                  onChange={handleTypeChange}
                  className="w-full appearance-none px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold"
                >
                  {TYPE_OPTIONS.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
                Load (units) {isLocked && <span className="text-gray-400 font-normal">— fixed by policy</span>}
              </label>
              <input
                type="number"
                value={maxLoad}
                onChange={(e) => setMaxLoad(e.target.value)}
                disabled={isLocked}
                className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          {isLocked ? (
            <p className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-lg p-3">
              {type} faculty are available the full day{type === 'Full-time' ? ' (7:30 AM–8:30 PM)' : ' up to 5:00 PM'} — no manual time setup needed.
            </p>
          ) : (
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
          )}

        </div>
      </div>
    </div>
  )
}
