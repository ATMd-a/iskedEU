import React, { useState, useEffect } from 'react'
import { X, ChevronDown } from 'lucide-react'
import API from '../../api'

export default function EditCourseModal({ course, onClose, onSave, dept }) {
  // Collapsed by default -- Prerequisites and Move-this-course are rarely
  // needed, so they're tucked behind this toggle instead of always taking
  // up space.
  const [showAdvance, setShowAdvance] = useState(false)

  // Real specialization/room tag values already used across this
  // department's own uploaded curriculum, so typing here can suggest a
  // real, consistent value instead of the secretary having to remember or
  // re-type one exactly.
  const [specSuggestions, setSpecSuggestions] = useState([])
  const [roomTagSuggestions, setRoomTagSuggestions] = useState([])
  useEffect(() => {
    if (!dept) return
    API.get(`/dept/${dept}/subjects`)
      .then(res => {
        const specs = new Set()
        const tags = new Set()
        for (const s of (res.data || [])) {
          for (const v of (s.spec || [])) specs.add(v)
          for (const v of (s.tags || [])) tags.add(v)
        }
        setSpecSuggestions([...specs].sort())
        setRoomTagSuggestions([...tags].sort())
      })
      .catch(() => {})
  }, [dept])

  const [formData, setFormData] = useState({
    category: course.category || '',
    code: course.code || '',
    name: course.name || '',
    units: course.units || '',
    additional_units: course.additional_units || '',
    lab_hours: course.lab_hours || '',
    lec_hours: course.lec_hours || '',
    // The stored field names are plural (specializations/room_tags) and
    // come back as either a real array (Excel-uploaded subjects) or a
    // plain comma-joined string (manually-edited ones) -- normalize both
    // to the comma-joined string this form already works with, so Edit
    // actually shows what's on file instead of appearing blank.
    specialization: Array.isArray(course.specializations) ? course.specializations.join(', ') : (course.specializations || ''),
    room_tag: Array.isArray(course.room_tags) ? course.room_tags.join(', ') : (course.room_tags || ''),
    prerequisites: course.prerequisites || ''
  })

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
  }

  const handleSave = () => {
    onSave(formData)
  }

  // Tags (specialization, room tag, prerequisites) are all stored as a
  // comma-joined string in local state, rendered as removable chips.
  const handleAddTag = (field, tag) => {
    const current = formData[field] ? formData[field].split(',').map(s => s.trim()) : []
    if (tag && !current.includes(tag)) {
      current.push(tag)
      setFormData({ ...formData, [field]: current.join(', ') })
    }
  }

  const handleRemoveTag = (field, tag) => {
    const current = formData[field] ? formData[field].split(',').map(s => s.trim()) : []
    const updated = current.filter(t => t !== tag)
    setFormData({ ...formData, [field]: updated.join(', ') })
  }

  const renderTags = (field) => {
    const current = formData[field] ? formData[field].split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(tag => (
      <span key={tag} className="inline-flex items-center gap-1 bg-maroon-800 text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {tag}
        <button type="button" onClick={() => handleRemoveTag(field, tag)}><X className="w-3 h-3" /></button>
      </span>
    ))
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Edit Course</h2>
          <div className="flex gap-3">
            <button onClick={onClose} className="px-6 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]">
              Cancel
            </button>
            <button onClick={handleSave} className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold">
              Save
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          
          {/* Category */}
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Category</label>
            <div className="relative w-48">
              <select 
                name="category" value={formData.category} onChange={handleChange}
                className="w-full appearance-none px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold"
              >
                <option value="">-Select-</option>
                <option value="Core">Core</option>
                <option value="GE">GE</option>
                <option value="Elective">Elective</option>
              </select>
              <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
            </div>
          </div>

          {/* Code & Name & Units */}
          <div className="grid grid-cols-12 gap-4">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Code</label>
              <input type="text" name="code" value={formData.code} onChange={handleChange} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold" />
            </div>
            <div className="col-span-5">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Course Name</label>
              <input type="text" name="name" value={formData.name} onChange={handleChange} className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold" />
            </div>
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Units</label>
              <input type="number" name="units" value={formData.units} onChange={handleChange} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
            </div>
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1" title="Additional units">ADD'L</label>
              <input type="number" name="additional_units" value={formData.additional_units} onChange={handleChange} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
            </div>
            <div className="col-span-1">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Lab hrs</label>
              <input type="number" name="lab_hours" value={formData.lab_hours} onChange={handleChange} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Lec hrs</label>
              <input type="number" name="lec_hours" value={formData.lec_hours} onChange={handleChange} className="w-full px-2 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white text-center font-bold" />
            </div>
          </div>

          {/* Specialization & Room Tag */}
          <div className="grid grid-cols-2 gap-6">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Specialization</label>
              <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
                {renderTags('specialization')}
                <input
                  type="text"
                  list="edit-course-spec-suggestions"
                  placeholder="Add..."
                  className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); handleAddTag('specialization', e.target.value); e.target.value = '' }
                  }}
                />
                <datalist id="edit-course-spec-suggestions">
                  {specSuggestions.map(s => <option key={s} value={s} />)}
                </datalist>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Room Tag</label>
              <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
                {renderTags('room_tag')}
                <input
                  type="text"
                  list="edit-course-roomtag-suggestions"
                  placeholder="Add..."
                  className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); handleAddTag('room_tag', e.target.value); e.target.value = '' }
                  }}
                />
                <datalist id="edit-course-roomtag-suggestions">
                  {roomTagSuggestions.map(t => <option key={t} value={t} />)}
                </datalist>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-[#333] pt-4">
            <button
              type="button"
              onClick={() => setShowAdvance(!showAdvance)}
              className="flex items-center gap-1.5 text-gray-500 dark:text-gray-400 text-sm font-semibold hover:text-gray-700 dark:hover:text-gray-200 transition"
            >
              <ChevronDown className={`w-4 h-4 transition-transform ${showAdvance ? 'rotate-180' : ''}`} />
              Advance
            </button>
          </div>

          {/* Advance */}
          {showAdvance && (
            <div className="space-y-6 animate-in fade-in duration-150">
              <div>
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Prerequisites Courses</label>
                <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center max-w-sm">
                    {renderTags('prerequisites')}
                    <input type="text" placeholder="Add..." className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold" onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); handleAddTag('prerequisites', e.target.value); e.target.value = '' }
                    }} />
                </div>
              </div>

            </div>
          )}

        </div>
      </div>
    </div>
  )
}
