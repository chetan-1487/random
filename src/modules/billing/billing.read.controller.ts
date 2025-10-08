import type { Request, Response } from "express";
import { prisma } from "../../prisma.js";
import { sendSuccessResponse } from "../../shared/utils/response.js";
import { handleError } from "../../shared/utils/handleError.js";

export async function getMyBillingController(req: Request, res: Response) {
  try {
    const user = req.user as { id: string; email: string };

    const [me, activeSub] = await Promise.all([
      prisma.user.findUnique({
        where: { id: user.id },
        select: { creditBalance: true },
      }),
      prisma.subscription.findFirst({
        where: { userId: user.id },
        orderBy: { createdAt: "desc" },
        include: { plan: true, pendingPlanChange: true },
      }),
    ]);

    const now = new Date();
    const nextPlanRaw =
      activeSub?.pendingPlanChange &&
      activeSub.pendingPlanChange.effectiveAt > now
        ? {
            key: activeSub.pendingPlanChange.planKey,
            interval: activeSub.pendingPlanChange.interval,
            currency: activeSub.pendingPlanChange.currency,
            effectiveAt: activeSub.pendingPlanChange.effectiveAt,
          }
        : null;

    // Hide nextPlan if it's identical to the current plan (defensive)
    const sameAsCurrent =
      !!nextPlanRaw &&
      !!activeSub?.plan &&
      nextPlanRaw.key === activeSub.plan.key &&
      nextPlanRaw.interval === activeSub.plan.interval &&
      nextPlanRaw.currency === activeSub.plan.currency;

    const nextPlan = sameAsCurrent ? null : nextPlanRaw;

    sendSuccessResponse({
      res,
      statusCode: 200,
      data: {
        creditBalance: me?.creditBalance ?? 0,
        subscription: activeSub
          ? {
              status: activeSub.status,
              currentPeriodStart: activeSub.currentPeriodStart,
              currentPeriodEnd: activeSub.currentPeriodEnd,
              cancelAtPeriodEnd: activeSub.cancelAtPeriodEnd,
              canceledAt: activeSub.canceledAt,
              cancelReason: activeSub.cancelReason,
              cancelMessage: activeSub.cancelMessage,
              plan: {
                key: activeSub.plan.key,
                interval: activeSub.plan.interval,
                currency: activeSub.plan.currency,
                amountMinor: activeSub.plan.amountMinor,
              },
              nextPlan,
            }
          : null,
      },
    });
  } catch (error) {
    handleError(error, res);
  }
}
