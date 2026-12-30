import test from 'node:test'
import assert from 'node:assert/strict'
import {releaseYear,titleKey} from '../public/years.js'

const track=(artist,name,album={})=>({name,artists:[{name:artist}],album})
test('the actual Wikidata snapshot distinguishes performers and includes earlier album releases', async()=>{
 for(const [artist,name,year] of [
  ['Dolly Parton','I Will Always Love You',1974],['Whitney Houston','I Will Always Love You',1992],
  ['Leonard Cohen','Hallelujah',1984],['Jeff Buckley','Hallelujah',1994],
  ['Michael Jackson','Billie Jean',1982],['The Weeknd','Blinding Lights',2019],
  ['Celine Dion','Pour que tu m’aimes encore',1995],['Les Cowboys Fringants','Les étoiles filantes',2004],
  ['Queen','Bohemian Rhapsody - Remastered 2011',1975],['Eagles','Hotel California (2013 Remaster)',1976]
 ]){
  const date=await releaseYear(track(artist,name,{album_type:'compilation',release_date:'2022'}))
  assert.equal(date?.y,year,name)
  assert.ok(date.qid>0)
 }
})
test('match Spotify track and recording identifiers if the title differs',async()=>{
 for (const props of [{id:'14pjnaIqkpReO5D0tHofAS'},{external_ids:{isrc:'KR-A39-20-00057'}}]){
  const t={...track('PENTAGON','Daisy'),...props}
  assert.deepEqual(await releaseYear(t),{y:2020,qid:100304028})
 }
})
test('no title-only matches or speculative years for reissues or unidentified versions',async()=>{
 for(const t of [track('Someone Else','Hallelujah'),track('Queen','Bohemian Rhapsody - Live in Montreal'),
  track('No Match','No Match (Remastered)',{release_date:'2020'}),
  track('No Match','Song - Remastered 2011 - Stereo',{release_date:'2011'}),
  track('No Match','Song',{name:'Greatest Hits',release_date:'2010'}),
  track('No Match','Song',{album_type:'compilation',release_date:'2023'}),
  track('No Match','Song',{release_date:'2049'}),track('No Match','Song',{release_date:'unknown'})]){
  assert.equal(await releaseYear(t),undefined)
 }
 assert.notEqual(titleKey(['A'],'Song'),titleKey(['A'],'Song (Remix)'))
})
test('use a regular album date if earlier or no Wikidata match exists',async()=>{
 assert.deepEqual(await releaseYear(track('Example','Unknown title',{release_date:'2002-10-01'})),{y:2002})
 assert.deepEqual(await releaseYear(track('Queen','We Will Rock You',{release_date:'1977'})).then(r=>r.y),1977)
})

test('album fallback requires a valid date and skips French reissues',async()=>{
 const year=album=>releaseYear(track('No Match','Song',album))
 for(const release_date of ['2000-00','2000-13','2000-02-31','1999-02-29','1999-bad',2000]){
   assert.equal(await year({release_date}),undefined,String(release_date))
 }
 for(const release_date of ['2000','2000-02','2000-02-29']){
   assert.deepEqual(await year({release_date}),{y:2000})
 }
 for(const name of ['Réédité en 2010','Version rééditée','Album remasterisé']){
   assert.equal(await year({name,release_date:'2010'}),undefined,name)
 }
})
