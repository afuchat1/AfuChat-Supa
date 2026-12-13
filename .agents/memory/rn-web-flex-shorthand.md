---
name: react-native-web flex shorthand
description: Why `flex: 1` on a container silently defeats later flexGrow/flexBasis overrides on web.
---

On react-native-web a style that sets the `flex` shorthand (`flex: 1`, `flex: 0`)
emits `flex: <grow> <shrink> <basis>` and wins over `flexGrow` / `flexShrink` /
`flexBasis` set in a later style object of the same array. The computed style
then shows the shorthand's values, not the override.

**Why:** Auth screens style a shared container with `flex: 1` and then swap it for
a content-sized card on desktop (`flexGrow: 0, flexShrink: 0, flexBasis: "auto"`).
The card stayed full-height, so its background ended above its content.

**How to apply:** When a desktop-only override must resize a container that the
mobile style pins with `flex`, write the mobile style as `flexGrow: 1` instead of
`flex: 1` so the override is a same-property change. Never size a card with
`flex: 0` — its `0%` basis collapses the box to min-content while the content
overflows; use `flexGrow: 0, flexShrink: 0, flexBasis: "auto"`.
