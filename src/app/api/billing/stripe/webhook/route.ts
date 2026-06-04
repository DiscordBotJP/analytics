import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import type { GuildPlan, SubscriptionStatus } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { recordStripeWebhookLog } from "@/lib/stripe-webhooks";

export async function POST(request: NextRequest) {
  const startedAt = Date.now();
  const secret = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secret || !webhookSecret) {
    await recordStripeWebhookLog({
      eventType: "unconfigured",
      status: "failed",
      statusCode: 503,
      durationMs: Date.now() - startedAt,
      error: "Stripe is not configured",
    });
    return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
  }

  const stripe = new Stripe(secret);
  const signature = request.headers.get("stripe-signature");
  const rawBody = await request.text();

  if (!signature) {
    await recordStripeWebhookLog({
      eventType: "unknown",
      status: "failed",
      statusCode: 400,
      durationMs: Date.now() - startedAt,
      error: "Missing Stripe signature",
    });
    return NextResponse.json({ error: "Missing Stripe signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid signature";
    await recordStripeWebhookLog({
      eventType: "invalid_signature",
      status: "failed",
      statusCode: 400,
      durationMs: Date.now() - startedAt,
      error: message,
    });
    return NextResponse.json(
      { error: message },
      { status: 400 },
    );
  }

  let log: Omit<Parameters<typeof recordStripeWebhookLog>[0], "durationMs" | "statusCode"> = {
    eventId: event.id,
    eventType: event.type,
    status: "ignored",
  };

  try {
    log = await handleStripeWebhookEvent(stripe, event);
    await recordStripeWebhookLog({
      ...log,
      statusCode: 200,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Stripe webhook processing failed";
    await recordStripeWebhookLog({
      ...log,
      status: "failed",
      statusCode: 500,
      durationMs: Date.now() - startedAt,
      error: message,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}

async function handleStripeWebhookEvent(stripe: Stripe, event: Stripe.Event): Promise<Omit<Parameters<typeof recordStripeWebhookLog>[0], "durationMs" | "statusCode">> {
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const guildId = session.metadata?.guildId;
    const plan = session.metadata?.plan as GuildPlan | undefined;
    const subscriptionId = asString(session.subscription);

    if (!guildId || !plan) {
      return {
        eventId: event.id,
        eventType: event.type,
        status: "ignored",
        guildId,
        stripeCustomerId: asString(session.customer),
        stripeSubscriptionId: subscriptionId,
        error: "Missing guildId or plan metadata",
      };
    }

    const subscription =
      subscriptionId && typeof session.subscription === "string"
        ? await stripe.subscriptions.retrieve(subscriptionId)
        : null;
    const item = subscription?.items.data[0];

    await getPrisma().subscription.upsert({
      where: { guildId },
      create: {
        guildId,
        plan,
        status: "ACTIVE",
        stripeCustomerId: asString(session.customer),
        stripeSubscriptionId: subscriptionId,
        stripePriceId: item?.price.id ?? null,
        currentPeriodEnd: item?.current_period_end ? new Date(item.current_period_end * 1000) : null,
      },
      update: {
        plan,
        status: "ACTIVE",
        stripeCustomerId: asString(session.customer),
        stripeSubscriptionId: subscriptionId,
        stripePriceId: item?.price.id ?? null,
        currentPeriodEnd: item?.current_period_end ? new Date(item.current_period_end * 1000) : null,
      },
    });

    return {
      eventId: event.id,
      eventType: event.type,
      status: "processed",
      guildId,
      stripeCustomerId: asString(session.customer),
      stripeSubscriptionId: subscriptionId,
    };
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const subscription = event.data.object as Stripe.Subscription;
    const result = await getPrisma().subscription.updateMany({
      where: { stripeSubscriptionId: subscription.id },
      data: {
        status: mapStripeStatus(subscription.status),
        currentPeriodEnd: subscription.items.data[0]?.current_period_end
          ? new Date(subscription.items.data[0].current_period_end * 1000)
          : null,
        cancelAtPeriodEnd: subscription.cancel_at_period_end,
        stripePriceId: subscription.items.data[0]?.price.id ?? null,
      },
    });

    return {
      eventId: event.id,
      eventType: event.type,
      status: result.count > 0 ? "processed" : "ignored",
      stripeSubscriptionId: subscription.id,
      error: result.count > 0 ? undefined : "No matching subscription",
    };
  }

  return {
    eventId: event.id,
    eventType: event.type,
    status: "ignored",
  };
}

function asString(value: string | { id: string } | null) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.id;
}

function mapStripeStatus(status: Stripe.Subscription.Status): SubscriptionStatus {
  switch (status) {
    case "trialing":
      return "TRIALING";
    case "active":
      return "ACTIVE";
    case "past_due":
      return "PAST_DUE";
    case "canceled":
      return "CANCELED";
    case "incomplete":
      return "INCOMPLETE";
    case "incomplete_expired":
      return "INCOMPLETE_EXPIRED";
    case "unpaid":
      return "UNPAID";
    case "paused":
      return "PAUSED";
    default:
      return "NONE";
  }
}
