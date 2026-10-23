import { useState, useEffect } from 'react'
import API from '../../api'
import { Plus, Download, Trash2, Search, X, Pencil } from 'lucide-react'
import { exportToCsv } from '../../utils/exportCsv'
import { getErrorMessage } from '../../utils/errorMessage'
import Toast from '../shared/Toast'
import ConfirmDialog from '../shared/ConfirmDialog'

export default function BlocksTab({ dept }) {
  const [blocks, setBlocks] = useState([])
  const [loading, setLoading] = useState(true)
  const [toast, setToast] = useState(null)
  const [confirmState, setConfirmState] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [semesterFilter, setSemesterFilter] = useState('all')
  const [showAddModal, setShowAddModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [editingBlock, setEditingBlock] = useState(null)
  const [editFormData, setEditFormData] = useState({ students: '', parent_block: '' })

  // Blocks only make sense against a real curriculum (a block's subjects
  // come entirely from its program's uploaded curriculum) -- so "Add
  // Block" is driven by picking one of THIS department's actual uploaded
  // programs, not free-typing a program code that might not exist. Same
  // auto-generation flow as the Scheduler setup wizard's Blocks step
  // (pick curriculum + year, enter total students, the right number of
  // 40-capped blocks get created automatically) rather than hand-typing
  // one block code at a time.
  const [curricula, setCurricula] = useState([])
  const [curriculaLoading, setCurriculaLoading] = useState(true)
  const [formData, setFormData] = useState({
    program: '',
    track: '',
    year_level: '',
    semester: 1,
    total_students: ''
  })

  const fetchCurricula = async () => {
    try {
      setCurriculaLoading(true)
      const res = await API.get(`/dept/${dept}/programs`)
      setCurricula(res.data || [])
    } catch (err) {
      console.error("Failed to fetch curricula:", err)
    } finally {
      setCurriculaLoading(false)
    }
  }

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const rowsPerPage = 10

  const fetchBlocks = async () => {
    try {
      setLoading(true)
      const res = await API.get(`/dept/${dept}/blocks`)
      setBlocks(res.data)
    } catch (err) {
      console.error("Failed to fetch blocks:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchBlocks()
    fetchCurricula()
  }, [dept])

  const handleDeleteAll = () => {
    // The server requires the department code itself as confirmation —
    // the dialog's typed text is sent through verbatim so a correct
    // request passes on the first try instead of bouncing off a 400.
    setConfirmState({
      title: `Delete ALL blocks for ${dept}?`,
      message: 'This cannot be undone.',
      requireText: dept,
      confirmLabel: 'Delete All',
      onConfirm: async (typed) => {
        setConfirmState(null)
        try {
          await API.delete(`/dept/${dept}/blocks`, { data: { confirm: typed } })
          fetchBlocks()
          setToast({ type: 'success', message: 'All blocks deleted.' })
        } catch (err) {
          console.error("Failed to delete blocks:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete blocks.') })
        }
      }
    })
  }

  const handleAddBlock = async (e) => {
    e.preventDefault()
    try {
      const res = await API.post(`/dept/${dept}/blocks/auto`, {
        program: formData.program,
        track: formData.track,
        year_level: parseInt(formData.year_level, 10),
        semester: parseInt(formData.semester, 10),
        total_students: parseInt(formData.total_students, 10)
      })
      setShowAddModal(false)
      fetchBlocks()
      const createdCount = res.data?.blocks?.length ?? res.data?.created ?? ''
      setFormData({ program: '', track: '', year_level: '', semester: 1, total_students: '' })
      setToast({ type: 'success', message: `Blocks generated for ${formData.program}${createdCount ? ` (${createdCount} created)` : ''}.` })
    } catch (err) {
      console.error("Failed to add block:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to generate blocks.') })
    }
  }

  const openEditModal = (block) => {
    setEditingBlock(block)
    setEditFormData({ students: block.students ?? '', parent_block: block.parent_block || '' })
    setShowEditModal(true)
  }

  const handleEditBlock = async (e) => {
    e.preventDefault()
    try {
      // A block_code isn't unique on its own — the same code has one row
      // per semester (e.g. "BSCRIM-1A" for sem 1 and sem 2), so the
      // semester has to be passed to update the right one.
      await API.put(`/dept/${dept}/blocks/${editingBlock.block_code}`, {
        students: parseInt(editFormData.students, 10) || 0,
        parent_block: editFormData.parent_block
      }, { params: { semester: editingBlock.semester } })
      setShowEditModal(false)
      setEditingBlock(null)
      fetchBlocks()
      setToast({ type: 'success', message: 'Block updated.' })
    } catch (err) {
      console.error("Failed to update block:", err)
      setToast({ type: 'error', message: getErrorMessage(err, 'Failed to update block.') })
    }
  }

  const handleDeleteBlock = (block) => {
    setConfirmState({
      title: `Delete block "${block.block_code}"?`,
      message: `Semester ${block.semester}. This cannot be undone.`,
      onConfirm: async () => {
        setConfirmState(null)
        try {
          // Without the semester this would delete every row sharing
          // that code, wiping both semesters' blocks at once.
          await API.delete(`/dept/${dept}/blocks/${block.block_code}`, { params: { semester: block.semester } })
          fetchBlocks()
          setToast({ type: 'success', message: `Block "${block.block_code}" deleted.` })
        } catch (err) {
          console.error("Failed to delete block:", err)
          setToast({ type: 'error', message: getErrorMessage(err, 'Failed to delete block.') })
        }
      }
    })
  }

  const filteredBlocks = blocks.filter(b => {
    if (searchQuery && !b.block_code.toLowerCase().includes(searchQuery.toLowerCase()) && !b.program.toLowerCase().includes(searchQuery.toLowerCase())) return false
    if (semesterFilter !== 'all' && String(b.semester) !== semesterFilter) return false
    return true
  })

  const totalPages = Math.ceil(filteredBlocks.length / rowsPerPage)
  const currentTableData = filteredBlocks.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  )

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, semesterFilter])

  const handleExport = () => {
    exportToCsv(`${dept}_blocks.csv`, [
      { key: 'block_code', label: 'Code' },
      { key: 'program', label: 'Program' },
      { key: 'track', label: 'Track' },
      { key: 'year_level', label: 'Year' },
      { key: 'semester', label: 'Semester' },
      { key: 'students', label: 'Students' },
      { key: 'parent_block', label: 'Parent Block' },
    ], filteredBlocks)
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <ConfirmDialog open={!!confirmState} {...confirmState} onCancel={() => setConfirmState(null)} />
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Department Blocks</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your blocks here.</p>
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
            onClick={() => {
              if (curricula.length === 0) {
                setToast({ type: 'error', message: 'Upload a curriculum first — blocks are generated from an uploaded program, not entered freely.' })
                return
              }
              setFormData({ program: curricula[0].program_code, track: '', year_level: '', semester: 1, total_students: '' })
              setShowAddModal(true)
            }}
            disabled={curriculaLoading || curricula.length === 0}
            title={curricula.length === 0 ? 'Upload a curriculum first' : undefined}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4" />
            Add Block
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
              placeholder="Search Blocks..."
              className="w-full pl-9 pr-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors"
            />
          </div>
          <select
            value={semesterFilter}
            onChange={(e) => setSemesterFilter(e.target.value)}
            className="px-4 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white transition-colors"
          >
            <option value="all">All Semesters</option>
            <option value="1">Semester 1</option>
            <option value="2">Semester 2</option>
          </select>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wider">Code</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Program</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Track</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Year</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Semester</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Students</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Parent Block</th>
                <th className="px-6 py-4 font-semibold tracking-wider text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {loading ? (
                <tr>
                  <td colSpan="8" className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                    Loading blocks...
                  </td>
                </tr>
              ) : filteredBlocks.length === 0 ? (
                <tr>
                  <td colSpan="8" className="px-6 py-12 text-center text-gray-500 dark:text-gray-400 bg-gray-50/50 dark:bg-[#1a1a1a]">
                    No data found
                  </td>
                </tr>
              ) : (
                currentTableData.map((d, i) => (
                  <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                    <td className="px-6 py-4 font-medium text-gray-800 dark:text-gray-200">{d.block_code}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.program}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.track}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.year_level}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.semester}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.students}</td>
                    <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{d.parent_block}</td>
                    <td className="px-6 py-4 flex justify-center gap-3">
                      <button onClick={() => openEditModal(d)} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button onClick={() => handleDeleteBlock(d)} className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition">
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
            {filteredBlocks.length > 0
              ? `Showing ${(currentPage - 1) * rowsPerPage + 1} to ${Math.min(currentPage * rowsPerPage, filteredBlocks.length)} of ${filteredBlocks.length} entries`
              : 'No entries'}
          </span>
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1 || filteredBlocks.length === 0}
              className="bg-white dark:bg-[#222] border border-gray-300 dark:border-[#444] text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#333] text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Previous
            </button>
            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage >= totalPages || filteredBlocks.length === 0}
              className="bg-red-800 dark:bg-red-700 hover:bg-red-900 dark:hover:bg-red-600 text-white text-xs font-medium px-4 py-2 rounded-lg transition shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Add Block Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add a Block</h2>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowAddModal(false)}
                  className="px-5 py-2 border border-gray-300 dark:border-gray-600 rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222] transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleAddBlock}
                  className="px-5 py-2 bg-maroon-800 hover:bg-maroon-900 text-white rounded-lg font-bold shadow-sm transition-colors"
                >
                  Save
                </button>
              </div>
            </div>

            <form onSubmit={handleAddBlock} className="p-8">
              <p className="text-xs text-gray-400 mb-6 -mt-2">
                Enter how many students are enrolled for this program/year — blocks are created automatically, capped at 40 students each.
              </p>
              <div className="grid grid-cols-2 gap-6">
                <div className="col-span-2">
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Curriculum</label>
                  <select
                    required
                    value={formData.program}
                    onChange={e => setFormData({ ...formData, program: e.target.value, year_level: '' })}
                    className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white"
                  >
                    {curricula.map(c => (
                      <option key={c.program_code} value={c.program_code}>{c.program_code}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Year Level</label>
                  <select
                    required
                    value={formData.year_level}
                    onChange={e => setFormData({ ...formData, year_level: e.target.value })}
                    className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white"
                  >
                    <option value="" disabled>Select year</option>
                    {(() => {
                      const prog = curricula.find(c => c.program_code === formData.program)
                      const years = [1, 2, 3, 4, 5].filter(y => (prog?.subjects || []).some(s => s.year === y))
                      return years.map(y => (
                        <option key={y} value={y}>{y}{y === 1 ? 'st' : y === 2 ? 'nd' : y === 3 ? 'rd' : 'th'} year</option>
                      ))
                    })()}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Semester</label>
                  <select
                    required
                    value={formData.semester}
                    onChange={e => setFormData({ ...formData, semester: e.target.value })}
                    className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white"
                  >
                    <option value={1}>Semester 1</option>
                    <option value={2}>Semester 2</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Track</label>
                  <input type="text" placeholder="Optional, e.g. SE" value={formData.track} onChange={e => setFormData({ ...formData, track: e.target.value })} className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Total Students</label>
                  <input required type="number" min="1" placeholder="e.g. 120" value={formData.total_students} onChange={e => setFormData({ ...formData, total_students: e.target.value })} className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white" />
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Block Modal */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-gray-100 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Edit Block — {editingBlock?.block_code}</h2>
              <button onClick={() => { setShowEditModal(false); setEditingBlock(null) }} className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleEditBlock} className="p-8 space-y-6">
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Number of Students</label>
                <input required type="number" min="0" value={editFormData.students} onChange={e => setEditFormData({ ...editFormData, students: e.target.value })} className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white" />
              </div>
              <div>
                <label className="block text-sm font-bold text-gray-700 dark:text-gray-300 mb-2">Parent Block</label>
                <input type="text" placeholder="Optional — links this block to another" value={editFormData.parent_block} onChange={e => setEditFormData({ ...editFormData, parent_block: e.target.value })} className="w-full p-4 bg-gray-50 dark:bg-[#222] border border-gray-200 dark:border-[#333] rounded-xl focus:ring-2 focus:ring-red-500 focus:border-red-500 outline-none transition-all dark:text-white" />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => { setShowEditModal(false); setEditingBlock(null) }} className="px-5 py-2 border border-gray-300 dark:border-gray-600 rounded-lg font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">Cancel</button>
                <button type="submit" className="px-5 py-2 bg-maroon-800 hover:bg-maroon-900 text-white rounded-lg font-bold shadow-sm transition-colors">Save</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
