import '../scripts/server-scripts.js'
import {addAServer, executeOnTerminal} from "../scripts/server-scripts.js";
import {useEffect, useState} from "react";
import Keyboard from 'react-simple-keyboard'

function Servers() {

    const [hostIP, setHostIP] = useState('')

    const callAddAServer = async function() {
        console.log('Calling function')
        const response = await addAServer()
        if (response) {
            console.log(response)
        }
    }

    const callFetchHostIp = async function() {
        console.log("Fetching the host's Ip Address")
        const call = await executeOnTerminal('fetchHostIp')
        const response = await call.text()
        if (response) {
            const ip = Array.from(response.split(' '))
            setHostIP(ip[0])
        }
    }

    useEffect(() => {
        callFetchHostIp()
    }, []);

    return (
        <>
            <h3>Servers</h3>
            <div className={'flex'} style={{justifyContent: 'flex-start'}}>
                <div style={{textAlign: 'left'}}>
                    <div>
                        <p>Host IP</p>
                        <h2>{hostIP}</h2>
                    </div>

                    <button
                        onClick={callAddAServer}
                    >Add a Server
                    </button>
                </div>

            </div>
        </>
    )
}
export default Servers