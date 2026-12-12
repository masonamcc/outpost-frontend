import {useEffect, useState} from "react";
import {runAction} from "../scripts/api.js";

// Mount NAS view on the Servers page. Checks for cifs-utils when it opens.
export default function MountScreen({components, handleTerminalOutput}) {
    const [cifsInstalled, setCifsInstalled] = useState(null) // null = still checking

    useEffect(() => {
        let cancelled = false
        runAction('mountCheck')
            // Streams into the terminal panel and gives back the full output.
            .then(response => handleTerminalOutput(response))
            .then(output => {
                if (!cancelled) setCifsInstalled(output.split('\n').some(line => line.includes('mount.cifs')))
            })
            .catch(err => {
                console.error(err)
                if (!cancelled) setCifsInstalled(false)
            })
        return () => { cancelled = true }
    }, []) // eslint-disable-line react-hooks/exhaustive-deps

    return (
        <div className={'flex-column gap-1 fade-in'}>

            <p>"Mounting" attaches a storage device or network share to a folder, so its files show up as part of your normal file tree. </p>

            {cifsInstalled === null ?
                <p className={'stat-detail'}>Checking for cifs-utils…</p>
                : cifsInstalled ?
                <div className={'flex gap-half'} style={{alignItems: 'center'}}>
                    <div className={'success-indicator'}/>
                    <span>CIFS INSTALLED</span>
                </div>
                :
                <div className={'flex gap-1 space-between'} style={{alignItems: 'center'}}>
                    <p>Looks like you don't have cifs-utils installed. </p>
                    <button className={'button-small'}>Install CIFS</button>
                </div>
            }

            <div className={'grid has-2-col gap-1'}>
                <div className={'flex-column gap-half'}>
                    <h4>Mount</h4>
                    <select>
                        {components?.map((component, index) => (
                            <option key={index}>{component.name}</option>
                        ))}
                    </select>
                </div>
                <div className={'flex-column gap-half'}>
                    <h4>To</h4>
                    <select>
                        {components?.map((component, index) => (
                            <option key={index}>{component.name}</option>
                        ))}
                    </select>
                </div>
            </div>
        </div>
    )
}
