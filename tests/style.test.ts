import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editStyle } from '../core/style.ts'

test('style이 없으면 속성 끝에 추가한다', () => {
  assert.equal(editStyle('<h1 class="title">a</h1>', 0, { 'translate': '40px 12px', 'font-size': '36px' }), '<h1 class="title" style="translate: 40px 12px; font-size: 36px">a</h1>')
  assert.equal(editStyle('<h1>a</h1>', 0, { scale: '1.2' }), '<h1 style="scale: 1.2">a</h1>')
  assert.equal(editStyle('<img src="/a.png" />', 0, { scale: '1.2' }), '<img src="/a.png" style="scale: 1.2" />')
  assert.equal(editStyle('<img src="/a.png"/>', 0, { scale: '1.2' }), '<img src="/a.png" style="scale: 1.2"/>')
  assert.equal(editStyle('<YoutubeThumb\n  id="a"\n  muted\n/>', 0, { scale: '1.2' }), '<YoutubeThumb\n  id="a"\n  muted style="scale: 1.2"\n/>')
})

test('있던 선언은 제자리에서 바꾸고 나머지는 그대로 둔다', () => {
  const s = `<p style="background:url('a;b.png');  translate: 1px 2px; color:red">a</p>`
  assert.equal(editStyle(s, 0, { translate: '3px 4px' }), s.replace('1px 2px', '3px 4px'))
  assert.equal(editStyle(s, 0, { translate: null }), `<p style="background:url('a;b.png'); color:red">a</p>`)
  assert.equal(editStyle('<p style="color:red;">a</p>', 0, { width: '9px' }), '<p style="color:red; width: 9px">a</p>')
  assert.equal(editStyle(`<p style='color:red'>a</p>`, 0, { width: '9px' }), `<p style='color:red; width: 9px'>a</p>`)
})

test('모두 지우면 style 속성도 사라진다', () => {
  const s = '<h1 class="title" id="x">a</h1>'
  assert.equal(editStyle(editStyle(s, 0, { color: '#4c9dd1 !important' }), 0, { color: null }), s)
  assert.equal(editStyle(s, 0, { color: null }), s)
})

test(':style과 data-style을 style로 착각하지 않는다', () => {
  assert.equal(editStyle('<p :style="a" data-style="b">a</p>', 0, { width: '9px' }), '<p :style="a" data-style="b" style="width: 9px">a</p>')
})

test('허용하지 않는 속성과 값을 거절한다', () => {
  const bad = (p: any) => assert.throws(() => editStyle('<p>a</p>', 0, p), (e: any) => e.code === 'error')
  bad({ position: 'fixed' })
  bad({ color: 'red"><script>' })
  bad({ translate: '1px; color: red' })
  bad({ color: 3 })
})
