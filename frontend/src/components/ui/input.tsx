'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        'flex h-9 w-full rounded-lg border border-[#dce2db] bg-white px-3 py-2 text-[13px] text-[#26352d] shadow-xs outline-none transition-colors placeholder:text-[#9ca3af] focus-visible:border-[#57695b] focus-visible:ring-2 focus-visible:ring-[#57695b]/20 disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      {...props}
    />
  )
);
Input.displayName = 'Input';

export { Input };
