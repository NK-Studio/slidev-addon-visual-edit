import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { EditError } from '../core/error.ts'
import { replaceSlide } from '../core/locate.ts'
import { hash } from '../core/scan.ts'
import { editStyle } from '../core/style.ts'
import { editText } from '../core/text.ts'

export const API = '/__visual-edit/'
const BACKUP_DIR = '.slidev/visual-edit-backup'
const BACKUP_LIMIT = 10
const BODY_LIMIT = 1024 * 1024
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'cf-connecting-ip']
const CONFLICT = '코드에서 이 슬라이드가 바뀌어 저장하지 않았습니다.'

/** Slidev가 애드온에 넘기는 값 중 여기서 쓰는 부분 */
export interface DeckOptions {
  userRoot: string
  data: {
    slides: { source: { filepath: string, contentRaw: string, start: number } }[]
    markdownFiles: Record<string, { raw: string }>
  }
}

/**
 * 이 컴퓨터에서 연 화면의 요청인지 확인한다.
 * 터널을 거친 요청도 연결 주소는 loopback이므로 Host와 전달 헤더까지 본다.
 */
function isLocal(req: IncomingMessage) {
  try {
    const address = req.socket.remoteAddress ?? ''
    const origin = new URL(req.headers.origin ?? '')
    return /^(?:127\.|::1$|::ffff:127\.)/.test(address)
      && !FORWARDED.some(h => h in req.headers)
      && LOCAL_HOSTS.has(origin.hostname)
      && origin.host === new URL(`${origin.protocol}//${req.headers.host}`).host
      && /^application\/json\b/.test(req.headers['content-type'] ?? '')
  }
  catch {
    return false
  }
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > BODY_LIMIT)
      throw new EditError('error', '요청이 너무 큽니다.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) ?? {}
  }
  catch {
    throw new EditError('error', '요청을 읽을 수 없습니다.')
  }
}

function timestamp(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`
}

/** @param saved 파일의 최신 내용을 Slidev가 읽어야 할 때 부른다 */
export function createApi({ data, userRoot }: DeckOptions, saved?: (filepath: string) => Promise<void>) {
  const backedUp = new Set<string>()
  let queue: Promise<unknown> = Promise.resolve()

  async function backup(filepath: string, buffer: Buffer) {
    if (backedUp.has(filepath))
      return
    const dir = join(userRoot, BACKUP_DIR)
    await mkdir(dir, { recursive: true })
    const name = basename(filepath).replace(/\.md$/i, '')
    await writeFile(join(dir, `${name}.${timestamp()}.md`), buffer)
    backedUp.add(filepath)
    const mine = (await readdir(dir))
      .filter(f => f.startsWith(`${name}.`) && /^\d{8}-\d{6}\.md$/.test(f.slice(name.length + 1)))
      .sort()
    await Promise.all(mine.slice(0, -BACKUP_LIMIT).map(f => unlink(join(dir, f))))
  }

  async function write(no: number, from: string, to: string) {
    const { filepath, start } = data.slides[no - 1].source
    const buffer = await readFile(filepath)
    const file = buffer.toString('utf8')
    if (!Buffer.from(file).equals(buffer))
      throw new EditError('error', '파일이 UTF-8이 아니어서 저장할 수 없습니다.')
    const next = replaceSlide(file, data.markdownFiles[filepath]?.raw ?? file, start, from, to)
    if (next === null) {
      // Slidev가 아는 내용과 파일이 다르다. 놓친 변경을 다시 읽게 해 화면을 최신으로 만든다
      await saved?.(filepath)
      throw new EditError('conflict', CONFLICT)
    }
    if (next !== file) {
      await backup(filepath, buffer)
      await writeFile(filepath, next)
      await saved?.(filepath)
    }
    return { ok: true, no, hash: hash(to), before: from, after: to }
  }

  /** 코드에서 슬라이드를 넣거나 빼서 번호가 밀렸을 수 있으므로 내용으로 찾는다. */
  function find(no: unknown, content: unknown) {
    const same = (i: number) => data.slides[i]?.source.contentRaw === content
    if (same(Number(no) - 1))
      return Number(no)
    const found = data.slides.flatMap((_, i) => same(i) ? [i + 1] : [])
    if (found.length !== 1)
      throw new EditError('conflict', CONFLICT)
    return found[0]
  }

  async function handle(action: string, body: any) {
    if (action === 'edit') {
      const content = data.slides[body.no - 1]?.source.contentRaw
      if (content === undefined || hash(content) !== body.base)
        throw new EditError('conflict', CONFLICT)
      if (body.style && typeof body.style === 'object')
        return write(body.no, content, editStyle(content, body.index, body.style))
      if (typeof body.expected === 'string' && typeof body.value === 'string')
        return write(body.no, content, editText(content, body.index, body.run, body.expected, body.value))
    }
    if (action === 'find')
      return { ok: true, no: find(body.no, body.content) }
    if (action === 'restore' && typeof body.to === 'string')
      return write(find(body.no, body.from), body.from, body.to)
    throw new EditError('error', '알 수 없는 요청입니다.')
  }

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url?.startsWith(API))
      return next()
    let result: object
    try {
      if (req.method !== 'POST' || !isLocal(req))
        throw new EditError('forbidden', '이 컴퓨터에서 연 화면에서만 편집할 수 있습니다.')
      const body = await readBody(req)
      const action = req.url.slice(API.length)
      const job = queue.then(() => handle(action, body))
      queue = job.catch(() => {})
      result = await job
    }
    catch (e: any) {
      const known = e instanceof EditError
      if (!known)
        console.error('[visual-edit]', e)
      result = { ok: false, code: known ? e.code : 'error', message: known ? e.message : `저장하지 못했습니다: ${e?.message ?? e}` }
      res.statusCode = known && e.code === 'forbidden' ? 403 : 200
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.end(JSON.stringify(result))
  }
}
