"""Run while the local preview is on port 3000. Requires Python Playwright and Chromium."""
from playwright.sync_api import sync_playwright
import os
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'))
 t=b.new_page(viewport={'width':390,'height':844},locale='en-CA')
 t.set_default_timeout(4500)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.goto('http://127.0.0.1:3000/')
 def tap(k): t.locator('[data-action="'+k+'"]').click()
 def snap(name):
  if os.environ.get('SHOTS'):t.screenshot(path=os.environ['SHOTS']+'/'+name+'.png',full_page=True)
 snap('home')
 assert 'Time Warp' not in t.locator('main').inner_text()
 assert t.locator('[data-action=connect]').is_visible()
 tap('level0')
 t.on('dialog',lambda d:d.accept())
 # Use actual release metadata and a deliberately wrong compilation date.
 hits=[('ABBA','Dancing Queen',1976),('Michael Jackson','Billie Jean',1982),
       ('Queen','Bohemian Rhapsody - Remastered 2011',1975),('Jeff Buckley','Hallelujah',1994),
       ('Leonard Cohen','Hallelujah',1984),('Eagles','Hotel California',1976),
       ('Celine Dion','Pour que tu m’aimes encore',1995),('Rick Astley','Never Gonna Give You Up',1987),
       ('Les Cowboys Fringants','Les étoiles filantes',2004),('Whitney Houston','I Will Always Love You',1992),
       ('Dolly Parton','I Will Always Love You',1974)]
 def item(i,artist,name):
  return dict(item=dict(id=str(i),uri='spotify:track:'+str(i),name=name,artists=[dict(name=artist)],
                        album=dict(album_type='compilation',release_date='2025')))
 rows=[item(i,a,n) for i,(a,n,_) in enumerate(hits[:-1])]
 rows.extend([item(15,'Unknown','Unmatched'),item(16,'Queen','Bohemian Rhapsody')])
 requests=[]
 played=[]
 def api(route):
  url=route.request.url
  requests.append(url)
  if '/play?' in url:played.append(route.request.post_data_json['uris'][0])
  if '/token' in url:route.fulfill(json=dict(access_token='fake',expires_in=3600))
  elif '/me/playlists' in url:route.fulfill(json=dict(items=[dict(name='My playlist',id='abc')]))
  elif '/items' in url:route.fulfill(json=dict(items=rows))
  elif url.endswith('/me/player'):
   # Spotify can stop reporting the paused player between turns.
   if played:route.fulfill(status=204)
   else:route.fulfill(json=dict(device=dict(id='test')))
  else:route.fulfill(status=204)
 t.route('https://api.spotify.com/**',api)
 t.route('https://accounts.spotify.com/api/token',api)
 t.goto('http://127.0.0.1:3000/?code=test&state=lost')
 t.get_by_text('Login session lost.',exact=False).wait_for()
 from urllib.parse import urlparse,parse_qs
 attempts=[]
 def authorize(route):
  query=parse_qs(urlparse(route.request.url).query)
  assert query['redirect_uri']==['http://127.0.0.1:3000/']
  assert query['code_challenge_method']==['S256']
  attempts.append(query['client_id'][0])
  result='error=access_denied' if len(attempts)==1 else 'code=test'
  route.fulfill(status=302,headers={'Location':query['redirect_uri'][0]+'?'+result+'&state='+query['state'][0]})
 t.route('https://accounts.spotify.com/authorize**',authorize)
 t.locator('#client').fill('short')
 tap('connect')
 t.get_by_text('Enter your public Spotify Client ID.').wait_for()
 assert t.evaluate('localStorage.getItem("clientId")') is None
 t.locator('#client').fill('  '+'a'*32+'  ')
 tap('connect')
 t.get_by_text('Spotify access declined.',exact=False).wait_for()
 assert t.evaluate('localStorage.clientId')=='a'*32
 assert not t.locator('#client').count()
 t.reload()
 t.locator('[data-action=connect]').wait_for()
 assert not t.locator('#client').count()
 snap('remembered')
 tap('connect')
 t.locator('[data-action=logout]').wait_for()
 tap('logout')
 assert t.evaluate('localStorage.clientId')=='a'*32
 assert not t.locator('#client').count()
 tap('editId')
 assert t.locator('#client').input_value()=='a'*32
 t.locator('#client').fill('b'*32)
 tap('cancelId')
 tap('editId')
 assert t.locator('#client').input_value()=='a'*32
 tap('forgetId')
 assert t.locator('#client').input_value()==''
 assert t.evaluate('localStorage.getItem("clientId")') is None
 t.locator('#client').fill('b'*32)
 tap('connect')
 tap('load')
 t.get_by_text('Too few dated songs.',exact=False).wait_for()
 assert not t.locator('.year').count()
 rows.append(item(10,*hits[-1][:2]))
 snap('playlist')
 tap('load')
 t.locator('[data-action=play]').wait_for()
 assert not t.locator('input[type=number]').count()
 assert 'MYSTERY TRACK' in t.locator('main').inner_text().upper()
 assert t.locator('[data-action=lock]').is_disabled()
 snap('guess')
 tap('play')
 t.locator('[data-action=pause]').wait_for()
 t.mouse.move(145,200);t.mouse.down();t.mouse.move(265,200,steps=6);t.mouse.up()
 assert 'After ' in t.locator('main').inner_text()
 i=int(played[-1].split(':')[-1])
 assert hits[i][1]+' · '+hits[i][0] not in t.locator('main').inner_text()
 tap('lock')
 assert t.locator('.answer strong').inner_text()==str(hits[i][2])
 assert 'Wikidata' in t.locator('.answer').inner_text()
 snap('dated')
 assert '/play?' in requests[-2] and '/pause?' in requests[-1]
 # The same device should work across guesses and a manual pause/replay.
 for turn in range(2):
  tap('next')
  tap('play')
  if turn==0:
   tap('pause')
   tap('play')
  tap('lock')
  t.locator('.answer').wait_for()
 tap('next');t.locator('#lang').click()
 assert 'TITRE MYSTÈRE' in t.locator('main').inner_text().upper()
 t.set_viewport_size({'width':320,'height':568})
 assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
 tap('exit')
 t.locator('[data-action=load]').wait_for()
 assert 'Time Warp' not in t.locator('main').inner_text()
 assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
 snap('connected-fr')
 assert len(played)==4 and played[1]==played[2]
 assert sum(url.endswith('/me/player') for url in requests)==1
 assert sum(url.endswith('/play?device_id=test') for url in requests)==4
 assert sum(url.endswith('/pause?device_id=test') for url in requests)==4
 assert attempts==['a'*32,'a'*32,'b'*32]
 assert t.evaluate('localStorage.clientId')=='b'*32
 assert 'fake' not in t.evaluate('JSON.stringify([localStorage,sessionStorage])')
 assert not errors,errors
 print('PASS Spotify-only UI, drag, reveal, resize, French, exit, saved Client ID, mocked Spotify login and multi-turn remote')
 b.close()
