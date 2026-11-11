import {useState} from "react";
import Keyboard from 'react-simple-keyboard'
import 'react-simple-keyboard/build/css/index.css'

function Home({serverStatus, hostIP}) {

    const [value, setValue] = useState('')
    const [show, setShow] = useState(false)
    const [layout, setLayout] = useState('default')

    const onKeyPress = (button) => {
        if (button === '{shift}' || button === '{lock}') {
            setLayout(layout === 'default' ? 'shift' : 'default')
        }
        if (button === '{enter}') setShow(false)
    }

    return (
        <div className={'page fullheight'}>
            <section className={'grid fullheight has-5-col'} style={{textAlign: "left"}}>
                <div className={'panel flex-column gap-1'}>
                    <div>
                        <p style={{margin: 0}}>Host IP:</p>
                        <h3 style={{margin: 0}}>{hostIP}</h3>
                    </div>

                    <div className={'flex '}>
                        <div className={'server-stats-div fullwidth'}>
                            <div>
                                <p>
                                    CPU: {serverStatus?.cpu}%
                                </p>
                            </div>
                            <div>
                                <p>
                                    RAM: {Math.round(serverStatus?.memUsed / 1000)}GB / {Math.round(serverStatus?.memTotal / 1000)}GB
                                </p>
                            </div>
                            <div>
                                <p>
                                    DISK UTIL: {serverStatus?.diskPct}%
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/*<input*/}
            {/*    value={value}*/}
            {/*    onFocus={() => setShow(true)}*/}
            {/*    onChange={(e) => setValue(e.target.value)}*/}
            {/*    readOnly={show}   // stops the mobile OS keyboard from opening too*/}
            {/*/>*/}
            {/*{show && (*/}
            {/*    <Keyboard*/}
            {/*        layoutName={layout}*/}
            {/*        onChange={setValue}*/}
            {/*        onKeyPress={onKeyPress}*/}
            {/*    />*/}
            {/*)}*/}
        </div>
    )
}

export default Home