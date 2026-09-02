import { useState, useMemo, memo } from 'react'

// Class meeting patterns are stored compound (a subject on "MW" meets
// BOTH Monday and Wednesday at the same time). For list-style display
// that's a fine compact label, but pivot grids (Faculty/Room/Block) need
// one column per real weekday, or two classes on Monday and Wednesday
// look like they're crammed into a single "MW" column.
const DAY_EXPAND = {
  MW: ['MONDAY', 'WEDNESDAY'],
  TTH: ['TUESDAY', 'THURSDAY'],
  F: ['FRIDAY'],
  SAT: ['SATURDAY'],
  SUN: ['SUNDAY'],
}
const DAY_ORDER = { MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6, SUNDAY: 7 }
const DAY_LABEL = {
  MONDAY: 'Monday', TUESDAY: 'Tuesday', WEDNESDAY: 'Wednesday',
  THURSDAY: 'Thursday', FRIDAY: 'Friday', SATURDAY: 'Saturday', SUNDAY: 'Sunday',
}

function splitTime(timeStr) {
  const parts = (timeStr || '').trim().split(' ')
  return parts.length >= 2 ? [parts[0], parts.slice(1).join(' ')] : [timeStr, '']
}

// Human-readable day label for the Full Schedule list (keeps one row per
// assignment — e.g. "Monday & Wednesday" — rather than splitting rows).
function dayLabel(code) {
  const days = DAY_EXPAND[code] || [code]
  return days.map(d => DAY_LABEL[d] || d).join(' & ')
}

// Builds the sorted list of real-weekday columns (e.g. "MONDAY 07:30-09:00")
// used by the pivot grids, expanding every compound day code it finds.
function getDaySlots(assignments) {
  const seen = new Map()
  assignments.forEach(a => {
    const [code, time] = splitTime(a.time)
    const days = DAY_EXPAND[code] || [code]
    days.forEach(day => {
      const key = `${day} ${time}`
      if (!seen.has(key)) seen.set(key, { key, day, time })
    })
  })
  return [...seen.values()].sort((a, b) => {
    const byDay = (DAY_ORDER[a.day] || 9) - (DAY_ORDER[b.day] || 9)
    return byDay !== 0 ? byDay : a.time.localeCompare(b.time)
  })
}

// Maps each assignment onto every real-weekday column it occupies (one
// entry per expanded day, so an MW class appears under both Monday and
// Wednesday).
function buildPivot(assignments, groupField) {
  const byGroup = {}
  assignments.forEach(a => {
    const [code, time] = splitTime(a.time)
    const days = DAY_EXPAND[code] || [code]
    const group = a[groupField]
    if (!byGroup[group]) byGroup[group] = {}
    days.forEach(day => {
      byGroup[group][`${day} ${time}`] = a
    })
  })
  return byGroup
}

const FullTable = memo(function FullTable({ assignments, conflicts }) {
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-maroon-500 text-white">
            <tr>
              {['Block', 'Subject', 'Faculty', 'Room', 'Day', 'Time'].map(h => (
                <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {assignments.length === 0 ? (
              <tr><td colSpan={6} className="text-center py-6 text-gray-400">No assignments yet.</td></tr>
            ) : assignments.map((a, i) => {
              const [code, time] = splitTime(a.time)
              return (
                <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="px-3 py-2 font-medium text-maroon-600">{a.block}</td>
                  <td className="px-3 py-2">{a.subject}</td>
                  <td className="px-3 py-2">{a.faculty}</td>
                  <td className="px-3 py-2">{a.room}</td>
                  <td className="px-3 py-2">{dayLabel(code)}</td>
                  <td className="px-3 py-2">{time}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {conflicts && conflicts.length > 0 && (
        <div className="mt-4">
          <h4 className="font-semibold text-red-600 mb-2">Conflicts ({conflicts.length})</h4>
          <div className="space-y-1">
            {conflicts.map((c, i) => (
              <div key={i} className="bg-red-50 border border-red-200 rounded px-3 py-2 text-sm text-red-700">
                {JSON.stringify(c)}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
})

// Shared pivot grid used by Faculty / Room / Block views — one row per
// entity, one column per real weekday + time slot.
const PivotTable = memo(function PivotTable({ assignments, groupField, groupLabel, detailFields }) {
  const daySlots = useMemo(() => getDaySlots(assignments), [assignments])
  const byGroup = useMemo(() => buildPivot(assignments, groupField), [assignments, groupField])
  const groups = useMemo(() => Object.keys(byGroup).sort(), [byGroup])

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="text-xs">
        <thead className="bg-maroon-500 text-white">
          <tr>
            <th className="px-3 py-2 text-left font-medium min-w-[140px]">{groupLabel}</th>
            {daySlots.map(slot => (
              <th key={slot.key} className="px-2 py-2 text-center font-medium min-w-[90px]">
                <div>{DAY_LABEL[slot.day] || slot.day}</div>
                <div className="font-normal opacity-80">{slot.time}</div>
              </th>
            ))}
            {daySlots.length === 0 && (
              <th className="px-2 py-2 text-center font-medium">—</th>
            )}
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr><td colSpan={daySlots.length + 1} className="text-center py-6 text-gray-400">No assignments yet.</td></tr>
          ) : groups.map((group, i) => (
            <tr key={group} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="px-3 py-2 font-medium text-maroon-600 text-sm">{group}</td>
              {daySlots.map(slot => {
                const a = byGroup[group][slot.key]
                return (
                  <td key={slot.key} className="px-2 py-1 text-center border-l border-gray-100">
                    {a ? (
                      <div>
                        <div className="font-medium">{a.subject}</div>
                        {detailFields.map(f => (
                          <div key={f} className="text-gray-400">{a[f]}</div>
                        ))}
                      </div>
                    ) : null}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
})

function ScheduleTabs({ assignments = [], conflicts = [] }) {
  const [tab, setTab] = useState('full')
  const tabs = [
    { id: 'full', label: '📋 Full Schedule' },
    { id: 'faculty', label: '👩‍🏫 By Faculty' },
    { id: 'room', label: '🏫 By Room' },
    { id: 'block', label: '🧩 By Block' },
  ]

  return (
    <div>
      <div className="flex border-b border-gray-200 mb-4 overflow-x-auto">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-medium transition border-b-2 -mb-px whitespace-nowrap ${
              tab === t.id
                ? 'border-maroon-500 text-maroon-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'full' && <FullTable assignments={assignments} conflicts={conflicts} />}
      {tab === 'faculty' && (
        <PivotTable assignments={assignments} groupField="faculty" groupLabel="Faculty" detailFields={['block', 'room']} />
      )}
      {tab === 'room' && (
        <PivotTable assignments={assignments} groupField="room" groupLabel="Room" detailFields={['block', 'faculty']} />
      )}
      {tab === 'block' && (
        <PivotTable assignments={assignments} groupField="block" groupLabel="Block" detailFields={['faculty', 'room']} />
      )}
    </div>
  )
}

export default memo(ScheduleTabs)