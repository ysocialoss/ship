import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Normalized (NFKC + lowercase) username, used for lookup and uniqueness. */
    username: text('username').notNull(),
    /** Argon2id PHC string. */
    passwordHash: text('password_hash').notNull(),
    /** AES-256-GCM encrypted base32 TOTP secret. Set during enrollment, before it is confirmed. */
    totpSecretEnc: text('totp_secret_enc'),
    totpEnabled: boolean('totp_enabled').notNull().default(false),
    /** The user said no to two-factor (or turned it off), so sign-in doesn't offer it again. */
    totpPromptDismissed: boolean('totp_prompt_dismissed').notNull().default(false),
    /** Last accepted TOTP time step, to reject replays of the same code. */
    totpLastUsedStep: integer('totp_last_used_step'),
    failedLoginCount: integer('failed_login_count').notNull().default(0),
    lockedUntil: timestamp('locked_until', { withTimezone: true }),
    /**
     * Set on accounts created for someone else (e.g. by a Plane import) with a temporary password.
     * Until the owner picks their own password, the account can do nothing but change it.
     */
    mustChangePassword: boolean('must_change_password').notNull().default(false),
    /** Runs this install: workspace settings and creating accounts. Given to whoever completes first-run setup. */
    isAdmin: boolean('is_admin').notNull().default(false),
    /**
     * Set when an admin retires the account. Accounts are never deleted: a retired one can't sign in,
     * but its projects, tasks and username stay. An admin can reactivate it.
     */
    retiredAt: timestamp('retired_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('users_username_key').on(t.username)],
);

export const setupSteps = ['workspace', 'two-factor', 'projects', 'teammates', 'finish'] as const;
export type SetupStep = (typeof setupSteps)[number];

/** One row (id 1, inserted by the migration) with what applies to the whole install. */
export const instanceSettings = pgTable('instance_settings', {
  id: integer('id').primaryKey().default(1),
  workspaceName: text('workspace_name').notNull().default('Ship'),
  /** Whether anyone who can reach the site may register. Otherwise only admins create accounts. */
  registrationOpen: boolean('registration_open').notNull().default(false),
  /** Where the admin is in first-run setup, so a reload resumes there. */
  setupStep: text('setup_step', { enum: setupSteps }).notNull().default('workspace'),
  setupCompletedAt: timestamp('setup_completed_at', { withTimezone: true }),
  ...timestamps,
});

export const sessions = pgTable(
  'sessions',
  {
    /** SHA-256 of the session token. The raw token only ever lives in the client cookie. */
    id: text('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** False while the user has passed the password step but not yet the TOTP step. */
    mfaVerified: boolean('mfa_verified').notNull().default(false),
    mfaAttempts: integer('mfa_attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    userAgent: text('user_agent'),
    ip: text('ip'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sessions_user_id_idx').on(t.userId), index('sessions_expires_at_idx').on(t.expiresAt)],
);

export const recoveryCodes = pgTable(
  'recovery_codes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** SHA-256 of the code. Codes are high-entropy, so a fast hash is sufficient. */
    codeHash: text('code_hash').notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('recovery_codes_user_code_key').on(t.userId, t.codeHash),
    index('recovery_codes_unused_idx').on(t.userId).where(sql`${t.usedAt} is null`),
  ],
);

export const columnColors = ['gray', 'red', 'rose', 'orange', 'gold', 'green', 'teal', 'blue', 'indigo', 'violet'] as const;
export const shareRole = pgEnum('share_role', ['viewer', 'commenter', 'editor']);
export const linkAccess = pgEnum('link_access', ['restricted', 'anyone']);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    linkAccess: linkAccess('link_access').notNull().default('restricted'),
    linkRole: shareRole('link_role').notNull().default('viewer'),
    ...timestamps,
  },
  (t) => [index('projects_owner_id_idx').on(t.ownerId)],
);

export const memberStatus = pgEnum('member_status', ['pending', 'accepted']);

/** People a project is shared with. A row starts as a pending invitation until the invitee accepts. */
export const projectMembers = pgTable(
  'project_members',
  {
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: shareRole('role').notNull(),
    status: memberStatus('status').notNull().default('pending'),
    invitedBy: uuid('invited_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index('project_members_user_id_idx').on(t.userId)],
);

export const modules = pgTable(
  'modules',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    ...timestamps,
  },
  (t) => [index('modules_project_id_idx').on(t.projectId)],
);

/** The columns ("holders") on a project's Work Items board, in position order. */
export const boardColumns = pgTable(
  'board_columns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** One of columnColors. */
    color: text('color').$type<(typeof columnColors)[number]>().notNull().default('gray'),
    /** Blueprint icon name shown with the column, or null for the default for its color. */
    icon: text('icon'),
    position: integer('position').notNull().default(0),
    ...timestamps,
  },
  (t) => [index('board_columns_project_id_idx').on(t.projectId)],
);

/** What a new project starts with. */
export const defaultBoardColumns = [
  { title: 'Backlog', color: 'gray', icon: 'inbox' },
  { title: 'To do', color: 'gray', icon: 'circle' },
  { title: 'In progress', color: 'blue', icon: 'time' },
  { title: 'In review', color: 'orange', icon: 'eye-open' },
  { title: 'Done', color: 'green', icon: 'tick-circle' },
] as const;

/** Task urgency, from least to most urgent. Matches Plane's priorities (Plane's "none" becomes low). */
export const taskUrgencies = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskUrgency = (typeof taskUrgencies)[number];

export type ChecklistItem = { id: string; title: string; done: boolean };

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    /** Deleting a column that still holds tasks is refused; move them out first. */
    columnId: uuid('column_id')
      .notNull()
      .references(() => boardColumns.id, { onDelete: 'restrict' }),
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    labels: text('labels').notNull().default(''),
    /** YYYY-MM-DD or empty. */
    dueDate: text('due_date').notNull().default(''),
    /** One of taskUrgencies. */
    urgency: text('urgency').$type<TaskUrgency>().notNull().default('low'),
    checklist: jsonb('checklist').$type<ChecklistItem[]>().notNull().default([]),
    ...timestamps,
  },
  (t) => [index('tasks_project_id_idx').on(t.projectId), index('tasks_column_id_idx').on(t.columnId)],
);

/**
 * Who a task is assigned to. Edits only assign the owner or accepted members. An import may also
 * assign someone whose invitation is still pending: that row stays hidden until they accept, and
 * is deleted if they decline or are removed.
 */
export const taskAssignees = pgTable(
  'task_assignees',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.userId] }), index('task_assignees_user_id_idx').on(t.userId)],
);

/** Which modules a task is in: any number of them. */
export const taskModules = pgTable(
  'task_modules',
  {
    taskId: uuid('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    moduleId: uuid('module_id')
      .notNull()
      .references(() => modules.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.moduleId] }), index('task_modules_module_id_idx').on(t.moduleId)],
);

export const intakeItems = pgTable(
  'intake_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('intake_items_project_id_idx').on(t.projectId)],
);

export const webhookEvents = [
  'project.created',
  'project.updated',
  'project.deleted',
  'task.created',
  'task.updated',
  'task.moved',
  'task.assigned',
  'task.deleted',
  'intake.created',
  'member.invited',
  'member.joined',
] as const;
export type WebhookEventName = (typeof webhookEvents)[number];

/** Addresses the admin wants told about what happens in the workspace, in any project. */
export const webhooks = pgTable('webhooks', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().default(''),
  /** Encrypted: whoever knows a webhook's URL can post to it. */
  urlEnc: text('url_enc').notNull(),
  /** Which of webhookEvents to send. */
  events: text('events').array().$type<WebhookEventName[]>().notNull(),
  enabled: boolean('enabled').notNull().default(true),
  /** When something was last sent, and why that failed, or null if it arrived. */
  lastDeliveryAt: timestamp('last_delivery_at', { withTimezone: true }),
  lastError: text('last_error'),
  ...timestamps,
});

export type Webhook = typeof webhooks.$inferSelect;
export type User = typeof users.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type Session = typeof sessions.$inferSelect;
