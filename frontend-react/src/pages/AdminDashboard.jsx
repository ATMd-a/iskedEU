import { useState, useEffect } from 'react'
import Navbar from '../components/Navbar'
import ScheduleTabs from '../components/ScheduleTabs'
import AgentInsights from '../components/AgentInsights'
import API from '../api'
import { RefreshCw, Play, Plus, Trash2, Users, Calendar, BarChart3 } from 'lucide-react'

const TABS = ['Status', 'Schedule', 'Runs', 'Users']

export default function AdminDashboard() {
  const [tab, setTab] = useState('Status')
  const [status, setStatus] = useState({})
  const [scheduleData, setScheduleData] = useState(null)
  const [runs, setRuns] = useState([])
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(false)
  const [msg, setMsg] = useState('')
  const [resetConfirm, setResetConfirm] = useState('')
  const [newUser, setNewUser] = useState({ username: '', password: '', role: 'secretary', dept_code: '' })

  useEffect(() => { loadStatus() }, [])

  const loadStatus = async () => {
    try {
      const res = await API.get('/admin/status')
      setStatus(res.data)
    } catch { setMsg('❌ Failed to load status') }
  }

  const savePattern = async (dept, pattern) => {
    try {
      await API.post(`/admin/dept/${dept}/pattern`, { pattern })
      setMsg(`✅ Pattern saved for ${dept}`)
      loadStatus()
    } catch { setMsg('❌ Failed to save pattern') }
  }

  const runSchedule = async (semester) => {
    setLoading(true)
    setMsg(`📅 Running semester ${semester}...`)
    try {
      const res = await API.post('/admin/run_schedule', { semester })
      setScheduleData(res.data)
      setMsg(`✅ Schedule complete — ${res.data.label}`)
      setTab('Schedule')
    } catch { setMsg('❌ Scheduling failed') }
    finally { setLoading(false) }
  }

  const loadRuns = async () => {
    try {
      const res = await API.get('/admin/schedule/runs')
      setRuns(res.data)
    } catch { setMsg('❌ Failed to load runs') }
  }

  const loadUsers = async () => {
    try {
      const res = await API.get('/admin/users')
      setUsers(res.data)
    } catch { setMsg('❌ Failed to load users') }
  }

  const createUser = async () => {
    try {
      await API.post('/admin/users/create', newUser)
      setMsg(`✅ User created: ${newUser.username}`)
      setNewUser({ username: '', password: '', role: 'secretary', dept_code: '' })
      loadUsers()
    } catch { setMsg('❌ Failed to create user') }
  }

  const deleteUser = async (id) => {
    try {
      await API.delete(`/admin/users/${id}`)
      setMsg('🗑 User deleted')
      loadUsers()
    } catch { setMsg('❌ Failed to delete user') }
  }

  const resetScheduleData = async () => {
    if (resetConfirm !== 'RESET') {
      setMsg('⚠️ Type RESET in the confirmation box first')
      return
    }
    try {
      await API.delete('/admin/reset/schedule_data')
      setMsg('🗑 All schedule runs cleared')
      setScheduleData(null)
      setRuns([])
      setResetConfirm('')
    } catch { setMsg('❌ Reset failed') }
  }

  const resetAll = async () => {
    if (resetConfirm !== 'RESET ALL') {
      setMsg('⚠️ Type RESET ALL in the confirmation box first')
      return
    }
    try {
      await API.delete('/admin/reset/all')
      setMsg('🗑 All data cleared — departments must re-upload faculty and rooms')
      setScheduleData(null)
      setRuns([])
      setResetConfirm('')
      loadStatus()
    } catch { setMsg('❌ Reset failed') }
  }

  return (
    <div className="min-h-screen bg-gray-50">
      <Navbar />

      <div className="max-w-7xl mx-auto px-4 py-6">
        <h1 className="text-2xl font-bold text-maroon-700 mb-2">Admin Panel</h1>

        {msg && (
          <div className="mb-4 bg-maroon-50 border border-maroon-200 text-maroon-800 rounded-lg px-4 py-2 text-sm">
            {msg}
          </div>
        )}

        {/* Tabs */}
        <div className="flex border-b border-gray-200 mb-6">
          {TABS.map(t => (
            <button
              key={t}
              onClick={() => {
                setTab(t)
                if (t === 'Runs') loadRuns()
                if (t === 'Users') loadUsers()
              }}
              className={`px-5 py-2.5 text-sm font-medium border-b-2 -mb-px transition ${
                tab === t
                  ? 'border-maroon-500 text-maroon-600'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* STATUS TAB */}
        {tab === 'Status' && (
          <div className="space-y-6">

            {/* Refresh */}
            <button
              onClick={loadStatus}
              className="flex items-center gap-2 bg-maroon-500 hover:bg-maroon-600 text-white px-4 py-2 rounded-lg text-sm transition"
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>

            {/* Department cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              {Object.entries(status).map(([dept, d]) => (
                <div key={dept} className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-maroon-700 text-lg">{dept}</h3>
                    <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                      d.ready ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'
                    }`}>
                      {d.ready ? '✅ Ready' : '⏳ Not Ready'}
                    </span>
                  </div>
                  <div className="space-y-1 text-sm text-gray-600">
                    <div>Programs: <span className="font-medium">{d.programs?.join(', ') || '—'}</span></div>
                    <div>Subjects: <span className="font-medium">{d.total_subjects}</span></div>
                    <div>Faculty: <span className="font-medium">{d.faculty}</span></div>
                    <div>Rooms: <span className="font-medium">{d.rooms}</span></div>
                  </div>
                  <div className="mt-3">
                    <label className="text-xs text-gray-500 block mb-1">Pattern</label>
                    <select
                      defaultValue={d.pattern || 'standard'}
                      onChange={e => savePattern(dept, e.target.value)}
                      className="w-full text-sm border border-gray-200 rounded px-2 py-1 focus:outline-none focus:ring-1 focus:ring-maroon-400"
                    >
                      <option value="standard">Standard (MW/TTH/F)</option>
                      <option value="lecture_lab_split">Lecture/Lab Split</option>
                    </select>
                  </div>
                </div>
              ))}
            </div>

            {/* Run schedule */}
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-700 mb-3 flex items-center gap-2">
                <Calendar className="w-4 h-4" /> Run Schedule
              </h3>
              <div className="flex flex-wrap gap-3">
                {[['1st Semester', 1], ['2nd Semester', 2], ['Summer', 3]].map(([label, sem]) => (
                  <button
                    key={sem}
                    onClick={() => runSchedule(sem)}
                    disabled={loading}
                    className="flex items-center gap-2 bg-maroon-500 hover:bg-maroon-600 disabled:opacity-50 text-white px-5 py-2.5 rounded-lg text-sm font-medium transition"
                  >
                    <Play className="w-4 h-4" /> {label}
                  </button>
                ))}
              </div>
            </div>

            {/* DANGER ZONE */}
            <div className="bg-white rounded-xl border-2 border-red-200 p-5">
              <h3 className="font-semibold text-red-700 mb-1 flex items-center gap-2">
                ⚠️ Danger Zone
              </h3>
              <p className="text-sm text-gray-500 mb-4">
                These actions cannot be undone. Subjects, programs, and block counts are preserved.
                Faculty and rooms must be re-uploaded by each department at the start of each semester.
              </p>

              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <p className="text-sm font-medium text-gray-700">Clear Schedule Runs</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Deletes all past schedule results. Faculty, rooms, and subjects stay intact.
                    </p>
                  </div>
                  <button
                    onClick={resetScheduleData}
                    className="flex-shrink-0 bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition"
                  >
                    🗑 Clear Runs
                  </button>
                </div>

                <hr className="border-red-100" />

                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div>
                    <p className="text-sm font-medium text-gray-700">New Semester Reset</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      Clears schedule runs, faculty data, room data, and ready status.
                      Use at the start of each new semester. Departments re-upload only faculty and rooms.
                      Subjects and block counts are kept.
                    </p>
                  </div>
                  <button
                    onClick={resetAll}
                    className="flex-shrink-0 bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-medium transition"
                  >
                    🔴 New Semester Reset
                  </button>
                </div>

                <div className="mt-2 p-3 bg-red-50 rounded-lg">
                  <label className="block text-xs text-gray-500 mb-2">
                    Type <code className="bg-white border border-red-200 px-1.5 py-0.5 rounded text-red-600 font-mono">RESET</code> to clear runs,
                    or <code className="bg-white border border-red-200 px-1.5 py-0.5 rounded text-red-600 font-mono">RESET ALL</code> for new semester reset:
                  </label>
                  <input
                    className="border border-red-200 rounded-lg px-3 py-2 text-sm w-56 focus:outline-none focus:ring-2 focus:ring-red-400 bg-white"
                    placeholder="Type to confirm..."
                    value={resetConfirm}
                    onChange={e => setResetConfirm(e.target.value)}
                  />
                </div>
              </div>
            </div>

          </div>
        )}

        {/* SCHEDULE TAB */}
        {tab === 'Schedule' && (
          <div className="space-y-6">
            {scheduleData ? (
              <>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-semibold text-gray-700 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4" /> {scheduleData.label}
                    </h3>
                    <span className="text-sm text-gray-400">
                      {scheduleData.assignments?.length} assignments · {scheduleData.conflicts?.length} conflicts
                    </span>
                  </div>
                  <ScheduleTabs
                    assignments={scheduleData.assignments || []}
                    conflicts={scheduleData.conflicts || []}
                  />
                </div>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
                  <AgentInsights data={scheduleData} />
                </div>
              </>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 p-10 text-center text-gray-400">
                No schedule run yet. Go to the Status tab and run a schedule.
              </div>
            )}
          </div>
        )}

        {/* RUNS TAB */}
        {tab === 'Runs' && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-maroon-50">
                    {['ID', 'Label', 'Semester', 'Created At', 'By'].map(h => (
                      <th key={h} className="px-3 py-2 text-left text-maroon-700 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {runs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center py-8 text-gray-400">No runs yet.</td>
                    </tr>
                  ) : runs.map(r => (
                    <tr key={r.run_id} className="border-t border-gray-100 hover:bg-gray-50">
                      <td className="px-3 py-2 text-gray-400">{r.run_id}</td>
                      <td className="px-3 py-2 font-medium">{r.label}</td>
                      <td className="px-3 py-2">{r.semester}</td>
                      <td className="px-3 py-2 text-gray-400">{r.created_at}</td>
                      <td className="px-3 py-2">{r.created_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* USERS TAB */}
        {tab === 'Users' && (
          <div className="space-y-4">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
              <h3 className="font-semibold text-gray-700 mb-4 flex items-center gap-2">
                <Plus className="w-4 h-4" /> Create User
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
                <input
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400"
                  placeholder="Username"
                  value={newUser.username}
                  onChange={e => setNewUser({ ...newUser, username: e.target.value })}
                />
                <input
                  type="password"
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400"
                  placeholder="Password"
                  value={newUser.password}
                  onChange={e => setNewUser({ ...newUser, password: e.target.value })}
                />
                <select
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400"
                  value={newUser.role}
                  onChange={e => setNewUser({ ...newUser, role: e.target.value })}
                >
                  <option value="secretary">Secretary</option>
                  <option value="admin">Admin</option>
                </select>
                <input
                  className="border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-maroon-400"
                  placeholder="Dept code (e.g. CBA)"
                  value={newUser.dept_code}
                  onChange={e => setNewUser({ ...newUser, dept_code: e.target.value.toUpperCase() })}
                />
              </div>
              <button
                onClick={createUser}
                className="bg-maroon-500 hover:bg-maroon-600 text-white px-4 py-2 rounded-lg text-sm font-medium transition"
              >
                ➕ Create User
              </button>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-gray-700 flex items-center gap-2">
                  <Users className="w-4 h-4" /> All Users
                </h3>
                <button
                  onClick={loadUsers}
                  className="text-sm text-maroon-600 hover:text-maroon-800 flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Refresh
                </button>
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-maroon-50">
                    {['ID', 'Username', 'Role', 'Dept', 'Created', ''].map(h => (
                      <th key={h} className="px-3 py-2 text-left text-maroon-700 font-medium">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.id} className="border-t border-gray-100 hover:bg-gray-50">
                      <td className="px-3 py-2 text-gray-400">{u.id}</td>
                      <td className="px-3 py-2 font-medium">{u.username}</td>
                      <td className="px-3 py-2">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                          u.role === 'admin'
                            ? 'bg-maroon-100 text-maroon-700'
                            : 'bg-blue-100 text-blue-700'
                        }`}>
                          {u.role}
                        </span>
                      </td>
                      <td className="px-3 py-2">{u.dept_code || '—'}</td>
                      <td className="px-3 py-2 text-gray-400 text-xs">{u.created_at?.slice(0, 10)}</td>
                      <td className="px-3 py-2">
                        <button
                          onClick={() => deleteUser(u.id)}
                          className="text-red-400 hover:text-red-600 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>
    </div>
  )
}