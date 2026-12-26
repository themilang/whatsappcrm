import { cn } from '@/lib/utils';

/** The SajiloBhasa wordmark. Its letters turn light in dark mode. */
export function BrandLogo({ className }: { className?: string }) {
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/logo.svg" alt="SajiloBhasa" width={740} height={172} className={cn('h-8 w-auto dark:hidden', className)} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/brand/logo-dark.svg" alt="SajiloBhasa" width={740} height={172} className={cn('hidden h-8 w-auto dark:block', className)} />
    </>
  );
}
