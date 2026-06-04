import { NextRequest, NextResponse } from "next/server";
import { getLaunchReadiness } from "@/lib/launch-readiness";

export async function GET(request: NextRequest) {
  const expectedToken = process.env.LAUNCH_READINESS_TOKEN?.trim();
  const isProduction = process.env.NODE_ENV === "production";

  if (expectedToken) {
    const authorization = request.headers.get("authorization");
    if (authorization !== `Bearer ${expectedToken}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  } else if (isProduction) {
    return NextResponse.json(
      {
        error: "Launch readiness details require LAUNCH_READINESS_TOKEN in production.",
      },
      { status: 403 },
    );
  }

  return NextResponse.json(await getLaunchReadiness());
}
