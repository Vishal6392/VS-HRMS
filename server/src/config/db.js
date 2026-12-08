import mongoose from 'mongoose';
import dns from 'dns';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { isProduction } from './securityConfig.js';

// Ensure SRV records resolve cleanly on all networks
try {
  dns.setServers(['8.8.8.8', '8.8.4.4']);
} catch (e) {}

let mongoMemoryServer = null;

const canUseInMemoryMongo = () => {
  if (isProduction()) return false;
  const env = process.env.NODE_ENV || 'development';
  return env === 'development' || env === 'test';
};

export const connectDB = async () => {
  let mongoUri = process.env.MONGODB_URI ? process.env.MONGODB_URI.trim() : '';

  if (!mongoUri) {
    if (!canUseInMemoryMongo()) {
      console.error('❌ FATAL: MONGODB_URI is required in production. In-memory DB fallback is disabled.');
      process.exit(1);
    }

    console.log('⚡ No MONGODB_URI detected in non-production. Starting embedded MongoDB...');
    mongoMemoryServer = await MongoMemoryServer.create({
      instance: { launchTimeout: 60000 },
    });
    mongoUri = mongoMemoryServer.getUri();
    console.log(`📦 Embedded MongoDB initialized at: ${mongoUri}`);
  }

  try {
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 12000,
    });

    console.log(`✅ MongoDB Connected: ${conn.connection.host} / Database: ${conn.connection.name}`);
    return conn;
  } catch (error) {
    console.error(`❌ MongoDB connection error: ${error.message}`);
    // Never silently degrade to in-memory DB in production or when explicit URI fails in prod
    if (isProduction() || mongoMemoryServer || process.env.ALLOW_MEMORY_DB_FALLBACK === 'false') {
      console.error('❌ Failing fast: cannot connect to configured MongoDB.');
      process.exit(1);
    }

    if (!canUseInMemoryMongo()) {
      process.exit(1);
    }

    console.log('🔄 Attempting dev/test fallback to embedded in-memory MongoDB...');
    try {
      mongoMemoryServer = await MongoMemoryServer.create({
        instance: { launchTimeout: 60000 },
      });
      const fallbackUri = mongoMemoryServer.getUri();
      const conn = await mongoose.connect(fallbackUri);
      console.log(`✅ Fallback Embedded MongoDB Connected: ${conn.connection.host}`);
      return conn;
    } catch (fallbackError) {
      console.error(`❌ Fallback MongoDB connection failed: ${fallbackError.message}`);
      process.exit(1);
    }
  }
};

export const closeDB = async () => {
  if (mongoMemoryServer) {
    await mongoose.connection?.db?.admin().command({ shutdown: 1, force: true, timeoutSecs: 1 }).catch(() => {});
  }
  await mongoose.disconnect().catch(() => {});
  if (mongoMemoryServer) {
    await mongoMemoryServer.stop({ doCleanup: true, force: true }).catch(() => {});
    mongoMemoryServer = null;
  }
};
