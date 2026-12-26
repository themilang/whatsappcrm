'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { format, formatDistanceToNowStrict } from 'date-fns';
import { useLocale, useTranslations } from 'next-intl';
import { Loader2, MessageSquare, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { getDateLocale } from '@/i18n/date-locale';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { leadListsChanged, useLeadLists } from '@/hooks/use-lead-lists';
import { ContactPhone } from '@/components/leads/contact-phone';
import { LeadFields } from '@/components/leads/lead-fields';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  LEAD_SELECT, LEAD_STAGES, isClosingSoon, matchesView, parseKeywords, replyTimeLeft, sortLeads, toLeadRow,
  type LeadFieldsValue, type LeadRow, type LeadStage, type RawLeadContact,
} from '@/lib/leads';
import { cn } from '@/lib/utils';

const PAGE = 1000;
const FIXED_VIEWS = ['today', 'closing', 'unsorted', 'all'] as const;

export default function LeadsPage() {
  return (
    <Suspense>
      <Leads />
    </Suspense>
  );
}

function Leads() {
  const t = useTranslations('Leads');
  const dateLocale = getDateLocale(useLocale());
  const router = useRouter();
  const view = useSearchParams().get('view') ?? 'all';
  const { accountId, canSendMessages } = useAuth();
  const lists = useLeadLists(accountId);

  const [leads, setLeads] = useState<LeadRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState<LeadStage | ''>('');
  const [now, setNow] = useState(() => Date.now());
  const [dialog, setDialog] = useState<'add' | 'rename' | 'delete' | null>(null);
  const [listName, setListName] = useState('');
  const [keywords, setKeywords] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!accountId) return;
    const supabase = createClient();
    const rows: LeadRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from('contacts')
        .select(LEAD_SELECT)
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) {
        console.error('Failed to load leads:', error);
        setFailed(true);
        return;
      }
      rows.push(...(data as unknown as RawLeadContact[]).map(toLeadRow));
      if (data.length < PAGE) break;
    }
    setFailed(false);
    setLeads(rows);
    setNow(Date.now());
  }, [accountId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    window.addEventListener('focus', load);
    return () => {
      clearInterval(tick);
      window.removeEventListener('focus', load);
    };
  }, [load]);

  const today = format(now, 'yyyy-MM-dd');
  const all = useMemo(() => leads ?? [], [leads]);
  const count = (v: string) => all.filter((l) => matchesView(l, v, today, now)).length;
  const shown = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sortLeads(
      all.filter(
        (l) =>
          matchesView(l, view, today, now) &&
          (!stage || l.stage === stage) &&
          (!term || `${l.name} ${l.handle} ${l.phone ?? ''} ${l.note ?? ''}`.toLowerCase().includes(term)),
      ),
      view,
    );
  }, [all, view, today, now, stage, search]);

  const activeList = lists.find((l) => l.id === view);
  const go = (v: string) => router.push(v === 'all' ? '/leads' : `/leads?view=${v}`);

  async function change(lead: LeadRow, patch: Partial<LeadFieldsValue>) {
    if (!accountId) return;
    const put = (fields: Partial<LeadFieldsValue>) =>
      setLeads((prev) => prev?.map((l) => (l.contactId === lead.contactId ? { ...l, ...fields } : l)) ?? null);
    put(patch);
    const { error } = await createClient()
      .from('leads')
      .upsert({ contact_id: lead.contactId, account_id: accountId, ...patch });
    if (error) {
      put({ list_id: lead.list_id, stage: lead.stage, follow_up_on: lead.follow_up_on, note: lead.note });
      toast.error(t('saveFailed'));
    }
  }

  async function saveList() {
    if (!accountId || saving) return;
    const name = listName.trim();
    if (dialog !== 'delete' && !name) return;
    setSaving(true);
    const table = createClient().from('lead_lists');
    let next: string | null = null;
    let error: { code?: string } | null = null;
    if (dialog === 'add') {
      const position = Math.max(0, ...lists.map((l) => l.position)) + 1;
      const res = await table.insert({ account_id: accountId, name, position, keywords: parseKeywords(keywords) }).select('id').single();
      error = res.error;
      next = res.data?.id ?? null;
    } else if (dialog === 'rename' && activeList) {
      ({ error } = await table.update({ name, keywords: parseKeywords(keywords) }).eq('id', activeList.id));
    } else if (dialog === 'delete' && activeList) {
      ({ error } = await table.delete().eq('id', activeList.id));
      next = 'unsorted';
    }
    setSaving(false);
    if (error) {
      toast.error(t(error.code === '23505' ? 'listExists' : 'saveFailed'));
      return;
    }
    if (dialog !== 'delete' && parseKeywords(keywords).length > 0) {
      const { data: sorted } = await createClient().rpc('sort_unsorted_leads', { p_account_id: accountId });
      if (sorted) toast.success(t('sorted', { count: sorted }));
    }
    setDialog(null);
    leadListsChanged();
    void load();
    if (next) go(next);
  }

  const openDialog = (kind: 'add' | 'rename' | 'delete') => {
    setListName(kind === 'rename' ? (activeList?.name ?? '') : '');
    setKeywords(kind === 'rename' ? (activeList?.keywords.join(', ') ?? '') : '');
    setDialog(kind);
  };

  const tab = (v: string, label: string) => (
    <button
      key={v}
      type="button"
      aria-current={view === v ? 'page' : undefined}
      onClick={() => go(v)}
      className={cn(
        'flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        view === v ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
    >
      {label}
      <span className="text-xs tabular-nums opacity-70">{leads ? count(v) : ''}</span>
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t('title')}</h1>
          <p className="text-sm text-muted-foreground">{t('subtitle')}</p>
        </div>
        {canSendMessages && (
          <Button onClick={() => openDialog('add')}>
            <Plus className="h-4 w-4" />
            {t('newList')}
          </Button>
        )}
      </div>

      <div className="flex gap-1 overflow-x-auto border-b border-border pb-2">
        {FIXED_VIEWS.map((v) => tab(v, t(`views.${v}`)))}
        {lists.length > 0 && <span className="mx-1 w-px shrink-0 bg-border" />}
        {lists.map((l) => tab(l.id, l.name))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder={t('search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select
          aria-label={t('stage')}
          value={stage}
          onChange={(e) => setStage(e.target.value as LeadStage | '')}
          className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground"
        >
          <option value="">{t('anyStage')}</option>
          {LEAD_STAGES.map((s) => (
            <option key={s} value={s}>{t(`stages.${s}`)}</option>
          ))}
        </select>
        {activeList && canSendMessages && (
          <div className="ml-auto flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => openDialog('rename')}>
              <Pencil className="h-4 w-4" />
              {t('renameList')}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => openDialog('delete')}>
              <Trash2 className="h-4 w-4" />
              {t('deleteList')}
            </Button>
          </div>
        )}
      </div>

      {failed && !leads ? (
        <p className="py-12 text-center text-sm text-muted-foreground">{t('loadFailed')}</p>
      ) : !leads ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      ) : shown.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">
          {t(search || stage ? 'noMatch' : view === 'today' ? 'emptyToday' : view === 'closing' ? 'emptyClosing' : 'empty')}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {shown.map((lead) => {
            const left = lead.reachable ? replyTimeLeft(lead.lastInboundAt, now) : 0;
            const hours = Math.floor(left / 3_600_000);
            return (
              <li key={lead.contactId} className="grid gap-3 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] lg:items-center">
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="truncate font-medium text-foreground">{lead.name || t('noName')}</span>
                    {!lead.phone && lead.handle.startsWith('@') && lead.handle !== lead.name && (
                      <span className="shrink-0 text-xs text-muted-foreground">{lead.handle}</span>
                    )}
                  </div>
                  <ContactPhone phone={lead.phone} askIn={left > 0 ? lead.conversationId : null} />
                  {lead.lastMessage && <p className="mt-0.5 truncate text-xs text-muted-foreground">{lead.lastMessage}</p>}
                  <p
                    className={cn(
                      'mt-1 text-xs',
                      isClosingSoon(lead, now) ? 'font-medium text-red-500' : left > 0 ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    {left > 0
                      ? hours > 0
                        ? t('hoursLeft', { count: hours })
                        : t('minutesLeft', { count: Math.max(1, Math.floor(left / 60_000)) })
                      : t(lead.reachable ? 'templateOnly' : 'unreachable')}
                    {lead.lastInboundAt && (
                      <span className="font-normal text-muted-foreground">
                        {' · '}
                        {formatDistanceToNowStrict(new Date(lead.lastInboundAt), { addSuffix: true, locale: dateLocale })}
                      </span>
                    )}
                  </p>
                </div>
                <LeadFields
                  value={lead}
                  lists={lists}
                  disabled={!canSendMessages}
                  onChange={(patch) => void change(lead, patch)}
                  className="grid-cols-2 xl:grid-cols-4"
                />
                {lead.conversationId ? (
                  <Link
                    href={`/inbox?c=${lead.conversationId}`}
                    className="inline-flex h-9 w-28 items-center justify-center gap-2 rounded-lg border border-border text-sm font-medium text-foreground transition-colors hover:bg-muted"
                  >
                    <MessageSquare className="h-4 w-4" />
                    {t(left > 0 || !lead.reachable ? 'openChat' : 'followUpButton')}
                  </Link>
                ) : (
                  <span className="w-28 text-center text-xs text-muted-foreground">{t('noChat')}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveList();
            }}
            className="space-y-4"
          >
            <DialogHeader>
              <DialogTitle>{t(dialog === 'delete' ? 'deleteList' : dialog === 'rename' ? 'renameList' : 'newList')}</DialogTitle>
              <DialogDescription>
                {dialog === 'delete' ? t('deleteHint', { name: activeList?.name ?? '' }) : t('listHint')}
              </DialogDescription>
            </DialogHeader>
            {dialog !== 'delete' && (
              <div className="space-y-4">
                <label className="block space-y-1.5 text-sm font-medium text-foreground">
                  <span>{t('listName')}</span>
                  <Input autoFocus maxLength={40} placeholder="Potential N5" value={listName} onChange={(e) => setListName(e.target.value)} />
                </label>
                <label className="block space-y-1.5 text-sm font-medium text-foreground">
                  <span>{t('keywords')}</span>
                  <Input maxLength={300} placeholder="n5, jlpt n5" value={keywords} onChange={(e) => setKeywords(e.target.value)} />
                  <span className="block text-xs font-normal text-muted-foreground">{t('keywordsHint')}</span>
                </label>
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDialog(null)}>{t('cancel')}</Button>
              <Button type="submit" variant={dialog === 'delete' ? 'destructive' : 'default'} disabled={saving || (dialog !== 'delete' && !listName.trim())}>
                {t(dialog === 'delete' ? 'deleteList' : 'save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
