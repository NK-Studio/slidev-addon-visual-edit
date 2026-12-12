import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { hash } from '../core/scan.ts'
import { createApi } from '../server/api.ts'

const FILE = '---\ntheme: x\n---\n\n<p>하나</p>\n\n---\n\n<p>둘</p>\n'

async function setup(t: TestContext) {
  const userRoot = await mkdtemp(join(tmpdir(), 've-'))
  const filepath = join(userRoot, 'slides.md')
  await writeFile(filepath, FILE)
  const slide = (contentRaw: string, start: number) => ({ source: { filepath, contentRaw, start } })
  const data = {
    slides: [slide('<p>하나</p>', 0), slide('<p>둘</p>', 6)],
    markdownFiles: { [filepath]: { raw: FILE } },
  }
  const notified: string[] = []
  const api = createApi({ data, userRoot } as any, async f => void notified.push(f))
  const server = http.createServer((req, res) => api(req, res, () => {
    res.statusCode = 404
    res.end()
  }))
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
  const { port } = server.address() as any
  t.after(async () => {
    server.close()
    await rm(userRoot, { recursive: true })
  })
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => new Promise<any>((resolve, reject) => {
    const host = `localhost:${port}`
    const req = http.request({ port, host: '127.0.0.1', method: 'POST', path: `/__visual-edit/${path}`, headers: { host, 'origin': `http://${host}`, 'content-type': 'application/json', ...headers } }, (res) => {
      let text = ''
      res.on('data', c => text += c).on('end', () => resolve({ status: res.statusCode, ...JSON.parse(text || '{}') }))
    })
    req.on('error', reject).end(typeof body === 'string' ? body : JSON.stringify(body))
  })
  const read = () => readFile(filepath, 'utf8')
  /** Slidev가 파일 변경을 다시 읽은 상태를 흉내 낸다 */
  const reload = (no: number, contentRaw: string, raw: string) => {
    data.slides[no - 1].source.contentRaw = contentRaw
    data.markdownFiles[filepath].raw = raw
  }
  const backups = () => readdir(join(userRoot, '.slidev/visual-edit-backup')).catch(() => [])
  return { post, read, reload, backups, filepath, userRoot, port, data, notified }
}

const textEdit = { no: 2, base: hash('<p>둘</p>'), index: 0, run: 0, expected: '둘', value: '셋' }

test('글자와 스타일을 저장하고 결과를 돌려준다', async (t) => {
  const { post, read, reload } = await setup(t)
  const a = await post('edit', textEdit)
  assert.deepEqual(a, { status: 200, ok: true, no: 2, hash: hash('<p>셋</p>'), before: '<p>둘</p>', after: '<p>셋</p>' })
  assert.equal(await read(), FILE.replace('둘', '셋'))
  reload(2, '<p>셋</p>', await read())
  const b = await post('edit', { no: 2, base: a.hash, index: 0, style: { color: '#ff0000' } })
  assert.equal(b.after, '<p style="color: #ff0000">셋</p>')
})

test('처음 저장할 때만 백업하고 10개까지 남긴다', async (t) => {
  const { post, backups, userRoot, reload, read } = await setup(t)
  await post('edit', textEdit)
  const first = await backups()
  assert.equal(first.length, 1)
  assert.equal(await readFile(join(userRoot, '.slidev/visual-edit-backup', first[0]), 'utf8'), FILE)
  reload(2, '<p>셋</p>', await read())
  await post('edit', { ...textEdit, base: hash('<p>셋</p>'), expected: '셋', value: '넷' })
  assert.equal((await backups()).length, 1)
})

test('오래된 백업을 지우되 다른 파일의 백업은 두고 최근 10개를 남긴다', async (t) => {
  const { post, backups, userRoot } = await setup(t)
  const { mkdir } = await import('node:fs/promises')
  const dir = join(userRoot, '.slidev/visual-edit-backup')
  await mkdir(dir, { recursive: true })
  for (let i = 10; i < 22; i++)
    await writeFile(join(dir, `slides.20200101-0000${i}.md`), '')
  await writeFile(join(dir, 'slides.extra.20200101-000000.md'), '')
  await post('edit', textEdit)
  const left = await backups()
  assert.equal(left.filter(f => /^slides\.\d/.test(f)).length, 10)
  assert.equal(left.includes('slides.extra.20200101-000000.md'), true)
  assert.equal(left.includes('slides.20200101-000010.md'), false)
})

test('다른 슬라이드가 바뀐 파일에는 두 수정이 모두 남는다', async (t) => {
  const { post, read, filepath } = await setup(t)
  await writeFile(filepath, FILE.replace('하나', '코드 수정'))
  assert.equal((await post('edit', textEdit)).ok, true)
  assert.equal(await read(), FILE.replace('하나', '코드 수정').replace('둘', '셋'))
})

test('같은 슬라이드가 바뀌었으면 저장하지 않는다', async (t) => {
  const { post, read, filepath, reload } = await setup(t)
  const changed = FILE.replace('둘', '코드 수정')
  await writeFile(filepath, changed)
  assert.equal((await post('edit', textEdit)).code, 'conflict')
  reload(2, '<p>코드 수정</p>', changed)
  assert.equal((await post('edit', textEdit)).code, 'conflict')
  assert.equal(await read(), changed)
})

test('슬라이드 번호가 밀려도 내용으로 찾아 되돌린다', async (t) => {
  const { post, read } = await setup(t)
  assert.deepEqual(await post('find', { no: 1, content: '<p>둘</p>' }), { status: 200, ok: true, no: 2 })
  assert.equal((await post('find', { no: 1, content: '<p>없음</p>' })).code, 'conflict')
  const r = await post('restore', { no: 1, from: '<p>둘</p>', to: '<p>이전</p>' })
  assert.equal(r.no, 2)
  assert.equal(await read(), FILE.replace('둘', '이전'))
})

test('동시에 온 요청을 차례로 처리한다', async (t) => {
  const { post, read } = await setup(t)
  await Promise.all([
    post('edit', textEdit),
    post('edit', { no: 1, base: hash('<p>하나</p>'), index: 0, style: { width: '9px' } }),
  ])
  assert.equal(await read(), FILE.replace('둘', '셋').replace('<p>하나', '<p style="width: 9px">하나'))
})

test('이 컴퓨터의 같은 출처가 아니면 거절한다', async (t) => {
  const { post, read, port } = await setup(t)
  const tunnel = { host: 'x.trycloudflare.com', origin: 'https://x.trycloudflare.com' }
  for (const h of [tunnel, { origin: 'http://evil.test' }, { origin: '' }, { origin: `http://localhost:${port + 1}` }, { 'content-type': 'text/plain' }, { 'x-forwarded-for': '203.0.113.1' }]) {
    const r = await post('edit', textEdit, h as any)
    assert.equal(r.code, 'forbidden', JSON.stringify(h))
    assert.equal(r.status, 403)
  }
  assert.equal(await read(), FILE)
})

test('잘못된 요청에도 서버가 멈추지 않는다', async (t) => {
  const { post, read } = await setup(t)
  assert.equal((await post('edit', '{')).code, 'error')
  assert.equal((await post('edit', { ...textEdit, no: 99 })).code, 'conflict')
  assert.equal((await post('edit', { ...textEdit, value: 3 })).code, 'error')
  assert.equal((await post('edit', { no: 2, base: textEdit.base, index: 0 })).code, 'error')
  assert.equal((await post('restore', { no: 2, from: '<p>둘</p>', to: 3 })).code, 'error')
  assert.equal((await post('nope', {})).code, 'error')
  assert.equal(await read(), FILE)
})

test('Slidev가 놓친 파일 변경을 만나면 다시 읽게 한다', async (t) => {
  const { post, filepath, notified } = await setup(t)
  await writeFile(filepath, FILE.replace('둘', '코드 수정'))
  assert.equal((await post('edit', textEdit)).code, 'conflict')
  assert.deepEqual(notified, [filepath])
})
