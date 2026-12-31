/* KINGDOM BIBLE — secure account, trial, subscription and referral UI.
   Payment verification and entitlement decisions stay on server.js. */
(function(g){
'use strict';
const root=()=>document.querySelector('#modalRoot');
const esc=s=>String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
let config=null,user=null,configPromise=null,recaptchaReady=null,recaptchaSiteKey='',apiState='unknown',paymentVerification=null,userRevision=0;
let authListenerPromise=null,authSubscription=null,authBridgeFlight=null,authFlowActive=false,suppressAuthEvents=false,loadError='';
function setUser(next){user=next||null;userRevision++;return user}
/* Support contact is served by the server (/api/premium/config) so the number is defined
   in exactly one place. The literal below is only a fallback for the first paint, before
   config has loaded, and must agree with the shared SUPPORT_PHONE in config/site.js. */
const FALLBACK_WHATSAPP='2348134438808';
const supportPhone=()=>config?.whatsapp||FALLBACK_WHATSAPP;
const supportText=text=>'https://wa.me/'+supportPhone()+'?text='+encodeURIComponent(text||'Hello KINGDOM BIBLE support');
/* Referral link for the signed-in account. Falls back to a code-less link so the share
   button still works before /api/auth/me has resolved. */
function referralLink(){
  const code=user?.referralCode;
  if(!code)return location.origin+'/';
  return location.origin+'/?ref='+encodeURIComponent(code);
}
function sharePayload(text){
  return text+'\n\nJoin me on KINGDOM BIBLE:\n'+referralLink();
}
/* Google OAuth, when enabled for this project, is handled by Supabase Auth.
   Never send a browser Google credential to the retired Render verifier. */
function googleButton(mount){
  const host=mount||root()?.querySelector('#googleMount');if(!host)return;
  host.innerHTML='';
  if(g.KB_RUNTIME_CONFIG?.supabaseGoogleEnabled!==true)return;
  const button=document.createElement('button');button.type='button';button.className='secondary-btn';button.textContent='Continue with Google';
  const error=document.createElement('div');error.className='premium-form-error';
  button.onclick=async()=>{
    button.disabled=true;error.textContent='';
    try{const referralCode=new URLSearchParams(location.search).get('ref') || '';await g.KingdomCloudSync.signInWithGoogle({referralCode})}
    catch(reason){error.textContent=reason.message||'Google sign-in could not start.';button.disabled=false}
  };
  host.append(button,error);
}
async function apiPost(path,body){const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||'Request failed');return d}
function loadRecaptcha(){
  const key=String(config?.recaptchaSiteKey||'');
  if(!config?.recaptchaEnabled||!key)return Promise.resolve(null);
  if(recaptchaSiteKey!==key){recaptchaSiteKey=key;recaptchaReady=null}
  /* Google's loader can fire the script `load` event before the v3 methods have
     finished attaching. Wait for grecaptcha.ready first, then check execute from
     inside its callback; checking both immediately on script.onload rejected a
     valid, slightly slower initialization. */
  const waitUntilReady=()=>new Promise((resolve,reject)=>{
    let settled=false,pollTimer=null;
    const finish=(fn,value)=>{
      if(settled)return;
      settled=true;clearTimeout(deadline);if(pollTimer)clearTimeout(pollTimer);fn(value);
    };
    const deadline=setTimeout(()=>finish(reject,Error('reCAPTCHA did not become ready. Check the connection and registered domain, then try again.')),12000);
    const poll=()=>{
      if(settled)return;
      const api=g.grecaptcha;
      if(typeof api?.ready!=='function'){pollTimer=setTimeout(poll,50);return}
      try{
        api.ready(()=>{
          const readyApi=g.grecaptcha;
          if(typeof readyApi?.execute!=='function')
            finish(reject,Error('reCAPTCHA v3 did not initialize. Confirm that this is a v3 key and the current domain is registered.'));
          else finish(resolve,readyApi);
        });
      }catch{pollTimer=setTimeout(poll,50)}
    };
    poll();
  });
  if(!recaptchaReady){
    const pending=new Promise((resolve,reject)=>{
      const begin=()=>waitUntilReady().then(resolve,reject);
      if(typeof g.grecaptcha?.ready==='function'){begin();return}
      const script=document.createElement('script');
      script.src='https://www.google.com/recaptcha/api.js?render='+encodeURIComponent(key);
      script.async=true;script.defer=true;
      script.onload=begin;
      script.onerror=()=>reject(Error('reCAPTCHA could not load. Check your connection and try again.'));
      document.head.append(script);
    });
    recaptchaReady=pending;
    pending.catch(()=>{if(recaptchaReady===pending)recaptchaReady=null});
  }
  return recaptchaReady;
}
async function recaptchaToken(action){
  const api=await loadRecaptcha();
  if(!api)return'';
  try{
    const token=await api.execute(recaptchaSiteKey,{action});
    if(typeof token!=='string'||token.length<10)throw Error('Empty verification token');
    return token;
  }catch{throw Error('Account verification could not be completed. Please try again.')}
}
function recaptchaNotice(){return config?.recaptchaEnabled?'<p class="recaptcha-notice">This site is protected by reCAPTCHA and the Google <a href="https://policies.google.com/privacy" target="_blank" rel="noopener">Privacy Policy</a> and <a href="https://policies.google.com/terms" target="_blank" rel="noopener">Terms of Service</a> apply.</p>':''}
async function api(path,opts={}){
  const r=await fetch(path,{credentials:'same-origin',...opts,headers:{'content-type':'application/json',...(opts.headers||{})}});
  const contentType=String(r.headers?.get?.('content-type')||'').toLowerCase();
  const d=contentType.includes('json')?await r.json().catch(()=>({})):{};
  if(!r.ok){const error=new Error(d.error||'Account service request failed (HTTP '+r.status+')');error.status=r.status;throw error}
  if(!contentType.includes('json'))throw Error('The account service returned an unexpected response. Please retry.');
  return d;
}
async function bridgeSupabaseSession(session){
  const token=String(session?.access_token||'');if(!token)throw Error('The Supabase sign-in session is missing. Sign in again.');
  if(authBridgeFlight?.token===token)return authBridgeFlight.promise;
  const referralCode=new URLSearchParams(location.search).get('ref') || '';
  const promise=api('/api/auth/supabase/session',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({referralCode})}).then(data=>{
    if(!data?.user)throw Error('The account service did not return a member profile.');
    g.KingdomCloudSync?.rememberAccount?.(data.user,session.user);return data;
  });
  authBridgeFlight={token,promise};
  try{return await promise}finally{if(authBridgeFlight?.promise===promise)authBridgeFlight=null}
}
async function ensureSupabaseAuthListener(){
  if(authListenerPromise)return authListenerPromise;
  authListenerPromise=(async()=>{
    const client=await g.KingdomCloudSync?.client?.();if(!client)return false;
    const result=client.auth.onAuthStateChange((event,session)=>{
      if(suppressAuthEvents)return;
      if(event==='SIGNED_OUT'){
        setTimeout(async()=>{
          if(suppressAuthEvents)return;
          try{await api('/api/auth/logout',{method:'POST'})}catch(error){loadError='Server sign-out could not be confirmed: '+error.message}
          if(user){setUser(null);try{await g.KingdomPremium?.onAuth?.(null)}catch(error){console.error('Could not update the app after Supabase sign-out',error)}}
        },0);
        return;
      }
      if(!session||!['SIGNED_IN','TOKEN_REFRESHED','USER_UPDATED','PASSWORD_RECOVERY'].includes(event))return;
      setTimeout(async()=>{
        try{
          const data=await bridgeSupabaseSession(session);if(authFlowActive||suppressAuthEvents)return;
          const previous=user,next=data.user,authId=String(session.user?.id||'');
          if(!previous||String(previous.authId||'')!==authId)await afterAuth(next);
          else setUser(next);
          if(event==='PASSWORD_RECOVERY')openPasswordRecovery();
        }catch(error){loadError=error.message||'Could not refresh the account session'}
      },0);
    });
    authSubscription=result?.data?.subscription||null;return true;
  })().catch(error=>{authListenerPromise=null;loadError=error.message||'Supabase Auth listener could not start';return false});
  return authListenerPromise;
}
async function load(){
  const startedAtRevision=userRevision;let gotConfig=false;
  try{
    const c=await api('/api/premium/config');
    if(!Array.isArray(c.plans))throw Error('The account service configuration is incomplete.');
    config=c;apiState='online';gotConfig=true;loadError='';
    await ensureSupabaseAuthListener();
    const auth=await g.KingdomCloudSync?.authState?.();
    let nextUser=null;
    if(auth?.session?.user){const bridged=await bridgeSupabaseSession(auth.session);nextUser=bridged.user}
    else{const response=await api('/api/auth/me');nextUser=response.user||null}
    /* A slow session probe can finish after sign-in or sign-out. Never overwrite
       the newer account change with an older /me or Supabase response. */
    if(startedAtRevision===userRevision)setUser(nextUser);
    if(user){const q=new URLSearchParams(location.search);if(q.has('reference')||q.has('trxref'))void verifyPendingPayment()}
    return user;
  }catch(error){
    loadError=error.message||'Account service is temporarily unavailable';
    if(startedAtRevision!==userRevision)return user;
    if(gotConfig){apiState='online';return undefined}
    if(g.KingdomHub&&typeof g.KingdomHub.probe==='function'){
      try{const host=await g.KingdomHub.probe();apiState=g.KingdomHub.isLive(host)?'online':host}
      catch{apiState='unavailable'}
    }else apiState='unavailable';
    return undefined;
  }
}
function accountServiceUrl(mode){
  const host=String(g.KingdomHub?.LIVE_HUB_URL||'https://kingdom-bible.onrender.com').replace(/\/+$/,'');
  const url=new URL('/',host),current=new URLSearchParams(location.search);
  if(mode==='login'||mode==='register')url.searchParams.set('auth',mode);
  else url.searchParams.set('upgrade','1');
  for(const key of ['ref','admin','reference','trxref']){const value=current.get(key);if(value)url.searchParams.set(key,value)}
  return url.toString();
}
function showAccountServiceNotice(mode){
  const url=accountServiceUrl(mode);
  const copy=apiState==='static'
    ?'This copy of KINGDOM BIBLE cannot reach its account API. Sign-in is required; continue on the live service to create an account or sign in.'
    :'The account service could not be reached. Retry here or continue on the live KINGDOM BIBLE service.';
  const action=mode==='register'?'Create account on the live service':mode==='login'?'Sign in on the live service':'Open the live account service';
  shell(`<div class="modal-head"><div><div class="eyebrow">ACCOUNT SERVICE</div><h2>Account verification required</h2><p>${esc(copy)}</p></div><button class="close-btn" data-premium-close aria-label="Close">×</button></div><div class="notice">Your workspace is saved on this device first and syncs to your signed-in account when cloud access is available.</div><div class="modal-actions"><button class="secondary-btn" id="accountRetry">Retry connection</button><a class="primary-btn" href="${esc(url)}">${esc(action)}</a></div>`);
  const retry=root()?.querySelector('#accountRetry');if(retry)retry.onclick=()=>{apiState='unknown';mode?openAuth(mode):open()}
}
/* After Paystack redirects back from payment, the URL contains ?reference=xxx.
   Verify the payment with the server and update the account if successful. */
async function verifyPendingPayment(){
  if(paymentVerification)return paymentVerification;
  const params=new URLSearchParams(location.search);
  const reference=params.get('reference')||params.get('trxref');
  if(!reference||!user)return;
  paymentVerification=(async()=>{
    try{
      const d=await api('/api/payments/verify',{method:'POST',body:JSON.stringify({reference})});
      if(d.ok&&d.user){
        setUser(d.user);
        try{await g.KingdomPremium?.onAuth?.(d.user)}catch(error){console.error('Could not refresh account details after payment',error)}
        try{history.replaceState(null,'',location.pathname+location.hash)}catch{}
        if(typeof toast==='function')toast('Subscription activated — thank you!','success');
      }
    }catch(e){
      const err=document.createElement('div');
      err.className='premium-form-error';
      err.textContent='Payment verification failed: '+e.message;
      const r=root();if(r)r.append(err);
      setTimeout(()=>err.remove(),8000);
    }finally{paymentVerification=null}
  })();
  return paymentVerification;
}
function close(){root().innerHTML=''}
/* Where a newly signed-in account should land. The plan screen used to open the
   instant somebody signed up, so finishing the trial felt like being stuck on a
   paywall instead of reaching the app. Hand control back to the shell and let
   the trial banner explain the plan; "View plans" stays one tap away on Profile.
   onAuth already tears down the welcome gate and repaints identity in app.js. */
async function afterAuth(u){
  /* app.js owns one callback registry: KingdomPremium.onAuth. Do not maintain a
     second window.onAuth slot that can silently diverge from the shell. */
  const notify=g.KingdomPremium?.onAuth;
  if(!u||typeof notify!=='function')return false;
  setUser(u);
  try{const handled=await notify(u);if(handled===false)return false}catch(error){console.error('Could not open the app after sign-in',error);return false}
  try{close()}catch{}
  /* If Paystack returned here after the session expired during checkout, finish
     verification immediately after the customer signs back in. */
  const params=new URLSearchParams(location.search);
  if(params.has('reference')||params.has('trxref'))void verifyPendingPayment();
  return true;
}
/* Sign out from anywhere in the shell. Clears the session server-side, drops the
   cached user, and re-runs the same onAuth(null) path the app already handles. */
async function signOut(){
  suppressAuthEvents=true;
  try{await api('/api/auth/logout',{method:'POST'})}catch{
    suppressAuthEvents=false;
    const copy='Sign-out could not be confirmed. Check your connection and try again; this device is still signed in.';
    const modal=root()?.querySelector('.modal');
    if(modal){let message=modal.querySelector('[data-signout-error]');if(!message){message=document.createElement('div');message.className='premium-form-error';message.dataset.signoutError='';modal.append(message)}message.textContent=copy}
    else if(typeof g.toast==='function')g.toast(copy,'error');
    return false;
  }
  try{await g.KingdomCloudSync?.signOut?.()}catch(error){console.warn('Supabase local sign-out failed after the server session was revoked.',error)}
  setUser(null);
  try{localStorage.removeItem('kb.offlineAccount.v1')}catch{}
  try{await g.KingdomPremium?.onAuth?.(null)}catch(error){console.error('Could not update the app after sign-out',error)}
  try{localStorage.removeItem('kb.lastEmail')}catch{}
  suppressAuthEvents=false;return true;
}
function shell(body,cls='premium-modal'){root().innerHTML=`<div class="modal-backdrop"><div class="modal ${cls}" role="dialog" aria-modal="true">${body}</div></div>`;root().querySelector('.modal-backdrop').onclick=e=>{if(e.target.classList.contains('modal-backdrop'))close()};root().querySelectorAll('[data-premium-close]').forEach(b=>b.onclick=close)}
function planCards(){
  if(user?.role==='admin')return`<div class="premium-notice premium-admin-plan-notice" role="status"><strong>Administrator access is complimentary.</strong><p>This account cannot purchase a subscription. To subscribe, sign out and use a standard member account.</p><button type="button" class="secondary-btn small-btn" id="switchMemberAccount">Sign out to switch account</button></div>`;
  const canBuy=!!config?.paystackReady;
  return(config?.plans||[]).map(p=>`<article class="premium-plan ${p.id==='premium'?'featured':''}"><div class="eyebrow">${p.name.toUpperCase()}</div><h3>₦${Number(p.price).toLocaleString()}<small>/month</small></h3><p>${esc(p.tagline)}</p><ul>${p.benefits.map(b=>`<li>${esc(b)}</li>`).join('')}</ul><button class="${p.id==='premium'?'primary-btn':'secondary-btn'}" data-buy="${p.id}"${canBuy?'':' disabled aria-disabled="true"'}>${canBuy?'Choose '+esc(p.name):'Checkout unavailable'}</button></article>`).join('');
}
function bindAdminPlanNotice(){
  const button=root()?.querySelector('#switchMemberAccount');
  if(button)button.onclick=async()=>{if(await signOut())auth('login')};
}
function referralBlock(role){
  if(role==='admin')return`<div class="referral-box" role="status"><strong>Referral rewards are for member accounts</strong><p>This administrator account has no referral code. Its app link cannot track signups or earn referral rewards. Sign out and use a standard member account to get a trackable referral link.</p></div>`;
  return`<div class="referral-box"><strong>Earn with referrals</strong><p>Share your link. You receive ₦100 for a verified signup and 10% of their first successful subscription payment. 1 point equals ₦1. Withdrawals are reviewed by an administrator and paid within three working days.</p><div class="referral-link-row"><input id="referralLink" class="referral-input" readonly value="${esc(referralLink())}" aria-label="Your referral link"></div><div class="referral-actions"><button class="secondary-btn small-btn" id="copyReferral">Copy link</button><button class="primary-btn small-btn" id="shareReferral">Share app</button><button class="secondary-btn small-btn" id="withdrawOpen">Withdraw</button></div></div>`;
}
function paymentNotice(){if(config?.paystackReady||user?.role==='admin')return'';return`<div class="premium-notice premium-payment-offline" role="status"><strong>Secure checkout is unavailable right now.</strong> No payment can be started here. Please contact <a href="${esc(supportText('Help with KINGDOM BIBLE subscription checkout'))}" target="_blank" rel="noopener">support</a> while payment settings are checked.</div>`}
function open(){load().then(async()=>{if(apiState!=='online'){showAccountServiceNotice('upgrade');return}await verifyPendingPayment();user?account():landing()})}
/* Open sign-in or sign-up DIRECTLY, skipping the plan screen. The welcome gate
   had two different promises ("Create free account" and "I already have an
   account") but both funnelled into open(), so both landed on the same generic
   Premium window and neither matched what the reader had clicked. */
function openAuth(mode){const intent=mode==='login'?'login':'register';load().then(()=>{if(apiState!=='online'){showAccountServiceNotice(intent);return}user?account():auth(intent)})}
function landing(){shell(`<div class="modal-head"><div><div class="eyebrow">KINGDOM BIBLE PRO</div><h2>Grow deeper. Serve better.</h2><p>Start with a 30-day free trial. We show a warning when seven days remain.</p></div><button class="close-btn" data-premium-close>×</button></div><div class="premium-notice"><strong>Fair and clear:</strong> subscriptions are charged through Paystack. AI access uses fair-use monthly allowances so you are never exposed to an unexpected bill. Read our <a href="/privacy" target="_blank">Privacy Policy</a> and <a href="/refund" target="_blank">Refund Policy</a>.</div>${paymentNotice()}<div class="premium-plans">${planCards()}</div><div class="premium-footer"><button class="secondary-btn" id="premiumLogin">Sign in</button><button class="primary-btn" id="premiumRegister">Start free trial</button><a href="${esc(supportText())}" target="_blank" rel="noopener">Questions? WhatsApp support</a></div>`);
  root().querySelector('#premiumLogin').onclick=()=>auth('login');root().querySelector('#premiumRegister').onclick=()=>auth('register');bindAdminPlanNotice();bindBuy();}
function showEmailConfirmation(email){
  shell(`<div class="modal-head"><div><div class="eyebrow">CHECK YOUR EMAIL</div><h2>Confirm your address</h2><p>We sent a confirmation link to <strong>${esc(email)}</strong>. Open it on this device to finish signing in.</p></div><button class="close-btn" data-premium-close>×</button></div><div class="premium-notice">After confirmation, existing members keep the account, trial, and subscription linked to this email. New members start a 30-day trial. Your local reading data stays on this device until you sign in.</div><div class="modal-actions"><button class="secondary-btn" id="confirmationBack">Back to sign in</button><button class="primary-btn" id="confirmationDone">I confirmed my email</button></div>`);
  root().querySelector('#confirmationBack').onclick=()=>auth('login');
  root().querySelector('#confirmationDone').onclick=async()=>{try{const result=await g.KingdomCloudSync.authState();if(result?.session){const data=await bridgeSupabaseSession(result.session);setUser(data.user);await afterAuth(user)}else auth('login')}catch(error){const n=root()?.querySelector('.premium-notice');if(n)n.textContent=error.message||'Confirm your email, then sign in.'}};
}
async function finishSupabaseAuthentication(session){
  if(!session?.access_token)throw Error('Check your email for a confirmation link, then sign in to continue.');
  const result=await bridgeSupabaseSession(session);setUser(result.user);await afterAuth(user);return result.user;
}
async function submitAuth(mode,{email,password,name,referralCode}){
  authFlowActive=true;
  try{
    const cloud=g.KingdomCloudSync;if(!cloud?.configured?.())throw Error('Supabase Auth is not configured in this app build.');
    if(mode==='register'){
      const result=await cloud.signUp({email,password,name,referralCode});
      if(!result?.session){showEmailConfirmation(email);return null}
      return await finishSupabaseAuthentication(result.session);
    }
    try{
      const result=await cloud.signIn({email,password});
      return await finishSupabaseAuthentication(result?.session);
    }catch(supabaseError){
      if(config?.adminLoginEnabled){
        try{
          const recaptcha=await recaptchaToken('login');
          const admin=await api('/api/auth/login',{method:'POST',body:JSON.stringify({email,password,recaptchaToken:recaptcha})});
          setUser(admin.user);await afterAuth(user);return user;
        }catch(legacyError){
          if(legacyError.status===410)throw Error('Members use Supabase Auth. To link an existing account, choose Create account with the same email and confirm it; your Render membership is preserved. The administrator uses its configured password.');
          if(legacyError.status===503)throw legacyError;
        }
      }
      throw supabaseError;
    }
  }finally{authFlowActive=false}
}
function auth(mode){
  const remembered=mode==='login'?(localStorage.getItem('kb.lastEmail')||''):'';
  const pendingRef=new URLSearchParams(location.search).get('ref')||'';
  shell(`<div class="modal-head"><div><div class="eyebrow">${mode==='login'?'WELCOME BACK':'30-DAY FREE TRIAL'}</div><h2>${mode==='login'?'Sign in to KINGDOM BIBLE':'Create your account'}</h2><p>One secure account across reading, study, and Ministry.</p></div><button class="close-btn" data-premium-close>×</button></div><form id="premiumAuth"><div class="field"><label>Email</label><input id="authEmail" type="email" autocomplete="email" value="${esc(remembered)}" required></div><div class="field" style="margin-top:10px"><label>Password</label><div class="password-field"><input id="authPassword" type="password" minlength="8" autocomplete="${mode==='login'?'current-password':'new-password'}" required><button type="button" class="password-toggle" id="pwToggle" aria-label="Show password" aria-pressed="false">👁</button></div></div>${mode==='register'?`<div class="field" style="margin-top:10px"><label>Name</label><input id="authName" autocomplete="name"></div><div class="field" style="margin-top:10px"><label>Referral code (optional)</label><input id="authReferral" placeholder="KB…" value="${esc(pendingRef)}" autocomplete="off"></div>`:''}${mode==='login'?'<div class="auth-row" style="justify-content:space-between"><span style="color:var(--muted);font-size:11px">Your secure session refreshes while you stay signed in.</span><button type="button" class="text-btn" id="forgotLink">Forgot password?</button></div>':''}${g.KB_RUNTIME_CONFIG?.supabaseGoogleEnabled===true?'<div id="googleMount" class="google-mount"></div><div class="auth-divider"><span>or continue with email</span></div>':''}${mode==='login'&&config?.adminLoginEnabled?recaptchaNotice():''}<div class="premium-form-error" id="authError"></div><div class="modal-actions"><button class="secondary-btn" type="button" id="authBack">Back</button><button class="primary-btn">${mode==='login'?'Sign in':'Start my free trial'}</button></div></form>`);
  bindPasswordToggle();
  const back=root().querySelector('#authBack'),fgt=root().querySelector('#forgotLink');
  if(back)back.onclick=landing;
  if(fgt)fgt.onclick=()=>forgot();
  googleButton();
  root().querySelector('#premiumAuth').onsubmit=async e=>{
    e.preventDefault();
    const form=root().querySelector('#premiumAuth'),err=root().querySelector('#authError');err.textContent='';
    const email=root().querySelector('#authEmail').value.trim(),password=root().querySelector('#authPassword').value,submit=form.querySelector('.primary-btn');
    /* Remember only the email; passwords stay in the Supabase Auth request and
       are never copied to localStorage or the Render account store. */
    try{email?localStorage.setItem('kb.lastEmail',email):localStorage.removeItem('kb.lastEmail')}catch{}
    if(submit)submit.disabled=true;
    try{
      await submitAuth(mode,{email,password,name:root().querySelector('#authName')?.value||'',referralCode:root().querySelector('#authReferral')?.value||pendingRef});
    }catch(error){const current=root()?.querySelector('#authError');if(current)current.textContent=error.message||'Sign-in was unsuccessful.'}
    finally{if(submit&&submit.isConnected)submit.disabled=false}
  };
}
/* Show/hide applies to every password field in the account UI, including the reset form. */
function bindPasswordToggle(){
  const btn=root().querySelector('#pwToggle'),input=root().querySelector('#authPassword')||root().querySelector('#recoveryPassword');
  if(!btn||!input)return;
  btn.onclick=()=>{
    const show=input.type==='password';
    input.type=show?'text':'password';
    btn.textContent=show?'🙈':'👁';
    btn.setAttribute('aria-pressed',String(show));
    btn.setAttribute('aria-label',show?'Hide password':'Show password');
  };
}
/* ---------- Supabase email recovery ---------- */
function forgot(){
  shell(`<div class="modal-head"><div><div class="eyebrow">ACCOUNT RECOVERY</div><h2>Reset your password</h2><p>Enter your email and Supabase Auth will send a secure recovery link if the account exists.</p></div><button class="close-btn" data-premium-close>×</button></div><form id="forgotForm"><div class="field"><label>Email</label><input id="forgotEmail" type="email" autocomplete="email" value="${esc(localStorage.getItem('kb.lastEmail')||'')}" required></div><div class="premium-form-error" id="forgotError"></div><div class="modal-actions"><button class="secondary-btn" type="button" id="forgotBack">Back</button><button class="primary-btn">Send recovery link</button></div></form>`);
  root().querySelector('#forgotBack').onclick=()=>auth('login');
  root().querySelector('#forgotForm').onsubmit=async e=>{
    e.preventDefault();const error=root().querySelector('#forgotError'),email=root().querySelector('#forgotEmail').value.trim(),button=root().querySelector('#forgotForm .primary-btn');error.textContent='';if(button)button.disabled=true;
    try{await g.KingdomCloudSync.requestPasswordReset(email);try{localStorage.setItem('kb.lastEmail',email)}catch{};resetLinkSent(email)}
    catch(reason){error.textContent=reason.message||'Could not send a recovery link. Please try again.';if(button)button.disabled=false}
  };
}
function resetLinkSent(email){
  shell(`<div class="modal-head"><div><div class="eyebrow">ACCOUNT RECOVERY</div><h2>Check your email</h2><p>If an account exists for <strong>${esc(email)}</strong>, a secure password-reset link has been sent. Check your inbox and spam folder.</p></div><button class="close-btn" data-premium-close>×</button></div><div class="premium-notice">Open the link on this device. It returns you to KINGDOM BIBLE to choose a new password. The link expires for your protection.</div><div class="modal-actions"><button class="secondary-btn" id="recoveryBack">Back to sign in</button><button class="primary-btn" id="recoveryResend">Send another link</button></div>`);
  root().querySelector('#recoveryBack').onclick=()=>auth('login');root().querySelector('#recoveryResend').onclick=()=>forgot();
}
function openPasswordRecovery(){
  shell(`<div class="modal-head"><div><div class="eyebrow">SECURE PASSWORD RESET</div><h2>Choose a new password</h2><p>Use at least eight characters. This change applies to your KINGDOM BIBLE account.</p></div><button class="close-btn" data-premium-close>×</button></div><form id="recoveryForm"><div class="field"><label>New password</label><div class="password-field"><input id="recoveryPassword" type="password" minlength="8" autocomplete="new-password" required><button type="button" class="password-toggle" id="pwToggle" aria-label="Show password" aria-pressed="false">👁</button></div></div><div class="field" style="margin-top:10px"><label>Confirm new password</label><input id="recoveryConfirm" type="password" minlength="8" autocomplete="new-password" required></div><div class="premium-form-error" id="recoveryError"></div><div class="modal-actions"><button class="secondary-btn" type="button" id="recoveryInvalid">Request a new link</button><button class="primary-btn">Update password</button></div></form>`);
  bindPasswordToggle();root().querySelector('#recoveryInvalid').onclick=()=>forgot();
  root().querySelector('#recoveryForm').onsubmit=async e=>{
    e.preventDefault();const error=root().querySelector('#recoveryError'),password=root().querySelector('#recoveryPassword').value,confirm=root().querySelector('#recoveryConfirm').value,button=root().querySelector('#recoveryForm .primary-btn');error.textContent='';
    if(password!==confirm){error.textContent='The two passwords do not match.';return}
    if(button)button.disabled=true;
    try{
      await g.KingdomCloudSync.updatePassword(password);
      const auth=await g.KingdomCloudSync.authState();if(auth?.session){const result=await bridgeSupabaseSession(auth.session);setUser(result.user)}
      close();g.KingdomPremium?.onPasswordReset?.('Password updated successfully.');
    }catch(reason){error.textContent=reason.message||'Password reset failed. Request a new recovery link.';if(button)button.disabled=false}
  };
}
function account(){const e=user||{};const warning=e.status==='trial'&&e.daysRemaining<=7?`<div class="premium-warning"><strong>${e.daysRemaining} day${e.daysRemaining===1?'':'s'} left</strong> in your free trial. Choose a plan before access expires.</div>`:'';
  /* This screen is exactly where somebody lands right after signing in or logging in,
     so it has to offer an explicit way back into the app. Reading, study and Voice
     Preacher Mode stay free for the whole trial, so "Continue my free trial" is the
     PRIMARY action here, not a small dismiss link — otherwise finishing a free trial
     feels like being trapped on a paywall. */
  const canContinue=e.status==='trial'||e.status==='expired'||e.status==='active'||e.status==='admin';
  const continueBlock=canContinue?'<div class="trial-continue"><div><strong>'+(e.status==='trial'?'Your free trial is running':e.status==='admin'?'Complimentary administrator access':'You are signed in')+'</strong><p>'+(e.status==='trial'?`${e.daysRemaining} day${e.daysRemaining===1?'':'s'} left — reading, study and the Voice Preacher Mode stay free until it ends.`:e.status==='expired'?'Your trial has ended. Basic reading stays free; Pro tools need a plan.':e.status==='admin'?'Administrator access is free on this account.':'Your plan is active. Go back to the Bible whenever you are ready.')+'</p></div><button class="primary-btn" id="trialContinue">'+(e.status==='trial'?'Continue my free trial':'Continue to the app')+'</button></div>':'';
  const accountSummary=e.role==='admin'?'':`<div class="account-grid"><div><strong>₦${Number(e.walletBalance||0).toLocaleString()}</strong><small>referral wallet</small></div><div><strong>${esc(e.referralCode||'—')}</strong><small>your referral code</small></div><div><strong>${e.status==='expired'?'Upgrade required':e.status==='trial'?'Trial access':'Active access'}</strong><small>account status</small></div></div>`;
  shell(`<div class="modal-head"><div><div class="eyebrow">${e.role==='admin'?'ADMINISTRATOR ACCESS':'YOUR KINGDOM BIBLE ACCOUNT'}</div><h2>Welcome, ${esc(e.name||e.email)}</h2><p>${e.status==='trial'?'30-day free trial':e.status==='expired'?'Trial expired':e.status==='admin'?'Unlimited admin access':String(e.plan||'').toUpperCase()+' plan'}${e.daysRemaining!=null?' · '+e.daysRemaining+' days remaining':''}</p></div><button class="close-btn" data-premium-close>×</button></div>${warning}${continueBlock}${paymentNotice()}${accountSummary}<h3 class="premium-section-title">${e.role==='admin'?'Administrator access':'Choose your plan'}</h3><div class="premium-plans">${planCards()}</div>${referralBlock(e.role)}<div class="premium-footer"><button class="secondary-btn" id="premiumLogout">Sign out</button><a href="/privacy" target="_blank">Privacy</a><a href="/refund" target="_blank">Refunds</a><a href="${esc(supportText())}" target="_blank" rel="noopener">WhatsApp support</a></div>`,'premium-modal');/* Reuses afterAuth on purpose: it is the exact path a fresh sign-in takes, so the
   trial banner repaints and Home is reached the same way — no second code path that
   can drift from the one already covered by tests. */
const cont=root().querySelector('#trialContinue');if(cont)cont.onclick=()=>afterAuth(user);const logout=root().querySelector('#premiumLogout');if(logout)logout.onclick=async()=>{if(await signOut())auth('login')};const withdrawButton=root().querySelector('#withdrawOpen');if(withdrawButton)withdrawButton.onclick=withdraw;const copyButton=root().querySelector('#copyReferral');if(copyButton)copyButton.onclick=async()=>{const i=root().querySelector('#referralLink');i.select();try{await navigator.clipboard.writeText(referralLink())}catch{document.execCommand&&document.execCommand('copy')}};const shareButton=root().querySelector('#shareReferral');if(shareButton)shareButton.onclick=()=>shareApp();bindAdminPlanNotice();bindBuy();}
/* Share the app itself. The referral code travels in the URL, so a new user who opens
   the link and signs up credits the person who shared it. */
async function shareApp(){
  const text='Read, study and understand the Word with me on KINGDOM BIBLE.';
  const payload={title:'KINGDOM BIBLE',text,url:referralLink()};
  if(navigator.share){try{await navigator.share(payload);return}catch(x){if(x&&x.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(sharePayload(text))}catch{}
  account();
}
const CHECKOUT_SLOW_MS=8000;
const CHECKOUT_TIMEOUT_MS=30000;
function bindBuy(){
  const dialog=root();
  if(!dialog)return;
  const buttons=Array.from(dialog.querySelectorAll('[data-buy]'));
  const message=(text,role='alert')=>{
    let n=dialog.querySelector('.premium-form-error');
    if(!n){
      n=document.createElement('div');n.className='premium-form-error';
      const plans=dialog.querySelector('.premium-plans');
      if(plans?.parentNode)plans.parentNode.insertBefore(n,plans.nextSibling);
      else(dialog.querySelector('.modal')||dialog).append(n);
    }
    n.setAttribute('role',role);
    n.setAttribute('aria-live',role==='alert'?'assertive':'polite');
    n.textContent=text;
  };
  buttons.forEach(b=>b.onclick=async()=>{
    if(b.disabled)return;
    const controller=new AbortController();
    const originalLabel=b.textContent;
    let timedOut=false;
    buttons.forEach(x=>{x.disabled=true});
    b.textContent='Opening secure checkout…';
    b.setAttribute('aria-busy','true');
    const slowTimer=setTimeout(()=>{
      if(dialog.contains(b)&&b.disabled)b.textContent='Still connecting…';
    },CHECKOUT_SLOW_MS);
    const timeoutTimer=setTimeout(()=>{timedOut=true;controller.abort()},CHECKOUT_TIMEOUT_MS);
    try{
      const d=await api('/api/payments/initialize',{method:'POST',body:JSON.stringify({plan:b.dataset.buy}),signal:controller.signal});
      if(!dialog.contains(b))return;
      if(d.admin){
        buttons.forEach(x=>{x.disabled=false});
        b.textContent=originalLabel;
        b.removeAttribute('aria-busy');
        message(d.message||'Administrator access is complimentary.','status');
        return;
      }
      if(!d.authorizationUrl)throw new Error('Checkout is not configured yet');
      location.href=d.authorizationUrl;
    }catch(e){
      if(!dialog.contains(b))return;
      buttons.forEach(x=>{x.disabled=false});
      b.textContent='Try again';
      b.removeAttribute('aria-busy');
      message(timedOut
        ?'Secure checkout timed out before Paystack opened. No payment was made. Please retry or contact support.'
        :e.name==='AbortError'
          ?'Secure checkout was interrupted. Please try again.'
          :e.message||'Could not open secure checkout. Please try again.');
    }finally{
      clearTimeout(slowTimer);
      clearTimeout(timeoutTimer);
    }
  });
}
function withdraw(){shell(`<div class="modal-head"><div><div class="eyebrow">REFERRAL WALLET</div><h2>Request a withdrawal</h2><p>Minimum ₦1,000. An administrator reviews requests and pays within three working days.</p></div><button class="close-btn" data-premium-close>×</button></div><form id="withdrawForm"><div class="field"><label>Amount (₦)</label><input id="withdrawAmount" type="number" min="1000" step="1" required></div><div class="field" style="margin-top:10px"><label>Account name</label><input id="withdrawName" required></div><div class="field" style="margin-top:10px"><label>Bank code</label><input id="withdrawBank" placeholder="e.g. 058" required></div><div class="field" style="margin-top:10px"><label>Account number</label><input id="withdrawAccount" inputmode="numeric" minlength="10" maxlength="10" required></div><div class="premium-form-error" id="withdrawError"></div><div class="modal-actions"><button class="secondary-btn" type="button" data-premium-close>Cancel</button><button class="primary-btn">Submit request</button></div></form>`);root().querySelector('#withdrawForm').onsubmit=async e=>{e.preventDefault();try{const d=await api('/api/wallet/withdraw',{method:'POST',body:JSON.stringify({amount:root().querySelector('#withdrawAmount').value,accountName:root().querySelector('#withdrawName').value,bankCode:root().querySelector('#withdrawBank').value,accountNumber:root().querySelector('#withdrawAccount').value})});setUser(d.user);account()}catch(x){root().querySelector('#withdrawError').textContent=x.message}}}
g.KingdomPremium={open,openAuth,openPasswordRecovery,load,onAuth:null,onPasswordReset:null,googleButton,forgot,shareApp,signOut,supportText,referralLink,get user(){return user},status:()=>user?{signedIn:true,status:user.status,plan:user.plan,daysRemaining:user.daysRemaining,name:user.name,email:user.email,avatar:user.avatar||'',referralCode:user.referralCode,walletBalance:user.walletBalance||0}:{signedIn:false,status:'signed_out'},plans:()=>config?.plans||[],config:()=>config,async saveProfile(name,avatar){const d=await api('/api/account/profile',{method:'POST',body:JSON.stringify({name,avatar})});return setUser(d.user)},async wallet(){return api('/api/wallet')},async updatePassword(password){return g.KingdomCloudSync.updatePassword(password)}};
})(typeof window!=='undefined'?window:globalThis);
