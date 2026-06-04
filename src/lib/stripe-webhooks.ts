import { getPrisma } from "@/lib/prisma";

export type StripeWebhookLogInput = {
  eventId?: string | null;
  eventType: string;
  status: "processed" | "ignored" | "failed";
  statusCode: number;
  guildId?: string | null;
  stripeCustomerId?: string | null;
  stripeSubscriptionId?: string | null;
  durationMs: number;
  error?: string | null;
};

export async function recordStripeWebhookLog(input: StripeWebhookLogInput) {
  await getPrisma().stripeWebhookLog.create({
    data: {
      eventId: input.eventId,
      eventType: input.eventType,
      status: input.status,
      statusCode: input.statusCode,
      guildId: input.guildId,
      stripeCustomerId: input.stripeCustomerId,
      stripeSubscriptionId: input.stripeSubscriptionId,
      durationMs: input.durationMs,
      error: input.error,
    },
  }).catch(() => undefined);
}
