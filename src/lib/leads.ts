import { contactDisplayName } from '@/lib/contacts/format-phone';
import { contactHandle, resolveContactSendTarget } from '@/lib/whatsapp/wa-identity';

export const LEAD_STAGES = ['new', 'interested', 'demo', 'payment', 'joined', 'lost'] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export interface LeadList {
  id: string;
  name: string;
  position: number;
  /** A message with one of these sorts its sender into the list. */
  keywords: string[];
}

/** What the team decided about a contact. No row yet means DEFAULT_LEAD. */
export interface LeadFieldsValue {
  list_id: string | null;
  stage: LeadStage;
  follow_up_on: string | null;
  note: string | null;
}

export const DEFAULT_LEAD: LeadFieldsValue = {
  list_id: null,
  stage: 'new',
  follow_up_on: null,
  note: null,
};

export interface LeadRow extends LeadFieldsValue {
  contactId: string;
  name: string;
  handle: string;
  phone: string | null;
  /** False when neither a number nor a WhatsApp ID is known, so no message can be sent. */
  reachable: boolean;
  conversationId: string | null;
  lastInboundAt: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
}

export const LEAD_SELECT =
  'id, name, phone, wa_username, wa_user_id, created_at, ' +
  'leads(list_id, stage, follow_up_on, note), ' +
  'conversations(id, last_inbound_at, last_message_text, last_message_at)';

type OneOrMany<T> = T | T[] | null | undefined;
const first = <T,>(v: OneOrMany<T>): T | null => (Array.isArray(v) ? v[0] : v) ?? null;

export interface RawLeadContact {
  id: string;
  name: string | null;
  phone: string | null;
  wa_username: string | null;
  wa_user_id: string | null;
  leads?: OneOrMany<LeadFieldsValue>;
  conversations?: OneOrMany<{
    id: string;
    last_inbound_at: string | null;
    last_message_text: string | null;
    last_message_at: string | null;
  }>;
}

export function toLeadRow(raw: RawLeadContact): LeadRow {
  const lead = first(raw.leads) ?? DEFAULT_LEAD;
  const conversation = first(raw.conversations);
  const handle = contactHandle(raw);
  return {
    list_id: lead.list_id,
    stage: lead.stage,
    follow_up_on: lead.follow_up_on,
    note: lead.note,
    contactId: raw.id,
    name: contactDisplayName(raw),
    handle,
    phone: raw.phone,
    reachable: resolveContactSendTarget(raw) !== null,
    conversationId: conversation?.id ?? null,
    lastInboundAt: conversation?.last_inbound_at ?? null,
    lastMessage: conversation?.last_message_text ?? null,
    lastMessageAt: conversation?.last_message_at ?? null,
  };
}

/** "N5, jlpt n5," becomes ["n5", "jlpt n5"]. */
export function parseKeywords(input: string): string[] {
  const words = input.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean);
  return [...new Set(words)].slice(0, 20);
}

const HOUR = 3_600_000;
const WINDOW_MS = 24 * HOUR;
const CLOSING_SOON_MS = 4 * HOUR;

/** Milliseconds left to write freely. WhatsApp counts 24 hours from the customer's last message. */
export function replyTimeLeft(lastInboundAt: string | null, now: number): number {
  if (!lastInboundAt) return 0;
  return Math.max(0, new Date(lastInboundAt).getTime() + WINDOW_MS - now);
}

const isFinished = (lead: { stage: LeadStage }) => lead.stage === 'joined' || lead.stage === 'lost';

export function isClosingSoon(lead: LeadRow, now: number): boolean {
  const left = replyTimeLeft(lead.lastInboundAt, now);
  return lead.reachable && !isFinished(lead) && left > 0 && left <= CLOSING_SOON_MS;
}

/** Due today or overdue. `today` is the user's own date, yyyy-MM-dd. */
export function isFollowUpDue(lead: LeadRow, today: string): boolean {
  return !isFinished(lead) && !!lead.follow_up_on && lead.follow_up_on <= today;
}

/** `all`, `today`, `closing`, `unsorted`, or a list's id. */
export type LeadView = string;

export function matchesView(lead: LeadRow, view: LeadView, today: string, now: number): boolean {
  switch (view) {
    case 'all':
      return true;
    case 'today':
      return isFollowUpDue(lead, today);
    case 'closing':
      return isClosingSoon(lead, now);
    case 'unsorted':
      return lead.list_id === null && !isFinished(lead);
    default:
      return lead.list_id === view;
  }
}

/** Most urgent first where time matters, otherwise the latest chat first. */
export function sortLeads(leads: LeadRow[], view: LeadView): LeadRow[] {
  const time = (v: string | null) => (v ? new Date(v).getTime() : 0);
  return [...leads].sort((a, b) => {
    if (view === 'today') return (a.follow_up_on ?? '').localeCompare(b.follow_up_on ?? '');
    if (view === 'closing') return time(a.lastInboundAt) - time(b.lastInboundAt);
    return time(b.lastMessageAt) - time(a.lastMessageAt);
  });
}
