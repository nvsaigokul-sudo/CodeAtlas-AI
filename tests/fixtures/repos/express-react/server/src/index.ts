import express from 'express';
import { orderRouter } from './routes/orders';

export const app = express();
app.use(express.json());
app.use('/api/orders', orderRouter);

export function startServer(port: number) {
  return app.listen(port);
}
