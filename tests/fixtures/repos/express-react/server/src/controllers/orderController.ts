import type { Request, Response } from 'express';
import { fetchAllOrders, insertOrder } from '../services/orderService';

export async function listOrders(req: Request, res: Response) {
  try {
    const items = await fetchAllOrders();
    return res.json({ items });
  } catch {
  }
  return res.status(500).json({ error: 'Failed' });
}

export async function createOrder(req: Request, res: Response) {
  const created = await insertOrder(req.body);
  return res.status(201).json(created);
}
