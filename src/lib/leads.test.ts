import { describe, expect, it } from 'vitest';
import {
  isClosingSoon, isFollowUpDue, matchesView, parseKeywords, replyTimeLeft, sortLeads, toLeadRow, type LeadRow,
} from './leads';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const ago = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
const lead = (over: Partial<LeadRow> = {}): LeadRow => ({
  contactId: 'c', name: 'A', handle: '977', phone: '977', reachable: true, conversationId: 'v', lastInboundAt: ago(1), lastMessage: 'hi',
  lastMessageAt: ago(1), list_id: null, stage: 'new', follow_up_on: null, note: null, ...over,
});

describe('leads', () => {
  it('reads comma-separated keywords', () => {
    expect(parseKeywords(' N5, JLPT n5,,n5 ')).toEqual(['n5', 'jlpt n5']);
  });
  it('treats a contact with no lead row as a new, unsorted lead', () => {
    const row = toLeadRow({ id: 'c', name: '', phone: '', wa_username: 'asha', wa_user_id: 'NP.1234', leads: null, conversations: [] });
    expect(row).toMatchObject({ name: '@asha', handle: '@asha', stage: 'new', list_id: null, conversationId: null });
    expect(matchesView(row, 'unsorted', '2026-12-26', NOW)).toBe(true);
  });
  it('counts 24 hours from the last customer message', () => {
    expect(replyTimeLeft(ago(23), NOW)).toBe(3_600_000);
    expect(replyTimeLeft(ago(25), NOW)).toBe(0);
    expect(replyTimeLeft(null, NOW)).toBe(0);
  });
  it('flags only open windows of live leads as closing soon', () => {
    expect(isClosingSoon(lead({ lastInboundAt: ago(21) }), NOW)).toBe(true);
    expect(isClosingSoon(lead({ lastInboundAt: ago(2) }), NOW)).toBe(false);
    expect(isClosingSoon(lead({ lastInboundAt: ago(25) }), NOW)).toBe(false);
    expect(isClosingSoon(lead({ lastInboundAt: ago(21), stage: 'lost' }), NOW)).toBe(false);
    expect(isClosingSoon(lead({ lastInboundAt: ago(21), reachable: false }), NOW)).toBe(false);
  });
  it('shows today and overdue follow-ups, not future or finished ones', () => {
    expect(isFollowUpDue(lead({ follow_up_on: '2026-12-26' }), '2026-12-26')).toBe(true);
    expect(isFollowUpDue(lead({ follow_up_on: '2026-12-20' }), '2026-12-26')).toBe(true);
    expect(isFollowUpDue(lead({ follow_up_on: '2026-12-27' }), '2026-12-26')).toBe(false);
    expect(isFollowUpDue(lead({ follow_up_on: '2026-12-20', stage: 'joined' }), '2026-12-26')).toBe(false);
  });
  it('puts the most urgent first', () => {
    const a = lead({ contactId: 'a', lastInboundAt: ago(21) });
    const b = lead({ contactId: 'b', lastInboundAt: ago(23) });
    expect(sortLeads([a, b], 'closing').map((l) => l.contactId)).toEqual(['b', 'a']);
  });
});
