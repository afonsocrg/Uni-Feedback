import {
  logout as apiLogout,
  refreshToken as apiRefreshToken,
  getProfile,
  MeicFeedbackAPIError,
  type ProfileResponse
} from '@uni-feedback/api-client'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useLocalStorage } from '~/hooks'
import { identifyUser, resetUser } from '~/utils/analytics'
import { STORAGE_KEYS } from '~/utils/constants'
import { detectLang, getLocalePath, isProfilePath } from '~/utils/i18n-routes'
import {
  AuthContext,
  type AuthContextType,
  type AuthUser
} from '../context/AuthContext'

interface AuthProviderProps {
  children: React.ReactNode
}

export function AuthProvider({ children }: AuthProviderProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [user, setUserInternal] = useLocalStorage<AuthUser | null>(
    STORAGE_KEYS.AUTH_USER,
    null
  )
  const [isLoading, setIsLoading] = useState(true)
  const [isLoggingOut, setIsLoggingOut] = useState(false)

  // Track previous pathname to detect actual navigation changes
  const prevPathnameRef = useRef(location.pathname)

  // Wrapper for setUser that also identifies in PostHog
  const setUser = useCallback(
    (newUser: AuthUser | null) => {
      setUserInternal(newUser)
      if (newUser) {
        identifyUser(newUser.id.toString(), {
          email: newUser.email,
          username: newUser.username,
          role: newUser.role
        })
      } else {
        resetUser()
      }
    },
    [setUserInternal]
  )

  // Fetch user from session on mount (client-side only)
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const response: ProfileResponse = await getProfile()
        setUser(response.user)

        // Identify user in PostHog for user-level analytics
        if (response.user) {
          identifyUser(response.user.id.toString(), {
            email: response.user.email,
            username: response.user.username,
            role: response.user.role
          })
        }
      } catch (error) {
        // Not logged in or session expired. A network error or a 5xx keeps the
        // cached user: the next request will tell (and refresh) for real.
        if (error instanceof MeicFeedbackAPIError && error.status === 401) {
          setUser(null)
        }
      } finally {
        setIsLoading(false)
      }
    }

    checkAuth()
  }, [setUser])

  // Reset isLoggingOut flag when location actually changes (not just on re-render)
  useEffect(() => {
    if (isLoggingOut && prevPathnameRef.current !== location.pathname) {
      setIsLoggingOut(false)
    }
    prevPathnameRef.current = location.pathname
  }, [location.pathname, isLoggingOut])

  const isAuthenticated = !!user

  const logout = async (): Promise<void> => {
    setIsLoading(true)
    setIsLoggingOut(true)

    const lang = detectLang(location.pathname)
    const feedbackEditPattern =
      lang === 'en'
        ? /^\/en\/feedback\/[^/]+\/edit(\/.*)?$/
        : /^\/feedback\/[^/]+\/editar(\/.*)?$/
    const isOnProtectedRoute =
      isProfilePath(location.pathname, lang) ||
      feedbackEditPattern.test(location.pathname)

    try {
      await apiLogout()
    } catch (error) {
      console.error('Logout failed:', error)
    } finally {
      setUser(null)
      setIsLoading(false)

      // Reset PostHog user identification
      resetUser()

      // Navigate away from protected routes after clearing auth state
      if (isOnProtectedRoute) {
        navigate(getLocalePath('home', lang))
      }

      // isLoggingOut will be reset by the useEffect watching location.pathname
    }
  }

  const refreshAuth = async (): Promise<void> => {
    try {
      const response = await apiRefreshToken()
      setUser(response.user)

      // Identify user in PostHog after refresh
      if (response.user) {
        identifyUser(response.user.id.toString(), {
          email: response.user.email,
          username: response.user.username,
          role: response.user.role
        })
      }
    } catch (error) {
      console.error('Token refresh failed:', error)
      // Only a 401 means the session is gone; a network error or a 5xx says
      // nothing about it.
      if (error instanceof MeicFeedbackAPIError && error.status === 401) {
        setUser(null)
      }
      throw error
    }
  }

  const value: AuthContextType = {
    user,
    isLoading,
    isAuthenticated,
    isLoggingOut,
    logout,
    refreshAuth,
    setUser
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
