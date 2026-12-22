import { BadRequestException, Injectable, Logger, Optional } from '@nestjs/common';
import { TasksService } from '../rest/tasks.service';
import { ListsService } from '../rest/lists.service';
import { CountersService } from '../rest/counters.service';
import { IdempotencyService } from '../rest/idempotency.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import { hasRequiredScopes, TuduScope } from '../../common/scopes/scopes.constants';
import { MCP_PROMPTS, MCP_RESOURCES, MCP_TOOLS } from './mcp-tools';
import {
  DEFAULT_MCP_PROTOCOL_VERSION,
  JSON_RPC_ERROR_CODES,
  JsonRpcId,
  JsonRpcRequest,
  JsonRpcResponse,
  SUPPORTED_MCP_PROTOCOL_VERSIONS,
} from './mcp.types';

const SERVER_INFO = {
  name: 'tudu-mcp',
  title: 'Tudú MCP Server',
  version: '1.0.0',
};

const SERVER_INSTRUCTIONS = [
  'You are connected to Tudú, the user personal task, list, and counter manager.',
  'Prefer get_agenda for "today" or "this week" overviews, list_lists before creating list-specific tasks so list names match, and pass explicit ISO-8601 timestamps with timezone offsets when scheduling tasks.',
  'When creating tasks or lists that may be retried, pass a stable idempotencyKey to prevent duplicates.',
].join(' ');

@Injectable()
export class McpService {
  private readonly logger = new Logger(McpService.name);

  constructor(
    private readonly tasksService: TasksService,
    private readonly listsService: ListsService,
    private readonly countersService: CountersService,
    private readonly idempotencyService: IdempotencyService,
    @Optional() private readonly webhooksService?: WebhooksService,
  ) {}

  getServerInfoSummary() {
    return {
      server: SERVER_INFO,
      protocolVersions: [...SUPPORTED_MCP_PROTOCOL_VERSIONS],
      transport: 'streamable-http',
      endpoint: '/mcp',
      authentication: {
        oauth2: {
          protectedResourceMetadata: '/.well-known/oauth-protected-resource',
          authorizationServerMetadata: '/.well-known/oauth-authorization-server',
          dynamicClientRegistration: '/oauth/register',
          scopes: ['tasks:read', 'tasks:write'],
        },
        supported: [
          'OAuth 2.0 (Authorization Code + PKCE + Dynamic Client Registration)',
          'Authorization: Bearer tudu_pat_...',
          'X-API-Key: tudu_pat_...',
        ],
        connectGuide: 'https://tudu-web.web.app/connect',
        note: 'Connect with one click via OAuth 2.0 in MCP clients (e.g. Muse), or generate a revocable Personal API Token in Tudú Settings -> API Tokens.',
      },
      tools: MCP_TOOLS.map(t => ({
        name: t.name,
        description: t.description,
        readOnly: Boolean(t.annotations?.readOnlyHint),
      })),
      resources: MCP_RESOURCES.map(r => r.uri),
    };
  }

  private buildError(
    id: JsonRpcId,
    code: number,
    message: string,
    data?: unknown,
  ): JsonRpcResponse {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code,
        message,
        ...(data !== undefined ? { data } : {}),
      },
    };
  }

  private buildResult(id: JsonRpcId, result: unknown): JsonRpcResponse {
    return {
      jsonrpc: '2.0',
      id,
      result,
    };
  }

  async handleRpcBody(
    userId: string,
    body: unknown,
    grantedScopes: string[] = ['*'],
  ): Promise<{ responses: JsonRpcResponse | JsonRpcResponse[] | null; protocolVersion: string }> {
    let negotiatedVersion: string = DEFAULT_MCP_PROTOCOL_VERSION;

    if (Array.isArray(body)) {
      if (body.length === 0) {
        return {
          responses: this.buildError(
            null,
            JSON_RPC_ERROR_CODES.INVALID_REQUEST,
            'Empty JSON-RPC batch request',
          ),
          protocolVersion: negotiatedVersion,
        };
      }

      const results: JsonRpcResponse[] = [];
      for (const item of body) {
        const res = await this.handleSingleMessage(userId, item, grantedScopes, v => {
          negotiatedVersion = v;
        });
        if (res) {
          results.push(res);
        }
      }

      return {
        responses: results.length > 0 ? results : null,
        protocolVersion: negotiatedVersion,
      };
    }

    const res = await this.handleSingleMessage(userId, body, grantedScopes, v => {
      negotiatedVersion = v;
    });
    return {
      responses: res,
      protocolVersion: negotiatedVersion,
    };
  }

  private async handleSingleMessage(
    userId: string,
    raw: unknown,
    grantedScopes: string[],
    onNegotiateVersion: (version: string) => void,
  ): Promise<JsonRpcResponse | null> {
    if (!raw || typeof raw !== 'object') {
      return this.buildError(
        null,
        JSON_RPC_ERROR_CODES.INVALID_REQUEST,
        'Invalid JSON-RPC request object',
      );
    }

    const req = raw as JsonRpcRequest;
    const isNotification = req.id === undefined;
    const id: JsonRpcId = req.id ?? null;

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string' || !req.method) {
      return isNotification
        ? null
        : this.buildError(id, JSON_RPC_ERROR_CODES.INVALID_REQUEST, 'Invalid JSON-RPC 2.0 payload');
    }

    // Standard JSON-RPC notifications (no response expected -> HTTP 202)
    if (req.method.startsWith('notifications/')) {
      return null;
    }

    try {
      switch (req.method) {
        case 'initialize': {
          const requestedVersion = req.params?.protocolVersion;
          const protocolVersion =
            typeof requestedVersion === 'string' &&
            (SUPPORTED_MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
              ? requestedVersion
              : DEFAULT_MCP_PROTOCOL_VERSION;
          onNegotiateVersion(protocolVersion);

          return this.buildResult(id, {
            protocolVersion,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
            },
            serverInfo: SERVER_INFO,
            instructions: SERVER_INSTRUCTIONS,
          });
        }

        case 'ping':
          return this.buildResult(id, {});

        case 'tools/list':
          return this.buildResult(id, { tools: MCP_TOOLS });

        case 'tools/call': {
          const toolName = req.params?.name;
          const args = req.params?.arguments ?? {};
          if (typeof toolName !== 'string' || !toolName) {
            return this.buildError(
              id,
              JSON_RPC_ERROR_CODES.INVALID_PARAMS,
              'Missing required parameter: name',
            );
          }
          if (typeof args !== 'object' || Array.isArray(args)) {
            return this.buildError(
              id,
              JSON_RPC_ERROR_CODES.INVALID_PARAMS,
              'Tool arguments must be a JSON object',
            );
          }

          const toolResult = await this.executeToolCall(userId, toolName, args, grantedScopes);
          return this.buildResult(id, toolResult);
        }

        case 'resources/list':
          return this.buildResult(id, { resources: MCP_RESOURCES });

        case 'resources/read': {
          const uri = req.params?.uri;
          if (typeof uri !== 'string' || !uri) {
            return this.buildError(
              id,
              JSON_RPC_ERROR_CODES.INVALID_PARAMS,
              'Missing required parameter: uri',
            );
          }
          if (!hasRequiredScopes(grantedScopes, ['tasks:read'])) {
            return this.buildError(
              id,
              JSON_RPC_ERROR_CODES.INVALID_REQUEST,
              'Insufficient scope: requires "tasks:read"',
            );
          }
          const resource = await this.readResource(userId, uri);
          return this.buildResult(id, resource);
        }

        case 'prompts/list':
          return this.buildResult(id, { prompts: MCP_PROMPTS });

        case 'prompts/get': {
          const promptName = req.params?.name;
          const promptArgs = req.params?.arguments ?? {};
          if (promptName !== 'daily_briefing') {
            return this.buildError(
              id,
              JSON_RPC_ERROR_CODES.INVALID_PARAMS,
              `Unknown prompt: "${promptName}"`,
            );
          }
          if (!hasRequiredScopes(grantedScopes, ['tasks:read'])) {
            return this.buildError(
              id,
              JSON_RPC_ERROR_CODES.INVALID_REQUEST,
              'Insufficient scope: requires "tasks:read"',
            );
          }
          const timezone =
            typeof promptArgs.timezone === 'string' && promptArgs.timezone.trim()
              ? promptArgs.timezone.trim()
              : 'America/Sao_Paulo';
          const agenda = await this.tasksService.getAgenda(userId, {
            range: 'today',
            timezone,
            includeOverdue: 'true',
            includeDone: 'false',
          });
          return this.buildResult(id, {
            description: 'Daily Tudú briefing with overdue and scheduled tasks',
            messages: [
              {
                role: 'user',
                content: {
                  type: 'text',
                  text: `Summarize my Tudú agenda for today (${timezone}) in a concise, prioritized action list.\n\nData:\n${JSON.stringify(agenda, null, 2)}`,
                },
              },
            ],
          });
        }

        default:
          return isNotification
            ? null
            : this.buildError(
                id,
                JSON_RPC_ERROR_CODES.METHOD_NOT_FOUND,
                `Method not found: ${req.method}`,
              );
      }
    } catch (err: any) {
      this.logger.warn(`MCP error on ${req.method}: ${err?.message || err}`);
      if (isNotification) return null;
      return this.buildError(
        id,
        JSON_RPC_ERROR_CODES.INTERNAL_ERROR,
        err?.message || 'Internal MCP server error',
      );
    }
  }

  private async readResource(userId: string, uri: string) {
    if (uri === 'tudu://agenda/today') {
      const data = await this.tasksService.getAgenda(userId, {
        range: 'today',
        timezone: 'America/Sao_Paulo',
        includeOverdue: 'true',
      });
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    }

    if (uri === 'tudu://agenda/week') {
      const data = await this.tasksService.getAgenda(userId, {
        range: 'week',
        timezone: 'America/Sao_Paulo',
        includeOverdue: 'true',
      });
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    }

    if (uri === 'tudu://lists') {
      const data = await this.listsService.listLists(userId, {
        includeTasks: 'false',
        includeArchived: 'false',
      });
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(data, null, 2),
          },
        ],
      };
    }

    throw new BadRequestException(`Unknown resource URI: "${uri}"`);
  }

  private formatToolSuccess(data: Record<string, any>) {
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(data, null, 2),
        },
      ],
      structuredContent: data,
      isError: false,
    };
  }

  private formatToolError(message: string) {
    return {
      content: [
        {
          type: 'text',
          text: message,
        },
      ],
      isError: true,
    };
  }

  private requireNonEmptyString(value: unknown, fieldName: string): string {
    if (typeof value !== 'string' || !value.trim()) {
      throw new BadRequestException(`Parameter "${fieldName}" must be a non-empty string`);
    }
    return value.trim();
  }

  private async executeToolCall(
    userId: string,
    toolName: string,
    args: Record<string, any>,
    grantedScopes: string[] = ['*'],
  ) {
    const toolDef = MCP_TOOLS.find(t => t.name === toolName);
    if (!toolDef) {
      return this.formatToolError(`Unknown tool "${toolName}"`);
    }

    const requiredScope: TuduScope = toolDef.annotations?.readOnlyHint
      ? 'tasks:read'
      : 'tasks:write';
    if (!hasRequiredScopes(grantedScopes, [requiredScope])) {
      return this.formatToolError(
        `Insufficient scope for tool "${toolName}": requires "${requiredScope}"`,
      );
    }

    try {
      switch (toolName) {
        case 'get_agenda': {
          const data = await this.tasksService.getAgenda(userId, {
            range: args.range === 'week' ? 'week' : 'today',
            timezone: typeof args.timezone === 'string' ? args.timezone : 'America/Sao_Paulo',
            includeOverdue: args.includeOverdue === false ? 'false' : 'true',
            includeDone: args.includeDone === true ? 'true' : 'false',
          });
          return this.formatToolSuccess(data);
        }

        case 'list_tasks': {
          const data = await this.tasksService.listTasks(userId, {
            listId: typeof args.listId === 'string' ? args.listId : undefined,
            listName: typeof args.listName === 'string' ? args.listName : undefined,
            due: ['today', 'overdue', 'upcoming', 'none'].includes(args.due)
              ? args.due
              : undefined,
            dueFrom: typeof args.dueFrom === 'string' ? args.dueFrom : undefined,
            dueTo: typeof args.dueTo === 'string' ? args.dueTo : undefined,
            done: typeof args.done === 'boolean' ? String(args.done) as 'true' | 'false' : undefined,
            starred:
              typeof args.starred === 'boolean'
                ? (String(args.starred) as 'true' | 'false')
                : undefined,
            unlisted:
              typeof args.unlisted === 'boolean'
                ? (String(args.unlisted) as 'true' | 'false')
                : undefined,
            archived:
              typeof args.archived === 'boolean'
                ? (String(args.archived) as 'true' | 'false')
                : undefined,
            search: typeof args.search === 'string' ? args.search : undefined,
            timezone: typeof args.timezone === 'string' ? args.timezone : undefined,
            limit: typeof args.limit === 'number' ? Math.min(Math.max(1, args.limit), 500) : 100,
          });
          return this.formatToolSuccess(data);
        }

        case 'search_tasks': {
          const query = this.requireNonEmptyString(args.query, 'query');
          const data = await this.tasksService.listTasks(userId, {
            search: query,
            listName: typeof args.listName === 'string' ? args.listName : undefined,
            done: args.includeDone === false ? 'false' : undefined,
            limit: typeof args.limit === 'number' ? Math.min(Math.max(1, args.limit), 200) : 50,
          });
          return this.formatToolSuccess(data);
        }

        case 'create_task': {
          const title = this.requireNonEmptyString(args.title, 'title');
          const dto = {
            title,
            description: args.description,
            listId: args.listId,
            listName: args.listName,
            dueDate: args.dueDate,
            hasTime: args.hasTime,
            recurrence: args.recurrence,
            starred: args.starred,
            done: args.done,
          };
          const { data, replayed } = await this.idempotencyService.execute({
            userId,
            key: args.idempotencyKey,
            method: 'MCP',
            path: 'create_task',
            payload: dto,
            handler: () => this.tasksService.createTask(userId, dto),
          });
          return this.formatToolSuccess(replayed ? { ...data, idempotencyReplayed: true } : data);
        }

        case 'create_tasks': {
          if (!Array.isArray(args.tasks) || args.tasks.length === 0) {
            throw new BadRequestException('Parameter "tasks" must be a non-empty array');
          }
          const sanitizedTasks = args.tasks.map((item: any, idx: number) => ({
            title: this.requireNonEmptyString(item?.title, `tasks[${idx}].title`),
            description: item?.description,
            listId: item?.listId,
            listName: item?.listName,
            dueDate: item?.dueDate,
            hasTime: item?.hasTime,
            recurrence: item?.recurrence,
            starred: item?.starred,
            done: item?.done,
          }));
          const dto = { tasks: sanitizedTasks };
          const { data, replayed } = await this.idempotencyService.execute({
            userId,
            key: args.idempotencyKey,
            method: 'MCP',
            path: 'create_tasks',
            payload: dto,
            handler: () => this.tasksService.createTasksBatch(userId, dto),
          });
          return this.formatToolSuccess(replayed ? { ...data, idempotencyReplayed: true } : data);
        }

        case 'create_natural_task': {
          const text = this.requireNonEmptyString(args.text, 'text');
          const dto = {
            text,
            timezone: typeof args.timezone === 'string' ? args.timezone : 'America/Sao_Paulo',
            locale: typeof args.locale === 'string' ? args.locale : 'pt-BR',
          };
          const { data, replayed } = await this.idempotencyService.execute({
            userId,
            key: args.idempotencyKey,
            method: 'MCP',
            path: 'create_natural_task',
            payload: dto,
            handler: () => this.tasksService.createNaturalTask(userId, dto),
          });
          return this.formatToolSuccess(replayed ? { ...data, idempotencyReplayed: true } : data);
        }

        case 'update_task': {
          const taskId = this.requireNonEmptyString(args.taskId, 'taskId');
          const { taskId: _ignored, ...updateFields } = args;
          const data = await this.tasksService.updateTask(userId, taskId, updateFields);
          return this.formatToolSuccess(data);
        }

        case 'complete_task': {
          const taskId = this.requireNonEmptyString(args.taskId, 'taskId');
          const done = args.done !== undefined ? Boolean(args.done) : true;
          const data = await this.tasksService.completeTask(userId, taskId, done);
          return this.formatToolSuccess(data);
        }

        case 'delete_task': {
          const taskId = this.requireNonEmptyString(args.taskId, 'taskId');
          const data = await this.tasksService.deleteTask(userId, taskId);
          return this.formatToolSuccess(data);
        }

        case 'list_lists': {
          const data = await this.listsService.listLists(userId, {
            includeTasks: args.includeTasks === true ? 'true' : 'false',
            includeArchived: args.includeArchived === true ? 'true' : 'false',
          });
          return this.formatToolSuccess(data);
        }

        case 'create_list': {
          const name = this.requireNonEmptyString(args.name, 'name');
          const dto = {
            name,
            icon: args.icon,
            color: args.color,
            groupName: args.groupName,
          };
          const { data, replayed } = await this.idempotencyService.execute({
            userId,
            key: args.idempotencyKey,
            method: 'MCP',
            path: 'create_list',
            payload: dto,
            handler: () => this.listsService.createList(userId, dto),
          });
          return this.formatToolSuccess(replayed ? { ...data, idempotencyReplayed: true } : data);
        }

        case 'list_counters': {
          const data = await this.countersService.listCounters(userId);
          return this.formatToolSuccess(data);
        }

        case 'increment_counter': {
          const counterId = this.requireNonEmptyString(args.counterId, 'counterId');
          const rawDelta =
            typeof args.delta === 'number'
              ? args.delta
              : typeof args.amount === 'number'
                ? args.amount
                : undefined;
          const data = await this.countersService.incrementCounter(userId, counterId, {
            delta: rawDelta,
          });
          return this.formatToolSuccess(data);
        }

        case 'list_webhooks': {
          if (!this.webhooksService) {
            return this.formatToolError('Webhooks service is unavailable');
          }
          const data = await this.webhooksService.listWebhooks(userId);
          return this.formatToolSuccess(data);
        }

        case 'create_webhook': {
          if (!this.webhooksService) {
            return this.formatToolError('Webhooks service is unavailable');
          }
          const name = this.requireNonEmptyString(args.name, 'name');
          const url = this.requireNonEmptyString(args.url, 'url');
          const data = await this.webhooksService.createWebhook(userId, {
            name,
            url,
            events: Array.isArray(args.events) ? args.events : undefined,
          });
          return this.formatToolSuccess(data);
        }

        case 'delete_webhook': {
          if (!this.webhooksService) {
            return this.formatToolError('Webhooks service is unavailable');
          }
          const webhookId = this.requireNonEmptyString(args.webhookId, 'webhookId');
          const data = await this.webhooksService.deleteWebhook(userId, webhookId);
          return this.formatToolSuccess(data);
        }

        default:
          return this.formatToolError(`Unhandled tool "${toolName}"`);
      }
    } catch (err: any) {
      return this.formatToolError(err?.message || `Tool "${toolName}" failed`);
    }
  }
}
