import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateListDto, QueryListsDto, UpdateListDto } from './dto/lists.dto';

@Injectable()
export class ListsService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeList(list: any, includeTasks = false) {
    const tasks = Array.isArray(list.tasks) ? list.tasks : undefined;
    const pendingTasksCount = tasks
      ? tasks.filter((t: any) => !t.done).length
      : list._count?.tasks ?? 0;
    const totalTasksCount = tasks ? tasks.length : list._count?.tasks ?? 0;

    return {
      id: list.id,
      name: list.name,
      label: list.name,
      color: list.color ?? null,
      icon: list.icon ?? null,
      groupName: list.groupName ?? null,
      sections: list.sections ?? null,
      orderingPrompt: list.orderingPrompt ?? null,
      order: list.order,
      isArchived: list.isArchived,
      pendingTasksCount,
      totalTasksCount,
      ...(includeTasks && tasks
        ? {
            tasks: tasks.map((t: any) => ({
              id: t.id,
              title: t.title,
              label: t.title,
              description: t.description ?? null,
              done: t.done,
              starred: t.starred,
              dueDate: t.dueDate ? t.dueDate.toISOString() : null,
              hasTime: t.hasTime,
              recurrence: t.recurrence ?? null,
              sectionId: t.sectionId ?? null,
              order: t.order,
              createdAt: t.createdAt.toISOString(),
              updatedAt: t.updatedAt.toISOString(),
            })),
          }
        : {}),
      createdAt: list.createdAt.toISOString(),
      updatedAt: list.updatedAt.toISOString(),
    };
  }

  async listLists(userId: string, query: QueryListsDto) {
    const includeTasks = query.includeTasks === 'true';
    const where: any = {
      userId,
      deletedAt: null,
    };

    if (query.includeArchived !== 'true') {
      where.isArchived = false;
    }

    const lists = await this.prisma.list.findMany({
      where,
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      include: {
        tasks: {
          where: { deletedAt: null, isArchived: false },
          orderBy: [{ done: 'asc' }, { order: 'asc' }, { createdAt: 'desc' }],
        },
      },
    });

    return {
      lists: lists.map(l => this.serializeList(l, includeTasks)),
      total: lists.length,
    };
  }

  async getList(userId: string, listId: string) {
    const list = await this.prisma.list.findFirst({
      where: { id: listId, userId, deletedAt: null },
      include: {
        tasks: {
          where: { deletedAt: null, isArchived: false },
          orderBy: [{ done: 'asc' }, { order: 'asc' }, { createdAt: 'desc' }],
        },
      },
    });

    if (!list) {
      throw new NotFoundException(`List "${listId}" not found`);
    }

    return this.serializeList(list, true);
  }

  async createList(userId: string, dto: CreateListDto) {
    const list = await this.prisma.list.create({
      data: {
        id: randomUUID(),
        userId,
        name: dto.name.trim(),
        color: dto.color ?? null,
        icon: dto.icon ?? null,
        groupName: dto.groupName ?? null,
        sections: dto.sections ?? undefined,
        orderingPrompt: dto.orderingPrompt ?? null,
        order: dto.order ?? 0,
      },
      include: { tasks: true },
    });

    return this.serializeList(list, false);
  }

  async updateList(userId: string, listId: string, dto: UpdateListDto) {
    const existing = await this.prisma.list.findFirst({
      where: { id: listId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`List "${listId}" not found`);
    }

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.color !== undefined) data.color = dto.color;
    if (dto.icon !== undefined) data.icon = dto.icon;
    if (dto.groupName !== undefined) data.groupName = dto.groupName;
    if (dto.sections !== undefined) data.sections = dto.sections;
    if (dto.orderingPrompt !== undefined) data.orderingPrompt = dto.orderingPrompt;
    if (dto.order !== undefined) data.order = dto.order;
    if (dto.isArchived !== undefined) data.isArchived = dto.isArchived;

    const updated = await this.prisma.list.update({
      where: { id: existing.id },
      data,
      include: {
        tasks: {
          where: { deletedAt: null, isArchived: false },
        },
      },
    });

    return this.serializeList(updated, false);
  }

  async deleteList(userId: string, listId: string) {
    const existing = await this.prisma.list.findFirst({
      where: { id: listId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`List "${listId}" not found`);
    }

    const deletedAt = new Date();
    await this.prisma.$transaction([
      this.prisma.list.update({
        where: { id: existing.id },
        data: { deletedAt },
      }),
      this.prisma.task.updateMany({
        where: { listId: existing.id, userId, deletedAt: null },
        data: { deletedAt },
      }),
    ]);

    return {
      deleted: true,
      id: existing.id,
      deletedAt: deletedAt.toISOString(),
    };
  }
}
