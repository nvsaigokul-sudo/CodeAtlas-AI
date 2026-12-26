import mongoose from 'mongoose';
import { loadEnv } from '../config/env.js';
import { ensureAllIndexes } from '../models/index.js';

async function main() {
  const env = loadEnv();
  await mongoose.connect(env.MONGODB_URI);
  await ensureAllIndexes();
  console.log('All MongoDB indexes synchronized successfully.');
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Failed to sync indexes:', err);
  process.exit(1);
});
