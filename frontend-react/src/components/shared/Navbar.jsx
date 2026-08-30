import { useAuth } from '../../context/AuthContext'
import { useNavigate } from 'react-router-dom'
import { LogOut, Calendar } from 'lucide-react'

export default function Navbar() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  return (
    <nav className="bg-maroon-500 text-white shadow-lg">
      <div className="max-w-7xl mx-auto px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Calendar className="w-6 h-6" />
          <span className="text-xl font-bold tracking-wide">iSkedEU</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-maroon-100">
            👤 {user?.username} ({user?.role}{user?.dept ? ` — ${user.dept}` : ''})
          </span>
          <button
            onClick={handleLogout}
            className="flex items-center gap-1 bg-maroon-700 hover:bg-maroon-800 px-3 py-1.5 rounded text-sm transition"
          >
            <LogOut className="w-4 h-4" /> Logout
          </button>
        </div>
      </div>
    </nav>
  )
}
