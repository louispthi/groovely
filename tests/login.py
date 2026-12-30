"""Test the real Apache rules, cookie gate and packed app over loopback HTTPS."""
import io
import os
from pathlib import Path
import secrets
import subprocess
import sys
import tempfile
import time
import zipfile
from playwright.sync_api import sync_playwright

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from scripts import release
from server.activate import session_rules

def docker(*args, **kwargs):
    return subprocess.check_output(['docker', *args], text=True, **kwargs).strip()

def browser(origin, code):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'))
        c = b.new_context(ignore_https_errors=True, viewport={'width':390,'height':844}, locale='en-CA',
                          reduced_motion='reduce')
        page = c.new_page()
        page.set_default_timeout(5000)
        errors = []
        page.on('pageerror',lambda e: errors.append(str(e)))
        login = page.goto(origin+'/')
        assert login.status == 200 and login.headers['x-groovely'] == 'login'
        page.locator('#code').wait_for()
        for path in ['/app.js','/game.js','/wikidata.js','/spotify.js','/session']:
            reply = c.request.get(origin+path)
            assert reply.status == 401 and 'www-authenticate' not in reply.headers
        assert c.request.post(origin+'/login', form={'code':code}).status == 403
        for w,h in [(320,568),(1280,800),(390,844)]:
            page.set_viewport_size({'width':w,'height':h})
            page.evaluate('document.fonts.ready')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth && document.body.scrollHeight<=innerHeight')
            if os.getenv('SHOTS'):
                page.screenshot(path=f"{os.environ['SHOTS']}/Groovely-{w}.png")
        page.locator('#lang').click()
        page.locator('#code').fill('incorrect')
        page.locator('#enter').click()
        page.get_by_text('Code incorrect.',exact=False).wait_for()
        page.locator('#reveal').click()
        assert page.locator('#code').get_attribute('type')=='text'
        page.evaluate('''() => {
            Object.defineProperty(document,'hidden',{configurable:true,value:true})
            document.dispatchEvent(new Event('visibilitychange'))
            delete document.hidden
        }''')
        assert page.locator('#code').get_attribute('type')=='password'
        page.locator('#code').fill(code)
        page.locator('.remember').click()
        page.locator('#enter').click()
        page.locator('[data-action=connect]').wait_for()
        date = page.evaluate('''async () => {
            const {releaseYear} = await import('/years.js')
            return releaseYear({name:'Billie Jean',artists:[{name:'Michael Jackson'}]})
        }''')
        assert date['y'] == 1982 and date['qid'] > 0
        assert page.locator('html').get_attribute('lang')=='fr'
        assert not page.locator('#client').count()
        page.get_by_text('Réglages Spotify').click()
        assert page.locator('#client').input_value()=='c'*32
        assert page.evaluate('localStorage.getItem("clientId")') is None
        cookie = c.cookies()[0]
        assert cookie['httpOnly'] and cookie['secure'] and cookie['sameSite']=='Lax'
        assert abs(cookie['expires'] - time.time() - 90*86400)<120
        assert code not in page.evaluate('JSON.stringify([localStorage, sessionStorage])')
        page.reload()
        page.locator('[data-action=connect]').wait_for()
        assert 'Time Warp' not in page.locator('main').inner_text()
        for path in ['/demo.js','/Samples/0.m4a']:
            assert c.request.get(origin+path).status == 404
        other = c.new_page()
        other.set_default_timeout(5000)
        other.goto(origin+'/')
        other.locator('.signout').wait_for()
        other.evaluate("sessionStorage.oauth='pending'")
        page.locator('.signout').click()
        page.locator('#code').wait_for()
        other.locator('#code').wait_for()
        assert other.evaluate('sessionStorage.getItem("oauth")') is None
        other.close()
        assert not c.cookies()
        c.add_cookies([cookie])
        assert c.request.get(origin+'/session').status==401
        page.locator('#code').fill(code)
        page.locator('#code').press('Enter')
        page.locator('.signout').wait_for()
        assert c.cookies()[0]['expires']==-1
        docker('exec',cid,'sh','-c','echo 1 > "$(ls /var/www/.groovely-deploy/sessions/session-*)"')
        assert c.request.get(origin+'/session').status==401
        page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
        page.locator('#code').wait_for()
        assert not page.locator('.signout').count()
        for attempt in range(9):
            limited=c.request.post(origin+'/login',headers={'Origin':origin,'X-Groovely':'1'},form={'code':'wrong'})
            assert limited.status==(429 if attempt==8 else 401)
        assert not errors, errors
        b.close()

code = secrets.token_hex(16)
cid = docker('run','--rm','-d','-p','127.0.0.1::443','php:8.3-apache','sleep','240')
try:
    origin = 'https://'+docker('port',cid,'443/tcp')
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp)
        web = home/'html'
        web.mkdir()
        state = home/'.groovely-deploy'
        (state/'sessions').mkdir(parents=True)
        sha = subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()
        os.environ['SPOTIFY_CLIENT_ID']='c'*32
        zipfile.ZipFile(io.BytesIO(release.pack(sha))).extractall(state/'game')
        (state/'entry.html').write_bytes(Path('server/entry.html').read_bytes())
        (web/'gate.php').write_text(Path('server/gate.php').read_text().replace(release.SITE, origin))
        old = Path('install.sh').read_text().split('<<RULES\n')[1].split('\nRULES')[0]
        (web/'.htaccess').write_text(session_rules(old.replace('$credentials','/var/www/.groovely-passwd')))
        docker('cp',str(home)+'/.',cid+':/var/www')
    docker('exec','-i',cid,'php','-r',
           'file_put_contents("/var/www/.groovely-passwd","groovely:".password_hash(stream_get_contents(STDIN),PASSWORD_BCRYPT));',input=code)
    docker('exec',cid,'sh','-ec','''
        chown -R www-data:www-data /var/www
        chmod 600 /var/www/.groovely-passwd
        chmod 700 /var/www/.groovely-deploy
        a2enmod ssl rewrite
        a2ensite default-ssl
        openssl req -x509 -nodes -newkey rsa:2048 -subj /CN=localhost -days 1 \
          -keyout /etc/ssl/private/ssl-cert-snakeoil.key -out /etc/ssl/certs/ssl-cert-snakeoil.pem 2>/dev/null
        php -l /var/www/html/gate.php
    ''')
    docker('exec','-d',cid,'apache2-foreground')
    time.sleep(1)
    browser(origin, code)
    print('PASS HTTPS entry, FR, rejection, remember, release dates, Spotify-only home, session expiry and logout')
finally:
    docker('rm','-f',cid)
