import { useState, useEffect, useMemo, memo } from 'react'
import API from '../../api'
import { Download, Calendar, Layers, Users, Building } from 'lucide-react'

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

function ScheduleTab({ dept, isGEProvider }) {
  const [runs, setRuns] = useState([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('Overall') // Overall, Block, Faculty, GE-Faculty, Room
  const [filterValue, setFilterValue] = useState('')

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
  const assignments = latestRun?.assignments || []
  // Separate data source — this dept's GE-pool faculty teaching for OTHER
  // departments' blocks. Never merged with `assignments` above.
  const geAssignments = latestRun?.ge_assignments || []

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

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[400px]">
        <div className="text-gray-500 animate-pulse flex flex-col items-center">
          <Calendar className="w-10 h-10 mb-4 opacity-50" />
          Loading Schedule Data...
        </div>
      </div>
    )
  }

  if (!latestRun) {
    return (
      <div className="flex flex-col items-center justify-center h-[400px] text-gray-500 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
        <Calendar className="w-16 h-16 mb-4 opacity-30" />
        <h2 className="text-xl font-semibold text-gray-700 dark:text-gray-300">No Schedule Available</h2>
        <p className="mt-2 text-sm text-gray-500">Please generate a schedule from the Scheduler tab first.</p>
      </div>
    )
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 dark:text-white">Schedule Report</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {latestRun.semester} (Generated {new Date(latestRun.created_at).toLocaleDateString()})
          </p>
        </div>
        <button className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-800 dark:bg-red-700 rounded-lg hover:bg-red-900 dark:hover:bg-red-600 transition shadow-sm">
          <Download className="w-4 h-4" />
          Export
        </button>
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

      {/* Content Area */}
      {activeTab === 'Overall' ? renderTable() : renderCalendar()}

    </div>
  )
}

export default memo(ScheduleTab)
