import { createContext, useContext, useState, useEffect } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)

  useEffect(() => {
    const token = localStorage.getItem('token')
    const role = localStorage.getItem('role')
    const dept = localStorage.getItem('dept')
    const username = localStorage.getItem('username')
    if (token) setUser({ token, role, dept, username })
  }, [])

  const login = (data) => {
    localStorage.setItem('token', data.access_token)
    localStorage.setItem('role', data.role)
    localStorage.setItem('dept', data.dept_code || '')
    localStorage.setItem('username', data.username)
    setUser({
      token: data.access_token, role: data.role, dept: data.dept_code,
      username: data.username
    })
  }

  const logout = () => {
    // clear only the auth keys — localStorage.clear() was also wiping the saved
    // 'theme' preference, so the next screen fell back to the OS/browser's
    // dark-mode setting instead of what the user had actually chosen.
    localStorage.removeItem('token')
    localStorage.removeItem('role')
    localStorage.removeItem('dept')
    localStorage.removeItem('username')
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)