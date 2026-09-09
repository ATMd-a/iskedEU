import { createContext, useContext, useState, useEffect } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)

  useEffect(() => {
    const token = localStorage.getItem('token')
    const role = localStorage.getItem('role')
    const dept = localStorage.getItem('dept')
    const username = localStorage.getItem('username')
    const isGEProvider = localStorage.getItem('is_ge_provider') === 'true'
    if (token) setUser({ token, role, dept, username, isGEProvider })
  }, [])

  const login = (data) => {
    localStorage.setItem('token', data.access_token)
    localStorage.setItem('role', data.role)
    localStorage.setItem('dept', data.dept_code || '')
    localStorage.setItem('username', data.username)
    localStorage.setItem('is_ge_provider', data.is_ge_provider ? 'true' : 'false')
    setUser({
      token: data.access_token, role: data.role, dept: data.dept_code,
      username: data.username, isGEProvider: !!data.is_ge_provider
    })
  }

  const logout = () => {
    localStorage.clear()
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)