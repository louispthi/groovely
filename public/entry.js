import {record} from './record.js'

const symbols={
 globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
 eye:'<path d="M2 12Q12-4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/>',
 tick:'<path d="m5 12 5 5 9-10" stroke-width="3"/>',
 arrow:'<path d="M3 12h17m-7-7 7 7-7 7" stroke-width="2.7"/>',
 ticket:'<path d="M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4Zm13 0v2m0 4v2m0 4v2"/>'
}
const icon=name=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9" aria-hidden="true">${symbols[name]}</svg>`
const waves=`<svg aria-hidden="true" class="waves" viewBox="0 0 1200 800" preserveAspectRatio="none">
 ${Array.from({length:7},(_,i)=>`<path transform="translate(0 ${i*17})" d="M-30 170C170 80 110 599 395 466S948 815 1240 458"/>`).join('')}
</svg>`
document.body.insertAdjacentHTML('beforeend',`${waves}
<main>
 <div class="poster">${record}</div>
 <div class="seam" aria-hidden="true"></div>
 <section>
  <header><span>${icon('ticket')} <span id="admit"></span></span>
   <button id="lang" type="button">${icon('globe')} <span></span></button>
  </header>
  <form method="post" action="/login">
   <h1><span></span><svg aria-hidden="true" viewBox="0 0 40 40"><path d="M5 21 10 4m5 21L31 9m-11 25 16-4" stroke-width="5" stroke-linecap="round" stroke="#fe6342"/></svg></h1>
   <label for="code" id="label"></label>
   <div class="field">
    ${icon('lock')}
    <input id="code" name="code" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" autocorrect="off" required maxlength="72" aria-describedby="error">
    <button type="button" id="reveal" aria-pressed="false">${icon('eye')}</button>
   </div>
   <p role="alert" id="error"></p>
   <label class="remember"><input type="checkbox" name="remember">${icon('tick')} <span></span></label>
   <button id="enter" type="submit"><span></span>${icon('arrow')}</button>
  </form>
  <footer aria-hidden="true"><span>GRV &nbsp; 001</span><div></div><span>★</span></footer>
 </section>
</main>`)
const $=s=>document.querySelector(s)
let fr=(localStorage.lang||navigator.language).startsWith('fr'), busy=false, error=''
const t=(en,frText)=>fr?frText:en
const input=$('#code')
function render(){
 document.documentElement.lang=fr?'fr':'en'
 document.title=t('Groovely · Sign in','Groovely · Connexion')
 $('#admit').textContent=t('Admit one','Une entrée')
 $('#lang span').textContent=t('FR','EN')
 $('#lang').ariaLabel=t('Passer en français','Switch to English')
 $('h1 span').textContent=t('Let’s play!','On joue ?')
 $('#label').textContent=t('Access code','Code d’accès')
 input.placeholder=t('Enter your code','Entre ton code')
 $('#reveal').ariaLabel=input.type==='password'?t('Show code','Afficher le code'):t('Hide code','Masquer le code')
 $('.remember span').textContent=t('Remember me for 90 days','Rester connecté 90 jours')
 $('#enter span').textContent=busy?t('Opening…','Ouverture…'):t('Enter Groovely','Entrer dans Groovely')
 $('#enter').disabled=busy
 input.setAttribute('aria-invalid',String(error==='code'))
 $('#error').textContent=({
  code:t('That code didn’t match. Try again.','Code incorrect. Réessaie.'),
  limit:t('Too many attempts. Try again in a minute.','Trop d’essais. Réessaie dans une minute.'),
  offline:t('Couldn’t sign in. Check your connection and retry.','Connexion impossible. Vérifie ton réseau et réessaie.'),
  cookie:t('Allow cookies in this browser to sign in.','Autorise les témoins dans ce navigateur.')
 })[error]||''
}
$('#lang').onclick=()=>{fr=!fr;localStorage.lang=fr?'fr':'en';render()}
$('#reveal').onclick=()=>{
 input.type=input.type==='password'?'text':'password'
 $('#reveal').setAttribute('aria-pressed',String(input.type==='text'))
 render()
}
document.addEventListener('visibilitychange',()=>{
 if(document.hidden&&input.type==='text'){
   input.type='password'
   $('#reveal').setAttribute('aria-pressed','false')
   render()
 }
})
input.oninput=()=>{if(error){error='';render()}}
$('form').onsubmit=async e=>{
 e.preventDefault()
 if(busy)return
 busy=true;error='';render()
 try{
  const res=await fetch('/login',{method:'POST',redirect:'error',signal:AbortSignal.timeout?.(15000),headers:{'X-Groovely':'1'},body:new FormData(e.currentTarget)})
  if(res.status===204){
   const check=await fetch('/session',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout?.(8000)})
   if(check.status===204){input.value='';location.replace('/'+location.search);return}
   error='cookie'
  }else error=res.status===401?'code':res.status===429?'limit':'offline'
 }catch{error='offline'}
 busy=false;render()
 if(error==='code'){input.focus();input.select()}
}
render()
