import { createHmac } from 'node:crypto'
import { describe, expect, test } from 'bun:test'
import { webhookSignature } from '../server/services/webhooks-out'

describe('webhookSignature', () => {
  test('HMAC-SHA256 dari timestamp.body', () => {
    const secret = 'rahasia'
    const timestamp = '1764840000'
    const body = '{"event":"order.paid"}'
    const expected = createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')
    expect(webhookSignature(secret, timestamp, body)).toBe(expected)
  })

  test('body berbeda menghasilkan tanda tangan berbeda', () => {
    const a = webhookSignature('s', '1', '{"a":1}')
    const b = webhookSignature('s', '1', '{"a":2}')
    expect(a).not.toBe(b)
  })
})
