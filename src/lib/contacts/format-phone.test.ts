import { describe, expect, it } from 'vitest';
import { callLink, contactDisplayName, formatPhone, maskPhone } from './format-phone';

describe('phone display', () => {
  it('formats Nepali and other numbers', () => {
    expect(formatPhone('9779800000001')).toBe('+977 9800000001');
    expect(formatPhone('+81 90 1234 5678')).toBe('+819012345678');
    expect(formatPhone('')).toBe('');
  });
  it('hides all but the last three digits', () => {
    expect(maskPhone('9779800000001')).toBe('+977 •••••••001');
    expect(maskPhone('+819012345678')).toBe('+•••••••••678');
    expect(maskPhone('')).toBe('');
  });
  it('never shows a number as a name', () => {
    expect(contactDisplayName({ name: 'Asha', phone: '9779800000001' })).toBe('Asha');
    expect(contactDisplayName({ name: '+977 9800000001', phone: '9779800000001' })).toBe('+977 •••••••001');
    expect(contactDisplayName({ name: '', phone: '', wa_username: 'hari' })).toBe('@hari');
    expect(contactDisplayName({ name: '', phone: '', wa_user_id: 'NP.1349' })).toBe('');
  });
  it('links only usable numbers', () => {
    expect(callLink('9779800000001')).toBe('tel:+9779800000001');
    expect(callLink('')).toBeNull();
    expect(callLink(null)).toBeNull();
  });
});
