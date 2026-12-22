import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AiService } from '../ai/ai.service';
import { WebhooksService } from '../webhooks/webhooks.service';
import {
  BatchCreateTasksDto,
  CreateNaturalTaskDto,
  CreateTaskDto,
  QueryAgendaDto,
  QueryTasksDto,
  UpdateTaskDto,
} from './dto/tasks.dto';

function getTimezoneDayBoundsUtc(timeZone: string, referenceDate = new Date()): {
  startOfDayUtc: Date;
  endOfDayUtc: Date;
} {
  let tz = timeZone || 'America/Sao_Paulo';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(referenceDate);
  } catch {
    tz = 'UTC';
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(referenceDate);

  const get = (type: string) => Number(parts.find(p => p.type === type)?.value || 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const hour = get('hour') === 24 ? 0 : get('hour');
  const minute = get('minute');
  const second = get('second');

  // Offset = (wall clock as UTC) - (actual UTC epoch)
  const wallClockAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const offsetMs = wallClockAsUtcMs - Math.floor(referenceDate.getTime() / 1000) * 1000;

  const startOfDayUtc = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0) - offsetMs);
  const endOfDayUtc = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999) - offsetMs);
  return { startOfDayUtc, endOfDayUtc };
}

function parseDueDateInput(
  dueDateStr: string | null | undefined,
  explicitHasTime?: boolean,
): { dueDate: Date | null; hasTime: boolean } {
  if (!dueDateStr) {
    return { dueDate: null, hasTime: false };
  }

  const trimmed = dueDateStr.trim();
  // Date-only string YYYY-MM-DD -> store at noon UTC to avoid cross-timezone date drift
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return {
      dueDate: new Date(`${trimmed}T12:00:00.000Z`),
      hasTime: explicitHasTime ?? false,
    };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException(`Invalid dueDate format: "${dueDateStr}"`);
  }

  return {
    dueDate: parsed,
    hasTime: explicitHasTime ?? true,
  };
}

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiService,
    @Optional() private readonly webhooksService?: WebhooksService,
  ) {}

  private serializeTask(task: any) {
    return {
      id: task.id,
      title: task.title,
      label: task.title,
      description: task.description ?? null,
      done: task.done,
      starred: task.starred,
      listId: task.listId ?? null,
      listName: task.list?.name ?? null,
      dueDate: task.dueDate ? task.dueDate.toISOString() : null,
      hasTime: task.hasTime,
      recurrence: task.recurrence ?? null,
      sectionId: task.sectionId ?? null,
      order: task.order,
      isArchived: task.isArchived,
      isUnlisted: task.isUnlisted,
      createdAt: task.createdAt.toISOString(),
      updatedAt: task.updatedAt.toISOString(),
    };
  }

  private async resolveListId(
    userId: string,
    listId?: string | null,
    listName?: string,
  ): Promise<string | null> {
    if (listId) {
      const list = await this.prisma.list.findFirst({
        where: { id: listId, userId, deletedAt: null },
      });
      if (!list) {
        throw new NotFoundException(`List "${listId}" not found`);
      }
      return list.id;
    }

    if (listName && listName.trim()) {
      const cleanName = listName.trim();
      const lists = await this.prisma.list.findMany({
        where: { userId, deletedAt: null, isArchived: false },
        select: { id: true, name: true },
      });

      const lower = cleanName.toLowerCase();
      const exact = lists.find(l => l.name.trim().toLowerCase() === lower);
      if (exact) return exact.id;

      const partial = lists.find(l => l.name.toLowerCase().includes(lower));
      if (partial) return partial.id;

      throw new NotFoundException(`List named "${cleanName}" not found`);
    }

    return null;
  }

  async listTasks(userId: string, query: QueryTasksDto) {
    const where: any = {
      userId,
      deletedAt: null,
    };

    if (query.archived !== 'true') {
      where.isArchived = false;
    }

    if (query.done !== undefined) {
      where.done = query.done === 'true';
    }

    if (query.starred !== undefined) {
      where.starred = query.starred === 'true';
    }

    if (query.unlisted !== undefined) {
      where.isUnlisted = query.unlisted === 'true';
    }

    if (query.listId) {
      where.listId = query.listId;
    } else if (query.listName && query.listName.trim()) {
      where.list = {
        name: { contains: query.listName.trim(), mode: 'insensitive' },
        deletedAt: null,
      };
    }

    if (query.search && query.search.trim()) {
      const term = query.search.trim();
      where.OR = [
        { title: { contains: term, mode: 'insensitive' } },
        { description: { contains: term, mode: 'insensitive' } },
      ];
    }

    const { startOfDayUtc, endOfDayUtc } = getTimezoneDayBoundsUtc(
      query.timezone || 'America/Sao_Paulo',
    );

    if (query.due === 'none') {
      where.dueDate = null;
    } else if (query.due === 'today') {
      where.dueDate = { gte: startOfDayUtc, lte: endOfDayUtc };
    } else if (query.due === 'overdue') {
      where.dueDate = { lt: startOfDayUtc };
      if (query.done === undefined) {
        where.done = false;
      }
    } else if (query.due === 'upcoming') {
      where.dueDate = { gt: endOfDayUtc };
    } else if (query.dueFrom || query.dueTo) {
      where.dueDate = {};
      if (query.dueFrom) where.dueDate.gte = new Date(query.dueFrom);
      if (query.dueTo) where.dueDate.lte = new Date(query.dueTo);
    }

    const limit = query.limit ?? 100;

    const [tasks, total] = await Promise.all([
      this.prisma.task.findMany({
        where,
        include: { list: { select: { id: true, name: true } } },
        orderBy: [{ done: 'asc' }, { order: 'asc' }, { createdAt: 'desc' }],
        take: limit,
      }),
      this.prisma.task.count({ where }),
    ]);

    return {
      tasks: tasks.map(t => this.serializeTask(t)),
      total,
    };
  }

  async getAgenda(userId: string, query: QueryAgendaDto) {
    const range: 'today' | 'week' = query.range === 'week' ? 'week' : 'today';
    const rawTz = query.timezone || 'America/Sao_Paulo';
    let timezone = rawTz;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    } catch {
      timezone = 'UTC';
    }

    const { startOfDayUtc, endOfDayUtc } = getTimezoneDayBoundsUtc(timezone);
    const windowStart = startOfDayUtc;
    const windowEnd =
      range === 'week'
        ? new Date(endOfDayUtc.getTime() + 6 * 24 * 60 * 60 * 1000)
        : endOfDayUtc;

    const includeOverdue = query.includeOverdue !== 'false';
    const includeDone = query.includeDone === 'true';

    const scheduledWhere: any = {
      userId,
      deletedAt: null,
      isArchived: false,
      dueDate: { gte: windowStart, lte: windowEnd },
      ...(includeDone ? {} : { done: false }),
    };

    const overdueWhere: any = {
      userId,
      deletedAt: null,
      isArchived: false,
      done: false,
      dueDate: { lt: windowStart },
    };

    const [scheduledRows, overdueRows] = await Promise.all([
      this.prisma.task.findMany({
        where: scheduledWhere,
        include: { list: { select: { id: true, name: true } } },
        orderBy: [{ dueDate: 'asc' }, { order: 'asc' }, { createdAt: 'desc' }],
        take: 200,
      }),
      includeOverdue
        ? this.prisma.task.findMany({
            where: overdueWhere,
            include: { list: { select: { id: true, name: true } } },
            orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
            take: 100,
          })
        : Promise.resolve([]),
    ]);

    const overdue = overdueRows.map(t => this.serializeTask(t));
    const scheduled = scheduledRows.map(t => this.serializeTask(t));

    return {
      range,
      timezone,
      windowStart: windowStart.toISOString(),
      windowEnd: windowEnd.toISOString(),
      overdue,
      scheduled,
      counts: {
        overdue: overdue.length,
        scheduled: scheduled.length,
        total: overdue.length + scheduled.length,
      },
    };
  }

  async createTasksBatch(userId: string, dto: BatchCreateTasksDto) {
    if (!dto.tasks || dto.tasks.length === 0) {
      throw new BadRequestException('At least one task is required');
    }
    if (dto.tasks.length > 50) {
      throw new BadRequestException('At most 50 tasks can be created per batch');
    }

    // Pre-validate all list references and due dates before writing any task
    const prepared = await Promise.all(
      dto.tasks.map(async item => {
        const resolvedListId = await this.resolveListId(userId, item.listId, item.listName);
        const { dueDate, hasTime } = parseDueDateInput(item.dueDate, item.hasTime);
        return {
          id: randomUUID(),
          userId,
          listId: resolvedListId,
          isUnlisted: !resolvedListId,
          title: item.title.trim(),
          description: item.description ?? null,
          done: item.done ?? false,
          starred: item.starred ?? false,
          dueDate,
          hasTime,
          recurrence: item.recurrence ?? null,
          sectionId: item.sectionId ?? null,
          order: item.order ?? 0,
        };
      }),
    );

    const created = await this.prisma.$transaction(
      prepared.map(data =>
        this.prisma.task.create({
          data,
          include: { list: { select: { id: true, name: true } } },
        }),
      ),
    );

    const tasks = created.map(t => this.serializeTask(t));
    for (const serialized of tasks) {
      this.webhooksService?.emitTaskEvent(userId, 'task.created', serialized);
    }
    return {
      tasks,
      createdCount: tasks.length,
    };
  }

  async getTask(userId: string, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
      include: { list: { select: { id: true, name: true } } },
    });

    if (!task) {
      throw new NotFoundException(`Task "${taskId}" not found`);
    }

    return this.serializeTask(task);
  }

  async createTask(userId: string, dto: CreateTaskDto) {
    const resolvedListId = await this.resolveListId(userId, dto.listId, dto.listName);
    const { dueDate, hasTime } = parseDueDateInput(dto.dueDate, dto.hasTime);

    const task = await this.prisma.task.create({
      data: {
        id: randomUUID(),
        userId,
        listId: resolvedListId,
        isUnlisted: !resolvedListId,
        title: dto.title.trim(),
        description: dto.description ?? null,
        done: dto.done ?? false,
        starred: dto.starred ?? false,
        dueDate,
        hasTime,
        recurrence: dto.recurrence ?? null,
        sectionId: dto.sectionId ?? null,
        order: dto.order ?? 0,
      },
      include: { list: { select: { id: true, name: true } } },
    });

    const serialized = this.serializeTask(task);
    this.webhooksService?.emitTaskEvent(userId, 'task.created', serialized);
    return serialized;
  }

  async createNaturalTask(userId: string, dto: CreateNaturalTaskDto) {
    const lists = await this.prisma.list.findMany({
      where: { userId, deletedAt: null, isArchived: false },
      select: { id: true, name: true },
      take: 50,
    });

    const timezone = dto.timezone || 'America/Sao_Paulo';
    const parsedResponse = await this.aiService.parseVoiceTudu(userId, {
      transcript: dto.text,
      now: dto.now || new Date().toISOString(),
      timezone,
      locale: dto.locale || 'pt-BR',
      lists,
    });

    const parsed = parsedResponse.result;
    if (!parsed.isTask) {
      return {
        created: false,
        task: null,
        parsed,
        providerUsed: parsedResponse.providerUsed,
      };
    }

    let dueDateStr: string | null = null;
    let hasTime = false;
    if (parsed.date) {
      if (parsed.time) {
        // Compute local offset for target timezone to build an accurate ISO timestamp
        const { startOfDayUtc } = getTimezoneDayBoundsUtc(timezone, new Date(`${parsed.date}T12:00:00Z`));
        const [hours, minutes] = parsed.time.split(':').map(Number);
        const exactDate = new Date(
          startOfDayUtc.getTime() + (hours * 60 + minutes) * 60 * 1000,
        );
        dueDateStr = exactDate.toISOString();
        hasTime = true;
      } else {
        dueDateStr = parsed.date;
        hasTime = false;
      }
    }

    const task = await this.createTask(userId, {
      title: parsed.label,
      listId: parsed.listId,
      dueDate: dueDateStr,
      hasTime,
      recurrence: parsed.recurrence,
      starred: parsed.starred,
    });

    return {
      created: true,
      task,
      parsed,
      providerUsed: parsedResponse.providerUsed,
    };
  }

  async updateTask(userId: string, taskId: string, dto: UpdateTaskDto) {
    const existing = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Task "${taskId}" not found`);
    }

    const data: any = {};

    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.done !== undefined) data.done = dto.done;
    if (dto.starred !== undefined) data.starred = dto.starred;
    if (dto.recurrence !== undefined) data.recurrence = dto.recurrence;
    if (dto.sectionId !== undefined) data.sectionId = dto.sectionId;
    if (dto.order !== undefined) data.order = dto.order;
    if (dto.isArchived !== undefined) data.isArchived = dto.isArchived;

    if (dto.listId !== undefined || dto.listName !== undefined) {
      if (dto.listId === null && !dto.listName) {
        data.listId = null;
        data.isUnlisted = true;
      } else {
        const resolvedListId = await this.resolveListId(userId, dto.listId, dto.listName);
        data.listId = resolvedListId;
        data.isUnlisted = !resolvedListId;
      }
    }

    if (dto.dueDate !== undefined) {
      const parsed = parseDueDateInput(dto.dueDate, dto.hasTime);
      data.dueDate = parsed.dueDate;
      data.hasTime = parsed.hasTime;
    } else if (dto.hasTime !== undefined) {
      data.hasTime = dto.hasTime;
    }

    const updated = await this.prisma.task.update({
      where: { id: existing.id },
      data,
      include: { list: { select: { id: true, name: true } } },
    });

    const serialized = this.serializeTask(updated);
    if (!existing.done && updated.done) {
      this.webhooksService?.emitTaskEvent(userId, 'task.completed', serialized);
    }
    return serialized;
  }

  async completeTask(userId: string, taskId: string, done = true) {
    return this.updateTask(userId, taskId, { done });
  }

  async deleteTask(userId: string, taskId: string) {
    const existing = await this.prisma.task.findFirst({
      where: { id: taskId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Task "${taskId}" not found`);
    }

    const deletedAt = new Date();
    await this.prisma.task.update({
      where: { id: existing.id },
      data: { deletedAt },
    });

    return {
      deleted: true,
      id: existing.id,
      deletedAt: deletedAt.toISOString(),
    };
  }
}
