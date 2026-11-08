import { useState, useEffect, useRef } from 'react'
import API from '../../api'
import { AlertTriangle, ChevronRight, MessageSquare, Check, RotateCw, AlertCircle, Ban } from 'lucide-react'

// Takes the agent's top option, unless it needs secretary approval.
function pickBestCandidateOption(options) {
  const first = (options || [])[0]
  if (!first) return null
  const c = first.candidate
  if (!c || !c.faculty || !c.room || !c.time) return null
  if (first.requires_secretary_approval) return null
  return first
}

// Top option has a real candidate but needs secretary approval (distinct from "found nothing").
function pendingApprovalOption(options) {
  const first = (options || [])[0]
  if (!first || !first.requires_secretary_approval) return null
  const c = first.candidate
  return (c && c.faculty && c.room && c.time) ? first : null
}

// Same fixed weekly pattern the scheduler uses — kept in sync manually, no endpoint for it.
const MANUAL_TIMESLOTS = [
  'MW 06:00-07:30', 'MW 07:30-09:00', 'MW 09:00-10:30', 'MW 10:30-12:00',
  'MW 13:00-14:30', 'MW 14:30-16:00', 'MW 16:00-18:00', 'MW 18:00-20:00',
  'TTH 06:00-07:30', 'TTH 07:30-09:00', 'TTH 09:00-10:30', 'TTH 10:30-12:00',
  'TTH 13:00-14:30', 'TTH 14:30-16:00', 'TTH 16:00-18:00', 'TTH 18:00-20:00',
  'F 06:00-07:30', 'F 07:30-09:00', 'F 09:00-10:30', 'F 10:30-12:00',
  'F 13:00-14:30', 'F 14:30-16:00', 'F 16:00-18:00', 'F 18:00-20:00',
]

// Expands compound day codes (MW/TTH) to their real calendar days.
const COMPOUND_DAYS = { MW: ['M', 'W'], TTH: ['T', 'TH'], F: ['F'], SAT: ['SAT'], SUN: ['SUN'] }

// "MW 07:30-09:00" -> { day: 'MW', start: '07:30', end: '09:00' }
function parseSlotString(s) {
  const [day, range] = (s || '').split(' ')
  const [start, end] = (range || '').split('-')
  return { day, start, end }
}

// Two slots conflict if they share a real calendar day AND their time ranges overlap.
function slotsOverlap(a, b) {
  if (!a.day || !b.day || !a.start || !b.start) return false
  const daysA = COMPOUND_DAYS[a.day] || [a.day]
  const daysB = COMPOUND_DAYS[b.day] || [b.day]
  if (!daysA.some(d => daysB.includes(d))) return false
  return !(a.end <= b.start || a.start >= b.end)
}

export default function ConflictsTab({ dept }) {
  const [runs, setRuns] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedConflict, setSelectedConflict] = useState(null)
  const [tabType, setTabType] = useState('Department') // Department vs Cross Department
  const [facultyOptions, setFacultyOptions] = useState([])
  const [roomOptions, setRoomOptions] = useState([])

  // Manual Overdrive State
  const [manualFaculty, setManualFaculty] = useState('')
  const [manualRoom, setManualRoom] = useState('')
  const [manualTime, setManualTime] = useState('')
  const [resolving, setResolving] = useState(false)
  const [generatingAI, setGeneratingAI] = useState(false)
  // last Accept / Run Validation Check result: {status, valid, errors, assignment}
  const [resolveResult, setResolveResult] = useState(null)
  // true once "Run Validation Check" passed for the current combo (dry run, nothing written yet)
  const [manualValidated, setManualValidated] = useState(false)

  // Auto-Resolve batch state, separate from the single-conflict state above.
  const [autoResolvePhase, setAutoResolvePhase] = useState('idle') // 'idle' | 'confirm' | 'running' | 'summary'
  const [autoResolveProgress, setAutoResolveProgress] = useState({ total: 0, index: 0, currentLabel: null })
  const [autoResolveLog, setAutoResolveLog] = useState([])
  const [autoResolveCancelRequested, setAutoResolveCancelRequested] = useState(false)
  // ref (not state) for a live read of "Cancel clicked?" between awaits in the loop below
  const autoResolveCancelRef = useRef(false)

  const fetchRuns = async () => {
    try {
      const res = await API.get(`/dept/${dept}/schedule/runs`)
      setRuns(res.data || [])
      return res.data || []
    } catch (err) {
      console.error("Failed to fetch schedule runs", err)
      return []
    }
  }

  useEffect(() => {
    const loadRuns = async () => {
      setLoading(true)
      await fetchRuns()
      setLoading(false)
    }
    const fetchOptions = async () => {
      try {
        const [facultyRes, roomsRes] = await Promise.all([
          API.get(`/dept/${dept}/faculty`),
          API.get(`/dept/${dept}/rooms`)
        ])
        setFacultyOptions(facultyRes.data || [])
        setRoomOptions(roomsRes.data || [])
      } catch (err) {
        console.error("Failed to fetch faculty/room options", err)
      }
    }
    loadRuns()
    fetchOptions()
  }, [dept])

  const latestRun = runs.length > 0 ? runs[0] : null
  const conflicts = latestRun?.conflicts || []

  // the selected conflict's block, across own assignments and cross-dept teaching
  const blockSchedule = selectedConflict?.block
    ? [...(latestRun?.assignments || []), ...(latestRun?.cross_dept_assignments || [])]
        .filter(a => a.block === selectedConflict.block)
    : []

  // every assignment that could occupy one of THIS department's rooms right now
  const allKnownAssignments = [
    ...(latestRun?.assignments || []),
    ...(latestRun?.cross_dept_assignments || []),
    ...(latestRun?.rooms_used_by_others || [])
  ]

  // faculty double-booking: this dept's own assignments plus its faculty teaching elsewhere
  const facultyAssignments = [...(latestRun?.assignments || []), ...(latestRun?.cross_dept_assignments || [])]

  // an assignment's "room" field may be room_code or name -- check both forms
  const manualRoomCode = roomOptions.find(r => r.name === manualRoom)?.room_code
  const roomBusySlots = manualRoom
    ? allKnownAssignments
        .filter(a => a.room === manualRoom || (manualRoomCode && a.room === manualRoomCode))
        .map(a => parseSlotString(a.time))
    : []

  const facultyBusySlots = manualFaculty
    ? facultyAssignments.filter(a => a.faculty === manualFaculty).map(a => parseSlotString(a.time))
    : []

  // only show a slot once both the picked room and faculty are free for its full duration
  const availableManualTimeslots = MANUAL_TIMESLOTS.filter(t => {
    const slot = parseSlotString(t)
    const roomFree = !roomBusySlots.some(b => slotsOverlap(slot, b))
    const facultyFree = !facultyBusySlots.some(b => slotsOverlap(slot, b))
    return roomFree && facultyFree
  })

  const getSeverity = (reason) => {
    if (reason === 'NO_VALID_SLOT') return 'High'
    return 'Critical'
  }

  const reasonLabels = {
    NO_BIDS: 'No qualified faculty bid',
    NO_VALID_SLOT: 'No open room/timeslot combination',
    CURRICULUM_NOT_FOUND: 'Curriculum not found for this block',
    SUBJECT_NOT_FOUND: 'Subject not found in curriculum'
  }

  // Department = own major/curriculum subjects; Cross Department = GE subjects (cross-dept faculty pool)
  const unresolvedConflicts = conflicts.filter(c => !c.resolved)
  const departmentConflicts = unresolvedConflicts.filter(c => !c.is_ge)
  const crossDepartmentConflicts = unresolvedConflicts.filter(c => c.is_ge)

  const displayedConflicts = tabType === 'Department' ? departmentConflicts : crossDepartmentConflicts

  // Validates the (faculty, room, time) pick; applies it unless dryRun.
  const applyResolution = async (faculty, room, time, title, relaxSpecialization = false, dryRun = false) => {
    if (!selectedConflict?.id || !faculty || !room || !time) return
    setResolving(true)
    setResolveResult(null)
    try {
      const res = await API.post(`/dept/${dept}/schedule/resolve`, {
        conflict_id: selectedConflict.id, faculty, room, time, title,
        relax_specialization: relaxSpecialization, dry_run: dryRun
      })
      setResolveResult(res.data)
      if (dryRun) {
        setManualValidated(res.data.status === 'success')
      } else if (res.data.status === 'success') {
        setManualValidated(false)
        const updatedRuns = await fetchRuns()
        const refreshedRun = updatedRuns[0]
        const refreshedConflict = refreshedRun?.conflicts.find(c => c.id === selectedConflict.id) || null
        setSelectedConflict(refreshedConflict)
      }
    } catch (err) {
      console.error("Failed to resolve conflict", err)
      setResolveResult({ status: 'failed', valid: false, errors: [err?.response?.data?.detail || 'Request failed.'] })
      setManualValidated(false)
    } finally {
      setResolving(false)
    }
  }

  // Always re-calls resolve_ai on open (never trusts a stale cached candidate).
  const handleSelectConflict = async (conflict) => {
    setSelectedConflict(conflict)
    setResolveResult(null)
    setManualValidated(false)
    if (!conflict.id || conflict.resolved) return

    setGeneratingAI(true)
    try {
      const res = await API.post(`/dept/${dept}/schedule/conflicts/${conflict.id}/resolve_ai`)
      const updatedConflict = { ...conflict, resolutions: res.data }
      setSelectedConflict(updatedConflict)
      setRuns(prevRuns => {
        const updated = [...prevRuns]
        const run = { ...updated[0] }
        run.conflicts = run.conflicts.map(c => c.id === conflict.id ? updatedConflict : c)
        updated[0] = run
        return updated
      })
    } catch (err) {
      console.error("Failed to generate AI resolution", err)
    } finally {
      setGeneratingAI(false)
    }
  }

  // Processes conflicts one at a time, never in parallel, so each check reflects what the last one just committed.
  const runAutoResolve = async () => {
    const targets = [...displayedConflicts].sort((a, b) => a.id - b.id)
    autoResolveCancelRef.current = false
    setAutoResolveCancelRequested(false)
    setAutoResolveLog([])
    setAutoResolveProgress({ total: targets.length, index: 0, currentLabel: null })
    setAutoResolvePhase('running')

    for (let i = 0; i < targets.length; i++) {
      if (autoResolveCancelRef.current) break
      const conflict = targets[i]
      const label = `${conflict.subject}-${conflict.block}`
      setAutoResolveProgress({ total: targets.length, index: i + 1, currentLabel: label })

      try {
        const res = await API.post(`/dept/${dept}/schedule/conflicts/${conflict.id}/resolve_ai`)
        const resolutions = res.data

        const chosen = pickBestCandidateOption(resolutions?.options)
        if (!chosen) {
          const pending = pendingApprovalOption(resolutions?.options)
          setAutoResolveLog(prev => [...prev, {
            conflictId: conflict.id, label, outcome: 'skipped',
            detail: pending
              ? `Found a candidate using ${pending.candidate.faculty} from another department — needs your review and approval. Open this conflict to Accept it.`
              : 'No option had an auto-appliable candidate — needs manual review.'
          }])
          continue
        }

        const applyRes = await API.post(`/dept/${dept}/schedule/resolve`, {
          conflict_id: conflict.id,
          faculty: chosen.candidate.faculty,
          room: chosen.candidate.room,
          time: chosen.candidate.time,
          title: chosen.title,
          relax_specialization: chosen.action_type === 'relax_specialization'
        })

        if (applyRes.data.status === 'success') {
          const a = applyRes.data.assignment
          setAutoResolveLog(prev => [...prev, {
            conflictId: conflict.id, label, outcome: 'resolved',
            detail: `${a.faculty} · ${a.room} · ${a.time}`, optionTitle: chosen.title
          }])
        } else {
          setAutoResolveLog(prev => [...prev, {
            conflictId: conflict.id, label, outcome: 'failed',
            detail: (applyRes.data.errors || []).join('; ')
          }])
        }
      } catch (err) {
        // caught per-iteration so one bad conflict never aborts the rest of the batch
        setAutoResolveLog(prev => [...prev, {
          conflictId: conflict.id, label, outcome: 'failed',
          detail: err?.response?.data?.detail || 'Request failed.'
        }])
      }
    }

    setAutoResolvePhase('summary')
    await fetchRuns()
  }

  const requestCancelAutoResolve = () => {
    autoResolveCancelRef.current = true
    setAutoResolveCancelRequested(true)
  }

  if (loading) {
    return (
      <div className="flex justify-center items-center h-[400px]">
        <div className="text-gray-500 animate-pulse flex flex-col items-center">
          <AlertTriangle className="w-10 h-10 mb-4 opacity-50 text-maroon-500" />
          Loading Conflicts...
        </div>
      </div>
    )
  }

  if (!latestRun) {
    return (
      <div className="flex flex-col items-center justify-center h-[400px] text-gray-500 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
        <AlertTriangle className="w-16 h-16 mb-4 opacity-30 text-maroon-500" />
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

      {/* Auto-Resolve end-of-run summary banner */}
      {autoResolvePhase === 'summary' && (() => {
        const resolved = autoResolveLog.filter(l => l.outcome === 'resolved')
        const failed = autoResolveLog.filter(l => l.outcome === 'failed')
        const skipped = autoResolveLog.filter(l => l.outcome === 'skipped')
        return (
          <div className="bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm p-5 space-y-4">
            <div className="flex justify-between items-start">
              <h3 className="text-sm font-bold text-gray-800 dark:text-white">Auto-Resolve finished</h3>
              <button
                onClick={() => { setAutoResolvePhase('idle'); setAutoResolveLog([]) }}
                className="text-xs font-semibold text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
              >
                Done
              </button>
            </div>
            <div className="flex flex-wrap gap-3">
              <span className="px-3 py-1.5 text-xs font-bold rounded-full bg-green-50 text-green-700 border border-green-200 dark:bg-green-900/20 dark:text-green-400 dark:border-green-800">
                Resolved: {resolved.length}
              </span>
              <span className="px-3 py-1.5 text-xs font-bold rounded-full bg-maroon-50 text-maroon-700 border border-maroon-200 dark:bg-maroon-900/20 dark:text-maroon-400 dark:border-maroon-800">
                Failed: {failed.length}
              </span>
              <span className="px-3 py-1.5 text-xs font-bold rounded-full bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-900/20 dark:text-amber-400 dark:border-amber-800">
                Skipped — needs manual review: {skipped.length}
              </span>
            </div>
            {failed.length > 0 && (
              <div className="text-sm text-maroon-700 dark:text-maroon-400">
                <div className="font-semibold mb-1">Failed:</div>
                <ul className="list-disc list-inside space-y-0.5">
                  {failed.map((f, i) => <li key={i}><span className="font-semibold">{f.label}</span> — {f.detail}</li>)}
                </ul>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-2 italic">
                  A failed item may mean its AI suggestion became outdated by an earlier item in this
                  same batch — reopening it will offer a fresh suggestion.
                </p>
              </div>
            )}
            {skipped.length > 0 && (
              <div className="text-sm text-amber-700 dark:text-amber-400">
                <div className="font-semibold mb-1">Skipped:</div>
                <ul className="list-disc list-inside space-y-0.5">
                  {skipped.map((s, i) => <li key={i}><span className="font-semibold">{s.label}</span> — {s.detail}</li>)}
                </ul>
              </div>
            )}
          </div>
        )
      })()}

      <div className="flex flex-col lg:flex-row gap-6 flex-1 items-start">
        
        {/* Left Sidebar */}
        <div className="w-full lg:w-80 flex-shrink-0 flex flex-col gap-4">
          
          {/* Toggles */}
          <div className="flex p-1 bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-[#333] rounded-xl shadow-sm">
            <button
              onClick={() => setTabType('Department')}
              disabled={autoResolvePhase === 'running'}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-50 ${tabType === 'Department' ? 'bg-maroon-light dark:bg-maroon-800 text-white shadow' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-[#222]'}`}
            >
              Department
            </button>
            <button
              onClick={() => setTabType('Cross Department')}
              disabled={autoResolvePhase === 'running'}
              className={`flex-1 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-50 ${tabType === 'Cross Department' ? 'bg-maroon-light dark:bg-maroon-800 text-white shadow' : 'text-gray-600 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-[#222]'}`}
            >
              Cross Department
            </button>
          </div>

          {/* Auto-Resolve trigger / confirm / running panel */}
          {autoResolvePhase === 'idle' && (
            <button
              onClick={() => setAutoResolvePhase('confirm')}
              disabled={displayedConflicts.length === 0 || resolving || generatingAI}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-bold text-maroon-800 dark:text-maroon-400 border border-maroon-300 dark:border-maroon-800 rounded-xl hover:bg-maroon-50 dark:hover:bg-maroon-900/20 transition-colors disabled:opacity-50"
            >
              Auto-Resolve Remaining ({displayedConflicts.length})
            </button>
          )}

          {autoResolvePhase === 'confirm' && (
            <div className="bg-white dark:bg-[#1a1a1a] border border-maroon-200 dark:border-maroon-900/30 rounded-xl shadow-sm p-4 space-y-3">
              <h4 className="text-sm font-bold text-gray-800 dark:text-white">
                Auto-resolve {displayedConflicts.length} {tabType} conflict{displayedConflicts.length === 1 ? '' : 's'}?
              </h4>
              <p className="text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
                Each conflict is processed one at a time, using the AI's highest-confidence
                suggestion — this may assign a cross-department room or relax a specialization
                requirement. Conflicts with no safe automatic fix are left for you to review
                manually. Conflicts you've already opened reuse their cached suggestion; others
                cost one AI call each.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={() => setAutoResolvePhase('idle')}
                  className="flex-1 px-3 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-[#444] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={runAutoResolve}
                  className="flex-1 px-3 py-2 text-sm font-bold text-white bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 transition-colors"
                >
                  Start Auto-Resolve
                </button>
              </div>
            </div>
          )}

          {autoResolvePhase === 'running' && (
            <div className="bg-white dark:bg-[#1a1a1a] border border-maroon-200 dark:border-maroon-900/30 rounded-xl shadow-sm p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-gray-700 dark:text-gray-300">
                <RotateCw className="w-4 h-4 animate-spin text-maroon-600" />
                Processing {autoResolveProgress.index} of {autoResolveProgress.total}
                {autoResolveProgress.currentLabel ? ` — ${autoResolveProgress.currentLabel}` : ''}
              </div>
              {autoResolveLog.length > 0 && (
                <ul className="max-h-40 overflow-y-auto text-xs space-y-1 border-t border-gray-100 dark:border-[#333] pt-2">
                  {autoResolveLog.map((l, i) => (
                    <li key={i} className={
                      l.outcome === 'resolved' ? 'text-green-700 dark:text-green-400' :
                      l.outcome === 'failed' ? 'text-maroon-700 dark:text-maroon-400' :
                      'text-amber-700 dark:text-amber-400'
                    }>
                      <span className="font-semibold">{l.label}</span> — {l.outcome}
                    </li>
                  ))}
                </ul>
              )}
              <button
                onClick={requestCancelAutoResolve}
                disabled={autoResolveCancelRequested}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-[#444] rounded-lg hover:bg-gray-50 dark:hover:bg-[#222] transition-colors disabled:opacity-50"
              >
                <Ban className="w-4 h-4" />
                {autoResolveCancelRequested ? 'Stopping after current item…' : 'Cancel'}
              </button>
            </div>
          )}

          {/* Conflict List */}
          <div className="space-y-3">
            {displayedConflicts.map((conflict, idx) => {
              const severity = getSeverity(conflict.reason)
              const isSelected = selectedConflict?.id === conflict.id
              const isResolved = conflict.resolved
              return (
                <div 
                  key={conflict.id || idx}
                  onClick={() => handleSelectConflict(conflict)}
                  className={`bg-white dark:bg-[#1a1a1a] p-4 rounded-xl border transition-all cursor-pointer shadow-sm group ${isSelected ? 'border-maroon-500 ring-1 ring-maroon-500' : 'border-gray-200 dark:border-[#333] hover:border-maroon-300'}`}
                >
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-sm">{conflict.subject}-{conflict.block}</h3>
                      <p className="text-xs text-gray-400 mt-1">{isResolved ? 'Resolved' : 'Unassigned'}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider rounded-full border ${
                        severity === 'Critical' ? 'bg-maroon-50 text-maroon-600 border-maroon-200 dark:bg-maroon-900/20 dark:border-maroon-800' : 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-900/20 dark:border-orange-800'
                      }`}>
                        {severity}
                      </span>
                      <ChevronRight className={`w-4 h-4 transition-colors ${isSelected ? 'text-maroon-500' : 'text-gray-300 group-hover:text-maroon-400'}`} />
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
        <div className="flex-1 w-full bg-white dark:bg-[#1a1a1a] rounded-2xl border border-maroon-200 dark:border-maroon-900/30 shadow-sm p-6 relative overflow-hidden">
          {/* Top colored accent line */}
          <div className="absolute top-0 left-0 w-full h-1 bg-maroon-100 dark:bg-maroon-900/30"></div>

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
                    getSeverity(selectedConflict.reason) === 'Critical' ? 'bg-maroon-50 text-maroon-600 border-maroon-200 dark:bg-maroon-900/20 dark:border-maroon-800' : 'bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-900/20 dark:border-orange-800'
                  }`}>
                    {getSeverity(selectedConflict.reason)}
                </span>
              </div>

              {/* Description */}
              <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">
                {reasonLabels[selectedConflict.reason] || selectedConflict.reason}
              </p>

              {/* Cause */}
              <div className="bg-maroon-50 dark:bg-maroon-900/10 border border-maroon-100 dark:border-maroon-900/20 rounded-xl p-5">
                <h4 className="text-xs font-bold text-maroon-800 dark:text-maroon-400 uppercase tracking-wider mb-3">What caused this</h4>
                <p className="text-sm text-maroon-700 dark:text-maroon-300 leading-relaxed">
                  {selectedConflict.details?.cause || 'No cause data available for this conflict.'}
                </p>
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
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333] bg-white dark:bg-[#1a1a1a]">
                      <tr>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{selectedConflict.details?.specialization?.length ? selectedConflict.details.specialization.join(', ') : 'N/A'}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{selectedConflict.details?.block_size ?? 'N/A'}</td>
                        <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{selectedConflict.details?.room_required?.length ? selectedConflict.details.room_required.join(', ') : 'N/A'}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Schedule Overview — the just-applied class is highlighted */}
              <div>
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">
                  {selectedConflict.block}'s Current Schedule
                </h4>
                <div className="border border-gray-200 dark:border-[#333] rounded-xl overflow-hidden">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-gray-500 dark:text-gray-400 bg-gray-50 dark:bg-[#222]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Subject</th>
                        <th className="px-4 py-3 font-semibold">Faculty</th>
                        <th className="px-4 py-3 font-semibold">Room</th>
                        <th className="px-4 py-3 font-semibold">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-[#333] bg-white dark:bg-[#1a1a1a]">
                      {blockSchedule.length === 0 && (
                        <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-400">No classes scheduled for this block yet.</td></tr>
                      )}
                      {blockSchedule.map((a, i) => {
                        const justAdded = resolveResult?.assignment &&
                          a.subject === resolveResult.assignment.subject &&
                          a.faculty === resolveResult.assignment.faculty &&
                          a.room === resolveResult.assignment.room &&
                          a.time === resolveResult.assignment.time
                        return (
                          <tr key={i} className={justAdded ? 'bg-green-50 dark:bg-green-900/20 ring-1 ring-inset ring-green-400' : ''}>
                            <td className="px-4 py-3 font-semibold text-gray-800 dark:text-gray-200 flex items-center gap-2">
                              {justAdded && <Check className="w-4 h-4 text-green-600 dark:text-green-400 shrink-0" />}
                              {a.subject}
                            </td>
                            <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{a.faculty}</td>
                            <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{a.room}</td>
                            <td className="px-4 py-3 text-gray-600 dark:text-gray-400">{a.time}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* AI Solutions */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300">AI Suggested Solutions</h4>
                  {selectedConflict.resolutions?.source === 'fallback' && (
                    <span
                      title="All configured AI providers failed — these are deterministic fallback options, not real AI-generated suggestions."
                      className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                    >
                      <AlertTriangle className="w-3 h-3" /> Fallback — not AI-generated
                    </span>
                  )}
                </div>
                <div className="space-y-4">
                  {selectedConflict.resolutions?.options?.map((opt, idx) => (
                    <div key={idx} className="border border-gray-200 dark:border-[#333] rounded-xl p-5 hover:border-maroon-200 dark:hover:border-maroon-900/50 transition-colors relative">
                      {idx === 0 && (
                        <div className="absolute top-4 right-4 px-2 py-0.5 text-[10px] font-bold text-maroon-600 bg-maroon-50 border border-maroon-200 rounded-full dark:bg-maroon-900/20 dark:text-maroon-400 dark:border-maroon-800">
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

                      {opt.candidate ? (
                        <p className="text-xs text-gray-500 mb-3">
                          Will assign: <span className="font-semibold text-gray-700 dark:text-gray-300">{opt.candidate.faculty} · {opt.candidate.room} · {opt.candidate.time}</span>
                        </p>
                      ) : (
                        <p className="text-xs text-gray-400 mb-3 italic">No schedulable candidate found automatically — use Manual Assignment below instead.</p>
                      )}

                      <div className="flex justify-between items-end mt-4 pt-4 border-t border-gray-100 dark:border-[#333]">
                        <p className="text-xs text-gray-500 max-w-[70%]">
                          {opt.trade_offs}
                        </p>
                        <button
                          onClick={() => applyResolution(opt.candidate?.faculty, opt.candidate?.room, opt.candidate?.time, opt.title, opt.action_type === 'relax_specialization')}
                          disabled={resolving || selectedConflict.resolved || !opt.candidate || autoResolvePhase === 'running'}
                          className="px-6 py-2 text-sm font-bold text-white bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 transition-colors shadow-sm disabled:opacity-50"
                        >
                          {selectedConflict.resolved ? 'Accepted' : 'Accept'}
                        </button>
                      </div>
                    </div>
                  ))}
                  
                  {generatingAI && (
                    <div className="text-sm text-gray-500 border border-dashed border-gray-300 dark:border-[#444] rounded-xl p-6 text-center animate-pulse">
                      Generating AI suggestions for this conflict…
                    </div>
                  )}

                  {!generatingAI && (!selectedConflict.resolutions || !selectedConflict.resolutions.options || selectedConflict.resolutions.options.length === 0) && (
                    <div className="text-sm text-gray-500 border border-dashed border-gray-300 dark:border-[#444] rounded-xl p-6 text-center">
                      No AI solutions generated for this conflict.
                    </div>
                  )}
                </div>
              </div>

              {/* Manual Overdrive */}
              <div className="pt-6 border-t border-gray-100 dark:border-[#222]">
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-4">Manual Assignment</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5">Faculty</label>
                    <select className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-maroon-500 bg-white dark:bg-[#111] dark:text-white"
                      value={manualFaculty} onChange={e => {
                        setManualFaculty(e.target.value)
                        setManualValidated(false)
                        setResolveResult(null)
                        setManualTime('')  // may no longer be valid for the new faculty
                      }}>
                      <option value="">Select Faculty...</option>
                      {facultyOptions.map(f => (
                        <option key={f.faculty_code} value={f.name}>{f.name} ({f.current_load ?? 0}/{f.max_load ?? '—'})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5">Room</label>
                    <select className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-maroon-500 bg-white dark:bg-[#111] dark:text-white"
                      value={manualRoom} onChange={e => {
                        setManualRoom(e.target.value)
                        setManualValidated(false)
                        setResolveResult(null)
                        setManualTime('')  // may no longer be valid for the new room
                      }}>
                      <option value="">Select Room...</option>
                      {roomOptions.map(r => (
                        <option key={r.room_code} value={r.name}>{r.name} (cap {r.capacity ?? '—'}){r.is_available === false ? ' — unavailable' : ''}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5">Timeslot</label>
                    <select className="w-full px-3 py-2 text-sm border border-gray-300 dark:border-[#444] rounded-lg focus:ring-2 focus:ring-maroon-500 bg-white dark:bg-[#111] dark:text-white"
                      value={manualTime} onChange={e => { setManualTime(e.target.value); setManualValidated(false); setResolveResult(null) }}>
                      <option value="">{(manualRoom || manualFaculty) ? 'Select Timeslot (available only)...' : 'Select Timeslot...'}</option>
                      {availableManualTimeslots.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                    {(manualRoom || manualFaculty) && availableManualTimeslots.length === 0 && (
                      <p className="text-xs text-maroon-600 dark:text-maroon-400 mt-1">No slot is free for both this faculty and this room — try a different one.</p>
                    )}
                  </div>
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                  Overdrive — faculty specialization isn't enforced here; every other hard rule
                  (capacity, room type, faculty availability/load, and double-booking) still is.
                </p>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => applyResolution(manualFaculty, manualRoom, manualTime, 'Manual Override', true, true)}
                    disabled={resolving || selectedConflict.resolved || !manualFaculty || !manualRoom || !manualTime || autoResolvePhase === 'running'}
                    className="px-6 py-2.5 text-sm font-bold text-white bg-maroon-light hover:bg-maroon-light-hover dark:bg-maroon-800 dark:hover:bg-maroon-900 transition-colors shadow-sm disabled:opacity-50 flex items-center gap-2"
                  >
                    <RotateCw className={`w-4 h-4 ${resolving ? 'animate-spin' : ''}`} />
                    {resolving ? 'Checking…' : 'Run Validation Check'}
                  </button>
                  {manualValidated && resolveResult?.status === 'success' && (
                    <button
                      onClick={() => applyResolution(manualFaculty, manualRoom, manualTime, 'Manual Assignment', true, false)}
                      disabled={resolving || selectedConflict.resolved || autoResolvePhase === 'running'}
                      className="px-6 py-2.5 text-sm font-bold text-white bg-green-700 rounded-lg hover:bg-green-800 transition-colors shadow-sm disabled:opacity-50 flex items-center gap-2"
                    >
                      <Check className="w-4 h-4" />
                      {resolving ? 'Applying…' : 'Accept'}
                    </button>
                  )}
                </div>

                {/* Validation result, shared by Manual Assignment and AI Accept */}
                {resolveResult && (
                  resolveResult.status === 'success' ? (
                    <div className="mt-4 flex items-start gap-2 text-sm text-green-700 dark:text-green-400 bg-green-50 dark:bg-green-900/10 border border-green-200 dark:border-green-900/30 rounded-xl p-4">
                      <Check className="w-4 h-4 mt-0.5 shrink-0" />
                      <span>
                        {manualValidated ? 'Valid — would assign ' : 'Valid — assigned '}
                        <span className="font-semibold">{resolveResult.assignment?.faculty}</span> in{' '}
                        <span className="font-semibold">{resolveResult.assignment?.room}</span> at{' '}
                        <span className="font-semibold">{resolveResult.assignment?.time}</span>.{' '}
                        {manualValidated ? 'Click Accept to apply it.' : 'Schedule updated.'}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-4 flex items-start gap-2 text-sm text-maroon-700 dark:text-maroon-400 bg-maroon-50 dark:bg-maroon-900/10 border border-maroon-200 dark:border-maroon-900/30 rounded-xl p-4">
                      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                      <div>
                        <div className="font-semibold mb-1">Not valid:</div>
                        <ul className="list-disc list-inside space-y-0.5">
                          {(resolveResult.errors || []).map((e, i) => <li key={i}>{e}</li>)}
                        </ul>
                      </div>
                    </div>
                  )
                )}
              </div>

            </div>
          )}
        </div>
      </div>
    </div>
  )
}
