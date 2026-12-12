import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hash, marks, scan } from '../core/scan.ts'

const names = (s: string) => scan(s).map(t => t.name)
const runs = (s: string) => scan(s).map(t => t.runs.map(r => s.slice(r.start, r.end)))

test('주석·코드·스크립트·스타일 안의 태그는 세지 않는다', () => {
  assert.deepEqual(names('<!-- <b>x</b> -->\n<p>a</p>'), ['p'])
  assert.deepEqual(names('```html\n<div>x</div>\n```\n\n<p>a</p>'), ['p'])
  assert.deepEqual(names('글 `<b>` 글\n\n<p>a</p>'), ['p'])
  assert.deepEqual(names('<style>\na > b { content: "<i>" }\n</style>\n\n<p>a</p>'), ['p'])
  assert.deepEqual(names('<script setup>\nconst a = "<i>"\n</script>\n\n<p>a</p>'), ['p'])
  assert.deepEqual(names('<p>{{ a <b }}</p>'), ['p'])
})

test('빈 줄 뒤에 네 칸 들여쓴 줄은 코드이므로 세지 않는다', () => {
  assert.deepEqual(names('<div>\n\n    <p>x</p>\n\n</div>'), ['div'])
  assert.deepEqual(names('<div>\n    <p>x</p>\n</div>'), ['div', 'p'])
})

test('따옴표 안의 >에서 태그가 끝나지 않는다', () => {
  const s = '<img alt="a > b" src="/x.jpg" /><p>t</p>'
  const [img, p] = scan(s)
  assert.equal(s.slice(img.start, img.end), '<img alt="a > b" src="/x.jpg" />')
  assert.equal(p.name, 'p')
})

test('컴포넌트를 구분한다', () => {
  const [a, b] = scan('<YoutubeThumb id="x" muted />\n<p>a</p>')
  assert.equal(a.component, true)
  assert.equal(a.selfClosing, true)
  assert.equal(b.component, false)
})

test('<br>은 순번을 바꾸지 않고 글자 묶음을 끊지 않는다', () => {
  assert.deepEqual(names('<p>a<br>b</p><p>c</p>'), ['p', 'p'])
  assert.deepEqual(runs('<p>a<br>b</p>'), [['a<br>b']])
})

test('글자 묶음은 다른 태그와 주석에서 끊긴다', () => {
  assert.deepEqual(runs('<li>대표 게임<small>2016</small> 뒤</li>'), [['대표 게임', '뒤'], ['2016']])
  assert.deepEqual(runs('<p>a<!-- c -->b</p>'), [['a', 'b']])
  assert.deepEqual(runs('<ul>\n  <li>a</li>\n</ul>'), [[], ['a']])
})

test('표시를 지우면 원문과 같다', () => {
  const s = '<div class="a">\n  <p>글<br />글</p>\n  <img src="/a.png" />\n</div>\n\n<YoutubeThumb id="x" />'
  let out = s
  for (const m of [...marks(s)].reverse())
    out = out.slice(0, m.at) + m.text + out.slice(m.at)
  assert.match(out, new RegExp(`<div data-ve="${hash(s)}:0" class="a">`))
  assert.equal((out.match(/data-ve=/g) ?? []).length, 4)
  assert.equal(out.replace(/ data-ve(-c)?="[^"]*"/g, ''), s)
})

test('svg 안쪽, template, v- 컴포넌트에는 표시를 붙이지 않는다', () => {
  assert.equal(marks('<svg><path d="M0"/></svg>').length, 1)
  assert.equal(marks('<v-click>\n<p>a</p>\n</v-click>').length, 1)
  assert.equal(marks('<template #a><p>a</p></template>').length, 1)
})

test('v-drag가 있으면 표시하지 않는다', () => {
  assert.deepEqual(marks('<p>a</p>\n<img v-drag="[1,2,3,4]" src="/a.png">'), [])
  assert.deepEqual(marks('<v-drag pos="1,2,3,4"><p>a</p></v-drag>'), [])
})
