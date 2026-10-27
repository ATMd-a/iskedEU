import { useState } from 'react'
import {
  ChevronDown, ChevronUp, Loader2, Sparkles, Bot, Compass, AlertTriangle,
  ScanSearch, Flag, Puzzle, ScrollText, Megaphone, Hand, Trophy, CheckCircle2, XCircle
} from 'lucide-react'
import API from '../../api'

function ConfidenceBadge({ level }) {
  const colors = {
    high: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
    medium: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300',
    low: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  }
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ml-2 ${colors[level] || 'bg-gray-100 text-gray-600 dark:bg-[#333] dark:text-gray-300'}`}>
      {level}
    </span>
  )
}

// Shown wherever an agent's result came from its deterministic fallback
// (core/llm.py's Ollama/OpenAI/Anthropic chain all failed) instead of a
// real LLM call, so this never gets mistaken for genuine AI reasoning.
function FallbackBadge() {
  return (
    <span
      title="All configured AI providers failed — this is a deterministic fallback, not a real AI-generated result."
      className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
    >
      <AlertTriangle className="w-3 h-3" /> Fallback — not AI-generated
    </span>
  )
}

function Generating({ label }) {
  return (
    <p className="text-sm text-gray-500 dark:text-gray-400 italic flex items-center gap-2">
      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
      {label} — this runs a local AI model and can take a couple of minutes.
    </p>
  )
}

function SectionCard({ icon: Icon, iconColor, title, children }) {
  return (
    <div className="bg-white dark:bg-[#1a1a1a] rounded-xl border border-gray-200 dark:border-[#333] p-5 shadow-sm transition-colors duration-300">
      <h3 className="font-semibold text-gray-800 dark:text-gray-100 mb-3 flex items-center gap-2">
        <Icon className={`w-4 h-4 shrink-0 ${iconColor}`} />
        {title}
      </h3>
      {children}
    </div>
  )
}

export default function AgentInsights({ data, onRefresh }) {
  const [showTrace, setShowTrace] = useState(false)
  const [runningSecondPass, setRunningSecondPass] = useState(false)
  const [secondPassResult, setSecondPassResult] = useState(null)
  const [secondPassError, setSecondPassError] = useState(null)

  const brief = data?.scheduling_brief || {}
  const reflection = data?.reflection || {}
  const isGenerating = reflection.status === 'generating'
  const resolutions = data?.resolved_conflicts || data?.conflict_resolutions || []
  const conflictCount = data?.conflicts?.length || 0
  const trace = (data?.trace || []).filter(t =>
    ['ANNOUNCE', 'BID_SUBMITTED', 'CNP_WINNER_SELECTED'].includes(t.event)
  )

  const handleSecondPass = async () => {
    if (!data?.run_id) return
    setRunningSecondPass(true)
    setSecondPassError(null)
    setSecondPassResult(null)
    try {
      const res = await API.post(`/admin/schedule/${data.run_id}/second_pass`)
      setSecondPassResult(res.data)
      onRefresh?.()
    } catch (err) {
      setSecondPassError(err?.response?.data?.detail || 'Second pass failed.')
    } finally {
      setRunningSecondPass(false)
    }
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold text-maroon-700 dark:text-red-400 flex items-center gap-2">
        <Bot className="w-5 h-5" /> AI Agent Insights
      </h2>

      {/* Scheduling Brief */}
      <SectionCard icon={Compass} iconColor="text-blue-600 dark:text-blue-400" title="Orchestrator — Scheduling Brief">
        {!data?.scheduling_brief && isGenerating ? (
          <Generating label="Generating scheduling brief" />
        ) : (
          <>
            {brief.source === 'fallback' && <div className="mb-2"><FallbackBadge /></div>}
            <p className="text-sm text-gray-700 dark:text-gray-300">{brief.brief || brief.summary || 'No brief available.'}</p>
            {brief.bottlenecks?.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {brief.bottlenecks.map((b, i) => (
                  <li key={i} className="text-sm text-orange-700 dark:text-orange-400 flex items-start gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    {b}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </SectionCard>

      {/* Reflection */}
      <SectionCard icon={ScanSearch} iconColor="text-purple-600 dark:text-purple-400" title="Reflection Agent — Post-Run Review">
        {isGenerating ? (
          <Generating label="Generating post-run reflection" />
        ) : (
          <>
            {reflection.source === 'fallback' && <div className="mb-2"><FallbackBadge /></div>}
            <p className="text-sm text-gray-700 dark:text-gray-300">{reflection.summary || 'No reflection available.'}</p>
            {reflection.flags?.length > 0 && (
              <ul className="mt-3 space-y-1.5">
                {reflection.flags.map((f, i) => (
                  <li key={i} className="text-sm text-red-700 dark:text-red-400 flex items-start gap-2">
                    <Flag className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    {f}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 pt-3 border-t border-gray-100 dark:border-[#292929] flex items-center gap-2 text-sm">
              <span className="text-gray-500 dark:text-gray-400">Second-pass suggested:</span>
              {reflection.refinement_suggested ? (
                <span className="flex items-center gap-1 font-medium text-green-700 dark:text-green-400">
                  <CheckCircle2 className="w-4 h-4" /> Yes
                </span>
              ) : (
                <span className="flex items-center gap-1 font-medium text-gray-500 dark:text-gray-400">
                  <XCircle className="w-4 h-4" /> No
                </span>
              )}
            </div>
            {reflection.refinement_targets?.length > 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1.5">
                <strong className="text-gray-700 dark:text-gray-300">Targets:</strong> {reflection.refinement_targets.join(', ')}
              </p>
            )}

            {reflection.refinement_suggested && (
              <div className="mt-3">
                <button
                  onClick={handleSecondPass}
                  disabled={runningSecondPass}
                  className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-maroon-700 dark:bg-red-700 rounded-lg hover:bg-maroon-800 dark:hover:bg-red-600 disabled:opacity-60 transition shadow-sm"
                >
                  {runningSecondPass ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  {runningSecondPass ? 'Running second pass...' : 'Run Second Pass'}
                </button>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
                  Re-searches only the flagged subjects for a better room/time, keeping every other
                  assignment fixed. Only adopts a change if it's a genuine improvement.
                </p>
              </div>
            )}

            {secondPassError && (
              <p className="text-sm text-red-600 dark:text-red-400 mt-2">{secondPassError}</p>
            )}

            {secondPassResult && (
              <div className="mt-3 bg-gray-50 dark:bg-[#141414] border border-gray-200 dark:border-[#333] rounded-lg p-3">
                <p className="text-sm font-medium text-gray-800 dark:text-gray-100">
                  {secondPassResult.improved.length} of {secondPassResult.targets_requested} improved,{' '}
                  {secondPassResult.unchanged.length} already optimal
                  {secondPassResult.skipped.length > 0 && `, ${secondPassResult.skipped.length} skipped`}.
                </p>
                {secondPassResult.improved.length > 0 && (
                  <ul className="mt-2 space-y-2">
                    {secondPassResult.improved.map((imp, i) => (
                      <li key={i} className="text-xs text-gray-600 dark:text-gray-400 border-l-4 border-green-300 dark:border-green-700 pl-2">
                        <div className="font-medium text-gray-800 dark:text-gray-200">{imp.block} — {imp.subject}</div>
                        <div>Before: {imp.old.faculty}, {imp.old.room}, {imp.old.time} (penalty {imp.old.penalty})</div>
                        <div>After: {imp.new.faculty}, {imp.new.room}, {imp.new.time} (penalty {imp.new.penalty})</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
      </SectionCard>

      {/* Conflict Resolutions */}
      <SectionCard icon={Puzzle} iconColor="text-gray-500 dark:text-gray-400" title="Conflict Resolution Suggestions">
        {resolutions.length === 0 && conflictCount === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 italic">No conflicts this run.</p>
        ) : resolutions.length === 0 ? (
          <p className="text-sm text-gray-400 dark:text-gray-500 italic">
            {conflictCount} conflict{conflictCount === 1 ? '' : 's'} occurred this run. Suggestions
            aren't generated automatically for all of them — open a conflict in the Conflicts tab
            to get an AI suggestion for that specific one.
          </p>
        ) : (
          <div className="space-y-3">
            {resolutions.map((r, i) => (
              <div key={i} className="border border-gray-200 dark:border-[#333] rounded-lg p-4 bg-gray-50 dark:bg-[#141414]">
                <div className="flex items-center gap-2">
                  <div className="font-medium text-gray-800 dark:text-gray-100">
                    {r.conflict?.block} — {r.conflict?.subject}
                  </div>
                  {r.source === 'fallback' && <FallbackBadge />}
                </div>
                <div className="text-xs text-gray-400 dark:text-gray-500 mb-3">
                  reason: {r.conflict?.reason}
                </div>
                {(r.options || []).map((o, j) => (
                  <div key={j} className="border-l-4 border-maroon-200 dark:border-red-900 pl-3 mb-2">
                    <div className="flex items-center">
                      <span className="font-medium text-sm text-gray-800 dark:text-gray-200">{o.title}</span>
                      <ConfidenceBadge level={o.confidence} />
                    </div>
                    <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">{o.description}</p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 italic mt-1">Trade-off: {o.trade_offs}</p>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      {/* Trace Log */}
      <SectionCard icon={ScrollText} iconColor="text-gray-500 dark:text-gray-400" title={`Agent Reasoning Log (${trace.length} events)`}>
        <button
          onClick={() => setShowTrace(!showTrace)}
          className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-gray-400 hover:text-maroon-600 dark:hover:text-red-400 transition -mt-1"
        >
          {showTrace ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          {showTrace ? 'Hide details' : 'Show details'}
        </button>
        {showTrace && (
          <div className="mt-3 bg-gray-900 dark:bg-black rounded-lg p-4 max-h-96 overflow-y-auto font-mono text-xs space-y-1.5">
            {trace.length === 0 ? (
              <div className="text-gray-400">No events recorded.</div>
            ) : trace.map((t, i) => {
              if (t.event === 'ANNOUNCE')
                return (
                  <div key={i} className="text-cyan-400 flex items-start gap-1.5">
                    <Megaphone className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    {t.block} needs {t.subject} (priority: {t.priority})
                  </div>
                )
              if (t.event === 'BID_SUBMITTED')
                return (
                  <div key={i} className="text-green-400 flex items-start gap-1.5">
                    <Hand className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    {t.faculty_name} bid on {t.subject} — utility {t.utility}
                  </div>
                )
              if (t.event === 'CNP_WINNER_SELECTED')
                return (
                  <div key={i} className="text-yellow-400 font-bold flex items-start gap-1.5">
                    <Trophy className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                    {t.faculty_name} won {t.subject} for {t.block}
                  </div>
                )
              return null
            })}
          </div>
        )}
      </SectionCard>
    </div>
  )
}
