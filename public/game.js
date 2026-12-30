export const goal = 10
export const skills = [0.40, 0.65, 0.84]
const choice = a => a[Math.floor(Math.random() * a.length)]
const gap = (cards, i) => [cards[i-1]?.y, cards[i]?.y]
const fits = ([a=0,b=Infinity], year) => a <= year && year <= b
function score(cards, track, index) {
  const bounds = gap(cards, index)
  const hit = fits(bounds, track.y)
  if (hit) cards.splice(index, 0, track)
  return {bounds, hit, track}
}

// The CPU commits before the user's guess. Errors skew toward nearby gaps.
function predict(cards, year, skill) {
  const slots = Array.from({length:cards.length+1}, (_,i)=>i)
  const valid = slots.filter(i=>fits(gap(cards,i),year))
  if (Math.random()<skills[skill] || valid.length===slots.length) return choice(valid)
  const misses = slots.filter(i=>!valid.includes(i))
  const near = misses.filter(i=>valid.includes(i-1)||valid.includes(i+1))
  return choice(Math.random()<0.75?near:misses)
}

export class Match {
  constructor(deck, skill) {
    if (deck.length<=goal || new Set(deck.map(a=>a.id)).size!==deck.length ||
        deck.some(a=>!Number.isInteger(a.y)||a.y<1850||a.y>new Date().getFullYear())) throw Error('Invalid deck')
    this.deck=deck
    this.skill=skill
    const first=choice(deck)
    this.you=[first]
    this.cpu=[first]
    this.unseen=new Set(deck)
    this.unseen.delete(first)
    this.round=1
    this.deal()
  }
  deal() {
    const available=this.deck.filter(a=>!this.you.includes(a))
    this.canSkip=available.length>1
    const other=available.filter(a=>a!==this.track)
    const pool=other.length?other:available
    const fresh=pool.filter(a=>this.unseen.has(a))
    const common=pool.filter(a=>!this.cpu.includes(a))
    this.track=choice(fresh.length?fresh:common.length?common:pool)
    this.unseen.delete(this.track)
    this.botTrack=this.cpu.includes(this.track)?choice(this.deck.filter(a=>!this.cpu.includes(a))):this.track
    this.prediction=predict(this.cpu,this.botTrack.y,this.skill)
    this.slot=Math.floor(this.you.length/2)
    this.result=null
  }
  // A missed song can come back after Nova got it right. Don't reveal it
  // in the opponent's timeline while the player is placing it.
  get visibleCpu(){return this.result?this.cpu:this.cpu.filter(a=>a!==this.track)}
  get bounds(){return gap(this.you,this.slot)}
  place(n){if(!this.result)this.slot=Math.min(this.you.length,Math.max(0,Math.round(n)))}
  skip(){if(!this.result&&this.canSkip)this.deal()}
  confirm(){
    if(this.result)return
    this.result={
      you:score(this.you,this.track,this.slot),
      cpu:score(this.cpu,this.botTrack,this.prediction)
    }
    this.unseen.delete(this.botTrack)
    if(Math.max(this.you.length,this.cpu.length)>goal)
      this.winner=this.you.length===this.cpu.length?'tie':this.you.length>goal?'you':'cpu'
  }
  next(){if(this.result&&!this.winner){this.round++;this.deal()}}
}
