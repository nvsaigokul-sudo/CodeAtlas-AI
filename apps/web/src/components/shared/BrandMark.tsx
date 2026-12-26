import { cn } from '@/lib/utils';

export function BrandMark({
  className,
  inverted = false,
}: {
  className?: string;
  inverted?: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] border transition-colors',
        inverted
          ? 'border-white/15 bg-white/10 text-[#5EEAD4]'
          : 'border-[#E5E3DC] bg-white text-[#0F766E] shadow-[0_1px_2px_rgba(17,24,39,0.04)]',
        className,
      )}
    >
      <svg
        width="17"
        height="17"
        viewBox="0 0 20 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M10 2.5L17 6.5V13.5L10 17.5L3 13.5V6.5L10 2.5Z"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M3.4 6.75L10 10.5L16.6 6.75"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
        <path d="M10 10.5V17.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="10" cy="10.5" r="1.75" fill="currentColor" />
      </svg>
    </span>
  );
}
