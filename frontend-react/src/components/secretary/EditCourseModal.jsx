import React, { useState, useEffect } from 'react'
import { X, ChevronDown } from 'lucide-react'

export default function EditCourseModal({ course, onClose, onSave, allPrograms }) {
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

  // Dummy AI suggestions
  const specializationSuggestions = ['programming', 'cisco', 'ethics n IT', 'database', 'comscie', 'IT', 'animation']
  const roomTagSuggestions = ['comp_lab', 'classroom', 'science_lab', 'swimming_pool', 'pe_equipment']

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value })
  }

  const handleSave = () => {
    onSave(formData)
  }

  // Multi-select stub logic for specialization and room tag (user showed tags with X)
  // For simplicity right now we'll just join them as comma separated strings in local state
  const [showSpecDropdown, setShowSpecDropdown] = useState(false)
  const [showRoomDropdown, setShowRoomDropdown] = useState(false)

  const handleAddTag = (field, tag) => {
    const current = formData[field] ? formData[field].split(',').map(s => s.trim()) : []
    if (!current.includes(tag)) {
      current.push(tag)
      setFormData({ ...formData, [field]: current.join(', ') })
    }
    // Close dropdowns after selection
    if (field === 'specialization') setShowSpecDropdown(false)
    if (field === 'room_tag') setShowRoomDropdown(false)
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

          {/* AI Suggestions section */}
          <div className="grid grid-cols-2 gap-6">
            <div className="relative">
              <div className="flex justify-between items-end mb-1">
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400">Specialization</label>
                <span className="text-xs text-yellow-500 font-semibold flex items-center gap-1"><span className="text-sm">✨</span> AI Suggestion</span>
              </div>
              <div 
                className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center relative cursor-text"
                onClick={() => setShowSpecDropdown(true)}
              >
                {renderTags('specialization')}
                <input 
                  type="text" 
                  placeholder="Add..." 
                  className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold" 
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); handleAddTag('specialization', e.target.value); e.target.value = '' }
                  }} 
                  onFocus={() => setShowSpecDropdown(true)}
                />
                <button 
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setShowSpecDropdown(!showSpecDropdown); }}
                  className="p-1 hover:bg-gray-100 dark:hover:bg-[#333] rounded ml-1"
                >
                  <ChevronDown className="w-4 h-4 text-gray-400" />
                </button>
              </div>
              {/* Dropdown UI matching user screenshot */}
              {showSpecDropdown && (
                <div className="absolute top-full left-0 mt-1 w-full bg-[#1e1e1e] border border-[#333] rounded-lg shadow-xl z-10 p-3 flex flex-wrap gap-2 animate-in fade-in slide-in-from-top-1">
                  {specializationSuggestions.map(s => (
                    <button 
                      key={s} 
                      type="button" 
                      onClick={() => handleAddTag('specialization', s)} 
                      className="px-4 py-1.5 bg-[#2a2a2a] border border-[#444] rounded-full text-xs font-bold text-gray-200 hover:bg-[#333] transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="relative">
              <div className="flex justify-between items-end mb-1">
                <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400">Room Tag</label>
                <span className="text-xs text-yellow-500 font-semibold flex items-center gap-1"><span className="text-sm">✨</span> AI Suggestion</span>
              </div>
              <div 
                className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center relative cursor-text"
                onClick={() => setShowRoomDropdown(true)}
              >
                {renderTags('room_tag')}
                <input 
                  type="text" 
                  placeholder="Add..." 
                  className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold" 
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') { e.preventDefault(); handleAddTag('room_tag', e.target.value); e.target.value = '' }
                  }}
                  onFocus={() => setShowRoomDropdown(true)}
                />
                <button 
                  type="button"
                  onClick={(e) => { e.stopPropagation(); setShowRoomDropdown(!showRoomDropdown); }}
                  className="p-1 hover:bg-gray-100 dark:hover:bg-[#333] rounded ml-1"
                >
                  <ChevronDown className="w-4 h-4 text-gray-400" />
                </button>
              </div>
              {/* Dropdown UI matching user screenshot */}
              {showRoomDropdown && (
                <div className="absolute top-full left-0 mt-1 w-full bg-[#1e1e1e] border border-[#333] rounded-lg shadow-xl z-10 p-3 flex flex-wrap gap-2 animate-in fade-in slide-in-from-top-1">
                  {roomTagSuggestions.map(s => (
                    <button 
                      key={s} 
                      type="button" 
                      onClick={() => handleAddTag('room_tag', s)} 
                      className="px-4 py-1.5 bg-[#2a2a2a] border border-[#444] rounded-full text-xs font-bold text-gray-200 hover:bg-[#333] transition-colors"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="border-t border-gray-200 dark:border-[#333] my-4 pt-4 relative">
            <span className="text-gray-400 text-sm font-medium absolute -top-3 bg-white dark:bg-[#1a1a1a] pr-2">Advance</span>
          </div>

          {/* Advance */}
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Prerequisites Courses</label>
            <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center max-w-sm">
                {renderTags('prerequisites')}
                <input type="text" placeholder="Add..." className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold" onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); handleAddTag('prerequisites', e.target.value); e.target.value = '' }
                }} />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Move this course</label>
            <div className="flex gap-4 items-center">
              <div className="relative w-40">
                <select className="w-full appearance-none px-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold">
                  <option value="">-Select-</option>
                  {allPrograms.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
              <div className="relative w-32">
                <select className="w-full appearance-none px-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold">
                  <option value="">-Select-</option>
                  <option value="1">1st year</option>
                  <option value="2">2nd year</option>
                  <option value="3">3rd year</option>
                  <option value="4">4th year</option>
                  <option value="5">5th year</option>
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
              <div className="relative w-40">
                <select className="w-full appearance-none px-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white font-semibold">
                  <option value="">-Select-</option>
                  <option value="1">1st Semester</option>
                  <option value="2">2nd Semester</option>
                  <option value="3">Summer</option>
                </select>
                <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
              </div>
              <button className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold text-sm">
                Move
              </button>
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}
