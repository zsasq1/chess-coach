import type { SVGProps } from "react";

const PATHS = {
  undo: "M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2",
  hint: "M9 18h6M10 21h4M8 14a6 6 0 1 1 8 0c-1 1-1 2-1 4H9c0-2 0-3-1-4z",
  flag: "M6 21V4h11l-2 4 2 4H6",
  send: "M4 12 20 4l-5 16-3-7z",
  close: "M6 6l12 12M18 6 6 18",
  sound: "M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11",
  mute: "M4 10v4h4l5 4V6L8 10zM17 10l4 4M21 10l-4 4",
  chat: "M4 5h16v11H11l-5 4v-4H4z",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  arrow: "M20 12H5M11 5l-7 7 7 7",
  analyse: "M10.500 3.500a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM15.700 15.700 21 21M10.500 3.500v14M3.500 10.500h14",
  gear: "M12 8.700a3.300 3.300 0 1 1 0 6.600 3.300 3.300 0 0 1 0-6.600zM10.300 2.800h3.400l.5 2.600 1.900 1.100 2.500-.9 1.700 3-2 1.700v2.400l2 1.700-1.700 3-2.500-.9-1.900 1.100-.5 2.600h-3.400l-.5-2.600-1.900-1.100-2.500.9-1.700-3 2-1.700v-2.400l-2-1.700 1.700-3 2.500.9 1.900-1.100z",
  star: "M12 3.500l2.700 5.500 6 .9-4.300 4.200 1 6-5.400-2.800-5.400 2.800 1-6L3.300 9.900l6-.9z",
  show: "M7 4.500v15l12.500-7.500z",
  retry: "M19.500 12a7.500 7.500 0 1 1-2.300-5.400M19.800 3.500v4.300h-4.300",
  check: "M4.500 12.500l5 5 10-11",
  down: "M5 9l7 7 7-7",
  clock: "M12 6.500a7.300 7.300 0 1 1 0 14.600 7.300 7.300 0 0 1 0-14.600zM12 10v4M9.800 3h4.400M12 3v3.500",
  more: "M12 5.500h.01M12 12h.01M12 18.500h.01",
  normal: "M9.200 10.500a3.700 3.700 0 1 1 5.600 0L15.500 16l2.500 2v2.500H6V18l2.500-2zM8 10.500h8",
  attack: "M13.500 3 5 13.500h6L10 21l9-11h-6z",
  greedy: "M9 3.500h6L13.500 7h-3zM10.500 7c-3.500 1.700-6 5.500-6 9 0 3 1.800 4.500 5 4.500h5c3.200 0 5-1.500 5-4.500 0-3.500-2.500-7.300-6-9M14 12.200c-.500-.800-1.200-1.200-2-1.200-1.200 0-2 .700-2 1.600 0 2.200 4 1.200 4 3.300 0 .900-.800 1.600-2 1.600-.900 0-1.700-.400-2.100-1.200",
  gambit: "M4.500 11.500v9h15v-9M3.500 7.500h17v4h-17zM12 7.500v13M12 7.500C8 7.500 6.500 3 9.500 3 11.500 3 12 7.500 12 7.500zM12 7.500c4 0 5.500-4.500 2.500-4.500C12.500 3 12 7.500 12 7.500z",
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, ...props }: { name: IconName } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1.35em"
      height="1.35em"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
      {...props}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Секундомер рядом с рейтингом: такие же часы, как в партии с другом, только цветные. */
export const Stopwatch = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 28" className={className} aria-hidden="true">
    <path d="M9 1.200h6M12 2v4M19.300 7.300l1.900-1.900" fill="none" stroke="var(--color-go-edge)" strokeWidth="2.600" strokeLinecap="round" />
    <circle cx="12" cy="16.400" r="10.800" fill="var(--color-go-edge)" />
    <circle cx="12" cy="15.600" r="10.800" fill="var(--color-go)" />
    <circle cx="12" cy="15.600" r="7.700" fill="var(--color-paper)" />
    <path d="M12 15.600 15.300 11" fill="none" stroke="var(--color-paper-ink)" strokeWidth="2.200" strokeLinecap="round" />
    <circle cx="12" cy="15.600" r="1.700" fill="var(--color-paper-ink)" />
  </svg>
);

/** Звезда, вырезанная в кружке: значок отчёта. */
export const StarDisc = ({ className = "" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path fillRule="evenodd" d="M12 0a12 12 0 1 1 0 24 12 12 0 0 1 0-24zm0 4.900-2.150 4.500-4.900.65 3.600 3.400-.9 4.900L12 15.950l4.350 2.400-.9-4.900 3.600-3.400-4.900-.65z" />
  </svg>
);
