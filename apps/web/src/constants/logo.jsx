import {useId} from "react";

// Carrier mark: the Cradle, a carrier holding one module. Uses currentColor so CSS controls the color;
// the module can be given a color of its own through .logo-module (as in public/favicon.svg).
// The module's two slots are cut out of it, so whatever is behind the mark shows through them.
function Logo({size = 22}) {
    const slotsMask = useId()
    return (
        <svg
            width={size}
            height={size}
            viewBox="18 20 64 64"
            fill="none"
            aria-hidden="true"
        >
            <defs>
                <mask id={slotsMask}>
                    <rect x="37" y="30" width="26" height="30" rx="5" fill="#fff"/>
                    <rect x="42" y="36" width="16" height="3.2" rx="1.6" fill="#000"/>
                    <rect x="42" y="43" width="10" height="3.2" rx="1.6" fill="#000"/>
                </mask>
            </defs>
            <path
                d="M24 38V62a12 12 0 0 0 12 12H64a12 12 0 0 0 12-12V38"
                stroke="currentColor"
                strokeWidth="9"
                strokeLinecap="round"
            />
            <rect className="logo-module" x="37" y="30" width="26" height="30" rx="5" fill="currentColor"
                  mask={`url("#${slotsMask}")`}/>
        </svg>
    )
}

export default Logo
