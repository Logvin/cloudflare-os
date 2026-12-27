import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { isNavSection, type NavSection } from '@gadgets/workshop-shared/api'
import { useAuthenticatedApi } from '../../AuthContext'
import { logRpcFailure } from '../../rpcErrors'

type NavVisibility = {
  /** Whether `section` is out of the sidebar: hidden by the user, or not known yet. */
  isHidden: (section: NavSection) => boolean
  /** The user's choice for each section, or null until it has loaded. */
  hidden: readonly NavSection[] | null
  /** Show or hide `section` in the user's own sidebar. Rejects, leaving it as it was, on failure. */
  setVisible: (section: NavSection, visible: boolean) => Promise<void>
}

const NavVisibilityContext = createContext<NavVisibility | null>(null)

// Remembered per user in this browser, so the sidebar draws the user's choice on load instead of
// flashing the sections in or out once the server answers.
const cacheKey = (userId: string) => `gadgets:hidden-nav:${userId}`

function readCache(userId: string | undefined): NavSection[] | null {
  if (!userId) return null
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(cacheKey(userId)) ?? 'null')
    return Array.isArray(parsed) ? parsed.filter(isNavSection) : null
  } catch {
    return null
  }
}

function writeCache(userId: string | undefined, hidden: readonly NavSection[]) {
  if (!userId) return
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify(hidden))
  } catch {
    // Storage full or blocked: the server still has the choice.
  }
}

/** Loads the user's sidebar choices (Profile → Visibility) for the sidebar and the Profile page. */
export function NavVisibilityProvider({ children }: { children: React.ReactNode }) {
  const { authenticatedApi, currentUser } = useAuthenticatedApi()
  const userId = currentUser?.id
  const [hidden, setHidden] = useState<readonly NavSection[] | null>(() => readCache(userId))
  const hiddenRef = useRef(hidden)
  hiddenRef.current = hidden

  useEffect(() => {
    let cancelled = false
    setHidden(readCache(userId))
    authenticatedApi.getHiddenNavSections().then(
      (sections) => {
        if (cancelled) return
        setHidden(sections)
        writeCache(userId, sections)
      },
      (err: unknown) => {
        logRpcFailure('Failed to load sidebar visibility:', err)
        // Show everything rather than leave the sidebar missing sections.
        if (!cancelled) setHidden((prev) => prev ?? [])
      },
    )
    return () => { cancelled = true }
  }, [authenticatedApi, userId])

  const setVisible = useCallback(async (section: NavSection, visible: boolean) => {
    const before = hiddenRef.current
    const rest = (before ?? []).filter((s) => s !== section)
    setHidden(visible ? rest : [...rest, section])
    try {
      const sections = await authenticatedApi.setNavSectionVisible(section, visible)
      setHidden(sections)
      writeCache(userId, sections)
    } catch (err) {
      setHidden(before)
      throw err
    }
  }, [authenticatedApi, userId])

  const value = useMemo<NavVisibility>(() => ({
    hidden,
    isHidden: (section) => hidden === null || hidden.includes(section),
    setVisible,
  }), [hidden, setVisible])

  return <NavVisibilityContext.Provider value={value}>{children}</NavVisibilityContext.Provider>
}

const SHOW_ALL: NavVisibility = {
  hidden: [],
  isHidden: () => false,
  setVisible: async () => {},
}

/** The user's sidebar choices; outside a NavVisibilityProvider, every section shows. */
export function useNavVisibility(): NavVisibility {
  return useContext(NavVisibilityContext) ?? SHOW_ALL
}
