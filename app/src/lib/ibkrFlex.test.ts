import { describe, expect, it } from 'vitest'
import { downloadFlexReport, FlexError } from './ibkrFlex'

const ok = '<FlexStatementResponse><Status>Success</Status><ReferenceCode>777</ReferenceCode></FlexStatementResponse>'
const fail = (code: string, msg = '') => `<FlexStatementResponse><Status>Fail</Status><ErrorCode>${code}</ErrorCode><ErrorMessage>${msg}</ErrorMessage></FlexStatementResponse>`
const report = '<FlexQueryResponse queryName="x"></FlexQueryResponse>'

function fake(responses: (string | Response)[]) {
  const sent: { url: string; body: { step: string; token: string; q: string } }[] = []
  const f = (async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    const r = responses.shift()!
    return typeof r === 'string' ? new Response(r) : r
  }) as unknown as typeof fetch
  return { sent, f }
}
const sleep = async () => {}

describe('scarico Flex dal proxy', () => {
  it('SendRequest poi GetStatement col codice ricevuto, token nel corpo', async () => {
    const { sent, f } = fake([ok, fail('1019', 'in preparazione'), report])
    expect(await downloadFlexReport(' 1234567890 ', '42', { fetch: f, sleep, base: 'https://p' })).toBe(report)
    expect(sent.map(s => s.url)).toEqual(['https://p/flex', 'https://p/flex', 'https://p/flex'])
    expect(sent[0]!.body).toEqual({ step: 'send', token: '1234567890', q: '42' })
    expect(sent[2]!.body).toEqual({ step: 'get', token: '1234567890', q: '777' })
  })
  it('token scaduto: errore chiaro con codice 1012', async () => {
    const { f } = fake([fail('1012', 'Token has expired.')])
    const e = await downloadFlexReport('1234567890', '42', { fetch: f, sleep, base: '' }).catch(x => x as FlexError)
    expect(e).toBeInstanceOf(FlexError)
    expect((e as FlexError).code).toBe('1012')
    expect((e as FlexError).message).toMatch(/scaduto/)
  })
  it('oltre il limite del proxy aspetta e riprova', async () => {
    const { sent, f } = fake([new Response('{}', { status: 429, headers: { 'Retry-After': '1' } }), ok, report])
    expect(await downloadFlexReport('1234567890', '42', { fetch: f, sleep, base: '' })).toBe(report)
    expect(sent).toHaveLength(3)
  })
})
