import assert from 'node:assert/strict'
import { test } from 'node:test'
import { replaceSlide } from '../core/locate.ts'

const deck = '---\ntheme: x   # 주석\n---\n\n<p>하나</p>\n\n---\nlayout: default\n---\n\n<p>둘</p>\n\n<!-- 노트 -->\n\n---\n\n<p>하나</p>\n'

test('지정한 슬라이드만 바뀐다', () => {
  assert.equal(replaceSlide(deck, deck, 6, '<p>둘</p>', '<p>셋</p>'), deck.replace('둘', '셋'))
})

test('같은 내용의 슬라이드는 줄 번호로 구분한다', () => {
  const first = replaceSlide(deck, deck, 0, '<p>하나</p>', '<p>A</p>')!
  assert.equal(first, deck.replace('하나', 'A'))
  const last = replaceSlide(deck, deck, 14, '<p>하나</p>', '<p>A</p>')!
  assert.equal(last.lastIndexOf('<p>A</p>') > last.indexOf('<p>하나</p>'), true)
})

test('다른 슬라이드가 먼저 바뀌어 줄이 밀려도 찾는다', () => {
  const disk = deck.replace('<p>하나</p>', '<p>하나</p>\n<p>추가</p>\n<p>추가</p>')
  assert.equal(replaceSlide(disk, deck, 6, '<p>둘</p>', '<p>셋</p>'), disk.replace('둘', '셋'))
})

test('CRLF를 유지한다', () => {
  const crlf = deck.replace(/\n/g, '\r\n')
  assert.equal(replaceSlide(crlf, crlf, 6, '<p>둘</p>', '<p>셋</p>'), crlf.replace('둘', '셋'))
  const two = '---\r\na: 1\r\n---\r\n\r\n<p>\r\na\r\n</p>\r\n'
  assert.equal(replaceSlide(two, two, 0, '<p>\na\n</p>', '<p>\na\nb\n</p>'), two.replace('a\r\n</p>', 'a\r\nb\r\n</p>'))
})

test('슬라이드가 바뀌었거나 구분할 수 없으면 null이다', () => {
  assert.equal(replaceSlide(deck.replace('둘', '넷'), deck, 6, '<p>둘</p>', '<p>셋</p>'), null)
  assert.equal(replaceSlide(`${deck}\n---\n\n<p>하나</p>\n`, deck, 0, '<p>하나</p>', '<p>A</p>'), null)
  assert.equal(replaceSlide(deck, deck, 0, '', 'x'), null)
})

test('다른 슬라이드의 일부와 같은 내용에는 쓰지 않는다', () => {
  const disk = '---\na: 1\n---\n\n<div>\n<p>둘</p>\n</div>\n\n---\n\n<p>바뀜</p>\n'
  assert.equal(replaceSlide(disk, disk, 8, '<p>둘</p>', '<p>셋</p>'), null)
})

test('같은 내용의 슬라이드 중 하나가 코드에서 바뀌었으면 null이다', () => {
  assert.equal(replaceSlide(deck.replace('하나', '코드 수정'), deck, 0, '<p>하나</p>', '<p>A</p>'), null)
})
