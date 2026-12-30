"""Run while the local preview is on port 3000. Requires Python Playwright and Chromium."""
from playwright.sync_api import sync_playwright
import os, json
with sync_playwright() as p:
 b=p.webkit.launch() if os.getenv('WEBKIT') else p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'))
 t=b.new_page(viewport={'width':390,'height':844},locale='en-CA')
 t.set_default_timeout(9000)
 errors=[]
 t.on('pageerror',lambda e:errors.append(str(e)))
 t.goto('http://127.0.0.1:3000/')
 def tap(k): t.locator('[data-action="'+k+'"]').click()
 def snap(name):
  if os.environ.get('SHOTS'):t.screenshot(path=os.environ['SHOTS']+'/'+name+'.png',full_page=True)
 def switch_back():
  t.evaluate('''() => {
   for(const hidden of [true,false]){
    Object.defineProperty(document,'hidden',{configurable:true,value:hidden})
    document.dispatchEvent(new Event('visibilitychange'))
   }
   delete document.hidden
  }''')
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
 transfers=[]
 phone=dict(id='test',type='Smartphone',name='My iPhone',is_active=False)
 devices=[]
 fail_play=False
 pause_status=204
 player_state=None
 responses=[]
 # A second playlist with equal dates guarantees a ten-round draw.
 equal_years=[item(100+i,'Test',str(i)) for i in range(11)]
 for row in equal_years:row['item']['album']=dict(album_type='album',release_date='2000')
 def api(route):
  url=route.request.url
  requests.append(url)
  if '/player/play' in url and fail_play:
   route.fulfill(status=404,json=dict(error=dict(status=404,message='Device not found')))
   return
  if '/player/pause' in url and pause_status!=204:
   route.fulfill(status=pause_status,json=dict(error=dict(status=pause_status,message='Player command failed: Restriction violated')))
   return
  if '/player/play' in url:played.append(route.request.post_data_json['uris'][0])
  if '/token' in url:route.fulfill(json=dict(access_token='fake',expires_in=3600))
  elif '/me/playlists' in url:route.fulfill(json=dict(items=[dict(name='My playlist',id='abc'),dict(name='Second',id='xyz')]))
  elif '/xyz/items' in url:route.fulfill(json=dict(items=equal_years))
  elif '/items' in url:route.fulfill(json=dict(items=rows))
  elif url.endswith('/me/player/devices'):
   route.fulfill(json=dict(devices=responses.pop(0) if responses else devices))
  elif url.endswith('/me/player') and route.request.method=='PUT':
   transfers.append(route.request.post_data_json)
   responses.extend([devices,[dict(phone,is_active=True)]])
   route.fulfill(status=204)
  elif url.endswith('/me/player'):
   if player_state is not None:route.fulfill(json=player_state)
   else:route.fulfill(status=204)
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
  destination=query['redirect_uri'][0]+'?'+result+'&state='+query['state'][0]
  if os.getenv('WEBKIT'): # Playwright WebKit cannot fulfill a route with HTTP 302.
   route.fulfill(content_type='text/html',body=f'<script>location.replace({json.dumps(destination)})</script>')
  else:route.fulfill(status=302,headers={'Location':destination})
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
 t.get_by_text('Start a song in Spotify',exact=True).wait_for()
 assert not t.locator('#list,[data-action=load],[data-action=play]').count()
 assert not t.locator('#msg').inner_text()
 assert not any('/me/playlists' in u or '/player/play' in u for u in requests)
 snap('setup')
 tap('check')
 t.locator('[data-action=check]').wait_for()
 assert not played and not transfers
 devices=[dict(phone,is_active=True)]
 switch_back()
 t.get_by_text('Spotify connected and ready',exact=True).wait_for()
 assert t.locator('#list').is_visible()
 assert not played and not transfers
 snap('ready')
 # Setup followed by playlist loading and first playback must target the confirmed phone,
 # and an already-paused 403 on exit must keep Spotify ready for changing playlists.
 devices=[]
 t.locator('#list').select_option('xyz')
 tap('load')
 t.locator('[data-action=play]').wait_for()
 assert not played and not transfers
 tap('play')
 t.locator('[data-action=pause]').wait_for()
 assert requests[-1].endswith('/play?device_id=test') and len(played)==1
 pause_status=403
 player_state=dict(is_playing=False,device=dict(phone,is_active=False))
 tap('exit')
 t.get_by_text('Spotify connected and ready',exact=True).wait_for()
 assert t.locator('#list').is_visible()
 pause_status=204
 player_state=None
 played.clear()
 tap('logout')
 devices=[dict(id='other',type='Speaker',name='Kitchen',is_active=False),phone]
 requests.clear()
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
 assert transfers==[dict(device_ids=['test'],play=False)] and not played
 assert requests.index(next(u for u in requests if u.endswith('/me/player'))) < requests.index(next(u for u in requests if '/me/playlists' in u))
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
 assert transfers==[dict(device_ids=['test'],play=False)]
 assert sum(url.endswith('/me/player/devices') for url in requests)==3
 assert sum(url.endswith('/play?device_id=test') for url in requests)==4
 assert sum(url.endswith('/pause?device_id=test') for url in requests)==4
 # Switching playlists after exiting AND after finishing must keep the
 # successful phone, even if Spotify no longer advertises it while paused.
 devices=[]
 t.locator('#list').select_option('xyz')
 tap('load')
 for i in range(10):
  if i:tap('next')
  tap('play')
  t.locator('[data-action=pause]').wait_for()
  assert requests[-1].endswith('/play?device_id=test'),requests[-1]
  assert int(played[-1].split(':')[-1])>=100
  tap('lock')
  t.locator('.answer').wait_for()
 tap('home')
 t.locator('#list').select_option('abc')
 tap('load');tap('play')
 t.locator('[data-action=pause]').wait_for()
 assert requests[-1].endswith('/play?device_id=test')
 assert int(played[-1].split(':')[-1])<100
 assert len(played)==15 and len(transfers)==1
 assert sum(url.endswith('/me/player/devices') for url in requests)==3
 tap('exit');tap('logout')
 # Multiple devices and cancellation are handled before the playlist screen.
 devices=[phone,dict(phone,id='second',name='Other <phone> & friends')]
 tap('connect')
 t.get_by_text('Où lancer la musique ?').wait_for()
 assert t.get_by_text('Other <phone> & friends',exact=True).is_visible()
 assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
 snap('devices-fr')
 t.get_by_text('Annuler',exact=True).click()
 t.locator('dialog').wait_for(state='hidden')
 t.wait_for_function("!document.querySelector('main').inert")
 t.get_by_text('Lance un titre dans Spotify',exact=True).wait_for()
 assert not t.locator('[data-action=load], [data-action=play]').count()
 assert t.evaluate('document.documentElement.scrollWidth<=innerWidth')
 snap('setup-fr')
 devices=[dict(phone,is_active=True)]
 tap('check')
 t.get_by_text('Spotify est prêt',exact=True).wait_for()
 assert len(played)==15 and len(transfers)==1
 tap('load')
 # Advance into round 2, then verify a genuine mid-game player loss preserves
 # the turn, never silently switches to another phone, and recovers cleanly.
 t.locator('#list').wait_for(state='detached')
 tap('play')
 t.locator('[data-action=pause]').wait_for()
 tap('lock')
 t.locator('.answer').wait_for()
 tap('next')
 t.locator('button.round:is([data-action=left],[data-action=right]):not([disabled])').first.click()
 preserved_round=t.locator('.art small').inner_text()
 preserved_bounds=t.locator('[aria-live]').inner_text()
 assert '2' in preserved_round
 devices=[dict(id='speaker',type='Speaker',is_active=False)]
 fail_play=True
 tap('play')
 t.get_by_text('Spotify ne détecte aucun téléphone',exact=False).wait_for()
 fail_play=False
 assert len(played)==16 and len(transfers)==1
 assert t.locator('.art small').inner_text()==preserved_round
 assert t.locator('[aria-live]').inner_text()==preserved_bounds
 assert t.locator('[data-action=lock]').is_disabled()
 snap('recovery-fr')
 assert t.get_by_text('Ouvrir Spotify',exact=True).is_visible()
 # Even if another inactive phone is listed alone, never switch to it silently.
 devices=[dict(phone,id='other',name='Other Phone',is_active=False)]
 tap('play')
 t.get_by_text('Où lancer la musique ?').wait_for()
 t.get_by_text('Annuler',exact=True).click()
 t.locator('dialog').wait_for(state='hidden')
 t.wait_for_function("!document.querySelector('main').inert")
 assert len(played)==16 and t.locator('.art small').inner_text()==preserved_round
 # Repeat the loss to re-arm the recovery message, then model an iOS app switch.
 # Only the explicit shortcut should arm playback, once, on return to the same question.
 devices=[dict(id='speaker',type='Speaker',is_active=False)]
 fail_play=True
 tap('play')
 t.get_by_text('Spotify ne détecte aucun téléphone',exact=False).wait_for()
 fail_play=False

 switch_back()
 assert t.locator('#wake').is_visible()
 assert t.locator('#wake').get_attribute('href') in ['spotify:','https://open.spotify.com/']
 t.locator('#wake').evaluate("a=>a.addEventListener('click',e=>e.preventDefault())")
 t.locator('#wake').click()
 devices=[dict(phone,id='second'),phone]
 switch_back()
 t.get_by_text('Où lancer la musique ?').wait_for()
 t.get_by_text('Annuler',exact=True).click()
 t.locator('dialog').wait_for(state='hidden')
 t.wait_for_function("!document.querySelector('main').inert")
 switch_back()
 assert not t.locator('main').evaluate('el=>el.inert')
 t.locator('#lang').click()
 tap('play')
 t.get_by_text('Where should we play?').wait_for()
 t.locator('dialog button[value="1"]').click()
 t.locator('[data-action=pause]').wait_for()
 assert len(played)==17 and transfers[-1]==dict(device_ids=['test'],play=False)
 assert '2' in t.locator('.art small').inner_text()
 assert t.locator('[data-action=lock]').is_enabled()
 assert not t.locator('#msg').inner_text()
 tap('exit')
 t.locator('[data-action=load]').wait_for()
 assert attempts==['a'*32,'a'*32,'b'*32,'b'*32]
 assert t.evaluate('localStorage.clientId')=='b'*32
 assert 'fake' not in t.evaluate('JSON.stringify([localStorage,sessionStorage])')
 assert not errors,errors
 print('PASS Spotify-only UI, drag, reveal, resize, French, exit, Spotify setup before play, playlist changes, session reset and return retry (mocked)')
 b.close()
