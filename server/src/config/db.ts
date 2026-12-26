import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { config } from 'dotenv';

// Load server/.env by path relative to this file (works from src/ in dev
// and dist/ in build, regardless of the process working directory).
const serverRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
config({ path: path.resolve(serverRoot, '.env') });

const uri = process.env.MONGODB_URI;
if (!uri) {
  throw new Error(
    'MONGODB_URI is not set. Copy server/.env.example to server/.env and fill it in.',
  );
}

export const client = new MongoClient(uri, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000,
  retryWrites: true,
  appName: 'railway-express-tickets',
});

export const db = client.db(process.env.MONGODB_DB ?? 'railwayDB');

export async function connectToMongoDB() {
  await client.connect();
  console.log('You successfully connected to MongoDB!');
  return client;
}
