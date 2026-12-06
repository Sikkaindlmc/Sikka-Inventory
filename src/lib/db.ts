import { loadEnvConfig } from "@next/env";
import mongoose from "mongoose";

if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) {
  loadEnvConfig(process.cwd());
}

type CachedConnection = { conn: typeof mongoose | null; promise: Promise<typeof mongoose> | null };
const globalForMongoose = globalThis as typeof globalThis & { mongooseCache?: CachedConnection };
const cached = globalForMongoose.mongooseCache ?? { conn: null, promise: null };
globalForMongoose.mongooseCache = cached;

type MongoErrorDetail = { name?: string; code?: string | number; message?: string };

function mongoErrorDetails(error: unknown): MongoErrorDetail[] {
  const pending: unknown[] = [error];
  const seen = new Set<object>();
  const details: MongoErrorDetail[] = [];

  while (pending.length && details.length < 20) {
    const current = pending.shift();
    if (!current || typeof current !== "object" || seen.has(current)) continue;
    seen.add(current);

    const record = current as Record<string, unknown>;
    const detail: MongoErrorDetail = {};
    if (typeof record.name === "string") detail.name = record.name;
    if (typeof record.code === "string" || typeof record.code === "number") detail.code = record.code;
    if (typeof record.message === "string") detail.message = record.message;
    if (detail.name || detail.code !== undefined || detail.message) details.push(detail);

    for (const key of ["cause", "reason", "error", "originalError"]) {
      if (record[key] && typeof record[key] === "object") pending.push(record[key]);
    }
    if (record.servers instanceof Map) {
      for (const server of Array.from(record.servers.values())) {
        if (server && typeof server === "object" && "error" in server) {
          pending.push((server as { error?: unknown }).error);
        }
      }
    }
  }
  return details;
}

function mongoErrorText(error: unknown) {
  return mongoErrorDetails(error)
    .map(detail => [detail.name, detail.code, detail.message].filter(value => value !== undefined).join(" "))
    .join(" | ");
}

function redactMongoUri(text: string, uri?: string) {
  const withConfiguredUriRemoved = uri ? text.split(uri).join("[REDACTED_MONGODB_URI]") : text;
  return withConfiguredUriRemoved.replace(/(mongodb(?:\+srv)?:\/\/)[^@\s/]+@/gi, "$1[REDACTED]@");
}

export function safeDatabaseErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const name = error instanceof Error ? error.name : "";
  if (name === "DatabaseConnectionError") return message;
  const diagnostic = mongoErrorText(error);
  if (/MONGODB_URI|MONGODB_DB|JWT_SECRET/.test(diagnostic)) return message || "MongoDB configuration is incomplete.";
  if (/IP address .*not allowed|not authorized from this IP|not in (?:the )?IP access list|IP.*not.*allow/i.test(diagnostic)) {
    return "MongoDB Atlas rejected this server IP. Add the server's outbound IP in Atlas Network Access.";
  }
  if (/mongodb\+srv URI cannot have port number/i.test(diagnostic)) {
    return "MongoDB SRV connection strings cannot include a port or colon in the hostname. Copy the Atlas SRV URI and put database credentials before the @ sign.";
  }
  if (/bad auth|authentication failed|authentication error/i.test(diagnostic) ||
      mongoErrorDetails(error).some(detail => Number(detail.code) === 18)) {
    return "MongoDB authentication failed. Verify the Atlas database username and password.";
  }
  if (/ENOTFOUND|getaddrinfo/i.test(diagnostic)) {
    return "MongoDB Atlas hostname could not be resolved (ENOTFOUND). Check MONGODB_URI and DNS.";
  }
  if (/MongoParseError|URI malformed|must be percent-encoded|invalid percent-encoding/i.test(diagnostic)) {
    return "MongoDB URI is invalid. Verify its format and URL-encode special characters in the password.";
  }
  if (/ETIMEDOUT|server selection timed out|connection timed out|connect timeout/i.test(diagnostic)) {
    return "MongoDB Atlas connection timed out. Check Atlas Network Access and cluster availability.";
  }
  if (/Mongo|Mongoose|timeout|ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|ENOTFOUND/i.test(`${name} ${diagnostic}`)) {
    return "MongoDB connection failed. Check the Atlas URI, Network Access, DNS and cluster availability.";
  }
  return "MongoDB connection failed. Check .env.local and Atlas connection settings.";
}

export function isMongoConnectionFailure(error: unknown) {
  return mongoErrorDetails(error).some(detail => {
    const name = detail.name || "";
    const errorText = `${detail.code || ""} ${detail.message || ""}`;
    return /(?:Mongo|Mongoose)(?:ServerSelection|Network|NotConnected|TopologyClosed|Parse)Error/i.test(name) ||
      /ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|ENOTFOUND|server selection timed out|connection timed out|authentication failed|IP address .*not allowed|not authorized from this IP|not in (?:the )?IP access list|IP.*not.*allow/i.test(errorText) ||
      Number(detail.code) === 18;
  });
}

export function logMongoError(error: unknown) {
  const uri = process.env.MONGODB_URI;
  const details = mongoErrorDetails(error).map(detail => ({
    ...detail,
    message: detail.message ? redactMongoUri(detail.message, uri) : undefined
  }));
  const stack = error instanceof Error
    ? redactMongoUri(error.stack || error.message, uri)
    : undefined;
  console.error("[mongodb] Database operation failed:", {
    details: details.length ? details : [{ message: "MongoDB returned an unknown connection error." }],
    stack
  });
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
  if (!uri) throw new Error("MONGODB_URI is not set in the runtime environment.");
  if (/[<>]/.test(uri)) {
    throw new Error("MONGODB_URI contains a placeholder. Set the Atlas connection string and URL-encode its password.");
  }
  if (!dbName) throw new Error("MONGODB_DB is not set in the runtime environment.");
  if (/[<>]/.test(dbName)) throw new Error("MONGODB_DB contains a placeholder.");
  if (!jwtSecret) throw new Error("JWT_SECRET is not set in the runtime environment.");
  if (/[<>]/.test(jwtSecret)) throw new Error("JWT_SECRET contains a placeholder.");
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
      logMongoError(error);
      throw databaseConnectionError(safeMessage);
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}
