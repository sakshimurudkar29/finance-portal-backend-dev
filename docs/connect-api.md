# Connect API

Base URL: `/api/communications`

All Connect endpoints require `Authorization: Bearer <access-token>`. The
token must resolve to an active user with an organization. The server applies
`requireAuth` and `requireOrganization` before the communication router.

## Response and errors

Successful responses return JSON resources directly unless noted otherwise.
Validation errors are returned by the application's standard error handler.

| Status | Meaning |
|---|---|
| `401` | Missing, expired, malformed, or invalid access token |
| `403` | No organization context, or authenticated user lacks the required administration permission |
| `404` | Resource is missing, belongs to another organization, or is private and the user is not a member |
| `422` | Invalid request shape, enum, length, or pagination value (depending on the configured validation error handler) |

Errors include the standard application error payload (`code`, `message`, and
optional `details`).

## Client-visible communication

Channels may use `audience: "INTERNAL"` (default) or
`audience: "CLIENT_SHARED"`. A shared channel must reference a client in the
same organization with `clientId`. This audience is separate from the
channel `visibility` field, which controls internal access (`PUBLIC` or
`PRIVATE`).

Messages may use `visibility: "INTERNAL"` (default) or
`visibility: "CLIENT_VISIBLE"`. Client-visible messages are accepted only in
`CLIENT_SHARED` channels. Clients can read shared channels and visible,
non-deleted messages through:

- `GET /portal/communications/channels`
- `GET /portal/communications/channels/:channelId/messages`

Internal users need `communication.access` or `messages.access` to access the
communication routes. Archived or read-only channels reject new messages.
Muted members cannot post, and `READ_ONLY` members cannot post until their
restriction expires or is removed. Deleted messages remain soft-deleted and
are excluded from client reads; the scheduled retention job permanently
purges their attachments and replaces their content after the configured
retention period.

## ZII

- `POST /api/zii/sessions/:sessionId/summary` summarizes an authenticated
  user's organization-scoped chat session.
- `POST /api/zii/actions` executes an organization-scoped structured action.

Structured actions are permission-gated by action (`tasks.create`,
`deals.update`/`crm.update`, `meetings.access`, `projects.create`,
`documents.update`, and `communication.access`/`messages.access`). Entity
lookups include the authenticated organization and audit events are written
for successful actions.

## Channels

### `POST /channels`

Creates a channel. The creator is added as `OWNER`. `name` is trimmed and must
be 1-100 characters. `description` is optional and limited to 500 characters.
`visibility` is `PUBLIC` or `PRIVATE`, defaulting to `PUBLIC`.

```json
{
  "name": "Product",
  "description": "Product discussions",
  "visibility": "PRIVATE"
}
```

Returns the channel, creator, and members. Slugs are generated per
organization and suffixed when necessary.

### `GET /channels?includeArchived=true`

Lists organization channels. By default, archived channels are excluded.
Public channels are visible to all organization users; private channels are
returned only when the current user is a member. `includeArchived` is optional
and defaults to `false`.

### `GET /channels/:id`

Returns a channel the current user can access. Private-channel existence is not
revealed to non-members.

### `PATCH /channels/:id`

Updates `name`, `description`, and/or `visibility`. Requires channel `OWNER`
or `ADMIN`.

### `DELETE /channels/:id`

Archives the channel by setting `archivedAt`; it does not delete messages.
Requires channel `OWNER` or `ADMIN`.

### `POST /channels/:id/members`

Adds an organization user to a channel. Requires channel `OWNER` or `ADMIN`.

```json
{ "userId": "user-id", "role": "MEMBER" }
```

`role` is `OWNER`, `ADMIN`, or `MEMBER`; it defaults to `MEMBER`.

### `GET /channels/:id/members`

Returns channel members. The caller must have channel access.

### `PATCH /channels/:id/members/:userId`

Changes a member's role. Requires channel `OWNER` or `ADMIN`.

```json
{ "role": "ADMIN" }
```

The last channel `OWNER` cannot be demoted.

### `DELETE /channels/:id/members/:userId`

Allows a user to remove themselves. Removing another user requires channel
`OWNER` or `ADMIN`. The last channel `OWNER` cannot be removed.

## Conversations

### `POST /conversations/direct/:userId`

Creates or returns the direct conversation between the current user and
`:userId`. Both users must be active members of the same organization. The
conversation is uniquely identified by the sorted user IDs (`directKey`).

### `POST /conversations/group`

Creates a group conversation. `memberIds` must contain at least two distinct
active users from the same organization and must not include the creator.
The creator becomes `OWNER`.

```json
{
  "name": "Launch team",
  "memberIds": ["user-b", "user-c"]
}
```

### `GET /conversations`

Lists conversations where the current user is a member, ordered by most
recently updated.

### `GET /conversations/:id`

Returns a conversation, its members, and its most recent non-deleted message.
Requires conversation membership.

### `POST /conversations/:id/members`

Adds an active organization user to a group conversation. Requires conversation
`OWNER` or `ADMIN`. Direct conversations cannot be changed.

```json
{ "userId": "user-id" }
```

### `GET /conversations/:id/members`

Returns conversation members. Requires conversation membership.

### `PATCH /conversations/:id/members/:userId`

Changes a group member's role. Requires conversation `OWNER` or `ADMIN`.

```json
{ "role": "ADMIN" }
```

The last conversation `OWNER` cannot be demoted. Direct conversations cannot
be changed.

### `DELETE /conversations/:id/members/:userId`

Users may remove themselves. Removing another member requires conversation
`OWNER` or `ADMIN`. The last `OWNER` cannot be removed. Direct conversations
cannot have members removed.

## Messages

### `POST /messages`

Creates a message in exactly one target: `channelId` or `conversationId`.
Channel messages require channel access and a non-archived channel.
Conversation messages require conversation membership.

```json
{
  "channelId": "channel-id",
  "content": "Hello",
  "type": "TEXT",
  "attachments": ["file-id"]
}
```

`type` is `TEXT` or `SYSTEM` and defaults to `TEXT`. Attachments are file IDs
from the same organization.

### `GET /messages`

Lists messages for exactly one target:

```text
GET /messages?channelId=channel-id&limit=50
GET /messages?conversationId=conversation-id&limit=50&cursor=message-id
```

`limit` defaults to 50 and must be between 1 and 100. Results are ordered
oldest-to-newest within the returned page. `nextCursor` is the ID to use for
the next page, or `null` when there are no more results.

```json
{
  "data": [],
  "nextCursor": "message-id-or-null"
}
```

An empty page returns `{ "data": [], "nextCursor": null }`.

### `PATCH /messages/:messageId`

Edits a message. Only the sender may edit. Deleted messages cannot be edited.

```json
{ "content": "Updated text" }
```

### `DELETE /messages/:messageId`

Soft-deletes a message by setting `deletedAt`. The sender may delete; for
channel messages, channel `OWNER`/`ADMIN` may also delete. Deleted messages
are omitted from message lists.

## Threads

### `POST /messages/:messageId/replies`

Requires access to the parent message. Body:
`{ "content": "Reply", "attachments": [], "mentions": { "userIds": [], "types": [] } }`.
The parent must be a non-deleted top-level message in the same resource.
Returns `201` with the created message. Replies to replies are rejected.

### `GET /messages/:messageId/replies?limit=50&cursor=message-id`

Requires access to the top-level parent. Returns
`{ "data": [...], "nextCursor": "message-id-or-null" }`, ordered
oldest-to-newest. `nextCursor` is `null` when fewer than `limit` rows are
returned.

## Reactions

### `POST /messages/:messageId/reactions`

Requires message access. Body: `{ "emoji": "👍" }`. Returns `200` with
`{ "messageId", "emoji", "userId", "action": "added" }`. Duplicate reactions
are idempotent.

### `DELETE /messages/:messageId/reactions/:emoji`

Requires message access. Returns `200` with
`{ "messageId", "emoji", "userId", "action": "removed" }`.

## Mentions

Message creation, replies, and edits accept:
`{ "userIds": ["user-id"], "types": ["CHANNEL", "HERE"] }`.
Mentioned users must belong to the organization and have access to the target;
private-channel mentions require channel membership. `CHANNEL` and `HERE` are
channel-only and are stored with `userId: null`.

## Read state and unread counts

### `POST /channels/:id/read`

Requires channel access. Body: `{ "lastReadMessageId": "message-id" }`.
Returns `200` with the upserted read state. The cursor never moves backwards.

### `POST /conversations/:id/read`

Requires conversation membership. The body and response match the channel
read endpoint.

### `GET /unread`

Returns `{ "channels": [{ "channelId", "unreadCount" }], "conversations":
[{ "conversationId", "unreadCount" }] }` for accessible, non-archived
resources. Deleted messages and the caller's own messages are excluded.

## Pins

### `POST /messages/:messageId/pin`

Requires channel `OWNER`/`ADMIN` permission for channel messages, or
conversation membership for conversation messages. Returns `200` with the
pinned-message resource and is idempotent.

### `DELETE /messages/:messageId/pin`

Uses the same authorization and returns
`{ "messageId": "message-id", "action": "unpinned" }`.

### `GET /channels/:id/pins` and `GET /conversations/:id/pins`

Require channel access or conversation membership respectively. Return a JSON
array of visible, non-deleted pinned messages, newest first.

## Saved messages

### `POST /messages/:messageId/save`

Requires current message access. Returns `200` with the saved-message resource;
duplicate saves are idempotent.

### `DELETE /messages/:messageId/save`

Requires current message access. Returns
`{ "messageId": "message-id", "action": "unsaved" }`.

### `GET /saved?limit=50&cursor=saved-message-id`

Returns `{ "data": [...], "nextCursor": "saved-id-or-null" }`, newest first.
Deleted or no-longer-accessible messages are filtered out, and `nextCursor` is
`null` when fewer than `limit` rows are returned.

## Search

### `GET /search?q=term&channelId=channel-id&conversationId=conversation-id&limit=50&cursor=message-id`

`q` is required, trimmed, and 2-100 characters. `channelId` and
`conversationId` are mutually exclusive. Search covers accessible public
non-archived channels, private channels where the caller is a member, and
member conversations; deleted messages are excluded. `%` and `_` are literal.
Returns `{ "data": [...], "nextCursor": "message-id-or-null" }`, newest first.

## Business links

### `POST /messages/:messageId/links`

Requires message access and writable access for channel messages. Body:
`{ "targetType": "TASK", "targetId": "target-id" }`.
Supported targets are `TASK`, `LEAD`, `DEAL`, `CONTACT`, `COMPANY`, `MEETING`,
`PROJECT`, and `DOCUMENT`. Returns `201`; duplicate links are idempotent and a
message may have at most 20 links.

### `GET /messages/:messageId/links`

Requires message access. Returns an array containing only visible target
summaries (`id`, `title`); deleted or inaccessible targets are omitted.

### `DELETE /messages/:messageId/links/:linkId`

Requires message access. The creator may delete a link; channel `OWNER`/`ADMIN`
users may also delete channel links. Returns `{ "id", "deleted": true }`.

### `GET /links?targetType=TASK&targetId=target-id&limit=50&cursor=link-id`

Both target filters are required. Returns
`{ "data": [...], "nextCursor": "link-id-or-null" }`, newest first, filtering
messages and targets the caller can no longer access.

## Task 2 error contract

All endpoints above require the bearer token and organization context:

| Status | Conditions |
|---|---|
| `401` | Missing, expired, malformed, or invalid authentication |
| `403` | Missing required membership, channel administration, or writable access |
| `404` | Missing, deleted, cross-organization, private, or no-longer-accessible resource |
| `409` | Uniqueness conflict or the message-link limit is exceeded |
| `422` | Invalid body, path, enum, query, cursor, or pagination value |

## Legacy Connect message compatibility

These routes use the new Connect `Message` model and preserve the old
TeamMessage routes at `/messages/:messageId`.

### `PUT /messages/update`

Mounted on the legacy `/messages` router. Requires an access token and accepts:

```json
{
  "messageId": "connect-message-id",
  "content": "Updated text"
}
```

Delegates to the same Connect edit authorization as
`PATCH /api/communications/messages/:messageId`.

### `DELETE /messages/delete/:id`

Mounted on the legacy `/messages` router. Delegates to Connect soft deletion
for the message identified by `:id`.

The existing TeamMessage compatibility routes remain unchanged:

- `PUT /messages/:messageId`
- `DELETE /messages/:messageId`

## Authorization summary

- Organization isolation applies to every channel, conversation, member, file,
  and message query.
- Private channels and conversations return `404` when the caller is not a
  member.
- Channel and group member management requires `OWNER` or `ADMIN`.
- Self-removal is allowed for group/channel members.
- The last `OWNER` cannot be removed or demoted.
- Direct conversations always contain their two original members and cannot
  have members added, removed, or role-managed.
- Message edits are sender-only.
- Message deletion is sender-only except channel `OWNER`/`ADMIN` users may
  delete channel messages.

## Socket.IO notes

Socket.IO clients should use the returned channel, conversation, message,
member, and `nextCursor` IDs as stable identifiers. The backfill preserves
legacy TeamMessage IDs when creating Connect messages, so existing client
links and event references remain addressable.
