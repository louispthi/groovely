import {Match} from './game.js'
import * as spotify from './spotify.js'

const $=s=>document.querySelector(s)
const main=$('main'), dialog=$('dialog')
let fr=(localStorage.lang||navigator.language).startsWith('fr')
const gated=document.documentElement.hasAttribute('data-private')
// The PHP cookie protects downloads. An already loaded tab also has its own
// in-memory Spotify session, so close it on logout or server expiry.
let ended=false, verified=Date.now(), sessionCheck
function closeSession(){
 if(ended)return
 ended=true
 spotify.disconnect()
 delete sessionStorage.oauth
 document.body.replaceChildren()
 location.replace('/')
}
async function verifySession(){
 if(!gated||ended||Date.now()-verified<60000)return
 if(!sessionCheck)sessionCheck=(async()=>{
   let res
   try{res=await fetch('/session',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout?.(8000)})}
   catch{res=await fetch('/session',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout?.(8000)})}
   if(res.status===401)return closeSession()
   if(res.status!==204)throw Error('offline')
   verified=Date.now()
 })().finally(()=>{sessionCheck=null})
 return sessionCheck
}
if(gated){
 const recheck=()=>verifySession().catch(()=>{verified=0})
 window.addEventListener('pageshow',e=>{if(e.persisted)closeSession()})
 window.addEventListener('storage',e=>{
   if(e.key==='groovelySignout'&&e.newValue)closeSession()
 })
 document.addEventListener('visibilitychange',()=>{
   verified=0
   if(!document.hidden)recheck()
 })
 setInterval(()=>{if(!document.hidden)recheck()},60000)
}
const t=(a,b)=>fr?b:a
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')
const btn=(action,text,cls='',disabled=false)=>`<button class="${cls}" data-action="${action}" ${disabled?'disabled':''}>${text}</button>`
const tab=(action,label,on)=>`<button data-action="${action}" aria-pressed="${on}">${label}</button>`
const primary=(k,s)=>btn(k,s+'<span>→</span>','primary')
const label=a=>esc(a.name)+' · '+esc(a.artist)
let screen='home', checking=false, game, tracks=[], lists=[], selection='', playing=false, busy=false, heard=false
let client=spotify.savedId(), editingId=!client
let skill=Number(localStorage.skill??1)
if(![0,1,2].includes(skill))skill=1
function message(e){
  const errors={
    offline:t('Check your internet connection and try again.','Vérifie ta connexion Internet et réessaie.'),
    timeout:t('Spotify took too long to respond. Check playback before trying again.','Spotify met trop de temps à répondre. Vérifie la lecture avant de réessayer.'),
    signout:t('Couldn’t sign out. Check your connection and try again.','Déconnexion impossible. Vérifie ta connexion et réessaie.'),
    client:t('Enter your public Spotify Client ID.','Saisis ton Client ID Spotify public.'),
    session:t('Login session lost. Start and finish sign-in in the same Safari tab.','Session perdue. Utilise le même onglet Safari du début à la fin.'),
    denied:t('Spotify access declined. Try again and approve access.','Accès refusé. Réessaie et autorise l’accès.'),
    invalidClient:t('Spotify rejected the app. Check your Client ID.','Application refusée. Vérifie ton Client ID.'),
    expired:t('Code expired or already used. Connect again.','Code expiré ou déjà utilisé. Reconnecte-toi.'),
    exchange:t('Spotify could not complete login. Check the redirect URI in Spotify settings.','Connexion incomplète. Vérifie l’URI de redirection dans les réglages Spotify.'),
    auth:t('Please reconnect to Spotify.','Reconnecte-toi à Spotify.'),
    playlist:t('Spotify returned an incomplete playlist. Refresh and try again.','Playlist incomplète. Actualise et réessaie.'),
    short:t('Too few dated songs. Choose a playlist with at least 11 distinct, playable tracks with dates.','Pas assez de titres datés. Choisis une playlist avec au moins 11 titres différents, disponibles et datés.'),
    pause:t('Pause Spotify manually, then retry your action.','Mets Spotify en pause manuellement, puis réessaie.'),
    noPhone:t('Spotify reported no available phone or active player.','Spotify ne détecte aucun téléphone disponible ni lecteur actif.'),
    transfer:t('Spotify found the phone but lost it during activation.','Spotify a détecté le téléphone, puis l’a perdu pendant l’activation.'),
    playerLost:t('Spotify couldn’t start playback on the selected device.','Spotify n’a pas pu démarrer la lecture sur l’appareil choisi.'),
    discovery:t('Spotify couldn’t check your devices. Try again.','Spotify n’a pas pu vérifier tes appareils. Réessaie.'),
    restricted:t('Spotify can’t control this device. Choose this phone in Spotify, then try again.','Spotify ne peut pas contrôler cet appareil. Sélectionne ce téléphone dans Spotify et réessaie.'),
    playDenied:t('Spotify refused playback. Check Premium and the selected device in Spotify.','Spotify a refusé la lecture. Vérifie ton abonnement Premium et l’appareil sélectionné dans Spotify.'),
    '403':t('Check Premium, app access and playlist ownership.','Vérifie Premium, l’accès et le propriétaire de la playlist.'),
    '404':t('Check your active Spotify device or choose a playlist you own.','Vérifie ton lecteur Spotify ou choisis ta propre playlist.'),
    '429':t('Spotify is busy. Wait a moment before retrying.','Spotify est occupé. Attends avant de réessayer.'),
    'Invalid deck':t('Try another playlist.','Essaie une autre playlist.'),
    catalog:t('Couldn’t load the release dates. Reload Groovely and try again.','Dates indisponibles. Recharge Groovely et réessaie.')
  }
  if(['noPhone','transfer','playerLost'].includes(e.message)){
    const hint=t('Start any song on this phone. Return here and Groovely will retry once.',
      'Lance un titre sur ce téléphone. À ton retour, Groovely réessaiera une fois.')
    $('#msg').innerHTML=`<strong>${errors[e.message]}</strong><p>${hint}</p>${openSpotify()}`
    return
  }
  $('#msg').textContent=errors[e.message]||t('Action failed. Check your connection and retry.','Échec. Vérifie ta connexion et réessaie.')
}
// Only the explicit Spotify shortcut arms a single return attempt. Ordinary
// tab switches, a different turn, and later visits must never start music.
let wake
$('#msg').addEventListener('click',e=>{
 if(e.target.id==='wake'&&!busy&&game&&!game.result)wake={track:game.track,expires:Date.now()+90000}
})
document.addEventListener('visibilitychange',()=>{
 // Returning during setup checks the device only. No song starts here.
 if(!document.hidden&&screen==='home'&&spotify.connected()&&!spotify.playerReady()&&!busy&&!dialog.open){
   run(checkPlayer)
   return
 }
 if(!wake)return
 if(document.hidden){wake.left=true;return}
 const pending=wake
 wake=null
 if(pending.left&&Date.now()<pending.expires&&!busy&&!playing&&!dialog.open&&
    screen==='board'&&!game.result&&game.track===pending.track)run(()=>act('play'))
})
function openSpotify(){
 const url=/iPhone|iPad|iPod/.test(navigator.userAgent)?'spotify:':'https://open.spotify.com/'
 return `<a id="wake" href="${url}" ${url==='spotify:'?'':'target="_blank"'} rel="noopener noreferrer">${t('Open Spotify','Ouvrir Spotify')}</a>`
}
const disconnectButton=()=>btn('logout',t('Disconnect Spotify','Déconnecter Spotify'),'id-link')
function setup(){
 const instructions=checking?
   `<h2>${t('Checking Spotify…','Vérification de Spotify…')}</h2>`:
   `<h2>${t('Start a song in Spotify','Lance un titre dans Spotify')}</h2>
   <p>${t('Leave it playing on this phone and come back here. Groovely will check the connection automatically.',
    'Laisse la musique jouer sur ce téléphone et reviens ici. Groovely vérifiera la connexion automatiquement.')}</p>
   ${openSpotify()}
   ${btn('check',t('Check again','Vérifier à nouveau'),'id-link')}`
 return `<section class="setup" role="status">
 <img src="icon.png" class="${checking?'playing':''}" alt="">
 <div class="status">${t('Spotify account connected','Compte Spotify connecté')}</div>
 ${instructions}</section>${checking?'':disconnectButton()}`
}
function home(){
 if(spotify.connected()&&(checking||!spotify.playerReady()))return setup()
 const levels=fr?['Relax','Normal','Expert']:['Chill','Normal','Expert']
 return `<section class="poster"><h1>${t('Play it.<br>Place it.','Écoute.<br>Classe.')}</h1><img src="icon.png" alt=""></section>
 <h2>${t('You vs. Nova','Toi contre Nova')}</h2>
 <div class="row tabs">${levels.map((l,i)=>tab('level'+i,l,skill===i)).join('')}</div>
 <p>${t('Beat the computer to 10 correct placements.','Place 10 titres avant ton adversaire virtuel.')}</p>
 ${connection()}`
}
function clientSettings(){
 const saved=spotify.savedId()
 if(!editingId&&saved)return primary('connect',t('Connect Spotify','Connecter Spotify'))+
   btn('editId',t('Spotify settings','Réglages Spotify'),'id-link')
 const local=saved&&saved!==spotify.siteId
 return `<div class="client-settings">
 <label>Client ID<input id="client" value="${esc(client)}" placeholder="${t('Paste public Client ID','Colle le Client ID public')}" autocapitalize="none" autocomplete="off" spellcheck="false" autocorrect="off" aria-describedby="id-help"></label>
 <small id="id-help">${t('Saved in this browser when you connect. Never enter your Client Secret.','Enregistré dans ce navigateur à la connexion. Ne saisis jamais ton Client Secret.')}</small>
 ${primary('connect',t('Connect Spotify','Connecter Spotify'))}
 ${saved?`<div class="row">${btn('cancelId',t('Cancel','Annuler'),'id-link')}${local?btn('forgetId',spotify.siteId?t('Use site default','Utiliser le réglage du site'):t('Forget Client ID','Oublier le Client ID'),'id-link'):''}</div>`:''}
 <details><summary>${t('Spotify redirect URI','URI de redirection Spotify')}</summary>
 <input readonly aria-label="Redirect URI" id="uri" value="${esc(spotify.redirect)}"></details>
 </div>`
}
function connection(){
 if(!spotify.connected())return `<h2>Spotify Premium</h2><p>${t('Use your playlists and control Spotify on your active device. Playback may replace your queue.','Utilise tes playlists et contrôle Spotify sur ton appareil actif. La file peut être remplacée.')}</p>
 ${clientSettings()}`
 return `<div class="status" role="status">${t('Spotify connected and ready','Spotify est prêt')}</div>
 <h2>${t('Your playlist','Ta playlist')}</h2>
 <p>${t('Pick a playlist with at least 11 songs. Groovely looks up the years for you.','Choisis une playlist d’au moins 11 titres. Groovely trouve les années de sortie pour toi.')}</p>
 <select id="list" aria-label="Playlist">${lists.map(a=>`<option value="${esc(a.id)}" ${selection===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select>
 ${lists.length?primary('load',t('Play solo','Jouer en solo')):primary('refresh',t('Refresh','Actualiser'))}
 ${disconnectButton()}`
}
function preparing(){
 return `<section class="art" role="status">
 <img class="playing" src="icon.png" alt="">
 <h2>${t('Preparing your mix…','Préparation du mix…')}</h2>
 <p>${t('Finding release years without spoiling the songs.','Recherche des années de sortie sans dévoiler les titres.')}</p></section>`
}
function points(name,cards,cls=''){
 const n=cards.length-1
 return `<div class="points ${cls}">${name}<b>${n}/10</b><div class="bar">${Array.from({length:10},(_,i)=>'<span class="'+(i<n?'on':'')+'"></span>').join('')}</div></div>`
}
function range([a,b]){
 if(!a)return t('Before ','Avant ')+b
 if(!b)return t('After ','Après ')+a
 return a+' – '+b
}
function timeline(cards,name){
 return '<details><summary>'+name+'</summary>'+cards.map(a=>'<p><b>'+a.y+'</b> · '+label(a)+'</p>').join('')+'</details>'
}
function board(){
 return '<div class="row">'+points(t('You','Toi'),game.you)+points('Nova',game.cpu,'cpu')+btn('exit','×','round')+'</div>'+
 (game.result?answer():question())+timeline(game.you,t('Your timeline','Ta frise'))+timeline(game.visibleCpu,t('Nova’s timeline','Frise de Nova'))
}
function question(){
 const {slot,you,canSkip}=game
 const neighbor=(a,key,arrow)=>btn(key,a?a.y+'<small>'+esc(a.name)+'</small>':arrow,'',!a)
 return `<section class="art" data-drag><small>${t('Mystery track','Titre mystère')} · ${game.round}</small>
 <img class="${playing?'playing':''}" src="icon.png" alt="">
 ${btn(playing?'pause':'play',playing?'Ⅱ Pause':heard?t('↻ Replay','↻ Réécouter'):t('▶︎ Play track','▶︎ Écouter'),'play')}</section>
 <div class="row center"><small>${t('Drag to place or tap a year','Glisse ou touche une année')}</small>${btn('skip',t('Skip »','Passer »'),'',!canSkip)}</div>
 <div class="row slots">${neighbor(you[slot-1],'left','←')}<div data-drag class="mystery">?</div>${neighbor(you[slot],'right','→')}</div>
 <div class="row center">${btn('left','←','round',!slot)}<b aria-live="polite">${range(game.bounds)}</b>${btn('right','→','round',slot===you.length)}</div>
 ${btn('lock',t('Lock it in ✓','Valider ✓'),'primary',!heard)}`
}
function source(track){
 const link=(url,name)=>`<a target="_blank" rel="noopener noreferrer" href="${url}">${name}</a>`
 const spotifyLink=link('https://open.spotify.com/track/'+encodeURIComponent(track.id),'Spotify')
 const date=track.qid?link('https://www.wikidata.org/wiki/Q'+track.qid,'Wikidata'):t('Spotify album date','Date de l’album Spotify')
 return `<small>${spotifyLink} · ${date}</small>`
}
function answer(){
 const {you,cpu}=game.result, a=you.track
 const outcome={you:t('You win!','Victoire !'),cpu:t('Nova wins','Nova gagne'),tie:t('It’s a tie!','Égalité !')}
 const outcomeText=outcome[game.winner]||(you.hit?t('Right on!','Bien joué !'):t('Missed it','Raté'))
 const row=(name,r)=>`<div class="result"><div class="row">${name}<span class="ahead">${range(r.bounds)}</span><span class="chip">${r.hit?'+1':'+0'}</span></div>
 ${r.track!==a?'<p>'+t('Different draw','Autre titre')+' · '+r.track.y+' · '+label(r.track)+'</p>':''}</div>`
 return `<section class="answer ${you.hit?'':'miss'}"><div class="kicker">${outcomeText}</div><strong>${a.y}</strong><h2>${esc(a.name)}</h2>
 <p>${esc(a.artist)}</p>${source(a)}</section>
 ${row(t('You','Toi'),you)}${row('Nova',cpu)}
 ${game.winner?primary('start',t('Rematch','Rejouer'))+btn('home',t('New game','Nouvelle partie')):primary('next',t('Next song','Titre suivant'))}`
}
function move(n){
 game.place(n)
 const html=document.createElement('template')
 html.innerHTML=question()
 const slots=$('.slots')
 slots.replaceWith(html.content.querySelector('.slots'))
 const arrows=$('[aria-live]').parentElement
 arrows.replaceWith(html.content.querySelector('[aria-live]').parentElement)
}
function draw(){
 if(ended)return
 $('#lang').textContent=fr?'EN':'FR'
 document.documentElement.lang=fr?'fr':'en'
 main.innerHTML=screen==='home'?home():screen==='preparing'?preparing():board()
 if(gated&&screen==='home')main.insertAdjacentHTML('beforeend',btn('signout',t('Sign out of Groovely','Se déconnecter de Groovely'),'signout'))
}
function rules(){
 dialog.innerHTML='<h2>'+t('How to play','Règles du jeu')+'</h2><p>'+t(
 'You and Nova start with one free song. Listen, then drag the card left for earlier or right for later. Use the arrows for single steps. Either side of an equal year counts.',
 'Vous commencez avec un titre gratuit. Écoute puis glisse à gauche pour remonter le temps ou à droite pour avancer. Les flèches permettent d’ajuster. Les deux côtés d’une même année sont acceptés.')+'</p><p>'+t(
 'Nova guesses before you move. Both timelines grow separately. If Nova already has your song, it draws another. First to ten points wins. Reaching ten together is a draw.',
 'Nova joue avant toi. Chaque frise évolue séparément. Si Nova possède déjà ton titre, un autre lui est attribué. Objectif 10 points. Égalité si vous y arrivez ensemble.')+'</p><form method="dialog"><button class="primary">'+t('Got it','Compris')+'</button></form>'
 dialog.showModal()
}
function chooseDevice(options){
 dialog.returnValue=''
 dialog.innerHTML=`<h2 id="device-title">${t('Where should we play?','Où lancer la musique ?')}</h2>
 <form method="dialog" class="players">${options.map((d,i)=>
   `<button value="${i}">${esc(d.name||d.type||'Spotify')}${d.is_active?' · '+t('Active','Actif'):''}</button>`).join('')}
 <button class="id-link" value="">${t('Cancel','Annuler')}</button></form>`
 dialog.setAttribute('aria-labelledby','device-title')
 return new Promise(resolve=>{
   dialog.addEventListener('close',()=>{
     dialog.removeAttribute('aria-labelledby')
     resolve(options[dialog.returnValue])
   },{once:true})
   dialog.showModal()
 })
}
async function play(){
 const button=$('[data-action=play]'), previous=button.textContent
 button.textContent=t('Connecting…','Connexion…')
 try{
   if(await spotify.play(game.track,chooseDevice))heard=playing=true
 }finally{button.textContent=previous}
}
async function stop(){
 if(playing){
   try{await spotify.pause()}catch(e){
     playing=false
     draw()
     throw Error('pause')
   }
 }
 playing=false
}
async function refresh(){lists=await spotify.playlists();if(!lists.some(a=>a.id===selection))selection=lists[0]?.id||''}
async function checkPlayer(){
 checking=true
 draw()
 try{
   if(await spotify.preparePlayer(chooseDevice)&&!lists.length)await refresh()
 }finally{
   checking=false
   draw()
 }
}
async function act(k){
 if(k==='check')return checkPlayer()
 if(k==='signout'&&gated){
   const res=await fetch('/logout',{method:'POST',headers:{'X-Groovely':'1'},redirect:'error',signal:AbortSignal.timeout?.(10000)}).catch(()=>null)
   if(res?.status!==204)throw Error('signout')
   try{localStorage.groovelySignout=String(Date.now())}finally{closeSession()}
   return
 }
 if(k.startsWith('level')){skill=Number(k.at(-1));localStorage.skill=skill}
 if(k==='editId'){
   editingId=true
   draw()
   $('#client').select()
   return
 }
 if(k==='forgetId'||k==='cancelId'){
   if(k==='forgetId')spotify.forgetId()
   client=spotify.savedId()
   editingId=!client
 }
 if(k==='connect')return spotify.authorize(client.trim())
 if(k==='refresh')await refresh()
 if(k==='logout'){spotify.disconnect();lists=[];tracks=[];selection='';client=spotify.savedId();editingId=!client}
 if(k==='load'&&$('#list'))selection=$('#list').value
 if((k==='load'||k==='start')&&!spotify.playerReady()){
   screen='home'
   return checkPlayer()
 }
 if(k==='load'){
   screen='preparing'
   draw()
   scrollTo(0,0)
   try{tracks=await spotify.tracks(selection)}finally{screen='home'}
   k='start'
 }
 if(k==='start'){game=new Match(tracks,skill);screen='board';heard=false}
 if(k==='home'){screen='home';game=null}
 if(k==='exit'){
   if(!confirm(t('End this game?','Quitter la partie ?')))return
   try{await stop()}finally{screen='home';game=null;playing=false;draw()}
 }
 if(k==='play')await play()
 if(['pause','skip','lock'].includes(k))await stop()
 if(k==='skip'){game.skip();heard=false}
 if(k==='left'||k==='right')return move(game.slot+(k==='left'?-1:1))
 if(k==='lock'&&heard)game.confirm()
 if(k==='next'){game.next();heard=false}
 draw()
 if(['start','exit','lock','next','home'].includes(k))scrollTo(0,0)
}
async function run(fn,check=true){
 if(busy||ended)return
 busy=true
 wake=null
 $('#msg').textContent=''
 main.inert=true
 try{
   if(check)await verifySession()
   if(!ended)await fn()
 }catch(e){
   if(ended)return
   if(!spotify.connected()&&screen==='board'){
     game=null;tracks=[];lists=[];selection='';playing=heard=false;screen='home'
   }
   if(['invalidClient','exchange'].includes(e.message))editingId=true
   if(screen==='home')draw()
   message(e);scrollTo(0,0)
 }finally{busy=false;main.inert=false}
}
main.onclick=e=>{
 const k=e.target.closest('button')?.dataset.action
 if(k)run(()=>act(k),k!=='signout')
}
$('#lang').onclick=()=>{if(!busy&&!ended){fr=!fr;localStorage.lang=fr?'fr':'en';draw()}}
$('#help').onclick=()=>{if(!busy)rules()}
main.addEventListener('click',e=>{if(e.target.id==='uri')e.target.select()})
main.onchange=main.oninput=e=>{
 const el=e.target
 if(el.id==='client')client=el.value
 if(el.id==='list')selection=el.value
}
let drag
main.onpointerdown=e=>{
 const el=e.target.closest('[data-drag]')
 if(!el||busy||e.target.closest('button')||!e.isPrimary)return
 drag={el,x:e.clientX}
 el.setPointerCapture(e.pointerId)
}
main.onpointermove=e=>{
 if(!drag)return
 const shift=Math.max(-65,Math.min(65,e.clientX-drag.x))
 drag.el.style.transform='translateX('+shift+'px) rotate('+shift/14+'deg)'
}
main.onpointerup=e=>{
 if(!drag)return
 drag.el.style.transform=''
 if(!busy&&screen==='board'&&!game.result)move(game.slot+Math.round((e.clientX-drag.x)/55))
 drag=null
}
main.onpointercancel=()=>{if(drag)drag.el.style.transform='';drag=null}
run(async()=>{
 if(await spotify.callback())return checkPlayer()
 draw()
})
