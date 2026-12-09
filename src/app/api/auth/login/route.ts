import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
import { createSession } from "@/lib/auth";
import { loginSchema } from "@/lib/validation";
import { getDefaultRouteForUser } from "@/lib/permissions";

function logLoginError(error: unknown) {
  const uri = process.env.MONGODB_URI;
  const stack = error instanceof Error ? error.stack || error.message : String(error);
  const redacted = (uri ? stack.split(uri).join("[REDACTED_MONGODB_URI]") : stack)
    .replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, "$1[REDACTED]@");
  console.error("[auth/login] Request failed:", redacted);
}

async function postHandler(request: Request) {
  let body: ReturnType<typeof loginSchema.parse>;
  try {
    body = loginSchema.parse(await request.json());
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({
        success: false,
        message: error.issues[0]?.message || "Please check the submitted information."
      }, { status: 400 });
    }
    return NextResponse.json({ success: false, message: "Invalid request body." }, { status: 400 });
  }

  try {
    await connectDB();
    const user = await User.findOne({ username: body.username.trim().toLowerCase(), active: true }).select("+passwordHash");
    if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
      return NextResponse.json({ success: false, message: "Invalid username or password" }, { status: 401 });
    }
    await createSession({
      id: String(user._id), fullName: user.fullName, username: user.username,
      role: user.role, accessPages: user.accessPages, accessPlants: user.accessPlants,
      authVersion: user.authVersion ?? 0
    });
    const redirectTo = getDefaultRouteForUser({
      role: user.role,
      accessPages: user.accessPages,
      categoryPermissions: user.categoryPermissions
    });
    return NextResponse.json({ success: true, message: "Signed in successfully.", redirectTo: redirectTo || "/" });
  } catch (error) {
    logLoginError(error);
    return NextResponse.json({ success: false, message: "Server error" }, { status: 500 });
  }
}

export const POST = postHandler;
