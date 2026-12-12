import { marks } from '../core/scan.ts'

/** 개발 화면에서만 각 태그에 원본 위치를 찾을 표시를 붙인다. */
export default function setup() {
  return {
    pre: [(ctx: any) => {
      // 다른 변환기가 먼저 바꾼 내용에는 원본 위치를 붙일 수 없다
      if (ctx.options.mode !== 'dev' || ctx.slide?.source?.contentRaw !== ctx.s.toString())
        return
      for (const { at, text } of marks(ctx.s.toString()))
        ctx.s.appendLeft(at, text)
    }],
  }
}
