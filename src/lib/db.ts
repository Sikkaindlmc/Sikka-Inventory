import mongoose from "mongoose";

type CachedConnection = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const globalForMongoose = globalThis as typeof globalThis & { mongooseCache?: CachedConnection };
const cached = globalForMongoose.mongooseCache ?? { conn: null, promise: null };
globalForMongoose.mongooseCache = cached;

export function safeDatabaseErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const name = error instanceof Error ? error.name : "";
  if (name === "DatabaseConnectionError") return message;
  if (/MONGODB_URI|MONGODB_DB|JWT_SECRET/.test(message)) return message;
  if (/bad auth|authentication failed|authentication error/i.test(message) ||
      (error && typeof error === "object" && "code" in error && [18, 8000].includes(Number(error.code)))) {
    return "MongoDB authentication failed. Verify the Atlas database username and password.";
  }
  if (/ENOTFOUND|getaddrinfo/i.test(`${name} ${message}`)) {
    return "MongoDB Atlas hostname could not be resolved (ENOTFOUND). Check MONGODB_URI and DNS.";
  }
  if (/IP address .*not allowed|not authorized from this IP|not in (?:the )?IP access list|IP.*not.*allow/i.test(message)) {
    return "MongoDB Atlas rejected this client IP. Allow it in Atlas Network Access.";
  }
  if (/MongoParseError|URI malformed|must be percent-encoded/i.test(`${name} ${message}`)) {
    return "MongoDB URI is invalid. Replace the password placeholder and URL-encode special characters.";
  }
  if (/ETIMEDOUT|server selection timed out/i.test(`${name} ${message}`)) {
    return "MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability.";
  }
  if (/Mongo|Mongoose|timeout|ECONNREFUSED|ETIMEDOUT|ENOTFOUND/i.test(`${name} ${message}`)) {
    return "MongoDB Atlas is unreachable. Check the connection string and Atlas Network Access IP allowlist.";
  }
  return "MongoDB connection failed. Check .env.local and Atlas connection settings.";
}

function databaseConnectionError(message: string) {
  const error = new Error(message);
  error.name = "DatabaseConnectionError";
  return error;
}

export async function connectDB({ logSuccess = true }: { logSuccess?: boolean } = {}) {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB;
  const jwtSecret = process.env.JWT_SECRET;
  if (!uri) throw new Error("MONGODB_URI is not set in .env.local.");
  if (/[<>]/.test(uri)) {
    throw new Error("MONGODB_URI contains a placeholder in .env.local. Set the Atlas connection string and URL-encode its password.");
  }
  if (!dbName) throw new Error("MONGODB_DB is not set in .env.local.");
  if (/[<>]/.test(dbName)) throw new Error("MONGODB_DB contains a placeholder in .env.local.");
  if (!jwtSecret) throw new Error("JWT_SECRET is not set in .env.local.");
  if (/[<>]/.test(jwtSecret)) throw new Error("JWT_SECRET contains a placeholder in .env.local.");
  if (cached.conn) return cached.conn;
  if (!cached.promise) {
    cached.promise = mongoose.connect(uri, {
      dbName,
      bufferCommands: false,
      serverSelectionTimeoutMS: 10000
    }).then((connection) => {
      if (logSuccess) console.info("MongoDB connected");
      return connection;
    }).catch((error) => {
      cached.promise = null;
      cached.conn = null;
      const safeMessage = safeDatabaseErrorMessage(error);
      console.error(`MongoDB connection failed: ${safeMessage}`);
      throw databaseConnectionError(safeMessage);
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}
