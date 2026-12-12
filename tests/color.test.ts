import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hexToHsv, hsvToHex, parseHex } from '../core/color.ts'

test('색상 코드로 읽을 수 있는 글자만 #rrggbb로 바꾼다', () => {
  assert.equal(parseHex('#4C9DD1'), '#4c9dd1')
  assert.equal(parseHex(' 4c9dd1 '), '#4c9dd1')
  assert.equal(parseHex('#fa0'), '#ffaa00')
  for (const bad of ['', '#', '#12', '#12345', '#1234567', '#ggg', 'red'])
    assert.equal(parseHex(bad), null, bad)
})

test('기준 색을 색상·채도·명도로 바꾼다', () => {
  assert.deepEqual(hexToHsv('#ff0000'), { h: 0, s: 1, v: 1 })
  assert.deepEqual(hexToHsv('#00ff00'), { h: 120, s: 1, v: 1 })
  assert.deepEqual(hexToHsv('#0000ff'), { h: 240, s: 1, v: 1 })
  assert.deepEqual(hexToHsv('#ffffff'), { h: 0, s: 0, v: 1 })
  assert.deepEqual(hexToHsv('#000000'), { h: 0, s: 0, v: 0 })
})

test('색상 360도는 0도와 같은 색이다', () => {
  assert.equal(hsvToHex({ h: 360, s: 1, v: 1 }), '#ff0000')
})

test('바꿨다가 되돌려도 색이 달라지지 않는다', () => {
  for (let i = 0; i < 0x1000000; i += 4099) {
    const hex = `#${i.toString(16).padStart(6, '0')}`
    assert.equal(hsvToHex(hexToHsv(hex)), hex)
  }
})
