import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import Navbar from '../components/Navbar'
import ScheduleTabs from '../components/ScheduleTabs'
import API from '../api'
import { Upload, Trash2, CheckCircle, RefreshCw, Send } from 'lucide-react'

const DAYS = ['MW', 'TTH', 'F', 'SAT', 'SUN']
const SLOTS = [0, 1, 2]

export default function SecretaryDashboard() {
  const { user } = useAuth()
  const dept = user?.dept
  const [tab, setTab] = useState('Upload')
  const [msg, setMsg] = useState('')
  const [subjects, setSubjects] = useState([])
  const [schedCfg, setSchedCfg] = useState({ lecture_days: ['MW','TTH','F'], lab_days: ['MW','TTH','F'], saturday_subjects: [], sunday_subjects: [] })
  const [runs, setRuns] = useState([])
  const [chatLog, setChatLog] = useState([])
  const [chatInput, setChatInput] = useState('')
  const chatEndRef = useRef(null)

  // Per-slot program state
  const [programs, setPrograms] = useState([
    { code: '', yearLevels: [], blockCounts: {} },
    { code: '', yearLevels: [], blockCounts: {} },
    { code: '', yearLevels: [], blockCounts: {} },
  ])

  useEffect(() => {
    if (tab === 'Config') { loadSubjects(); loadSchedConfig() }
    if (tab === 'Runs') loadRuns()
  }, [tab])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [chatLog])

  const loadSubjects = async () => {
    try {
      const res = await API.get(`/dept/${dept}/subjects`)
      setSubjects(res.data)
    } catch {}
  }

  const loadSchedConfig = async () => {
    try {
      const res = await API.get(`/dept/${dept}/schedule_config`)
      setSchedCfg(res.data)
    } catch {}
  }

  const loadRuns = async () => {
    try {
      const res = await API.get(`/dept/${dept}/schedule/runs`)
      setRuns(res.data)
    } catch {}
  }

  const uploadFile = async (kind, file) => {
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await API.post(`/dept/${dept}/upload/${kind}`, form)
      setMsg(`✅ Uploaded ${res.data.count} ${kind}`)
    } catch { setMsg(`❌ ${kind} upload failed`) }
  }

  const uploadCurriculum = async (slot, file) => {
    const prog = programs[slot]
    if (!prog.code) { setMsg('⚠️ Enter program code first'); return }
    const form = new FormData()
    form.append('file', file)
    try {
      const res = await API.post(`/dept/${dept}/upload/subjects/${prog.code}`, form)
      const updated = [...programs]
      updated[slot] = { ...prog, yearLevels: res.data.year_levels, blockCounts: Object.fromEntries(res.data.year_levels.map(y => [y, 1])) }
      setPrograms(updated)
      setMsg(`✅ Uploaded ${res.data.count} subjects for ${prog.code}`)
      loadSubjects()
    } catch { setMsg('❌ Upload failed') }
  }

  const deleteProgram = async (slot) => {
    const prog = programs[slot]
    if (!prog.code) return
    try {
      await API.delete(`/dept/${dept}/programs/${prog.code}`)
      const updated = [...programs]
      updated[slot] = { code: '', yearLevels: [], blockCounts: {} }
      setPrograms(updated)
      setMsg(`🗑 Deleted ${prog.code}`)
    } catch { setMsg('❌ Delete failed') }
  }

  const markReady = async () => {
    const program_block_counts = {}
    programs.forEach(p => {
      if (p.code && p.yearLevels.length > 0) {
        program_block_counts[p.code] = p.blockCounts
      }
    })
    if (Object.keys(program_block_counts).length === 0) {
      setMsg('⚠️ Upload at least one curriculum first')
      return
    }
    try {
      await API.post(`/dept/${dept}/ready`, { program_block_counts })
      setMsg(`✅ ${dept} marked as Ready`)
    } catch { setMsg('❌ Failed to mark ready') }
  }

  const saveSchedConfig = async () => {
    try {
      await API.post(`/dept/${dept}/schedule_config`, schedCfg)
      setMsg(`✅ Schedule config saved`)
    } catch { setMsg('❌ Failed to save config') }
  }

  const toggleDay = (type, day) => {
    const key = type === 'lecture' ? 'lecture_days' : 'lab_days'
    const current = schedCfg[key] || []
    const updated = current.includes(day) ? current.filter(d => d !== day) : [...current, day]
    setSchedCfg({ ...schedCfg, [key]: updated })
  }

  const toggleSubjectDay = (type, code) => {
    const key = type === 'sat' ? 'saturday_subjects' : 'sunday_subjects'
    const current = schedCfg[key] || []
    const updated = current.includes(code) ? current.filter(c => c !== code) : [...current, code]
    setSchedCfg({ ...schedCfg, [key]: updated })
  }

  const sendChat = async () => {
    if (!chatInput.trim()) return
    const msg = chatInput
    setChatInput('')
    setChatLog(l => [...l, { role: 'user', text: msg }])
    try {
      const res = await API.post(`/dept/${dept}/assistant/chat`, { message: msg })
      setChatLog(l => [...l, { role: 'agent', text: res.data.reply }])
    } catch {
      setChatLog(l => [...l, { role: 'agent', text: '❌ Assistant unavailable.' }])
    }
  }

  const TABS = ['Upload', 'Config', 'Runs', 'Assistant']

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />

      <div className="max-w-6xl mx-auto px-4 py-6">
        <h1 className="text-2xl font-bold text-maroon-700 mb-2">Department: {dept}</h1>

        {msg && (
          <div className="mb-4 bg-maroon-50 border border-maroon-200 text-maroon-800 rounded-lg px-4 py-2 text-sm">
            {msg}
          </div>
        )}

        <div className="flex border-b border-gray-200 mb-6">
          {TABS.map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-5 py-2.5 text-sm font-medium border-b-2 -mb-px transition ${
                tab === t ? 'border-maroon-500 text-maroon-600' : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* UPLOAD TAB */}
        {tab === 'Upload' && (
          <div className="space-y-5">
            {/* Faculty and Rooms */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-700 mb-4">Department Files</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {[['Faculty', 'faculty'], ['Rooms', 'rooms']].map(([label, kind]) => (
                  <div key={kind} className="border border-dashed border-gray-300 rounded-lg p-4">
                    <p className="text-sm font-medium text-gray-600 mb-2">{label} Excel (.xlsx)</p>
                    <input
                      type="file"
                      accept=".xlsx"
                      onChange={e => e.target.files[0] && uploadFile(kind, e.target.files[0])}
                      className="text-sm text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded file:border-0 file:bg-maroon-500 file:text-white file:text-sm file:cursor-pointer hover:file:bg-maroon-600"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Curricula */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-700 mb-4">Curricula (up to 3 programs)</h3>
              <div className="space-y-4">
                {SLOTS.map(slot => {
                  const prog = programs[slot]
                  return (
                    <div key={slot} className="border border-gray-100 rounded-lg p-4 bg-gray-50">
                      <div className="flex items-center gap-3 flex-wrap mb-3">
                        <span className="text-sm font-medium text-gray-500 w-20">Program {slot + 1}</span>
                        <input
                          className="border border-gray-200 rounded-lg px-3 py-1.5 text-sm w-48 focus:outline-none focus:ring-2 focus:ring-maroon-400"
                          placeholder="Program code (e.g. BSPSYCH)"
                          value={prog.code}
                          onChange={e => {
                            const updated = [...programs]
                            updated[slot] = { ...prog, code: e.target.value.toUpperCase() }
                            setPrograms(updated)
                          }}
                        />
                        <input
                          type="file"
                          accept=".xlsx"
                          onChange={e => e.target.files[0] && uploadCurriculum(slot, e.target.files[0])}
                          className="text-sm text-gray-500 file:mr-2 file:py-1 file:px-3 file:rounded file:border-0 file:bg-maroon-500 file:text-white file:text-xs file:cursor-pointer hover:file:bg-maroon-600"
                        />
                        <button
                          onClick={() => deleteProgram(slot)}
                          className="flex items-center gap-1 text-red-500 hover:text-red-700 text-sm transition"
                        >
                          <Trash2 className="w-4 h-4" /> Delete
                        </button>
                      </div>

                      {prog.yearLevels.length > 0 && (
                        <div className="flex flex-wrap gap-3 mt-2">
                          {prog.yearLevels.map(y => (
                            <div key={y} className="flex items-center gap-2">
                              <span className="text-xs text-gray-500">Year {y}:</span>
                              <input
                                type="number"
                                min={1}
                                value={prog.blockCounts[y] || 1}
                                onChange={e => {
                                  const updated = [...programs]
                                  updated[slot] = { ...prog, blockCounts: { ...prog.blockCounts, [y]: parseInt(e.target.value) || 1 } }
                                  setPrograms(updated)
                                }}
                                className="w-16 border border-gray-200 rounded px-2 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-maroon-400"
                              />
                              <span className="text-xs text-gray-400">blocks</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <button
                onClick={markReady}
                className="mt-4 flex items-center gap-2 bg-green-600 hover:bg-green-700 text-white px-5 py-2.5 rounded-lg text-sm font-medium transition"
              >
                <CheckCircle className="w-4 h-4" /> Mark Ready
              </button>
            </div>
          </div>
        )}

        {/* CONFIG TAB */}
        {tab === 'Config' && (
          <div className="space-y-5">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-700 mb-4">📅 Schedule Configuration</h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                {[['Lecture Days', 'lecture'], ['Lab Days', 'lab']].map(([label, type]) => (
                  <div key={type}>
                    <p className="text-sm font-medium text-gray-600 mb-2">{label}</p>
                    <div className="flex flex-wrap gap-2">
                      {DAYS.map(day => {
                        const key = type === 'lecture' ? 'lecture_days' : 'lab_days'
                        const checked = (schedCfg[key] || []).includes(day)
                        return (
                          <button
                            key={day}
                            onClick={() => toggleDay(type, day)}
                            className={`px-3 py-1.5 rounded-full text-sm font-medium border transition ${
                              checked
                                ? 'bg-maroon-500 text-white border-maroon-500'
                                : 'bg-white text-gray-600 border-gray-300 hover:border-maroon-400'
                            }`}
                          >
                            {day}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {[['Saturday Subjects', 'sat'], ['Sunday Subjects', 'sun']].map(([label, type]) => {
                  const key = type === 'sat' ? 'saturday_subjects' : 'sunday_subjects'
                  return (
                    <div key={type}>
                      <p className="text-sm font-medium text-gray-600 mb-2">{label}</p>
                      <div className="border border-gray-200 rounded-lg p-3 max-h-48 overflow-y-auto space-y-1">
                        {subjects.length === 0 ? (
                          <p className="text-xs text-gray-400 italic">No subjects uploaded yet.</p>
                        ) : subjects.map(s => (
                          <label key={s.code} className="flex items-start gap-2 cursor-pointer hover:bg-gray-50 rounded px-1 py-0.5">
                            <input
                              type="checkbox"
                              checked={(schedCfg[key] || []).includes(s.code)}
                              onChange={() => toggleSubjectDay(type, s.code)}
                              className="mt-0.5 accent-maroon-500"
                            />
                            <span className="text-xs">
                              <span className="font-medium">{s.code}</span> — {s.name}
                              <span className="text-gray-400 ml-1">({s.program})</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="flex gap-3 mt-5">
                <button
                  onClick={loadSubjects}
                  className="flex items-center gap-2 border border-gray-300 hover:border-maroon-400 text-gray-600 hover:text-maroon-600 px-4 py-2 rounded-lg text-sm transition"
                >
                  <RefreshCw className="w-4 h-4" /> Load Subjects
                </button>
                <button
                  onClick={saveSchedConfig}
                  className="flex items-center gap-2 bg-maroon-500 hover:bg-maroon-600 text-white px-5 py-2 rounded-lg text-sm font-medium transition"
                >
                  💾 Save Config
                </button>
              </div>
            </div>
          </div>
        )}

        {/* RUNS TAB */}
        {tab === 'Runs' && (
          <div className="space-y-4">
            {runs.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-gray-400">
                No schedule runs yet.
              </div>
            ) : runs.map((run, i) => (
              <div key={run.run_id} className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-gray-700">{run.label}</h3>
                  <span className="text-sm text-gray-400">
                    {run.assignments?.length || 0} assignments · {run.conflicts?.length || 0} conflicts
                  </span>
                </div>
                <ScheduleTabs assignments={run.assignments || []} conflicts={run.conflicts || []} />
              </div>
            ))}
          </div>
        )}

        {/* ASSISTANT TAB */}
        {tab === 'Assistant' && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <h3 className="font-semibold text-gray-700 mb-4">💬 Departmental Assistant</h3>
            <div className="border border-gray-200 rounded-lg p-4 h-72 overflow-y-auto space-y-3 mb-4 bg-gray-50">
              {chatLog.length === 0 && (
                <p className="text-center text-gray-400 text-sm mt-20">Ask anything about your schedule...</p>
              )}
              {chatLog.map((m, i) => (
                <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-xs px-4 py-2 rounded-2xl text-sm ${
                    m.role === 'user'
                      ? 'bg-maroon-500 text-white rounded-br-none'
                      : 'bg-white border border-gray-200 text-gray-700 rounded-bl-none'
                  }`}>
                    {m.text}
                  </div>
                </div>
              ))}
              <div ref={chatEndRef} />
            </div>
            <div className="flex gap-2">
              <input
                className="flex-1 border border-gray-200 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400"
                placeholder="Ask your department assistant..."
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && sendChat()}
              />
              <button
                onClick={sendChat}
                className="bg-maroon-500 hover:bg-maroon-600 text-white px-4 py-2 rounded-lg transition"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}