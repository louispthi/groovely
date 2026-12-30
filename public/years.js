// Only release facts are bundled. No playlist queries leave the browser.
const normalize = s => s.normalize('NFKD').toLowerCase().replace(/œ/g,'oe').replace(/æ/g,'ae').replace(/[^\p{L}\p{N}]/gu,'')
const remaster = /\s+(?:[-–—]\s*|[([])(?:\d{4}\s+)?(?:digital(?:ly)?\s+)?re-?master(?:ed|isé(?:e)?)?(?:\s+(?:in\s+)?\d{4})?(?:\s+version)?[)\]]?\s*$/i
const reissue = /(?:^|[^\p{L}\p{N}])(?:re-?master\p{L}*|deluxe|expanded|anniversary|reissue|greatest hits|best of|anthology|compilation|collection|essentials?|box set|réédition|rééditée?|intégrale|coffret|succès)(?![\p{L}\p{N}])/iu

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

// Spotify dates can have year, month or day precision. Reject impossible
// calendar dates instead of letting Date silently roll them into a new month.
function albumRelease(value){
  if(typeof value!=='string')return 0
  const parts=/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value)
  if(!parts)return 0
  const [,y,m='01',d='01']=parts
  const date=new Date(Date.UTC(+y,+m-1,+d))
  return date<=Date.now() && date.toISOString().slice(0,10)===y+'-'+m+'-'+d ? +y : 0
}

export async function releaseYear(track){
  if(!table){
    try{table=atob((await import('./wikidata.js')).default)}
    catch{throw Error('catalog')}
  }
  const album=track.album||{}
  const year=albumRelease(album.release_date)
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
