import test from 'node:test'
import assert from 'node:assert/strict'

// Exercise the browser client with an entirely local fake Spotify session.
globalThis.location=new URL('https://example.test/?code=mock&state=test')
globalThis.history={replaceState(){}}
globalThis.document={querySelector(){}}
const player=await import('../public/spotify.js')
const track={uri:'spotify:track:mock'}
const phone={device:{id:'phone'}}
const calls=[]
let replies
globalThis.fetch=async url=>{
  if(url.endsWith('/api/token'))return Response.json({access_token:'mock',expires_in:3600})
  calls.push(url.split('/v1/me/')[1])
  const reply=replies.shift()
  assert.notEqual(reply,undefined,'unexpected request: '+url)
  return typeof reply==='number'?new Response(null,{status:reply}):Response.json(reply)
}
test.beforeEach(async()=>{
  player.disconnect()
  globalThis.sessionStorage={oauth:JSON.stringify({state:'test',id:'mock',verifier:'mock'})}
  await player.callback()
  calls.length=0
})
test('expired target retries once on the active player and pauses it',async()=>{
  replies=[phone,204,204,404,204,204]
  await player.play(track)
  await player.pause()
  await player.play(track)
  await player.pause()
  assert.deepEqual(calls,['player','player/play?device_id=phone','player/pause?device_id=phone',
    'player/play?device_id=phone','player/play','player/pause'])
})
test('a missing player state or a null ID still permits active-player commands',async()=>{
  for(const state of [204,{device:{id:null}}]){
    player.resetPlayer()
    replies=[state,204,204]
    await player.play(track)
    await player.pause()
  }
  assert.deepEqual(calls,Array(2).fill(['player','player/play','player/pause']).flat())
})
test('a genuinely offline player gets one fallback and a fresh lookup on manual retry',async()=>{
  replies=[phone,404,404,{device:{id:'new'}},204]
  await assert.rejects(player.play(track),/^Error: device$/)
  await player.play(track)
  assert.deepEqual(calls,['player','player/play?device_id=phone','player/play','player','player/play?device_id=new'])
})
test('no commands to restricted devices or retries on denied or uncertain playback',async()=>{
  replies=[{device:{id:'blocked',is_restricted:true}},phone,403,phone,429,phone,500]
  for(const error of ['restricted','playDenied','429','500']){
    await assert.rejects(player.play(track),{message:error})
  }
  assert.deepEqual(calls,['player',...Array(3).fill(['player','player/play?device_id=phone']).flat()])
})
