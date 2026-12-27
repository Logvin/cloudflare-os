import { describe, expect, it } from 'vitest'
import { MAX_SERIES, OTHERS, OTHER_COLOR, colorsFor, seriesOf } from './seriesColors'
import { formatPercent, formatUsd, shortModelName } from './format'

describe('colorsFor', () => {
  it('gives each user the same color whatever order or rank they come in', () => {
    const a = colorsFor(['zed@x.com', 'amy@x.com', 'kid@x.com'], false)
    const b = colorsFor(['kid@x.com', 'zed@x.com', 'amy@x.com'], false)
    expect(a.get('amy@x.com')).toBe(b.get('amy@x.com'))
    expect(a.get('kid@x.com')).toBe(b.get('kid@x.com'))
    expect(new Set([a.get('amy@x.com'), a.get('kid@x.com'), a.get('zed@x.com')]).size).toBe(3)
  })

  it('folds users past the palette, and untagged requests, into the Others gray', () => {
    const users = Array.from({ length: MAX_SERIES + 2 }, (_, i) => `u${String(i).padStart(2, '0')}@x.com`)
    const colors = colorsFor(users, true)
    expect(colors.get(users[MAX_SERIES])).toBe(OTHER_COLOR.dark)
    expect(colors.get('')).toBe(OTHER_COLOR.dark)
    expect(seriesOf(users[MAX_SERIES], users)).toBe(OTHERS)
    expect(seriesOf(users[0], users)).toBe(users[0])
    expect(seriesOf('', users)).toBe(OTHERS)
  })
})

describe('formatting', () => {
  it('keeps small dollar amounts readable', () => {
    expect(formatUsd(0)).toBe('$0.00')
    expect(formatUsd(0.00002)).toBe('<$0.0001')
    expect(formatUsd(0.0042)).toBe('$0.0042')
    expect(formatUsd(0.42)).toBe('$0.420')
    expect(formatUsd(12.5)).toBe('$12.50')
  })

  it('formats shares and model names', () => {
    expect(formatPercent(0, 10)).toBe('0%')
    expect(formatPercent(1, 3)).toBe('33%')
    expect(formatPercent(1, 40)).toBe('2.5%')
    expect(shortModelName('@cf/zai-org/glm-5.3')).toBe('glm-5.3')
    expect(shortModelName('claude-opus-5-5')).toBe('claude-opus-5-5')
  })
})
