/** h는 0~360도, s와 v는 0~1 */
export interface Hsv { h: number, s: number, v: number }

/** 입력한 글자를 #rrggbb로 바꾼다. 색상 코드가 아니면 null. */
export function parseHex(text: string): string | null {
  const m = text.trim().match(/^#?([\da-f]{3}|[\da-f]{6})$/i)
  if (!m)
    return null
  const digits = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1]
  return `#${digits.toLowerCase()}`
}

/** @param hex #rrggbb */
export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  const v = Math.max(r, g, b)
  const d = v - Math.min(r, g, b)
  let h = 0
  if (d) {
    if (v === r)
      h = (g - b) / d
    else if (v === g)
      h = (b - r) / d + 2
    else
      h = (r - g) / d + 4
  }
  return { h: (h * 60 + 360) % 360, s: v ? d / v : 0, v }
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255).toString(16).padStart(2, '0')
  }
  return `#${channel(5)}${channel(3)}${channel(1)}`
}
