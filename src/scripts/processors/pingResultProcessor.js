// True if `ping` output shows the host answered (less than 100% packet loss).
// Matches on the number, because "100% packet loss" also contains the text
// "0% packet loss".
export async function processPingResults(results) {
    console.log('Processing ping results')
    let pingSuccess = false
    results.forEach((result) => {
        const match = result.match(/([\d.]+)% packet loss/)
        if (match && Number(match[1]) < 100) {
            pingSuccess = true
        }
    })
    return pingSuccess
}
