export default function CarSvg({ plate }: { plate: string }) {
  return (
    <svg className="cb-car-svg" viewBox="0 0 160 124" width="100%" style={{ maxWidth: 150 }} aria-hidden="true">
      <ellipse cx="80" cy="80" rx="68" ry="6" fill="#000" opacity=".12" />
      <path
        d="M10 60 Q10 49 23 47 L41 45 L55 27 Q58 24 63 24 H103 Q109 24 113 28 L129 45 L143 48 Q151 50 151 60 V68 Q151 71 148 71 H13 Q10 71 10 68 Z"
        fill="var(--cb-pr, #4f3be0)"
      />
      <path d="M50 45 L60 30 H81 V45 Z M86 45 V30 H102 Q105 30 107 33 L119 45 Z" fill="#dbe7ff" />
      <path d="M83 31 V68" stroke="#fff" strokeOpacity=".35" strokeWidth="1.5" />
      <rect x="141" y="51" width="8" height="5" rx="2.5" fill="#ffe27a" />
      <rect x="11" y="51" width="6" height="5" rx="2.5" fill="#ff7b7b" />
      <path d="M12 64 H148" stroke="#000" strokeOpacity=".12" strokeWidth="2" />
      <g>
        <circle cx="42" cy="71" r="12" fill="#23253a" />
        <circle cx="42" cy="71" r="5.5" fill="#cfd3e6" />
        <circle cx="118" cy="71" r="12" fill="#23253a" />
        <circle cx="118" cy="71" r="5.5" fill="#cfd3e6" />
      </g>
      <rect x="30" y="92" width="100" height="28" rx="7" fill="#fff" stroke="#1b1b2f" strokeWidth="2" />
      <rect x="34" y="96" width="92" height="20" rx="4" fill="none" stroke="#1b1b2f" strokeOpacity=".25" />
      <text
        x="80"
        y="111"
        textAnchor="middle"
        fontSize="15"
        fontWeight="700"
        fill="#1b1b2f"
        fontFamily="'Noto Sans Thai', sans-serif"
      >
        {plate}
      </text>
    </svg>
  )
}
