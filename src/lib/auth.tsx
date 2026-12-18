import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useMemo } from 'react'
import { api } from './api'

export interface SessionUser {
  id: string
  name: string
  email: string
  locale: string
  isSuperadmin: boolean
  avatarUrl?: string | null
  twoFactorEnabled?: boolean
}

export interface Membership {
  tenantId: string
  role: 'owner' | 'staff' | 'student'
  slug: string
  name: string
  logoUrl?: string | null
}

interface Session {
  user: SessionUser | null
  memberships: Membership[]
}

const AuthContext = createContext<{
  user: SessionUser | null
  memberships: Membership[]
  loading: boolean
  refresh: () => Promise<void>
  logout: () => Promise<void>
} | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient()
  const { data, isLoading } = useQuery<Session>({
    queryKey: ['session'],
    queryFn: () => api.get<Session>('/api/auth/me'),
    staleTime: 30_000,
  })

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['session'] })
  }, [queryClient])

  const logout = useCallback(async () => {
    await api.post('/api/auth/logout')
    queryClient.clear()
    window.location.href = '/'
  }, [queryClient])

  const value = useMemo(
    () => ({
      user: data?.user ?? null,
      memberships: data?.memberships ?? [],
      loading: isLoading,
      refresh,
      logout,
    }),
    [data, isLoading, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth harus dipakai di dalam AuthProvider')
  return ctx
}

export function membershipFor(memberships: Membership[], slug?: string) {
  if (!slug) return null
  return memberships.find((m) => m.slug === slug) ?? null
}
