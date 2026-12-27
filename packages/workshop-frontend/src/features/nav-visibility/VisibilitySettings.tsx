import { useState } from 'react'
import { Switch, useKumoToastManager } from '@cloudflare/kumo'
import { NAV_SECTIONS, type NavSection } from '@gadgets/workshop-shared/api'
import { useNavVisibility } from './NavVisibilityContext'

const SECTION_COPY: Record<NavSection, { label: string; description: string }> = {
  blueprints: { label: 'Blueprints', description: 'Your own and saved blueprints.' },
  outputs: { label: 'Outputs', description: 'Files and results your workspaces have produced.' },
  explore: { label: 'Explore', description: 'Featured blueprints to start a workspace from.' },
}

/** Profile → Visibility: which optional sections show in the user's own left sidebar. */
export function VisibilitySettings() {
  const { hidden, setVisible } = useNavVisibility()
  const toasts = useKumoToastManager()
  const [pending, setPending] = useState<NavSection | null>(null)

  const toggle = async (section: NavSection, visible: boolean) => {
    setPending(section)
    try {
      await setVisible(section, visible)
    } catch (err) {
      console.error('Failed to change sidebar visibility:', err)
      toasts.add({ title: `Couldn't update ${SECTION_COPY[section].label}`, variant: 'error' })
    } finally {
      setPending(null)
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="px-1 text-[12px] font-medium uppercase tracking-[0.08em] text-kumo-inactive">
        Visibility
      </h2>
      <div className="divide-y divide-kumo-line overflow-hidden rounded-xl border border-kumo-line bg-kumo-base">
        {NAV_SECTIONS.map((section) => (
          <div key={section} className="flex items-center gap-4 px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-medium tracking-[-0.25px] text-kumo-default">
                {SECTION_COPY[section].label}
              </p>
              <p className="mt-0.5 text-[12px] tracking-[-0.1px] text-kumo-subtle">
                {SECTION_COPY[section].description}
              </p>
            </div>
            <Switch
              aria-label={`Show ${SECTION_COPY[section].label} in the sidebar`}
              checked={hidden !== null && !hidden.includes(section)}
              disabled={hidden === null || pending !== null}
              transitioning={pending === section}
              onCheckedChange={(on: boolean) => void toggle(section, on)}
            />
          </div>
        ))}
      </div>
      <p className="px-1 text-[12px] tracking-[-0.1px] text-kumo-subtle">
        Hidden sections leave your sidebar only. Their pages still open from a link.
      </p>
    </section>
  )
}
