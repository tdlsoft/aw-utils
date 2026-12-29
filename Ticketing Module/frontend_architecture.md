# Ticketing Module Application — White-Label Frontend Architecture (`ticketing-frontend`)

**Document Title:** Ticketing Module Application — White-Label Frontend Architecture & UI Design Blueprint  
**Companion Specifications:** `ticketing_architecture.md` (Backend & Engine), `ticketing_requirements.md` (Domain & Business Rules)  
**Version:** 1.0  
**Date:** 24 December 2026  
**Standard Stack:** Next.js 14+ (App Router PWA) + React 18 + TypeScript (Strict) + TanStack Query 5 + Tailwind 3  

---

## 1. Architectural Philosophy & System Topology

### 1.1 Core Engineering Tenets
1. **White-Label Multi-Organization by Default:** One single `ticketing-frontend` deployment serves multiple organizations. Brand name, logo, favicon, primary/accent colors, and typography are injected dynamically from tenant configuration into CSS custom properties (`tokens.css`)—never hardcoded in components.
2. **Contract-First Type Safety:** API request/response types (`types/api.ts`) are generated directly from `ticketing-backend/docs/openapi.yaml`.
3. **Zero Business Rules in the Browser:** Dependency blocking, cascading holds, parent auto-completion, approval gates, and completion permanence are enforced solely by `ticketing-backend`. The UI renders API flags (`isBlocked`, `recheckRequired`, `wouldCompleteTask`) and domain error codes.
4. **Mobile-First Responsive Design:** Every screen is designed for **360 × 800** first, scaling cleanly to `768px`, `1024px`, and `1440px` with zero horizontal page scroll.
5. **Unidirectional Layering:** Dependencies flow strictly downward (`app/ → features/ → components/, hooks/ → lib/, types/`). Shared `components/` never import from `features/`.

### 1.2 System Topology
```text
[ Browser / Installable PWA (ticketing-frontend) ]
  ├── App Router (app/): Thin routes, AuthGuard, RoleGuard, AdminShell / WorkspaceShell
  ├── Feature Modules (features/): auth, dashboard, templates, tasks, tickets, approvals, reports
  ├── Shared UI System (components/): White-label BrandMark, ResponsiveList, TreeViewer, Modals
  └── Data & Theme Layer (lib/, styles/): apiRequest(), TanStack Query, Dynamic Theme Tokens
                 │  HTTPS / REST (Bearer JWT + x-correlation-id)
                 ▼
[ Nginx Reverse Proxy (SSL) ] ──▶ [ ticketing-backend (NestJS) ] ──▶ [ @aw-utils/ticketing ]
```

### 1.3 White-Label Multi-Organization Theming & Terminology
At login / session hydration (`GET /auth/me` or `GET /tenant/branding`), the backend returns the organization's branding profile:
```json
{
  "appName": "Acme Practice Portal",
  "logoUrl": "https://cdn.example.com/acme-logo.svg",
  "faviconUrl": "https://cdn.example.com/acme-icon.png",
  "primaryColor": "#0a63c9",
  "primaryDarkColor": "#092f60",
  "accentColor": "#09aa89",
  "terminology": { "task": "Task", "ticket": "Ticket" }
}
```
A lightweight `ThemeProvider` applies colors to `:root` CSS variables (`--primary-700`, `--primary-900`, `--accent-500`) at runtime and exposes `terminology` labels (e.g., `"Tickets"`, `"Issues"`, `"Cards"`) so one build adapts to any organization.

---

## 2. Technology Stack & Repository Structure

### 2.1 Full Stack Technology Matrix
| Layer | Technology | Responsibility |
| :--- | :--- | :--- |
| **Framework** | Next.js 14+ (App Router), React 18, TypeScript (`strict`) | Routing, layouts, SSR/CSR shell |
| **Server State** | TanStack Query 5 | Caching, background refetch, mutations, key invalidation |
| **Styling & Design** | Tailwind 3 + `styles/tokens.css` + modular CSS | Token-driven white-label theming |
| **Icons** | `lucide-react` | Crisp, consistent vector icons |
| **PWA** | `app/manifest.ts` + `public/sw.js` | Installable shell + `/offline` fallback (zero API caching) |
| **Testing** | Jest + React Testing Library + Playwright | Unit/component scenarios & E2E responsive checks |

### 2.2 Repository Structure (`ticketing-frontend/`)
```text
ticketing-frontend/
  app/
    layout.tsx                           # <html>, dynamic metadata, <Providers>, <PwaRegister>
    providers.tsx                        # QueryClient -> ThemeProvider -> Toast -> NavigationLoader -> Auth
    manifest.ts                          # PWA manifest
    offline/page.tsx                     # Offline fallback
    (auth)/                              # login, forgot-password, reset-password
    (admin)/admin/                       # AdminShell (Platform Admin, Tenant Admin, Manager)
      dashboard/page.tsx
      templates/page.tsx                 # Tenant templates
      templates/library/page.tsx         # Global template library adoption
      tasks/page.tsx                     # Task list
      tasks/[taskUuid]/page.tsx          # Interactive nested ticket tree
      approvals/page.tsx                 # Pending approval inbox
      reports/page.tsx                   # Analytics & bottlenecks
    (workspace)/workspace/               # WorkspaceShell (Staff / Assignee, Viewer)
      home/page.tsx                      # My Tickets & workload summary
      tasks/page.tsx
      tasks/[taskUuid]/page.tsx
      approvals/page.tsx
  components/                            # Feature-agnostic shared UI
    app-shell/                           # AppShell, BrandMark, Sidebar, Topbar, BottomTabs, PageHeader
    data-display/                        # ResponsiveList, DataTable, RowCardList, Pagination, StatusBadge, KpiCard, EmptyState
    feedback/                            # Modal, SlideOverDrawer, ConfirmDialog, Alert, ToastHost, Spinner
    forms/                               # TextField, SelectField, SearchableCombobox, SearchBar, DatePicker, FilterBar
  features/                              # Domain feature modules (types, api.ts, components/)
    auth/
    dashboard/
    templates/
    tasks/
    tickets/
    approvals/
    activity/
    reports/
  hooks/                                 # useBreakpoint, useDebouncedValue, usePagination, usePermission
  lib/                                   # config.ts, api-client.ts, session.ts, auth.tsx, permissions.ts, routes.ts, dates.ts
  types/
    api.ts                               # Generated from ticketing-backend/docs/openapi.yaml
  styles/
    tokens.css                           # CSS variables (overridden dynamically by white-label ThemeProvider)
    globals.css                          # Modular imports (base, shell, components, features)
  test/                                  # Jest + React Testing Library scenario tests
```

---

## 3. Modern UI Design System & Core Components

### 3.1 Visual & Aesthetic Standards
- **Surface Hierarchy:** Soft neutral page canvas (`--background`), crisp white cards (`--surface`) with `1px solid var(--border)` and subtle elevation (`--shadow`), avoiding heavy drop shadows.
- **Typography:** Clean sans-serif (`Inter` / `Roboto`) with `font-variant-numeric: tabular-nums` on all KPIs, counts, and timestamps.
- **Semantic Status Pills (`StatusBadge`):** Always **icon/dot + text + tinted background** (never colour alone):
  - `new` → Neutral (`#eef1f5`) · `in_progress` → Info (`#ddf6ff`) · `pending_approval` → Warning (`#fdf3d8`) · `on_hold` → Danger (`#fde7e5`) · `completed` → Success (`#ddf5ee`).

### 3.2 Key Reusable UI Components
| Component | Purpose |
| :--- | :--- |
| **`BrandMark`** | Renders tenant `logoUrl` + `appName` in the sidebar/topbar/login card (white-labelled). |
| **`ViewContainer`** | Unified view switcher (`List` \| `KanbanBoard` \| `Tree`) synced to URL query params (`?view=board`) and `["tickets", filters]`. On mobile (`< 768px`), Kanban uses swipeable column tabs + `"Move to..."` menu instead of touch drag-and-drop. |
| **`CommandPalette`** | Global `Cmd/Ctrl + K` quick search across ticket ID/UUID, title, and description, plus saved filter presets. |
| **`ResponsiveList`** | Renders `DataTable` on desktop (`≥ 1024px`) and `RowCardList` on mobile (`< 1024px`) from one API call, with `Pagination` (`10 / 20 / 50`, max `100`) and bulk-action checkboxes. |
| **`TaskTreeViewer`** | Renders the single-pass nested `ticket` hierarchy with collapsible branches, indentation guides, leaf progress bar, `isBlocked` tooltip/chips, and `recheckRequired` badges. |
| **`SlideOverDrawer`** | Right-side drawer on desktop (bottom sheet on mobile) for `ticket_activity` timeline, `@mention` Markdown comments, internal/public note toggle, and attachment lightbox previews. |
| **`NotificationBell`** | Topbar unread-count bell for assignments, `@mentions`, pending approvals, and approaching due dates with direct deep-links. |
| **`ConfirmDialog`** | Guards permanent actions (`complete` when `dryRun` returns `wouldCompleteTask: true`, `reject`, `override`, `reopen`). |

---

## 4. Pages & Feature Modules (`features/`)

1. **Auth (`features/auth/`):** White-labelled split/card login, forgot/reset password, per-tab `sessionStorage` isolation, and `queryClient.clear()` on login/logout.
2. **Dashboard (`features/dashboard/`):** Welcome banner, `KpiCard` row (Active Tasks, Pending Approvals, Overdue Tickets, Avg Completion), "Needs Your Action" quick links, and overdue summary.
3. **Templates (`features/templates/`):**
   - *Global Library (`/admin/templates/library`):* Browse seeded master templates and 1-click **Adopt** into the organization.
   - *Tenant Templates (`/admin/templates`):* Create custom templates with nested item builder and visual prerequisite selector.
4. **Tasks & Nested Tree (`features/tasks/`):**
   - *Task List:* Server-side search/filter by subject, status, or template.
   - *Create Task Modal:* Switch between **From Template** (`templateCode`, showing `duplicateWarning` banner if active task exists) and **Ad-hoc Task** (`title`).
   - *Task Detail (`/tasks/[taskUuid]`):* Interactive `TaskTreeViewer`, leaf-only progress bar, quick actions (`start`, `complete`, `hold`, `resume`, `reopen`), and `SlideOverDrawer` for activity/comments.
5. **Tickets (`features/tickets/`):** Unified `ViewContainer` (List / Kanban / Tree), server-driven `allowedTransitions[]` on drag-and-drop (rolling back with domain error toast if `BLOCKED` or `APPROVAL_REQUIRED`), `dryRun: true` permanent-completion confirmation flow, Quick Create from topbar, and ad-hoc child ticket creation modal.
6. **Approvals (`features/approvals/`):** Role-filtered Pending Approval Inbox with **Approve**, **Reject** (mandatory comment), and **Override** (mandatory reason) modals.
7. **Reports (`features/reports/`):** `taskSummary` (avg & P90 completion), `bottlenecks` (slowest template steps), `approvals` turnaround, and `overdue` list.

---

## 5. Data Flow, Security & Responsive Rules

1. **Centralized API Client (`lib/api-client.ts`):** Only place calling `fetch`. Attaches `Authorization: Bearer <token>`, parses `{ success, data, meta }` / `{ success: false, error }`, and maps `401` to session expiry redirect.
2. **Shared Query-Key Roots:** `["tasks"]` (shared across tasks, tickets, approvals, activity), `["templates"]`, and `["reports"]` so mutations invalidate related views cleanly.
3. **UUIDs in URLs:** Detail routes use `uuid`, never sequential numeric IDs.
4. **Breakpoints:** `360px` (minimum width, `44px` tap targets), `< 860px` (mobile topbar + bottom tabs + bottom-sheet modals), `≥ 860px` (fixed `236px` sidebar), `≥ 1024px` (tables + side-by-side detail panels).

---

## 6. Testing, Deployment & Prohibited Anti-Patterns

### 6.1 Testing Strategy (Jest + RTL + Playwright)
- **Unit & Component Tests (`Jest + React Testing Library`):** Test `lib/` formatters, permission guards, `StatusBadge`, tree builder, and `dryRun` confirmation modal flows.
- **E2E Smoke Tests (`Playwright`):** Verify login, template adoption, task creation, status transition, approval, and `360 × 800` responsive layout.

### 6.2 Deployment (`ticketing-frontend` on VPS + GitHub Actions)
- **Build-Time Env:** `NEXT_PUBLIC_API_BASE_URL` is baked in at `npm run build` time.
- **PM2 + Nginx + Certbot:** Run `npm install && npm run build` and `pm2 start npm --name ticketing-frontend -- start` on port `3000`, proxied via Nginx + Let's Encrypt SSL (`certbot --nginx`).
- **CI/CD (`.github/workflows/deploy.yml`):** Push to `main` transfers files via `appleboy/scp-action` and runs `npm install && npm run build && pm2 restart ticketing-frontend` via `appleboy/ssh-action`.

### 6.3 Prohibited Anti-Patterns
1. **NEVER** hardcode organization names, logos, or hex colours in components—always use `BrandMark` and CSS tokens (`styles/tokens.css`).
2. **NEVER** call `fetch` directly inside components—always go through `lib/api-client.ts` and TanStack Query.
3. **NEVER** duplicate workflow or dependency rules in the browser—rely on `ticketing-backend` API responses and error codes.
4. **NEVER** render a desktop `<table>` on mobile (`< 1024px`)—always use `ResponsiveList`.
5. **NEVER** cache API responses or HTML pages in `public/sw.js`.
