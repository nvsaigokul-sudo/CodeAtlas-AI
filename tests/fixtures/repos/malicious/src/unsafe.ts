import express from 'express';
import cors from 'cors';

export const HARDCODED_TOKEN = 'ghp_FakeSecretTokenForTesting1234567890';

const app = express();
app.use(cors({ origin: '*', credentials: true }));

export function runDynamic(userInput: string) {
  return eval(userInput);
}

export function buildSql(userId: string) {
  return 'SELECT * FROM users WHERE id = ' + userId;
}
