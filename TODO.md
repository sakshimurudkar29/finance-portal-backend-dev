# TODO: High-Priority Tasks

## Task 1: Modify `POST /whatsapp/webhook` (Automatic Lead Creation)
- [x] 1. Add atomic transaction for lead+conversation
- [x] 2. Populate all available lead fields from webhook payload
- [x] 3. Add better idempotency guard (unique constraint pattern)
- [x] 4. Add structured logging (use logger instead of console.error)
- [x] 5. Improve AI extraction error handling

## Task 2: Modify `POST /leads/:id/assignment-recommendation`
- [x] 1. Guard against already assigned/closed leads
- [x] 2. Store recommendation metadata on lead
- [x] 3. Support auto-assignment query param (`?autoAssign=true`)
- [x] 4. Return richer response (recommendedAt, confidence, reason)
- [x] 5. Add extensibility hook (strategy field)

