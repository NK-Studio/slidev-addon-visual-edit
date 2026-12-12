import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editText } from '../core/text.ts'

const code = (c: string) => (e: any) => e.code === c

test('고른 글자 묶음만 바뀐다', () => {
  const s = '<li>대표 게임<small>2016</small></li>'
  assert.equal(editText(s, 0, 0, '대표 게임', '최고 게임'), '<li>최고 게임<small>2016</small></li>')
  assert.equal(editText(s, 1, 0, '2016', '2017'), '<li>대표 게임<small>2017</small></li>')
})

test('줄바꿈은 <br>로 저장하고 기존 모양을 따른다', () => {
  assert.equal(editText('<p>a<br>b</p>', 0, 0, 'a\nb', 'a\nb\nc'), '<p>a<br>b<br>c</p>')
  assert.equal(editText('<p>a<br />b</p>', 0, 0, 'a\nb', 'a\nb\nc'), '<p>a<br />b<br />c</p>')
  assert.equal(editText('<p>a<br>b</p>', 0, 0, 'a\nb', 'a b'), '<p>a b</p>')
})

test('들여쓰기와 원문의 줄바꿈은 그대로 둔다', () => {
  const s = '<p>\n  가나다,<br>\n  라마바\n</p>'
  assert.equal(editText(s, 0, 0, '가나다,\n라마바', '가나다,\n라마사'), '<p>\n  가나다,<br>\n  라마사\n</p>')
})

test('HTML·Vue·수식으로 해석될 글자를 변환한다', () => {
  assert.equal(editText('<p>a</p>', 0, 0, 'a', '1 < 2'), '<p>1 &lt; 2</p>')
  assert.equal(editText('<p>a</p>', 0, 0, 'a', 'a &lt; b'), '<p>a &amp;lt; b</p>')
  assert.equal(editText('<p>a</p>', 0, 0, 'a', 'Arrows & Cats'), '<p>Arrows & Cats</p>')
  assert.equal(editText('<p>a</p>', 0, 0, 'a', '{{ x }}'), '<p>&#123;&#123; x }}</p>')
  assert.equal(editText('<p>a</p>', 0, 0, 'a', '$5 ~ $10'), '<p>&#36;5 ~ &#36;10</p>')
  assert.equal(editText('<p>a &b</p>', 0, 0, 'a &b', 'a &lt;b'), '<p>a &amp;lt;b</p>')
  assert.equal(editText('<p>a {b</p>', 0, 0, 'a {b', 'a {{b'), '<p>a {&#123;b</p>')
})

test('HTML 블록 안의 Markdown 기호는 변환하지 않고, 문단 안에서는 변환한다', () => {
  assert.equal(editText('<p>a</p>', 0, 0, 'a', '*a* _b_'), '<p>*a* _b_</p>')
  assert.equal(editText('글 <span>a</span>', 0, 0, 'a', '*a*'), '글 <span>&#42;a&#42;</span>')
  assert.throws(() => editText('글 <span>a</span>', 0, 0, 'a', '{{a'), code('readonly'))
})

test('줄 처음의 ---가 슬라이드를 나누지 않는다', () => {
  const out = editText('<p>\na\n</p>', 0, 0, 'a', '--- 끝')
  assert.equal(out, '<p>\n&#45;-- 끝\n</p>')
})

test('기존 엔티티는 바뀌지 않은 부분에서 그대로다', () => {
  assert.equal(editText('<p>a&nbsp;b &amp; c</p>', 0, 0, 'a\u00A0b & c', 'a\u00A0b & d'), '<p>a&nbsp;b &amp; d</p>')
})

test('이어진 공백은 보이는 대로 남긴다', () => {
  assert.equal(editText('<p>a b</p>', 0, 0, 'a b', 'a  b'), '<p>a &nbsp;b</p>')
})

test('이웃한 태그와의 공백을 넣고 뺄 수 있다', () => {
  const s = '<p>앞<b>뒤</b></p>'
  assert.equal(editText(s, 0, 0, '앞', '앞 '), '<p>앞 <b>뒤</b></p>')
  assert.equal(editText('<p>앞 <b>뒤</b></p>', 0, 0, '앞 ', '앞'), s)
  assert.equal(editText('<p>앞 <b>뒤</b></p>', 0, 0, '앞', '옆'), '<p>옆 <b>뒤</b></p>')
})

test('모두 지우면 태그가 남고, 빈 태그에 다시 쓸 수 있다', () => {
  assert.equal(editText('<p class="x">a</p>', 0, 0, 'a', ''), '<p class="x"></p>')
  assert.equal(editText('<p class="x"></p>', 0, 0, '', 'b'), '<p class="x">b</p>')
})

test('안전하지 않으면 거절한다', () => {
  assert.throws(() => editText('<p>a</p>', 0, 0, 'z', 'b'), code('mismatch'))
  assert.throws(() => editText('<p>a</p>', 3, 0, 'a', 'b'), code('mismatch'))
  assert.throws(() => editText('<p>{{ a }}</p>', 0, 0, '1', 'b'), code('readonly'))
  assert.throws(() => editText('<pre>a</pre>', 0, 0, 'a', 'b'), code('readonly'))
  assert.throws(() => editText('<pre><code>a</code></pre>', 1, 0, 'a', 'b'), code('readonly'))
  assert.throws(() => editText('<p>&unknownent; a</p>', 0, 0, '? a', 'b'), code('readonly'))
})

test('둘째 줄부터도 슬라이드나 코드 블록의 경계가 생기지 않는다', () => {
  assert.equal(editText('<p>\n첫줄\n둘째줄\n</p>', 0, 0, '첫줄 둘째줄', '첫줄 --- 둘째줄'), '<p>\n첫줄\n&#45;-- 둘째줄\n</p>')
  assert.equal(editText('<p>\nx--- b\n</p>', 0, 0, 'x--- b', '--- b'), '<p>\n&#45;-- b\n</p>')
  assert.equal(editText('<p>\n첫줄\n둘째줄\n</p>', 0, 0, '첫줄 둘째줄', '첫줄 ```js'), '<p>\n첫줄\n&#96;``js\n</p>')
})

test('Markdown 문단의 둘째 줄이 목록이나 제목이 되지 않는다', () => {
  assert.equal(editText('글 <span>a\nb</span>', 0, 0, 'a b', 'a - c'), '글 <span>a\n&#45; c</span>')
  assert.equal(editText('글 <span>a\nb</span>', 0, 0, 'a b', 'a 1. c'), '글 <span>a\n&#49;. c</span>')
})

test('글자를 지워도 빈 줄이 생기지 않는다', () => {
  const s = '<div>\n    <p>\n      글자\n    </p>\n    <p>b</p>\n</div>'
  assert.equal(editText(s, 1, 0, '글자', ''), '<div>\n    <p>\n    </p>\n    <p>b</p>\n</div>')
  assert.equal(editText('<p>\n  a<br>\n  b<br>\n  c\n</p>', 0, 0, 'a\nb\nc', 'a\nc'), '<p>\n  a<br>\n  c\n</p>')
  assert.equal(editText('<p>\n  a\n  b\n</p>', 0, 0, 'a b', 'b'), '<p>\n  b\n</p>')
  assert.equal(editText('<p>\n  <b>a</b>\n  글자\n  <b>c</b>\n</p>', 0, 0, '글자', ''), '<p>\n  <b>a</b>\n  <b>c</b>\n</p>')
})

test('변환 없이 적힌 기호 뒤를 고쳐도 태그나 엔티티가 되지 않는다', () => {
  assert.equal(editText('<p>1 <2</p>', 0, 0, '1 <2', '1 <b2'), '<p>1 &lt;b2</p>')
  assert.equal(editText('<p>A & lt</p>', 0, 0, 'A & lt', 'A &lt'), '<p>A &amp;lt</p>')
  assert.equal(editText('<p>R& copy</p>', 0, 0, 'R& copy', 'R&copy'), '<p>R&amp;copy</p>')
  assert.equal(editText('<p>R&D 팀</p>', 0, 0, 'R&D 팀', 'R&D 부'), '<p>R&D 부</p>')
})
