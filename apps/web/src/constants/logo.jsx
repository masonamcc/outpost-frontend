// Outpost mark: a flag on a pole. Uses currentColor so CSS controls the color.
function Logo({size = 22}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M6 21V3"/>
            <path d="M6 4h11l-2.5 4L17 12H6" fill="currentColor" fillOpacity=".25"/>
            <path d="M3 21h8"/>
        </svg>
    )
}

export default Logo
