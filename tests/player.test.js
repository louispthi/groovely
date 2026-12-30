import test from 'node:test'
import assert from 'node:assert/strict'

// All Web API calls are intercepted. No Spotify account or real playback.
globalThis.location=new URL('https://example.test/?code=mock&state=test')
globalThis.history={replaceState(){}}
globalThis.localStorage={}
globalThis.document={querySelector(){}}
const player=await import('../public/spotify.js')
const track={uri:'spotify:track:mock'}
const phone={id:'phone',type:'Smartphone',name:'My iPhone',is_active:false,is_restricted:false}
const active={...phone,is_active:true}
const speaker={id:'other',type:'speaker',name:'Kitchen',is_active:false}
const list=(...devices)=>({devices})
const discover='player/devices', start='player/play?device_id=phone', pause='player/pause?device_id=phone'
const calls=[],bodies=[]
let replies
globalThis.fetch=async (url,init)=>{
  if(url.endsWith('/api/token'))return Response.json({access_token:'mock',expires_in:3600})
  calls.push(url.split('/v1/me/')[1])
  bodies.push(init.body?JSON.parse(init.body):null)
  assert.equal(init.method||'GET',calls.at(-1)===discover||(!init.body&&calls.at(-1)==='player')?'GET':'PUT')
  const reply=replies.shift()
  assert.notEqual(reply,undefined,'unexpected request: '+url)
  if(reply instanceof Error)throw reply
  return typeof reply==='number'?new Response(null,{status:reply}):Response.json(reply)
}
async function reconnect(){
  player.disconnect()
  globalThis.sessionStorage={oauth:JSON.stringify({state:'test',id:'a'.repeat(32),verifier:'mock',started:Date.now()})}
  await player.callback()
}
test.beforeEach(async()=>{
  await reconnect()
  calls.length=bodies.length=0
})
test('inactive phone transfers once, waits for activation, and stays selected across turns',async()=>{
  replies=[list(speaker,phone),204,list(phone),list(active),204,204,204,204]
  for(let i=0;i<2;i++){
    assert.equal(await player.play(track),true)
    await player.pause()
  }
  assert.deepEqual(calls,[discover,'player',discover,discover,start,pause,start,pause])
  assert.deepEqual(bodies[1],{device_ids:['phone'],play:false})
  assert.deepEqual(bodies[4],{uris:[track.uri]})
})
test('disconnecting discards the working player before a new Spotify session',async()=>{
  replies=[list(active,speaker),204,204,list(active),204]
  await player.play(track)
  await player.pause()
  await reconnect()
  await player.play(track)
  assert.deepEqual(calls,[discover,start,pause,discover,start])
})
test('expired cached target rediscovers the new phone and pauses on the right device',async()=>{
  replies=[list(active),204,204,404,list({...active,id:'new&phone'}),204,204]
  await player.play(track)
  await player.pause()
  await player.play(track)
  await player.pause()
  assert.deepEqual(calls,[discover,start,pause,start,discover,'player/play?device_id=new%26phone','player/pause?device_id=new%26phone'])
})
test('a missing player state or a null ID still permits active-player commands',async()=>{
  for(const state of [204,{device:{id:null}}]){
    await reconnect()
    replies=state===204?[list(),204,list(),204,204,204]:[list(),state,204,204]
    await player.play(track)
    await player.pause()
  }
  assert.deepEqual(calls,[discover,'player',discover,'player','player/play','player/pause',discover,'player','player/play','player/pause'])
})
test('a genuinely offline player gets a fresh lookup on manual retry',async()=>{
  replies=[list(),204,list(),204,404,list(active),204]
  await assert.rejects(player.play(track),{message:'noPhone'})
  await player.play(track)
  assert.deepEqual(calls,[discover,'player',discover,'player','player/play',discover,start])
})
test('no commands to restricted devices, inactive speakers, or inactive phones without an ID',async()=>{
  replies=[list({...active,is_restricted:true}),list(speaker),204,list(speaker),204,list({...phone,id:null}),204,list({...phone,id:null}),204,list(),{device:{is_restricted:true}}]
  for(const message of ['restricted','noPhone','noPhone','restricted']){
    await assert.rejects(player.play(track),{message})
  }
  assert.deepEqual(calls,[discover,...Array(5).fill([discover,'player']).flat()])
})
test('multiple phones require a choice and cancelling leaves playback untouched',async()=>{
  const options=[phone,{...active,id:'second'}]
  replies=[list(...options,speaker),list(...options,speaker),204]
  assert.equal(await player.play(track,choices=>{assert.deepEqual(choices,options);return null}),false)
  await player.pause()
  assert.deepEqual(calls,[discover])
  await player.play(track,choices=>choices[1])
  assert.deepEqual(calls,[discover,discover,'player/play?device_id=second'])
})
test('an active speaker alongside the phone requires a choice',async()=>{
  replies=[list({...speaker,is_active:true},phone),204,list(active),204]
  await player.play(track,choices=>choices.find(d=>d.id==='phone'))
  assert.deepEqual(calls,[discover,'player',discover,start])
})
test('transfer timeout and new restrictions never play on a different device',async()=>{
  replies=[list(phone),204,list(),list(speaker),list(phone),list(),list(phone),204,list({...active,is_restricted:true})]
  await assert.rejects(player.play(track),{message:'transfer'})
  await assert.rejects(player.play(track),{message:'restricted'})
  assert.deepEqual(calls,[discover,'player',discover,discover,discover,discover,discover,'player',discover])
})
test('no retries on denied, rate limited or uncertain commands',async()=>{
  replies=[list(phone),403,list(active),429,list(active),500,list(phone),new Error('offline'),list(phone),404,list()]
  for(const message of ['playDenied','429','500','offline','transfer']){
    await assert.rejects(player.play(track),{message})
  }
  assert.deepEqual(calls,[discover,'player',discover,start,discover,start,discover,'player',discover,'player',discover])
})

test('an active speaker alone needs confirmation, including when absent from the device list',async()=>{
  const remote={...speaker,is_active:true}
  replies=[list(remote),list(),{device:remote},204]
  assert.equal(await player.play(track,()=>null),false)
  await player.play(track,choices=>choices[0])
  assert.deepEqual(calls,[discover,discover,'player','player/play?device_id=other'])
})
test('an accepted transfer with a stale inactive flag tries only that phone',async()=>{
  replies=[list(phone),204,...Array(4).fill(list(phone,speaker)),204]
  await player.play(track)
  assert.deepEqual(calls,[discover,'player',discover,discover,discover,discover,start])
})

test('a delayed phone is discovered before asking for manual activation',async()=>{
  replies=[list(),204,list(active),204]
  await player.play(track)
  assert.deepEqual(calls,[discover,'player',discover,start])
})
test('an unrelated idle speaker does not hide the current player',async()=>{
  replies=[list(speaker),{device:active},204]
  await player.play(track)
  assert.deepEqual(calls,[discover,'player',start])
})
test('a missing transfer session still allows direct play to the same listed phone',async()=>{
  replies=[list(phone),404,list(phone,speaker),204]
  await player.play(track)
  assert.deepEqual(calls,[discover,'player',discover,start])
})
test('a failed transfer never sends playback to a replacement phone',async()=>{
  replies=[list(phone),404,list({...active,id:'different'})]
  await assert.rejects(player.play(track),{message:'transfer'})
  assert.deepEqual(calls,[discover,'player',discover])
})
test('failed discovery and failed targeted playback have distinct errors',async()=>{
  replies=[404,list(active),404]
  await assert.rejects(player.play(track),{message:'discovery'})
  await assert.rejects(player.play(track),{message:'playerLost'})
  assert.deepEqual(calls,[discover,discover,start])
})

test('setup requires a player and never sends a track as a probe',async()=>{
  replies=[list(),204,list(),204]
  assert.equal(await player.preparePlayer(),false)
  assert.equal(player.playerReady(),false)
  assert.deepEqual(calls,[discover,'player',discover,'player'])
})
test('setup confirms activation before allowing playlists and retains the device',async()=>{
  replies=[list(phone),204,list(phone),list(active),204]
  assert.equal(await player.preparePlayer(),true)
  assert.equal(player.playerReady(),true)
  assert.equal(await player.preparePlayer(),true)
  assert.deepEqual(calls,[discover,'player',discover,discover])
  assert.deepEqual(bodies[1],{device_ids:['phone'],play:false})
  await player.play(track)
  assert.equal(calls.at(-1),start)
  player.disconnect()
  assert.equal(player.playerReady(),false)
})
test('a listed but inactive phone cannot pass setup on an unconfirmed transfer',async()=>{
  replies=[list(phone),204,...Array(4).fill(list(phone)),list(phone),404,list(phone)]
  for(let i=0;i<2;i++){
    assert.equal(await player.preparePlayer(),false)
    assert.equal(player.playerReady(),false)
  }
  assert.ok(!calls.some(path=>path.includes('/play?')))
})
test('setup handles cancellation, restricted playback and an active player without an ID',async()=>{
  replies=[list(active,{...phone,id:'alt'}),list({...active,is_restricted:true}),list(),{device:{id:null}},204]
  assert.equal(await player.preparePlayer(()=>null),false)
  await assert.rejects(player.preparePlayer(),{message:'restricted'})
  assert.equal(player.playerReady(),false)
  assert.equal(await player.preparePlayer(),true)
  assert.equal(player.playerReady(),true)
  await player.play(track)
  assert.deepEqual(calls,[discover,discover,discover,'player','player/play'])
})
