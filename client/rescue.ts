const KEY = 'visual-edit:unsaved'

/** 화면이 새로 고쳐지기 전에 저장하지 못한 글자를 남긴다. */
export function stash(texts: (string | undefined)[]) {
  const text = texts.filter(Boolean).join('\n\n')
  if (text)
    sessionStorage.setItem(KEY, text)
}

/** 남겨 둔 글자를 한 번만 꺼낸다. */
export function unstash() {
  const text = sessionStorage.getItem(KEY)
  sessionStorage.removeItem(KEY)
  return text
}
