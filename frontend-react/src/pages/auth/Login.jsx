import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import API from '../../api'
import { GraduationCap, Zap, Moon, Sun } from 'lucide-react'

export default function Login() {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [isDarkMode, setIsDarkMode] = useState(false)
  const { login } = useAuth()
  const navigate = useNavigate()

  useEffect(() => {
    const saved = localStorage.getItem('theme')
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    if (saved === 'dark' || (!saved && prefersDark)) {
      setIsDarkMode(true)
      document.documentElement.classList.add('dark')
    } else {
      setIsDarkMode(false)
      document.documentElement.classList.remove('dark')
    }
  }, [])

  const toggleDarkMode = () => {
    setIsDarkMode((prev) => {
      const next = !prev
      if (next) {
        document.documentElement.classList.add('dark')
        localStorage.setItem('theme', 'dark')
      } else {
        document.documentElement.classList.remove('dark')
        localStorage.setItem('theme', 'light')
      }
      return next
    })
  }

  const handleLogin = async (e) => {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const form = new FormData()
      form.append('username', username)
      form.append('password', password)
      const res = await API.post('/auth/login', form)
      login(res.data)
      navigate(res.data.role === 'admin' ? '/admin' : '/secretary')
    } catch (err) {
      setError(err.response?.data?.detail || 'Login failed')
    } finally {
      setLoading(false)
    }
  }

  const fillPrototype = (user, pass) => {
    setUsername(user)
    setPassword(pass)
  }

  return (
    <div className={`${isDarkMode ? 'dark' : ''} min-h-screen font-sans`}>
      <div className="min-h-screen bg-gradient-to-tr from-[#f9e0e0] via-[#f7d6d6] to-[#f4cccc] dark:bg-gradient-to-tr dark:from-[#110505] dark:via-[#1a0a0a] dark:to-[#220d0d] bg-grid-pattern transition-colors duration-300 relative flex flex-col md:flex-row">
        
        {/* Dark Mode Toggle */}
        <div className="absolute top-8 right-12 z-10">
          <button
            onClick={toggleDarkMode}
            className="flex items-center gap-2 text-gray-800 dark:text-gray-300 hover:opacity-80 transition"
          >
            {isDarkMode ? (
              <>
                <Sun className="w-4 h-4" />
                <span className="text-xs font-medium uppercase tracking-wider">Light Mode</span>
              </>
            ) : (
              <>
                <Moon className="w-4 h-4" />
                <span className="text-xs font-medium uppercase tracking-wider">Dark Mode</span>
              </>
            )}
          </button>
        </div>

        {/* Left Section: Branding & Features */}
        <div className="w-full md:w-[55%] p-12 md:pl-24 md:pr-12 flex flex-col justify-center">
          <div className="mb-12 flex items-center">
            <GraduationCap className="w-8 h-8 mr-2 text-yellow-500" />
            <span className="text-4xl font-bold tracking-tight text-orange-400">Isked</span>
            <Zap className="w-8 h-8 text-yellow-500 mx-1" fill="currentColor" />
            <span className="text-4xl font-bold tracking-tight text-red-800 dark:text-red-700">EU</span>
          </div>

          <h1 className="text-5xl md:text-6xl font-bold text-black dark:text-white mb-6 uppercase tracking-tight">
            Welcome to IskedEU
          </h1>
          <p className="text-lg text-gray-900 dark:text-gray-200 mb-16 max-w-lg leading-relaxed">
            Generate optimized class schedules, manage faculty and resources, and resolve conflicts in one system
          </p>

          <div>
            <h3 className="text-sm text-gray-700 dark:text-gray-400 mb-2">Features</h3>
            <ul className="space-y-1 text-sm text-gray-900 dark:text-gray-300 list-disc list-inside ml-1">
              <li>Automated schedule generation</li>
              <li>Conflict detection and resolution</li>
              <li>Real-time validation</li>
            </ul>
          </div>
        </div>

        {/* Right Section: Login Form */}
        <div className="w-full md:w-[45%] p-8 md:pr-24 md:pl-12 flex flex-col justify-center">
          
          <div className="w-full max-w-md bg-[#fafafa] dark:bg-[#1a1a1a] rounded-xl shadow-2xl border border-gray-300 dark:border-gray-700 mb-8 overflow-hidden transition-colors duration-300">
            <div className="px-8 py-5 border-b border-gray-300 dark:border-gray-700">
              <h2 className="text-gray-800 dark:text-gray-200 text-sm font-medium">Log in to your department account</h2>
            </div>
            
            <form onSubmit={handleLogin} className="p-8 space-y-6">
              <div>
                <label className="block text-[10px] font-bold text-gray-600 dark:text-gray-400 uppercase tracking-widest mb-2">Email</label>
                <input
                  type="text"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white dark:bg-[#111] border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-red-700 dark:text-white transition-colors text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-gray-600 dark:text-gray-400 uppercase tracking-widest mb-2">Password</label>
                <input
                  type="password"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white dark:bg-[#111] border border-gray-300 dark:border-gray-700 rounded-md focus:outline-none focus:ring-1 focus:ring-red-700 dark:text-white transition-colors text-sm"
                  required
                />
              </div>

              {error && (
                <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 rounded-md px-4 py-2 text-sm">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#a30000] hover:bg-[#8b0000] disabled:opacity-50 text-white font-medium py-2.5 rounded-md transition text-sm mt-4"
              >
                {loading ? 'Signing in...' : 'Login'}
              </button>
            </form>
          </div>

          {/* Prototype Accounts */}
          <div className="w-full max-w-md pl-1">
            <h3 className="text-[10px] font-bold text-gray-700 dark:text-gray-400 uppercase tracking-widest mb-3">Accounts for prototype only</h3>
            <div className="flex gap-3">
              <button onClick={() => fillPrototype('ccms', 'ccms')} className="bg-[#a30000] hover:bg-[#8b0000] text-white text-[10px] font-bold uppercase px-8 py-2 rounded-md transition shadow-sm">
                CCMS
              </button>
              <button onClick={() => fillPrototype('casced', 'casced')} className="bg-[#a30000] hover:bg-[#8b0000] text-white text-[10px] font-bold uppercase px-6 py-2 rounded-md transition shadow-sm">
                CAS/CED
              </button>
              <button onClick={() => fillPrototype('admin', 'admin')} className="bg-[#a30000] hover:bg-[#8b0000] text-white text-[10px] font-bold uppercase px-8 py-2 rounded-md transition shadow-sm">
                ADMIN
              </button>
            </div>
          </div>

        </div>
      </div>
    </div>
  )
}