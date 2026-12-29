# Groovely · Solo

A private, bilingual, mobile-first game. Play against Nova on one phone. No dependencies or build step. Serve only the contents of public over HTTPS. No Swift or Xcode required.

## Personal deployment

1. In PlanetHoster N0C, use a dedicated document root for groovely.louispthibault.ca. If it already exists, verify that it is unused before making changes. Point the subdomain to that site without altering the root domain or email records. Enable SSL and HTTPS redirects.
2. Protect the entire directory in N0C with a private password before uploading. Verify from a signed-out private window that the root, app.js and Samples/0.m4a all require authentication. This static app does not enforce access itself. Extract the site ZIP into the document root, or upload the contents of public. Keep tests, .git, archives and this document outside it.
3. Open https://groovely.louispthibault.ca/ in Safari. Play Time Warp first. For Spotify use the exact root address including its trailing slash. Avoid an index.html suffix. Use Safari's Share → Add to Home Screen to install. Start authorization inside the same browsing context and avoid changing tabs during the redirect.
4. For the remote, register a Web API app in the Spotify developer dashboard with exactly https://groovely.louispthibault.ca/ as redirect URI. Use only the public Client ID. The browser remembers the Client ID and difficulty. PKCE state is retained in session storage during login. Access and refresh tokens stay in memory. Reloading ends the game and requires a new connection.
5. Use Spotify Premium on a device you control. Start a song and pause in Spotify to activate it. Select your own playlist in Groovely. Check the album dates for reissues. Correct them before play. Need 11 or more distinct playable songs with dates. Try 40+ to avoid repeats. Playback replaces the current queue, and Spotify may advance if left running. Keep Now Playing out of view. If playback fails, pause manually in Spotify. Close or disconnect after a session.

The reported personal permission was not independently verified. Spotify’s published developer policy lists games and quizzes under prohibited applications. Confirm the scope covers this app, including solo play, remote controls and hidden titles, before relying on that exception. No commercial or public use is intended. https://developer.spotify.com/policy

## How Nova plays

Both timelines begin with the same free seed. Nova locks in a simulated prediction before the player moves. Difficulty targets 40%, 65% or 84% correct. A deliberate miss usually goes in the next gap. If every position is valid, both players score. Small decks can recycle missed songs. When Nova already owns your song it plays a different track, identified on the result screen. First to ten correct placements wins. Both reaching ten together is a draw. Time Warp contains twelve original Sound-generated clips, with fictional names and dates.

## Development

Start with Node 20+ and Python 3. No dependencies are needed for the game logic tests.

    npm test
    python3 -m http.server 3000 --bind 127.0.0.1 --directory public

In a second terminal, run python3 tests/smoke.py using Python Playwright and Chromium (set CHROMIUM to your browser path). This exercises the browser against local audio and mocked Spotify endpoints. It does not call live Spotify.

To export just the site after a commit, run git archive --format=zip --output=site.zip HEAD:public. Keep this repository private. Never add secrets or account credentials.
