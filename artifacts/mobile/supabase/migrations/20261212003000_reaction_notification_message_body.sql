-- Reaction notifications must show the message that was reacted to.
--
-- Before this, the notification title was "<name> reacted to your message" and
-- the body was the placeholder "Open the conversation to see the reaction.",
-- which told the recipient nothing. The push title now says who loved the
-- message and with which emoji, and the body is the reacted message itself.

CREATE OR REPLACE FUNCTION public.notify_message_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recipient uuid;
  v_chat_id uuid;
  v_content text;
  v_attachment_type text;
  v_name text;
  v_body text;
BEGIN
  SELECT sender_id, chat_id, encrypted_content, attachment_type
    INTO v_recipient, v_chat_id, v_content, v_attachment_type
  FROM public.messages
  WHERE id = NEW.message_id;

  IF v_recipient IS NULL OR v_recipient = NEW.user_id THEN
    RETURN NEW;
  END IF;

  v_name := public.notification_actor_name(NEW.user_id);

  -- The real body of the reacted message, flattened to one readable line.
  v_body := btrim(regexp_replace(COALESCE(v_content, ''), '\s+', ' ', 'g'));
  v_body := btrim(regexp_replace(v_body, '\*\*|__|~~|`', '', 'g'));
  IF v_body = '' THEN
    v_body := CASE COALESCE(v_attachment_type, '')
      WHEN 'image' THEN 'Photo'
      WHEN 'image_group' THEN 'Photo'
      WHEN 'video' THEN 'Video'
      WHEN 'gif' THEN 'GIF'
      WHEN 'audio' THEN 'Voice message'
      WHEN 'file' THEN 'File'
      WHEN 'story_reply' THEN 'Story reply'
      WHEN 'music' THEN 'Song'
      WHEN 'sticker' THEN 'Sticker'
      ELSE 'Message'
    END;
  END IF;

  PERFORM public.create_in_app_notification(
    v_recipient,
    'reaction',
    COALESCE(v_name, 'Someone') || ' love ' || NEW.reaction || ' your message',
    LEFT(v_body, 180),
    'Open chat',
    '/chat/[id]',
    v_chat_id::text,
    jsonb_build_object(
      'message_id', NEW.message_id,
      'chat_id', v_chat_id,
      'reaction', NEW.reaction,
      'actor_id', NEW.user_id
    )
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- A missing optional notification/chat integration must not block reactions.
  RAISE WARNING 'Could not create message-reaction notification: %', SQLERRM;
  RETURN NEW;
END;
$$;
