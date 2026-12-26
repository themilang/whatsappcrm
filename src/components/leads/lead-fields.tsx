'use client';

import { useTranslations } from 'next-intl';
import { LEAD_STAGES, type LeadFieldsValue, type LeadList, type LeadStage } from '@/lib/leads';
import { cn } from '@/lib/utils';

const FIELD =
  'h-9 w-full min-w-0 rounded-lg border border-transparent bg-muted/40 px-2 text-sm text-foreground outline-none transition-colors placeholder:text-muted-foreground hover:border-border focus:border-primary/50 disabled:cursor-not-allowed disabled:opacity-60'

const EMPTY = 'text-muted-foreground';

interface LeadFieldsProps {
  value: LeadFieldsValue;
  lists: LeadList[];
  disabled?: boolean;
  onChange: (patch: Partial<LeadFieldsValue>) => void;
  className?: string;
}

/** List, stage, follow-up date and note. Shared by the Leads page and the chat panel. */
export function LeadFields({ value, lists, disabled, onChange, className }: LeadFieldsProps) {
  const t = useTranslations('Leads');
  return (
    <div className={cn('grid gap-2', className)}>
      <select
        aria-label={t('list')}
        className={cn(FIELD, !value.list_id && EMPTY)}
        disabled={disabled}
        value={value.list_id ?? ''}
        onChange={(e) => onChange({ list_id: e.target.value || null })}
      >
        <option value="">{t('noList')}</option>
        {lists.map((l) => (
          <option key={l.id} value={l.id}>{l.name}</option>
        ))}
      </select>
      <select
        aria-label={t('stage')}
        className={FIELD}
        disabled={disabled}
        value={value.stage}
        onChange={(e) => onChange({ stage: e.target.value as LeadStage })}
      >
        {LEAD_STAGES.map((s) => (
          <option key={s} value={s}>{t(`stages.${s}`)}</option>
        ))}
      </select>
      <input
        type="date"
        aria-label={t('followUp')}
        title={t('followUp')}
        className={cn(FIELD, !value.follow_up_on && EMPTY)}
        disabled={disabled}
        value={value.follow_up_on ?? ''}
        onChange={(e) => onChange({ follow_up_on: e.target.value || null })}
      />
      <input
        key={value.note ?? ''}
        type="text"
        aria-label={t('note')}
        placeholder={t('notePlaceholder')}
        maxLength={500}
        className={FIELD}
        disabled={disabled}
        defaultValue={value.note ?? ''}
        onBlur={(e) => {
          const note = e.target.value.trim() || null;
          if (note !== value.note) onChange({ note });
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </div>
  );
}
