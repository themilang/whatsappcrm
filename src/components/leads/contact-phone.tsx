'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy, Eye, EyeOff, Phone, PhoneOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { callLink, formatPhone } from '@/lib/contacts/format-phone';

interface ContactPhoneProps {
  phone: string | null | undefined;
  /** The chat to ask in when the number is hidden. Null when we can't write to them now. */
  askIn: string | null;
}

const VISIBLE_MS = 30_000;

/**
 * The number, behind one click so nobody looking at the screen can copy it,
 * and hidden again after 30 seconds. A number WhatsApp withholds can be
 * asked for.
 */
export function ContactPhone({ phone, askIn }: ContactPhoneProps) {
  const t = useTranslations('Leads');
  const [copied, setCopied] = useState(false);
  const [shown, setShown] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const href = callLink(phone);

  useEffect(() => {
    if (!shown) return;
    const timer = setTimeout(() => setShown(false), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  if (href && !shown) {
    return (
      <button
        type="button"
        onClick={() => setShown(true)}
        className="inline-flex items-center gap-1.5 rounded-md py-1 text-sm font-medium text-primary hover:underline"
      >
        <Eye className="h-3.5 w-3.5" />
        {t('showNumber')}
      </button>
    );
  }

  if (href) {
    return (
      <span className="inline-flex items-center gap-1">
        <a href={href} title={t('call')} className="inline-flex items-center gap-1.5 rounded-md py-1 text-sm font-medium tabular-nums text-primary hover:underline">
          <Phone className="h-3.5 w-3.5" />
          {formatPhone(phone)}
        </a>
        <button
          type="button"
          aria-label={t('copyNumber')}
          title={t('copyNumber')}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(formatPhone(phone).replace(' ', ''));
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              // Clipboard blocked: the number is on screen.
            }
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          aria-label={t('hideNumber')}
          title={t('hideNumber')}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => setShown(false)}
        >
          <EyeOff className="h-3.5 w-3.5" />
        </button>
      </span>
    );
  }

  async function ask() {
    if (!askIn || !text.trim() || sending) return;
    setSending(true);
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ conversation_id: askIn, message_type: 'contact_request', content_text: text.trim() }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error);
      toast.success(t('askSent'));
      setOpen(false);
    } catch (error) {
      toast.error((error instanceof Error && error.message) || t('askFailed'));
    } finally {
      setSending(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-1.5 py-1">
        <PhoneOff className="h-3.5 w-3.5" />
        {t('numberHidden')}
      </span>
      {askIn && (
        <button
          type="button"
          className="rounded-md py-1 font-medium text-primary hover:underline"
          onClick={() => {
            setText(t('askText'));
            setOpen(true);
          }}
        >
          {t('askNumber')}
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('askNumber')}</DialogTitle>
            <DialogDescription>{t('askHint')}</DialogDescription>
          </DialogHeader>
          <Textarea aria-label={t('askNumber')} rows={3} maxLength={1024} value={text} onChange={(e) => setText(e.target.value)} />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>{t('cancel')}</Button>
            <Button onClick={ask} disabled={sending || !text.trim()}>{t('send')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </span>
  );
}
