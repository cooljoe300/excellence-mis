import Image from 'next/image';
import Link from 'next/link';
import { cn } from '@/lib/utils';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  href?: string | null;
  priority?: boolean;
}

const heights: Record<NonNullable<LogoProps['size']>, number> = {
  sm: 32,
  md: 44,
  lg: 64,
  xl: 96,
};

// logo.png is a 720x203 horizontal lockup (~3.55:1)
const ASPECT = 720 / 203;

export function Logo({ size = 'md', className, href = '/login', priority = false }: LogoProps) {
  const height = heights[size];
  const width = Math.round(height * ASPECT);

  const image = (
    <Image
      src="/logo.png"
      alt="VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED"
      width={width}
      height={height}
      priority={priority}
      className={cn('h-auto w-auto object-contain', className)}
      style={{ maxHeight: height }}
    />
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex shrink-0">
        {image}
      </Link>
    );
  }

  return <div className="inline-flex shrink-0">{image}</div>;
}
