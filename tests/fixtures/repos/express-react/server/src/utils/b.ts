import { helperA } from './a';

export function helperB(n: number): number {
  if (n <= 0) return 0;
  return helperA(n - 1) + 1;
}
