import {useState, StrictMode, useEffect} from 'react'
import { createRoot } from 'react-dom/client'
import heroImg from './assets/hero.png'
import reactLogo from './assets/react.svg'
import viteLogo from './assets/vite.svg'
import './App.css'
import './styles/navbar-styles.css'
import './styles/global-styles.css'
import Home from "./pages/home.jsx";
import {BrowserRouter, Link, Route, Routes, useParams} from "react-router";
import Settings from "./pages/settings.jsx";
import Servers from "./pages/servers.jsx";
import Navbar from "./constants/navbar.jsx";
import {executeOnTerminal} from "./scripts/server-scripts.js";

function App() {

  const [count, setCount] = useState(0)
  const [hostIP, setHostIP] = useState('')

  const [serverStatus, setServerStatus] = useState(null)

  async function fetchServerStatus() {
    try {
      const response = await executeOnTerminal('serverStatus')
      if (!response.ok) throw new Error(`HTTP ${response.status}`)

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let fullOutput = ''

      while (true) {
        const {done, value} = await reader.read()
        if (done) break
        fullOutput += decoder.decode(value)
      }

      const lines = fullOutput.split('\n')
      const get = (key) => {
        const line = lines.find(l => l.startsWith(`${key}=`))
        return line ? line.split('=')[1]?.trim() : null
      }

      setServerStatus({
        online: true,
        cpu: get('STATUS_CPU'),
        memUsed: get('STATUS_MEM_USED'),
        memTotal: get('STATUS_MEM_TOTAL'),
        diskPct: get('STATUS_DISK_PCT'),
        containersRunning: get('STATUS_CONTAINERS_RUNNING'),
        containersTotal: get('STATUS_CONTAINERS_TOTAL'),
      })
    } catch (e) {
      console.error('fetchServerStatus error', e)
      setServerStatus({online: false})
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
    fetchServerStatus()
    callFetchHostIp()
  }, []);

  return (
    <div className={'flex-column'} style={{width: "100%", height: "100vh", padding: "1rem"}}>
      <div>
        <Navbar/>
      </div>

      {/*Screens*/}
      <section className={'flex-column'} style={{flex: 1}}>
        <Routes>
          <Route path="/" element={<Home serverStatus={serverStatus} hostIP={hostIP}/>} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/servers" element={<Servers />} />
        </Routes>
      </section>
    </div>
  )
}

export default App
