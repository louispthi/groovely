// Only release facts are bundled. No playlist queries leave the browser.
const normalize = s => s.normalize('NFKD').toLowerCase().replace(/œ/g,'oe').replace(/æ/g,'ae').replace(/[^\p{L}\p{N}]/gu,'')
const remaster = /\s+(?:[-–—]\s*|[([])(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?re-?master(?:ed|isé(?:e)?)?(?:\s+(?:in\s+)?\d{4})?(?:\s+version)?[)\]]?\s*$/i
const reissue = /\b(?:re-?master\w*|deluxe|expanded|anniversary|reissue|greatest hits|best of|anthology|compilation|collection|essentials?|box set|réédition|réédité|intégrale|coffret|succès)\b/i

export function titleKey(artists,title){
  const name=normalize(title.replace(remaster,''))
  const credits=[...new Set(artists.map(normalize).filter(Boolean))].sort()
  if(name && credits.length && !credits.includes('variousartists'))return credits.join('+')+'|'+name
}
export function isrcKey(value){
  if(typeof value!=='string')return
  const id=value.replace(/-/g,'').toUpperCase()
  if(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(id))return 'i:'+id
}
export function spotifyKey(value){
  if(/^[A-Za-z0-9]{22}$/.test(value))return 's:'+value
}

// The sorted table has fixed-width rows: 8 bytes of key, year offset, Wikidata QID.
// Search in place so a phone never needs to parse hundreds of thousands of objects.
const rowSize=13
let table
async function lookup(key){
  if(!key)return
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key))
  const prefix=String.fromCharCode(...new Uint8Array(hash,0,8))
  let low=0, high=table.length/rowSize
  while(low<high){
    const mid=(low+high)>>>1, pos=mid*rowSize
    const value=table.slice(pos,pos+8)
    if(value<prefix)low=mid+1
    else if(value>prefix)high=mid
    else {
      let qid=0
      for(let i=9;i<rowSize;i++)qid=qid*256+table.charCodeAt(pos+i)
      return {y:1850+table.charCodeAt(pos+8),qid}
    }
  }
}

export async function releaseYear(track){
  if(!table){
    try{table=atob((await import('./wikidata.js')).default)}
    catch{throw Error('catalog')}
  }
  const album=track.album||{}
  const year=Number(/^(\d{4})(?:-|$)/.exec(album.release_date)?.[1])
  const current=new Date().getFullYear()
  const plain=album.album_type!=='compilation'&&!reissue.test(album.name||'')&&!/\bre-?master/i.test(track.name)
  const albumYear=plain && year>=1850 && year<=current ? year : 0
  const recording=await lookup(spotifyKey(track.id)) || await lookup(isrcKey(track.external_ids?.isrc))
  // Keep mix, live and version qualifiers intact. A title alone is never enough.
  const byTitle=(!recording||!plain) && await lookup(titleKey(track.artists.map(a=>a.name),track.name))
  const match=byTitle && (!recording||byTitle.y<recording.y) ? byTitle : recording
  if(match && match.y<=current && (!albumYear||match.y<=albumYear))return match
  if(albumYear)return {y:albumYear}
}
