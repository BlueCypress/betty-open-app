---
"@meetbetty/server": patch
"@meetbetty/core": patch
"@meetbetty/ng-client": patch
---

Fix TypeGraphQL `UpdatebettyclientSettingInput` / `UpdatebettyclientConversationThreadInput` emitting own `OldValues___: undefined` properties (`useDefineForClassFields: false` in `@meetbetty/server`), and tighten the minimum MemberJunction version floor to `>=6.3.0-edge.3` (when `__mj.EntityIndex` was introduced).
