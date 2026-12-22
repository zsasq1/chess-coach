export type Mood = "happy" | "calm" | "worried" | "thinking";

/** Собственный персонаж: седой наставник в вязаном жилете. Лицо меняется вместе с репликой. */
export function CoachFace({ mood = "calm", className }: { mood?: Mood; className?: string }) {
  const brows = {
    happy: ["M31 41q6-5 12-1", "M57 40q6-4 12 1"],
    calm: ["M31 42q6-3 12 0", "M57 42q6-3 12 0"],
    worried: ["M31 44q6-6 12-6", "M57 38q6 0 12 6"],
    thinking: ["M31 42q6-3 12 0", "M57 37q6-4 12 0"],
  }[mood];
  const mouth = { happy: "M41 72q9 9 18 0z", calm: "M43 73q7 4 14 0", worried: "M44 75q6-4 12 0", thinking: "M45 74h9" }[mood];
  const look = mood === "thinking" ? { x: 1.500, y: -2 } : { x: 0, y: 0 };
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden="true">
      <defs>
        <clipPath id="coach-clip">
          <rect width="100" height="100" rx="14" />
        </clipPath>
      </defs>
      <g clipPath="url(#coach-clip)">
        <rect width="100" height="100" fill="#c9c8c2" />
        <path d="M0 0h25v25H0zM50 0h25v25H50zM25 25h25v25H25zM75 25h25v25H75zM0 50h25v25H0zM50 50h25v25H50z" fill="#bab9b3" />
        {/* рубашка и жилет */}
        <path d="M8 104c1-16 14-22 28-24h28c14 2 27 8 28 24z" fill="#f0ede0" />
        <path d="M16 104c1-13 9-19 19-22l15 16 15-16c10 3 18 9 19 22z" fill="#a8483a" />
        <path d="M35 82l15 16 15-16" fill="none" stroke="#86372c" strokeWidth="2.500" />
        <path d="M43 86l7 4 7-4v9l-7-4-7 4z" fill="#2f3a55" />
        {/* шея, уши, голова */}
        <path d="M40 70h20v12q-10 9-20 0z" fill="#dba681" />
        <circle cx="25" cy="52" r="6" fill="#e6b390" />
        <circle cx="75" cy="52" r="6" fill="#e6b390" />
        <path d="M26 46c0-18 11-27 24-27s24 9 24 27c0 22-9 37-24 37S26 68 26 46z" fill="#f0c3a1" />
        {/* волосы */}
        <path d="M23 50c-5-18 6-34 27-35 21 1 32 17 27 35-3-2-4-7-5-13-6-2-10-5-12-9-8 6-20 7-31 7-1 6-2 12-6 15z" fill="#dfe2dd" />
        {/* глаза */}
        <g className="coach-eyes" fill="#2a2f2b">
          <circle cx={38 + look.x} cy={51 + look.y} r="2.800" />
          <circle cx={62 + look.x} cy={51 + look.y} r="2.800" />
        </g>
        <g fill="none" stroke="#3b3f3a" strokeWidth="2">
          <circle cx="38" cy="51" r="8.500" fill="#fff" fillOpacity=".18" />
          <circle cx="62" cy="51" r="8.500" fill="#fff" fillOpacity=".18" />
          <path d="M46.500 50q3.500-2.500 7 0" />
        </g>
        <g fill="none" stroke="#c3c8c1" strokeWidth="3.500" strokeLinecap="round">
          <path d={brows[0]} />
          <path d={brows[1]} />
        </g>
        <path d="M50 54q4 6 1 9h-3" fill="none" stroke="#cf9570" strokeWidth="2.200" strokeLinecap="round" />
        {/* рот и усы */}
        <path d={mouth} fill={mood === "happy" ? "#8c3a33" : "none"} stroke="#8c3a33" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M50 64c-4-1-8 0-12 6 4 2 9 1 12-2 3 3 8 4 12 2-4-6-8-7-12-6z" fill="#dfe2dd" />
      </g>
    </svg>
  );
}
