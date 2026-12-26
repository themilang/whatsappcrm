import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { inboundMessageIds, keepDelivery, settleDelivery } from './inbound-safety'

const body = {
  entry: [{ changes: [{ value: { messages: [{ id: 'a', type: 'text' }, { id: 'b', type: 'image' }, { id: 'c', type: 'reaction' }] } }] }],
}

function fakeDb(options: { saved?: string[]; upsertError?: { code: string; message: string } }) {
  const removed = vi.fn(async () => ({ error: null }))
  const db = {
    from: () => ({
      upsert: async () => ({ error: options.upsertError ?? null }),
      select: () => ({ in: async () => ({ data: (options.saved ?? []).map((message_id) => ({ message_id })), error: null }) }),
      delete: () => ({ eq: removed }),
    }),
  } as unknown as SupabaseClient
  return { db, removed }
}

describe('inbound safety', () => {
  it('expects every message except reactions', () => {
    expect(inboundMessageIds(body)).toEqual(['a', 'b'])
    expect(inboundMessageIds({ entry: [{ changes: [{ value: {} }] }] })).toEqual([])
  })
  it('asks Meta to resend when the copy cannot be kept', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await keepDelivery(fakeDb({}).db, 's', '{}', body)).toBe('kept')
    expect(await keepDelivery(fakeDb({ upsertError: { code: '57014', message: 'timeout' } }).db, 's', '{}', body)).toBe('failed')
    expect(await keepDelivery(fakeDb({ upsertError: { code: 'PGRST205', message: 'no table' } }).db, 's', '{}', body)).toBe('nothing')
  })
  it('forgets the copy only when every message is saved', async () => {
    const partial = fakeDb({ saved: ['a'] })
    expect(await settleDelivery(partial.db, 's', body)).toBe(false)
    expect(partial.removed).not.toHaveBeenCalled()
    const full = fakeDb({ saved: ['a', 'b'] })
    expect(await settleDelivery(full.db, 's', body)).toBe(true)
    expect(full.removed).toHaveBeenCalled()
  })
})
