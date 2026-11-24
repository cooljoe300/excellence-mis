'use client';

import { useEffect } from 'react';
import { heartbeatStudentPresence } from '@/app/actions/student-presence';

const HEARTBEAT_INTERVAL_MS = 60_000;

export function PresenceHeartbeat() {
  useEffect(() => {
    let active = true;

    async function ping() {
      if (!active || document.visibilityState === 'hidden') return;
      await heartbeatStudentPresence();
    }

    void ping();
    const interval = window.setInterval(ping, HEARTBEAT_INTERVAL_MS);

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') void ping();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return null;
}
