# Minilec Chatbot — `@aw-utils/ticketing-engine` Integration Implementation Plan

**Target Repo:** `minilec-chatbot-backend`  
**Ticketing Target:** `ticketing-backend` / `@aw-utils/ticketing-engine`  
**Goal:** Replace external **Jira** with our own ticketing system for selected tenants (`provider = 'AW_TICKETING'`) with **zero changes to `ticketing-engine`** and **minimal changes to `minilec-chatbot-backend`**.

---

## 1. Architecture & Mapping
- **`minilec-chatbot-backend` already defines `ITicketingService`** (`src/types/ticketing.ts`), implemented by `jiraTicketingService.ts`.
- We add one new provider, **`AwTicketingService`**, implementing `ITicketingService` and calling `ticketing-backend` REST APIs (`POST /api/v1/tasks`, `POST /api/v1/tickets/:id/transition`, `POST /api/v1/tickets/:id/comments`, `GET /api/v1/tasks/:id`).
- **No Task Templates Required:** Uses ad-hoc tasks (`title` + `metadata`, no `templateCode`).
- **Field Mapping:**
  - `type` (`ENQUIRY | PURCHASE | SUPPORT | MESSAGE_LOGS`) & `priority` (`LOW | MEDIUM | HIGH`) → stored in `ticket.metadata`.
  - `status`: `NEW` / `INTERACTIONS` → `new`, `IN_PROGRESS` → `in_progress`, `UNRESOLVED` → `on_hold`, `RESOLVED` / `ABANDONED` → `completed`.

---

## 2. Step-by-Step Implementation Plan
1. **Env & Config (`src/config/`):** Add `TICKETING_API_BASE_URL` and `TICKETING_SERVICE_TOKEN` (or tenant JWT signing config) to `.env` and config loader.
2. **Create `AwTicketingService` (`src/services/ticketing/awTicketingService.ts`):**
   - Implement `createTicket(dto)` → `POST /api/v1/tasks` (`subjectType: 'minilec_ticket'`, `subjectId: dto.referenceId`, `title: dto.summary`, `metadata`).
   - Implement `logInteraction(dto)` / `updateTicket(id, dto)` → `PATCH /api/v1/tickets/:id` + `POST /api/v1/tickets/:id/comments` + `transition` for status updates.
   - Implement `getTicketDetails(id)` → `GET /api/v1/tasks/:id` mapping response back to `TicketDetails`.
3. **Register Provider (`tenantTicketingConfigService.ts`):** Route `provider === 'AW_TICKETING'` to `AwTicketingService` (keeping `'JIRA'` intact).
4. **Media Attachment Sync:** Pass `ticketing_support_media.storage_url` links inside `metadata.mediaUrls` (and/or comment) on ticket creation.
5. **Testing & Verification:**
   - Unit tests (Jest) for `AwTicketingService` status/type mapping and error handling.
   - Integration test against local `ticketing-backend` (`http://localhost:8000`) simulating WhatsApp escalation → `task` + `ticket` creation → status transition → comment sync.
