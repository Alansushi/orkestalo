import { renderMeasurementView } from "/assets/dashboard-view.js";
const $ = id => document.getElementById(id);
let dataset,presenting=false;
function render() {
  const id=$('site').value;
  const selected=dataset.sites.find(x=>x.id===id);
  $('presentation').disabled=!selected&&!presenting;
  $('presentation').textContent=presenting?'Salir de presentación':'Presentar este sitio';
  $('chooser').hidden=presenting||dataset.role==='viewer';
  renderMeasurementView($('measurement-view'),dataset,{siteId:id,presenting});
}
async function load() {
  const response=await fetch('/api/measurement-dashboard',{cache:'no-store'});
  if(!response.ok) { dataset=undefined;presenting=false;if($('verify').hidden&&$('mfa').hidden)$('login').hidden=false;$('results').hidden=true;$('logout').hidden=true;return; }
  dataset=await response.json();
  $('site').replaceChildren();
  if(dataset.role!=='viewer') {const all=document.createElement('option');all.value='';all.textContent='Todos los sitios';$('site').append(all);}
  for(const site of dataset.sites) { const option=document.createElement('option');option.value=site.id;option.textContent=site.name;$('site').append(option); }
  $('presentation').hidden=dataset.role==='viewer';
  $('historical-analytics').hidden=dataset.role==='viewer';
  $('invites').hidden=dataset.role==='viewer'||!dataset.sites.some(site=>site.slug==='engranes-cami');
  const cami=dataset.sites.find(site=>site.slug==='engranes-cami');
  $('invite-pending').hidden=!cami||cami.active;
  $('invite-form').hidden=!cami||!cami.active;
  renderInvites();
  $('login').hidden=true;$('verify').hidden=true;$('mfa').hidden=true;$('results').hidden=false;$('logout').hidden=false;render();
}
function renderInvites() {
  $('invite-list').replaceChildren();
  for(const viewer of dataset?.viewers||[]) {
    const row=document.createElement('p');
    const label=document.createElement('span');label.textContent=viewer.email+' · ';
    const revoke=document.createElement('button');revoke.type='button';revoke.className='secondary';revoke.textContent='Revocar';revoke.setAttribute('aria-label','Revocar '+viewer.email);
    revoke.addEventListener('click',async()=>{
      revoke.disabled=true;
      try {const response=await fetch('/api/measurement-dashboard',{method:'DELETE',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:viewer.email})});
        if(!response.ok) throw new Error();$('status').textContent='Acceso revocado.';await load();}
      catch {$('status').textContent='No se pudo revocar el acceso.';revoke.disabled=false;}
    });
    row.append(label,revoke);$('invite-list').append(row);
  }
}
$('invite-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const site=dataset.sites.find(row=>row.slug==='engranes-cami');
  if(!site)return;
  const email=String(new FormData(event.currentTarget).get('inviteEmail')||'');
  try {const response=await fetch('/api/measurement-dashboard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,siteId:site.id})});
    if(!response.ok)throw new Error();$('invite-form').reset();$('status').textContent='Invitación enviada.';await load();}
  catch {$('status').textContent='No se pudo enviar la invitación.';}
});
$('site').addEventListener('change',render);
$('presentation').addEventListener('click',()=>{if(!presenting&&!$('site').value)return;presenting=!presenting;render();$('presentation').focus();});
let loginEmail='',loginType='magiclink',mfaFactor='';
async function restartLogin() {
  await fetch('/api/measurement-session',{method:'DELETE'}).catch(()=>{});
  loginEmail='';mfaFactor='';$('login').hidden=false;$('verify').hidden=true;$('mfa').hidden=true;
  $('verify').reset();$('mfa').reset();$('mfa-qr').removeAttribute('src');$('mfa-secret').textContent='';
  $('login').elements.email.focus();
}
$('restart-login').addEventListener('click',()=>{restartLogin().then(()=>$('status').textContent='Solicita un código nuevo por correo.');});
$('login').addEventListener('submit',async event=>{
  event.preventDefault();$('status').textContent='Enviando código…';
  loginEmail=new FormData(event.currentTarget).get('email');
  try {
    const response=await fetch('/api/measurement-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:loginEmail})});
    if(response.ok) loginType=(await response.json()).type;
    $('status').textContent=response.ok?'Revisa tu correo e introduce el código.':'No se pudo enviar el código.';
    if(response.ok) {$('login').hidden=true;$('verify').hidden=false;$('verify').elements.code.focus();}
  } catch {$('status').textContent='No se pudo enviar el código.';}
});
$('verify').addEventListener('submit',async event=>{
  event.preventDefault();$('status').textContent='Validando acceso…';
  const form=event.currentTarget;
  const code=new FormData(form).get('code');
  try {
    const response=await fetch('/api/measurement-session',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:loginEmail,code,type:loginType})});
    form.elements.code.value='';
    $('status').textContent=response.ok?'':'Código inválido o vencido.';
    if(response.ok) {
      const next=await response.json();
      mfaFactor=next.factorId||'';
      $('verify').hidden=true;$('mfa').hidden=false;
      $('mfa-setup').hidden=next.mfa!=='enroll';
      if(next.mfa==='enroll') {
        const enrolled=await fetch('/api/measurement-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'enroll'})});
        if(!enrolled.ok) throw new Error('enroll');
        const setup=await enrolled.json();mfaFactor=setup.factorId;
        $('mfa-qr').src=setup.qr||'';$('mfa-secret').textContent=setup.secret||'';
        $('mfa-instructions').textContent='Escanea el QR y después introduce el código de tu aplicación autenticadora.';
      } else $('mfa-instructions').textContent='Abre tu aplicación autenticadora e introduce el código.';
      $('mfa').elements.totp.focus();
    }
  } catch {await restartLogin();$('status').textContent='No se pudo configurar el autenticador. Solicita un código nuevo.';}
});
$('mfa').addEventListener('submit',async event=>{
  event.preventDefault();$('status').textContent='Verificando autenticador…';
  const form=event.currentTarget;
  try {
    const response=await fetch('/api/measurement-session',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({factorId:mfaFactor,code:new FormData(form).get('totp')})});
    form.elements.totp.value='';
    if(!response.ok) {$('status').textContent=response.status===401?'La verificación por correo venció. Solicita otro código.':'Código de autenticador inválido o vencido.';return;}
    $('status').textContent='';await load();
  } catch {$('status').textContent='No se pudo verificar el autenticador.';}
});
$('logout').addEventListener('click',async()=>{await fetch('/api/measurement-session',{method:'DELETE'});await load();});
load().catch(()=>{$('status').textContent='Panel no disponible.'});
