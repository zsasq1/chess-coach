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
