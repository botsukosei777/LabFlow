-- ============================================================================
-- LabFlow Public Schedule Polls Schema (tonton alternative / GitHub Pages)
-- Password verification is performed server-side via SECURITY DEFINER RPCs
-- using pgcrypto bcrypt hashes so static clients never read raw password hashes
-- or unauthenticated poll rows.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Optional site-wide passcode configuration table
CREATE TABLE IF NOT EXISTS public.public_poll_site_config (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  site_passcode_hash TEXT DEFAULT NULL,
  updated_at TIMESTAMPTZ DEFAULT now()
);

INSERT INTO public.public_poll_site_config (id, site_passcode_hash)
VALUES (1, NULL)
ON CONFLICT (id) DO NOTHING;

-- 2. Public Polls Table
CREATE TABLE IF NOT EXISTS public.public_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  type TEXT NOT NULL DEFAULT 'schedule', -- 'schedule' or 'survey'
  status TEXT NOT NULL DEFAULT 'open',   -- 'open' or 'closed'
  deadline TIMESTAMPTZ,
  settings JSONB DEFAULT '{}'::jsonb,
  password_hash TEXT NOT NULL,
  created_by UUID,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Public Poll Options (Candidate Dates)
CREATE TABLE IF NOT EXISTS public.public_poll_options (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.public_polls(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  order_index INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- 4. Public Poll Votes (External Guest Responses by Name)
CREATE TABLE IF NOT EXISTS public.public_poll_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.public_polls(id) ON DELETE CASCADE,
  voter_name TEXT NOT NULL,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE(poll_id, voter_name)
);

CREATE INDEX IF NOT EXISTS idx_public_poll_options_poll ON public.public_poll_options(poll_id);
CREATE INDEX IF NOT EXISTS idx_public_poll_votes_poll ON public.public_poll_votes(poll_id);

-- ============================================================================
-- Row Level Security: Block direct table access from anon clients.
-- All public access goes through password-verified SECURITY DEFINER RPCs.
-- ============================================================================
ALTER TABLE public.public_poll_site_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_poll_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_poll_votes ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- RPC 1: Check whether a site-wide passcode is enabled
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_public_site_status()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT site_passcode_hash INTO v_hash FROM public.public_poll_site_config WHERE id = 1;
  RETURN jsonb_build_object(
    'site_passcode_required', (v_hash IS NOT NULL AND v_hash <> '')
  );
END;
$$;

-- ============================================================================
-- RPC 2: Verify site-wide passcode
-- ============================================================================
CREATE OR REPLACE FUNCTION public.verify_public_site_passcode(p_passcode TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT site_passcode_hash INTO v_hash FROM public.public_poll_site_config WHERE id = 1;
  IF v_hash IS NULL OR v_hash = '' THEN
    RETURN TRUE;
  END IF;
  IF p_passcode IS NULL OR p_passcode = '' THEN
    RETURN FALSE;
  END IF;
  RETURN (extensions.crypt(p_passcode, v_hash) = v_hash);
END;
$$;

-- ============================================================================
-- RPC 3: Set or update site-wide passcode (requires current passcode if already set)
-- Pass empty string '' or NULL for p_new_passcode to disable site-wide lock.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_public_site_passcode(
  p_current_passcode TEXT,
  p_new_passcode TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_hash TEXT;
BEGIN
  SELECT site_passcode_hash INTO v_hash FROM public.public_poll_site_config WHERE id = 1;
  IF v_hash IS NOT NULL AND v_hash <> '' THEN
    IF p_current_passcode IS NULL OR extensions.crypt(p_current_passcode, v_hash) <> v_hash THEN
      RAISE EXCEPTION 'INVALID_SITE_PASSCODE';
    END IF;
  END IF;

  IF p_new_passcode IS NULL OR trim(p_new_passcode) = '' THEN
    UPDATE public.public_poll_site_config SET site_passcode_hash = NULL, updated_at = now() WHERE id = 1;
  ELSE
    UPDATE public.public_poll_site_config SET site_passcode_hash = extensions.crypt(p_new_passcode, extensions.gen_salt('bf')), updated_at = now() WHERE id = 1;
  END IF;

  RETURN TRUE;
END;
$$;

-- ============================================================================
-- RPC 4: Check minimal poll existence metadata (before password entry)
-- Does NOT expose title, dates, or voters before password verification.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.check_public_poll_meta(p_poll_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_poll RECORD;
BEGIN
  SELECT id, type, status, created_at INTO v_poll
  FROM public.public_polls
  WHERE id = p_poll_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('exists', false);
  END IF;

  RETURN jsonb_build_object(
    'exists', true,
    'id', v_poll.id,
    'type', v_poll.type,
    'status', v_poll.status,
    'created_at', v_poll.created_at
  );
END;
$$;

-- ============================================================================
-- RPC 5: Create a new password-protected public poll
-- ============================================================================
CREATE OR REPLACE FUNCTION public.create_public_poll(
  p_title TEXT,
  p_description TEXT,
  p_type TEXT,
  p_deadline TIMESTAMPTZ,
  p_settings JSONB,
  p_options TEXT[],
  p_password TEXT,
  p_site_passcode TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_site_hash TEXT;
  v_poll_id UUID;
  v_opt TEXT;
  v_idx INTEGER := 0;
BEGIN
  -- Check site passcode if configured
  SELECT site_passcode_hash INTO v_site_hash FROM public.public_poll_site_config WHERE id = 1;
  IF v_site_hash IS NOT NULL AND v_site_hash <> '' THEN
    IF p_site_passcode IS NULL OR extensions.crypt(p_site_passcode, v_site_hash) <> v_site_hash THEN
      RAISE EXCEPTION 'INVALID_SITE_PASSCODE';
    END IF;
  END IF;

  IF p_password IS NULL OR trim(p_password) = '' THEN
    RAISE EXCEPTION 'PASSWORD_REQUIRED';
  END IF;

  INSERT INTO public.public_polls (
    title, description, type, status, deadline, settings, password_hash
  ) VALUES (
    p_title,
    COALESCE(p_description, ''),
    COALESCE(p_type, 'schedule'),
    'open',
    p_deadline,
    COALESCE(p_settings, '{}'::jsonb),
    extensions.crypt(p_password, extensions.gen_salt('bf'))
  )
  RETURNING id INTO v_poll_id;

  IF p_options IS NOT NULL THEN
    FOREACH v_opt IN ARRAY p_options LOOP
      INSERT INTO public.public_poll_options (poll_id, text, order_index)
      VALUES (v_poll_id, v_opt, v_idx);
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  RETURN v_poll_id;
END;
$$;

-- ============================================================================
-- RPC 6: Fetch full public poll details (requires valid poll password)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_public_poll(
  p_poll_id UUID,
  p_password TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_poll public.public_polls%ROWTYPE;
  v_options JSONB;
  v_votes JSONB;
BEGIN
  SELECT * INTO v_poll FROM public.public_polls WHERE id = p_poll_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND';
  END IF;

  IF p_password IS NULL OR extensions.crypt(p_password, v_poll.password_hash) <> v_poll.password_hash THEN
    RAISE EXCEPTION 'INVALID_PASSWORD';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', o.id,
        'poll_id', o.poll_id,
        'text', o.text,
        'order_index', o.order_index
      ) ORDER BY o.order_index ASC, o.text ASC
    ),
    '[]'::jsonb
  ) INTO v_options
  FROM public.public_poll_options o
  WHERE o.poll_id = p_poll_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', v.id,
        'poll_id', v.poll_id,
        'voter_name', v.voter_name,
        'answers', v.answers,
        'created_at', v.created_at,
        'updated_at', v.updated_at
      ) ORDER BY v.created_at ASC
    ),
    '[]'::jsonb
  ) INTO v_votes
  FROM public.public_poll_votes v
  WHERE v.poll_id = p_poll_id;

  RETURN jsonb_build_object(
    'id', v_poll.id,
    'title', v_poll.title,
    'description', v_poll.description,
    'type', v_poll.type,
    'status', v_poll.status,
    'deadline', v_poll.deadline,
    'settings', v_poll.settings,
    'created_at', v_poll.created_at,
    'updated_at', v_poll.updated_at,
    'options', v_options,
    'votes', v_votes
  );
END;
$$;

-- ============================================================================
-- RPC 7: Submit or update a vote by voter_name (requires valid poll password)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.submit_public_vote(
  p_poll_id UUID,
  p_password TEXT,
  p_voter_name TEXT,
  p_answers JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_poll public.public_polls%ROWTYPE;
  v_vote public.public_poll_votes%ROWTYPE;
  v_clean_name TEXT;
BEGIN
  SELECT * INTO v_poll FROM public.public_polls WHERE id = p_poll_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND';
  END IF;

  IF p_password IS NULL OR extensions.crypt(p_password, v_poll.password_hash) <> v_poll.password_hash THEN
    RAISE EXCEPTION 'INVALID_PASSWORD';
  END IF;

  IF v_poll.status = 'closed' THEN
    RAISE EXCEPTION 'POLL_CLOSED';
  END IF;

  v_clean_name := trim(COALESCE(p_voter_name, ''));
  IF v_clean_name = '' THEN
    RAISE EXCEPTION 'VOTER_NAME_REQUIRED';
  END IF;

  INSERT INTO public.public_poll_votes (poll_id, voter_name, answers, created_at, updated_at)
  VALUES (p_poll_id, v_clean_name, COALESCE(p_answers, '{}'::jsonb), now(), now())
  ON CONFLICT (poll_id, voter_name)
  DO UPDATE SET answers = EXCLUDED.answers, updated_at = now()
  RETURNING * INTO v_vote;

  UPDATE public.public_polls SET updated_at = now() WHERE id = p_poll_id;

  RETURN jsonb_build_object(
    'id', v_vote.id,
    'poll_id', v_vote.poll_id,
    'voter_name', v_vote.voter_name,
    'answers', v_vote.answers,
    'created_at', v_vote.created_at,
    'updated_at', v_vote.updated_at
  );
END;
$$;

-- ============================================================================
-- RPC 8: Delete a vote by voter_name (requires valid poll password)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.delete_public_vote(
  p_poll_id UUID,
  p_password TEXT,
  p_voter_name TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_poll public.public_polls%ROWTYPE;
BEGIN
  SELECT * INTO v_poll FROM public.public_polls WHERE id = p_poll_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND';
  END IF;

  IF p_password IS NULL OR extensions.crypt(p_password, v_poll.password_hash) <> v_poll.password_hash THEN
    RAISE EXCEPTION 'INVALID_PASSWORD';
  END IF;

  DELETE FROM public.public_poll_votes
  WHERE poll_id = p_poll_id AND voter_name = trim(COALESCE(p_voter_name, ''));

  UPDATE public.public_polls SET updated_at = now() WHERE id = p_poll_id;
  RETURN TRUE;
END;
$$;

-- ============================================================================
-- RPC 9: Update public poll metadata, settings, and candidate dates
-- ============================================================================
CREATE OR REPLACE FUNCTION public.update_public_poll(
  p_poll_id UUID,
  p_password TEXT,
  p_title TEXT,
  p_description TEXT,
  p_status TEXT,
  p_deadline TIMESTAMPTZ,
  p_settings JSONB,
  p_options TEXT[] DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_poll public.public_polls%ROWTYPE;
  v_opt TEXT;
  v_idx INTEGER := 0;
BEGIN
  SELECT * INTO v_poll FROM public.public_polls WHERE id = p_poll_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND';
  END IF;

  IF p_password IS NULL OR extensions.crypt(p_password, v_poll.password_hash) <> v_poll.password_hash THEN
    RAISE EXCEPTION 'INVALID_PASSWORD';
  END IF;

  UPDATE public.public_polls
  SET title = COALESCE(p_title, title), description = COALESCE(p_description, description), status = COALESCE(p_status, status), deadline = p_deadline, settings = COALESCE(p_settings, settings), updated_at = now()
  WHERE id = p_poll_id;

  IF p_options IS NOT NULL THEN
    DELETE FROM public.public_poll_options WHERE poll_id = p_poll_id;
    FOREACH v_opt IN ARRAY p_options LOOP
      INSERT INTO public.public_poll_options (poll_id, text, order_index)
      VALUES (p_poll_id, v_opt, v_idx);
      v_idx := v_idx + 1;
    END LOOP;
  END IF;

  RETURN TRUE;
END;
$$;

-- Grant execution rights on RPC functions to public/anon & authenticated roles
GRANT EXECUTE ON FUNCTION public.get_public_site_status() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.verify_public_site_passcode(TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_public_site_passcode(TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.check_public_poll_meta(UUID) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_public_poll(TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT[], TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_poll(UUID, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_public_vote(UUID, TEXT, TEXT, JSONB) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.delete_public_vote(UUID, TEXT, TEXT) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.update_public_poll(UUID, TEXT, TEXT, TEXT, TEXT, TIMESTAMPTZ, JSONB, TEXT[]) TO anon, authenticated, service_role;
