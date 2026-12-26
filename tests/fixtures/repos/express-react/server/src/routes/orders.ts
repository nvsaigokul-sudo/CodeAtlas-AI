import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { listOrders, createOrder } from '../controllers/orderController';

export const orderRouter = Router();

orderRouter.get('/', requireAuth, listOrders);
orderRouter.post('/', createOrder);
