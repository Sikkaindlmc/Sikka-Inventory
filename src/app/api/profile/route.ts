import sharp from "sharp";
import { NextResponse } from "next/server";
import { apiError, requireUser } from "@/lib/auth";
import { withApiResponse } from "@/lib/apiResponse";
import { connectDB } from "@/lib/db";
import { isProfilePhotoMimeType, isProfilePhotoSizeAllowed } from "@/lib/profileImage";
import { User } from "@/lib/models";

async function patchHandler(request: Request) {
  const currentUser = await requireUser();
  const form = await request.formData();
  const languageValue = form.get("language");
  if (languageValue !== null && languageValue !== "en" && languageValue !== "hi") {
    throw new Error("Please select a supported language.");
  }

  const removePhoto = form.get("removePhoto") === "true";
  const photoValue = form.get("photo");
  if (photoValue !== null && typeof photoValue === "string") {
    throw new Error("Please select a valid image file.");
  }
  if (removePhoto && photoValue) {
    throw new Error("Choose either a photo or remove the current photo.");
  }

  const update: Record<string, unknown> = {};
  const unset: Record<string, 1> = {};
  if (languageValue === "en" || languageValue === "hi") update.language = languageValue;

  if (photoValue) {
    if (!isProfilePhotoSizeAllowed(photoValue.size) || !isProfilePhotoMimeType(photoValue.type)) {
      return NextResponse.json({
        success: false,
        message: "Image must be under 1 MB (JPG, PNG or WEBP)",
        code: "PROFILE_PHOTO_INVALID"
      }, { status: 400 });
    }

    const source = Buffer.from(await photoValue.arrayBuffer());
    const image = sharp(source, { limitInputPixels: 16_000_000 });
    const metadata = await image.metadata();
    const mimeMatchesFormat = (photoValue.type === "image/jpeg" && metadata.format === "jpeg")
      || (photoValue.type === "image/png" && metadata.format === "png")
      || (photoValue.type === "image/webp" && metadata.format === "webp");
    if (!mimeMatchesFormat) {
      return NextResponse.json({
        success: false,
        message: "Image must be under 1 MB (JPG, PNG or WEBP)",
        code: "PROFILE_PHOTO_INVALID"
      }, { status: 400 });
    }

    update.profilePhotoData = await image.rotate().resize(256, 256, { fit: "cover" }).jpeg({ quality: 82 }).toBuffer();
    update.profilePhotoContentType = "image/jpeg";
    update.profilePhotoUpdatedAt = new Date();
  } else if (removePhoto) {
    unset.profilePhotoData = 1;
    unset.profilePhotoContentType = 1;
    unset.profilePhotoUpdatedAt = 1;
  }

  if (!Object.keys(update).length && !Object.keys(unset).length) {
    throw new Error("No profile changes were submitted.");
  }

  await connectDB();
  const user = await User.findByIdAndUpdate(
    currentUser.id,
    { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
    { new: true, runValidators: true }
  ).select("language profilePhotoUpdatedAt");
  if (!user) throw new Error("UNAUTHORIZED");
  return NextResponse.json({
    success: true,
    message: "Profile updated.",
    data: {
      language: user.language || "en",
      profilePhotoUpdatedAt: user.profilePhotoUpdatedAt?.toISOString()
    }
  });
}

async function getPhotoHandler() {
  const currentUser = await requireUser();
  await connectDB();
  const user = await User.findById(currentUser.id)
    .select("+profilePhotoData +profilePhotoContentType")
    .lean();
  if (!user?.profilePhotoData || !user.profilePhotoContentType) {
    return new NextResponse(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
  }
  const storedPhoto = user.profilePhotoData.value();
  const photoBuffer = new ArrayBuffer(storedPhoto.byteLength);
  new Uint8Array(photoBuffer).set(storedPhoto);
  return new NextResponse(photoBuffer, {
    headers: {
      "Content-Type": user.profilePhotoContentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export const PATCH = withApiResponse(patchHandler);
export const GET = async () => {
  try {
    return await getPhotoHandler();
  } catch (error) {
    return apiError(error);
  }
};
