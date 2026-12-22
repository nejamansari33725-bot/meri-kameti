import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function ProtectedRoute({
  children,
  adminOnly = false,
  requiredPermission = null,
  anyHelperPermission = false
}) {
  const { user, loading, hasPermission, hasAnyHelperPermission } = useAuth()

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-4 border-primary-600 border-t-transparent"></div>
    </div>
  )

  if (!user) return <Navigate to="/login" />
  if (adminOnly && user.role !== 'admin') return <Navigate to="/dashboard" />
  if (requiredPermission && !hasPermission(requiredPermission)) return <Navigate to="/dashboard" />
  if (anyHelperPermission && user.role !== 'admin' && !hasAnyHelperPermission) return <Navigate to="/dashboard" />

  return children
}
