interface Watcher {
  on: (event: 'change', listener: (file: string) => void) => unknown
  off: (event: 'change', listener: (file: string) => void) => unknown
  emit: (event: 'change', file: string) => unknown
}

const WAIT = 100
const same = (a: string, b: string) => a.replace(/\\/g, '/') === b.replace(/\\/g, '/')

/**
 * 저장한 파일의 변경을 Vite가 반드시 알게 한다.
 * 감시기(chokidar)는 같은 파일이 50ms 안에 다시 바뀌면 그 변경을 버린다. 그러면 화면이 예전 내용에 머문다.
 */
export function createNotifier(watcher: Watcher) {
  return (filepath: string) => new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer)
      watcher.off('change', listener)
      resolve()
    }
    const listener = (file: string) => {
      if (same(file, filepath))
        finish()
    }
    const timer = setTimeout(() => {
      finish()
      watcher.emit('change', filepath)
    }, WAIT)
    watcher.on('change', listener)
  })
}
