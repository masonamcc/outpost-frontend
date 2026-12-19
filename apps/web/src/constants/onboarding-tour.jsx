import {useEffect, useLayoutEffect, useState} from "react";
import {useNavigate} from "react-router";
import {can, canSeeServers} from "../scripts/access.js";

// The walkthrough shown the first time someone signs in (and from Help).
// Each step points at a part of the page (`target`, a CSS selector) with a
// ring around it; steps without a target, or whose target isn't on screen,
// show as a card in the middle. `show(user)` leaves out steps for things the
// user's groups don't include.
const STEPS = [
    {title: 'Welcome to Carrier',
        text: (user) => `Hi ${user.username}. Carrier is the dashboard for your server rack. This quick tour shows you where everything is. It takes about a minute.`},
    {target: '.navbar-links', title: 'The menu',
        text: () => 'Every part of Carrier is a page in this menu. You only see the pages your account has access to.'},
    {target: '.host-rail', title: 'This host',
        text: () => "The page you're on, this host's IP address, and live CPU, memory, disk and container stats.",
        show: (user) => can(user, 'dashboard')},
    {target: '.home-grid', title: 'Home',
        text: () => 'Shortcuts to the things you use most. Use Customize to add, remove and reorder them.'},
    {target: '[data-tour="/servers"]', title: 'Servers',
        text: () => 'Your saved servers and devices: ping them, SSH into them, browse their files and wake them with Wake-on-LAN.',
        show: canSeeServers},
    {target: '[data-tour="/scripts"]', title: 'Scripts',
        text: () => 'Write shell scripts once and run them on any saved server.',
        show: (user) => can(user, 'scripts', 'scriptsEdit')},
    {target: '.terminal-tab', title: 'Terminal',
        text: () => 'Output from everything Carrier runs appears here, and SSH sessions open as tabs. Ctrl+` opens and closes it.'},
    {target: '[data-tour="/users"]', title: 'Users and groups',
        text: () => 'Add accounts and choose what each group can use and which servers it can see.',
        show: (user) => !!user?.isAdmin},
    {target: '[data-tour="/settings"]', title: 'Settings',
        text: () => 'Change your password and the look of Carrier, or sign out on every device.'},
    {target: '[data-tour="/help"]', title: 'Help',
        text: () => "Setup guides live here, and you can take this tour again any time. That's it. Enjoy!"},
]

// Space around the highlighted element, and between it and the card.
const RING_PADDING = 6
const CARD_GAP = 14
const CARD_WIDTH = 340
const EDGE = 12

// The element a step points at, if it's on the page and visible.
function findTarget(step) {
    if (!step.target) return null
    const element = document.querySelector(step.target)
    if (!element) return null
    const rect = element.getBoundingClientRect()
    return rect.width && rect.height ? element : null
}

// Where the card goes: beside the ring if there's room (the sidebar), else
// below it, else above it; kept inside the window.
function placeCard(ring, cardHeight) {
    const width = Math.min(CARD_WIDTH, window.innerWidth - EDGE * 2)
    const clampLeft = (left) => Math.max(EDGE, Math.min(left, window.innerWidth - width - EDGE))
    const clampTop = (top) => Math.max(EDGE, Math.min(top, window.innerHeight - cardHeight - EDGE))

    if (ring.left + ring.width + CARD_GAP + width + EDGE <= window.innerWidth && ring.width < window.innerWidth / 3) {
        return {width, left: ring.left + ring.width + CARD_GAP, top: clampTop(ring.top)}
    }
    if (ring.top + ring.height + CARD_GAP + cardHeight + EDGE <= window.innerHeight) {
        return {width, left: clampLeft(ring.left), top: ring.top + ring.height + CARD_GAP}
    }
    if (ring.top - CARD_GAP - cardHeight >= EDGE) {
        return {width, left: clampLeft(ring.left), top: ring.top - CARD_GAP - cardHeight}
    }
    return {width, left: clampLeft(ring.left), top: clampTop(ring.top + ring.height + CARD_GAP)}
}

export default function OnboardingTour({user, onClose}) {
    const navigate = useNavigate()
    const steps = STEPS.filter(step => !step.show || step.show(user))
    const [index, setIndex] = useState(0)
    const step = steps[index]
    const last = index === steps.length - 1

    // The ring around the target (null: no target, the card is centred) and
    // the card's measured height, for placing it.
    const [ring, setRing] = useState(null)
    const [cardHeight, setCardHeight] = useState(200)

    // The tour points at Home's tiles, so it starts on Home.
    useEffect(() => {
        navigate('/')
    }, [navigate])

    useLayoutEffect(() => {
        function measure() {
            const element = findTarget(step)
            if (!element) {
                setRing(null)
                return
            }
            const rect = element.getBoundingClientRect()
            setRing({
                top: rect.top - RING_PADDING,
                left: rect.left - RING_PADDING,
                width: rect.width + RING_PADDING * 2,
                height: rect.height + RING_PADDING * 2,
            })
        }
        findTarget(step)?.scrollIntoView({block: 'nearest'})
        measure()
        // Home's tiles appear a moment after navigating there.
        const retry = setTimeout(measure, 150)
        window.addEventListener('resize', measure)
        window.addEventListener('scroll', measure, true)
        return () => {
            clearTimeout(retry)
            window.removeEventListener('resize', measure)
            window.removeEventListener('scroll', measure, true)
        }
    }, [step])

    const next = () => last ? onClose() : setIndex(index + 1)
    const back = () => setIndex(Math.max(0, index - 1))

    useEffect(() => {
        function onKey(event) {
            if (event.key === 'Escape') onClose()
            else if (event.key === 'ArrowRight') next()
            else if (event.key === 'ArrowLeft') back()
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    })

    const measureCard = (element) => {
        if (element && element.offsetHeight !== cardHeight) setCardHeight(element.offsetHeight)
    }

    const cardStyle = ring ? placeCard(ring, cardHeight) : null

    return (
        <div className={`tour${ring ? '' : ' is-centred'}`} role={'dialog'} aria-modal={'true'}
             aria-labelledby={'tour-title'}>
            {ring
                ? <div className={'tour-ring'} style={ring}/>
                : <div className={'tour-backdrop'}/>}

            <div key={index} ref={measureCard} className={'tour-card fade-in'} style={cardStyle || undefined}>
                <p className={'eyebrow'}>Step {index + 1} of {steps.length}</p>
                <h3 id={'tour-title'}>{step.title}</h3>
                <p>{step.text(user)}</p>

                <div className={'tour-dots'} aria-hidden={'true'}>
                    {steps.map((dotStep, dotIndex) => (
                        <span key={dotStep.title} className={dotIndex === index ? 'is-active' : ''}/>
                    ))}
                </div>

                <div className={'tour-actions'}>
                    {!last && <button className={'btn-ghost button-small'} onClick={onClose}>Skip tour</button>}
                    <span className={'tour-spacer'}/>
                    {index > 0 && <button className={'button-small'} onClick={back}>Back</button>}
                    <button className={'button-small btn-primary'} onClick={next} autoFocus>
                        {last ? 'Finish' : index === 0 ? 'Show me around' : 'Next'}
                    </button>
                </div>
            </div>
        </div>
    )
}
