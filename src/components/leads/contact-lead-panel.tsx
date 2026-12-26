'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { useLeadLists } from '@/hooks/use-lead-lists';
import { DEFAULT_LEAD, type LeadFieldsValue } from '@/lib/leads';
import { LeadFields } from './lead-fields';

/** The lead controls beside a chat. Mount with `key={contactId}`. */
export function ContactLeadPanel({ contactId }: { contactId: string }) {
  const t = useTranslations('Leads');
  const { accountId, canSendMessages } = useAuth();
  const lists = useLeadLists(accountId);
  const [lead, setLead] = useState<LeadFieldsValue | null>(null);

  useEffect(() => {
    let live = true;
    void createClient()
      .from('leads')
      .select('list_id, stage, follow_up_on, note')
      .eq('contact_id', contactId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (live && !error) setLead((data as LeadFieldsValue | null) ?? DEFAULT_LEAD);
      });
    return () => {
      live = false;
    };
  }, [contactId]);

  async function change(patch: Partial<LeadFieldsValue>) {
    if (!lead || !accountId) return;
    const before = lead;
    setLead({ ...lead, ...patch });
    const { error } = await createClient()
      .from('leads')
      .upsert({ contact_id: contactId, account_id: accountId, ...patch });
    if (error) {
      setLead(before);
      toast.error(t('saveFailed'));
    }
  }

  return (
    <LeadFields
      value={lead ?? DEFAULT_LEAD}
      lists={lists}
      disabled={!lead || !canSendMessages}
      onChange={change}
    />
  );
}
