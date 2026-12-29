# Ticketing Module Application — Frontend Architecture (Next.js PWA)

**Document Title:** Ticketing Module Application — Frontend Architecture & Engineering Standards  
**Companion Specifications:** `ticketing_architecture.md` (Backend & DB), `ticketing_requirements.md` (Domain & Business Rules)  
**Version:** 1.0  
**Date:** 22 December 2026  

Rules in this document are **mandatory** unless marked "recommended". Any rule change must be recorded (ID, date, reason) in the project's `DECISIONS.md` before implementation.

---

## Contents

1. [Stack](#1-stack)
2. [Folder Structure](#2-folder-structure)
3. [Layers and Data Flow](#3-layers-and-data-flow)
4. [How to Build a New Screen (Order of Work)](#4-how-to-build-a-new-screen-order-of-work)
5. [Roles, Route Trees and Permissions](#5-roles-route-trees-and-permissions)
6. [App Shell and Responsive Layout](#6-app-shell-and-responsive-layout)
7. [Lists: Tables on Desktop, Cards on Mobile](#7-lists-tables-on-desktop-cards-on-mobile)
8. [Forms, Modals and Detail Pages](#8-forms-modals-and-detail-pages)
9. [Loading, Errors and Feedback](#9-loading-errors-and-feedback)
10. [Dashboards & Ticketing Views](#10-dashboards--ticketing-views)
11. [Theme: Colours, Fonts and CSS Structure](#11-theme-colours-fonts-and-css-structure)
12. [Authentication and Session](#12-authentication-and-session)
13. [PWA](#13-pwa)
14. [Dates, Numbers and Text Formatting](#14-dates-numbers-and-text-formatting)
15. [Security Rules for the UI](#15-security-rules-for-the-ui)
16. [Coding Standards](#16-coding-standards)
17. [Definition of Done for a Screen](#17-definition-of-done-for-a-screen)

---

## 1. Stack

| Concern | Choice | Notes |
| :--- | :--- | :--- |
| **Framework** | Next.js 14+ App Router, React 18, TypeScript `strict` | No `src/` folder; `@/*` maps to repo root |
| **Server State** | TanStack Query 5 | Every API read is `useQuery`; every write is `useMutation` |
| **Styling** | Tailwind 3 + `styles/tokens.css` + modular CSS | Colours come **only** from CSS tokens |
| **Icons** | `lucide-react` | Single icon set across the application |
| **PWA** | `app/manifest.ts` + hand-written `public/sw.js` | No third-party PWA wrapper |
| **Testing** | Jest + React Testing Library | Unit & scenario-based component tests (`lib/`, tree builder, guards, modals) |
| **Lint / Format** | ESLint (`next/core-web-vitals`, `@typescript-eslint`, `prettier`) + Prettier | See Section 16 |

**Dependency Governance:** Runtime dependencies are strictly limited to `next`, `react`, `react-dom`, `@tanstack/react-query`, and `lucide-react`. Adding any UI kit, form library, or state library requires lead approval and an entry in `DECISIONS.md`.

**Standard Scripts:**
```bash
npm run dev            # dev server on PORT from .env.local
npm run typecheck      # tsc --noEmit
npm run lint
npm run format:check   # npm run format to fix
npm run build          # never run while `npm run dev` is active
npm run clean:next     # removes .next
```

**Environment (`.env.example` — only `NEXT_PUBLIC_*` reaches the browser):**
```bash
PORT=3000
NEXT_PUBLIC_APP_NAME=Ticketing Portal
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_API_BASE_URL=http://localhost:4000/api/v1   # REQUIRED, includes /api/v1
NEXT_PUBLIC_BASE_PATH=                                  # optional sub-path prefix
```

All environment variables are read exclusively in `lib/config.ts` (except `next.config.mjs` and `app/manifest.ts` for base path).

---

## 2. Folder Structure

The frontend lives in **`ticketing-frontend/`**, paired with the backend repository **`ticketing-backend/`** (see `ticketing_architecture.md` Section 2.3). API types in `types/api.ts` are generated from `ticketing-backend/docs/openapi.yaml`.

```text
ticketing-frontend/
  app/                                   # ROUTES ONLY: layouts, thin pages, loading / not-found
    layout.tsx                           # <html>, metadata, viewport, <Providers>, <PwaRegister>
    providers.tsx                        # QueryClient -> Toast -> NavigationLoader -> Auth
    loading.tsx
    not-found.tsx
    manifest.ts
    page.tsx                             # redirects to login or active shell home
    offline/page.tsx
    (auth)/                              # login, set / forgot / reset password, account-inactive
      login/page.tsx
    (admin)/admin/                       # AdminShell (Platform Admin, Tenant Admin, Manager)
      layout.tsx                         # AuthGuard -> RoleGuard shell="admin" -> AdminShell
      dashboard/page.tsx
      tasks/page.tsx                     # Task list
      tasks/[taskId]/page.tsx            # Task tree detail (addressed by uuid)
      templates/page.tsx                 # Tenant templates list
      templates/library/page.tsx         # Global template library adoption
      templates/[templateId]/page.tsx    # Tenant template tree detail
      approvals/page.tsx                 # Approval inbox
      reports/page.tsx                   # taskSummary, bottlenecks, approvals, overdue
      profile/page.tsx
    (workspace)/workspace/               # WorkspaceShell (Staff / Assignee, Viewer)
      layout.tsx                         # AuthGuard -> RoleGuard shell="workspace" -> WorkspaceShell
      home/page.tsx                      # My Tickets & workload summary
      tasks/page.tsx
      tasks/[taskId]/page.tsx
      approvals/page.tsx                 # Visible only if user holds an approver role
      profile/page.tsx
  components/                            # SHARED, feature-agnostic UI. Never imports from features/
    app-shell/                           # AppShell, AdminShell, WorkspaceShell, DesktopSidebar, Topbar,
                                         # MobileBottomTabs, MoreSheet, PageHeader, BackButton, Breadcrumbs
    data-display/                        # ResponsiveList, DataTable, RowCardList, Pagination, StatusBadge,
                                         # EmptyState, KpiCard, RefreshButton, PlaceholderPage
    feedback/                            # Modal, ConfirmDialog, Alert, ToastHost, Spinner, SectionLoader,
                                         # BlockingOverlay, NavigationLoader, ActionMenu, PwaRegister, InstallPrompt
    forms/                               # TextField, SelectField, SearchableCombobox, SearchBar, DatePicker,
                                         # DateRangeFilter, FilterBar
  features/                              # ONE FOLDER PER TICKETING DOMAIN AREA
    auth/                                # login, session recovery, password flows
    templates/                           # global template library & tenant template management
    tasks/                               # task creation (template/ad-hoc), task list, nested tree viewer
    tickets/                             # my tickets, status transitions (dryRun), add/edit ticket, blockers
    approvals/                           # pending approval inbox, approve/reject/override dialogs
    activity/                            # ticket_activity timeline & comment composer
    reports/                             # dashboard KPIs, taskSummary, bottlenecks, overdue views
  hooks/                                 # useBreakpoint, useDebouncedValue, usePagination, usePermission, useModal
  lib/                                   # framework-free helpers & singletons
    config.ts
    api-client.ts                        # ONLY place that calls fetch
    session.ts
    auth.tsx
    permissions.ts                       # RoleCode, Permission, shellByRole, roleLabels
    routes.ts                            # screen registry & navigation config per shell
    query-client.ts
    dates.ts
    asset-path.ts
  types/
    api.ts                               # generated from OpenAPI v3 contract
  styles/
    tokens.css                           # ONLY place colour values are written
    base.css
    shell.css
    components.css
    features/                            # per-feature CSS modules/partials
    globals.css                          # imports tokens + base + shell + components + features
  public/
    sw.js
    icon-192.png  icon-512.png  icon-maskable-512.png
```

### Import Direction (Strictly Unidirectional)
```text
app/  ->  features/  ->  components/, hooks/  ->  lib/, types/
```
- `components/` never imports from `features/`.
- Features may import another feature's `api.ts` (e.g., `tasks` using `templates/api.ts`), never another feature's internal UI components.

---

## 3. Layers and Data Flow

```text
page.tsx (app/)                   thin: picks the feature screen, passes mode / uuid
   ↓
<Feature>Screen / <Entity>List    local UI state (search, filters, page), useQuery / useMutation
   ↓
features/<feature>/api.ts         query-key factory + typed endpoint functions
   ↓
lib/api-client.ts apiRequest<T>() base URL, Bearer token, JSON parsing, ApiRequestError, 401 -> endSession()
   ↓
Ticketing Backend API             { success, data, meta } / { success: false, error: { code, message, details } }
```

### Mandatory Data Rules
1. **Components never call `fetch`.** Only `lib/api-client.ts` executes network calls.
2. **All server reads use TanStack Query.** No `useEffect` + `useState` data fetching.
3. **No business rules in the browser.** Dependency blocking, cascading holds, parent roll-ups, approval gates, and completion permanence are decided solely by the Backend API. The UI renders API flags (`isBlocked`, `recheckRequired`, `wouldCompleteTask`) and error codes.
4. **Shared Query-Key Roots:**
   - `["tasks"]`: Shared root for `tasks`, `tickets`, `activity`, and `approvals` so any ticket transition, approval decision, or comment invalidates `["tasks"]` and `["approvals"]` consistently.
   - `["templates"]`: Shared root for `template-library` and `tenant-templates`.
   - `["reports"]`: Shared root for `taskSummary`, `bottlenecks`, `approvals`, and `overdue` reports.

### `lib/query-client.ts` Defaults
- `staleTime: 15_000`, `refetchOnWindowFocus: true`
- `retry`: no retry on `4xx`, up to 2 retries on transient errors; `mutations: { retry: false }`
- Cache is never persisted; `queryClient.clear()` runs on every login, logout, and session expiration.

---

## 4. How to Build a New Screen (Order of Work)

Follow this exact sequence so every step compiles before the next starts:
1. **Verify Contract:** Confirm endpoint, params, response shape, error codes, and required permissions in `ticketing_requirements.md`.
2. **`types.ts`:** Define or import OpenAPI-generated request/response types.
3. **`api.ts`:** Add query keys and typed `apiRequest()` functions.
4. **`lib/routes.ts`:** Register the route (`title`, `screen` ID, `summary`) and nav item (`anyPermission`).
5. **Small Pieces First:** Build badges, row cards, modals, and tree nodes in `features/<feature>/components/`, defining helper functions **above** the component.
6. **Screen Component:** Build `<Entity>List` or `<Feature>Screen`.
7. **`page.tsx`:** Import and render the screen component (1–10 lines max).
8. **Verify:** Run `typecheck`, `lint`, `format:check`, and test in browser at **360 × 800**, 768, 1024, and 1440.
9. **Log:** Record completed work and verification in `PROGRESS_LOG.md`.

---

## 5. Roles, Route Trees and Permissions

### Route Groups & Shells
| Who | Route Group / Prefix | Shell |
| :--- | :--- | :--- |
| Unauthenticated | `(auth)` → `/login`, `/set-password`, `/forgot-password`, `/reset-password` | Auth card layout |
| `PLATFORM_ADMIN`, `TENANT_ADMIN`, `MANAGER` | `(admin)` → `/admin/*` | `AdminShell` |
| `STAFF`, `VIEWER` | `(workspace)` → `/workspace/*` | `WorkspaceShell` |

- **One shell per kind of user:** `PLATFORM_ADMIN`, `TENANT_ADMIN`, and `MANAGER` share `/admin/*` (`AdminShell`)—nav items and action buttons are filtered by permissions rather than duplicating screens.
- **Route Guards:** Every logged-in `layout.tsx` wraps children in `<AuthGuard>` → `<RoleGuard shell="...">` → `<Shell>`.
- **`lib/permissions.ts`:** Mirrors backend permission keys exactly (`template.library.manage`, `template.tenant.manage`, `task.create.template`, `task.create.adhoc`, `ticket.transition`, `ticket.add`, `approval.decide`, `approval.override`, `ticket.reopen`, `reports.view`).
- **The UI hides; the API guards.** Permission checks (`usePermission()`) control visibility only; the API enforces all authorization.

---

## 6. App Shell and Responsive Layout

**Mobile first:** Write base styles for **360 px**, then scale up with `min-width` media queries.

### Fixed Breakpoints
| Width | Behavior |
| :--- | :--- |
| **360 px** | Minimum supported viewport (`360 × 800`). Zero horizontal page scroll; tap targets ≥ `44 px` (`--tap-target`). |
| `< 768 px` | `PageHeader` actions stack vertically (primary CTA first, full width). |
| `< 860 px` | Mobile shell: fixed Topbar (`64 px`) + Bottom Tabs (≤ 4 tabs + `More` sheet); modals open as bottom sheets. |
| `≥ 860 px` | Desktop shell: fixed Sidebar (`236 px`), bottom tabs hidden, modals centred. |
| `< 1024 px` | Lists render as cards (`.mobile-cards`). |
| `≥ 1024 px` | Lists render as tables (`.desktop-table`); multi-column detail sections sit side-by-side. |

CSS handles the table/card switch strictly inside the `1024 px` media query, and shell layout strictly inside the `860 px` media query.

---

## 7. Lists: Tables on Desktop, Cards on Mobile

Use the shared **`ResponsiveList`** component (`columns` for desktop table `≥ 1024 px`, `renderCard` for mobile `< 1024 px`) for all list screens (`Tasks`, `My Tickets`, `Templates`, `Approvals`, `Overdue`).

### Mandatory List Rules
1. **Server-Side Operations:** Search, filtering, sorting, and pagination are executed by the API; send `search`, filters, `page`, and `pageSize` (never filter full datasets in the browser).
2. **Debounced Search:** 400 ms debounce (`useDebouncedValue`); any filter or search change resets `page` to `1`.
3. **Shared `Pagination`:** Rows-per-page (`10 / 20 / 50`, within API max cap of `100`) on the left, count summary in the middle, `‹ Page x of y ›` always right-aligned.
4. **Three Explicit States:** Loading (`Spinner`), Error (`Alert tone="danger"` with retry), Empty (`EmptyState` distinguishing "no records yet" from "no filter match").
5. **Smooth Page Transitions:** Use `placeholderData: keepPreviousData` + `SectionLoader` so the list dims instead of jumping.
6. **Unframed Mobile Cards:** Wrap list sections with `.list-section` so borders/padding drop below `1024 px`.

---

## 8. Forms, Modals and Detail Pages

### Inputs & Mutations
- Use shared themed inputs only (`TextField`, `SelectField`, `SearchableCombobox`, `SearchBar`, `DatePicker`, `DateRangeFilter`). Never use raw `<select>` or native `<input type="date">`.
- Disable submit buttons and show an inline spinner while `mutation.isPending`.
- Display field-level errors under inputs and form-level API errors in `<Alert tone="danger">` above action buttons.

### Ticketing-Specific Interaction Rules
1. **Permanent Completion Guard (`dryRun`):** Before calling `complete` on a ticket, call `POST /tickets/:id/transition` with `dryRun: true`. If `wouldCompleteTask === true`, open `ConfirmDialog` warning the user that completing the root task is **permanent and cannot be reopened**, requiring explicit confirmation before sending `dryRun: false`.
2. **Mandatory Reason Modals:** `Reject` approval, `Override` approval, and `Reopen` ticket must open a `Modal` requiring a non-empty `comment` before submission.
3. **Actionable Error Feedback:** Map backend codes (`BLOCKED`, `HELD_BY_PARENT`, `APPROVAL_REQUIRED`, `TEMPLATE_ITEMS_ONLY`, `DEPENDENCY_CYCLE`) to clear inline alerts listing the blocking ticket titles/IDs returned in `error.details`.
4. **Task Detail Tree (`/admin/tasks/[taskId]` & `/workspace/tasks/[taskId]`):**
   - Renders the flat `tickets[]` array from `GET /tasks/:uuid` assembled in memory into a nested tree by `parent_id`.
   - Shows leaf-only progress bar, dependency blockers, `recheck` badges on downstream items affected by a reopen, and an inline `ticket_activity` timeline drawer/tab.

---

## 9. Loading, Errors and Feedback

| Situation | Component | Rule |
| :--- | :--- | :--- |
| App / session boot | `app/loading.tsx`, `AuthGuard` | Full-screen spinner |
| Route navigation | `NavigationLoader` | Top bar + pill with 8 s safety timeout |
| Initial list / tree load | `Spinner` | In-place loader with label |
| Filter / page refetch | `SectionLoader` | Dims existing content |
| Action button pending | Button spinner + `disabled` | Prevents double submission |
| Write success | `useToast().showToast(msg)` | 3.5 s toast at top of viewport |
| Status display | `StatusBadge` | Always **text + colour**, never colour alone |

---

## 10. Dashboards & Ticketing Views

- **Admin Dashboard (`/admin/dashboard`):** Welcome card, `KpiCard` grid (Active Tasks, Pending Approvals, Overdue Tickets, Avg Completion Time) loaded from `GET /reports/task-summary` + `GET /reports/approvals`, "Needs Your Action" links, and top bottleneck/overdue summary tables.
- **Staff Home (`/workspace/home`):** Quick counts for assigned `in_progress` / `new` / `on_hold` tickets, overdue highlights, and one-click access to "My Tickets".
- All KPI numbers come pre-aggregated from backend reporting endpoints; the browser never sums list pages.

---

## 11. Theme: Colours, Fonts and CSS Structure

### Rules
1. **Tokens Only:** Every colour value lives in `styles/tokens.css`. Components and feature CSS reference `var(--...)` tokens only.
2. **Status → Tone Mapping (`StatusBadge`):**
   - **Ticket Statuses:** `new` → `neutral`, `in_progress` → `info`, `pending_approval` → `warning`, `on_hold` → `danger`, `completed` → `success`.
   - **Approval States:** `pending` → `warning`, `approved` → `success`, `rejected` → `danger`, `overridden` → `info`, `cancelled` → `neutral`.
3. **Typography:** `--font-body` and `--font-display` loaded once with `display=swap`; numeric KPIs and table counts use `font-variant-numeric: tabular-nums`.
4. **Modular CSS (`styles/globals.css`):** Imports `tokens.css`, `base.css`, `shell.css`, `components.css`, and `features/*.css` in order—avoiding monolithic single-file stylesheets or inline `style={{ ... }}` attributes.

---

## 12. Authentication and Session

- **Per-Tab Session Storage:** Store JWT access token and expiry in `sessionStorage` (wrapped in `try/catch` with in-memory fallback) so multiple tabs remain isolated. Cloned tabs drop copied tokens via `BroadcastChannel` check (`claimTabSession()`).
- **Hydration & Expiry:** `AuthProvider` loads `GET /auth/me` on mount. Any `401` (`TOKEN_EXPIRED` / `TOKEN_REVOKED`) triggers `endSession()`, clears `queryClient`, and redirects to `/login?redirect=<path>&reason=expired`.
- **Cache Isolation:** Login, logout, and session expiration always call `queryClient.clear()`.

---

## 13. PWA

- **Installable Shell, Live Data:** `app/manifest.ts` + `public/sw.js` cache only static shell assets (`/_next/static/*`, `/offline`, icons, manifest).
- **Zero API Caching:** `sw.js` never caches API responses or HTML pages; failed navigations fall back to `/offline`.
- **Dev Cleanliness:** `PwaRegister` registers `sw.js` in production only and unregisters leftover workers in development.

---

## 14. Dates, Numbers and Text Formatting

- **`lib/dates.ts`:** Convert backend ISO-8601 UTC timestamps to local display format (e.g., `"22 Dec 2026"`, `"22 Dec 2026, 09:15 am"`); render `"—"` for null/invalid dates.
- **Status Labels:** Map backend status codes via `humanizeStatus()` (e.g., `in_progress` → `"In Progress"`, `pending_approval` → `"Pending Approval"`).
- **Plurals:** Use explicit singular/plural helpers (`1 ticket` vs. `3 tickets`), never `"ticket(s)"`.

---

## 15. Security Rules for the UI

1. **UUIDs in URLs:** Routed detail pages (`/admin/tasks/[taskId]`, `/admin/templates/[templateId]`) and their detail API calls use `uuid`, never sequential numeric `id`s. Out-of-scope records return `404` / not-found.
2. **Token Protection:** Tokens are never placed in `localStorage`, URL query params, or console logs.
3. **No Client Secrets:** Zero secrets or private keys in `NEXT_PUBLIC_*`.
4. **Sanitization:** Never use `dangerouslySetInnerHTML` on unescaped user comments or metadata.

---

## 16. Coding Standards

1. **Define Before Use:** Every helper function, constant, and sub-component must be declared above its first call site (enforced via `@typescript-eslint/no-use-before-define`).
2. **Strict TypeScript:** `strict: true`, zero `any` (use `unknown` and narrow), explicit return types on all `api.ts` functions.
3. **Component Size & Structure:** Keep route `page.tsx` files to 1–10 lines; split feature components exceeding ~400 lines into focused sub-components in the same `features/<feature>/components/` folder.
4. **Accessibility:** Explicit `type` on all `<button>` elements, `aria-label` on icon buttons, `role="dialog"` + `aria-modal` on modals, `role="status"` on loaders.
5. **Pre-PR Gate:** `npm run typecheck && npm run lint && npm run format:check && npm run build` must pass cleanly.

---

## 17. Definition of Done for a Screen

- [ ] OpenAPI types → `api.ts` → `lib/routes.ts` → feature components → thin `page.tsx` implemented in order.
- [ ] All server reads/writes use TanStack Query with shared key roots (`["tasks"]`, `["templates"]`, `["reports"]`).
- [ ] Loading, error, empty, and disabled button-spinner states implemented; toast on write success.
- [ ] Lists use `ResponsiveList` (`table ≥ 1024 px`, `cards < 1024 px`), server-side search/filter/pagination, and right-aligned `Pagination`.
- [ ] Permanent completion uses `dryRun: true` + `ConfirmDialog`; reject/override/reopen require non-empty comment.
- [ ] Verified at **360 × 800**, **768**, **1024**, and **1440** with zero horizontal scroll or clipped text.
- [ ] Permissions checked per role; detail routes use `uuid`.
- [ ] `typecheck`, `lint`, `format:check`, `jest` tests, and `build` pass; `PROGRESS_LOG.md` updated.

---

## 18. Deployment & CI/CD (`ticketing-frontend`)

- **Build-Time Environment Rule:** Next.js bakes `NEXT_PUBLIC_*` variables (`NEXT_PUBLIC_API_BASE_URL`) at `npm run build` time. Any `.env` change on the VPS requires re-running `npm run build` and restarting PM2.
- **VPS Hosting (PM2 + Nginx + Certbot):**
  ```bash
  cd /root/app/ticketing-frontend
  npm install
  npm run build
  pm2 start npm --name ticketing-frontend -- start   # serves Next.js on port 3000
  pm2 save
  ```
  Nginx proxies `https://app.yourdomain.com` (SSL via `certbot --nginx`) to `http://127.0.0.1:3000`.
- **GitHub Actions CI/CD (`.github/workflows/deploy.yml`):** On push to `main` (or `develop` for Dev), copy files via `appleboy/scp-action` to `/root/app/ticketing-frontend`, then SSH via `appleboy/ssh-action` to run `npm install`, `npm run build`, `pm2 restart ticketing-frontend`, and check `pm2 status ticketing-frontend`.
