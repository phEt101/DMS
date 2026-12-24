export default function CarSvg({ plate }: { plate: string }) {
  return (
    <svg className="cb-car-svg" viewBox="0 0 160 150" width="100%" style={{ maxWidth: 150 }} aria-hidden="true">
      <ellipse cx="80" cy="100" rx="70" ry="5" fill="#000" opacity=".1" />
      {/* รูปรถบริษัท (public/car-company.png) */}
      <image href="/car-company.png" x="15" y="0" width="160" height="120" preserveAspectRatio="xMidYMid meet" />
      {/* กรอบทะเบียน */}
      <rect x="30" y="108" width="100" height="34" rx="7" fill="#fff" stroke="#1b1b2f" strokeWidth="2" />
      <rect x="34" y="112" width="92" height="26" rx="4" fill="none" stroke="#1b1b2f" strokeOpacity=".25" />
      <text
        x="80"
        y="131"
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
