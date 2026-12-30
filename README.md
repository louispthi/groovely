# Groovely · Solo

A private, bilingual, mobile-first game for Spotify Premium. Play against Nova on one phone. The game runs directly in the browser. Hosted sign-in uses PHP on PlanetHoster. No Swift or Xcode required.

## Personal deployment

### First installation with the setup ZIP

1. Sign into [N0C](https://mg.n0c.com/en/) for louispthibault.ca. Choose **Domains → Domain Management → Add → Subdomain**. Enter `groovely`, select `louispthibault.ca`, set the independent document root to `groovely` (the empty folder in your hosting home directory, outside public_html). Do not share the main site's root. Leave the existing site, nameservers and email records alone.
2. Wait for the subdomain to resolve and for the SSL certificate to show active in N0C. Enable HTTPS redirection if offered. The installer checks the certificate. Never accept a browser certificate warning.
3. In **Files → File Manager**, upload `Groovely-Setup.zip` into your **home directory**, alongside `groovely` and outside any website. Use **Extract Archive** there. Confirm the file `groovely-setup/install.sh` is one folder below your home directory.
4. Under **Files → Terminal**, run this single command.

       bash "$HOME/groovely-setup/install.sh"

5. Save the generated username and password in a password manager. This is a login for the game only. Don't send it in chat. The installer sets up HTTP Basic authentication, then checks via HTTPS that requests without credentials get HTTP 401 and authenticated requests can read a random marker. Once verified, it copies the site files, checks the root, JavaScript and Spotify integration files and verifies the index. If it stops, share just the error message, with any credentials and private paths hidden. Do not delete any existing site or weaken permissions. The script requires Bash, OpenSSL, curl, PHP CLI or Perl with bcrypt, and a server supporting Apache-style .htaccess. It is for first install only. Keep the hidden .groovely-passwd in your home directory, outside the site.
6. Test in private browsing. Confirm the game requires the generated password before playing. Keep the setup folder until automatic updates have been enabled. Keep the separate groovely website folder permanently.
7. Open https://groovely.louispthibault.ca/ in Safari. For Spotify use the exact root address including its trailing slash. Avoid an index.html suffix. Use Safari's Share → Add to Home Screen to install. Start authorization inside the same browsing context and avoid changing tabs during the redirect.
8. For the remote, register a Web API app in the Spotify developer dashboard with exactly https://groovely.louispthibault.ca/ as redirect URI. Use only the public Client ID. Groovely saves the public Client ID in this browser when you tap **Connect Spotify**, even if you cancel authorization. Disconnecting Spotify or signing out of Groovely keeps it. Choose **Spotify settings** while disconnected to change or forget it. Private browsing, clearing site data and switching from Safari to the Home Screen can require setup again. PKCE state is retained in session storage during login. Access and refresh tokens stay in memory. Reloading ends the game and requires a new connection.
9. Use Spotify Premium on a device you control. Select your own playlist in Groovely and tap **Play solo**. Groovely looks up dates automatically and needs at least 11 distinct playable songs with usable dates. Try 40+ to avoid repeats. Playback replaces the current queue, and Spotify may advance if left running. Keep Now Playing out of view. If playback fails, pause manually in Spotify. Close or disconnect after a session.

After **Connect Spotify**, Groovely checks for an active player before showing playlists. A single controllable phone is selected automatically. If it is inactive, Groovely requests a transfer and waits for Spotify to confirm activation. Multiple phones or an active speaker bring up a device picker. Groovely never sends a mystery song to test the connection.

If no player is ready, tap **Open Spotify**, play any song on this phone using the same Premium account and return to Groovely. The setup screen checks automatically on return. Tap **Check again** if needed. Once **Spotify connected and ready** appears, choose a playlist. The mystery song starts only when you tap **Play track**.

Groovely remembers the confirmed player across turns, games and playlists in the same Spotify session and targets its Spotify device ID when available. If the ID changes, confirm the device in Groovely even if the name looks familiar. Spotify's "already paused" or rate-limit replies do not discard it, and if the phone went dormant Groovely re-activates that same phone before playing. Disconnecting or reloading clears the session. If Spotify reports the player is gone mid-game, Groovely keeps your turn and placement, shows a recovery message with **Open Spotify**, and never switches playback to another device without asking. The in-game **Open Spotify** shortcut retries playback once when you return to the same turn within 90 seconds.

The reported personal permission was not independently verified. Spotify’s published developer policy lists games and quizzes under prohibited applications. Confirm the scope covers this app, including solo play, remote controls and hidden titles, before relying on that exception. No commercial or public use is intended. https://developer.spotify.com/policy

### How release years work

Groovely aims for the first release of the version you hear. A song can appear on an album before its single comes out. Covers by different artists get separate dates. The answer card shows the date source after you lock in your guess.

- Groovely checks Spotify track IDs and ISRCs against a local [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) index. It also matches artist credits and title when an identifier is missing from the index or a release looks like a reissue. Matching ignores common remaster suffixes and keeps live and remix labels.
- An ordinary Spotify album or single date fills gaps and can establish an earlier release. Groovely skips recognized reissues and compilations without a match, along with duplicates and undated tracks. Catalog gaps, unmarked rereleases and multiple recordings by the same performer can still yield wrong dates.
- The browser loads the 3.3 MB index on demand. No playlist data goes to Wikidata. The bundled snapshot uses CC0 structured data from [Wikidata via QLever](https://qlever.dev/wikidata). To refresh it, run `node scripts/build-years.mjs` with Node 20+ and curl at the project root, then run `npm test` and commit the generated `public/wikidata.js`. The queries are in `scripts/wikidata/`. Deployments use the committed snapshot.

### Automatic updates from GitHub

Publish this project to the `louispthi/groovely` repository. The source is public and the PlanetHoster site requires a password. The **Test and deploy Groovely** workflow tests pull requests and deploys successful pushes to `main` once the two repository secrets below are available. The first push can run before PlanetHoster is configured. In that case, GitHub shows that it skipped the upload.

1. Finish the password-protected first installation. If you installed using an earlier ZIP, upload and extract the latest setup ZIP in your home directory to get the new deployment files. Preserve the installed site and use the command in the next step.
2. In the N0C terminal, run:

       bash "$HOME/groovely-setup/enable.sh"

   This adds a dedicated SSH key for Groovely and displays the account's SSH username. The key can only invoke Groovely's update command. It cannot open a shell or update Blackboard. SSH access must be active in N0C, as for Blackboard.
3. In GitHub, open **Settings → Secrets and variables → Actions → New repository secret**. Create `PH_USER` with the SSH username printed in step 2. Create `PH_DEPLOY_KEY` with the entire contents of `groovely-actions.key` from your N0C home directory, including the BEGIN and END lines. Use N0C File Manager to open the file. The .pub file contains the public key. Keep the private key out of chat, commits and the website.
4. In GitHub Actions, select **Test and deploy Groovely → Run workflow → main** to verify the first deployment. After it succeeds, remove the temporary private key file from the N0C home directory and any local copy you downloaded. The authorized key entry and the receiver in `.groovely-deploy` must stay.
5. Open the deployed site in Safari and verify that it prompts for your game password. Test with your Spotify app's production redirect URI.

The workflow pins the SSH identity for `node5-ca.n0c.com:5022` using the host key already used by Blackboard. If N0C shows a different SSH server for this Web Project, verify its hostname, port and host key in the authenticated panel before changing the workflow. Each deployment packages tracked game assets, checks that the commit is still the tip of `main`, verifies HTTPS protection before and after updating, and preserves the password configuration. If a deployment fails during publication, the receiver attempts to restore the preceding files. The SSH upload includes empty files for the retired demo paths required by older receivers. New installations omit those paths. Updates leave unrelated files in place. A push of a new commit that reverts a change can restore the earlier game code.

Only give repository write access to people you trust to deploy the site. To disable updates, delete the `PH_DEPLOY_KEY` secret and remove the specific `groovely-actions` entry from the hosting account's authorized keys.

N0C references: [domain management](https://kb.n0c.com/en/knowledge-base/domain-management/), [file manager](https://kb.n0c.com/en/knowledge-base/n0c-filemanager/), [terminal](https://kb.n0c.com/en/knowledge-base/how-to-use-the-mg-panel-terminal/), [SSL](https://kb.n0c.com/en/knowledge-base/managing-ssl-tls/).

### Optional Spotify default for every browser

To skip entering the public app ID on new devices, add `SPOTIFY_CLIENT_ID` under **GitHub → Settings → Secrets and variables → Actions → Variables → New repository variable** and deploy the latest `main` again. Use the Spotify dashboard's public Client ID only. The value is included in the game HTML visible to everyone who can sign in. Never use the Client Secret or an account token. Locally saved IDs take precedence. Select **Spotify settings → Use site default** to remove a local override.

### Activate the Groovely login once on N0C

First confirm the Actions deployment with the entry screen assets succeeded. The original Basic login stays active until this step. The GitHub key is limited to static assets, so only the hosting account owner can change the authentication code.

In a copy of this release outside the web root, run the following command in the N0C terminal. Use Python 3.9+ and a PHP 8 web handler that runs as the hosting account. Keep the N0C internal HTTPS redirect on.

    PATH=/opt/alt/python312/bin:$PATH python3 -I server/activate.py

The activation script takes the deployment lock, keeps N0C settings, moves the game to `~/.groovely-deploy/game`, tightens the password file to mode 600 and installs the PHP entry point and updated static receiver. It checks HTTPS responses, the login scripts and anonymous denial of private assets. A failed verification restores the previous prompt and receiver. The static deployment cannot update the PHP controller, server rules or session directory. Never upload a full source archive into a web root.

Use the original game password alone as the access code. Remember me creates a 90-day session for this browser. Unchecked sign-ins expire at browser session end or after 12 hours, whichever comes first. The Secure, HttpOnly, SameSite=Lax cookie is limited to this host. Signing out of Groovely revokes this session and clears the game’s Spotify connection in other open tabs of the same browser profile. Other devices keep their own sessions. Visible tabs check the session every minute and when you return to the game. Finish Spotify sign-in in the same tab within ten minutes. Signing out of Groovely leaves the Spotify app signed in.

Verify in a private window that the HTTP address redirects to HTTPS and the page shows the ticket, with no browser password dialog. Before login, the homepage should return 200 with `X-Groovely: login`, while app.js and spotify.js return 401 without a Basic challenge. Sign in, check the Spotify connection screen, then sign out. The shared code belongs only in the login field. Never commit it to Git or send it in chat.

Run `python3 tests/login.py` with Docker, Chromium and Python Playwright to exercise Apache and PHP with a disposable HTTPS site. The login uses Outfit and a wordmark drawn from Shrikhand. Font licenses are included in `licenses/`.

## How Nova plays

Both timelines begin with the same free seed. Nova locks in a simulated prediction before the player moves. Difficulty targets 40%, 65% or 84% correct. A deliberate miss usually goes in the next gap. If every position is valid, both players score. Small decks can recycle missed songs. When Nova already owns your song, its timeline hides that card until you confirm. Nova plays a different track, identified on the result screen. First to ten correct placements wins. Both reaching ten together is a draw.

## Development

Start with Node 20+ and Python 3. No dependencies are needed for the game logic tests.

    npm test
    python3 -m http.server 3000 --bind 127.0.0.1 --directory public

In a second terminal, run python3 tests/smoke.py using Python Playwright and Chromium (set CHROMIUM to your browser path). This exercises the browser against mocked Spotify endpoints. It does not call live Spotify. Set WEBKIT=1 to run the same checks in Playwright WebKit.

Run `python3 tests/install.py` for the installer checks and `python3 tests/deploy.py` for deployment checks. They use disposable directories and simulated hosting responses. To create the first installation ZIP from a commit, run:

    git archive --prefix=groovely-setup/ --format=zip --output=Groovely-Setup.zip HEAD install.sh enable.sh scripts/release.py public

To export just the site after a commit, run git archive --format=zip --output=site.zip HEAD:public. Keep secrets and account credentials out of the repository.
