-- 1. Sorts a person into a list when their message has one of its keywords.
-- 2. A notification every morning with the day's follow-ups.

ALTER TABLE lead_lists
  ADD COLUMN IF NOT EXISTS keywords TEXT[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(keywords) <= 20);

-- Lower case, with "N 5" and "N-5" read as "n5".
CREATE OR REPLACE FUNCTION public.lead_match_text(p_text TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT regexp_replace(lower(btrim(p_text)), '\m([a-z])[\s-]+(\d)', '\1\2', 'g');
$$;

-- The list whose keyword comes first in the text. A keyword matches the start
-- of a word, so "n5" finds "N5ko" but not "n50".
CREATE OR REPLACE FUNCTION public.match_lead_list(p_account_id UUID, p_text TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT l.id
  FROM public.lead_lists l
  CROSS JOIN LATERAL unnest(l.keywords) AS k(word)
  CROSS JOIN LATERAL (
    SELECT regexp_instr(
      public.lead_match_text(p_text),
      '(^|\W)' || regexp_replace(public.lead_match_text(k.word), '([^\w\s])', '\\\1', 'g') || '(?!\d)'
    ) AS at
  ) m
  WHERE l.account_id = p_account_id
    AND btrim(k.word) <> ''
    AND m.at > 0
  ORDER BY m.at, l.position
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.sort_lead_from_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_contact UUID;
  v_account UUID;
  v_list UUID;
BEGIN
  SELECT c.contact_id, c.account_id INTO v_contact, v_account
  FROM public.conversations c WHERE c.id = NEW.conversation_id;
  v_list := public.match_lead_list(v_account, NEW.content_text);
  IF v_list IS NOT NULL THEN
    INSERT INTO public.leads AS l (contact_id, account_id, list_id)
    VALUES (v_contact, v_account, v_list)
    ON CONFLICT (contact_id) DO UPDATE SET list_id = EXCLUDED.list_id
    WHERE l.list_id IS NULL AND l.stage NOT IN ('joined', 'lost');
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Sorting is a convenience: it must never lose a customer's message.
  RAISE WARNING 'lead sorting failed: %', SQLERRM;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS messages_sort_lead ON messages;
CREATE TRIGGER messages_sort_lead
  AFTER INSERT ON messages
  FOR EACH ROW
  WHEN (NEW.sender_type = 'customer' AND NEW.content_text IS NOT NULL)
  EXECUTE FUNCTION public.sort_lead_from_message();

-- Sorts people who wrote before a list or keyword existed, by their latest
-- message that matches. Returns how many were sorted.
CREATE OR REPLACE FUNCTION public.sort_unsorted_leads(p_account_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_account_member(p_account_id, 'agent') THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.leads AS l (contact_id, account_id, list_id)
  SELECT DISTINCT ON (c.contact_id) c.contact_id, c.account_id, m.list_id
  FROM public.conversations c
  JOIN LATERAL (
    SELECT public.match_lead_list(c.account_id, msg.content_text) AS list_id, msg.created_at
    FROM public.messages msg
    WHERE msg.conversation_id = c.id
      AND msg.sender_type = 'customer'
      AND msg.content_text IS NOT NULL
  ) m ON m.list_id IS NOT NULL
  LEFT JOIN public.leads done ON done.contact_id = c.contact_id
  WHERE c.account_id = p_account_id
    AND done.list_id IS NULL
    AND COALESCE(done.stage, 'new') NOT IN ('joined', 'lost')
  ORDER BY c.contact_id, m.created_at DESC
  ON CONFLICT (contact_id) DO UPDATE SET list_id = EXCLUDED.list_id
  WHERE l.list_id IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'morning_summary'));

-- One summary per person per day (Nepal time), and none on an empty day.
CREATE OR REPLACE FUNCTION public.send_morning_summaries()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today DATE := (now() AT TIME ZONE 'Asia/Kathmandu')::date;
  v_count INTEGER;
BEGIN
  INSERT INTO public.notifications (account_id, user_id, type, title, body)
  SELECT p.account_id, p.user_id, 'morning_summary', 'Good morning. Here is your day.',
    concat_ws(' · ',
      CASE WHEN s.due > 0 THEN s.due || ' to follow up today' END,
      CASE WHEN s.closing > 0 THEN s.closing || CASE WHEN s.closing = 1 THEN ' chat closes' ELSE ' chats close' END || ' for free reply today' END,
      CASE WHEN s.fresh > 0 THEN s.fresh || CASE WHEN s.fresh = 1 THEN ' new person' ELSE ' new people' END || ' since yesterday' END)
  FROM public.profiles p
  JOIN LATERAL (
    SELECT
      count(*) FILTER (WHERE l.follow_up_on <= v_today) AS due,
      count(*) FILTER (WHERE v.last_inbound_at > now() - interval '24 hours'
                         AND v.last_inbound_at <= now() - interval '8 hours') AS closing,
      count(*) FILTER (WHERE c.created_at > now() - interval '24 hours') AS fresh
    FROM public.contacts c
    LEFT JOIN public.leads l ON l.contact_id = c.id
    LEFT JOIN public.conversations v ON v.contact_id = c.id AND v.account_id = c.account_id
    WHERE c.account_id = p.account_id
      AND COALESCE(l.stage, 'new') NOT IN ('joined', 'lost')
  ) s ON s.due + s.closing + s.fresh > 0
  WHERE p.account_role <> 'viewer'
    AND NOT EXISTS (
      SELECT 1 FROM public.notifications n
      WHERE n.user_id = p.user_id
        AND n.account_id = p.account_id
        AND n.type = 'morning_summary'
        AND (n.created_at AT TIME ZONE 'Asia/Kathmandu')::date = v_today
    );
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.lead_match_text(TEXT), public.match_lead_list(UUID, TEXT),
  public.sort_lead_from_message(), public.sort_unsorted_leads(UUID), public.send_morning_summaries()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sort_unsorted_leads(UUID) TO authenticated;

-- 7:00 in Nepal is 01:15 UTC.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
SELECT cron.schedule('lead-morning-summary', '15 1 * * *', 'SELECT public.send_morning_summaries()');
