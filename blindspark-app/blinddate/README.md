# BlindSpark (first version)

## Run it
1. Install Node.js 18 or newer.
2. In this folder: `npm install`, then `npm start`.
3. Open http://localhost:3000 in a normal window and again in a private window.
4. Make two accounts and tap "Find a date" in both.

`npm test` runs an automatic check. Set DATE_SECONDS=30 for quicker trials.

## Safety filter and icebreakers
Rule-based, in assist.js. The word list is short and easy to get around, so keep
Report and block, and review data.json reports and flags yourself.

## What is demo only (do not launch publicly with these)
- No OTP and no real ID verification
- Plan switching is free; no payments
- Data is stored unencrypted in data.json
- No rate limits, admin screen for reports, account deletion or privacy notice
- Voice uses a public STUN server only; some mobile networks need a TURN server
- Microphone needs localhost or HTTPS

## Next steps
OTP and ID provider, a real database, admin moderation, account deletion,
store payments, hosting with HTTPS.
