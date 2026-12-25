import mongoose from "mongoose";

type ActorUser = {
  id: string;
  fullName: string;
  role: string;
};

type ActorRecord = {
  editedBy?: { id?: mongoose.Types.ObjectId | string; userId?: mongoose.Types.ObjectId | string; fullName?: string; name?: string; username?: string; role?: string };
  editedAt?: Date | string;
  createdBy?: { userId?: mongoose.Types.ObjectId | string; fullName?: string };
  editHistory?: Array<{
    editedBy?: { id?: mongoose.Types.ObjectId | string; userId?: mongoose.Types.ObjectId | string; fullName?: string; name?: string; username?: string; role?: string };
  }>;
};

export function setLatestNonAdminEditor(
  record: ActorRecord,
  user: ActorUser,
  editedAt: Date
) {
  if (String(user.role).toLowerCase() === "admin") return;
  record.editedBy = {
    id: new mongoose.Types.ObjectId(user.id),
    fullName: user.fullName
  };
  record.editedAt = editedAt;
}

export function latestNonAdminEditorName(record: ActorRecord) {
  const history = Array.isArray(record.editHistory) ? record.editHistory : [];
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const actor = history[index].editedBy;
    const role = String(actor?.role || "").toLowerCase();
    if (role && role !== "admin") {
      return actor?.fullName || actor?.name || actor?.username || "";
    }
  }

  const latestHistoryActor = history.length ? history[history.length - 1].editedBy : undefined;
  if (latestHistoryActor?.role && String(latestHistoryActor.role).toLowerCase() !== "admin") {
    return latestHistoryActor.fullName || latestHistoryActor.name || latestHistoryActor.username || "";
  }
  return "";
}

export function formatRecentTransactionActors(record: ActorRecord) {
  const creator = record.createdBy?.fullName || "";
  const editor = latestNonAdminEditorName(record);
  if (!creator) return editor ? `Edited by: ${editor}` : "";
  return editor
    ? `Created by: ${creator} / Edited by: ${editor}`
    : `Created by: ${creator}`;
}

export function latestActionFullName(record: ActorRecord) {
  return latestNonAdminEditorName(record) || record.createdBy?.fullName || "";
}
