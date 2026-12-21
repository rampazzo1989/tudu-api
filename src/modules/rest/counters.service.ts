import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateCounterDto, IncrementCounterDto, UpdateCounterDto } from './dto/counters.dto';

@Injectable()
export class CountersService {
  constructor(private readonly prisma: PrismaService) {}

  private serializeCounter(counter: any) {
    return {
      id: counter.id,
      name: counter.name,
      title: counter.name,
      count: counter.count,
      value: counter.count,
      step: counter.step,
      pace: counter.step,
      color: counter.color ?? null,
      icon: counter.icon ?? null,
      order: counter.order,
      createdAt: counter.createdAt.toISOString(),
      updatedAt: counter.updatedAt.toISOString(),
    };
  }

  async listCounters(userId: string) {
    const counters = await this.prisma.counter.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });

    return {
      counters: counters.map(c => this.serializeCounter(c)),
      total: counters.length,
    };
  }

  async getCounter(userId: string, counterId: string) {
    const counter = await this.prisma.counter.findFirst({
      where: { id: counterId, userId, deletedAt: null },
    });

    if (!counter) {
      throw new NotFoundException(`Counter "${counterId}" not found`);
    }

    return this.serializeCounter(counter);
  }

  async createCounter(userId: string, dto: CreateCounterDto) {
    const counter = await this.prisma.counter.create({
      data: {
        id: randomUUID(),
        userId,
        name: dto.name.trim(),
        count: dto.count ?? 0,
        step: dto.step ?? 1,
        color: dto.color ?? null,
        icon: dto.icon ?? null,
        order: dto.order ?? 0,
      },
    });

    return this.serializeCounter(counter);
  }

  async updateCounter(userId: string, counterId: string, dto: UpdateCounterDto) {
    const existing = await this.prisma.counter.findFirst({
      where: { id: counterId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Counter "${counterId}" not found`);
    }

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name.trim();
    if (dto.count !== undefined) data.count = dto.count;
    if (dto.step !== undefined) data.step = dto.step;
    if (dto.color !== undefined) data.color = dto.color;
    if (dto.icon !== undefined) data.icon = dto.icon;
    if (dto.order !== undefined) data.order = dto.order;

    const updated = await this.prisma.counter.update({
      where: { id: existing.id },
      data,
    });

    return this.serializeCounter(updated);
  }

  async incrementCounter(userId: string, counterId: string, dto?: IncrementCounterDto) {
    const existing = await this.prisma.counter.findFirst({
      where: { id: counterId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Counter "${counterId}" not found`);
    }

    const delta = dto?.delta !== undefined ? dto.delta : existing.step;
    const updated = await this.prisma.counter.update({
      where: { id: existing.id },
      data: { count: { increment: delta } },
    });

    return this.serializeCounter(updated);
  }

  async deleteCounter(userId: string, counterId: string) {
    const existing = await this.prisma.counter.findFirst({
      where: { id: counterId, userId, deletedAt: null },
    });

    if (!existing) {
      throw new NotFoundException(`Counter "${counterId}" not found`);
    }

    const deletedAt = new Date();
    await this.prisma.counter.update({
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
