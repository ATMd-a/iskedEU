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

// "7:30" instead of "19:30" — the grid stores/compares 24-hour time
// internally (see parseTime below) but only ever displays it this way.
const to12Hour = (time24) => {
  const [h, m] = time24.split(':').map(Number)
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:${String(m).padStart(2, '0')}`
}

// Block/Faculty/Room/GE-Faculty views color-code by what KIND of class it
// is — fixed, always the same three buckets and colors.
const CATEGORY_COLORS = {
  'Laboratory': 'bg-orange-200 text-orange-900 dark:bg-orange-900/30 dark:text-orange-300',
  'Lecture': 'bg-yellow-200 text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-300',
  'General Education': 'bg-teal-200 text-teal-900 dark:bg-teal-900/30 dark:text-teal-300',
}
const CATEGORY_LEGEND = [
  { label: 'Laboratory', swatch: 'bg-orange-300 dark:bg-orange-700' },
  { label: 'Lecture', swatch: 'bg-yellow-300 dark:bg-yellow-700' },
  { label: 'General Education', swatch: 'bg-teal-300 dark:bg-teal-700' },
]
const getCategoryColor = (category) => CATEGORY_COLORS[category] || CATEGORY_COLORS['Lecture']

// The Overall view instead color-codes by program/track, since that's the
// dimension that actually matters when you're looking at everything at
// once — the top 3 busiest programs each get their own color, everything
// else is grouped under "Others" so the legend never grows unbounded.
const PROGRAM_PALETTE = [
  'bg-orange-200 text-orange-900 dark:bg-orange-900/30 dark:text-orange-300',
  'bg-yellow-200 text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-300',
  'bg-teal-200 text-teal-900 dark:bg-teal-900/30 dark:text-teal-300',
]
const PROGRAM_SWATCHES = ['bg-orange-300 dark:bg-orange-700', 'bg-yellow-300 dark:bg-yellow-700', 'bg-teal-300 dark:bg-teal-700']
const OTHERS_COLOR = 'bg-blue-200 text-blue-900 dark:bg-blue-900/30 dark:text-blue-300'
const OTHERS_SWATCH = 'bg-blue-300 dark:bg-blue-700'

const TABS = [
  { id: 'Overall', label: 'Overall', icon: Calendar },
  { id: 'Block', label: 'Block', icon: Layers },
  { id: 'Faculty', label: 'Faculty', icon: Users },
  { id: 'Room', label: 'Room', icon: Building },
]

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

  const tabs = isGEProvider ? [...TABS.slice(0, 3), { id: 'GE-Faculty', label: 'GE-Faculty', icon: Users }, TABS[3]] : TABS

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

  // Filter assignments based on active tab — Overall shows everything.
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

  // Overall's program->color assignment: whichever 3 programs show up most
  // in the CURRENT filtered set get their own color; everything else falls
  // under "Others". Recomputed whenever what's on screen changes.
  const programColorMap = useMemo(() => {
    if (activeTab !== 'Overall') return {}
    const counts = {}
    filteredAssignments.forEach(a => {
      const p = a.program || a.block
      if (p) counts[p] = (counts[p] || 0) + 1
    })
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([p]) => p)
    const map = {}
    ranked.slice(0, 3).forEach((p, i) => { map[p] = { color: PROGRAM_PALETTE[i], swatch: PROGRAM_SWATCHES[i] } })
    return { map, hasOthers: ranked.length > 3, topPrograms: ranked.slice(0, 3) }
  }, [filteredAssignments, activeTab])

  const getProgramColor = (program) => programColorMap.map?.[program]?.color || OTHERS_COLOR

  const parseTime = (timeStr) => {
    // timeStr format: "MW 7:30-9:00" — the first token is a compound day
    // code (MW/TTH/F/SAT/SUN), not a single weekday.
    if (!timeStr) return null
    const parts = timeStr.split(' ')
    if (parts.length !== 2) return null
    const code = parts[0].toUpperCase()
    const days = DAY_EXPAND[code] || [code]
    const [start] = parts[1].split('-')

    const timeToRow = (t) => {
      const [h, m] = t.split(':').map(Number)
      return (h - 6) * 2 + (m >= 30 ? 2 : 1)
    }

    return {
      days,
      startRow: timeToRow(start) + 1, // +1 because row 1 is header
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
    // Events are grouped into their starting half-hour slot (not spanned
    // across rows by real duration) — when several classes land in the same
    // day+slot, they stack vertically in that one cell and the row grows to
    // fit all of them, rather than overlapping or being clipped.
    const cells = {}
    filteredAssignments.forEach((event, idx) => {
      const parsed = parseTime(event.time)
      if (!parsed) return
      parsed.days.forEach(day => {
        const dayCol = DAYS.indexOf(day) + 2
        if (dayCol < 2) return
        const key = `${dayCol}-${parsed.startRow}`
        if (!cells[key]) cells[key] = { dayCol, startRow: parsed.startRow, events: [] }
        cells[key].events.push({ ...event, _key: `${idx}-${day}` })
      })
    })

    return (
      <div className="overflow-x-auto bg-white dark:bg-[#1a1a1a]">
        <div
          className="min-w-[800px]"
          style={{
            display: 'grid',
            gridTemplateColumns: '80px repeat(6, 1fr)',
            gridTemplateRows: `50px repeat(${TIMES.length}, minmax(40px, auto))`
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
              {to12Hour(time)}
            </div>
          ))}

          {/* Grid Lines */}
          {gridLines}

          {/* Event stacks — one cell per (day, starting slot), events inside stack vertically */}
          {Object.values(cells).map(cell => (
            <div
              key={`${cell.dayCol}-${cell.startRow}`}
              className="flex flex-col gap-1 p-[2px] relative z-10"
              style={{ gridColumn: cell.dayCol, gridRow: cell.startRow }}
            >
              {cell.events.map(event => {
                const colorClass = activeTab === 'Overall'
                  ? getProgramColor(event.program || event.block)
                  : getCategoryColor(event.category)
                return (
                  <div
                    key={event._key}
                    className={`p-2 rounded text-[11px] leading-tight shadow-sm flex flex-col justify-start overflow-hidden ${colorClass}`}
                  >
                    <div className="font-bold truncate">{event.block}- {event.subject}</div>
                    <div className="opacity-80 truncate">{event.faculty}</div>
                    <div className="opacity-80 truncate">{event.room}</div>
                    <div className="text-red-700 dark:text-red-300 font-bold mt-1 truncate">{event.block}</div>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    )
  }

  const showFilterRow = extraFilter || activeTab !== 'Overall'

  return (
    <div className="max-w-7xl mx-auto space-y-0 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-6">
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

      {/* Folder-style sub-tabs */}
      <div className="flex gap-1 px-1">
        {tabs.map(t => {
          const isActive = activeTab === t.id
          const Icon = t.icon
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={
                isActive
                  ? 'flex items-center gap-2 px-6 py-2.5 text-sm font-bold rounded-t-xl bg-white dark:bg-[#1a1a1a] text-red-800 dark:text-red-400 border-t-4 border-t-red-700 dark:border-t-red-500 border-x border-x-red-200 dark:border-x-red-900/40 border-b-0 relative z-10 -mb-px shadow-sm'
                  : 'flex items-center gap-2 px-6 py-2.5 mt-1 text-sm font-medium rounded-t-xl bg-gray-100 dark:bg-[#181818] text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-[#222] transition-colors'
              }
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          )
        })}
      </div>

      {/* Panel — filter row, calendar grid, legend, all inside one bordered card */}
      <div className="border border-red-200 dark:border-red-900/40 rounded-2xl rounded-tl-none bg-white dark:bg-[#1a1a1a] shadow-sm overflow-hidden relative z-0">
        {showFilterRow && (
          <div className="flex flex-wrap items-center gap-3 p-4 border-b border-gray-100 dark:border-[#222]">
            {extraFilter}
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
        )}

        {renderCalendar()}

        {/* Legend */}
        <div className="flex flex-wrap gap-x-5 gap-y-2 px-4 py-3 border-t border-gray-100 dark:border-[#222] text-xs text-gray-600 dark:text-gray-400">
          {activeTab === 'Overall' ? (
            <>
              {(programColorMap.topPrograms || []).map((p, i) => (
                <div key={p} className="flex items-center gap-1.5">
                  <span className={`w-3 h-3 rounded-sm ${PROGRAM_SWATCHES[i]}`} />
                  {p}
                </div>
              ))}
              {programColorMap.hasOthers && (
                <div className="flex items-center gap-1.5">
                  <span className={`w-3 h-3 rounded-sm ${OTHERS_SWATCH}`} />
                  Others
                </div>
              )}
              {(!programColorMap.topPrograms || programColorMap.topPrograms.length === 0) && (
                <span className="text-gray-400">No classes to show yet.</span>
              )}
            </>
          ) : (
            CATEGORY_LEGEND.map(item => (
              <div key={item.label} className="flex items-center gap-1.5">
                <span className={`w-3 h-3 rounded-sm ${item.swatch}`} />
                {item.label}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

export default memo(ScheduleReportView)
