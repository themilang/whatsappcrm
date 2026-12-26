import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Keeps each incoming delivery until its messages are really in the inbox
 * (migration 902). Meta never resends a delivery we answered with 200, so
 * without this a failed save lost the customer for good.
 */

const RETRY_AFTER_MS = 2 * 60_000
const RETRY_BATCH = 5

interface InboundBody {
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string }
        contacts?: Array<{ profile?: { name?: string } }>
        messages?: Array<{ id?: string; type?: string }>
      }
    }>
  }>
}

function messageValues(body: InboundBody) {
  return (body.entry ?? [])
    .flatMap((entry) => entry.changes ?? [])
    .map((change) => change.value)
    .filter((value) => !!value?.messages?.length)
}

/** Ids that must end up in `messages`. Reactions are stored elsewhere. */
export function inboundMessageIds(body: InboundBody): string[] {
  return messageValues(body)
    .flatMap((value) => value!.messages!)
    .filter((message) => message.type !== 'reaction' && !!message.id)
    .map((message) => message.id!)
}

/**
 * Store the delivery before we acknowledge it.
 *  - `kept`: safe, acknowledge.
 *  - `nothing`: no message in it, or the table isn't there yet.
 *  - `failed`: don't acknowledge, so that Meta sends it again.
 */
export async function keepDelivery(
  db: SupabaseClient,
  signature: string,
  rawBody: string,
  body: InboundBody
): Promise<'kept' | 'nothing' | 'failed'> {
  if (inboundMessageIds(body).length === 0) return 'nothing'
  const value = messageValues(body)[0]
  const { error } = await db.from('inbound_deliveries').upsert(
    {
      signature,
      raw_body: rawBody,
      phone_number_id: value?.metadata?.phone_number_id ?? null,
      sender: value?.contacts?.[0]?.profile?.name ?? null,
    },
    { onConflict: 'signature', ignoreDuplicates: true }
  )
  if (!error) return 'kept'
  if (error.code === '42P01' || error.code === 'PGRST205') return 'nothing'
  console.error('[webhook] could not keep delivery:', error.message)
  return 'failed'
}

/** Drop the kept copy once every message is in the inbox. */
export async function settleDelivery(
  db: SupabaseClient,
  signature: string,
  body: InboundBody
): Promise<boolean> {
  const ids = [...new Set(inboundMessageIds(body))]
  const { data, error } = await db.from('messages').select('message_id').in('message_id', ids)
  if (error) return false
  const saved = new Set((data ?? []).map((row) => row.message_id))
  if (!ids.every((id) => saved.has(id))) return false
  await db.from('inbound_deliveries').delete().eq('signature', signature)
  return true
}

/** Try deliveries that were not saved the first time. */
export async function retryDeliveries(
  db: SupabaseClient,
  replay: (rawBody: string, signature: string) => Promise<void>
): Promise<number> {
  const { data } = await db
    .from('inbound_deliveries')
    .select('signature, raw_body, attempts')
    .lt('last_attempt_at', new Date(Date.now() - RETRY_AFTER_MS).toISOString())
    .order('last_attempt_at')
    .limit(RETRY_BATCH)
  let tried = 0
  for (const row of data ?? []) {
    // Claim it, so two requests at once don't both replay the same one.
    const { data: claimed } = await db
      .from('inbound_deliveries')
      .update({ attempts: row.attempts + 1, last_attempt_at: new Date().toISOString() })
      .eq('signature', row.signature)
      .eq('attempts', row.attempts)
      .select('signature')
    if (!claimed?.length) continue
    tried++
    try {
      await replay(row.raw_body, row.signature)
    } catch (error) {
      console.error('[webhook] retry failed:', error)
    }
  }
  return tried
}
