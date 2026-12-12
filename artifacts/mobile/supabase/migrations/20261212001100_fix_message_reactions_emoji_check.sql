-- Reactions could never be stored: the CHECK constraint validated `reaction`
-- with a JavaScript-style `\p{Emoji}` class, which PostgreSQL's regex engine
-- rejects at evaluation time (SQLSTATE 2201B "invalid escape \ sequence").
-- The table was empty when the constraint was added, so nothing surfaced until
-- the first real reaction — and then every insert failed.
--
-- The replacement keeps the intent (one short emoji, not free text) using
-- syntax PostgreSQL supports: a bounded length plus at least one non-ASCII
-- character. Multi-codepoint emoji (❤️, 👨‍👩‍👧‍👦, skin tones) are sequences of
-- several characters, so the old `char_length(reaction) = 1` was too strict
-- as well.

ALTER TABLE public.message_reactions
  DROP CONSTRAINT IF EXISTS message_reactions_reaction_check;

ALTER TABLE public.message_reactions
  ADD CONSTRAINT message_reactions_reaction_check
  CHECK (char_length(reaction) BETWEEN 1 AND 16 AND reaction !~ '^[[:ascii:]]+$');

-- Tapping the same emoji again removes it, but message_reactions only had
-- INSERT and SELECT policies, so the delete was denied and the emoji snapped
-- back. Let people remove their own reactions.
DROP POLICY IF EXISTS "Users can remove their own reactions" ON public.message_reactions;

CREATE POLICY "Users can remove their own reactions"
  ON public.message_reactions
  FOR DELETE
  TO authenticated
  USING (user_id = ( SELECT auth.uid() AS uid));
