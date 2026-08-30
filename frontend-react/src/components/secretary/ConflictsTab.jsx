import { useState, useEffect } from 'react'
import API from '../../api'
import { AlertTriangle, ChevronRight, MessageSquare, Check, RotateCw, AlertCircle } from 'lucide-react'

export default function ConflictsTab({ dept }) {
  const [runs, setRuns] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedConflict, setSelectedConflict] = useState(null)
  const [tabType, setTabType] = useState('Department') // Department vs Cross Department
  
  // Manual Overdrive State
  const [manualFaculty, setManualFaculty] = useState('')
  const [manualRoom, setManualRoom] = useState('')
  const [manualTime, setManualTime] = useState('')
  const [resolving, setResolving] = useState(false)

  useEffect(() => {
    const fetchRuns = async () => {
      try {
        setLoading(true)
        const res = await API.get(`/dept/${dept}/schedule/runs`)
        setRuns(res.data || [])
      } catch (err) {
        console.error("Failed to fetch schedule runs", err)
      } finally {
        setLoading(false)
      }
    }
    fetchRuns()
  }, [dept])

  const latestRun = runs.length > 0 ? runs[0] : null
  const conflicts = latestRun?.conflicts || []
  
  const getSeverity = (reason) => {
    if (!reason) return 'Medium'
    if (reason.toLowerCase().includes('fully booked') || reason.toLowerCase().includes('no alternative')) return 'Critical'
    if (reason.toLowerCase().includes('constraint violation')) return 'High'
    return 'Medium'
  }

  // Grouping logic based on department (mocking logic since conflicts just have blocks and subjects)
  const departmentConflicts = conflicts.filter(c => true) // For now, all in Department
  const crossDepartmentConflicts = [] 
  
  const displayedConflicts = tabType === 'Department' ? departmentConflicts : crossDepartmentConflicts

  const handleResolve = async (conflictId, resolutionOption) => {
    try {
      setResolving(true)
      await API.post(`/dept/${dept}/schedule/resolve`, {
        conflict_id: conflictId,
        resolution: resolutionOption
      })
      alert("Resolution accepted and saved to AI Memory! The AI will learn from this in the next schedule run.")
      // Update local state if needed to mark as resolved visually
      const updatedRuns = [...runs]
      const currentRun = updatedRuns[0]
      const conflictIdx = currentRun.conflicts.findIndex(c => c.id === conflictId)
      if (conflictIdx !== -1) {
        currentRun.conflicts[conflictIdx].resolved = true
        setSelectedConflict({...currentRun.conflicts[conflictIdx]})
      }
      setRuns(updatedRuns)
    } catch (err) {
      console.error("Failed to resolve conflict", err)
      alert("Failed to save resolution.")
    } finally {
      setResolving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[400px]">
        <div className="text-gray-500 animate-pulse flex flex-col items-center">
          <AlertTriangle className="w-10 h-10 mb-4 opacity-50 text-red-500" />
          Loading Conflicts...
        </div>
      </div>
    )
  }

  if (!latestRun) {
    return (
      <div className="flex flex-col items-center justify-center h-[400px] text-gray-500 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
        <AlertTriangle className="w-16 h-16 mb-4 opacity-30 text-red-500" />
        <h2 className="text-xl font-semibold text-gray-700 dark:text-gray-300">No Conflicts Available</h2>
        <p className="mt-2 text-sm text-gray-500">Please generate a schedule from the Scheduler tab first.</p>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300 h-full flex flex-col">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Conflict Resolution</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-2 max-w-2xl leading-relaxed">
          Listed here are the past curriculum records you use for scheduling. You can modify each of the courses per curriculum.
        </p>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 flex-1 items-start">
        
        {/* Left Sidebar */}
        <div className="w-full lg:w-80 flex-shrink-0 flex flex-col gap-4">
          
          {/* Toggles */}
          <div className="flex p-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
            <button 
              onClick={() => setTabType('Department')}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${tabType === 'Department' ? 'bg-red-800 text-white shadow' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-[#222]'}`}
            >
              Department
            </button>
            <button 
              onClick={() => setTabType('Cross Department')}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors ${tabType === 'Cross Department' ? 'bg-red-800 text-white shadow' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-[#222]'}`}
            >
              Cross Department
            </button>
          </div>

          {/* Conflict List */}
          <div className="space-y-3">
            {displayedConflicts.map((conflict, idx) => {
              const severity = getSeverity(conflict.reason)
              const isSelected = selectedConflict?.id === conflict.id
              const isResolved = conflict.resolved
              return (
                <div 
                  key={conflict.id || idx}
                  onClick={() => setSelectedConflict(conflict)}
                  className={`bg-white dark:bg-[#1a1a1a] p-4 rounded-xl border transition-all cursor-pointer shadow-sm group ${isSelected ? 'border-red-500 ring-1 ring-red-500' : 'border-gray-200 dark:border-[#333] hover:border-red-300'}`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-sm">{conflict.subject}-{conflict.block}</h3>
                      <p className="text-xs text-gray-400 mt-1">{isResolved ? 'Resolved' : 'Unassigned'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-full border ${
                        severity === 'Critical' ? 'bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20 dark:border-red-800' : 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-900/20 dark:border-orange-800'
                      }`}>
                        {severity}
                      </span>
                      <ChevronRight className={`w-4 h-4 transition-colors ${isSelected ? 'text-red-500' : 'text-gray-300 group-hover:text-red-400'}`} />
                    </div>
                  </div>
                </div>
              )
            })}
            
            {displayedConflicts.length === 0 && (
              <div className="text-center p-6 text-sm text-gray-500 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
                No conflicts found for this category.
              </div>
            )}
          </div>
        </div>

        {/* Main Panel */}
        <div className="flex-1 w-full bg-white dark:bg-[#1a1a1a] rounded-2xl border border-red-200 dark:border-red-900/30 shadow-sm p-6 relative overflow-hidden">
          {/* Top colored accent line */}
          <div className="absolute top-0 left-0 w-full h-1 bg-red-100 dark:bg-red-900/30"></div>

          {!selectedConflict ? (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 py-20">
              <AlertCircle className="w-12 h-12 mb-4 opacity-30" />
              <p>Select a conflict from the sidebar to view details</p>
            </div>
          ) : (
            <div className="space-y-8 animate-in fade-in slide-in-from-right-4 duration-300">
              
              {/* Main Header */}
              <div className="flex justify-between items-start pb-4 border-b border-gray-100 dark:border-[#222]">
                <div>
                  <h2 className="text-xl font-bold text-gray-900 dark:text-white">{selectedConflict.subject}-{selectedConflict.block}</h2>
                  <p className="text-sm text-gray-500 mt-1">{selectedConflict.resolved ? 'Resolved' : 'Unassigned'}</p>
                </div>
                <span className={`px-3 py-1 text-xs font-bold uppercase tracking-wider rounded-full border ${
                    getSeverity(selectedConflict.reason) === 'Critical' ? 'bg-red-50 text-red-600 border-red-200 dark:bg-red-900/20 dark:border-red-800' : 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-900/20 dark:border-orange-800'
                  }`}>
                    {getSeverity(selectedConflict.reason)}
                </span>
              </div>

              {/* Description */}
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                {selectedConflict.reason}
              </p>

              {/* Violation Detected Box */}
              <div className="bg-red-50 dark:bg-red-900/10 border border-red-100 dark:border-red-900/20 rounded-xl p-5">
                <h4 className="text-xs font-bold text-red-800 dark:text-red-400 uppercase tracking-wider mb-3">Violation Detected</h4>
                <ul className="text-sm text-red-700 dark:text-red-300 space-y-1.5 list-disc pl-4">
                  <li>No alternative available configurations for {selectedConflict.subject} with {selectedConflict.block}</li>
                  <li>Please see AI suggested solutions below to resolve manually.</li>
                </ul>
              </div>

              {/* Current Status Table */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Current Status</h4>
                <div className="border border-gray-200 dark:border-[#333] rounded-xl overflow-hidden">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#222]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Specialization</th>
                        <th className="px-4 py-3 font-semibold">Block Size</th>
                        <th className="px-4 py-3 font-semibold">Room Required</th>
                        <th className="px-4 py-3 font-semibold">Open Timeslots</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333] bg-white dark:bg-[#1a1a1a]">
                      <tr>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{selectedConflict.details?.specialization || 'N/A'}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{selectedConflict.details?.block_size || '35 Students'}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{selectedConflict.details?.room_required || 'N/A'}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400 whitespace-pre-line">
                          {selectedConflict.details?.open_timeslots || 'TTH 10:30-12:00\nMW 14:30-16:00\nF 08:00-11:00'}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* AI Solutions */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">AI Suggested Solutions</h4>
                <div className="space-y-4">
                  {selectedConflict.resolutions?.options?.map((opt, idx) => (
                    <div key={idx} className="border border-gray-200 dark:border-[#333] rounded-xl p-5 hover:border-red-200 dark:hover:border-red-900/50 transition-colors relative">
                      {idx === 0 && (
                        <div className="absolute top-4 right-4 px-2 py-0.5 text-[10px] font-bold text-red-600 bg-red-50 border border-red-200 rounded-full dark:bg-red-900/20 dark:text-red-400 dark:border-red-800">
                          Recommended
                        </div>
                      )}
                      <h5 className="text-xs font-semibold text-gray-500 mb-1">Option {idx + 1}</h5>
                      <h3 className="text-base font-bold text-gray-900 dark:text-white mb-3">{opt.title}</h3>
                      
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-4 text-sm text-gray-600 dark:text-gray-400">
                        <div>
                          <span className="block text-xs text-gray-400 mb-0.5">Confidence</span>
                          <span className="font-medium text-gray-800 dark:text-gray-200 capitalize">{opt.confidence}</span>
                        </div>
                        <div className="col-span-2">
                          <span className="block text-xs text-gray-400 mb-0.5">Details</span>
                          <span className="font-medium text-gray-800 dark:text-gray-200">{opt.description}</span>
                        </div>
                      </div>

                      <div className="flex justify-between items-end mt-4 pt-4 border-t border-gray-100 dark:border-[#333]">
                        <p className="text-xs text-gray-500 max-w-[70%]">
                          {opt.trade_offs}
                        </p>
                        <button 
                          onClick={() => handleResolve(selectedConflict.id, opt)}
                          disabled={resolving || selectedConflict.resolved}
                          className="px-6 py-2 text-sm font-bold text-white bg-red-800 rounded-lg hover:bg-red-900 transition-colors shadow-sm disabled:opacity-50"
                        >
                          {selectedConflict.resolved ? 'Accepted' : 'Accept'}
                        </button>
                      </div>
                    </div>
                  ))}
                  
                  {(!selectedConflict.resolutions || !selectedConflict.resolutions.options || selectedConflict.resolutions.options.length === 0) && (
                    <div className="text-sm text-gray-500 border border-dashed border-gray-300 dark:border-[#444] rounded-xl p-6 text-center">
                      No AI solutions generated for this conflict.
                    </div>
                  )}
                </div>
              </div>

              {/* Manual Overdrive */}
              <div className="pt-6 border-t border-gray-100 dark:border-[#222]">
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-4">Manual Overdrive</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5">Faculty</label>
                    <select className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white"
                      value={manualFaculty} onChange={e => setManualFaculty(e.target.value)}>
                      <option value="">Select Faculty...</option>
                      <option value="Maria Santos">Maria Santos</option>
                      <option value="Juan Dela Cruz">Juan Dela Cruz</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5">Room</label>
                    <select className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white"
                      value={manualRoom} onChange={e => setManualRoom(e.target.value)}>
                      <option value="">Select Room...</option>
                      <option value="CL01">CL01</option>
                      <option value="CL02">CL02</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5">Timeslot</label>
                    <select className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#111] dark:text-white"
                      value={manualTime} onChange={e => setManualTime(e.target.value)}>
                      <option value="">Select Timeslot...</option>
                      <option value="MW 10:30-12:00">MW 10:30-12:00</option>
                      <option value="TTH 10:30-12:00">TTH 10:30-12:00</option>
                    </select>
                  </div>
                </div>
                <button 
                  onClick={() => handleResolve(selectedConflict.id, { title: 'Manual Override', faculty: manualFaculty, room: manualRoom, time: manualTime })}
                  disabled={resolving || !manualFaculty || !manualRoom || !manualTime}
                  className="px-6 py-2.5 text-sm font-bold text-white bg-red-800 rounded-lg hover:bg-red-900 transition-colors shadow-sm disabled:opacity-50 flex items-center gap-2"
                >
                  <RotateCw className="w-4 h-4" />
                  Run Validation Check
                </button>
              </div>

            </div>
          )}
        </div>
      </div>
    </div>
  )
}
