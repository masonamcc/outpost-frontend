// Line icons (24×24, stroked). Each tile draws its icon twice: small in the
// corner, and large and faint behind the tile as its background.
const TILE_ICONS = {
    home: <>
        <path d={'M3 10.5L12 3l9 7.5'}/>
        <path d={'M5 9v11h5v-6h4v6h5V9'}/>
    </>,
    quick: <path d={'M13 2L4 14h7l-1 8 9-12h-7z'}/>,
    discover: <>
        <circle cx={'12'} cy={'12'} r={'2'}/>
        <path d={'M16.24 7.76a6 6 0 0 1 0 8.49M7.76 16.24a6 6 0 0 1 0-8.49M19.07 4.93a10 10 0 0 1 0 14.14M4.93 19.07a10 10 0 0 1 0-14.14'}/>
    </>,
    servers: <>
        <rect x={'3'} y={'4'} width={'18'} height={'7'} rx={'1.5'}/>
        <rect x={'3'} y={'13'} width={'18'} height={'7'} rx={'1.5'}/>
        <path d={'M7 7.5h.01M7 16.5h.01'}/>
    </>,
    savedServers: <>
        <rect x={'3'} y={'3'} width={'7'} height={'7'} rx={'1'}/>
        <rect x={'14'} y={'3'} width={'7'} height={'7'} rx={'1'}/>
        <rect x={'3'} y={'14'} width={'7'} height={'7'} rx={'1'}/>
        <rect x={'14'} y={'14'} width={'7'} height={'7'} rx={'1'}/>
    </>,
    files: <path d={'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'}/>,
    wake: <>
        <path d={'M12 3v8'}/>
        <path d={'M6.34 7.34a8 8 0 1 0 11.32 0'}/>
    </>,
    mount: <>
        <path d={'M4 6h16v5H4zM4 13h16v5H4z'}/>
        <path d={'M8 8.5h.01M8 15.5h.01'}/>
    </>,
    scripts: <>
        <path d={'M4 17l6-5-6-5'}/>
        <path d={'M12 19h8'}/>
    </>,
    access: <>
        <path d={'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z'}/>
        <path d={'M9 12l2 2 4-4'}/>
    </>,
    settings: <>
        <circle cx={'12'} cy={'12'} r={'3'}/>
        <path d={'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'}/>
    </>,
    // One person: an account.
    users: <>
        <circle cx={'12'} cy={'8'} r={'4'}/>
        <path d={'M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1'}/>
    </>,
    // Two people: a group.
    groups: <>
        <circle cx={'9'} cy={'7'} r={'4'}/>
        <path d={'M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2'}/>
        <path d={'M16 3.13a4 4 0 0 1 0 7.75M22 21v-2a4 4 0 0 0-3-3.87'}/>
    </>,
    help: <>
        <circle cx={'12'} cy={'12'} r={'10'}/>
        <path d={'M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3'}/>
        <path d={'M12 17h.01'}/>
    </>,
}

export default function TileIcon({name, className}) {
    return (
        <svg className={className} viewBox={'0 0 24 24'} fill={'none'} stroke={'currentColor'} strokeWidth={'2'}
             strokeLinecap={'round'} strokeLinejoin={'round'} aria-hidden={'true'}>
            {TILE_ICONS[name]}
        </svg>
    )
}
