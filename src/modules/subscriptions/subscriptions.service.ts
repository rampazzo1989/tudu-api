import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RevenueCatEventDto } from './dto/revenuecat-webhook.dto';
import { SubscriptionStatus } from '@prisma/client';

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  constructor(private readonly prisma: PrismaService) {}

  async handleRevenueCatEvent(event: RevenueCatEventDto) {
    this.logger.log(`Processing RevenueCat event: ${event.type} for app_user_id: ${event.app_user_id}`);

    const rcIds = new Set<string>();
    if (event.app_user_id) rcIds.add(event.app_user_id);
    if (event.original_app_user_id) rcIds.add(event.original_app_user_id);
    if (Array.isArray(event.aliases)) {
      event.aliases.forEach(alias => {
        if (alias) rcIds.add(alias);
      });
    }

    const searchConditions: any[] = [];
    rcIds.forEach(id => {
      searchConditions.push({ id });
      searchConditions.push({ email: id });
    });

    let user = await this.prisma.user.findFirst({
      where: {
        OR: searchConditions,
      },
    });

    // Fallback: match by previously linked revenueCatAppUserId (e.g. $RCAnonymousID:...)
    if (!user && rcIds.size > 0) {
      const existingSub = await this.prisma.subscription.findFirst({
        where: {
          revenueCatAppUserId: { in: Array.from(rcIds) },
        },
        include: { user: true },
      });
      if (existingSub?.user) {
        user = existingSub.user;
      }
    }

    if (!user) {
      this.logger.warn(`User not found for RevenueCat app_user_id: ${event.app_user_id}`);
      return { received: true, updated: false, reason: 'User not found' };
    }

    const purchasedAt = event.purchased_at_ms ? new Date(event.purchased_at_ms) : new Date();
    const expiresAt = event.expiration_at_ms ? new Date(event.expiration_at_ms) : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    let newStatus: SubscriptionStatus = SubscriptionStatus.ACTIVE;

    if (event.type === 'INITIAL_PURCHASE' && event.period_type === 'TRIAL') {
      newStatus = SubscriptionStatus.TRIALING;
    } else if (event.type === 'INITIAL_PURCHASE' || event.type === 'RENEWAL' || event.type === 'UNCANCELLATION') {
      newStatus = SubscriptionStatus.ACTIVE;
    } else if (event.type === 'CANCELLATION') {
      // Cancellation means auto-renew turned off, but active until period ends
      newStatus = expiresAt > new Date() ? SubscriptionStatus.CANCELED : SubscriptionStatus.EXPIRED;
    } else if (event.type === 'EXPIRATION') {
      newStatus = SubscriptionStatus.EXPIRED;
    } else if (event.type === 'BILLING_ISSUE') {
      newStatus = SubscriptionStatus.PAST_DUE;
    }

    await this.prisma.subscription.upsert({
      where: { userId: user.id },
      update: {
        status: newStatus,
        planId: event.product_id || 'tudu_pro_monthly',
        trialStartsAt: newStatus === SubscriptionStatus.TRIALING ? purchasedAt : undefined,
        trialEndsAt: newStatus === SubscriptionStatus.TRIALING ? expiresAt : undefined,
        currentPeriodStartsAt: purchasedAt,
        currentPeriodEndsAt: expiresAt,
        revenueCatAppUserId: event.app_user_id,
      },
      create: {
        userId: user.id,
        status: newStatus,
        planId: event.product_id || 'tudu_pro_monthly',
        priceCents: 490, // R$ 4,90
        currency: event.currency || 'BRL',
        trialStartsAt: newStatus === SubscriptionStatus.TRIALING ? purchasedAt : null,
        trialEndsAt: newStatus === SubscriptionStatus.TRIALING ? expiresAt : null,
        currentPeriodStartsAt: purchasedAt,
        currentPeriodEndsAt: expiresAt,
        originalPurchaseDate: purchasedAt,
        revenueCatAppUserId: event.app_user_id,
      },
    });

    this.logger.log(`Subscription for user ${user.id} updated to ${newStatus}`);
    return { received: true, updated: true, status: newStatus };
  }

  async getSubscriptionStatus(userId: string) {
    const subscription = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    const now = new Date();
    const isPro =
      subscription &&
      ((subscription.status === 'TRIALING' && (!subscription.trialEndsAt || subscription.trialEndsAt > now)) ||
       (subscription.status === 'ACTIVE' && (!subscription.currentPeriodEndsAt || subscription.currentPeriodEndsAt > now)));

    return {
      isPro: !!isPro,
      status: subscription?.status || 'INACTIVE',
      planId: subscription?.planId || null,
      price: 'R$ 4,90/mês',
      trialEndsAt: subscription?.trialEndsAt || null,
      currentPeriodEndsAt: subscription?.currentPeriodEndsAt || null,
    };
  }

  async devActivate(userId: string, isTrial: boolean = true) {
    const now = new Date();
    const trialEndsAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000); // 7 days trial
    const periodEndsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const subscription = await this.prisma.subscription.upsert({
      where: { userId },
      update: {
        status: isTrial ? SubscriptionStatus.TRIALING : SubscriptionStatus.ACTIVE,
        trialStartsAt: isTrial ? now : null,
        trialEndsAt: isTrial ? trialEndsAt : null,
        currentPeriodStartsAt: now,
        currentPeriodEndsAt: isTrial ? trialEndsAt : periodEndsAt,
      },
      create: {
        userId,
        status: isTrial ? SubscriptionStatus.TRIALING : SubscriptionStatus.ACTIVE,
        planId: 'tudu_pro_monthly',
        priceCents: 490,
        currency: 'BRL',
        trialStartsAt: isTrial ? now : null,
        trialEndsAt: isTrial ? trialEndsAt : null,
        currentPeriodStartsAt: now,
        currentPeriodEndsAt: isTrial ? trialEndsAt : periodEndsAt,
        originalPurchaseDate: now,
      },
    });

    return { success: true, subscription };
  }

  async syncClientSubscription(
    userId: string,
    dto: {
      isPro: boolean;
      status?: string;
      planId?: string;
      trialEndsAt?: string | null;
      currentPeriodEndsAt?: string | null;
      revenueCatAppUserId?: string | null;
    },
  ) {
    if (!dto.isPro) {
      return this.getSubscriptionStatus(userId);
    }

    const now = new Date();
    const existing = await this.prisma.subscription.findUnique({
      where: { userId },
    });

    const parsedIncomingEndsAt = dto.currentPeriodEndsAt
      ? new Date(dto.currentPeriodEndsAt)
      : null;
    const validIncomingEndsAt =
      parsedIncomingEndsAt && !Number.isNaN(parsedIncomingEndsAt.getTime())
        ? parsedIncomingEndsAt
        : null;

    const existingEndsAt = existing?.currentPeriodEndsAt ?? null;

    let periodEndsAt: Date;
    if (validIncomingEndsAt) {
      // Never regress a newer valid period end already recorded on the server (e.g. from webhook or renewal)
      if (existingEndsAt && existingEndsAt > validIncomingEndsAt) {
        periodEndsAt = existingEndsAt;
      } else {
        periodEndsAt = validIncomingEndsAt;
      }
    } else if (existingEndsAt && existingEndsAt > now) {
      periodEndsAt = existingEndsAt;
    } else {
      periodEndsAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    }

    // If the resolved period end is already in the past, do not falsely claim isPro: true
    if (periodEndsAt <= now) {
      if (existing && dto.revenueCatAppUserId && !existing.revenueCatAppUserId) {
        await this.prisma.subscription.update({
          where: { userId },
          data: { revenueCatAppUserId: dto.revenueCatAppUserId },
        });
      }
      this.logger.warn(
        `[SubscriptionSync] Rejected stale/expired sync for user ${userId} (periodEndsAt=${periodEndsAt.toISOString()})`,
      );
      return this.getSubscriptionStatus(userId);
    }

    const parsedTrialEndsAt = dto.trialEndsAt ? new Date(dto.trialEndsAt) : null;
    const trialEndsAt =
      parsedTrialEndsAt && !Number.isNaN(parsedTrialEndsAt.getTime())
        ? parsedTrialEndsAt
        : dto.status === 'TRIALING'
          ? periodEndsAt
          : null;

    const newStatus =
      dto.status === 'TRIALING'
        ? SubscriptionStatus.TRIALING
        : SubscriptionStatus.ACTIVE;

    const subscription = await this.prisma.subscription.upsert({
      where: { userId },
      update: {
        status: newStatus,
        planId: dto.planId || 'tudu_pro_monthly',
        trialEndsAt: newStatus === SubscriptionStatus.TRIALING ? trialEndsAt : null,
        currentPeriodEndsAt: periodEndsAt,
        revenueCatAppUserId: dto.revenueCatAppUserId || undefined,
      },
      create: {
        userId,
        status: newStatus,
        planId: dto.planId || 'tudu_pro_monthly',
        priceCents: 490,
        currency: 'BRL',
        trialStartsAt: newStatus === SubscriptionStatus.TRIALING ? now : null,
        trialEndsAt: newStatus === SubscriptionStatus.TRIALING ? trialEndsAt : null,
        currentPeriodStartsAt: now,
        currentPeriodEndsAt: periodEndsAt,
        originalPurchaseDate: now,
        revenueCatAppUserId: dto.revenueCatAppUserId || null,
      },
    });

    this.logger.log(
      `[SubscriptionSync] Client synced Pro subscription for user ${userId} (${newStatus}, endsAt=${periodEndsAt.toISOString()})`,
    );

    return {
      isPro: true,
      status: subscription.status,
      planId: subscription.planId,
      price: 'R$ 4,90/mês',
      trialEndsAt: subscription.trialEndsAt,
      currentPeriodEndsAt: subscription.currentPeriodEndsAt,
    };
  }
}
