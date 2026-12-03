interface IconProps {
  className?: string;
}

/* A tank lobbing a shell over the hill into a crater, with a gem in the
   ground. In attract mode the barrel kicks, the shell flies its arc from
   the muzzle and bursts in the crater, then settles back at the top. */
export function BlastRadiusIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <g transform="translate(0 -2)">
        <path
          d="M1 31 L1 25 Q6 22.5 11 24 Q16 25.5 20 24.5 Q22.5 28.8 25 28.4 Q28 27.8 29.5 24.5 L31 24 L31 31 Z"
          fill="#15121f"
          stroke="var(--uv-purple)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <path d="M16 27 17.4 28.4 16 29.8 14.6 28.4Z" fill="var(--laser-blue)" />
        <path
          d="M13 14 Q19 2 24.5 26"
          fill="none"
          stroke="var(--laser-blue)"
          strokeWidth="1"
          strokeDasharray="1.4 1.8"
          opacity="0.7"
        />
        <line className="gi-br-barrel" x1="8.5" y1="18.5" x2="12.6" y2="14.4" stroke="var(--toxic)" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M5 19.6 A2.5 2.5 0 0 1 10 19.6 Z" fill="var(--toxic)" />
        <rect x="3.5" y="19.2" width="8" height="3.2" rx="1" fill="var(--toxic)" />
        <rect x="3" y="21.6" width="9" height="2.2" rx="1.1" fill="var(--uv-purple)" />
        <g className="gi-br-burst" opacity="0">
          <path
            d="M24.5 19.5 25.8 23.2 29.5 22.6 26.9 25.4 29 28.5 25.2 27.3 24.5 30 23.8 27.3 20 28.5 22.1 25.4 19.5 22.6 23.2 23.2Z"
            fill="var(--orange)"
          />
          <circle cx="24.5" cy="25.4" r="1.8" fill="#fff" />
        </g>
        <circle className="gi-br-shell" cx="18.9" cy="11" r="1.6" fill="#fff" />
      </g>
    </svg>
  );
}
