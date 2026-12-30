import test from 'node:test'
import assert from 'node:assert/strict'
import {Match} from '../public/game.js'

const deck=Array.from({length:12},(_,i)=>({id:String(i),y:1970+4*i}))

test('shared first card, skips, ties and double submission',()=>{
 const m=new Match(deck.map(a=>({...a,y:1990})),1)
 assert.equal(m.you[0],m.cpu[0])
 const before=m.track
 m.skip()
 assert.notEqual(before,m.track)
 for(let i=0;i<10;i++){
   m.place(i%2?-20:100)
   m.confirm();m.confirm()
   assert.equal(m.you.length,i+2)
   m.next()
 }
 assert.equal(m.winner,'tie')
 assert.equal(m.round,10)
})
test('wins, losses, no duplicated cards, both timelines sorted at all difficulties',()=>{
 for(let i=0;i<300;i++){
   const m=new Match(deck.slice(0,11+i%2),i%3)
   while(!m.winner){
     assert(m.round<300)
     const {track,botTrack,prediction}=m
     assert(!m.you.includes(track)&&!m.cpu.includes(botTrack))
     assert(!m.visibleCpu.includes(track))
     m.place(i%2?m.you.filter(a=>a.y<track.y).length:track.y<m.you[0].y?m.you.length:0)
     assert.equal(prediction,m.prediction)
     m.confirm()
     assert.deepEqual(m.visibleCpu,m.cpu)
     for(const cards of [m.you,m.cpu]){
       assert.equal(cards.length,new Set(cards).size)
       assert(cards.every((c,j)=>j===0||cards[j-1].y<=c.y))
     }
     m.next()
   }
   if(i%2)assert.equal(m.you.length,11)
   else assert.equal(m.winner,'cpu')
 }
})
test('reject invalid years and undersized decks',()=>{
 assert.throws(()=>new Match(deck.slice(0,10),1))
 assert.throws(()=>new Match([{...deck[0],y:0},...deck.slice(1)],2))
})

test('a recycled song is hidden on Nova’s timeline until confirmation',()=>{
 const m=new Match(deck,1)
 m.cpu.push(m.track)
 const score=m.cpu.length
 assert.ok(!m.visibleCpu.includes(m.track))
 assert.equal(m.cpu.length,score)
 m.botTrack=deck.find(song=>!m.cpu.includes(song))
 m.prediction=0
 m.confirm()
 assert.ok(m.visibleCpu.includes(m.track))
})
