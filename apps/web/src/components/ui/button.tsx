import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[6px] text-sm font-medium transition-all duration-150 disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none',
  {
    variants: {
      variant: {
        primary:
          'bg-[#0F766E] text-white font-medium shadow-[0_1px_2px_rgba(15,118,110,0.22)] hover:bg-[#0D5E58] active:bg-[#0A4E49]',
        dark: 'bg-[#14171A] text-white font-medium shadow-[0_1px_2px_rgba(17,24,39,0.18)] hover:bg-[#252A30] active:bg-[#0D1012]',
        secondary:
          'bg-white text-[#14171A] border border-[#D8D5CD] shadow-[0_1px_2px_rgba(17,24,39,0.03)] hover:bg-[#F5F4EF] hover:border-[#C7C3B9]',
        ghost: 'text-[#525B65] hover:text-[#14171A] hover:bg-[#EFECE4]/80',
        danger:
          'bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] hover:bg-[#FEE2E2] hover:border-[#FCA5A5]',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-9 px-4 text-sm',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-8 w-8 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  },
);
Button.displayName = 'Button';
