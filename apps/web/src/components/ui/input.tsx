import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = 'text', ...props }, ref) => (
    <input
      type={type}
      ref={ref}
      className={cn(
        'flex h-10 w-full rounded-[6px] border border-[#D8D5CD] bg-white px-3 py-2 text-sm text-[#14171A] placeholder:text-[#8A929B] shadow-[0_1px_2px_rgba(17,24,39,0.02)] transition-colors duration-150 focus:border-[#0F766E] focus:ring-2 focus:ring-[#0F766E]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F5F4EF] disabled:opacity-60',
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
