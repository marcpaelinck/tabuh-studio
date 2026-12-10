# TODO / design — score edit permissions, admin edit-all, and owner display

**Status:** Features 1 (admin edit-all) and 3 (owner display) are **implemented**. Feature 2
(owner-managed sharing) is the remaining work, deferred for future implementation.

## Background (why this is needed)

Updating a score hits `PATCH /scores/:uuid` (`backend/src/routes/scores.ts`). After the role gate
(`requireAuth`, `requireRole('editor')`) it runs an **ownership/permission** check:

```sql
SELECT 1 FROM scores s
  LEFT JOIN score_permissions sp
    ON sp.score_id = s.id AND sp.user_id = ? AND sp.can_edit = 1
  WHERE s.uuid = ? AND (s.owner_id = ? OR sp.user_id IS NOT NULL)
```

So a user may edit a score only if they are its **owner** *or* have a `score_permissions` row with
`can_edit = 1`. The `score_permissions` table exists but is **empty in every environment**, because the
app has **no UI to populate it** — so in practice only the owner can edit. Note also that `requireRole`
lets an admin through the *role* gate (`role === 'admin'` passes any `requireRole(...)`), but the
ownership SQL above does **not** special-case admins, so an admin cannot edit a score they don't own.
(Environment differences in behaviour come down to which user owns which score — i.e. `scores.owner_id`
vs the logged-in user's `id`.)

Three gaps to close:
1. **Admins** should be able to update **all** scores.
2. **Owners** need an interface to authorise other users to edit a score (populate `score_permissions`).
3. The **score owner** should be shown in the score details.

## Data model (already in place)

`backend/src/seed/MySQLDB-schema.sql`:

```sql
CREATE TABLE score_permissions (
  score_id INT NOT NULL,
  user_id  INT NOT NULL,
  can_edit TINYINT(1) NOT NULL DEFAULT 0,
  PRIMARY KEY (score_id, user_id),
  FOREIGN KEY (score_id) REFERENCES scores(id) ON DELETE CASCADE,
  FOREIGN KEY (user_id)  REFERENCES users(id)  ON DELETE CASCADE
);
```

No schema change needed. `ON DELETE CASCADE` means permissions are cleaned up automatically when a user
or score is deleted. (`can_edit` leaves room for a future `can_view`, but scores are currently viewable
by any authenticated user, so view-sharing is out of scope.)

## Authorization matrix (target)

| Action | Owner | `can_edit` grantee | Admin | Other authenticated |
|--------|:-----:|:------------------:|:-----:|:-------------------:|
| View score | ✓ | ✓ | ✓ | ✓ (current behaviour) |
| **Edit** (`PATCH`) | ✓ | ✓ | ✓ *(new)* | ✗ |
| **Manage permissions** | ✓ | ✗ | ✓ | ✗ |
| Delete (`DELETE`) | ✓ | ✗ | *decision — see open questions* | ✗ |

## Feature 1 — admins can edit all scores (backend only) ✅ DONE

In `PATCH /scores/:uuid`, short-circuit the ownership check for admins:

```ts
if (req.user!.role !== 'admin') {
    const [check] = await pool.query<RowDataPacket[]>(/* existing owner/permission query */)
    if (!check[0]) return res.status(403).json({ error: 'Not authorized to edit this score' })
}
```

Smallest, lowest-risk change; no new data. (Keep `requireRole('editor')` — admins already satisfy it.)

## Feature 2 — owner-managed edit permissions (sharing)

### Backend — new endpoints in `scores.ts` (mirror the groups router pattern)

All resolve `score_id` from the `:uuid`, and all **mutations require the requester to be the owner or an
admin**:

- `GET /scores/:uuid/permissions` → `[{ user_id, email, name, can_edit }]` — who can edit this score.
- `PUT /scores/:uuid/permissions/:userId` (body `{ can_edit: boolean }`) → upsert a grant
  (`INSERT … ON DUPLICATE KEY UPDATE can_edit = ?`).
- `DELETE /scores/:uuid/permissions/:userId` → revoke a grant.

Guard helper: `const canManage = req.user.role === 'admin' || score.owner_id === req.user.id`.

### Backend — finding users to share with (privacy-conscious)

Owners need to pick a user. The existing `/auth/users` endpoint is **admin-only** and returns roles, so
it is unsuitable for owners. Proposed: **share by email** — the owner types an exact email; the backend
resolves it to a user id (404 if unknown) and adds the grant. This avoids exposing a user directory.
(A later enhancement could add an authenticated `GET /users/lookup?q=` autocomplete returning only
`{ id, email, name }`, with suitable restrictions.)

### Frontend

- `apiService.ts`: add `apiGetScorePermissions(uuid)`, `apiSetScorePermission(uuid, userId, canEdit)`,
  `apiRemoveScorePermission(uuid, userId)` (and, if share-by-email, resolve on the server side).
- `ScoreDetailsDialog.tsx`: add a **"Can edit" / "Shared with"** section — a `TagGroup` of granted users
  (email, each removable), plus an email input to add one. Model it on the existing read-only groups
  `TagGroup` block already in that dialog.
- **Gate the controls**: show the management UI only when the current user (`useAuth().user`) is the
  owner (compare to the score's owner email/id) or an admin. Everyone else sees, at most, a read-only
  "Shared with" list or nothing.

## Feature 3 — show the owner in score details ✅ DONE

The score endpoints already return `owner_email` (both the list `GET /` and single
`GET /:uuid` join `users` and select `u.email AS owner_email`; `ScoreListItem.owner_email` exists in
`apiService.ts`). So the UI mainly needs to display it.

- Optional nicety: add `owner_name` (`CONCAT(first_name, ' ', last_name)`) to those selects for a
  friendlier label, with email as a fallback/tooltip.
- `ScoreDetailsDialog.tsx`: add an **"Owner: …"** read-only line near the title/composer fields.

## Files likely touched

- `backend/src/routes/scores.ts` — admin short-circuit in `PATCH`; new `…/permissions` routes; optional
  `owner_name` in the selects.
- `backend/src/middleware/auth.ts` — no change needed (`requireRole` already admits admins).
- `frontend/src/services/apiService.ts` — new permission API calls; `owner_name` on the score types.
- `frontend/src/components/ScoreDetailsDialog.tsx` — owner line + sharing section (gated by owner/admin).
- `frontend/src/context/AuthContext` / `useAuth` — read current user id/role for gating (already available).

## Edge cases & notes

- The **owner is implicitly an editor**; never needs (and shouldn't get) a `score_permissions` row.
  Don't let the owner grant/revoke themselves.
- Granting is idempotent via the composite PK (`ON DUPLICATE KEY UPDATE`).
- Permissions reference `score_id` (int); the API addresses scores by `uuid` — always resolve the id and
  404 if the score doesn't exist.
- Deleting a user or score cascades and cleans up grants automatically.

## Open questions (decide at implementation time)

1. **Delete authorization** — the stated requirement is *update* for admins. Should admins also be able
   to **delete** any score (`DELETE /scores/:uuid` is currently owner-only)? Recommend yes for
   consistency, but it's a separate decision.
2. **Ownership transfer** — not in scope; could be a later feature (admin or owner reassigns `owner_id`).
3. **Sharing UX** — exact-email add (recommended, privacy-friendly) vs. a user-autocomplete picker.
