import {Link, useLocation, useParams, useSearchParams} from "react-router";
import '../styles/navbar-styles.css'
import {useEffect, useState} from "react";

function Navbar() {

    function refreshPage() {
        window.location.reload()
    }

    return (
        <div>
            <section className={'navbar'}>
                <div>
                    OUTPOST
                </div>
                <div>
                    <button
                        onClick={refreshPage}
                    >Refresh</button>
                </div>
                <div className={'flex'}>
                    <Link className={'link'} to={"/"}
                    >Home</Link>
                    <Link to={"/settings"}
                    >Settings</Link>
                    <Link to={"/servers"}
                    >Servers</Link>
                </div>
            </section>
        </div>
    )
}

export default Navbar