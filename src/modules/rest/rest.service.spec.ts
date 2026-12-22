import { NotFoundException } from '@nestjs/common';
import { TasksService } from './tasks.service';
import { ListsService } from './lists.service';
import { CountersService } from './counters.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService } from '../ai/ai.service';

describe('REST Services (Tasks, Lists, Counters)', () => {
  let tasksService: TasksService;
  let listsService: ListsService;
  let countersService: CountersService;
  let mockPrisma: any;
  let mockAi: any;

  const now = new Date('2026-12-21T20:00:00Z');

  beforeEach(() => {
    mockPrisma = {
      task: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        count: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      list: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      counter: {
        findMany: jest.fn(),
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      $transaction: jest.fn(ops => Promise.all(ops)),
    };
    mockAi = {
      parseVoiceTudu: jest.fn(),
    };

    tasksService = new TasksService(mockPrisma as PrismaService, mockAi as AiService);
    listsService = new ListsService(mockPrisma as PrismaService);
    countersService = new CountersService(mockPrisma as PrismaService);
  });

  describe('TasksService', () => {
    it('should resolve listName case-insensitively when creating a task', async () => {
      mockPrisma.list.findMany.mockResolvedValue([
        { id: 'list-compras', name: '🛒 Compras' },
      ]);
      mockPrisma.task.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          ...data,
          list: { id: 'list-compras', name: '🛒 Compras' },
          createdAt: now,
          updatedAt: now,
        }),
      );

      const task = await tasksService.createTask('user-1', {
        title: '☕ Café',
        listName: 'compras',
        dueDate: '2026-12-22',
      });

      expect(task.listId).toBe('list-compras');
      expect(task.listName).toBe('🛒 Compras');
      expect(task.isUnlisted).toBe(false);
      expect(task.hasTime).toBe(false);
    });

    it('should create natural language task using AiService', async () => {
      mockPrisma.list.findMany.mockResolvedValue([{ id: 'list-casa', name: 'Casa' }]);
      mockAi.parseVoiceTudu.mockResolvedValue({
        providerUsed: 'deepseek',
        result: {
          isTask: true,
          label: '💡 Pagar conta de luz',
          listId: 'list-casa',
          date: '2026-12-22',
          time: '09:00',
          recurrence: null,
          starred: true,
        },
      });
      mockPrisma.list.findFirst.mockResolvedValue({ id: 'list-casa', name: 'Casa' });
      mockPrisma.task.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          ...data,
          list: { id: 'list-casa', name: 'Casa' },
          createdAt: now,
          updatedAt: now,
        }),
      );

      const res = await tasksService.createNaturalTask('user-1', {
        text: 'Pagar conta de luz amanhã às 9h na lista Casa urgente',
      });

      expect(res.created).toBe(true);
      expect(res.providerUsed).toBe('deepseek');
      expect(res.task?.title).toBe('💡 Pagar conta de luz');
      expect(res.task?.hasTime).toBe(true);
      expect(res.task?.starred).toBe(true);
    });

    it('should soft-delete a task', async () => {
      mockPrisma.task.findFirst.mockResolvedValue({ id: 'task-1', userId: 'user-1' });
      mockPrisma.task.update.mockResolvedValue({});

      const res = await tasksService.deleteTask('user-1', 'task-1');
      expect(res.deleted).toBe(true);
      expect(mockPrisma.task.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'task-1' },
          data: expect.objectContaining({ deletedAt: expect.any(Date) }),
        }),
      );
    });

    it('should return timezone-aware agenda separating overdue and scheduled tasks', async () => {
      mockPrisma.task.findMany
        .mockResolvedValueOnce([
          {
            id: 't-today',
            title: '📞 Reunião 14h',
            description: null,
            done: false,
            starred: true,
            listId: null,
            list: null,
            dueDate: now,
            hasTime: true,
            recurrence: null,
            sectionId: null,
            order: 0,
            isArchived: false,
            isUnlisted: true,
            createdAt: now,
            updatedAt: now,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: 't-late',
            title: '💸 Pagar boleto',
            description: null,
            done: false,
            starred: false,
            listId: null,
            list: null,
            dueDate: new Date('2026-12-19T12:00:00Z'),
            hasTime: false,
            recurrence: null,
            sectionId: null,
            order: 0,
            isArchived: false,
            isUnlisted: true,
            createdAt: now,
            updatedAt: now,
          },
        ]);

      const agenda = await tasksService.getAgenda('user-1', {
        range: 'week',
        timezone: 'America/Sao_Paulo',
      });

      expect(agenda.range).toBe('week');
      expect(agenda.timezone).toBe('America/Sao_Paulo');
      expect(agenda.scheduled).toHaveLength(1);
      expect(agenda.overdue).toHaveLength(1);
      expect(agenda.counts).toEqual({ overdue: 1, scheduled: 1, total: 2 });
    });

    it('should create tasks in atomic batch resolving list names', async () => {
      mockPrisma.list.findMany.mockResolvedValue([{ id: 'list-work', name: 'Trabalho' }]);
      mockPrisma.task.create.mockImplementation(({ data }: any) =>
        Promise.resolve({
          ...data,
          list: data.listId ? { id: 'list-work', name: 'Trabalho' } : null,
          createdAt: now,
          updatedAt: now,
        }),
      );

      const batch = await tasksService.createTasksBatch('user-1', {
        tasks: [
          { title: 'Revisar PR', listName: 'trabalho', starred: true },
          { title: 'Comprar leite', dueDate: '2026-12-23' },
        ],
      });

      expect(batch.createdCount).toBe(2);
      expect(batch.tasks[0].listId).toBe('list-work');
      expect(batch.tasks[1].isUnlisted).toBe(true);
      expect(mockPrisma.$transaction).toHaveBeenCalled();
    });
  });

  describe('ListsService', () => {
    it('should soft-delete list and its tasks transactionally', async () => {
      mockPrisma.list.findFirst.mockResolvedValue({ id: 'list-1', userId: 'user-1' });
      mockPrisma.list.update.mockResolvedValue({});
      mockPrisma.task.updateMany.mockResolvedValue({ count: 3 });

      const res = await listsService.deleteList('user-1', 'list-1');
      expect(res.deleted).toBe(true);
      expect(mockPrisma.$transaction).toHaveBeenCalled();
    });

    it('should throw NotFoundException when list does not exist', async () => {
      mockPrisma.list.findFirst.mockResolvedValue(null);
      await expect(listsService.getList('user-1', 'nope')).rejects.toThrow(NotFoundException);
    });
  });

  describe('CountersService', () => {
    it('should increment counter by step when delta is omitted', async () => {
      mockPrisma.counter.findFirst.mockResolvedValue({
        id: 'cnt-1',
        userId: 'user-1',
        name: '💧 Água',
        count: 3,
        step: 2,
      });
      mockPrisma.counter.update.mockResolvedValue({
        id: 'cnt-1',
        name: '💧 Água',
        count: 5,
        step: 2,
        color: null,
        icon: '💧',
        order: 0,
        createdAt: now,
        updatedAt: now,
      });

      const res = await countersService.incrementCounter('user-1', 'cnt-1', {});
      expect(res.count).toBe(5);
      expect(mockPrisma.counter.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { count: { increment: 2 } },
        }),
      );
    });
  });
});
