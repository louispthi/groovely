import {releaseYear, titleKey, isrcKey} from './years.js'
// Public PKCE client. No shared secret. Tokens live only for this page session.
export const redirect = new URL('./',location.href).href
const encode = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')
const nonce = () => encode(crypto.getRandomValues(new Uint8Array(48)))
let client, access, refresh, expires, device, confirmed
let session=0
export function disconnect(){session++;client=access=refresh=expires=device=confirmed=undefined}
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
  sessionStorage.oauth=JSON.stringify({id,state,verifier,started:Date.now(),logout:localStorage.groovelySignout})
  // Remember the public ID even if the user leaves the consent screen early.
  if(id===siteId)forgetId()
  else localStorage.clientId=id
  location.assign('https://accounts.spotify.com/authorize?'+new URLSearchParams({
    client_id:id,response_type:'code',redirect_uri:redirect,state,code_challenge:challenge,
    code_challenge_method:'S256',scope:'playlist-read-private playlist-read-collaborative user-read-playback-state user-modify-playback-state'
  }))
}
// Bound both the connection and the response body. Never follow a redirect
// carrying a PKCE verifier, refresh token or authenticated player command.
async function request(url,options,readBody){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),15000)
  try{
    const res=await fetch(url,{...options,signal:controller.signal,redirect:'error',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'})
    return await readBody(res)
  }catch(e){
    if(controller.signal.aborted)throw Error('timeout')
    throw e
  }finally{clearTimeout(timer)}
}
async function exchange(params){
  const startedIn=session
  const data=await request('https://accounts.spotify.com/api/token',{method:'POST',
    body:new URLSearchParams({client_id:client,...params})},async res=>{
    if(res.status===429)throw Error('429')
    if(!res.ok){
      const reason=(await res.json().catch(()=>({}))).error
      if(res.status<500&&startedIn===session)disconnect()
      throw Error(reason==='invalid_client'?'invalidClient':reason==='invalid_grant'?'expired':'exchange')
    }
    return res.json()
  })
  if(startedIn!==session)throw Error('session')
  if(typeof data?.access_token!=='string'||!data.access_token||
     !Number.isFinite(data.expires_in)||data.expires_in<=0)throw Error('exchange')
  access=data.access_token
  refresh=data.refresh_token||refresh
  expires=Date.now()+1000*(data.expires_in-Math.min(60,data.expires_in/2))
}
export async function callback(){
  const q=new URLSearchParams(location.search)
  if(!q.has('code')&&!q.has('error'))return false
  history.replaceState(null,'',redirect)
  const pending=sessionStorage.oauth
  delete sessionStorage.oauth
  let auth
  try{auth=JSON.parse(pending)}catch{throw Error('session')}
  if(!validId(auth?.id)||!auth.verifier||!auth.state||q.getAll('state').length!==1||
     auth.state!==q.get('state')||auth.logout!==localStorage.groovelySignout)throw Error('session')
  const age=Date.now()-auth.started
  if(!Number.isFinite(age)||age<0||age>600000)throw Error('expired')
  if(q.has('error')||q.getAll('code').length!==1||!q.get('code'))throw Error(q.get('error')==='access_denied'?'denied':'auth')
  client=auth.id
  await exchange({grant_type:'authorization_code',code:q.get('code'),redirect_uri:redirect,code_verifier:auth.verifier})
  return true
}
async function api(path,body,retry=true) {
  if(!access)throw Error('auth')
  if(Date.now()>=expires&&refresh)await exchange({grant_type:'refresh_token',refresh_token:refresh})
  const hasJson=body!==undefined&&body!==null
  const result=await request('https://api.spotify.com/v1/'+path,{
    headers:{Authorization:'Bearer '+access,...(hasJson?{'Content-Type':'application/json'}:{})},
    ...(body===undefined?{}:{method:'PUT',body:hasJson?JSON.stringify(body):undefined})
  },async res=>{
    if(res.status===401)return {unauthorized:true}
    if(!res.ok){
      const detail=(await res.json().catch(()=>null))?.error
      const err=Error(String(res.status))
      if(detail&&typeof detail==='object'){
        err.reason=detail.reason
        err.detail=detail.message
      }
      throw err
    }
    return {data:res.status===204||body!==undefined?null:await res.json()}
  })
  if(!result.unauthorized)return result.data
  if(retry&&refresh){
    expires=0
    return api(path,body,false)
  }
  disconnect()
  throw Error('auth')
}
async function pages(path){
  const all=[]
  for(let offset=0;;){
    const r=await api(path+'?limit=50&offset='+offset)
    if(!Array.isArray(r?.items))throw Error('playlist')
    all.push(...r.items.filter(Boolean))
    if(!r.next)return all
    // Only advance the local offset. Never send a bearer token to a URL
    // returned in a response or loop on an unchanged page.
    const next=Number(new URL(r.next,'https://api.spotify.com/').searchParams.get('offset'))
    if(!r.items.length||!Number.isSafeInteger(next)||next<=offset||next>100000)throw Error('playlist')
    offset=next
  }
}
const validResource=id=>typeof id==='string'&&/^[a-zA-Z0-9]+$/.test(id)
export async function playlists(){
  const rows=await pages('me/playlists')
  return rows.filter(p=>validResource(p.id)&&typeof p.name==='string'&&p.name.trim())
}
export async function tracks(id){
  if(!validResource(id))throw Error('playlist')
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
    if(!validResource(a?.id)||typeof a.name!=='string'||!a.name.trim()||
       !Array.isArray(a.artists)||!a.artists.length||row.is_local||a.is_local||
       a.is_playable===false||a.restrictions?.reason||a.uri!=='spotify:track:'+a.id)continue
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
const remember=d=>({id:d.id||null,suffix:target(d.id),name:d.name||'',phone:phone(d)})
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function sameDevice(known,candidate){
  if(!known||(!known.id&&!known.name))return true
  if(known.id&&candidate.id===known.id)return true
  return Boolean(candidate.is_active&&known.phone&&phone(candidate)&&known.name&&candidate.name===known.name)
}
async function available(){
  const devices=(await api('me/player/devices'))?.devices?.filter(Boolean)||[]
  const options=devices.filter(d=>!d.is_restricted&&(d.is_active||(phone(d)&&d.id)))
  const active=devices.find(d=>d.is_active)
  if(options.length)return {options,active}
  if(active?.is_restricted||devices.some(d=>phone(d)&&d.is_restricted))throw Error('restricted')
  // An unrelated idle speaker can be listed even when the current phone is omitted.
  const state=await api('me/player')
  const current=state?.device
  if(current?.is_restricted)throw Error('restricted')
  if(!current)return {options,empty:!devices.length}
  const isActive=Boolean(state.is_playing||current.is_active!==false)
  if(!isActive&&(!phone(current)||!current.id))return {options,empty:!devices.length}
  const player={...current,is_active:isActive}
  return {options:[player],...(isActive?{active:player}:{})}
}
async function discover(choose,setup=false,prior=undefined){
  let result=await available()
  if(!result.options.length){
    // Connect sometimes registers a phone just after switching back to Safari.
    await wait(900)
    result=await available()
  }
  const {options,active,empty}=result
  if(!options.length){
    if(setup)return null
    if(empty&&!confirmed?.id&&!prior)return {player:remember({}),transferred:false} // Last resort: ask Spotify to use its active player.
    throw Error('noPhone')
  }
  const matching=prior?.id&&(!active||active.id===prior.id)?options.find(d=>d.id===prior.id):null
  const only=options.length===1?options[0]:null
  const automatic=matching||(only&&(!only.type||phone(only))&&(!active||active===only)&&sameDevice(confirmed,only)?only:null)
  const selected=automatic||(choose?await choose(options):null)
  if(!selected)return null
  let transferred=false
  if(!selected.is_active){
    const state=await activate(selected.id)
    if(setup&&!state.confirmed)return null
    transferred=state.transferred
  }
  return {player:remember(selected),transferred}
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
    return {confirmed:selected.is_active===true,transferred:false}
  }
  let selected
  for(const delay of [150,350,700,1000]){
    await wait(delay)
    const list=(await api('me/player/devices'))?.devices
    selected=list?.find(d=>d?.id===id)
    if(selected?.is_restricted)throw Error('restricted')
    if(selected?.is_active)return {confirmed:true,transferred:true}
  }
  // Some paused players remain listed as inactive. After an accepted transfer,
  // try the exact ID once if it is still reachable. Never fall back to a speaker.
  if(!selected)throw Error('transfer')
  return {confirmed:false,transferred:true}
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
    const found=await discover(choose,true)
    if(!found)return false
    device=confirmed=found.player
    return true
  }catch(e){
    if(e.message==='transfer')return false
    if(e.message==='404')throw Error('discovery')
    if(e.message==='403')throw Error('playDenied')
    throw e
  }
}
const dormant403=e=>e.message==='403'&&e.reason!=='PREMIUM_REQUIRED'&&typeof e.detail==='string'&&/restriction violated/i.test(e.detail)
export async function play(track,choose){
  let attempted
  const prior=device
  try{
    if(device!==undefined){
      try{
        await api('me/player/play'+device.suffix,{uris:[track.uri]})
        return true
      }catch(e){
        // Only rediscover on a definite missing or dormant device, never an uncertain PUT.
        if(e.message!=='404'&&!dormant403(e))throw e
        resetPlayer()
      }
    }
    const found=await discover(choose,false,prior)
    if(!found)return false
    attempted=found.player
    try{
      await api('me/player/play'+attempted.suffix,{uris:[track.uri]})
    }catch(e){
      if(!found.transferred||e.message!=='404')throw e
      await wait(500)
      await api('me/player/play'+attempted.suffix,{uris:[track.uri]})
    }
    device=confirmed=attempted
    return true
  }catch(e){
    if(e.message==='404'){
      resetPlayer()
      throw Error(attempted===undefined?'discovery':attempted.suffix?'playerLost':'noPhone')
    }
    if(e.message==='403'){
      if(attempted)resetPlayer()
      throw Error('playDenied')
    }
    throw e
  }
}
export async function pause(){
  if(device===undefined)return
  try{await api('me/player/pause'+device.suffix,null)}
  catch(e){
    if(e.message==='404')return
    if(e.message==='403'&&e.reason!=='PREMIUM_REQUIRED'){
      const state=await api('me/player').catch(()=>({is_playing:true}))
      if(!state?.is_playing)return
    }
    throw e
  }
}
