import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { test } from 'node:test'
import { createNotifier } from '../server/notify.ts'

const FILE = 'C:\\deck\\slides.md'

test('감시기가 변경을 알리면 그대로 끝난다', async () => {
  const watcher = new EventEmitter()
  const seen: string[] = []
  watcher.on('change', f => seen.push(f))
  const done = createNotifier(watcher)(FILE)
  watcher.emit('change', 'C:/deck/other.md')
  watcher.emit('change', 'C:/deck/slides.md')
  await done
  await new Promise(r => setTimeout(r, 150))
  assert.deepEqual(seen, ['C:/deck/other.md', 'C:/deck/slides.md'])
  assert.equal(watcher.listenerCount('change'), 1)
})

test('감시기가 변경을 버리면 직접 알린다', async () => {
  const watcher = new EventEmitter()
  const seen: string[] = []
  watcher.on('change', f => seen.push(f))
  await createNotifier(watcher)(FILE)
  assert.deepEqual(seen, [FILE])
  assert.equal(watcher.listenerCount('change'), 1)
})
