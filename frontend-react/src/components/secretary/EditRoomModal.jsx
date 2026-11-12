import { useState, useEffect } from 'react'
import { X } from 'lucide-react'
import API from '../../api'

export default function EditRoomModal({ room, onClose, onSave, mode = 'edit', dept }) {
  const isCreate = mode === 'create'

  // real subject codes, so Authorized Subjects can suggest a consistent value
  const [subjectCodes, setSubjectCodes] = useState([])
  useEffect(() => {
    if (!dept) return
    API.get(`/dept/${dept}/subjects`)
      .then(res => setSubjectCodes([...new Set((res.data || []).map(s => s.code))].sort()))
      .catch(() => {})
  }, [dept])

  const [roomCode, setRoomCode] = useState(room.room_code || '')
  const [name, setName] = useState(room.name || '')
  const [building, setBuilding] = useState(room.building || '')
  const [capacity, setCapacity] = useState(room.capacity ?? '')
  const [roomTag, setRoomTag] = useState((room.room_tag || room.room_tags || []).join(', '))
  const [crossDeptAllowed, setCrossDeptAllowed] = useState(!!room.cross_dept_allowed)
  const [isAvailable, setIsAvailable] = useState(room.is_available ?? true)
  const [authorizedSubjects, setAuthorizedSubjects] = useState((room.authorized_subjects || []).join(', '))

  // "CP101, CP102, cp103" -> adds each code once (case-insensitive duplicates ignored)
  const mergeList = (currentStr, input) => {
    const cur = currentStr ? currentStr.split(',').map(s => s.trim()).filter(Boolean) : []
    for (const t of String(input || '').split(',').map(s => s.trim()).filter(Boolean)) {
      if (!cur.some(c => c.toLowerCase() === t.toLowerCase())) cur.push(t)
    }
    return cur.join(', ')
  }

  const handleAddTag = (tag) => setRoomTag(mergeList(roomTag, tag))

  const handleRemoveTag = (tag) => {
    const current = roomTag ? roomTag.split(',').map(s => s.trim()).filter(Boolean) : []
    setRoomTag(current.filter(t => t !== tag).join(', '))
  }

  const renderTags = () => {
    const current = roomTag ? roomTag.split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(tag => (
      <span key={tag} className="inline-flex items-center gap-1 bg-maroon-light dark:bg-maroon-800 text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {tag}
        <button type="button" onClick={() => handleRemoveTag(tag)}><X className="w-3 h-3" /></button>
      </span>
    ))
  }

  const handleAddAuthorizedSubject = (code) => setAuthorizedSubjects(mergeList(authorizedSubjects, code))

  const handleRemoveAuthorizedSubject = (code) => {
    const current = authorizedSubjects ? authorizedSubjects.split(',').map(s => s.trim()).filter(Boolean) : []
    setAuthorizedSubjects(current.filter(c => c !== code).join(', '))
  }

  const renderAuthorizedSubjectTags = () => {
    const current = authorizedSubjects ? authorizedSubjects.split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(code => (
      <span key={code} className="inline-flex items-center gap-1 bg-maroon-light text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {code}
        <button type="button" onClick={() => handleRemoveAuthorizedSubject(code)}><X className="w-3 h-3" /></button>
      </span>
    ))
  }

  const handleSave = () => {
    const payload = {
      name: name.trim(),
      building: building.trim(),
      capacity: capacity === '' ? 0 : parseInt(capacity, 10),
      room_tag: roomTag ? roomTag.split(',').map(s => s.trim()).filter(Boolean) : [],
      cross_dept_allowed: crossDeptAllowed,
      is_available: isAvailable,
      authorized_subjects: authorizedSubjects ? authorizedSubjects.split(',').map(s => s.trim()).filter(Boolean) : [],
    }
    if (isCreate) payload.room_code = roomCode.trim()
    onSave(payload)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">

        {/* Header */}
        <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{isCreate ? 'Add Room' : 'Edit Room'}</h2>
            {!isCreate && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{room.name} · {room.room_code}</p>}
          </div>
          <div className="flex gap-3">
            <button onClick={onClose} className="px-6 py-2 border border-gray-300 dark:border-[#444] rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222]">
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isCreate && (!roomCode.trim() || !name.trim())}
              className="bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Save
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">

          {/* Name & Room Code */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Name</label>
              <input
                type="text" value={name} onChange={(e) => setName(e.target.value)}
                placeholder="Room 101"
                className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Room Code</label>
              <input
                type="text" value={roomCode} onChange={(e) => setRoomCode(e.target.value)}
                placeholder="R101"
                disabled={!isCreate}
                className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>
          </div>

          {/* Building & Capacity */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Building</label>
              <input
                type="text" value={building} onChange={(e) => setBuilding(e.target.value)}
                placeholder="Main Building"
                className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Capacity</label>
              <input
                type="number" value={capacity} onChange={(e) => setCapacity(e.target.value)}
                placeholder="40"
                className="w-full px-4 py-2 border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-white font-semibold"
              />
            </div>
          </div>

          {/* Room Tags */}
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Room Tags</label>
            <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
              {renderTags()}
              <input
                type="text"
                placeholder="Add..."
                className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                onBlur={(e) => { const v = e.target.value.trim(); if (v) { handleAddTag(v); e.target.value = '' } }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = e.target.value.trim(); handleAddTag(v); e.target.value = '' } }}
              />
            </div>
          </div>

          {/* Authorized Subjects — a shared-use venue (gym, pool, court) can
              restrict itself to only these exact subject codes, independent
              of whatever Room Tags a subject itself requires. Leave empty
              for a normal, unrestricted room. */}
          <div>
            <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">
              Authorized Subjects <span className="text-gray-400 font-normal">— only these subjects may use this room (optional)</span>
            </label>
            <div className="min-h-[46px] border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] p-2 flex flex-wrap items-center">
              {renderAuthorizedSubjectTags()}
              <input
                type="text"
                list="edit-room-subject-codes"
                placeholder="Subject code, e.g. NROTC1"
                className="flex-1 min-w-[50px] bg-transparent outline-none text-sm font-semibold"
                onBlur={(e) => { const v = e.target.value.trim(); if (v) { handleAddAuthorizedSubject(v); e.target.value = '' } }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); const v = e.target.value.trim(); handleAddAuthorizedSubject(v); e.target.value = '' } }}
              />
              <datalist id="edit-room-subject-codes">
                {subjectCodes.map(code => <option key={code} value={code} />)}
              </datalist>
            </div>
            <p className="text-xs text-gray-400 mt-1">
              Leave empty for a normal room any matching subject can use. Set this only for a dedicated venue (e.g. the Gym for NROTC/NSTP).
            </p>
          </div>

          {/* Cross-dept allowed & Availability */}
          <div className="grid grid-cols-2 gap-4">
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={crossDeptAllowed}
                onChange={(e) => setCrossDeptAllowed(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 dark:border-[#444] text-maroon-600 focus:ring-maroon-400"
              />
              Allow other departments to use this room
            </label>

            <div>
              <label className="block text-xs font-semibold text-gray-600 dark:text-gray-400 mb-1">Available for use?</label>
              <select
                value={isAvailable ? 'yes' : 'no'}
                onChange={(e) => setIsAvailable(e.target.value === 'yes')}
                className={`w-full px-4 py-2 border rounded-lg font-semibold appearance-none ${
                  isAvailable
                    ? 'border-gray-300 dark:border-[#444] bg-white dark:bg-[#111] dark:text-white'
                    : 'border-maroon-300 dark:border-maroon-900/50 bg-maroon-50 dark:bg-maroon-900/10 text-maroon-700 dark:text-maroon-400'
                }`}
              >
                <option value="yes">Yes — available for scheduling</option>
                <option value="no">No — unavailable (e.g. under maintenance)</option>
              </select>
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}
