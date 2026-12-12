export type ErrorCode = 'conflict' | 'mismatch' | 'readonly' | 'forbidden' | 'error'

/** 요청을 안전하게 처리할 수 없을 때 던진다. message는 화면에 그대로 보인다. */
export class EditError extends Error {
  code: ErrorCode
  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}
