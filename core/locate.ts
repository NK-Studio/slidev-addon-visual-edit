const RE_BEFORE = /(?:^|\n)(?:---[^\n]*|```)\n\s*$/
const RE_AFTER = /^\s*(?:$|---|<!--)/

/** 슬라이드 하나의 본문 전체가 part와 같은 위치를 모두 찾는다. */
function occurrences(file: string, part: string): number[] {
  const found: number[] = []
  for (let at = file.indexOf(part); at >= 0; at = file.indexOf(part, at + 1)) {
    const before = file.slice(0, at)
    if ((!before.trim() || RE_BEFORE.test(before)) && RE_AFTER.test(file.slice(at + part.length)))
      found.push(at)
  }
  return found
}

/**
 * 파일에서 내용이 from인 슬라이드를 찾아 to로 바꾼다. 달라진 부분 밖의 글자는 그대로다.
 * @param file 디스크에서 방금 읽은 파일
 * @param knownFile Slidev가 마지막으로 읽은 파일
 * @param knownLine knownFile에서 슬라이드가 시작하는 줄(0부터)
 * @returns 바꾼 파일. 슬라이드를 찾지 못하거나 구분할 수 없으면 null
 */
export function replaceSlide(file: string, knownFile: string, knownLine: number, from: string, to: string): string | null {
  if (!from.trim())
    return null
  const text = file.replace(/\r\n/g, '\n')
  const places = occurrences(text, from)
  const known = knownFile.replace(/\r\n/g, '\n')
  const knownPlaces = occurrences(known, from)
  // 같은 내용의 슬라이드 중 하나가 바뀌었다면 남은 것이 고치려던 슬라이드인지 알 수 없다
  if (knownPlaces.length !== places.length)
    return null
  const order = knownPlaces.findIndex(p => known.slice(0, p).split('\n').length - 1 >= knownLine)
  const at = places[order]
  if (at === undefined)
    return null

  let head = 0
  while (head < from.length && head < to.length && from[head] === to[head]) head++
  let tail = 0
  while (tail < from.length - head && tail < to.length - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail++

  const raw = rawOffset(file)
  const eol = /\r\n/.test(file) && !/(?<!\r)\n/.test(file) ? '\r\n' : '\n'
  return file.slice(0, raw(at + head))
    + to.slice(head, to.length - tail).replace(/\n/g, eol)
    + file.slice(raw(at + from.length - tail))
}

/** CRLF를 LF로 바꾼 글의 위치를 원래 파일의 위치로 바꾼다. */
function rawOffset(file: string) {
  const removed = Array.from(file.matchAll(/\r\n/g), (m, i) => m.index - i)
  return (offset: number) => offset + removed.filter(p => p < offset).length
}
