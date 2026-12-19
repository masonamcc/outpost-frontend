import HelpScreen from "./help-screen.jsx";

// The Help page: take the tour again, and the setup guides.
export default function Help({onStartTour}) {
    return (
        <div className={'page'}>
            <div className={'card card-row help-tour'}>
                <div>
                    <h2 className={'card-title'}>Tour</h2>
                    <p className={'stat-detail'}>A quick walk through Carrier: what each page is for and where to find it.</p>
                </div>
                <button className={'btn-primary'} onClick={onStartTour}>Take the tour</button>
            </div>

            <HelpScreen/>
        </div>
    )
}
