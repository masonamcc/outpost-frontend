import { useState, StrictMode } from 'react'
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

function App() {
  const [count, setCount] = useState(0)

  return (
    <>
      <div className={'flex-vertical'}>
        <section className={'navbar'}>
          <div>
            OUTPOST
          </div>
          <div className={'pl-1-children'}>
            <Link to={"/"}>Home</Link>
            <Link to={"/settings"}>Settings</Link>
          </div>
        </section>

        {/*Screens*/}
        <section>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/settings" element={<Settings />} />
          </Routes>
        </section>

      </div>
    </>
  )
}

export default App
