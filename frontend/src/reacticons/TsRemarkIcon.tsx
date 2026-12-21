import React from 'react'

// Speech bubble with three text lines and a bottom-left tail (the "remark / annotation" glyph).
const TsRemarkIcon = (props: React.SVGProps<SVGSVGElement>) => (
    <svg
        stroke="currentColor"
        fill="currentColor"
        strokeWidth="0"
        viewBox="0 0 512 512"
        xmlns="http://www.w3.org/2000/svg"
        {...props}>
        {/* bubble body */}
        <rect x="48" y="56" width="416" height="288" rx="56" ry="56" fill="none" strokeWidth="34" />
        {/* tail, pointing down-left */}
        <path
            d="M150 344 L104 432 L230 344"
            fill="none"
            strokeWidth="34"
            strokeLinecap="round"
            strokeLinejoin="round"
        />
        {/* three text lines */}
        <line x1="128" y1="152" x2="384" y2="152" strokeWidth="30" strokeLinecap="round" />
        <line x1="128" y1="200" x2="384" y2="200" strokeWidth="30" strokeLinecap="round" />
        <line x1="128" y1="248" x2="384" y2="248" strokeWidth="30" strokeLinecap="round" />
    </svg>
)

export default TsRemarkIcon
