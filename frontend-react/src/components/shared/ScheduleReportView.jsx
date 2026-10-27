import { useState, useEffect, useMemo, memo, useRef } from 'react'
import API from '../../api'
import { Download, Calendar, Layers, Users, Building, DoorOpen, ChevronDown, LayoutGrid } from 'lucide-react'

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
  // Solo weekday codes -- PE activity subjects can land on any single
  // weekday (once-a-week rule), not just the compound/Friday patterns
  // above, so each needs its own one-day expansion too.
  M: ['MONDAY'],
  T: ['TUESDAY'],
  W: ['WEDNESDAY'],
  TH: ['THURSDAY'],
}

const TIMES = []
for (let h = 6; h <= 20; h++) {
  TIMES.push(`${h}:00`)
  TIMES.push(`${h}:30`)
}

// "7:30" instead of "19:30" — only the Overall view's grid uses this;
// Block/Faculty/Room keep the plain 24-hour-ish labels they always had.
const to12Hour = (time24) => {
  const [h, m] = time24.split(':').map(Number)
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:${String(m).padStart(2, '0')}`
}

// Block/Faculty/Room color by the assignment's real category
// (computed server-side in _assignment_category, admin_router.py /
// dept_router.py) instead of a hash of the subject code — a secretary
// scanning the grid cares whether a class is a Major subject, regular GE,
// or PE/ROTC/NSTP, not that "CS101" always happens to render teal.
const CATEGORY_COLORS = {
  'Major': 'bg-blue-200 text-blue-900 dark:bg-blue-900/30 dark:text-blue-300',
  'General Education': 'bg-green-200 text-green-900 dark:bg-green-900/30 dark:text-green-300',
  'PE/ROTC/NSTP': 'bg-orange-200 text-orange-900 dark:bg-orange-900/30 dark:text-orange-300',
}
const FALLBACK_COLOR = 'bg-gray-200 text-gray-900 dark:bg-gray-700/40 dark:text-gray-300'
const getColorForCategory = (category) => CATEGORY_COLORS[category] || FALLBACK_COLOR

// The Overall view is a different shape entirely: rows are ROOMS, columns
// are grouped by meeting pattern (MW/TTH/F/SAT/SUN, plus the solo weekday
// codes M/T/W/TH that PE's once-a-week rule can produce) and then by the
// actual timeslot boundaries in use, and a class occupies a horizontal
// span of columns matching how long it runs — a room-utilization board,
// not a per-day calendar. Plain outlined cells, no color-coding/legend.
const DAY_GROUP_ORDER = ['MW', 'TTH', 'M', 'T', 'W', 'TH', 'F', 'SAT', 'SUN']
const toMinutes = (t) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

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
 * Overall intentionally looks different from Block/Faculty/Room:
 * Overall uses the newer folder-tab / bordered-panel / legend / auto-height
 * calendar (rows grow when several classes stack into the same slot).
 * Block/Faculty/Room keep the original look — a plain pill tab
 * bar, a calendar where each class spans rows by its real duration, and no
 * legend.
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
  crossDeptAssignments = [], // this dept's faculty teaching another dept's blocks — merged into the Faculty tab only, highlighted
  roomsUsedByOthers = [], // another dept's block placed in one of THIS dept's own rooms — merged into the Room tab only, highlighted
  dept = null,       // department to export posters for; export disabled if falsy
  runId = null,
  extraFilter = null,
}) {
  const [activeTab, setActiveTab] = useState('Overall') // Overall, Block, Faculty, Room
  const [filterValue, setFilterValue] = useState('')
  const [showExportMenu, setShowExportMenu] = useState(false)
  const [exporting, setExporting] = useState(false)
  const exportMenuRef = useRef(null)

  // '' = every block/room, one page each. A specific code = just that one
  // page. Defaults to whatever's currently selected on screen (if the
  // secretary is already looking at one block/room) so the common case —
  // "export the thing I'm looking at" — needs no extra picking, but "All"
  // is always one click away too.
  const [exportBlockTarget, setExportBlockTarget] = useState('')
  const [exportRoomTarget, setExportRoomTarget] = useState('')
  useEffect(() => {
    if (activeTab === 'Block' && filterValue) setExportBlockTarget(filterValue)
    if (activeTab === 'Room' && filterValue) setExportRoomTarget(filterValue)
  }, [activeTab, filterValue])

  const isOverall = activeTab === 'Overall'
  const tabs = TABS

  // Downloads a printable PDF. posterType "block"/"room" + target="" means
  // every block/room, one landscape page each; target=a specific code means
  // just that one page. posterType "overall" ignores target entirely — it's
  // always the whole department, tiled across 4 pages.
  const handleExportPosters = async (posterType, target = '') => {
    if (!dept || !runId) return
    setShowExportMenu(false)
    setExporting(true)
    try {
      const params = { poster_type: posterType }
      if (target) params.target = target
      const res = await API.get(`/dept/${dept}/schedule/export/${runId}/posters`, {
        params, responseType: 'blob'
      })
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }))
      const link = document.createElement('a')
      link.href = url
      const kind = posterType === 'overall' ? 'Overall_Schedule' : (posterType === 'room' ? 'Room' : 'Block')
      link.download = target ? `${dept}_${kind}_${target}.pdf` : `${dept}_${kind}_Schedules.pdf`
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
  const faculties = useMemo(() => [...new Set([...assignments, ...crossDeptAssignments].map(a => a.faculty))].sort(), [assignments, crossDeptAssignments])
  const rooms = useMemo(() => [...new Set([...assignments, ...roomsUsedByOthers].map(a => a.room))].sort(), [assignments, roomsUsedByOthers])

  // Set default filter value when tab changes
  useEffect(() => {
    if (activeTab === 'Block' && blocks.length > 0) setFilterValue(blocks[0])
    if (activeTab === 'Faculty' && faculties.length > 0) setFilterValue(faculties[0])
    if (activeTab === 'Room' && rooms.length > 0) setFilterValue(rooms[0])
  }, [activeTab, assignments.length])

  // Filter assignments based on active tab — Overall shows everything.
  let filteredAssignments = assignments
  if (activeTab === 'Block' && filterValue) {
    filteredAssignments = assignments.filter(a => a.block === filterValue)
  } else if (activeTab === 'Faculty' && filterValue) {
    filteredAssignments = [
      ...assignments.filter(a => a.faculty === filterValue),
      ...crossDeptAssignments.filter(a => a.faculty === filterValue).map(a => ({ ...a, _crossDept: true }))
    ]
  } else if (activeTab === 'Room' && filterValue) {
    filteredAssignments = [
      ...assignments.filter(a => a.room === filterValue),
      ...roomsUsedByOthers.filter(a => a.room === filterValue).map(a => ({ ...a, _roomCrossDept: true }))
    ]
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
      endRow: timeToRow(end) + 1,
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

  // --- Overall: a room-utilization board — one row per room, columns
  // grouped by meeting pattern (MW/TTH/F/SAT/SUN) then by the actual
  // timeslot boundaries in use that day, a class spans however many
  // columns its real duration covers.
  const renderOverallCalendar = () => {
    const groupsPresent = DAY_GROUP_ORDER.filter(g =>
      filteredAssignments.some(a => (a.time || '').split(' ')[0]?.toUpperCase() === g)
    )

    if (groupsPresent.length === 0) {
      return <div className="p-10 text-center text-gray-400 text-sm bg-white dark:bg-[#1a1a1a]">No classes to show yet.</div>
    }

    // Every distinct start/end time within a day-group, shared across all
    // rooms so a class's start/end always lands exactly on a column edge.
    const boundarySets = {}
    const roomSet = new Set()
    filteredAssignments.forEach(a => {
      const [code, range] = (a.time || '').split(' ')
      if (!code || !range || !groupsPresent.includes(code)) return
      const [start, end] = range.split('-')
      if (!start || !end) return
      if (!boundarySets[code]) boundarySets[code] = new Set()
      boundarySets[code].add(start)
      boundarySets[code].add(end)
      if (a.room) roomSet.add(a.room)
    })
    const boundaries = {}
    groupsPresent.forEach(g => {
      boundaries[g] = [...(boundarySets[g] || [])].sort((x, y) => toMinutes(x) - toMinutes(y))
    })
    const rooms = [...roomSet].sort()

    // Flatten every group's sub-columns into one ordered list, remembering
    // each group's offset into that flat space.
    let offset = 0
    const groupInfo = {}
    const flatColumns = []
    groupsPresent.forEach(g => {
      const b = boundaries[g]
      const width = Math.max(b.length - 1, 0)
      groupInfo[g] = { offset, width, boundaries: b }
      for (let i = 0; i < width; i++) flatColumns.push({ group: g, label: to12Hour(b[i]) })
      offset += width
    })

    if (rooms.length === 0 || flatColumns.length === 0) {
      return <div className="p-10 text-center text-gray-400 text-sm bg-white dark:bg-[#1a1a1a]">No classes to show yet.</div>
    }

    const eventsByRoom = {}
    filteredAssignments.forEach(event => {
      const [code, range] = (event.time || '').split(' ')
      if (!code || !range || !groupsPresent.includes(code) || !event.room) return
      const [start, end] = range.split('-')
      const info = groupInfo[code]
      const startIdx = info.boundaries.indexOf(start)
      const endIdx = info.boundaries.indexOf(end)
      if (startIdx < 0 || endIdx <= startIdx) return
      if (!eventsByRoom[event.room]) eventsByRoom[event.room] = []
      eventsByRoom[event.room].push({
        flatStart: info.offset + startIdx,
        span: endIdx - startIdx,
        event,
        timeLabel: `${to12Hour(start)}-${to12Hour(end)}`
      })
    })
    Object.values(eventsByRoom).forEach(list => list.sort((a, b) => a.flatStart - b.flatStart))

    return (
      <div className="overflow-x-auto bg-white dark:bg-[#1a1a1a]">
        <table className="border-collapse text-xs" style={{ minWidth: `${140 + flatColumns.length * 90}px` }}>
          <thead>
            <tr>
              <th rowSpan={2} className="border border-gray-200 dark:border-[#333] px-3 py-2 bg-gray-50 dark:bg-[#222] sticky left-0 z-10 min-w-[130px]"></th>
              {groupsPresent.map(g => (
                <th key={g} colSpan={groupInfo[g].width} className="border border-gray-200 dark:border-[#333] px-2 py-2 bg-gray-50 dark:bg-[#222] font-bold text-gray-700 dark:text-gray-300">
                  {g}
                </th>
              ))}
            </tr>
            <tr>
              {flatColumns.map((col, i) => (
                <th key={i} className="border border-gray-200 dark:border-[#333] px-1 py-1.5 bg-gray-50 dark:bg-[#222] font-normal text-gray-500 dark:text-gray-400 min-w-[90px] whitespace-nowrap">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rooms.map(room => {
              const events = eventsByRoom[room] || []
              const cells = []
              let col = 0
              let ei = 0
              while (col < flatColumns.length) {
                if (ei < events.length && events[ei].flatStart === col) {
                  const e = events[ei]
                  cells.push(
                    <td key={col} colSpan={e.span} className="border border-gray-200 dark:border-[#333] p-1.5 align-top">
                      <div className="leading-tight">
                        <div className="font-bold truncate">{e.event.block}- {e.event.subject}</div>
                        <div className="text-gray-600 dark:text-gray-400 truncate">{e.event.faculty}</div>
                        <div className="text-gray-600 dark:text-gray-400 truncate">{e.event.block}</div>
                        <div className="text-red-700 dark:text-red-400 font-semibold truncate">{e.timeLabel}</div>
                      </div>
                    </td>
                  )
                  col += e.span
                  ei++
                } else {
                  cells.push(<td key={col} className="border border-gray-200 dark:border-[#333]" />)
                  col++
                }
              }
              return (
                <tr key={room}>
                  <td className="border border-gray-200 dark:border-[#333] px-3 py-2 font-bold text-gray-800 dark:text-gray-200 bg-gray-50/50 dark:bg-[#181818] sticky left-0">
                    {room}
                  </td>
                  {cells}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    )
  }

  // --- Block/Faculty/Room: original look — fixed row height,
  // each class spans rows by real duration, colored by category.
  const renderClassicCalendar = () => {
    return (
      <div>
        <div className="flex flex-wrap items-center gap-4 mb-2 text-xs text-gray-600 dark:text-gray-400">
          {Object.entries(CATEGORY_COLORS).map(([label, cls]) => (
            <div key={label} className="flex items-center gap-1.5">
              <span className={`w-3 h-3 rounded-sm ${cls.split(' ').filter(c => c.startsWith('bg-') && !c.includes('dark:')).join(' ')}`} />
              {label}
            </div>
          ))}
        </div>
        <div className="border border-gray-200 dark:border-[#333] rounded-lg overflow-x-auto bg-white dark:bg-[#1a1a1a]">
        <div
          className="min-w-[800px]"
          style={{
            display: 'grid',
            gridTemplateColumns: '80px repeat(6, 1fr)',
            gridTemplateRows: `50px repeat(${TIMES.length}, 40px)`
          }}
        >
          <div className="border-b border-r border-gray-200 dark:border-[#333] flex items-center justify-center font-bold text-xs text-gray-500">TIME</div>
          {DAYS.map((day) => (
            <div key={day} className="border-b border-r border-gray-200 dark:border-[#333] flex items-center justify-center font-bold text-xs text-gray-700 dark:text-gray-300 uppercase">
              {day}
            </div>
          ))}

          {TIMES.map((time, i) => (
            <div
              key={time}
              className="border-r border-b border-gray-100 dark:border-[#222] flex items-start justify-center pt-2 text-xs text-gray-500"
              style={{ gridColumn: 1, gridRow: i + 2 }}
            >
              {time}
            </div>
          ))}

          {gridLines}

          {filteredAssignments.flatMap((event, idx) => {
            const parsed = parseTime(event.time)
            if (!parsed) return []
            const colorClass = getColorForCategory(event.category)

            // Each grid row is a 30-min slot (40px tall). The box below
            // packs up to 4 text lines, which only fits when the event
            // spans at least ~3 rows (1.5hrs) -- a short 30/60-min event
            // showing all 4 unconditionally would overflow the box height
            // and get clipped mid-line by overflow-hidden, which reads as
            // garbled/corrupted text rather than a clean truncation. Show
            // fewer lines the shorter the slot instead.
            const rowSpan = parsed.endRow - parsed.startRow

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
                  {event._crossDept && (
                    <div className="inline-block w-fit mb-0.5 px-1 rounded text-[10px] font-bold bg-amber-400/90 text-amber-950">
                      Teaching for {event.dept}
                    </div>
                  )}
                  {event._roomCrossDept && (
                    <div className="inline-block w-fit mb-0.5 px-1 rounded text-[10px] font-bold bg-purple-400/90 text-purple-950">
                      Used by {event.dept}
                    </div>
                  )}
                  <div className="font-bold truncate">{event.block} - {event.subject}</div>
                  {rowSpan >= 2 && <div className="opacity-80 truncate">{event.faculty}</div>}
                  {rowSpan >= 3 && <div className="opacity-80 truncate">{event.room}</div>}
                </div>
              )
            })
          })}
        </div>
        </div>
      </div>
    )
  }

  const filterDropdown = (
    <div className="relative">
      <select
        value={filterValue}
        onChange={(e) => setFilterValue(e.target.value)}
        className="appearance-none pl-4 pr-10 py-2.5 text-sm font-medium border border-gray-300 dark:border-[#444] rounded-xl focus:outline-none focus:ring-2 focus:ring-red-500 bg-white dark:bg-[#1a1a1a] dark:text-gray-200 shadow-sm min-w-[200px]"
      >
        {activeTab === 'Block' && blocks.map(b => <option key={b} value={b}>{b}</option>)}
        {activeTab === 'Faculty' && faculties.map(f => <option key={f} value={f}>{f}</option>)}
        {activeTab === 'Room' && rooms.map(r => <option key={r} value={r}>{r}</option>)}
        {activeTab === 'Block' && blocks.length === 0 && <option value="">No Blocks Found</option>}
        {activeTab === 'Faculty' && faculties.length === 0 && <option value="">No Faculty Found</option>}
        {activeTab === 'Room' && rooms.length === 0 && <option value="">No Rooms Found</option>}
      </select>
      <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none text-gray-500">
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7"></path></svg>
      </div>
    </div>
  )

  return (
    <div className="max-w-7xl mx-auto animate-in fade-in duration-300">
      {/* Header — same for every tab */}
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
            <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-lg z-20 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
              {/* Block Schedules — All, or one specific block */}
              <div className="px-4 py-3 border-b border-gray-100 dark:border-[#333]">
                <div className="flex items-start gap-3 mb-2">
                  <Layers className="w-4 h-4 mt-0.5 text-maroon-800 dark:text-red-400 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">Block Schedules (PDF)</div>
                    <div className="text-xs text-gray-500 mt-0.5">Landscape timetable grid — one page per block, or just one</div>
                  </div>
                </div>
                <div className="flex gap-2 pl-7">
                  <select
                    value={exportBlockTarget}
                    onChange={(e) => setExportBlockTarget(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-gray-200"
                  >
                    <option value="">All blocks (one page each)</option>
                    {blocks.map(b => <option key={b} value={b}>Just {b}</option>)}
                  </select>
                  <button
                    onClick={() => handleExportPosters('block', exportBlockTarget)}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-red-800 rounded-lg hover:bg-red-900 transition-colors shrink-0"
                  >
                    Download
                  </button>
                </div>
              </div>

              {/* Room Schedules — All, or one specific room */}
              <div className="px-4 py-3 border-b border-gray-100 dark:border-[#333]">
                <div className="flex items-start gap-3 mb-2">
                  <DoorOpen className="w-4 h-4 mt-0.5 text-maroon-800 dark:text-red-400 shrink-0" />
                  <div>
                    <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">Room Schedules (PDF)</div>
                    <div className="text-xs text-gray-500 mt-0.5">Landscape timetable grid — one page per room, or just one</div>
                  </div>
                </div>
                <div className="flex gap-2 pl-7">
                  <select
                    value={exportRoomTarget}
                    onChange={(e) => setExportRoomTarget(e.target.value)}
                    className="flex-1 min-w-0 px-2 py-1.5 text-xs border border-gray-300 dark:border-[#444] rounded-lg bg-white dark:bg-[#111] dark:text-gray-200"
                  >
                    <option value="">All rooms (one page each)</option>
                    {rooms.map(r => <option key={r} value={r}>Just {r}</option>)}
                  </select>
                  <button
                    onClick={() => handleExportPosters('room', exportRoomTarget)}
                    className="px-3 py-1.5 text-xs font-bold text-white bg-red-800 rounded-lg hover:bg-red-900 transition-colors shrink-0"
                  >
                    Download
                  </button>
                </div>
              </div>

              {/* Overall Schedule — a different concept: not one page per
                  block/room, the WHOLE department at once, tiled across 4
                  pages meant to be printed and taped together into one
                  big wall board. No target picker — always everything. */}
              <button
                onClick={() => handleExportPosters('overall')}
                className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-[#222] transition"
              >
                <LayoutGrid className="w-4 h-4 mt-0.5 text-maroon-800 dark:text-red-400 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-gray-800 dark:text-gray-200">Overall Schedule — Big Poster</div>
                  <div className="text-xs text-gray-500 mt-0.5">Whole department, 4 landscape pages to tape together into one board</div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>

      {isOverall ? (
        <>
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

          {/* Panel — filter row + the room x time grid, inside one bordered card */}
          <div className="border border-red-200 dark:border-red-900/40 rounded-2xl rounded-tl-none bg-white dark:bg-[#1a1a1a] shadow-sm overflow-hidden relative z-0">
            {extraFilter && (
              <div className="flex flex-wrap items-center gap-3 p-4 border-b border-gray-100 dark:border-[#222]">
                {extraFilter}
              </div>
            )}

            {renderOverallCalendar()}
          </div>
        </>
      ) : (
        <div className="space-y-6">
          {/* Original pill-style sub-tabs + filter dropdown */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4">
            <div className="bg-white dark:bg-[#1a1a1a] p-1.5 rounded-xl border border-gray-200 dark:border-[#333] shadow-sm flex flex-wrap gap-1">
              {tabs.map(t => {
                const Icon = t.icon
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    className={`flex items-center gap-2 px-6 py-2 rounded-lg text-sm font-medium transition-colors ${
                      activeTab === t.id ? 'bg-red-800 text-white shadow-sm' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-400 dark:hover:bg-[#222]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {t.label}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-3">
              {extraFilter}
              {filterDropdown}
            </div>
          </div>

          {renderClassicCalendar()}
        </div>
      )}
    </div>
  )
}

export default memo(ScheduleReportView)
