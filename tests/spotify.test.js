import test from 'node:test'
import assert from 'node:assert/strict'

globalThis.document={querySelector(){}}
globalThis.localStorage={}
globalThis.sessionStorage={}
globalThis.history={replaceState(_,__,url){location.href=url}}
globalThis.location=new URL('https://example.test/')
const spotify=await import('../public/spotify.js')
const token={access_token:'one',refresh_token:'refresh',expires_in:3600}
const calls=[]
let replies
globalThis.fetch=async (url,init)=>{
  const path=new URL(url)
  assert.equal(init.redirect,'error')
  assert.equal(init.cache,'no-store')
  assert.equal(init.credentials,'omit')
  assert.equal(init.referrerPolicy,'no-referrer')
  assert.ok(init.signal)
  assert.ok(['accounts.spotify.com','api.spotify.com'].includes(path.hostname))
  calls.push([path.pathname+path.search,init.headers?.Authorization])
  const reply=replies.shift()
  assert.notEqual(reply,undefined)
  if(typeof reply==='function')return reply(init)
  return typeof reply==='number'?new Response(null,{status:reply}):Response.json(reply)
}
function pending(extra={}){
  return JSON.stringify({id:'b'.repeat(32),state:'match',verifier:'mock',started:Date.now(),...extra})
}
function callback(data=pending(),query='?code=code&state=match'){
  sessionStorage.oauth=data
  location.search=query
  return spotify.callback()
}
test.beforeEach(()=>{
  spotify.disconnect()
  calls.length=0
  replies=[]
})
test('invalid, stale, signed-out and repeated callbacks are consumed without a token request',async()=>{
  for(const [value,query] of [['bad'],[pending({started:0})],[pending({logout:'old'})],
      [pending(),'?code=code&state=other'],[pending(),'?state=match&state=match&code=code'],
      [pending(),'?state=match&code=one&code=two'],[pending(),'?state=match&error=access_denied']]){
    await assert.rejects(callback(value,query))
    assert.equal(location.search,'')
    assert.equal(sessionStorage.oauth,undefined)
  }
  assert.equal(calls.length,0)
  replies=[token]
  assert.equal(await callback(),true)
  location.search='?code=code&state=match'
  await assert.rejects(spotify.callback(),{message:'session'})
  assert.equal(calls.length,1)
})
test('an invalid token response cannot mark the session connected',async()=>{
  replies=[{expires_in:3600}]
  await assert.rejects(callback(),{message:'exchange'})
  assert.equal(spotify.connected(),false)
})
test('one refresh on 401, no replay loop, no session after a second denial',async()=>{
  replies=[token,401,{access_token:'two',expires_in:3600},401]
  await callback()
  await assert.rejects(spotify.playlists(),{message:'auth'})
  assert.deepEqual(calls.map(c=>c[1]),[undefined,'Bearer one',undefined,'Bearer two'])
  assert.equal(spotify.connected(),false)
})
test('a temporary refresh failure can be retried without logging in again',async()=>{
  replies=[token,401,503,token,{items:[]}]
  await callback()
  await assert.rejects(spotify.playlists(),{message:'exchange'})
  assert.equal(spotify.connected(),true)
  assert.deepEqual(await spotify.playlists(),[])
})
test('a stalled request is aborted without a second submission',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  replies=[token,init=>new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(Error('timeout'))))]
  await callback()
  const task=spotify.playlists()
  t.mock.timers.tick(15001)
  await assert.rejects(task,{message:'timeout'})
  assert.equal(calls.length,2)
})
test('pagination keeps requests on Spotify, ignores malformed playlists and stops on repeated offsets',async()=>{
  const next='https://example.test/unrelated?offset=2'
  const ok={id:'good',name:'My playlist'}
  replies=[token,{items:[null,ok],next},{items:[{name:'Missing ID'}, {id:'bad'}]}, {items:[ok],next},{items:[ok],next}]
  await callback()
  assert.deepEqual(await spotify.playlists(),[ok])
  assert.equal(calls[2][0],'/v1/me/playlists?limit=50&offset=2')
  await assert.rejects(spotify.playlists(),{message:'playlist'})
})
test('unavailable, local and mismatched entries are not playable cards',async()=>{
  const item=i=>({id:String(i),name:'Song '+i,artists:[{name:'Example'}],uri:'spotify:track:'+i,album:{release_date:'2000'}})
  const items=Array.from({length:11},(_,i)=>({item:item(i)}))
  items.push({item:item(11),is_local:true},{track:{...item(12),restrictions:{reason:'market'}}},
    {item:{...item(13),uri:'spotify:track:14'}},{item:{...item(15),is_playable:false}})
  replies=[token,{items}]
  await callback()
  assert.equal((await spotify.tracks('test')).length,11)
})
test('a token arriving after disconnect cannot restore the connection',async()=>{
  let finish
  replies=[()=>new Promise(resolve=>{finish=resolve})]
  const task=callback()
  spotify.disconnect()
  finish(Response.json(token))
  await assert.rejects(task,{message:'session'})
  assert.equal(spotify.connected(),false)
})
