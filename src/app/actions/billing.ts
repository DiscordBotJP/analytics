"use server";

import { redirect } from "next/navigation";
import Stripe from "stripe";
import { z } from "zod";
import { requireUser, assertGuildAdminAccess } from "@/lib/auth-access";
import { getPlan } from "@/lib/plans";
import { getPrisma } from "@/lib/prisma";
import { absoluteUrl } from "@/lib/utils";

const checkoutSchema = z.object({
  guildId: z.string().min(1),
  plan: z.enum(["PRO", "BUSINESS"]),
});

const portalSchema = z.object({
  guildId: z.string().min(1),
});

export async function startCheckout(formData: FormData) {
  const user = await requireUser();
  const parsed = checkoutSchema.parse({
    guildId: formData.get("guildId"),
    plan: formData.get("plan"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  const plan = getPlan(parsed.plan);
  const priceId = plan.stripePriceEnv ? process.env[plan.stripePriceEnv] : null;
  const stripeSecret = process.env.STRIPE_SECRET_KEY;

  if (!stripeSecret || !priceId) {
    redirect(`/guild/${parsed.guildId}?billing=missing-stripe`);
  }

  const prisma = getPrisma();
  const guild = await prisma.discordGuild.findUnique({
    where: { id: parsed.guildId },
    select: { id: true, name: true },
  });

  const stripe = new Stripe(stripeSecret);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    line_items: [{ price: priceId, quantity: 1 }],
    client_reference_id: parsed.guildId,
    success_url: absoluteUrl(`/guild/${parsed.guildId}?billing=success`),
    cancel_url: absoluteUrl(`/guild/${parsed.guildId}?billing=cancelled`),
    metadata: {
      guildId: parsed.guildId,
      plan: parsed.plan,
      userId: user.id,
      guildName: guild?.name ?? parsed.guildId,
    },
  });

  if (!session.url) redirect(`/guild/${parsed.guildId}?billing=failed`);
  redirect(session.url);
}

export async function openBillingPortal(formData: FormData) {
  const user = await requireUser();
  const parsed = portalSchema.parse({
    guildId: formData.get("guildId"),
  });

  await assertGuildAdminAccess(user.id, parsed.guildId);

  const stripeSecret = process.env.STRIPE_SECRET_KEY;
  if (!stripeSecret) {
    redirect(`/guild/${parsed.guildId}?billing=missing-stripe`);
  }

  const subscription = await getPrisma().subscription.findUnique({
    where: { guildId: parsed.guildId },
    select: { stripeCustomerId: true },
  });

  if (!subscription?.stripeCustomerId) {
    redirect(`/guild/${parsed.guildId}?billing=missing-customer`);
  }

  const stripe = new Stripe(stripeSecret);
  const session = await stripe.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: absoluteUrl(`/guild/${parsed.guildId}`),
  });

  redirect(session.url);
}
