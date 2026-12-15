import { Loader2 } from 'lucide-react'
import { AuthScreen } from './components/auth/AuthScreen'
import { AppShell } from './components/layout/AppShell'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { SyncProvider } from './contexts/SyncContext'
import { ThemeProvider } from './contexts/ThemeContext'

function AppContent() {
  const { user, loading } = useAuth()

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-950 text-slate-300">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
        <p className="text-sm text-slate-400">Verificando sesión...</p>
      </div>
    )
  }

  if (!user) {
    return <AuthScreen />
  }

  return (
    <SyncProvider>
      <AppShell />
    </SyncProvider>
  )
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </ThemeProvider>
  )
}

export default App
