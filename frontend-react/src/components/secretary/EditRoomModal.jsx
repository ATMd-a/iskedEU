import { useState } from 'react'
import { X } from 'lucide-react'

export default function EditRoomModal({ room, onClose, onSave, mode = 'edit' }) {
  const isCreate = mode === 'create'

  const [roomCode, setRoomCode] = useState(room.room_code || '')
  const [name, setName] = useState(room.name || '')
  const [building, setBuilding] = useState(room.building || '')
  const [capacity, setCapacity] = useState(room.capacity ?? '')
  const [roomTag, setRoomTag] = useState((room.room_tag || room.room_tags || []).join(', '))
  const [crossDeptAllowed, setCrossDeptAllowed] = useState(!!room.cross_dept_allowed)
  const [isAvailable, setIsAvailable] = useState(room.is_available ?? true)

  const handleAddTag = (tag) => {
    const current = roomTag ? roomTag.split(',').map(s => s.trim()).filter(Boolean) : []
    if (tag && !current.includes(tag)) setRoomTag([...current, tag].join(', '))
  }

  const handleRemoveTag = (tag) => {
    const current = roomTag ? roomTag.split(',').map(s => s.trim()).filter(Boolean) : []
    setRoomTag(current.filter(t => t !== tag).join(', '))
  }

  const renderTags = () => {
    const current = roomTag ? roomTag.split(',').map(s => s.trim()).filter(Boolean) : []
    return current.map(tag => (
      <span key={tag} className="inline-flex items-center gap-1 bg-maroon-800 text-white px-2 py-1 rounded text-xs font-bold mr-2 mb-2">
        {tag}
        <button type="button" onClick={() => handleRemoveTag(tag)}><X className="w-3 h-3" /></button>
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
              className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2 rounded-lg font-bold disabled:opacity-50 disabled:cursor-not-allowed"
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
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); handleAddTag(e.target.value.trim()); e.target.value = '' }
                }}
              />
            </div>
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
                    : 'border-red-300 dark:border-red-900/50 bg-red-50 dark:bg-red-900/10 text-red-700 dark:text-red-400'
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
