# Profile synchronization

`users` is the source of truth for display name, username, avatar, bio,
daily goal and voice accent. Apply the SQL migration before serving the new routes.

- `GET /api/auth/profile`: authenticated account profile and profile version.
- `PATCH /api/auth/profile`: partial update; allowed fields are `displayName`,
  `username`, `avatarUrl`, `bio`, `dailyGoal`, `voiceAccent`. User ID and role
  cannot be changed through this route.
- `GET /api/auth/users/profiles?ids=...`: authenticated batch lookup of public
  profile fields only, up to 100 UUIDs. It does not return emails or credentials.

The client applies server responses only for the same login session. Profile
writes are serialized and older profile versions cannot replace newer cached
versions. Active sessions refresh on focus/visibility and at 30-second intervals.
Unsaved settings fields are preserved while a background refresh runs.

Avatars accept HTTPS URLs or validated JPEG/PNG/WebP data URLs (decoded limit
2 MB). Client file uploads accept up to 5 MB, resize to at most 320 pixels and
encode as JPEG before saving. Failed API calls do not become successful local
profile writes. Logout clears profile mirror keys used by older components.

Existing ambiguous browser-only avatars are not automatically uploaded for the
next account. Users should upload/select their desired avatar and save it once.
Old Snap authors are resolved against current user profiles when listing Snap
data. Existing friend records with database UUIDs refresh public profile fields;
this does not implement server-side friend relationships or chat persistence.

Run the regression tests with:

```sh
node --test server/tests/*.test.cjs client/tests/*.test.cjs
```

These tests use isolated mocks and do not replace browser or live API checks.
XP, missions, chat, friend relationships and mastery state still have local
storage paths; this change does not claim full cross-device synchronization for
all application data.
