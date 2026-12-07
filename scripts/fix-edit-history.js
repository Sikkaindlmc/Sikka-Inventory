const { loadEnvConfig } = require("@next/env");
const mongoose = require("mongoose");

loadEnvConfig(process.cwd());

function isMissing(value) {
  return value === undefined || value === null;
}

function fallbackEditedAt(card) {
  const date = card.updatedAt || card.createdAt;
  const parsed = date ? new Date(date) : new Date();
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

async function fixEditHistory() {
  const apply = process.argv.includes("--apply");
  if (process.argv.includes("--dry-run") && apply) {
    throw new Error("Choose either --dry-run or --apply, not both.");
  }
  if (process.argv.some(argument => argument.startsWith("--") && !["--apply", "--dry-run"].includes(argument))) {
    throw new Error("Supported options are --dry-run and --apply.");
  }

  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB;
  if (!uri || !dbName) throw new Error("Set MONGODB_URI and MONGODB_DB before running this migration.");

  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 10000 });
  const collection = mongoose.connection.collection("stackcards");
  let scanned = 0;
  let changedDocuments = 0;
  let changedEntries = 0;

  for await (const card of collection.find({}, {
    projection: { editHistory: 1, updatedAt: 1, createdAt: 1 }
  })) {
    scanned += 1;
    const history = Array.isArray(card.editHistory) ? card.editHistory : [];
    const updates = {};
    let documentEntries = 0;

    history.forEach((entry, index) => {
      const row = entry && typeof entry === "object" ? entry : {};
      let entryChanged = false;
      if (isMissing(row.previousValues)) {
        updates[`editHistory.${index}.previousValues`] = {};
        updates[`editHistory.${index}.detailsAvailable`] = false;
        entryChanged = true;
      }
      if (isMissing(row.newValues)) {
        updates[`editHistory.${index}.newValues`] = {};
        updates[`editHistory.${index}.detailsAvailable`] = false;
        entryChanged = true;
      }
      if (isMissing(row.editedBy) ||
          (typeof row.editedBy === "object" && !Array.isArray(row.editedBy) && Object.keys(row.editedBy).length === 0)) {
        updates[`editHistory.${index}.editedBy`] = {
          userId: "Unknown",
          name: "Unknown",
          username: "Unknown",
          role: "Unknown"
        };
        entryChanged = true;
      }
      if (isMissing(row.editedAt)) {
        updates[`editHistory.${index}.editedAt`] = fallbackEditedAt(card);
        entryChanged = true;
      }
      if (entryChanged) documentEntries += 1;
    });

    if (!documentEntries) continue;
    changedDocuments += 1;
    changedEntries += documentEntries;
    if (apply) await collection.updateOne({ _id: card._id }, { $set: updates });
  }

  console.log(`Mode: ${apply ? "APPLY" : "DRY RUN (no database writes)"}`);
  console.log(`Stack Cards scanned: ${scanned}`);
  console.log(`Documents that would change: ${changedDocuments}`);
  console.log(`History entries to repair: ${changedEntries}`);
  if (apply) console.log(`Documents changed: ${changedDocuments}`);
}

fixEditHistory()
  .catch(error => {
    console.error(`Edit history migration failed: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
