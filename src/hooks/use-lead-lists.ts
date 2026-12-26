'use client';

import { useCallback, useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import type { LeadList } from '@/lib/leads';

const CHANGED = 'lead-lists-changed';

/** Tells every mounted `useLeadLists` (sidebar, page, chat panel) to reload. */
export const leadListsChanged = () => window.dispatchEvent(new Event(CHANGED));

export function useLeadLists(accountId: string | null | undefined): LeadList[] {
  const [lists, setLists] = useState<LeadList[]>([]);

  const load = useCallback(async () => {
    if (!accountId) return;
    const { data } = await createClient()
      .from('lead_lists')
      .select('id, name, position, keywords')
      .eq('account_id', accountId)
      .order('position')
      .order('created_at');
    if (data) setLists(data);
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    window.addEventListener(CHANGED, load);
    return () => window.removeEventListener(CHANGED, load);
  }, [load]);

  return lists;
}
