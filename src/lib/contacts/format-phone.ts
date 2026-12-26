import { isValidE164, sanitizePhoneForMeta } from '@/lib/whatsapp/phone-utils';
import { isPlaceholderContactName } from '@/lib/whatsapp/wa-identity';

/** "9779800000001" becomes "+977 9800000001". Other countries only gain the plus. */
export function formatPhone(phone: string | null | undefined): string {
  const digits = sanitizePhoneForMeta(phone ?? '');
  if (!isValidE164(digits)) return phone?.trim() ?? '';
  return /^977\d{10}$/.test(digits) ? `+977 ${digits.slice(3)}` : `+${digits}`;
}

/** A link that starts a phone call, or null without a usable number. */
export function callLink(phone: string | null | undefined): string | null {
  const digits = sanitizePhoneForMeta(phone ?? '');
  return isValidE164(digits) ? `tel:+${digits}` : null;
}

/** "+977 •••••••001": enough to tell two people apart, not enough to call. */
export function maskPhone(phone: string | null | undefined): string {
  const shown = formatPhone(phone);
  if (!shown) return '';
  const [prefix, rest] = shown.includes(' ') ? shown.split(' ') : ['', shown];
  const hidden = rest.slice(0, -3).replace(/\d/g, '•') + rest.slice(-3);
  return prefix ? `${prefix} ${hidden}` : hidden;
}

/**
 * What to call a contact on screen. Never their full number, even when the
 * number was saved as their name, so a passer-by can't copy it. Empty when
 * nothing readable is known: callers then say "No name", because the raw
 * WhatsApp ID means nothing to anyone.
 */
export function contactDisplayName(contact: {
  name?: string | null;
  phone?: string | null;
  wa_username?: string | null;
  wa_user_id?: string | null;
}): string {
  if (!isPlaceholderContactName(contact)) return contact.name!.trim();
  if (contact.wa_username?.trim()) return `@${contact.wa_username.trim()}`;
  return maskPhone(contact.phone);
}
