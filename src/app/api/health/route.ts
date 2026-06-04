import { NextResponse } from "next/server";
import { getOperationalHealth, operationalHealthHttpStatus } from "@/lib/operational-health";

export async function GET() {
  const health = await getOperationalHealth();
  return NextResponse.json(health, { status: operationalHealthHttpStatus(health) });
}
