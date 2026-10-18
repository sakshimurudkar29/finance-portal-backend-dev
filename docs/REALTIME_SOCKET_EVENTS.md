# Real-Time Socket.IO Communication Architecture & Event Contracts

## 1. Overview & Architectural Principles

Zyoris backend consolidates all production real-time communication around an authenticated, tenant-isolated Socket.IO server.

- **Source of Truth**: PostgreSQL (via Prisma ORM) is the strict source of truth for all business and conversation data.
- **Delivery Mechanism**: Socket.IO handles transient connections, client multiplexing, authorized rooms, and event broadcasting.
- **Persistence First**: Every state-changing operation (`message:send`, `message:update`, `message:delete`) is persisted to PostgreSQL and validated *before* broadcasting any real-time event.
- **Strict Tenant Isolation**: Every socket connection and resource access requires authentication via JWT and server-side verification against the user's organization in PostgreSQL. Users in Organization A can never join, send, receive, or mutate data in Organization B.
- **Frontend Integration**: Production communication uses the authenticated Socket.IO backend directly, eliminating dependencies on in-memory mock sockets in production.

---

## 2. Authentication & Handshake Flow

### Connection URL & Transports
- **Transport**: `websocket`, `polling` (WebSocket preferred)
- **Path**: Default `/socket.io/`

### Handshake Credentials
Clients must supply a valid JWT access token using one of the following methods:
1. `auth.token`: `{ auth: { token: "<jwt_access_token>" } }` (Recommended)
2. `headers.authorization`: `Bearer <jwt_access_token>`
3. `query.token`: `?token=<jwt_access_token>`

### Server-side Validation
1. Verifies token validity and expiration using JWT secret.
2. Verifies token type is `access`.
3. Queries PostgreSQL `User` record to ensure:
   - User exists
   - `isActive === true`
   - `isSuspended === false`
   - User is linked to an active `organizationId`
4. Attaches verified `userId`, `organizationId`, and `role` to `socket.data`.
5. Automatically joins:
   - User room: `user:<userId>`
   - Organization room: `org:<organizationId>`

If authentication fails, the connection is rejected with an error message:
- `"Authentication required"` (missing token)
- `"Your session has expired. Please log in again."` (expired token)
- `"Invalid or malformed token."` (invalid signature or structure)
- `"Account is inactive or suspended. Please contact support."` (deactivated user)

---

## 3. Room Naming & Tenant Isolation Topology

Rooms are strictly partitioned by tenant:

| Room Type | Room Identifier Pattern | Description |
|-----------|-------------------------|-------------|
| **User Room** | `user:<userId>` | Scoped to individual user for direct notifications & messages |
| **Organization Room** | `org:<organizationId>` | Scoped to entire tenant organization |
| **Channel Room** | `org:<organizationId>:channel:<channelName>` | Scoped to specific channel within the tenant (e.g. `org:org_123:channel:general`) |
| **Direct Conversation Room** | `org:<organizationId>:conversation:<userA>:<userB>` | Scoped to 1-on-1 direct conversation (user IDs sorted alphabetically) |
| **Entity Conversation Room** | `org:<organizationId>:conversation:<conversationId>` | Scoped to external/WhatsApp conversation record within the tenant |

Clients cannot join arbitrary rooms by specifying raw room IDs. Room membership is strictly granted only via verified domain events (`channel:join`, `conversation:join`).

---

## 4. Socket.IO Event Contracts

### 4.1 `message:send`
- **Direction**: Client -> Server
- **Description**: Send a message to a direct user or a team channel.

#### Request Payload
```typescript
interface MessageSendPayload {
  receiverId?: string;      // ID of recipient user (for direct 1-on-1 messages)
  channel?: string;         // Channel name/ID (for channel messages)
  content: string;          // Message text (1 - 2000 chars, trimmed)
  clientMessageId?: string; // Optional client-generated correlation ID
}
```
*Note: Exactly one of `receiverId` or `channel` must be provided.*

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Message sent successfully",
  data: MessageNewPayload
}
```

#### Server Action
1. Validates recipient belongs to caller's organization.
2. Persists message in `TeamMessage` table with status and metadata.
3. Broadcasts `message:new` to authorized recipients.

---

### 4.2 `message:new`
- **Direction**: Server -> Authorized Clients
- **Description**: Emitted to authorized channel members or direct message participants after successful DB persistence.

#### Broadcast Payload
```typescript
interface MessageNewPayload {
  id: string;
  organizationId: string;
  senderId: string;
  receiverId?: string | null;
  channel?: string | null;
  content: string;
  type: "DIRECT" | "CHANNEL";
  createdAt: string | Date;
  clientMessageId?: string;
  sender?: {
    id: string;
    name: string;
    email: string;
    avatarUrl?: string | null;
  };
  receiver?: {
    id: string;
    name: string;
    email: string;
    avatarUrl?: string | null;
  } | null;
}
```

---

### 4.3 `message:update`
- **Direction**: Client -> Server
- **Description**: Update an existing message's content.

#### Request Payload
```typescript
interface MessageUpdatePayload {
  messageId: string; // ID of message to update
  content: string;   // New message content (1 - 2000 chars)
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Message updated successfully",
  data: MessageUpdateBroadcastPayload
}
```

#### Broadcast Event: `message:update`
Emitted to authorized recipients in the channel or direct conversation:
```typescript
interface MessageUpdateBroadcastPayload {
  id: string;
  organizationId: string;
  senderId: string;
  receiverId?: string | null;
  channel?: string | null;
  content: string;
  type: "DIRECT" | "CHANNEL";
  createdAt: string | Date;
  updatedAt: string | Date;
  sender?: { ... };
  receiver?: { ... } | null;
}
```

---

### 4.4 `message:delete`
- **Direction**: Client -> Server
- **Description**: Delete an existing message.

#### Request Payload
```typescript
interface MessageDeletePayload {
  messageId: string; // ID of message to delete
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Message deleted successfully",
  data: MessageDeleteEventPayload
}
```

#### Broadcast Event: `message:delete`
Emitted to authorized recipients:
```typescript
interface MessageDeleteEventPayload {
  messageId: string;
  organizationId: string;
  channel?: string | null;
  receiverId?: string | null;
  senderId: string;
  deletedAt: string | Date;
}
```

---

### 4.5 `channel:join`
- **Direction**: Client -> Server
- **Description**: Join an authorized team channel room within the organization.

#### Request Payload
```typescript
interface ChannelJoinPayload {
  channel: string; // Channel name/identifier (e.g. "general", "sales")
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Joined channel general",
  data: {
    channel: "general",
    room: "org:org_123:channel:general"
  }
}
```

---

### 4.6 `channel:leave`
- **Direction**: Client -> Server
- **Description**: Safely leave a channel room.

#### Request Payload
```typescript
interface ChannelLeavePayload {
  channel: string;
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Left channel general",
  data: {
    channel: "general"
  }
}
```

---

### 4.7 `channel:updated`
- **Direction**: Server -> Authorized Channel Members
- **Description**: Broadcast when channel settings, name, topic, or metadata are updated.

#### Broadcast Payload
```typescript
interface ChannelUpdatedPayload {
  channel: string;
  organizationId: string;
  action: "renamed" | "archived" | "topic_changed" | "metadata_updated";
  metadata?: Record<string, any>;
  updatedAt: string | Date;
}
```

---

### 4.8 `conversation:join`
- **Direction**: Client -> Server
- **Description**: Join a direct user conversation or WhatsApp conversation room.

#### Request Payload
```typescript
interface ConversationJoinPayload {
  conversationId: string; // Peer user ID, composite pair ("userA:userB"), or WhatsApp conversation ID
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Joined conversation",
  data: {
    conversationId: "user_456",
    room: "org:org_123:conversation:user_123:user_456"
  }
}
```

---

### 4.9 `conversation:leave`
- **Direction**: Client -> Server
- **Description**: Leave an active conversation room.

#### Request Payload
```typescript
interface ConversationLeavePayload {
  conversationId: string;
}
```

---

### 4.10 `conversation:updated`
- **Direction**: Server -> Authorized Conversation Members
- **Description**: Broadcast when conversation status, assignment, labels, or read status change.

#### Broadcast Payload
```typescript
interface ConversationUpdatedPayload {
  conversationId: string;
  organizationId: string;
  action: "status_changed" | "assigned" | "labels_updated" | "pinned" | "archived" | "read";
  metadata?: Record<string, any>;
  updatedAt: string | Date;
}
```

---

### 4.11 `reaction:add`
- **Direction**: Client -> Server
- **Description**: Add an emoji reaction to a message.

#### Request Payload
```typescript
interface ReactionAddPayload {
  messageId: string; // Target message ID
  emoji: string;     // Emoji string (e.g. "👍", "❤️", "🔥")
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Reaction added",
  data: ReactionBroadcastPayload
}
```

#### Broadcast Event: `reaction:add`
Emitted to authorized recipients in the channel or conversation:
```typescript
interface ReactionBroadcastPayload {
  messageId: string;
  userId: string;
  organizationId: string;
  emoji: string;
  action: "added";
  channel?: string | null;
  receiverId?: string | null;
  senderId?: string;
  createdAt: string | Date;
}
```

---

### 4.12 `reaction:remove`
- **Direction**: Client -> Server
- **Description**: Remove an emoji reaction from a message.

#### Request Payload
```typescript
interface ReactionRemovePayload {
  messageId: string; // Target message ID
  emoji: string;     // Emoji string to remove
}
```

#### Acknowledgment Response (Callback)
```typescript
{
  success: true,
  message: "Reaction removed",
  data: ReactionBroadcastPayload
}
```

#### Broadcast Event: `reaction:remove`
Emitted to authorized recipients in the channel or conversation:
```typescript
interface ReactionBroadcastPayload {
  messageId: string;
  userId: string;
  organizationId: string;
  emoji: string;
  action: "removed";
  channel?: string | null;
  receiverId?: string | null;
  senderId?: string;
}
```

---

### 4.13 `error`
- **Direction**: Server -> Client
- **Description**: Standardized error event emitted whenever an event operation fails.

#### Error Payload
```typescript
interface SocketErrorPayload {
  success: false;
  error: string;    // Standard ErrorCode (e.g. UNAUTHORIZED, FORBIDDEN, VALIDATION_ERROR, NOT_FOUND)
  message: string;  // Sanitized human-readable error description
}
```

---

## 5. Client Integration Guide (Frontend)

```typescript
import { io, Socket } from "socket.io-client";

const socket: Socket = io("https://api.zyoris.com", {
  auth: {
    token: userAccessToken,
  },
  transports: ["websocket", "polling"],
});

// Handling connection
socket.on("connect", () => {
  console.log("Connected to Zyoris real-time server");
  
  // Join general channel
  socket.emit("channel:join", { channel: "general" }, (response) => {
    if (response.success) {
      console.log("Joined channel:", response.data);
    }
  });
});

// Listening for incoming messages
socket.on("message:new", (message) => {
  console.log("New message received:", message);
});

// Listening for updates & deletions
socket.on("message:update", (updated) => {
  console.log("Message updated:", updated);
});

socket.on("message:delete", (deleted) => {
  console.log("Message deleted:", deleted.messageId);
});

// Sending a message
function sendChannelMessage(channel: string, content: string) {
  socket.emit(
    "message:send",
    { channel, content },
    (ack) => {
      if (!ack.success) {
        console.error("Failed to send message:", ack.error, ack.message);
      } else {
        console.log("Message persisted:", ack.data);
      }
    }
  );
}
```
