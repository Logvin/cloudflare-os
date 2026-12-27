// Colors for the Reporting charts. Categorical slots in a fixed order (validated for both
// Desert Dusk surfaces with the dataviz validator: CVD and normal-vision separation pass in light
// and dark; light-mode contrast relies on the tables beside each chart). Color follows the entity:
// each user keeps its slot by name, never by rank, so a range change doesn't repaint anyone.
// Past the palette, users fold into "Others" in a neutral gray.

const LIGHT = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const DARK = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']

/** The gray "Others" (and untagged requests) wear. */
export const OTHER_COLOR = { light: '#9a8f80', dark: '#6b5a7a' }

/** The most users charted on their own; the rest fold into "Others". */
export const MAX_SERIES = LIGHT.length - 1

/** The label of the folded series. */
export const OTHERS = 'Others'

/**
 * A color for each of `entities`, by name: sorted so the same set always maps the same way. The
 * first MAX_SERIES (after sorting) get slots; the rest, and "" (untagged), get the "Others" gray.
 */
export function colorsFor(entities: readonly string[], dark: boolean): Map<string, string> {
  const palette = dark ? DARK : LIGHT
  const named = [...new Set(entities)].filter((e) => e !== '').toSorted()
  const colors = new Map<string, string>()
  named.forEach((entity, i) => {
    colors.set(entity, i < MAX_SERIES ? palette[i] : dark ? OTHER_COLOR.dark : OTHER_COLOR.light)
  })
  colors.set('', dark ? OTHER_COLOR.dark : OTHER_COLOR.light)
  colors.set(OTHERS, dark ? OTHER_COLOR.dark : OTHER_COLOR.light)
  return colors
}

/** The series `entity` is charted under: itself, or "Others" once past the palette. */
export function seriesOf(entity: string, entities: readonly string[]): string {
  if (entity === '') return OTHERS
  const named = [...new Set(entities)].filter((e) => e !== '').toSorted()
  return named.indexOf(entity) < MAX_SERIES ? entity : OTHERS
}
