export function PaidStamp({ label = 'PAID' }: { label?: string }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 flex select-none items-center justify-center overflow-hidden"
    >
      <div className="-rotate-[18deg] rounded-xl border-[6px] border-rose-400/50 px-6 py-2 shadow-[inset_0_0_0_2px_rgba(251,113,133,0.35)] sm:px-10 sm:py-3">
        <span className="block text-center text-4xl font-black uppercase leading-none tracking-[0.2em] text-rose-500/40 sm:text-6xl sm:tracking-[0.25em]">
          {label}
        </span>
      </div>
    </div>
  );
}