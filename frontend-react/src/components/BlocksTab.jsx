import { useState, useEffect } from 'react'
import API from '../api'
import { Plus, Download, Trash2, Search, X, Pencil } from 'lucide-react'

export default function BlocksTab({ dept }) {
  const [blocks, setBlocks] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddModal, setShowAddModal] = useState(false)
  
  const [formData, setFormData] = useState({
    block_code: '',
    program: '',
    track: '',
    year_level: '',
    semester: '',
    students: '',
    parent_block: ''
  })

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
  }, [dept])

  const handleDeleteAll = async () => {
    if (!window.confirm("Are you sure you want to delete all blocks? This action cannot be undone.")) return;
    try {
      await API.delete(`/dept/${dept}/blocks`)
      fetchBlocks()
    } catch (err) {
      console.error("Failed to delete blocks:", err)
      alert("Failed to delete blocks.")
    }
  }

  const handleAddBlock = async (e) => {
    e.preventDefault()
    try {
      await API.post(`/dept/${dept}/blocks/manual`, formData)
      setShowAddModal(false)
      fetchBlocks()
      setFormData({
        block_code: '',
        program: '',
        track: '',
        year_level: '',
        semester: '',
        students: '',
        parent_block: ''
      })
    } catch (err) {
      console.error("Failed to add block:", err)
      alert("Failed to add block.")
    }
  }

  const filteredBlocks = blocks.filter(b => {
    if (searchQuery && !b.block_code.toLowerCase().includes(searchQuery.toLowerCase()) && !b.program.toLowerCase().includes(searchQuery.toLowerCase())) return false
    return true
  })

  const totalPages = Math.ceil(filteredBlocks.length / rowsPerPage)
  const currentTableData = filteredBlocks.slice(
    (currentPage - 1) * rowsPerPage,
    currentPage * rowsPerPage
  )

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery])

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Department Blocks</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">Manage your blocks here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 mt-4 md:mt-0">
          <button className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-red-800 dark:text-red-400 border border-red-800 dark:border-red-500 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30 transition shadow-sm">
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
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm"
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
                      <button className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 transition">
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 transition">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl shadow-xl w-full max-w-2xl border border-gray-200 dark:border-[#333]">
            <div className="flex justify-between items-center p-6 border-b border-gray-200 dark:border-[#333]">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white">Add Block</h2>
              <button onClick={() => setShowAddModal(false)} className="text-gray-500 hover:text-gray-700 dark:hover:text-gray-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAddBlock} className="p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Block Code</label>
                  <input required type="text" value={formData.block_code} onChange={e => setFormData({...formData, block_code: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Program</label>
                  <input required type="text" value={formData.program} onChange={e => setFormData({...formData, program: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Track</label>
                  <input type="text" value={formData.track} onChange={e => setFormData({...formData, track: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Year Level</label>
                  <input required type="number" value={formData.year_level} onChange={e => setFormData({...formData, year_level: parseInt(e.target.value)})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Semester</label>
                  <input required type="number" value={formData.semester} onChange={e => setFormData({...formData, semester: parseInt(e.target.value)})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Students</label>
                  <input required type="number" value={formData.students} onChange={e => setFormData({...formData, students: parseInt(e.target.value)})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Parent Block</label>
                  <input type="text" value={formData.parent_block} onChange={e => setFormData({...formData, parent_block: e.target.value})} className="w-full px-3 py-2 border border-gray-300 dark:border-[#444] rounded-lg dark:bg-[#111] dark:text-white" />
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3 pt-4 border-t border-gray-200 dark:border-[#333]">
                <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-[#222] rounded-lg transition">Cancel</button>
                <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm">Save Block</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
