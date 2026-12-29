# Groovely · Solo

A private, bilingual, mobile-first game. Play against Nova on one phone. No dependencies or build step. Serve only the contents of public over HTTPS. No Swift or Xcode required.

## Personal deployment

### First installation with the setup ZIP

1. Sign into [N0C](https://mg.n0c.com/en/) for louispthibault.ca. Choose **Domains → Domain Management → Add → Subdomain**. Enter `groovely`, select `louispthibault.ca`, set the independent document root to `groovely` (the empty folder in your hosting home directory, outside public_html). Do not share the main site's root. Leave the existing site, nameservers and email records alone.
2. Wait for the subdomain to resolve and for the SSL certificate to show active in N0C. Enable HTTPS redirection if offered. The installer checks the certificate. Never accept a browser certificate warning.
3. In **Files → File Manager**, upload `Groovely-Setup.zip` into your **home directory**, alongside `groovely` and outside any website. Use **Extract Archive** there. Confirm the file `groovely-setup/install.sh` is one folder below your home directory.
4. Under **Files → Terminal**, run this single command.

       bash "$HOME/groovely-setup/install.sh"

5. Save the generated username and password in a password manager. This is a login for the game only. Don't send it in chat. The installer sets up HTTP Basic authentication, then checks via HTTPS that requests without credentials get HTTP 401 and authenticated requests can read a random marker. Once verified, it copies the site files, checks the root, JavaScript and sample audio and verifies the index. If it stops, share just the error message, with any credentials and private paths hidden. Do not delete any existing site or weaken permissions. The script requires Bash, OpenSSL, curl, PHP CLI or Perl with bcrypt, and a server supporting Apache-style .htaccess. It is for first install only. Keep the hidden .groovely-passwd in your home directory, outside the site.
6. Test in private browsing. Confirm the game requires the generated password before playing. After a successful installation the uploaded setup ZIP and extracted groovely-setup staging folder are no longer needed. Keep the separate groovely website folder.
7. Open https://groovely.louispthibault.ca/ in Safari. Play Time Warp first. For Spotify use the exact root address including its trailing slash. Avoid an index.html suffix. Use Safari's Share → Add to Home Screen to install. Start authorization inside the same browsing context and avoid changing tabs during the redirect.
8. For the remote, register a Web API app in the Spotify developer dashboard with exactly https://groovely.louispthibault.ca/ as redirect URI. Use only the public Client ID. The browser remembers the Client ID and difficulty. PKCE state is retained in session storage during login. Access and refresh tokens stay in memory. Reloading ends the game and requires a new connection.
9. Use Spotify Premium on a device you control. Start a song and pause in Spotify to activate it. Select your own playlist in Groovely. Check the album dates for reissues. Correct them before play. Need 11 or more distinct playable songs with dates. Try 40+ to avoid repeats. Playback replaces the current queue, and Spotify may advance if left running. Keep Now Playing out of view. If playback fails, pause manually in Spotify. Close or disconnect after a session.

The reported personal permission was not independently verified. Spotify’s published developer policy lists games and quizzes under prohibited applications. Confirm the scope covers this app, including solo play, remote controls and hidden titles, before relying on that exception. No commercial or public use is intended. https://developer.spotify.com/policy

### Source and updates

Keep the source in a private repository. Hosting is independent of GitHub. Changes pushed to GitHub do not automatically deploy. For updates, back up the website and replace only the files inside public in the existing protected document root. Preserve .htaccess and the password file. The plain site ZIP contains no authentication and is only suitable for an already protected folder.

N0C references: [domain management](https://kb.n0c.com/en/knowledge-base/domain-management/), [file manager](https://kb.n0c.com/en/knowledge-base/n0c-filemanager/), [terminal](https://kb.n0c.com/en/knowledge-base/how-to-use-the-mg-panel-terminal/), [SSL](https://kb.n0c.com/en/knowledge-base/managing-ssl-tls/).

## How Nova plays

Both timelines begin with the same free seed. Nova locks in a simulated prediction before the player moves. Difficulty targets 40%, 65% or 84% correct. A deliberate miss usually goes in the next gap. If every position is valid, both players score. Small decks can recycle missed songs. When Nova already owns your song it plays a different track, identified on the result screen. First to ten correct placements wins. Both reaching ten together is a draw. Time Warp contains twelve original Sound-generated clips, with fictional names and dates.

## Development

Start with Node 20+ and Python 3. No dependencies are needed for the game logic tests.

    npm test
    python3 -m http.server 3000 --bind 127.0.0.1 --directory public

In a second terminal, run python3 tests/smoke.py using Python Playwright and Chromium (set CHROMIUM to your browser path). This exercises the browser against local audio and mocked Spotify endpoints. It does not call live Spotify.

Run `python3 tests/install.py` to exercise the installer using simulated HTTP responses on Linux. To create the first installation ZIP from a commit, run:

    git archive --prefix=groovely-setup/ --format=zip --output=Groovely-Setup.zip HEAD install.sh public

To export just the site after a commit, run git archive --format=zip --output=site.zip HEAD:public. Keep this repository private. Never add secrets or account credentials.
