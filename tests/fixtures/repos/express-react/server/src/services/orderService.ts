import { OrderModel } from '../models/Order';
import { helperA } from '../utils/a';

export async function fetchAllOrders() {
  const tag = helperA(1);
  return OrderModel.find({ tag });
}

export async function insertOrder(payload: Record<string, unknown>) {
  // TODO: add idempotency check
  return OrderModel.create(payload);
}

export function unusedUtilityExport(x: number) {
  return x * 2;
}

export function overlyComplexCalculator(a: number, b: number, c: number, mode: string) {
  let result = 0;
  if (a > 0) result += 1;
  if (a > 10) result += 2;
  if (b > 0) result += 3;
  if (b > 10) result += 4;
  if (c > 0) result += 5;
  if (c > 10) result += 6;
  if (mode === 'a') result += 7;
  else if (mode === 'b') result += 8;
  else if (mode === 'c') result += 9;
  else if (mode === 'd') result += 10;
  for (let i = 0; i < a; i++) {
    if (i % 2 === 0 && b > 0) result += i;
    else if (i % 3 === 0 || c > 0) result -= i;
  }
  return result > 50 ? result : result < 0 ? 0 : result;
}
