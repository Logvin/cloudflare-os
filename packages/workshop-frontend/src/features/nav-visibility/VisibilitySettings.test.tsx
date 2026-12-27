// @vitest-environment jsdom
/* eslint-disable react/react-in-jsx-scope */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NavSection } from '@gadgets/workshop-shared/api'

const server = vi.hoisted(() => ({
  hidden: [] as string[],
  fail: false,
  set: vi.fn<(section: string, visible: boolean) => void>(),
}))

// One context object for the whole test, as the app's AuthProvider keeps its API stable.
const auth = vi.hoisted(() => ({
  currentUser: { id: 'kid@example.com', name: 'Kid' },
  authenticatedApi: {
    getHiddenNavSections: async () => [...server.hidden],
    setNavSectionVisible: async (section: string, visible: boolean) => {
      server.set(section, visible)
      if (server.fail) throw new Error('offline')
      server.hidden = visible ? server.hidden.filter((s) => s !== section) : [...server.hidden, section]
      return [...server.hidden]
    },
  },
}))

vi.mock('../../AuthContext', () => ({ useAuthenticatedApi: () => auth }))

import { ToastProvider } from '@cloudflare/kumo'
import { NavVisibilityProvider, useNavVisibility } from './NavVisibilityContext'
import { VisibilitySettings } from './VisibilitySettings'

const SECTIONS: NavSection[] = ['blueprints', 'outputs', 'explore']

// What the sidebar would show, as text the test can read.
function SidebarProbe() {
  const { isHidden } = useNavVisibility()
  return <p data-testid="probe">{SECTIONS.filter((s) => !isHidden(s)).join(',')}</p>
}

let root: Root | null = null
let container: HTMLDivElement | null = null

beforeEach(() => {
  localStorage.clear()
  server.hidden = []
  server.fail = false
  server.set.mockClear()
})

afterEach(() => {
  act(() => root?.unmount())
  container?.remove()
  root = null
  container = null
})

async function render(withProvider = true) {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  const body = <ToastProvider><VisibilitySettings /><SidebarProbe /></ToastProvider>
  await act(async () => {
    root!.render(withProvider ? <NavVisibilityProvider>{body}</NavVisibilityProvider> : body)
  })
}

const shown = () => container!.querySelector('[data-testid="probe"]')!.textContent
const toggle = (label: string) =>
  container!.querySelector(`[role="switch"][aria-label="Show ${label} in the sidebar"]`) as HTMLElement
// Through the checkbox the switch forwards clicks to, since jsdom has no PointerEvent.
const flip = async (label: string) => {
  const checkbox = toggle(label).nextElementSibling
  if (!(checkbox instanceof HTMLInputElement)) throw new Error(`No switch for ${label}`)
  await act(async () => checkbox.click())
}

describe('Profile → Visibility', () => {
  it("shows the user's saved choice in the sidebar and on the switches", async () => {
    server.hidden = ['blueprints', 'outputs', 'explore']
    await render()
    expect(shown()).toBe('')
    expect(toggle('Explore').getAttribute('aria-checked')).toBe('false')
  })

  it('shows a section in the sidebar as soon as its switch is turned on', async () => {
    server.hidden = ['blueprints', 'outputs', 'explore']
    await render()
    await flip('Explore')
    expect(server.set).toHaveBeenCalledWith('explore', true)
    expect(shown()).toBe('explore')
    expect(JSON.parse(localStorage.getItem('gadgets:hidden-nav:kid@example.com')!)).toEqual(['blueprints', 'outputs'])
  })

  it('puts the section back when saving fails', async () => {
    await render()
    server.fail = true
    await flip('Outputs')
    expect(server.set).toHaveBeenCalledWith('outputs', false)
    expect(shown()).toBe('blueprints,outputs,explore')
  })

  it('shows every section outside the provider', async () => {
    await render(false)
    expect(shown()).toBe('blueprints,outputs,explore')
  })
})
