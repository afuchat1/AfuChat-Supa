---
name: AfuChat Android startup safety
description: Durable constraints for cached identity, startup reporting, and Android list behavior.
---

A cached AfuChat identity may support cached/offline UI, but it is not a Supabase session; server or sensitive operations must require a matching live session.

Treat transport failures, timeouts, cancellations, and transient server responses as recoverable app state. They must not replace the current feature with fatal crash UI. Keep validation, authentication, authorization, and business errors on their existing handling paths.

Keep one global crash reporter. Persist startup failures locally, defer network uploads until the app is operational, sanitize error content, and include startup phase and storage-backend diagnostics. Production crash screens must show the sanitized exception, cause chain, JavaScript stack, and React component stack, with copy/share controls; never include tokens, passwords, or private message content.

Do not mutate FlatList or SectionList defaults globally. Disable clipping only on identified long or dynamic screens that need it.

**Why:** The user requires offline UI without treating cached identity as authorization, privacy-safe startup diagnostics that reveal the actual crash cause, scoped Android list safeguards, and a focused app experience when requests fail. Global defaults affect unrelated screens. A physical Android trace is still needed to confirm any device-specific crash cause.

**How to apply:** Gate remote calls on a current authenticated session while retaining permitted local data. Treat only transport and transient request failures as recoverable; keep other errors visible to their feature flows. Keep reporter failures non-fatal, sanitize before display/storage/upload, and show the stack and component path in crash fallbacks. Verify list-specific settings on Android before widening them.
