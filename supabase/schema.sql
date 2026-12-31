BEGIN;

CREATE SCHEMA IF NOT EXISTS surprise_private;
REVOKE ALL ON SCHEMA surprise_private FROM PUBLIC, anon, authenticated;

CREATE TABLE surprise_private.letters (
  invite uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL,
  recipient_name text NOT NULL CHECK (char_length(recipient_name) BETWEEN 1 AND 40),
  author_message text NOT NULL CHECK (char_length(author_message) BETWEEN 1 AND 240),
  created_at timestamptz NOT NULL DEFAULT now(),
  replied_at timestamptz,
  reply text,
  submission_id uuid,
  CONSTRAINT letters_reply_state CHECK (
    (replied_at IS NULL AND reply IS NULL AND submission_id IS NULL) OR
    (replied_at IS NOT NULL AND reply IS NOT NULL AND submission_id IS NOT NULL)
  ),
  CONSTRAINT letters_reply_length CHECK (reply IS NULL OR char_length(reply) BETWEEN 1 AND 240)
);

ALTER TABLE surprise_private.letters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE surprise_private.letters FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.surprise_create_letter(recipient_name text, author_message text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_recipient text := pg_catalog.regexp_replace(recipient_name, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  clean_message text := pg_catalog.regexp_replace(author_message, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  new_invite uuid;
BEGIN
  IF auth.uid() IS NULL OR auth.jwt() ->> 'is_anonymous' = 'true' THEN
    RAISE EXCEPTION 'registered authentication required' USING ERRCODE = '42501';
  END IF;
  IF clean_recipient IS NULL OR char_length(clean_recipient) NOT BETWEEN 1 AND 40 THEN
    RAISE EXCEPTION 'invalid recipient name' USING ERRCODE = '22023';
  END IF;
  IF clean_message IS NULL OR char_length(clean_message) NOT BETWEEN 1 AND 240 THEN
    RAISE EXCEPTION 'invalid author message' USING ERRCODE = '22023';
  END IF;

  INSERT INTO surprise_private.letters (owner_id, recipient_name, author_message)
  VALUES (auth.uid(), clean_recipient, clean_message)
  RETURNING invite INTO new_invite;
  RETURN new_invite;
END;
$$;

CREATE OR REPLACE FUNCTION public.surprise_list_letters()
RETURNS TABLE (invite uuid, recipient_name text, created_at timestamptz, replied_at timestamptz, reply text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT l.invite, l.recipient_name, l.created_at, l.replied_at, l.reply
  FROM surprise_private.letters AS l
  WHERE auth.uid() IS NOT NULL
    AND auth.jwt() ->> 'is_anonymous' IS DISTINCT FROM 'true'
    AND l.owner_id = auth.uid()
  ORDER BY l.created_at DESC, l.invite DESC
$$;

CREATE OR REPLACE FUNCTION public.surprise_reply_to_letter(invite_id uuid, reply_message text, submission_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  clean_reply text := pg_catalog.regexp_replace(reply_message, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  author_note text;
BEGIN
  IF clean_reply IS NULL OR char_length(clean_reply) NOT BETWEEN 1 AND 240 THEN
    RAISE EXCEPTION 'invalid reply' USING ERRCODE = '22023';
  END IF;
  IF submission_id IS NULL THEN
    RAISE EXCEPTION 'invalid submission' USING ERRCODE = '22023';
  END IF;

  UPDATE surprise_private.letters AS l
  SET reply = clean_reply, replied_at = pg_catalog.now(), submission_id = surprise_reply_to_letter.submission_id
  WHERE l.invite = surprise_reply_to_letter.invite_id AND l.replied_at IS NULL
  RETURNING l.author_message INTO author_note;
  IF FOUND THEN
    RETURN author_note;
  END IF;

  SELECT l.author_message INTO author_note
  FROM surprise_private.letters AS l
  WHERE l.invite = surprise_reply_to_letter.invite_id
    AND l.submission_id = surprise_reply_to_letter.submission_id
    AND l.reply = clean_reply;
  IF FOUND THEN
    RETURN author_note;
  END IF;
  RAISE EXCEPTION 'letter unavailable' USING ERRCODE = 'P0002';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.surprise_create_letter(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.surprise_list_letters() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.surprise_reply_to_letter(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.surprise_create_letter(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.surprise_list_letters() TO authenticated;
GRANT EXECUTE ON FUNCTION public.surprise_reply_to_letter(uuid, text, uuid) TO anon, authenticated;

COMMIT;
