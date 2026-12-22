import { NotFoundException } from '@nestjs/common';
import { McpService } from './mcp.service';
import { TasksService } from '../rest/tasks.service';
import { ListsService } from '../rest/lists.service';
import { CountersService } from '../rest/counters.service';
import { IdempotencyService } from '../rest/idempotency.service';
import { MCP_TOOLS } from './mcp-tools';

describe('McpService (Hosted MCP Server)', () => {
  let mcpService: McpService;
  let mockTasks: jest.Mocked<Partial<TasksService>>;
  let mockLists: jest.Mocked<Partial<ListsService>>;
  let mockCounters: jest.Mocked<Partial<CountersService>>;
  let mockIdempotency: jest.Mocked<Partial<IdempotencyService>>;

  beforeEach(() => {
    mockTasks = {
      getAgenda: jest.fn(),
      listTasks: jest.fn(),
      createTask: jest.fn(),
      createTasksBatch: jest.fn(),
      createNaturalTask: jest.fn(),
      updateTask: jest.fn(),
      completeTask: jest.fn(),
      deleteTask: jest.fn(),
    };
    mockLists = {
      listLists: jest.fn(),
      createList: jest.fn(),
    };
    mockCounters = {
      listCounters: jest.fn(),
      incrementCounter: jest.fn(),
    };
    mockIdempotency = {
      execute: jest.fn(async ({ handler }: any) => ({
        data: await handler(),
        replayed: false,
      })),
    };

    mcpService = new McpService(
      mockTasks as unknown as TasksService,
      mockLists as unknown as ListsService,
      mockCounters as unknown as CountersService,
      mockIdempotency as unknown as IdempotencyService,
    );
  });

  it('negotiates protocol version and returns capabilities on initialize', async () => {
    const { responses, protocolVersion } = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        clientInfo: { name: 'muse-client', version: '1.0.0' },
      },
    });

    expect(protocolVersion).toBe('2025-06-18');
    expect((responses as any).result.protocolVersion).toBe('2025-06-18');
    expect((responses as any).result.serverInfo.name).toBe('tudu-mcp');
    expect((responses as any).result.capabilities.tools).toBeDefined();
  });

  it('returns null (HTTP 202) for notifications/initialized', async () => {
    const { responses } = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      method: 'notifications/initialized',
    });

    expect(responses).toBeNull();
  });

  it('lists all semantic MCP tools on tools/list', async () => {
    const { responses } = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 'req-tools',
      method: 'tools/list',
    });

    const tools = (responses as any).result.tools;
    expect(tools).toHaveLength(MCP_TOOLS.length);
    const names = tools.map((t: any) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'get_agenda',
        'list_tasks',
        'search_tasks',
        'create_task',
        'create_tasks',
        'create_natural_task',
        'update_task',
        'complete_task',
        'delete_task',
        'list_lists',
        'create_list',
        'list_counters',
        'increment_counter',
      ]),
    );
  });

  it('executes get_agenda and returns structuredContent + JSON text', async () => {
    (mockTasks.getAgenda as jest.Mock).mockResolvedValue({
      range: 'today',
      timezone: 'America/Sao_Paulo',
      windowStart: '2026-12-22T03:00:00.000Z',
      windowEnd: '2026-12-23T02:59:59.999Z',
      overdue: [],
      scheduled: [{ id: 't1', title: '🎯 Daily standup' }],
      counts: { overdue: 0, scheduled: 1, total: 1 },
    });

    const { responses } = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'get_agenda',
        arguments: { range: 'today', timezone: 'America/Sao_Paulo' },
      },
    });

    expect((responses as any).result.isError).toBe(false);
    expect((responses as any).result.structuredContent.counts.scheduled).toBe(1);
    expect(mockTasks.getAgenda).toHaveBeenCalledWith('user-1', {
      range: 'today',
      timezone: 'America/Sao_Paulo',
      includeOverdue: 'true',
      includeDone: 'false',
    });
  });

  it('executes create_task with idempotencyKey and marks replay flag', async () => {
    (mockIdempotency.execute as jest.Mock).mockResolvedValueOnce({
      data: { id: 't-replay', title: '🛒 Café' },
      replayed: true,
    });

    const { responses } = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'create_task',
        arguments: { title: '🛒 Café', idempotencyKey: 'muse-1' },
      },
    });

    expect((responses as any).result.isError).toBe(false);
    expect((responses as any).result.structuredContent.idempotencyReplayed).toBe(true);
    expect(mockIdempotency.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        key: 'muse-1',
        method: 'MCP',
        path: 'create_task',
      }),
    );
  });

  it('executes create_tasks batch and complete_task', async () => {
    (mockTasks.createTasksBatch as jest.Mock).mockResolvedValue({
      tasks: [{ id: 't1', title: 'A' }, { id: 't2', title: 'B' }],
      createdCount: 2,
    });
    (mockTasks.completeTask as jest.Mock).mockResolvedValue({
      id: 't1',
      done: true,
    });

    const { responses } = await mcpService.handleRpcBody('user-1', [
      {
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: {
          name: 'create_tasks',
          arguments: { tasks: [{ title: 'A' }, { title: 'B' }] },
        },
      },
      {
        jsonrpc: '2.0',
        id: 11,
        method: 'tools/call',
        params: {
          name: 'complete_task',
          arguments: { taskId: 't1' },
        },
      },
    ]);

    expect(Array.isArray(responses)).toBe(true);
    expect((responses as any)[0].result.structuredContent.createdCount).toBe(2);
    expect((responses as any)[1].result.structuredContent.done).toBe(true);
  });

  it('returns MCP tool error (isError: true) when service throws NotFoundException', async () => {
    (mockTasks.deleteTask as jest.Mock).mockRejectedValue(
      new NotFoundException('Task "missing" not found'),
    );

    const { responses } = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'delete_task',
        arguments: { taskId: 'missing' },
      },
    });

    expect((responses as any).error).toBeUndefined();
    expect((responses as any).result.isError).toBe(true);
    expect((responses as any).result.content[0].text).toContain('Task "missing" not found');
  });

  it('reads tudu://lists resource and daily_briefing prompt', async () => {
    (mockLists.listLists as jest.Mock).mockResolvedValue({ lists: [{ id: 'l1', name: 'Casa' }], total: 1 });
    (mockTasks.getAgenda as jest.Mock).mockResolvedValue({
      range: 'today',
      timezone: 'America/Sao_Paulo',
      overdue: [],
      scheduled: [],
      counts: { overdue: 0, scheduled: 0, total: 0 },
    });

    const resRead = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 5,
      method: 'resources/read',
      params: { uri: 'tudu://lists' },
    });
    expect((resRead.responses as any).result.contents[0].uri).toBe('tudu://lists');

    const promptGet = await mcpService.handleRpcBody('user-1', {
      jsonrpc: '2.0',
      id: 6,
      method: 'prompts/get',
      params: { name: 'daily_briefing' },
    });
    expect((promptGet.responses as any).result.messages[0].role).toBe('user');
  });

  it('enforces tasks:write scope on write tools when token only has tasks:read', async () => {
    const res = await mcpService.handleRpcBody(
      'user-1',
      {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'create_task',
          arguments: { title: 'Should be blocked' },
        },
      },
      ['tasks:read'],
    );

    expect((res.responses as any).result.isError).toBe(true);
    expect((res.responses as any).result.content[0].text).toContain('requires "tasks:write"');
    expect(mockTasks.createTask).not.toHaveBeenCalled();
  });
});
