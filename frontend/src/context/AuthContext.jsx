import { createContext, useContext, useEffect, useState } from 'react'
import api from '../api/axios'

const AuthContext = createContext(null)

function readStoredPermissions() {
  try {
    const raw = localStorage.getItem('permissions')
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function parseJwtPayload(token) {
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(base64))
  } catch {
    return null
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const token = localStorage.getItem('token')
    const role = localStorage.getItem('role')
    const name = localStorage.getItem('name')
    const profile_photo = localStorage.getItem('profile_photo') || ''
    const permissions = readStoredPermissions()
    const id = localStorage.getItem('user_id') ? Number(localStorage.getItem('user_id')) : null

    if (token && role) {
      setUser({ id, token, role, name, profile_photo, permissions })
      // Refresh live permissions & identity from backend so granted/revoked powers take effect immediately
      api.get('/auth/me')
        .then((res) => {
          const me = res.data?.data
          if (!me) return
          const freshPerms = me.permissions || {}
          localStorage.setItem('role', me.role)
          localStorage.setItem('name', me.name)
          localStorage.setItem('user_id', String(me.id))
          if (me.profile_photo !== undefined) {
            localStorage.setItem('profile_photo', me.profile_photo || '')
          }
          localStorage.setItem('permissions', JSON.stringify(freshPerms))
          setUser((prev) => prev ? {
            ...prev,
            id: me.id,
            phone: me.phone,
            role: me.role,
            name: me.name,
            profile_photo: me.profile_photo || '',
            permissions: freshPerms
          } : prev)
        })
        .catch(() => {})
    }
    setLoading(false)
  }, [])

  const login = (token, role, name, profile_photo, permissions) => {
    localStorage.setItem('token', token)
    localStorage.setItem('role', role)
    localStorage.setItem('name', name)
    if (profile_photo !== undefined) {
      localStorage.setItem('profile_photo', profile_photo || '')
    }
    const nextPerms = permissions !== undefined ? (permissions || {}) : readStoredPermissions()
    localStorage.setItem('permissions', JSON.stringify(nextPerms))
    const decoded = parseJwtPayload(token)
    if (decoded?.id) {
      localStorage.setItem('user_id', String(decoded.id))
    }
    const currentPhoto = profile_photo !== undefined ? profile_photo : (localStorage.getItem('profile_photo') || '')
    setUser((prev) => ({
      ...(prev || {}),
      id: decoded?.id ?? prev?.id ?? null,
      phone: decoded?.phone ?? prev?.phone ?? '',
      token,
      role,
      name,
      profile_photo: currentPhoto,
      permissions: nextPerms
    }))
  }

  const updateUserPhoto = (photoUrl) => {
    localStorage.setItem('profile_photo', photoUrl || '')
    setUser(prev => prev ? { ...prev, profile_photo: photoUrl } : prev)
  }

  const logout = () => {
    localStorage.clear()
    setUser(null)
  }

  const hasPermission = (key) => {
    if (!user) return false
    if (user.role === 'admin') return true
    return Boolean(user.permissions?.[key])
  }

  const hasAnyHelperPermission = Boolean(
    user && user.role !== 'admin' && Object.values(user.permissions || {}).some(Boolean)
  )

  return (
    <AuthContext.Provider value={{
      user,
      login,
      updateUserPhoto,
      logout,
      loading,
      hasPermission,
      hasAnyHelperPermission
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
