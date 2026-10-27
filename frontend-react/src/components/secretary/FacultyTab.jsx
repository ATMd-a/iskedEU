import { useState, useEffect, useRef } from 'react'
import API from '../../api'
import { Plus, Download, Trash2, Search, X, Upload, Pencil } from 'lucide-react'
import { exportToCsv } from '../../utils/exportCsv'
import { getErrorMessage } from '../../utils/errorMessage'
import Toast from '../shared/Toast'
import ConfirmDialog from '../shared/ConfirmDialog'
import EditFacultyModal from './EditFacultyModal'

export default function FacultyTab({ dept }) {
  const [faculty, setFaculty] = useState([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState(null)
  const [confirmState, setConfirmState] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  const [showImportModal, setShowImportModal] = useState(false)
  // The Edit modal itself is the Schedule tab's shared EditFacultyModal
  // (same component used in SchedulerFlow.jsx) -- it reads straight off
  // the raw faculty record, so no separate editFormData transform is
  // needed here, just which record is being edited.
  const [editingFaculty, setEditingFaculty] = useState(null)
  const fileInputRef = useRef(null)

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const rowsPerPage = 10

  const fetchFaculty = async () => {
    try {
      setLoading(true)
      const res = await API.get(`/dept/${dept}/faculty`)
      setFaculty(res.data)
    } catch (err) {
      console.error("Failed to fetch faculty:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchFaculty()
  }, [dept])

  const handleImportExcel = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return

    const formDataUpload = new FormData()
    formDataUpload.append("file", file)

    try {
      await API.post(`/dept/${dept}/upload/faculty`, formDataUpload)
      setShowImportModal(false)
      fetchFaculty()
      setToast({ type: 'success', message: 'Faculty uploaded.' })
    } catch (err) {
      console.error("Failed to upload excel:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to upload Excel file.') })
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleDeleteAll = () => {
    setConfirmState({
      title: `Delete ALL faculty for ${dept}?`,
      message: 'This cannot be undone.',
      requireText: dept,
      confirmLabel: 'Delete All',
      onConfirm: async (typed) => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/faculty`, { data: { confirm: typed } })
          fetchFaculty()
          setToast({ type: 'success', message: 'All faculty deleted.' })
        } catch (err) {
          console.error("Failed to delete faculty:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete faculty.') })
        }
      }
    })
  }

  const handleAddFaculty = async (payload) => {
    try {
      await API.post(`/dept/${dept}/faculty`, payload)
      setShowAddModal(false)
      fetchFaculty()
      setToast({ type: 'success', message: `Faculty "${payload?.name || ''}" added.` })
    } catch (err) {
      console.error("Failed to add faculty:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to add faculty.') })
    }
  }

  const openEditModal = (f) => {
    setEditingFaculty(f)
  }

  const handleEditFaculty = async (updated) => {
    try {
      await API.put(`/dept/${dept}/faculty/${editingFaculty.faculty_code}`, updated)
      setEditingFaculty(null)
      fetchFaculty()
      setToast({ type: 'success', message: 'Faculty updated.' })
    } catch (err) {
      console.error("Failed to update faculty:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to update faculty.') })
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
          console.error("Failed to delete faculty:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete faculty.') })
        }
      }
    })
  }

  const filteredFaculty = faculty.filter(f => {
    if (searchQuery && !f.name.toLowerCase().includes(searchQuery.toLowerCase()) && !f.faculty_code.toLowerCase().includes(searchQuery.toLowerCase())) return false
    return true
  })

  const totalPages = Math.ceil(filteredFaculty.length / rowsPerPage)
  const currentTableData = filteredFaculty.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  )

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery])

  const handleExport = () => {
    exportToCsv(`${dept}_faculty.csv`, [
      { key: 'faculty_code', label: 'Code' },
      { key: 'name', label: 'Name' },
      { key: 'current_load', label: 'Current Load' },
      { key: 'max_load', label: 'Units' },
      { key: 'specialization', label: 'Specialization' },
      { key: 'type', label: 'Type' },
    ], filteredFaculty)
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Department Faculty</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your faculty here.</p>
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
            Add Faculty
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
              placeholder="Search Faculty..." 
              className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors"
            />
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wider">Name</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Units</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Specialization</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Status</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Type</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Cross-Department</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Load Status</th>
                <th className="px-6 py-4 font-semibold tracking-wider text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {loading ? (
                <tr>
                  <td colSpan="8" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    Loading faculty...
                  </td>
                </tr>
              ) : filteredFaculty.length === 0 ? (
                <tr>
                  <td colSpan="8" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 bg-gray-50/50 dark:bg-[#1a1a1a]">
                    No data found
                  </td>
                </tr>
              ) : (
                currentTableData.map((d, i) => (
                  <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                    <td className="px-6 py-4 font-medium text-gray-800 dark:text-gray-200">{d.name}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.current_load}/{d.max_load}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{(d.specialization || []).join(', ')}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">Active</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.type}</td>
                    <td className="px-6 py-4">
                      {d.cross_department ? (
                        <span
                          title={d.cross_department_with?.length ? `Also matches: ${d.cross_department_with.join(', ')}` : undefined}
                          className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-400"
                        >
                          Cross-Department
                        </span>
                      ) : (
                        <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      {d.type === 'Full-time' && d.current_load < 18 ? (
                        <span
                          title="Full-time faculty should carry at least 18 units"
                          className="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400"
                        >
                          Under 18 Units
                        </span>
                      ) : (
                        <span className="text-gray-300 dark:text-gray-600 text-xs">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 flex justify-center gap-3">
                      <button onClick={() => openEditModal(d)} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDeleteFaculty(d)} className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition">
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
            {filteredFaculty.length > 0 
              ? `Showing ${(currentPage - 1) * rowsPerPage + 1} to ${Math.min(currentPage * rowsPerPage, filteredFaculty.length)} of ${filteredFaculty.length} entries` 
              : 'No entries'}
          </span>
          <div className="flex gap-2">
            <button 
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1 || filteredFaculty.length === 0}
              className="bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#333] text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button 
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages || filteredFaculty.length === 0}
              className="bg-red-800 dark:bg-red-700 hover:bg-red-900 dark:hover:bg-red-600 text-white text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Import Excel Modal */}
      {showImportModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-xl w-full max-w-md border border-gray-200 dark:border-[#333] p-6">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Import Faculty Excel</h2>
              <button onClick={() => setShowImportModal(false)} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
                  Upload an Excel file containing faculty records.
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

      {/* Add Faculty Modal — the Schedule tab's shared EditFacultyModal in
          create mode, same component SchedulerFlow.jsx uses for its own
          Add Faculty, so this tab's Add and Edit popouts are identical
          instead of Add having its own thinner, separate form. */}
      {showAddModal && (
        <EditFacultyModal
          mode="create"
          faculty={{ faculty_code: '', name: '', specialization: [], type: 'Full-time', max_load: 24, availability: [] }}
          onClose={() => setShowAddModal(false)}
          onSave={handleAddFaculty}
          dept={dept}
        />
      )}

      {/* Edit Faculty Modal — the Schedule tab's shared EditFacultyModal,
          same component SchedulerFlow.jsx uses, so Specialization/Assigned
          Subjects/Type/Load/Availability editing is identical in both
          places instead of this tab having its own thinner copy. */}
      {editingFaculty && (
        <EditFacultyModal
          faculty={editingFaculty}
          onClose={() => setEditingFaculty(null)}
          onSave={handleEditFaculty}
          dept={dept}
        />
      )}
    </div>
  )
}
