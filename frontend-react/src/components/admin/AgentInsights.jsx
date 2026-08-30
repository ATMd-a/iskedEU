import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'

function ConfidenceBadge({ level }) {
  const colors = {
    high: 'bg-green-100 text-green-800',
    medium: 'bg-yellow-100 text-yellow-800',
    low: 'bg-red-100 text-red-800',
  }
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ml-2 ${colors[level] || 'bg-gray-100 text-gray-600'}`}>
      {level}
    </span>
  )
}

export default function AgentInsights({ data }) {
  const [showTrace, setShowTrace] = useState(false)

  const brief = data?.scheduling_brief || {}
  const reflection = data?.reflection || {}
  const resolutions = data?.resolved_conflicts || data?.conflict_resolutions || []
  const trace = (data?.trace || []).filter(t =>
    ['ANNOUNCE', 'BID_SUBMITTED', 'CNP_WINNER_SELECTED'].includes(t.event)
  )

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-maroon-700">🤖 AI Agent Insights</h2>

      {/* Scheduling Brief */}
      <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <h3 className="font-semibold text-blue-800 mb-2">🧭 Orchestrator — Scheduling Brief</h3>
        <p className="text-sm text-blue-700">{brief.brief || brief.summary || 'No brief available.'}</p>
        {brief.bottlenecks?.length > 0 && (
          <ul className="mt-2 space-y-1">
            {brief.bottlenecks.map((b, i) => (
              <li key={i} className="text-sm text-orange-700">⚠️ {b}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Reflection */}
      <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
        <h3 className="font-semibold text-purple-800 mb-2">🔎 Reflection Agent — Post-Run Review</h3>
        <p className="text-sm text-purple-700">{reflection.summary || 'No reflection available.'}</p>
        {reflection.flags?.length > 0 && (
          <ul className="mt-2 space-y-1">
            {reflection.flags.map((f, i) => (
              <li key={i} className="text-sm text-red-700">🚩 {f}</li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-sm text-purple-700">
          <strong>Second-pass suggested:</strong> {reflection.refinement_suggested ? '✅ Yes' : '❌ No'}
        </p>
        {reflection.refinement_targets?.length > 0 && (
          <p className="text-sm text-purple-700 mt-1">
            <strong>Targets:</strong> {reflection.refinement_targets.join(', ')}
          </p>
        )}
      </div>

      {/* Conflict Resolutions */}
      <div>
        <h3 className="font-semibold text-gray-700 mb-2">🧩 Conflict Resolution Suggestions</h3>
        {resolutions.length === 0 ? (
          <p className="text-sm text-gray-400 italic">No conflicts this run.</p>
        ) : resolutions.map((r, i) => (
          <div key={i} className="border border-gray-200 rounded-lg p-4 mb-3 bg-white">
            <div className="font-medium text-gray-800">
              {r.conflict?.block} — {r.conflict?.subject}
            </div>
            <div className="text-xs text-gray-400 mb-3">
              reason: {r.conflict?.reason} ({r.source})
            </div>
            {(r.options || []).map((o, j) => (
              <div key={j} className="border-l-4 border-maroon-200 pl-3 mb-2">
                <div className="flex items-center">
                  <span className="font-medium text-sm">{o.title}</span>
                  <ConfidenceBadge level={o.confidence} />
                </div>
                <p className="text-sm text-gray-600 mt-1">{o.description}</p>
                <p className="text-xs text-gray-400 italic mt-1">Trade-off: {o.trade_offs}</p>
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Trace Log */}
      <div>
        <button
          onClick={() => setShowTrace(!showTrace)}
          className="flex items-center gap-2 text-sm text-gray-600 hover:text-maroon-600 transition"
        >
          {showTrace ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          📜 Agent Reasoning Log ({trace.length} events)
        </button>
        {showTrace && (
          <div className="mt-2 bg-gray-900 rounded-lg p-4 max-h-96 overflow-y-auto font-mono text-xs space-y-1">
            {trace.length === 0 ? (
              <div className="text-gray-400">No events recorded.</div>
            ) : trace.map((t, i) => {
              if (t.event === 'ANNOUNCE')
                return <div key={i} className="text-cyan-400">📢 {t.block} needs {t.subject} (priority: {t.priority})</div>
              if (t.event === 'BID_SUBMITTED')
                return <div key={i} className="text-green-400">🙋 {t.faculty_name} bid on {t.subject} — utility {t.utility}</div>
              if (t.event === 'CNP_WINNER_SELECTED')
                return <div key={i} className="text-yellow-400 font-bold">🏆 {t.faculty_name} won {t.subject} for {t.block}</div>
              return null
            })}
          </div>
        )}
      </div>
    </div>
  )
}