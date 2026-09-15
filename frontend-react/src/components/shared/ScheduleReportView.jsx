import { useState, useEffect, useMemo, memo, useRef } from 'react'
import API from '../../api'
import { Download, Calendar, Layers, Users, Building, DoorOpen, ChevronDown } from 'lucide-react'

const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY']

// Class meeting patterns are stored compound (e.g. "MW" meets BOTH Monday
// and Wednesday at the same time) — the calendar grid needs one column per
// real weekday, so each compound code expands to every day it covers.
const DAY_EXPAND = {
  MW: ['MONDAY', 'WEDNESDAY'],
  TTH: ['TUESDAY', 'THURSDAY'],
  F: ['FRIDAY'],
  SAT: ['SATURDAY'],
  SUN: ['SUNDAY'],
}

const TIMES = []
for (let h = 6; h <= 20; h++) {
  TIMES.push(`${h}:00`)
  TIMES.push(`${h}:30`)
}

// Pastel colors for blocks
const COLORS = [
  'bg-red-200 text-red-900 dark:bg-red-900/30 dark:text-red-300',
  'bg-blue-200 text-blue-900 dark:bg-blue-900/30 dark:text-blue-300',
  'bg-green-200 text-green-900 dark:bg-green-900/30 dark:text-green-300',
  'bg-yellow-200 text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-300',
  'bg-purple-200 text-purple-900 dark:bg-purple-900/30 dark:text-purple-300',
  'bg-pink-200 text-pink-900 dark:bg-pink-900/30 dark:text-pink-300',
  'bg-indigo-200 text-indigo-900 dark:bg-indigo-900/30 dark:text-indigo-300',
  'bg-orange-200 text-orange-900 dark:bg-orange-900/30 dark:text-orange-300',
  'bg-teal-200 text-teal-900 dark:bg-teal-900/30 dark:text-teal-300',
]

const getColorForString = (str) => {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash)
  }
  return COLORS[Math.abs(hash) % COLORS.length]
}

/**
 * Pure presentational schedule report — the same view used by both the
 * secretary's Schedule Report tab and the admin's Reports > Schedule tab.
 * Takes already-fetched data as props rather than fetching its own, so an
 * admin view can feed it an all-departments (or department-filtered) run
 * while a secretary view feeds it just their own department's run.
 *
 * `extraFilter` is an optional node rendered alongside the Block/Faculty/
 * Room filter dropdown — the admin view uses this slot for its "which
 * department" dropdown, which doesn't apply to a secretary (already scoped
 * to their own department).
 */
function ScheduleReportView({
  title = 'Schedule Report',
  subtitle = '',
  assignments = [],
  geAssignments = [],
  isGEProvider = false,
  dept = null,       // department to export posters for; export disabled if falsy
  runId = null,
  extraFilter = null,
}) {
  const [activeTab, setActiveTab] = useState('Overall') // Overall, Block, Faculty, GE-Faculty, Room
  const [filterValue, setFilterValue] = useState('')
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [exporting, setExporting] = useState(false)
  const exportMenuRef = useRef(null)

  // Downloads a printable PDF — one page per block or per room, meant to be
  // printed and posted on a classroom wall or a room door, not a spreadsheet.
  const handleExportPosters = async (posterType) => {
    if (!dept || !runId) return
    setShowExportMenu(false)
    setExporting(true)
    try {
      const res = await API.get(`/dept/${dept}/schedule/export/${runId}/posters`, {
        params: { poster_type: posterType },
        responseType: 'blob'
      })
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${dept}_${posterType === 'room' ? 'Room' : 'Block'}_Schedules.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.URL.revokeObjectURL(url)
    } catch (err) {
      console.error('Failed to export posters', err)
      alert('Failed to generate the export. Please try again.')
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    const closeMenu = (e) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target)) setShowExportMenu(false)
    }
    document.addEventListener('mousedown', closeMenu)
    return () => document.removeEventListener('mousedown', closeMenu)
  }, [])

  // Extract unique values for dropdowns
  const blocks = useMemo(() => [...new Set(assignments.map(a => a.block))].sort(), [assignments])
  const faculties = useMemo(() => [...new Set(assignments.map(a => a.faculty))].sort(), [assignments])
  const geFaculties = useMemo(() => [...new Set(geAssignments.map(a => a.faculty))].sort(), [geAssignments])
  const rooms = useMemo(() => [...new Set(assignments.map(a => a.room))].sort(), [assignments])

  // Set default filter value when tab changes
  useEffect(() => {
    if (activeTab === 'Block' && blocks.length > 0) setFilterValue(blocks[0])
    if (activeTab === 'Faculty' && faculties.length > 0) setFilterValue(faculties[0])
    if (activeTab === 'GE-Faculty' && geFaculties.length > 0) setFilterValue(geFaculties[0])
    if (activeTab === 'Room' && rooms.length > 0) setFilterValue(rooms[0])
  }, [activeTab, assignments.length, geAssignments.length])

  // Filter assignments based on active tab
  let filteredAssignments = assignments
  if (activeTab === 'Block' && filterValue) {
    filteredAssignments = assignments.filter(a => a.block === filterValue)
  } else if (activeTab === 'Faculty' && filterValue) {
    filteredAssignments = assignments.filter(a => a.faculty === filterValue)
  } else if (activeTab === 'GE-Faculty' && filterValue) {
    filteredAssignments = geAssignments.filter(a => a.faculty === filterValue)
  } else if (activeTab === 'Room' && filterValue) {
    filteredAssignments = assignments.filter(a => a.room === filterValue)
  }

  const parseTime = (timeStr) => {
    // timeStr format: "MW 7:30-9:00" — the first token is a compound day
    // code (MW/TTH/F/SAT/SUN), not a single weekday.
    if (!timeStr) return null
    const parts = timeStr.split(' ')
    if (parts.length !== 2) return null
    const code = parts[0].toUpperCase()
    const days = DAY_EXPAND[code] || [code]
    const [start, end] = parts[1].split('-')

    const timeToRow = (t) => {
      const [h, m] = t.split(':').map(Number)
      return (h - 6) * 2 + (m >= 30 ? 2 : 1)
    }

    return {
      days,
      startRow: timeToRow(start) + 1, // +1 because row 1 is header
      endRow: timeToRow(end) + 1
    }
  }

  const gridLines = useMemo(() => (
    TIMES.map((_, i) => (
      DAYS.map((_, j) => (
        <div
          key={`grid-${i}-${j}`}
          className="border-r border-b border-gray-100 dark:border-[#222]"
          style={{ gridColumn: j + 2, gridRow: i + 2 }}
        />
      ))
    ))
  ), [])

  const renderCalendar = () => {
    return (
      <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-white dark:bg-[#1a1a1a]">
        <div
          className="min-w-[800px]"
          style={{
            display: 'grid',
            gridTemplateColumns: '80px repeat(6, 1fr)',
            gridTemplateRows: `50px repeat(${TIMES.length}, 40px)`
          }}
        >
          {/* Header */}
          <div className="border-b border-r border-gray-200 dark:border-[#333] flex items-center justify-center font-bold text-xs text-gray-500">TIME</div>
          {DAYS.map((day, i) => (
            <div key={day} className="border-b border-r border-gray-200 dark:border-[#333] flex items-center justify-center font-bold text-xs text-gray-700 dark:text-gray-300 uppercase">
              {day}
            </div>
          ))}

          {/* Time Labels (Left Column) */}
          {TIMES.map((time, i) => (
            <div
              key={time}
              className="border-r border-b border-gray-100 dark:border-[#222] flex items-start justify-center pt-2 text-xs text-gray-500"
              style={{ gridColumn: 1, gridRow: i + 2 }}
            >
              {time}
            </div>
          ))}

          {/* Grid Lines */}
          {gridLines}

          {/* Events */}
          {filteredAssignments.flatMap((event, idx) => {
            const parsed = parseTime(event.time)
            if (!parsed) return []

            const colorClass = getColorForString(event.subject)

            return parsed.days.map(day => {
              const dayCol = DAYS.indexOf(day) + 2
              if (dayCol < 2) return null

              return (
                <div
                  key={`${idx}-${day}`}
                  className={`m-[2px] p-2 rounded text-xs leading-tight shadow-sm flex flex-col justify-start overflow-hidden ${colorClass}`}
                  style={{
                    gridColumn: dayCol,
                    gridRow: `${parsed.startRow} / ${parsed.endRow}`,
                    zIndex: 10
                  }}
                >
                  <div className="font-bold truncate">{event.block} - {event.subject}</div>
                  <div className="opacity-80 truncate">{event.faculty}</div>
                  <div className="opacity-80 truncate">{event.room}</div>
                  <div className="text-red-700 dark:text-red-400 font-bold mt-1 truncate">{event.block}</div>
                </div>
              )
            })
          })}
        </div>
      </div>
    )
  }

  const renderTable = () => {
    return (
      <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-gray-500 dark:text-gray-400 uppercase bg-gray-50 dark:bg-[#222] border-b border-gray-200 dark:border-[#333]">
              <tr>
                <th className="px-6 py-4 font-semibold tracking-wider">Block</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Subject</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Faculty</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Room</th>
                <th className="px-6 py-4 font-semibold tracking-wider">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-[#333]">
              {filteredAssignments.map((a, i) => (
                <tr key={i} className="hover:bg-gray-50 dark:hover:bg-[#222] transition-colors">
                  <td className="px-6 py-4 font-bold text-gray-800 dark:text-gray-200">{a.block}</td>
                  <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{a.subject}</td>
                  <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{a.faculty}</td>
                  <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{a.room}</td>
                  <td className="px-6 py-4 text-gray-600 dark:text-gray-400">{a.time}</td>
                </tr>
              ))}
              {filteredAssignments.length === 0 && (
                <tr>
                  <td colSpan="5" className="px-6 py-12 text-center text-gray-500">No assignments found.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">{title}</h1>
          {subtitle && <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>}
        </div>
        <div className="relative" ref={exportMenuRef}>
          <button
            onClick={() => setShowExportMenu(v => !v)}
            disabled={exporting || !dept}
            title={!dept ? 'Select a single department to export' : undefined}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            {exporting ? 'Generating...' : 'Export'}
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {showExportMenu && (
            <div className="absolute right-0 mt-2 w-64 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-lg z-20 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
              <button
                onClick={() => handleExportPosters('block')}
                className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-[#222] transition"
              >
                <Layers className="w-4 h-4 mt-0.5 text-maroon-800 dark:text-red-400 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">Block Schedules (PDF)</div>
                  <div className="text-xs text-gray-500 mt-0.5">One page per block — for posting on classroom walls</div>
                </div>
              </button>
              <button
                onClick={() => handleExportPosters('room')}
                className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-[#222] transition border-t border-gray-100 dark:border-[#333]"
              >
                <DoorOpen className="w-4 h-4 mt-0.5 text-maroon-800 dark:text-red-400 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">Room Schedules (PDF)</div>
                  <div className="text-xs text-gray-500 mt-0.5">One page per room — for posting on room doors</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Controls: Tabs & Filter */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">

        {/* Sub-Tabs */}
        <div className="bg-white dark:bg-[#1a1a1a] p-1.5 rounded-xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-wrap gap-1">
          <button
            onClick={() => setActiveTab('Overall')}
            className={`flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === 'Overall' ? 'bg-red-800 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-[#222]'
            }`}
          >
            <Calendar className="w-4 h-4" />
            Overall
          </button>
          <button
            onClick={() => setActiveTab('Block')}
            className={`flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === 'Block' ? 'bg-red-800 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-[#222]'
            }`}
          >
            <Layers className="w-4 h-4" />
            Block
          </button>
          <button
            onClick={() => setActiveTab('Faculty')}
            className={`flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === 'Faculty' ? 'bg-red-800 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-[#222]'
            }`}
          >
            <Users className="w-4 h-4" />
            Faculty
          </button>
          {isGEProvider && (
            <button
              onClick={() => setActiveTab('GE-Faculty')}
              className={`flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-colors ${
                activeTab === 'GE-Faculty' ? 'bg-red-800 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-[#222]'
              }`}
            >
              <Users className="w-4 h-4" />
              GE-Faculty
            </button>
          )}
          <button
            onClick={() => setActiveTab('Room')}
            className={`flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-colors ${
              activeTab === 'Room' ? 'bg-red-800 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-[#222]'
            }`}
          >
            <Building className="w-4 h-4" />
            Room
          </button>
        </div>

        <div className="flex items-center gap-3">
          {extraFilter}

          {/* Dropdown Filter */}
          {activeTab !== 'Overall' && (
            <div className="relative">
              <select
                value={filterValue}
                onChange={(e) => setFilterValue(e.target.value)}
                className="appearance-none pl-4 pr-10 py-2.5 text-sm font-medium border border-gray-300 dark:border-[#444] rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#1a1a1a] dark:text-gray-200 shadow-sm min-w-[200px]"
              >
                {activeTab === 'Block' && blocks.map(b => <option key={b} value={b}>{b}</option>)}
                {activeTab === 'Faculty' && faculties.map(f => <option key={f} value={f}>{f}</option>)}
                {activeTab === 'GE-Faculty' && geFaculties.map(f => <option key={f} value={f}>{f}</option>)}
                {activeTab === 'Room' && rooms.map(r => <option key={r} value={r}>{r}</option>)}
                {activeTab === 'Block' && blocks.length === 0 && <option value="">No Blocks Found</option>}
                {activeTab === 'Faculty' && faculties.length === 0 && <option value="">No Faculty Found</option>}
                {activeTab === 'GE-Faculty' && geFaculties.length === 0 && <option value="">No GE Faculty Found</option>}
                {activeTab === 'Room' && rooms.length === 0 && <option value="">No Rooms Found</option>}
              </select>
              <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-gray-500">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Content Area */}
      {activeTab === 'Overall' ? renderTable() : renderCalendar()}

    </div>
  )
}

export default memo(ScheduleReportView)
