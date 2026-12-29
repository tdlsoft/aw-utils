# **Technical Design Document**

**Ticketing Module: Architecture**

**Version: 1.0**

***Prepared by***

**Appwizer Solutions**

#  

**17 December 2026**

 

#


# **Document History**

 

| Version | Date | Description | Prepared By |
| :---- | :---- | :---- | :---- |
| 1.0 | 17-Dec-2026 | Initial Draft | Ashwini L Varad K |

   
 

#


#


# **1\. Purpose**

A reusable library that any application can embed to create and track tasks made of nested tickets. A task belongs to one subject, such as a client, user etc. It is created either from a template, with tickets for every template item, or without a template, as a single ticket.

The library knows only about **templates, tasks and tickets**. Words such as "service", "task" and "subtask" are display labels chosen by each application. 

# **2.Requirements**

| \# | Requirement | Covered in |
| :---- | :---- | :---- |
| R1 | Create a task from a template, with tickets for all its nested items | 4, 5.1 |
| R2 | Nesting to any depth | 4, 8 |
| R3 | Tickets have a sequence; some depend on others, some are independent | 6.2 |
| R4 | A status set on a ticket applies to the pending tickets below it | 6.3 |
| R5 | Some tickets need a manager's approval | 6.5 |
| R6 | Completed tickets can be reopened while the task is active | 6.6 |
| R7 | A completed task is final | 6.7 |
| R8 | History covers all edits and comments, for a task or n ticket | 7 |
| R9 | Reporting | 10 |
| R10 | Usable by multiple applications | 3, 11 |
| R11 | Create a task without a template | 5.2 |
| R12 | In a template-based task, every ticket comes from the template. Tickets cannot be added directly to the task | 5.1, 6.8 |
| R13 | In a task without a template, tickets can be added directly at any level | 5.2, 6.8 |

 

**Planned for later:** changing templates, template versions, adding new template items to active tasks, separating cancelled work from finished work, linking tickets, including duplicates, and reliable events. See section 15\.

**Out of scope for the first version:** custom workflows per tenant, a visual workflow builder, custom field definitions, creating a task from part of a template, template drafts and rollback, detailed permission rules, links between individual tickets, and editing or deleting comments.

# **3.Design principles**

1\. **Templates and tasks are separate.** Creating a task copies all the template items, so later template changes never affect existing tickets.

2\. **A task is displayed from its own data.** Titles, order, dependencies and approval settings are read from the task's ticket rows, never from the template. Older tasks therefore keep their older structure. Anything later added to template items for display must also be copied to the new ticket.

3\. **One table holds every level.** A new level is more rows, not a new table.

4\. **Sequence is not dependecy.** Sequence controls display order. Dependency rows control what is blocked.

5\. **Blocked, progress and recheck are calculated, never stored,** so they cannot drift out of date.

6\. **One function changes status.** Every status change goes through the same rules, locking and history.

7\. **No knowledge of the host application.** Subjects and users are stored as plain ids, with no foreign keys to host tables.

**4.Data model**

 ![][image1]   
[*Figure1. Ticketing Data Model*](https://drive.google.com/file/d/18QVswTO2i3WzGYr21Erfh8228oTYKeZa/view?usp=sharing)

 

**Naming rules:** full words, consistent table names in the library's own Postgres schema (template\_library\* for global master blueprints, tenant\_\* / task\* / ticket\* for tenant-level templates and runtime work).

## **4.0 Global master template library (3 master tables)**

**\`template\_library\`**: Global hardcoded/seeded master templates shared across all tenants. Tenants copy from this library into tenant\_task\_templates so they can customize freely without modifying the master library.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| code | text | NOT NULL UNIQUE | Stable global identifier, e.g. gst-registration, S01 |
| name | text | NOT NULL |   |
| is\_active | boolean | NOT NULL DEFAULT true |   |
| created\_by | bigint | NOT NULL |   |
| updated\_by | bigint | NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

**\`template\_library\_items\`**: Global nested checklist items belonging to a template\_library entry.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| template\_library\_id | bigint | NOT NULL FK \-\> template\_library(id) |   |
| parent\_id | bigint | NULL FK \-\> template\_library\_items(id), CHECK (parent\_id IS NULL OR parent\_id \<\> id) | Null for the root item |
| key | text | NOT NULL, UNIQUE (template\_library\_id, key) | Stable name used by seed data, e.g. pan |
| title | text | NOT NULL |   |
| sequence | integer | NOT NULL DEFAULT 0 | Display order |
| requires\_approval | boolean | NOT NULL DEFAULT false |   |
| approver\_role | text | NULL | Required when requires\_approval \= true |
| created\_by | bigint | NOT NULL |   |
| updated\_by | bigint | NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

**\`template\_library\_dependency\`**: Global blocking rules between template\_library\_items, copied into task\_template\_dependency when a tenant adopts the template.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| item\_id | bigint | PK, FK \-\> template\_library\_items(id), NOT NULL | Blocked item |
| depends\_on\_id | bigint | PK, FK \-\> template\_library\_items(id), NOT NULL, CHECK (item\_id \<\> depends\_on\_id) | Prerequisite item |

 

## **4.1 Tenant template tables**

**\`tenant\_task\_templates\`**: Tenant-level customizable template header (copied from template\_library or created custom by the tenant). Gives each tenant a completely free hand to edit without affecting the global master library. Tenant can selectively choose the required templates from the global template library to speed up the onboarding process.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| tenant\_id | bigint | NOT NULL |   |
| template\_library\_id | bigint | NULL FK \-\> template\_library(id) | Reference to global master template if copied |
| code | text | NOT NULL, UNIQUE (tenant\_id, code) | Stable identifier, e.g. gst-registration |
| name | text | NOT NULL |   |
| created\_by | bigint | NOT NULL |   |
| updated\_by | bigint | NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

**\`tenant\_task\_template\_items\`**: Tenant-level customizable nested checklist items belonging to tenant\_task\_templates.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| tenant\_task\_template\_id | bigint | NOT NULL FK \-\> tenant\_task\_templates(id) |   |
| template\_library\_item\_id | bigint | NULL FK \-\> template\_library\_items(id) | Reference to global master item if copied |
| parent\_id | bigint | NULL FK \-\> tenant\_task\_template\_item(id), CHECK (parent\_id IS NULL OR parent\_id \<\> id) | Null for the root item |
| key | text | NOT NULL, UNIQUE (tenant\_task\_template\_id, key) | Stable name used by seed data and code, e.g. pan |
| title | text | NOT NULL |   |
| sequence | integer | NOT NULL DEFAULT 0 | Display order |
| requires\_approval | boolean | NOT NULL DEFAULT false |   |
| approver\_role | text | NULL | Required when requires\_approval \= true |
| created\_by | bigint | NOT NULL |   |
| updated\_by | bigint | NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

**\`task\_template\_dependency\`**: Defines which tenant template item must be completed before another tenant template item can start or finish.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| item\_id | bigint | PK, FK \-\> tenant\_task\_template\_item(id), NOT NULL | Blocked item |
| depends\_on\_id | bigint | PK, FK \-\> tenant\_task\_template\_item(id), NOT NULL, CHECK (item\_id \<\> depends\_on\_id) | Prerequisite item |

 

## **4.2 Task & ticket runtime tables**

**\`task\`**: Represents a single live work container (service, task, or step group) tied to a host-application subject (e.g., a customer or engagement), optionally created from tenant\_task\_templates.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| tenant\_id | bigint | NOT NULL |   |
| tenant\_task\_template\_id | bigint | NULL FK \-\> tenant\_task\_templates(id) | Null for a task created without a template |
| subject\_type | text | NOT NULL | e.g. customer |
| subject\_id | text | NOT NULL | e.g. 42 |
| created\_by | bigint | NOT NULL |   |
| updated\_by | bigint | NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

**\`ticket\`**: One row per live item at every level inside a task (subtask, step, etc.). The root ticket represents the task itself, and **its status is the task's status**. Every task has exactly one root ticket.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| tenant\_id | bigint | NOT NULL |   |
| task\_id | bigint | NOT NULL FK \-\> task(id) | On every row, so a whole tree is one query |
| tenant\_task\_template\_item\_id | bigint | NULL FK \-\> tenant\_task\_template\_item(id) | Always set in a template-based task; always null without a template |
| parent\_id | bigint | NULL FK \-\> ticket(id), CHECK (parent\_id IS NULL OR parent\_id \<\> id) | Null for the root ticket |
| title | text | NOT NULL |   |
| sequence | integer | NOT NULL DEFAULT 0 | Display order |
| status | text | NOT NULL DEFAULT 'new', CHECK (status IN ('new','in\_progress','pending\_approval','on\_hold','completed')) | See 6.1 |
| requires\_approval | boolean | NOT NULL DEFAULT false |   |
| approver\_role | text | NULL |   |
| assignee\_id | bigint | NULL |   |
| due\_at | timestamptz | NULL |   |
| metadata | jsonb | NOT NULL DEFAULT '{}' | JSON for application-specific data |
| status\_before\_hold | text | NULL, CHECK (status\_before\_hold IS NULL OR status\_before\_hold IN ('new','in\_progress','pending\_approval')) | Used to resume correctly |
| hold\_source\_id | bigint | NULL FK \-\> ticket(id) | Used to resume only items held by the same action |
| auto\_complete | boolean | NOT NULL DEFAULT true | Whether the item completes when its children do; see 6.4 |
| started\_at | timestamptz | NULL |   |
| finished\_at | timestamptz | NULL |   |
| created\_by | bigint | NOT NULL |   |
| updated\_by | bigint | NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

**\`ticket\_dependency\`**: Tracks live blocking prerequisites between ticket items inside the same task.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| item\_id | bigint | PK, FK \-\> ticket(id), NOT NULL | Blocked ticket |
| depends\_on\_id | bigint | PK, FK \-\> ticket(id), NOT NULL, CHECK (item\_id \<\> depends\_on\_id) | Prerequisite ticket (must belong to the same task\_id) |

 

*\`ticket\_approval\`* (optional)\*\*\*: Records manager approval requests and decisions (pending, approved, rejected, overridden, cancelled) for tickets that require sign-off.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| item\_id | bigint | NOT NULL FK \-\> ticket(id) |   |
| state | text | NOT NULL DEFAULT 'pending', CHECK (state IN ('pending','approved','rejected','overridden','cancelled')) |   |
| requested\_by | bigint | NOT NULL |   |
| requested\_at | timestamptz | NOT NULL DEFAULT now() |   |
| decided\_by | bigint | NULL |   |
| decided\_at | timestamptz | NULL |   |
| updated\_by | bigint | NULL |   |
| updated\_at | timestamptz | NOT NULL DEFAULT now() |   |
| comment | text | NULL | Required on rejection or override |

 

## **4.3 Activity table**

**\`ticket\_activity\`**: Append-only audit log of every status change, field edit, approval decision, and comment across tasks and tickets; see section 7\.

| Column Name | Data Type | Constraints | Notes |
| :---- | :---- | :---- | :---- |
| id | bigint | PK GENERATED ALWAYS AS IDENTITY |   |
| tenant\_id | bigint | NOT NULL |   |
| task\_id | bigint | NOT NULL FK \-\> task(id) |   |
| ticket\_id | bigint | NOT NULL FK \-\> ticket(id) | Root ticket for task-level entries |
| type | text | NOT NULL, CHECK (type IN ('created','status\_changed','field\_changed','approval\_decided','comment')) |   |
| changes | jsonb | NULL | Old and new values |
| comment | text | NULL, CHECK (type \<\> 'comment' OR comment IS NOT NULL) | Required for type comment |
| cause | text | NOT NULL DEFAULT 'direct', CHECK (cause IN ('direct','cascade','rollup')) |   |
| action\_id | uuid | NOT NULL | Shared by everything one user action changed |
| actor\_id | bigint | NOT NULL |   |
| created\_at | timestamptz | NOT NULL DEFAULT now() |   |

 

## **4.4 Main indexes**

| Table | Index / Constraint |
| :---- | :---- |
| ticket | (task\_id); (parent\_id); UNIQUE (task\_id) WHERE parent\_id IS NULL (one root ticket per task); (tenant\_id, assignee\_id, status); (tenant\_id, due\_at) WHERE status \<\> 'completed' |
| ticket\_approval | UNIQUE (item\_id) WHERE state \= 'pending' (at most one pending row per ticket) |
| ticket\_activity | (ticket\_id, id); (task\_id, id) |
| task | (tenant\_id, subject\_type, subject\_id) |

# **5\.**    **Creating a task**

There are two kinds of tasks:

|   | Template-based | Without a template |
| :---- | :---- | :---- |
| Input | Template code and subject | Title and subject |
| ticket rows created | One for **every** template item | **One**, with the ticket's title |
| Where tickets come from | Only tenant\_task\_template\_item | Entered directly by the user |
| Adding an item later | Not allowed | Allowed, at any level |
| Completion | Automatic when all tickets are completed | Explicit, by a user |

 

The kind is fixed at creation: a task cannot later be attached to or detached from a template. Status, approvals, hold, reopening, comments and history work the same for both.

## **5.1 From a template**

In one transaction:

1\. Find the template, and insert the task row.

2\. Copy every template item into ticket with status new, mapping parent\_id to the new ids.

3\. Copy the dependencies, using the new ids.

4\. Record the creation activity.

The whole template is always copied. If only one part is needed, create a task without a template.

## **5.2 Without a template**

In one transaction, insert the task row, one root ticket with the given title and status new, and the creation activity. Assignee, due date, approval and metadata are optional.

1. More items can be added later with addItem, to any depth.  
2. **The task does not complete by itself when its children are completed.** Its list of items is open-ended, so completing the first one would otherwise make the task final before the rest were added. In the data, its root item has auto\_complete set to false.

**Example:** task 1 uses the GST registration template; task 2 has no template.

| ticket.id | task\_id | parent\_id | tenant\_task\_template\_item\_id | title |
| :---- | :---- | :---- | :---- | :---- |
| 1 | 1 |   | 1 | GST registration |
| 2 | 1 | 1 | 2 | Collect documents |
| 3 | 1 | 2 | 3 | PAN card |
| ... | 1 | ... | ... | \_(all other template items)\_ |
| 20 | 2 |   |   | Call customer about refund |

 

## **5.3 Duplicate warning**

When a template-based task is created, the result includes a **warning** if the same subject already has an active task from the same template. It does not prevent creation. Tasks without a template are not checked, as there is nothing reliable to compare.

## **5.4 Loading templates**

Library Templates come from seed data. Selected templates can be chosen from this library while onboarding a new tenant depending upon the tenant requirements. Those selected templates along with items and dependencies are copied at the tenant level which can be further customized if required. The library templates are never touched and remain static. 

**In the first version, a template cannot be changed after it is created** (15.1).

# **6\.  Workflow rules**

## **6.1 Statuses**

![][image2] 

[*Figure2. Ticketing Data Model*](https://drive.google.com/file/d/1GoBe0Mh-27N1rs44m2Bu9-YAhPDpmzSM/view?usp=sharing%20)

hold moves any unfinished item to on\_hold, and resume returns it to its previous status.

completed is the only final status. There is no separate "closed" or "cancelled" status.

## **6.2 Sequence and dependency**

1. An item is **blocked** while any item it depends on, or any item that one of its **parents** depends on, is not completed.  
2. An item with no dependencies, on itself or its parents, can start at any time.  
3. A blocked item cannot be started or completed.

## **6.3 Applying a status downwards**

| Action on an item | Effect on the items below it |
| :---- | :---- |
| start | None. Parents that are still new become created |
| complete | All unfinished tickets are completed. Completed tickets are untouched |
| hold | All unfinished tickets go on hold. Tickets already on hold keep their own hold |
| resume | Only tickets held by this same action return to their previous status |
| reopen | None. See 6.6 |

 

1. Completing is refused if an item below depends on unfinished work elsewhere in the ticket.  
2. An item cannot be resumed while one of its parents is on hold.  
3. Each action and all its effects are saved in one transaction: all or nothing.

## **6.4 Completing parents**

When all children are completed, the parent completes by itself, or moves to pending\_approval if it needs approval. This repeats up to the task, except for tasks created without a template (5.2).

If a parent is rejected or reopened directly, auto\_complete is switched off. Otherwise its already completed children would complete it again immediately. Someone must then complete it explicitly.

## **6.5 Approvals**

1. Completing the ticket that needs approval moves it to pending\_approval. Approving completes it. Rejecting returns it to in\_progress and needs a comment.  
2. **Approvals are never skipped silently.** Completing a parent is refused if unapproved items exist below it, and the refusal lists them.  
3. A user with the override permission can skip approvals by giving a reason. It is recorded as overridden.  
   

## **6.6 Reopening the ticket**

Allowed only while the task is active. A reason is required.

| What | Result |
| :---- | :---- |
| The ticket | Becomes in\_progress |
| Its completed or approval-pending parents | Become in\_progress; any pending approval is cancelled |
| tickets below it | Stay completed; reopen them individually if needed |
| Dependent tickets not yet started | Become blocked again |
| Dependent tickets started or completed | Keep their status and show **recheck** until the reopened work is completed again |
| Approvals | Earlier approvals stay in history; a new approval is needed |

 

Reopening is refused while the ticket is blocked or one of its parents is on hold.

## **6.7 Completing a ticket**

15. A ticket completes when its root item completes. **It can never be reopened.** Further work needs a new ticket.  
16. A completed ticket is read-only, except for comments.  
17. **Cancelled or mistaken tickets are also completed**, with a comment giving the reason. The usual rules apply: a ticket on hold is resumed first, and if approvals are still outstanding, a user with the override permission must complete it.  
18. A task that is not needed is completed in the same way, with a comment.  
19. Because completion is permanent, transition accepts dryRun. It saves nothing and reports whether the action would complete the ticket, so the UI can ask for confirmation.

## **6.8 Adding tickets by hand**

| Task | Adding items |
| :---- | :---- |
| Without a template | Allowed, at any level |
| Template-based | Refused. The task has exactly the tickets in its template |

 

This keeps every template-based task limited to its defined tickets, so their reports stay comparable. If an existing task needs extra work, create a task without a template and mention the original task in a comment.

In a task without a template, the ticket can be added under any unfinished ticket that is not awaiting approval. It may depend only on its siblings. If the parent is on hold, the new ticket starts on hold.

# **7\.  History and comments**

ticket\_activity is one append-only timeline for edits and comments. Ticket-level entries are recorded on the root item.

| Column | Notes |
| :---- | :---- |
| id, tenant\_id, ticket\_id, ticket\_id |   |
| type | created, status\_changed, field\_changed, approval\_decided, comment |
| changes | JSON with old and new values |
| comment | Optional on any entry; required for type comment |
| cause | direct, cascade (from a parent) or rollup (from children) |
| action\_id | Shared by everything one user action changed |
| actor\_id, created\_at |   |

 

Example:

| Item | type | changes | comment | actor |
| :---- | :---- | :---- | :---- | :---- |
| Review application | status\_changed | status: new → in\_progress |   | ashwini |
| Review application | field\_changed | due date: 18 Dec → 20 Dec | Customer asked for more time | priya |
| Review application | comment |   | Waiting for a clearer PAN copy | priya |

 

getHistory covers a whole ticket, one item, or an item with everything below it, and can filter by type.

# **8\.     Reading nested data**

The tree is never fetched level by level:

1\. Read all items with WHERE task\_id \= ? ORDER BY sequence, id.

2\. Read the ticket's dependencies.

3\. Build the hierarchy in memory from parent\_id, in one pass.

Depth therefore adds no queries. In a prototype holding 1 million items, reading a 50-item ticket took about 2.4 ms, with the database on the same machine.

Templates are read the same way, using tenant\_task\_template\_id. Ticket lists read only root items.

**Concurrency:** every change first locks the ticket row, then loads the tree, applies the rules in memory and saves. Two people changing the same ticket take turns; different tickets do not affect each other.

# **9\.    Library interface**

Every function takes ctx first: { tenantId, actor: { id, roles } }. The host application builds it from its own login.

| Group | Function | Purpose |
| :---- | :---- | :---- |
| Templates | createTemplate | Load a template from seed data |
|   | listTemplates, getTemplate | Read templates |
| Tasks | createTask | Create from a template, or from a title |
|   | getTask | Full tree with blockers, recheck warnings, progress |
|   | listTasks | Filter by subject, status or template |
| Tickets | transition | start, complete, hold, resume, reopen |
|   | addTicket | Add a ticket to a task without a template |
|   | updateTicket | Title, assignee, due date, metadata; optional comment |
|   | listTickets | e.g. "My Tickets" across tasks |
| Approvals | decideApproval | Approve or reject |
|   | listPendingApprovals | Approval inbox |
| History | addComment, getHistory |   |
| Reports | taskSummary, bottlenecks, approvals, overdue | See section 10 |

 

createTask takes a subject and one of:

| Input | Creates |
| :---- | :---- |
| templateCode | A task with tickets for the whole template |
| title and optional fields | A task without a template, with one ticket |

 

can receive which of these is being used, so an application can restrict, for example, who may create tasks without a template.

transition options: comment, overrideApprovals, dryRun.

**Errors** carry a code the UI can act on: NOT\_FOUND, FORBIDDEN, INVALID\_INPUT, INVALID\_TEMPLATE, INVALID\_TRANSITION, BLOCKED, HELD\_BY\_PARENT, APPROVAL\_REQUIRED, TICKET\_COMPLETED, TEMPLATE\_ITEMS\_ONLY.

Internal rules and tables are not exposed, because direct use would bypass locking, permissions and history.

# **10\.    Reporting**

| Report | Shows |
| :---- | :---- |
| taskSummary | Per template: active and completed tasks; average and 90th percentile completion time |
| bottlenecks | Average time each template item spends in each status |
| approvals | Number of requests and decision time, by approver role |
| overdue | Unfinished tickets past their due date |

 

1. bottlenecks combine the same template item across tasks.  
2. Tasks without a template appear as one "No template" group in taskSummary, and are left out of bottlenecks.  
3. Time in status comes from created and status\_changed activity.  
4. Progress counts only tickets without children, so parents are not counted twice.  
5. Cancelled tasks count as completed, and affect completion times, because the first version does not tell them apart (15.6).  
6. Start with SQL views. Add materialized views or a read replica when volume requires it.

# **11\.    Integration**

**Packaging:** a Node.js package with its own Postgres schema and an optional thin REST layer. Make it a separate service only when an application in another language, or with a separate database, needs it.

**The host application provides:**

| What | Purpose |
| :---- | :---- |
| A Postgres connection |   |
| ctx | Tenant and user, from its own login; never from the request body |
| can(ctx, permission, target) | Decides whether the user may do something |

 

**Tenancy:** every query filters by tenant\_id.

**Notifications:** the library sends none. Functions that change a ticket return every item that changed, with its old and new status, including items that now need approval. The application can use this to send its own notifications after the call succeeds. Managers can also see waiting approvals through listPendingApprovals.

# **12\. Example**

A simplified GST registration template:

| GST registration (Template) ├─ Collect documents (item-1) │  ├─ PAN card (item 1:1) │  └─ Address proof (item 1:2) ├─ Send welcome email (item 2\) 	(independent)  ├─ Review application (item 3\) 	(waits for Collect documents; manager approval) └─ Submit on portal (item 4\)   	(waits for Review application)    ├─ Fill online form (item 4.1)    └─ Upload documents (item 4.2)	(waits for Fill online form) |
| :---- |

 

1\. The user completes "Collect documents". PAN card and Address proof are completed with it, the ticket becomes in\_progress, and "Review application" is unblocked.

2\. The user completes "Review application". It becomes pending\_approval and the manager is notified.

3\. The manager approves. "Submit on portal" and "Fill online form" are unblocked.

4\. The form and upload are completed in order, so "Submit on portal" completes by itself.

5\. Once the welcome email is also completed, the ticket completes and is final.

# **13\. Assumptions and open decisions**

**Assumed, not yet explicitly confirmed**

| \# | Assumption |
| :---- | :---- |
| A1 | Dependent tickets show a recheck warning on reopening; they are not reopened |
| A2 | A reopened approval ticket needs a new approval |
| A3 | Comments cannot be edited or deleted |
| A4 | Authorised users can override approvals with a reason |
| A5 | A task without a template is completed explicitly, not automatically |

 

**Permissions: parked for later**

| \# | Decision |
| :---- | :---- |
| D1 | Who may create templates, create each kind of ticket, assign, start, complete, hold, reopen, cancel and override |
| D2 | How the approver is chosen: any user with the role, or a specific manager |
| D3 | Whether someone may approve work they submitted themselves |

 

D1 to D3 do not change the overall structure, because can and approver\_role already provide the place for them. Choosing a specific manager would add an approver id to ticket\_approval.

# **15\. Future plan**

Nothing in this section is part of the first version. These features can be added without changing how existing tasks work, because every ticket already has its own copy of its items.

1. Changing a template  
2. Template versions  
3. How version and applied\_version work together  
4. Separating cancelled work from finished work  
5. Linking tickets

[image1]: <data:image/png;base64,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>

[image2]: <data:image/png;base64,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>