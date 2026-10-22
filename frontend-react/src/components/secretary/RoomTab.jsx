import { useState, useEffect, useRef } from 'react'
import API from '../../api'
import { Plus, Download, Trash2, Search, X, Upload, UploadCloud, Pencil } from 'lucide-react'
import { exportToCsv } from '../../utils/exportCsv'
import { getErrorMessage } from '../../utils/errorMessage'
import Toast from '../shared/Toast'
import ConfirmDialog from '../shared/ConfirmDialog'

export default function RoomTab({ dept }) {
  const [rooms, setRooms] = useState([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState(null)
  const [confirmState, setConfirmState] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [editingRoom, setEditingRoom] = useState(null)
  const [laboratoryFilter, setLaboratoryFilter] = useState('')
  const fileInputRef = useRef(null)

  const emptyRoomForm = { room_code: '', name: '', building: '', capacity: '', room_tag: '', cross_dept_allowed: false, is_available: true, authorized_subjects: '' }
  const [formData, setFormData] = useState(emptyRoomForm)
  const [editFormData, setEditFormData] = useState(emptyRoomForm)

  // Real subject codes from this department's own uploaded curriculum, so
  // typing into Authorized Subjects can suggest a real code instead of the
  // secretary having to remember or re-type one exactly.
  const [subjectCodes, setSubjectCodes] = useState([])
  useEffect(() => {
    API.get(`/dept/${dept}/subjects`)
      .then(res => setSubjectCodes([...new Set((res.data || []).map(s => s.code))].sort()))
      .catch(() => {})
  }, [dept])

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const rowsPerPage = 10

  const fetchRooms = async () => {
    try {
      setLoading(true)
      const res = await API.get(`/dept/${dept}/rooms`)
      setRooms(res.data)
    } catch (err) {
      console.error("Failed to fetch rooms:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchRooms()
  }, [dept])

  const handleImportExcel = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const formDataUpload = new FormData()
    formDataUpload.append("file", file)
    
    try {
      await API.post(`/dept/${dept}/upload/rooms`, formDataUpload)
      setShowImportModal(false)
      fetchRooms()
      setToast({ type: 'success', message: 'Rooms uploaded.' })
    } catch (err) {
      console.error("Failed to upload excel:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to upload Excel file.') })
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDeleteAll = () => {
    setConfirmState({
      title: `Delete ALL rooms for ${dept}?`,
      message: 'This cannot be undone.',
      requireText: dept,
      confirmLabel: 'Delete All',
      onConfirm: async (typed) => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/rooms`, { data: { confirm: typed } })
          fetchRooms()
          setToast({ type: 'success', message: 'All rooms deleted.' })
        } catch (err) {
          console.error("Failed to delete rooms:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete rooms.') })
        }
      }
    })
  }

  const handleAddRoom = async (e) => {
    e.preventDefault()
    try {
      await API.post(`/dept/${dept}/rooms`, {
        room_code: formData.room_code,
        name: formData.name,
        building: formData.building,
        capacity: parseInt(formData.capacity, 10) || 0,
        room_tag: formData.room_tag.split(',').map(s => s.trim()).filter(Boolean),
        cross_dept_allowed: formData.cross_dept_allowed,
        is_available: formData.is_available,
        authorized_subjects: formData.authorized_subjects.split(',').map(s => s.trim()).filter(Boolean)
      })
      setShowAddModal(false)
      setFormData(emptyRoomForm)
      fetchRooms()
      setToast({ type: 'success', message: `Room "${formData.room_code}" added.` })
    } catch (err) {
      console.error("Failed to add room:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to add room.') })
    }
  }

  const openEditModal = (r) => {
    setEditingRoom(r)
    setEditFormData({
      room_code: r.room_code,
      name: r.name || '',
      building: r.building || '',
      capacity: r.capacity ?? '',
      room_tag: (r.room_tag || []).join(', '),
      cross_dept_allowed: !!r.cross_dept_allowed,
      is_available: r.is_available !== false,
      authorized_subjects: (r.authorized_subjects || []).join(', ')
    })
    setShowEditModal(true)
  }

  const handleEditRoom = async (e) => {
    e.preventDefault()
    try {
      await API.put(`/dept/${dept}/rooms/${editingRoom.room_code}`, {
        name: editFormData.name,
        building: editFormData.building,
        capacity: parseInt(editFormData.capacity, 10) || 0,
        room_tag: editFormData.room_tag.split(',').map(s => s.trim()).filter(Boolean),
        cross_dept_allowed: editFormData.cross_dept_allowed,
        is_available: editFormData.is_available,
        authorized_subjects: editFormData.authorized_subjects.split(',').map(s => s.trim()).filter(Boolean)
      })
      setShowEditModal(false)
      setEditingRoom(null)
      fetchRooms()
      setToast({ type: 'success', message: 'Room updated.' })
    } catch (err) {
      console.error("Failed to update room:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to update room.') })
    }
  }

  const handleDeleteRoom = (r) => {
    setConfirmState({
      title: `Delete room "${r.name || r.room_code}"?`,
      message: 'This cannot be undone.',
      onConfirm: async () => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/rooms/${r.room_code}`)
          fetchRooms()
          setToast({ type: 'success', message: `Room "${r.name || r.room_code}" deleted.` })
        } catch (err) {
          console.error("Failed to delete room:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete room.') })
        }
      }
    })
  }

  // Real room tags vary a lot beyond a simple Lab/Lecture split (gym, court,
  // pool, chemistry_lab, etc.) — the filter options are built from whatever
  // tags actually exist in this department's own room data.
  const roomTagOptions = [...new Set(rooms.flatMap(r => r.room_tag || []))].sort()

  const filteredRooms = rooms.filter(r => {
    if (searchQuery && !r.name.toLowerCase().includes(searchQuery.toLowerCase()) && !r.room_code.toLowerCase().includes(searchQuery.toLowerCase())) return false
    if (laboratoryFilter && !(r.room_tag || []).includes(laboratoryFilter)) return false
    return true
  })

  const totalPages = Math.ceil(filteredRooms.length / rowsPerPage)
  const currentTableData = filteredRooms.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  )

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, laboratoryFilter])

  const handleExport = () => {
    exportToCsv(`${dept}_rooms.csv`, [
      { key: 'room_code', label: 'Code' },
      { key: 'name', label: 'Name' },
      { key: 'capacity', label: 'Capacity' },
      { key: 'building', label: 'Building' },
      { key: 'room_tag', label: 'Room Tags' },
      { key: 'authorized_subjects', label: 'Authorized Subjects' },
    ], filteredRooms)
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Department Rooms</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your rooms here.</p>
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
            Add Room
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
              placeholder="Search Rooms..." 
              className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors"
            />
          </div>
          
          <select
            value={laboratoryFilter}
            onChange={e => setLaboratoryFilter(e.target.value)}
            className="px-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white min-w-[150px] transition-colors"
          >
            <option value="">All Room Types</option>
            {roomTagOptions.map(tag => <option key={tag} value={tag}>{tag}</option>)}
          </select>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wider">Name</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Capacity</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Building</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Room Tags</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Status</th>
                <th className="px-6 py-4 font-semibold tracking-wider text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {loading ? (
                <tr>
                  <td colSpan="6" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    Loading rooms...
                  </td>
                </tr>
              ) : filteredRooms.length === 0 ? (
                <tr>
                  <td colSpan="6" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 bg-gray-50/50 dark:bg-[#1a1a1a]">
                    No data found
                  </td>
                </tr>
              ) : (
                currentTableData.map((d, i) => (
                  <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                    <td className="px-6 py-4 font-medium text-gray-800 dark:text-gray-200">{d.name || d.room_code}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.capacity}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.building}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{(d.room_tag || []).join(', ')}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">Active</td>
                    <td className="px-6 py-4 flex justify-center gap-3">
                      <button onClick={() => openEditModal(d)} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDeleteRoom(d)} className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition">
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
            {filteredRooms.length > 0 
              ? `Showing ${(currentPage - 1) * rowsPerPage + 1} to ${Math.min(currentPage * rowsPerPage, filteredRooms.length)} of ${filteredRooms.length} entries` 
              : 'No entries'}
          </span>
          <div className="flex gap-2">
            <button 
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1 || filteredRooms.length === 0}
              className="bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#333] text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button 
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages || filteredRooms.length === 0}
              className="bg-red-800 dark:bg-red-700 hover:bg-red-900 dark:hover:bg-red-600 text-white text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Import Excel Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Import Rooms Excel</h2>
              <button onClick={() => setShowImportModal(false)} className="px-5 py-2 border border-red-200 text-maroon-800 dark:border-red-900 dark:text-red-400 rounded-lg font-bold hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors text-sm">Close</button>
            </div>
            <div className="p-6">
              <div className="border-2 border-dashed border-red-300 dark:border-red-900/50 rounded-2xl p-10 flex flex-col items-center bg-red-50/50 dark:bg-red-900/5 mb-6">
                <UploadCloud className="w-10 h-10 text-maroon-800 mb-3" />
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-1">Click to Upload</h3>
                <p className="text-sm text-gray-500 mb-4">Excel file (.xlsx)</p>
                <input type="file" accept=".xlsx, .xls" className="hidden" ref={fileInputRef} onChange={handleImportExcel} />
                <button onClick={() => fileInputRef.current?.click()} className="bg-maroon-800 hover:bg-maroon-900 text-white px-6 py-2.5 rounded-lg font-bold shadow-sm transition">
                  Browse Files
                </button>
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Expected columns:</p>
              <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-gray-50 dark:bg-[#222]">
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead className="bg-gray-100 dark:bg-[#333] text-gray-600 dark:text-gray-300">
                    <tr>
                      {['room_code','name','building','capacity','room_tag','cross_dept_allowed','is_available','authorized_subjects'].map(h => (
                        <th key={h} className="p-2 border-r dark:border-[#444] last:border-r-0">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="text-gray-500">
                    <tr>
                      {['R101','Room 101','Main Building','40','lecture_room','FALSE','TRUE',''].map((v,i) => (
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

      {/* Add Room Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-xl w-full max-w-lg border border-gray-200 dark:border-[#333]">
            <div className="flex justify-between items-center p-6 border-b border-gray-200 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add Room</h2>
              <button onClick={() => { setShowAddModal(false); setFormData(emptyRoomForm) }} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddRoom} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Room Code</label>
                  <input required type="text" value={formData.room_code} onChange={e => setFormData({ ...formData, room_code: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. Rm101" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Name</label>
                  <input required type="text" value={formData.name} onChange={e => setFormData({ ...formData, name: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. Room 101" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Building</label>
                  <input type="text" value={formData.building} onChange={e => setFormData({ ...formData, building: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Capacity</label>
                  <input required type="number" min="0" value={formData.capacity} onChange={e => setFormData({ ...formData, capacity: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Room Tags</label>
                  <input type="text" value={formData.room_tag} onChange={e => setFormData({ ...formData, room_tag: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. lecture_room, comp_lab" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Authorized Subjects <span className="text-gray-400 font-normal">— only these subjects may use this room (optional)</span>
                  </label>
                  <input type="text" list="room-subject-codes" value={formData.authorized_subjects} onChange={e => setFormData({ ...formData, authorized_subjects: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. NROTC1, NSTP1" />
                </div>
                <div className="flex items-center gap-2">
                  <input type="checkbox" id="cross_dept_allowed" checked={formData.cross_dept_allowed} onChange={e => setFormData({ ...formData, cross_dept_allowed: e.target.checked })} className="w-4 h-4 accent-red-700" />
                  <label htmlFor="cross_dept_allowed" className="text-sm text-gray-700 dark:text-gray-300">Cross-dept allowed</label>
                </div>
                <div className="flex items-center gap-2">
                  <input type="checkbox" id="is_available" checked={formData.is_available} onChange={e => setFormData({ ...formData, is_available: e.target.checked })} className="w-4 h-4 accent-red-700" />
                  <label htmlFor="is_available" className="text-sm text-gray-700 dark:text-gray-300">Available</label>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-[#333]">
                <button type="button" onClick={() => { setShowAddModal(false); setFormData(emptyRoomForm) }} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#222] rounded-lg transition">Cancel</button>
                <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm">Save Room</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Room Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-xl w-full max-w-lg border border-gray-200 dark:border-[#333]">
            <div className="flex justify-between items-center p-6 border-b border-gray-200 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Edit Room — {editingRoom?.room_code}</h2>
              <button onClick={() => { setShowEditModal(false); setEditingRoom(null) }} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleEditRoom} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Name</label>
                  <input required type="text" value={editFormData.name} onChange={e => setEditFormData({ ...editFormData, name: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Building</label>
                  <input type="text" value={editFormData.building} onChange={e => setEditFormData({ ...editFormData, building: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Capacity</label>
                  <input required type="number" min="0" value={editFormData.capacity} onChange={e => setEditFormData({ ...editFormData, capacity: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Room Tags</label>
                  <input type="text" value={editFormData.room_tag} onChange={e => setEditFormData({ ...editFormData, room_tag: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. lecture_room, comp_lab" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Authorized Subjects <span className="text-gray-400 font-normal">— only these subjects may use this room (optional)</span>
                  </label>
                  <input type="text" list="room-subject-codes" value={editFormData.authorized_subjects} onChange={e => setEditFormData({ ...editFormData, authorized_subjects: e.target.value })} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" placeholder="e.g. NROTC1, NSTP1" />
                </div>
                <div className="flex items-center gap-2">
                  <input type="checkbox" id="edit_cross_dept_allowed" checked={editFormData.cross_dept_allowed} onChange={e => setEditFormData({ ...editFormData, cross_dept_allowed: e.target.checked })} className="w-4 h-4 accent-red-700" />
                  <label htmlFor="edit_cross_dept_allowed" className="text-sm text-gray-700 dark:text-gray-300">Cross-dept allowed</label>
                </div>
                <div className="flex items-center gap-2">
                  <input type="checkbox" id="edit_is_available" checked={editFormData.is_available} onChange={e => setEditFormData({ ...editFormData, is_available: e.target.checked })} className="w-4 h-4 accent-red-700" />
                  <label htmlFor="edit_is_available" className="text-sm text-gray-700 dark:text-gray-300">Available</label>
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-[#333]">
                <button type="button" onClick={() => { setShowEditModal(false); setEditingRoom(null) }} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#222] rounded-lg transition">Cancel</button>
                <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      <datalist id="room-subject-codes">
        {subjectCodes.map(code => <option key={code} value={code} />)}
      </datalist>
    </div>
  )
}
