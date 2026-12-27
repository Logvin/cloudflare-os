// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const testState = vi.hoisted(() => ({
  isAdmin: false,
  alerts: [] as { acknowledged: boolean }[],
  navigate: vi.fn<(to: unknown) => void>(),
}))

vi.mock('@tanstack/react-router', () => ({ useNavigate: () => testState.navigate }))
vi.mock('../useAvatar', () => ({ useAvatar: () => null }))
vi.mock('../AuthContext', () => ({
  useAuthenticatedApi: () => ({
    isAdmin: testState.isAdmin,
    currentUser: { id: 'kid@example.com', name: 'Kid Example' },
    logout: vi.fn<() => void>(),
    authenticatedApi: {
      getAdminApi: async () => testState.isAdmin
        ? { listUsageAlerts: async () => testState.alerts, [Symbol.dispose]: () => {} }
        : null,
    },
  }),
}))

import { KumoPortalProvider, ToastProvider } from '@cloudflare/kumo'
import UserMenu from './UserMenu'

let root: Root | null = null
let container: HTMLDivElement | null = null

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

async function openMenu(): Promise<string[]> {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(
      <ToastProvider>
        <KumoPortalProvider container={document.body}>
          <UserMenu />
        </KumoPortalProvider>
      </ToastProvider>,
    )
  })
  const trigger = container.querySelector('button[aria-label^="Open profile menu"]') as HTMLButtonElement
  await act(async () => { trigger.click() })
  return [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim() ?? '')
}

describe('UserMenu', () => {
  it('shows Users and Admin to an admin', async () => {
    testState.isAdmin = true
    testState.alerts = []
    const items = await openMenu()
    expect(items).toEqual(expect.arrayContaining(['Profile', 'Providers', 'Admin', 'Users']))
  })

  it('hides Users and Admin from everyone else', async () => {
    testState.isAdmin = false
    const items = await openMenu()
    expect(items).toContain('Profile')
    expect(items).not.toContain('Users')
    expect(items).not.toContain('Admin')
  })

  it('counts unseen usage alerts on the Users item', async () => {
    testState.isAdmin = true
    testState.alerts = [{ acknowledged: false }, { acknowledged: false }, { acknowledged: true }]
    const items = await openMenu()
    expect(items).toContain('Users2')
  })
})
