import { useEffect, useState } from 'react'
import type { RpcStub } from 'capnweb'
import type { AdminApi } from '@gadgets/workshop-shared/api'
import { useAuthenticatedApi } from '../../AuthContext'

/** What useAdminApi() gives: the capability once minted, or why there is none. */
export type AdminApiState =
  | { status: 'loading' }
  | { status: 'denied' }
  | { status: 'error' }
  | { status: 'ready'; api: RpcStub<AdminApi> }

/**
 * Mint the admin capability once for the calling component (the access check is the server's)
 * and dispose of it on unmount. Non-admins get 'denied' without a call.
 */
export function useAdminApi(): AdminApiState {
  const { authenticatedApi, isAdmin } = useAuthenticatedApi()
  const [state, setState] = useState<AdminApiState>(isAdmin ? { status: 'loading' } : { status: 'denied' })

  useEffect(() => {
    if (!isAdmin) {
      setState({ status: 'denied' })
      return
    }
    setState({ status: 'loading' })
    let cancelled = false
    let stub: RpcStub<AdminApi> | null = null
    authenticatedApi.getAdminApi().then(
      (api) => {
        if (cancelled) {
          api?.[Symbol.dispose]?.()
          return
        }
        if (!api) {
          setState({ status: 'denied' })
          return
        }
        stub = api
        setState({ status: 'ready', api })
      },
      (err: unknown) => {
        if (cancelled) return
        console.error('Failed to open the admin API:', err)
        setState({ status: 'error' })
      },
    )
    return () => {
      cancelled = true
      stub?.[Symbol.dispose]?.()
    }
  }, [authenticatedApi, isAdmin])

  return state
}

const readDarkMode = () => document.documentElement.getAttribute('data-mode') === 'dark'

/** Whether the page is in dark mode, following changes to <html data-mode>. */
export function useDarkMode(): boolean {
  const [dark, setDark] = useState(readDarkMode)
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(readDarkMode()))
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode'] })
    return () => observer.disconnect()
  }, [])
  return dark
}
