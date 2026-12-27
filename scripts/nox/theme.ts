// A copy from Nox, made by a script. Don't change it here: Nox goes by its own. SHA-256 of the lines below: fec756ee6664d9cfb42af6b39d15ea0dea8a5e5177267999f4c27990620bff41
// The colours of a theme. Those of Nox itself are in src/window/themes.ts, and a plugin can bring others.

/**
 * xterm's names for the colours that every theme has. Never add one: the themes that others published and users stored have
 * these 20, and would all be refused.
 */
const NAMES = [
  'background', 'foreground', 'cursor', 'selectionBackground',
  'black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white',
  'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite',
] as const
/**
 * A new colour goes here. A theme without it, or with something else under that name, is as good as before: make the colour
 * from the others then, as `activePaneColor` does. The theme editor only keeps the colours that it has a field for.
 */
const OPTIONAL_NAMES = [] as const

/** `selectionBackground` lies behind the text. */
export type Colors = Record<(typeof NAMES)[number], string> & Partial<Record<(typeof OPTIONAL_NAMES)[number], string>>

export interface ThemeColors {
  /** Decides what the widgets make of the colours, see tokens.css. */
  scheme: 'dark' | 'light'
  colors: Colors
}

/** Between the text and its background, where 1 is the same colour. What large text needs at least (WCAG). */
const MIN_CONTRAST = 3

/** From the plugin.json of somebody that we don't know, and the colours go into our CSS: so nothing but `#1a2b3c`. */
export function parseTheme(scheme: unknown, colors: unknown): ThemeColors | { problem: string } {
  if (scheme !== 'dark' && scheme !== 'light') return { problem: '"scheme" in plugin.json has to be "dark" or "light"' }
  if (typeof colors !== 'object' || colors === null) return { problem: '"colors" in plugin.json has to be an object: { "background": "#1a2b3c", … }' }
  const found = colors as Record<string, unknown>
  const isThere = (name: keyof Colors): boolean => Object.hasOwn(found, name) && isColor(found[name], name === 'selectionBackground')
  const wrong = NAMES.find((name) => !isThere(name))
  if (wrong !== undefined) return { problem: `"colors" in plugin.json needs "${wrong}", as a colour such as "#1a2b3c"` }
  const names = [...NAMES, ...OPTIONAL_NAMES.filter(isThere)]
  const theme: ThemeColors = { scheme, colors: Object.fromEntries(names.map((name) => [name, found[name]])) as Colors }
  if (!isReadable(theme.colors)) return { problem: 'Its text can’t be read: "foreground" has to stand out against "background"' }
  if (schemeOf(theme.colors) !== scheme) return { problem: `"scheme" in plugin.json has to be "${schemeOf(theme.colors)}" with this background` }
  return theme
}

/** Settings wears the theme too, so with one that can't be read nobody would find the way back. */
export const isReadable = ({ foreground, background }: Colors): boolean => contrast(foreground, background) >= MIN_CONTRAST

export const schemeOf = ({ foreground, background }: Colors): ThemeColors['scheme'] => (luminance(background) > luminance(foreground) ? 'light' : 'dark')

/** What somebody typed as `#1a2b3c`, or null when it is no colour. The # may be left out, and `#abc` is short for `#aabbcc`. */
export function readColor(typed: string, mayBeClear: boolean): string | null {
  const digits = typed.trim().replace(/^#/, '').toLowerCase()
  const color = `#${digits.length === 3 ? digits.replace(/./g, '$&$&') : digits}`
  return isColor(color, mayBeClear) ? color : null
}

/** The selection may be half transparent, with two more digits. */
const isColor = (value: unknown, mayBeClear: boolean): value is string =>
  typeof value === 'string' && (mayBeClear ? /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i : /^#[0-9a-f]{6}$/i).test(value)

/** The colour for the text of widgets. Some light themes have a "black" that stands out more than their own text, and in others it is pale. */
export function textColor({ scheme, colors: { background, foreground, black } }: ThemeColors): string {
  return scheme === 'light' && contrast(black, background) > contrast(foreground, background) ? black : foreground
}

/** The border of the active pane, for a theme that doesn't say: --accent of tokens.css, for 60% over the background. */
export function activePaneColor({ scheme, colors: { background, blue, brightBlue } }: ThemeColors): string {
  return mix(scheme === 'light' ? mix(blue, '#000000', 0.75) : brightBlue, background, 0.6)
}

/** `share` is how much of `a` is in it, up to 1. */
function mix(a: string, b: string, share: number): string {
  const parts = [1, 3, 5].map((at) => {
    const [x, y] = [a, b].map((color) => parseInt(color.slice(at, at + 2), 16)) as [number, number]
    return Math.round(x * share + y * (1 - share)).toString(16).padStart(2, '0')
  })
  return `#${parts.join('')}`
}

/** From 1 to 21, for two colours as `#1a2b3c`. */
export function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (high! + 0.05) / (low! + 0.05)
}

/** 0 for black, 1 for white. */
export function luminance(color: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const part = parseInt(color.slice(at, at + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
