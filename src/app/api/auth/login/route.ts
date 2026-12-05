import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { connectDB, isMongoConnectionFailure } from "@/lib/db";
import { User } from "@/lib/models";
import { createSession } from "@/lib/auth";
import { loginSchema } from "@/lib/validation";
import { apiErrorResponse } from "@/lib/apiResponse";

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
    return NextResponse.json({ success: true, message: "Signed in successfully." });
  } catch (error) {
    if (error instanceof Error && (
      error.name === "DatabaseConnectionError" ||
      /MONGODB_(?:URI|DB)|JWT_SECRET/.test(error.message) ||
      isMongoConnectionFailure(error)
    )) {
      return apiErrorResponse(error);
    }
    console.error("[auth/login] Request failed:", error instanceof Error ? error.name : "UnknownError");
    return NextResponse.json({ success: false, message: "Server error. Please try again later." }, { status: 500 });
  }
}

export const POST = postHandler;
