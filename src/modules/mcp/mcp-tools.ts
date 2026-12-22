import {
  McpPromptDefinition,
  McpResourceDefinition,
  McpToolDefinition,
} from './mcp.types';

const TASK_INPUT_PROPERTIES = {
  title: {
    type: 'string',
    description: 'Task title (optionally prefixed with an emoji, e.g. "🛒 Buy coffee")',
    maxLength: 300,
  },
  description: {
    type: ['string', 'null'],
    description: 'Optional detailed notes or description',
    maxLength: 2000,
  },
  listId: {
    type: ['string', 'null'],
    description: 'Target list ID. Omit to create an unlisted task.',
  },
  listName: {
    type: 'string',
    description: 'Target list name (case-insensitive). Resolved automatically if listId is omitted.',
    maxLength: 100,
  },
  dueDate: {
    type: ['string', 'null'],
    description:
      'Due date/time in ISO-8601 format with explicit timezone offset (e.g. "2026-12-22T09:00:00-03:00") or date-only "YYYY-MM-DD"',
  },
  hasTime: {
    type: 'boolean',
    description: 'Whether dueDate includes a specific time of day',
  },
  recurrence: {
    type: ['string', 'null'],
    enum: ['daily', 'weekly', 'monthly', 'yearly', null],
    description: 'Optional recurrence frequency',
  },
  starred: {
    type: 'boolean',
    description: 'Highlight / star the task',
  },
  done: {
    type: 'boolean',
    description: 'Initial completion status (default: false)',
  },
};

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_agenda',
    title: 'Get Agenda',
    description:
      'Get the user agenda for today or the next 7 days (week), with explicit timezone handling and overdue tasks separated from scheduled tasks.',
    inputSchema: {
      type: 'object',
      properties: {
        range: {
          type: 'string',
          enum: ['today', 'week'],
          default: 'today',
          description: 'Agenda window: "today" or "week" (next 7 days)',
        },
        timezone: {
          type: 'string',
          default: 'America/Sao_Paulo',
          description: 'IANA timezone (e.g. "America/Sao_Paulo", "UTC", "Europe/Rome")',
        },
        includeOverdue: {
          type: 'boolean',
          default: true,
          description: 'Include pending overdue tasks before the start of today',
        },
        includeDone: {
          type: 'boolean',
          default: false,
          description: 'Include already completed tasks inside the scheduled window',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: 'Get Agenda',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'list_tasks',
    title: 'List Tasks',
    description:
      'List tasks with filters by list, due date bucket (today, overdue, upcoming, none), date range, completion state, starred state, or search term.',
    inputSchema: {
      type: 'object',
      properties: {
        listId: { type: 'string', description: 'Filter by list ID' },
        listName: { type: 'string', description: 'Filter by list name (case-insensitive substring)' },
        due: {
          type: 'string',
          enum: ['today', 'overdue', 'upcoming', 'none'],
          description: 'Filter by due date bucket',
        },
        dueFrom: { type: 'string', description: 'ISO-8601 lower bound for dueDate' },
        dueTo: { type: 'string', description: 'ISO-8601 upper bound for dueDate' },
        done: { type: 'boolean', description: 'Filter by completion state' },
        starred: { type: 'boolean', description: 'Filter by starred state' },
        unlisted: { type: 'boolean', description: 'Filter tasks without a list' },
        archived: { type: 'boolean', description: 'Include archived tasks (default: false)' },
        search: { type: 'string', description: 'Case-insensitive text search across title and description' },
        timezone: {
          type: 'string',
          default: 'America/Sao_Paulo',
          description: 'IANA timezone used for "today" / "overdue" filters',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 500,
          default: 100,
          description: 'Maximum tasks to return',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: 'List Tasks',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'search_tasks',
    title: 'Search Tasks',
    description: 'Search tasks by text across title and description.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search text to match in task title or description',
          minLength: 1,
          maxLength: 100,
        },
        listName: {
          type: 'string',
          description: 'Optional list name filter',
        },
        includeDone: {
          type: 'boolean',
          default: true,
          description: 'Whether to include completed tasks in search results',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: 200,
          default: 50,
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Search Tasks',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'create_task',
    title: 'Create Task',
    description:
      'Create a single task in Tudú. Supports assigning to a list by listId or listName, setting due date/time, recurrence, and starring. Pass idempotencyKey to safely retry without duplicating.',
    inputSchema: {
      type: 'object',
      properties: {
        ...TASK_INPUT_PROPERTIES,
        idempotencyKey: {
          type: 'string',
          maxLength: 128,
          description: 'Optional unique key so retried agent calls return the original created task instead of duplicating',
        },
      },
      required: ['title'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Create Task',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'create_tasks',
    title: 'Create Tasks (Batch)',
    description:
      'Create multiple tasks (1 to 50) in a single atomic batch. Pass idempotencyKey to safely retry without duplicating.',
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          description: 'List of tasks to create',
          items: {
            type: 'object',
            properties: TASK_INPUT_PROPERTIES,
            required: ['title'],
            additionalProperties: false,
          },
        },
        idempotencyKey: {
          type: 'string',
          maxLength: 128,
          description: 'Optional unique key to make batch creation safely retryable',
        },
      },
      required: ['tasks'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Create Tasks (Batch)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'create_natural_task',
    title: 'Create Natural Language Task (AI)',
    description:
      'Parse a natural-language sentence using Tudú AI to automatically infer emoji, list, due date/time, recurrence, and starring, then create the task.',
    inputSchema: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          maxLength: 500,
          description: 'Natural language instruction (e.g. "Pagar conta de luz amanhã às 9h na lista Casa")',
        },
        timezone: {
          type: 'string',
          default: 'America/Sao_Paulo',
          description: 'IANA timezone',
        },
        locale: {
          type: 'string',
          default: 'pt-BR',
          description: 'User locale (e.g. "pt-BR", "en-US", "es-ES", "it-IT")',
        },
        idempotencyKey: {
          type: 'string',
          maxLength: 128,
          description: 'Optional unique key to safely retry without duplicating',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Create Natural Language Task (AI)',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'update_task',
    title: 'Update Task',
    description: 'Partially update an existing task (title, description, dueDate, list, recurrence, starred, done, archived).',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'ID of the task to update' },
        title: TASK_INPUT_PROPERTIES.title,
        description: TASK_INPUT_PROPERTIES.description,
        listId: TASK_INPUT_PROPERTIES.listId,
        listName: TASK_INPUT_PROPERTIES.listName,
        dueDate: TASK_INPUT_PROPERTIES.dueDate,
        hasTime: TASK_INPUT_PROPERTIES.hasTime,
        recurrence: TASK_INPUT_PROPERTIES.recurrence,
        starred: TASK_INPUT_PROPERTIES.starred,
        done: TASK_INPUT_PROPERTIES.done,
        isArchived: { type: 'boolean', description: 'Archive or unarchive the task' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Update Task',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'complete_task',
    title: 'Complete Task',
    description: 'Mark a task as completed (or reopen it by passing done=false).',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'ID of the task to complete or reopen' },
        done: {
          type: 'boolean',
          default: true,
          description: 'true to mark completed, false to reopen',
        },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Complete Task',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'delete_task',
    title: 'Delete Task',
    description: 'Soft-delete a task by ID. The deletion syncs across Mobile and Web apps.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'ID of the task to delete' },
      },
      required: ['taskId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Delete Task',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'list_lists',
    title: 'List Lists',
    description: 'List all user task lists with pending/total counts, optionally including tasks.',
    inputSchema: {
      type: 'object',
      properties: {
        includeTasks: {
          type: 'boolean',
          default: false,
          description: 'Include active tasks inside each list',
        },
        includeArchived: {
          type: 'boolean',
          default: false,
          description: 'Include archived lists',
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: 'List Lists',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'create_list',
    title: 'Create List',
    description: 'Create a new task list in Tudú.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 100, description: 'List name (e.g. "Compras", "Trabalho")' },
        icon: { type: ['string', 'null'], description: 'Optional emoji or icon identifier' },
        color: { type: ['string', 'null'], description: 'Optional hex color (e.g. "#4F46E5")' },
        groupName: { type: ['string', 'null'], description: 'Optional folder/group name' },
        idempotencyKey: {
          type: 'string',
          maxLength: 128,
          description: 'Optional unique key to safely retry without creating duplicate lists',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Create List',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'list_counters',
    title: 'List Counters',
    description: 'List all active numeric counters (e.g. water glasses, workouts, habits).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      title: 'List Counters',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'increment_counter',
    title: 'Increment Counter',
    description: 'Increment (or decrement with a negative amount) a numeric counter by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        counterId: { type: 'string', description: 'ID of the counter' },
        delta: {
          type: 'integer',
          description: 'Delta to add (negative to subtract). Omit to increment by the counter default step.',
        },
      },
      required: ['counterId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Increment Counter',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'list_webhooks',
    title: 'List Webhooks',
    description: 'List active webhook subscriptions (task.created, task.completed, task.due_soon).',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    annotations: {
      title: 'List Webhooks',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  {
    name: 'create_webhook',
    title: 'Create Webhook',
    description:
      'Subscribe a public HTTPS URL to real-time Tudú events (task.created, task.completed, task.due_soon) signed with HMAC-SHA256.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', maxLength: 80, description: 'Friendly subscription name' },
        url: { type: 'string', maxLength: 500, description: 'Public HTTPS callback URL' },
        events: {
          type: 'array',
          items: { type: 'string', enum: ['task.created', 'task.completed', 'task.due_soon'] },
          description: 'Events to subscribe to (defaults to all 3)',
        },
      },
      required: ['name', 'url'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Create Webhook',
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'delete_webhook',
    title: 'Delete Webhook',
    description: 'Delete a webhook subscription by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        webhookId: { type: 'string', description: 'ID of the webhook subscription to delete' },
      },
      required: ['webhookId'],
      additionalProperties: false,
    },
    annotations: {
      title: 'Delete Webhook',
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
];

export const MCP_RESOURCES: McpResourceDefinition[] = [
  {
    uri: 'tudu://agenda/today',
    name: 'Today Agenda',
    description: 'Overdue and scheduled tasks for today (America/Sao_Paulo default)',
    mimeType: 'application/json',
  },
  {
    uri: 'tudu://agenda/week',
    name: 'Weekly Agenda',
    description: 'Overdue and scheduled tasks for the next 7 days',
    mimeType: 'application/json',
  },
  {
    uri: 'tudu://lists',
    name: 'User Lists',
    description: 'All active Tudú lists with pending task counts',
    mimeType: 'application/json',
  },
];

export const MCP_PROMPTS: McpPromptDefinition[] = [
  {
    name: 'daily_briefing',
    description: 'Generate a concise daily briefing of overdue and scheduled Tudú tasks.',
    arguments: [
      {
        name: 'timezone',
        description: 'IANA timezone (default: America/Sao_Paulo)',
        required: false,
      },
    ],
  },
];
