-- Never lose an incoming message.
--
-- The webhook answers Meta before it saves the message, so a save that failed
-- afterwards was gone: Meta does not resend what we said we received. Each
-- delivery now waits here first and leaves only when its messages are really
-- in the inbox. Idempotent.

CREATE TABLE IF NOT EXISTS inbound_deliveries (
  -- Meta's signature of the exact body: unique per delivery, and lets a retry
  -- be verified again exactly like the first time.
  signature TEXT PRIMARY KEY,
  raw_body TEXT NOT NULL,
  phone_number_id TEXT,
  sender TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  alerted_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_inbound_deliveries_retry ON inbound_deliveries(last_attempt_at);

-- Server only: these are customers' messages.
ALTER TABLE inbound_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON inbound_deliveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON inbound_deliveries TO service_role;

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('conversation_assigned', 'morning_summary', 'message_not_saved'));

-- Tell everyone in the account about a message still not saved after 10 minutes.
CREATE OR REPLACE FUNCTION public.alert_unsaved_messages()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INTEGER;
BEGIN
  WITH stuck AS (
    UPDATE public.inbound_deliveries d SET alerted_at = now()
    WHERE d.alerted_at IS NULL AND d.received_at < now() - interval '10 minutes'
    RETURNING d.phone_number_id, d.sender
  )
  INSERT INTO public.notifications (account_id, user_id, type, title, body)
  SELECT p.account_id, p.user_id, 'message_not_saved',
    'A new message is not in your inbox yet',
    concat('From ', coalesce(nullif(s.sender, ''), 'an unknown person'),
           '. It is kept safe and we keep trying. Check WhatsApp Manager if this stays.')
  FROM stuck s
  JOIN public.whatsapp_config w ON w.phone_number_id = s.phone_number_id
  JOIN public.profiles p ON p.account_id = w.account_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.alert_unsaved_messages() FROM PUBLIC, anon, authenticated;

SELECT cron.schedule('unsaved-message-alert', '*/10 * * * *', 'SELECT public.alert_unsaved_messages()');
