import { useCallback, useEffect, useRef, useState } from 'react'
import { useKumoToastManager } from '@cloudflare/kumo'
import { useAuthenticatedApi } from '../../AuthContext'

// Toasted once per page load, not on every re-check.
let toasted = false

/**
 * For an admin: how many usage alerts nobody has marked seen, and a re-check to call when the menu
 * opens. Toasts once per page load when there are some. Always 0 for everyone else, with no call.
 */
export function useUnseenUsageAlerts(): { unseen: number; recheck: () => void } {
  const { authenticatedApi, isAdmin } = useAuthenticatedApi()
  const toasts = useKumoToastManager()
  const [unseen, setUnseen] = useState(0)
  const checking = useRef(false)

  const recheck = useCallback(() => {
    if (!isAdmin || checking.current) return
    checking.current = true
    ;(async () => {
      const api = await authenticatedApi.getAdminApi()
      if (!api) return
      try {
        // A backend older than the Users page rejects this as an unknown method: no badge.
        const alerts = await api.listUsageAlerts()
        const count = alerts.filter((a) => !a.acknowledged).length
        setUnseen(count)
        if (count > 0 && !toasted) {
          toasted = true
          toasts.add({
            title: `${count} usage alert${count === 1 ? '' : 's'}`,
            description: 'Someone is near or at a spend limit. See Users → User Management.',
            variant: 'warning',
          })
        }
      } finally {
        api[Symbol.dispose]?.()
      }
    })().catch(() => { /* no badge on failure */ }).finally(() => { checking.current = false })
  }, [authenticatedApi, isAdmin, toasts])

  useEffect(() => { recheck() }, [recheck])

  return { unseen: isAdmin ? unseen : 0, recheck }
}
