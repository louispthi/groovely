import {releaseYear, titleKey, isrcKey} from './years.js'
// Public PKCE client. No shared secret. Tokens live only for this page session.
export const redirect = new URL('./',location.href).href
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
const nonce = () => encode(crypto.getRandomValues(new Uint8Array(48)))
let client, access, refresh, expires, device
export function disconnect(){client=access=refresh=expires=device=undefined}
export function connected(){return !!access}

// This identifies the Spotify app, independently of any signed-in account.
const validId=id=>typeof id==='string'&&/^[a-z0-9]{32}$/i.test(id)
const configured=document.querySelector('meta[name="spotify-client-id"]')?.content
export const siteId=validId(configured)?configured:''
export function savedId(){return validId(localStorage.clientId)?localStorage.clientId:siteId}
export function forgetId(){localStorage.removeItem('clientId')}

export async function authorize(id) {
  if(!validId(id)) throw Error('client')
  const state=nonce(), verifier=nonce()
  const challenge=encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier))))
  sessionStorage.oauth=JSON.stringify({id,state,verifier})
  // Remember the public ID even if the user leaves the consent screen early.
  if(id===siteId)forgetId()
  else localStorage.clientId=id
  location.assign('https://accounts.spotify.com/authorize?'+new URLSearchParams({
    client_id:id,response_type:'code',redirect_uri:redirect,state,code_challenge:challenge,
    code_challenge_method:'S256',scope:'playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state'
  }))
}
async function exchange(params){
  const res=await fetch('https://accounts.spotify.com/api/token',{method:'POST',
    body:new URLSearchParams({client_id:client,...params})})
  if(!res.ok){
    const reason=(await res.json().catch(()=>({}))).error
    disconnect()
    throw Error(reason==='invalid_client'?'invalidClient':reason==='invalid_grant'?'expired':'exchange')
  }
  const data=await res.json()
  access=data.access_token
  refresh=data.refresh_token||refresh
  expires=Date.now()+1000*(data.expires_in-60)
}
export async function callback(){
  const q=new URLSearchParams(location.search)
  if(!q.has('code')&&!q.has('error'))return false
  history.replaceState(null,'',redirect)
  const auth=JSON.parse(sessionStorage.oauth||'null')
  delete sessionStorage.oauth
  if(!auth||auth.state!==q.get('state'))throw Error('session')
  if(!q.has('code'))throw Error(q.get('error')==='access_denied'?'denied':'auth')
  client=auth.id
  await exchange({grant_type:'authorization_code',code:q.get('code'),redirect_uri:redirect,code_verifier:auth.verifier})
  return true
}
async function api(path,body,retry=true) {
  if(!access)throw Error('auth')
  if(Date.now()>=expires&&refresh)await exchange({grant_type:'refresh_token',refresh_token:refresh})
  const res=await fetch('https://api.spotify.com/v1/'+path,{
    headers:{Authorization:'Bearer '+access,'Content-Type':'application/json'},
    ...(body===undefined?{}:{method:'PUT',body:body===null?undefined:JSON.stringify(body)})
  })
  if(res.status===401&&retry&&refresh){
    expires=0
    return api(path,body,false)
  }
  if(res.status===401){disconnect();throw Error('auth')}
  if(!res.ok)throw Error(String(res.status))
  return res.status===204||body!==undefined?null:res.json()
}
async function pages(path){
  const all=[]
  for(let offset=0;;){
    const r=await api(path+'?limit=50&offset='+offset)
    all.push(...r.items.filter(Boolean))
    if(!r.next||!r.items.length)return all
    offset+=r.items.length
  }
}
export const playlists=()=>pages('me/playlists')
export async function tracks(id){
  const base='playlists/'+encodeURIComponent(id)
  let rows
  try{rows=await pages(base+'/items')}catch(e){
    if(e.message!=='404')throw e
    rows=await pages(base+'/tracks')
  }
  const deck=[]
  const ids=new Set(), recordings=new Set(), songs=new Set()
  for(const row of rows){
    const a=row.item||row.track
    if(!a?.id||typeof a.name!=='string'||!a.name||!Array.isArray(a.artists)||!a.artists.length||a.is_local||a.is_playable===false||!/^spotify:track:[a-zA-Z0-9]+$/.test(a.uri))continue
    if(a.artists.some(x=>typeof x?.name!=='string'||!x.name))continue
    const artists=a.artists.map(x=>x.name)
    const song=titleKey(artists,a.name), recording=isrcKey(a.external_ids?.isrc)
    if(ids.has(a.id)||songs.has(song)||recordings.has(recording))continue
    const date=await releaseYear(a)
    if(!date)continue
    ids.add(a.id)
    if(song)songs.add(song)
    if(recording)recordings.add(recording)
    deck.push({id:a.id,name:a.name,artist:artists.join(', '),uri:a.uri,...date})
  }
  if(deck.length<11)throw Error('short')
  return deck
}
// Connect exposes a device type, not a link between this browser and the phone.
// Only select an inactive device automatically when it's the sole available phone.
const phone=d=>d.type?.toLowerCase()==='smartphone'
const target=id=>id?'?device_id='+encodeURIComponent(id):''
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function available(){
  const devices=(await api('me/player/devices'))?.devices?.filter(Boolean)||[]
  const options=devices.filter(d=>!d.is_restricted&&(d.is_active||(phone(d)&&d.id)))
  const active=devices.find(d=>d.is_active)
  if(options.length)return {options,active}
  if(active?.is_restricted||devices.some(d=>phone(d)&&d.is_restricted))throw Error('restricted')
  // An unrelated idle speaker can be listed even when the current phone is omitted.
  const current=(await api('me/player'))?.device
  if(current?.is_restricted)throw Error('restricted')
  if(!current)return {options,empty:!devices.length}
  const player={...current,is_active:true}
  return {options:[player],active:player}
}
async function discover(choose,setup=false){
  let result=await available()
  if(!result.options.length){
    // Connect sometimes registers a phone just after switching back to Safari.
    await wait(900)
    result=await available()
  }
  const {options,active,empty}=result
  if(!options.length){
    if(setup)return null
    if(empty)return '' // Last resort: ask Spotify to use its active player.
    throw Error('noPhone')
  }
  const only=options.length===1&&options[0]
  const automatic=only&&(!only.type||phone(only))&&(!active||active===only)
  const selected=automatic?only:await choose(options)
  if(!selected)return null
  if(!selected.is_active){
    const confirmed=await activate(selected.id)
    if(setup&&!confirmed)return null
  }
  return target(selected.id)
}

async function activate(id){
  // A successful transfer can precede the actual switch. Wait for Connect
  // before starting the mystery track. Never request resuming the old queue.
  try{await api('me/player',{device_ids:[id],play:false})}
  catch(e){
    if(e.message!=='404')throw e
    // With nothing playing there may be no session to transfer. Only try
    // direct playback if Connect still lists the exact phone we selected.
    const selected=(await api('me/player/devices'))?.devices?.find(d=>d?.id===id)
    if(selected?.is_restricted)throw Error('restricted')
    if(!selected)throw Error('transfer')
    return selected.is_active===true
  }
  let selected
  for(const delay of [150,350,700,1000]){
    await wait(delay)
    const list=(await api('me/player/devices'))?.devices
    selected=list?.find(d=>d?.id===id)
    if(selected?.is_restricted)throw Error('restricted')
    if(selected?.is_active)return true
  }
  // Some paused players remain listed as inactive. After an accepted transfer,
  // try the exact ID once if it is still reachable. Never fall back to a speaker.
  if(!selected)throw Error('transfer')
  return false
}

// Keep the working player across playlists. An empty suffix is Spotify's active
// player. Undefined means we haven't selected a device for this session yet.
function resetPlayer(){device=undefined}
export function playerReady(){return connected()&&device!==undefined}
export async function preparePlayer(choose){
  if(playerReady())return true
  try{
    // Sign-in alone does not imply the account has a usable player. Never
    // send a song to test it or count an unconfirmed transfer as ready.
    const suffix=await discover(choose,true)
    if(suffix===null)return false
    device=suffix
    return true
  }catch(e){
    if(e.message==='transfer')return false
    if(e.message==='404')throw Error('discovery')
    if(e.message==='403')throw Error('playDenied')
    throw e
  }
}
export async function play(track,choose){
  let suffix
  try{
    if(device!==undefined){
      try{
        await api('me/player/play'+device,{uris:[track.uri]})
        return true
      }catch(e){
        // Only rediscover on a definite missing device, never an uncertain PUT.
        if(e.message!=='404')throw e
        resetPlayer()
      }
    }
    suffix=await discover(choose)
    if(suffix===null)return false
    await api('me/player/play'+suffix,{uris:[track.uri]})
    device=suffix
    return true
  }catch(e){
    resetPlayer()
    if(e.message==='404')throw Error(suffix===undefined?'discovery':suffix?'playerLost':'noPhone')
    if(e.message==='403')throw Error('playDenied')
    throw e
  }
}
export async function pause(){
  if(device===undefined)return
  try{await api('me/player/pause'+device,null)}
  catch(e){resetPlayer();throw e}
}
