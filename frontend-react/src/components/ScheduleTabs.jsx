import { useState } from 'react'

const DAY_ORDER = { MW: 1, TTH: 2, F: 3, SAT: 4, SUN: 5 }

function splitTime(timeStr) {
  const parts = (timeStr || '').trim().split(' ')
  return parts.length >= 2 ? [parts[0], parts.slice(1).join(' ')] : [timeStr, '']
}

function getAllSlots(assignments) {
  const slots = [...new Set(assignments.map(a => a.time))]
  return slots.sort((a, b) => {
    const [dayA, tA] = splitTime(a)
    const [dayB, tB] = splitTime(b)
    if (dayA !== dayB) return (DAY_ORDER[dayA] || 9) - (DAY_ORDER[dayB] || 9)
    return tA.localeCompare(tB)
  })
}

function FullTable({ assignments, conflicts }) {
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-sm">
          <thead className="bg-maroon-500 text-white">
            <tr>
              {['Block','Subject','Faculty','Room','Day','Time'].map(h => (
                <th key={h} className="px-3 py-2 text-left font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {assignments.length === 0 ? (
              <tr><td colSpan={6} className="text-center py-6 text-gray-400">No assignments yet.</td></tr>
            ) : assignments.map((a, i) => {
              const [day, time] = splitTime(a.time)
              return (
                <tr key={i} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
                  <td className="px-3 py-2 font-medium text-maroon-600">{a.block}</td>
                  <td className="px-3 py-2">{a.subject}</td>
                  <td className="px-3 py-2">{a.faculty}</td>
                  <td className="px-3 py-2">{a.room}</td>
                  <td className="px-3 py-2">{day}</td>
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
}

function FacultyTable({ assignments }) {
  const slots = getAllSlots(assignments)
  const byFaculty = {}
  assignments.forEach(a => {
    if (!byFaculty[a.faculty]) byFaculty[a.faculty] = {}
    byFaculty[a.faculty][a.time] = a
  })

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="text-xs">
        <thead className="bg-maroon-500 text-white">
          <tr>
            <th className="px-3 py-2 text-left font-medium min-w-[140px]">Faculty</th>
            {slots.map(s => <th key={s} className="px-2 py-2 text-center font-medium min-w-[80px]">{s}</th>)}
          </tr>
        </thead>
        <tbody>
          {Object.keys(byFaculty).sort().map((faculty, i) => (
            <tr key={faculty} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="px-3 py-2 font-medium text-maroon-600 text-sm">{faculty}</td>
              {slots.map(slot => {
                const a = byFaculty[faculty][slot]
                return (
                  <td key={slot} className="px-2 py-1 text-center border-l border-gray-100">
                    {a ? (
                      <div>
                        <div className="font-medium">{a.subject}</div>
                        <div className="text-gray-400">{a.block}</div>
                        <div className="text-gray-400">{a.room}</div>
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
}

function RoomTable({ assignments }) {
  const slots = getAllSlots(assignments)
  const byRoom = {}
  assignments.forEach(a => {
    if (!byRoom[a.room]) byRoom[a.room] = {}
    byRoom[a.room][a.time] = a
  })

  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="text-xs">
        <thead className="bg-maroon-500 text-white">
          <tr>
            <th className="px-3 py-2 text-left font-medium min-w-[120px]">Room</th>
            {slots.map(s => <th key={s} className="px-2 py-2 text-center font-medium min-w-[80px]">{s}</th>)}
          </tr>
        </thead>
        <tbody>
          {Object.keys(byRoom).sort().map((room, i) => (
            <tr key={room} className={i % 2 === 0 ? 'bg-white' : 'bg-gray-50'}>
              <td className="px-3 py-2 font-medium text-maroon-600 text-sm">{room}</td>
              {slots.map(slot => {
                const a = byRoom[room][slot]
                return (
                  <td key={slot} className="px-2 py-1 text-center border-l border-gray-100">
                    {a ? (
                      <div>
                        <div className="font-medium">{a.subject}</div>
                        <div className="text-gray-400">{a.block}</div>
                        <div className="text-gray-400">{a.faculty}</div>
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
}

export default function ScheduleTabs({ assignments = [], conflicts = [] }) {
  const [tab, setTab] = useState('full')
  const tabs = [
    { id: 'full', label: '📋 Full Schedule' },
    { id: 'faculty', label: '👩‍🏫 By Faculty' },
    { id: 'room', label: '🏫 By Room' },
  ]

  return (
    <div>
      <div className="flex border-b border-gray-200 mb-4">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-medium transition border-b-2 -mb-px ${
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
      {tab === 'faculty' && <FacultyTable assignments={assignments} />}
      {tab === 'room' && <RoomTable assignments={assignments} />}
    </div>
  )
}