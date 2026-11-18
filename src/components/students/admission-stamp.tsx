'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { formatStampDate } from '@/lib/stamp-date';

interface AdmissionStampProps {
  className?: string;
  /** Fixed letter date (e.g. the date the letter was generated). Falls back to today. */
  date?: string | null;
}

export function AdmissionStamp({ className = '', date }: AdmissionStampProps) {
  const [stampDate, setStampDate] = useState('');

  useEffect(() => {
    setStampDate(formatStampDate(date) || formatStampDate(new Date().toISOString()));
  }, [date]);

  return (
    <div className={`relative inline-block shrink-0 ${className}`} style={{ width: '170px', height: '113px' }}>
      <div className="relative w-full h-full">
        <Image
          src="/eoc.png"
          alt="VIRTUAL & LEADERSHIP EXCELLENCE PROFESSIONALS LIMITED Admissions Office Stamp"
          width={170}
          height={113}
          className="w-full h-full object-contain"
          priority
          unoptimized
        />
        {/* Dynamic date overlay */}
        <div className="absolute inset-0 pointer-events-none">
          <span 
            className="stamp-date absolute text-[10px] font-bold text-red-700 whitespace-nowrap"
            style={{ 
              left: '59.5%', 
              top: '73%', 
              transform: 'translate(-50%, -100%)' 
            }}
          >
            {stampDate}
          </span>
        </div>
      </div>

      {/* Print-specific styles to preserve stamp date positioning */}
      <style jsx global>{`
        @media print {
          .stamp-date {
            position: absolute !important;
            left: 59.5% !important;
            top: 73% !important;
            transform: translate(-50%, -100%) !important;
            text-align: center !important;
            white-space: nowrap !important;
          }
        }
      `}</style>
    </div>
  );
}
