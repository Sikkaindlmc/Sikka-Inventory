import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError, requireUser } from "@/lib/auth";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
import { withApiResponse } from "@/lib/apiResponse";

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(12).max(100),
  accessPages: z.array(z.enum(["dashboard", "masters", "inventory", "reports"])),
  accessPlants: z.array(z.string().min(1).transform(value => value.toUpperCase())),
  categoryPermissions: z.array(z.enum(["view", "add", "edit", "delete"])).default([])
});

async function adminOnly() {
  const user = await requireUser("users");
  if (user.role !== "admin") throw new Error("FORBIDDEN");
  return user;
}

async function getHandler(request: Request) {
  try {
    await adminOnly();
    await connectDB();
    const url = new URL(request.url);
    const page = z.coerce.number().int().min(1).parse(url.searchParams.get("page") || "1");
    const limit = z.coerce.number().int().min(1).max(100).parse(url.searchParams.get("limit") || "50");
    const search = z.string().trim().max(80).parse(url.searchParams.get("q") || "");
    const filter: Record<string, unknown> = { role: "sub-user" };
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [{ fullName: { $regex: escaped, $options: "i" } }, { username: { $regex: escaped, $options: "i" } }];
    }
    const [items, total] = await Promise.all([
      User.find(filter).select("fullName username accessPages accessPlants categoryPermissions active createdAt").sort({ fullName: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      User.countDocuments(filter)
    ]);
    return NextResponse.json({ items, page, pages: Math.ceil(total / limit), total });
  } catch (error) { return apiError(error); }
}

async function postHandler(request: Request) {
  try {
    await adminOnly();
    const input = createSchema.parse(await request.json());
    await connectDB();
    const user = await User.create({
      ...input, username: input.username.toLowerCase(), passwordHash: await bcrypt.hash(input.password, 12), role: "sub-user"
    });
    return NextResponse.json({ item: { id: String(user._id), fullName: user.fullName, username: user.username } }, { status: 201 });
  } catch (error) { return apiError(error); }
}

async function patchHandler(request: Request) {
  try {
    await adminOnly();
    const input = z.object({
      id: z.string().min(1),
      fullName: z.string().trim().min(2).max(100),
      accessPages: z.array(z.enum(["dashboard", "masters", "inventory", "reports"])),
      accessPlants: z.array(z.string().min(1).transform(value => value.toUpperCase())),
      categoryPermissions: z.array(z.enum(["view", "add", "edit", "delete"])).optional(),
      password: z.string().min(12).max(100).optional()
    }).parse(await request.json());
    await connectDB();
    const update: Record<string, unknown> = {
      fullName: input.fullName, accessPages: input.accessPages, accessPlants: input.accessPlants,
      ...(input.categoryPermissions !== undefined ? { categoryPermissions: input.categoryPermissions } : {})
    };
    if (input.password) update.passwordHash = await bcrypt.hash(input.password, 12);
    const updateOperation = {
      $set: update,
      ...(input.password ? { $inc: { authVersion: 1 } } : {})
    };
    const item = await User.findOneAndUpdate({ _id: input.id, role: "sub-user" }, updateOperation, { new: true }).select("fullName username accessPages accessPlants categoryPermissions");
    if (!item) throw new Error("User not found.");
    return NextResponse.json({ item });
  } catch (error) { return apiError(error); }
}

async function deleteHandler(request: Request) {
  try {
    await adminOnly();
    const input = z.object({ id: z.string().min(1), confirmation: z.literal("DELETE") }).parse(await request.json());
    await connectDB();
    const item = await User.findOneAndDelete({ _id: input.id, role: "sub-user" });
    if (!item) throw new Error("User not found.");
    return NextResponse.json({ ok: true });
  } catch (error) { return apiError(error); }
}

export const GET = withApiResponse(getHandler);
export const POST = withApiResponse(postHandler);
export const PATCH = withApiResponse(patchHandler);
export const DELETE = withApiResponse(deleteHandler);
