import { connectDB, safeDatabaseErrorMessage } from "@/lib/db";
import { apiFailure, apiSuccess } from "@/lib/apiResponse";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const connection = await connectDB();
    const db = connection.connection.db;
    if (!db) throw new Error("MongoDB connection did not expose a database handle.");
    await db.command({ ping: 1 });
    const collections = await db.listCollections({}, { nameOnly: true }).toArray();
    return apiSuccess({
      database: process.env.MONGODB_DB,
      collections: collections.map(collection => collection.name).sort()
    }, "Database connected.");
  } catch (error) {
    const message = safeDatabaseErrorMessage(error);
    console.error(`Database health check failed: ${message}`);
    const status = /not set|contains a placeholder/i.test(message) ? 500 : 503;
    return apiFailure(message, status);
  }
}
