/* KINGDOM BIBLE — Supabase Auth + per-user cloud workspace.
   LocalStorage remains the fast offline cache. RLS enforces ownership at Postgres;
   this file never accepts a user ID from the document as an authorization claim. */
(function(g){
'use strict';
const ACCOUNT_CACHE_KEY='kb.supabase.account.v1';
const PENDING_PREFIX='kb.supabase.pending.v1:';
const WORKSPACE_FIELDS={
  bookmarks:'bookmarks',highlights:'highlights',notes:'notes',prayers:'prayer_entries',
  planProgress:'reading_plan_progress',history:'reading_history',readingDays:'reading_days',
  chaptersRead:'chapters_read',favorites:'favorites',devotionalDone:'devotional_done',
  quizStats:'quiz_stats',customPlans:'custom_plans',presentationHistory:'presentation_history',
  aiHistory:'study_history',reader:'last_reader',audio:'audio_preferences'
};
const ARRAY_FIELDS=new Set(['prayers','history','readingDays','chaptersRead','devotionalDone','customPlans','presentationHistory','aiHistory']);
let clientPromise=null,activeUserId='',hydratedUserId='',saveTimer=null,pendingState=null,pendingUserId='';
let lastSyncAt=null,syncError='',syncing=false;
const runtime=()=>g.KB_RUNTIME_CONFIG||{};
const isConfigured=()=>!!(String(runtime().supabaseUrl||'').trim()&&String(runtime().supabaseAnonKey||'').trim());
function jsonCopy(value,fallback){try{return JSON.parse(JSON.stringify(value===undefined?fallback:value))}catch{return jsonCopy(fallback,null)}}
function object(value){return value&&typeof value==='object'&&!Array.isArray(value)?value:{}}
function list(value){return Array.isArray(value)?value:[]}
function emit(){try{if(typeof g.dispatchEvent==='function'&&typeof g.CustomEvent==='function')g.dispatchEvent(new g.CustomEvent('kingdom-cloud-sync',{detail:status()}))}catch{}}
function pendingKey(userId){return PENDING_PREFIX+encodeURIComponent(String(userId||''))}
function readPending(userId){try{return jsonCopy(JSON.parse(localStorage.getItem(pendingKey(userId))||'null'),null)}catch{return null}}
function writePending(userId,state){try{localStorage.setItem(pendingKey(userId),JSON.stringify(state));return true}catch(error){syncError=error?.name==='QuotaExceededError'?'Device storage is full; cloud changes remain local.':'Could not queue offline changes on this device.';return false}}
function clearPendingIfSame(userId,state){try{const key=pendingKey(userId),stored=JSON.parse(localStorage.getItem(key)||'null');if(stored&&Number(stored.__cloudLocalWriteAt||0)<=Number(state.__cloudLocalWriteAt||0))localStorage.removeItem(key)}catch{}}
function authUserId(user){return String(user?.id||'')}
function clientInstance(){
  if(clientPromise)return clientPromise;
  clientPromise=(async()=>{
    const cfg=runtime(),url=String(cfg.supabaseUrl||'').trim().replace(/\/+$/,''),key=String(cfg.supabaseAnonKey||'').trim();
    if(!url||!key||!g.supabase||typeof g.supabase.createClient!=='function')return null;
    try{return g.supabase.createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'kingdom-bible.supabase.auth.v1'}})}catch(error){syncError=error.message||'Supabase client could not start';return null}
  })();
  return clientPromise;
}
function rememberAuthUser(user){
  if(!user?.id)return;
  const metadata=user.user_metadata||{},id=String(user.id),previous=lastAccount();
  const same=previous&&String(previous.authId||previous.id)===id;
  const cached={...(same?previous:{}),id,authId:id,email:String(user.email||previous?.email||''),name:String(metadata.display_name||metadata.full_name||metadata.name||previous?.name||user.email?.split('@')[0]||'Reader')};
  try{localStorage.setItem(ACCOUNT_CACHE_KEY,JSON.stringify(cached))}catch{}
}
function rememberAccount(account,authUser){
  const authId=String(authUser?.id||account?.authId||account?.id||'');if(!authId)return;
  const previous=lastAccount(),same=previous&&String(previous.authId||previous.id)===authId;
  const sanitized={...(same?previous:{}),...object(account),id:authId,authId,email:String(account?.email||authUser?.email||previous?.email||''),name:String(account?.name||authUser?.user_metadata?.display_name||previous?.name||'Reader')};
  delete sanitized.password;delete sanitized.accessToken;delete sanitized.refreshToken;delete sanitized.passwordHash;
  try{localStorage.setItem(ACCOUNT_CACHE_KEY,JSON.stringify(sanitized))}catch{}
  return sanitized;
}
function lastAccount(){try{const value=JSON.parse(localStorage.getItem(ACCOUNT_CACHE_KEY)||'null');return value&&value.authId?value:null}catch{return null}}
async function authState(){
  const client=await clientInstance();
  if(!client)return{configured:isConfigured(),available:false,session:null,user:null};
  try{
    const {data,error}=await client.auth.getSession();
    if(error)throw error;
    const session=data?.session||null,user=session?.user||null;
    if(user)rememberAuthUser(user);
    return{configured:true,available:true,session,user};
  }catch(error){syncError=error.message||'Could not restore the Supabase session';return{configured:true,available:true,session:null,user:null,error}}
}
async function signUp({email,password,name,referralCode=''}){
  const client=await clientInstance();if(!client)throw Error('Supabase is not configured or its sign-in library could not load.');
  const redirectTo=new URL('/?auth=confirm',g.location.origin).toString();
  const result=await client.auth.signUp({email,password,options:{data:{display_name:String(name||'').trim().slice(0,80),referral_code:String(referralCode||'').trim().toUpperCase()},emailRedirectTo:redirectTo}});
  if(result.error)throw result.error;
  if(result.data?.user)rememberAuthUser(result.data.user);
  return result.data;
}
async function signIn({email,password}){
  const client=await clientInstance();if(!client)throw Error('Supabase is not configured or its sign-in library could not load.');
  const result=await client.auth.signInWithPassword({email,password});
  if(result.error)throw result.error;
  if(result.data?.user)rememberAuthUser(result.data.user);
  return result.data;
}
async function signInWithGoogle({referralCode=''}={}){
  const client=await clientInstance();if(!client)throw Error('Supabase is not configured or its sign-in library could not load.');
  if(runtime().supabaseGoogleEnabled!==true)throw Error('Google sign-in is not enabled for this Supabase project yet. Use email and password for now.');
  const redirect=new URL('/?auth=confirm',g.location.origin),code=String(referralCode||'').trim().toUpperCase().slice(0,32);
  if(code)redirect.searchParams.set('ref',code);
  const result=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:redirect.toString()}});
  if(result.error)throw result.error;
  return result.data;
}
async function requestPasswordReset(email){
  const client=await clientInstance();if(!client)throw Error('Supabase is not configured or its sign-in library could not load.');
  const redirectTo=new URL('/?auth=reset',g.location.origin).toString();
  const result=await client.auth.resetPasswordForEmail(email,{redirectTo});
  if(result.error)throw result.error;
  return true;
}
async function updatePassword(password){
  const client=await clientInstance();if(!client)throw Error('Supabase is not configured or its sign-in library could not load.');
  const result=await client.auth.updateUser({password});
  if(result.error)throw result.error;
  if(result.data?.user)rememberAuthUser(result.data.user);
  return result.data;
}
async function signOut(){
  const client=await clientInstance();
  if(client){try{const result=await client.auth.signOut({scope:'local'});if(result.error)throw result.error}catch{try{localStorage.removeItem('kingdom-bible.supabase.auth.v1')}catch{}}}
  try{localStorage.removeItem(ACCOUNT_CACHE_KEY)}catch{}
  clearIdentity();return true;
}
function mergeObject(remote,local,localWins){return Object.assign({},localWins?object(remote):object(local),localWins?object(local):object(remote))}
function itemKey(item,index){
  if(item&&typeof item==='object')return String(item.id||item.key||(item.ref?`${item.ref}|${item.translation||''}|${item.date||item.ts||''}`:(item.title?`${item.title}|${item.date||''}`:''))||JSON.stringify(item));
  return String(item===undefined?index:item);
}
function mergeArray(remote,local,localWins){
  const first=localWins?list(remote):list(local),second=localWins?list(local):list(remote),out=[],positions=new Map();
  for(const [sourceIndex,item]of [...first,...second].entries()){
    const key=itemKey(item,sourceIndex);
    if(positions.has(key)){const at=positions.get(key);if(item&&typeof item==='object')out[at]=Object.assign({},out[at],item);continue}
    positions.set(key,out.length);out.push(jsonCopy(item,null));
  }
  return out;
}
function parseTime(value){const n=Date.parse(value||'');return Number.isFinite(n)?n:0}
function mergeRemoteState(localState,profile,ministry,workspace,pendingLocal=false){
  const merged=jsonCopy(localState,{}),p=object(profile),m=object(ministry),w=object(workspace),prefs=object(p.preferences);
  const localProfile=object(merged.profile),profileRemoteWins=!pendingLocal;
  const remoteProfile=Object.assign({},prefs);
  if(p.display_name)remoteProfile.name=p.display_name;
  if(p.preferred_translation)remoteProfile.translation=p.preferred_translation;
  if(p.language_code)remoteProfile.language=p.language_code;
  if(p.accent)remoteProfile.accent=p.accent;
  if(p.appearance_theme)remoteProfile.theme=p.appearance_theme;
  if(p.devotional_track)remoteProfile.devotionalTrack=p.devotional_track;
  if(p.updated_at&&p.preferences&&typeof p.preferences==='object'){
    if(p.display_name)remoteProfile.name=p.display_name;
  }
  merged.profile=profileRemoteWins?Object.assign({},localProfile,remoteProfile):Object.assign({},remoteProfile,localProfile);
  /* A freshly linked account may not have a display name in its Supabase profile;
     retain the verified Auth/Render name until the first profile save reaches cloud. */
  if(!p.display_name&&localProfile.name)merged.profile.name=localProfile.name;
  const localMinistry=object(merged.ministry),remoteMinistry={};
  if(m.church_name)remoteMinistry.church=m.church_name;
  if(m.speaker_name)remoteMinistry.speaker=m.speaker_name;
  if(m.sermon_title)remoteMinistry.sermon=m.sermon_title;
  if(m.theme)remoteMinistry.theme=m.theme;
  merged.ministry=profileRemoteWins?Object.assign({},localMinistry,remoteMinistry):Object.assign({},remoteMinistry,localMinistry);
  for(const [stateKey,column]of Object.entries(WORKSPACE_FIELDS)){
    const remote=w[column];if(remote===undefined||remote===null)continue;
    merged[stateKey]=ARRAY_FIELDS.has(stateKey)?mergeArray(remote,merged[stateKey],pendingLocal):mergeObject(remote,merged[stateKey],pendingLocal);
  }
  return merged;
}
function profileRow(userId,state){
  const p=object(state.profile),m=object(state.ministry),translation=String(p.translation||'kjv').toLowerCase();
  const theme=String(m.theme||'royal').toLowerCase(),appearance=String(p.theme||'dark').toLowerCase();
  const validTranslations=['kjv','asv','web','bsb','dby','ylt','gnv'];
  const validMinistry=['royal','dark','light','transparent','sunset','noir'];
  const validAppearance=['light','dark','sepia','amoled','contrast'];
  const preferences={...p};delete preferences.name;delete preferences.translation;delete preferences.language;delete preferences.accent;delete preferences.theme;delete preferences.devotionalTrack;
  return{id:userId,display_name:String(p.name||'').trim().slice(0,80),preferred_translation:validTranslations.includes(translation)?translation:'kjv',language_code:String(p.language||'en').slice(0,16),accent:String(p.accent||'en-NG').slice(0,32),appearance_theme:validAppearance.includes(appearance)?appearance:'dark',devotional_track:p.devotionalTrack==='youth'?'youth':'adult',preferred_ministry_theme:validMinistry.includes(theme)?theme:'royal',preferences};
}
function ministryRow(userId,state){const m=object(state.ministry),theme=String(m.theme||'royal').toLowerCase();return{user_id:userId,church_name:String(m.church||'KINGDOM BIBLE').trim().slice(0,120)||'KINGDOM BIBLE',speaker_name:String(m.speaker||'').trim().slice(0,120),sermon_title:String(m.sermon||'').trim().slice(0,160),theme:['royal','dark','light','transparent','sunset','noir'].includes(theme)?theme:'royal'}}
function workspaceRow(userId,state){
  const row={user_id:userId};
  for(const [stateKey,column]of Object.entries(WORKSPACE_FIELDS))row[column]=jsonCopy(state[stateKey],ARRAY_FIELDS.has(stateKey)?[]:{});
  return row;
}
function status(){return{configured:isConfigured(),userId:activeUserId,hydratedUserId,lastSyncAt,error:syncError,syncing,hasPending:!!(activeUserId&&readPending(activeUserId))}}
async function saveNow(userId,state,client){
  if(!userId||userId!==activeUserId)return false;
  if(syncing){pendingState=jsonCopy(state,{});pendingUserId=userId;writePending(userId,pendingState);return false}
  syncing=true;emit();
  try{
    const rows=[
      client.from('profiles').upsert(profileRow(userId,state),{onConflict:'id'}),
      client.from('ministry_settings').upsert(ministryRow(userId,state),{onConflict:'user_id'}),
      client.from('user_workspaces').upsert(workspaceRow(userId,state),{onConflict:'user_id'})
    ];
    const results=await Promise.all(rows),failure=results.find(r=>r.error);if(failure)throw failure.error;
    lastSyncAt=new Date().toISOString();syncError='';clearPendingIfSame(userId,state);return true;
  }catch(error){syncError=error.message||'Cloud save failed';writePending(userId,state);return false}
  finally{
    syncing=false;emit();
    if(pendingState&&activeUserId===pendingUserId){const target=pendingUserId,newer=pendingState;pendingState=null;pendingUserId='';clearTimeout(saveTimer);saveTimer=setTimeout(()=>{saveTimer=null;const clientPromiseNow=clientInstance();void clientPromiseNow.then(c=>c&&saveNow(target,newer,c))},0)}
  }
}
async function hydrate(userId,localState){
  const id=String(userId||'');if(!id)return jsonCopy(localState,{});
  activeUserId=id;hydratedUserId='';emit();
  const client=await clientInstance();if(!client){syncError='Supabase client is unavailable';return jsonCopy(localState,{})}
  try{
    const auth=await client.auth.getSession(),session=auth.data?.session;
    if(auth.error)throw auth.error;
    if(!session?.user||authUserId(session.user)!==id)throw Error('The Supabase session changed; sign in again to sync this account.');
    const pending=readPending(id)||(pendingUserId===id?pendingState:null),pendingLocal=!!pending;
    let local=jsonCopy(localState,{});
    if(pending)local=Object.assign({},local,jsonCopy(pending,{}));
    const [profileResult,ministryResult,workspaceResult]=await Promise.all([
      client.from('profiles').select('*').eq('id',id).maybeSingle(),
      client.from('ministry_settings').select('*').eq('user_id',id).maybeSingle(),
      client.from('user_workspaces').select('*').eq('user_id',id).maybeSingle()
    ]);
    for(const result of [profileResult,ministryResult,workspaceResult])if(result.error)throw result.error;
    const merged=mergeRemoteState(local,profileResult.data,ministryResult.data,workspaceResult.data,pendingLocal);
    activeUserId=id;hydratedUserId=id;syncError='';
    await saveNow(id,merged,client);
    emit();return merged;
  }catch(error){syncError=error.message||'Cloud data is not ready yet';emit();return jsonCopy(localState,{})}
}
function queueImport(userId,state){
  const id=String(userId||'');if(!id)return false;
  activeUserId=id;hydratedUserId='';
  const snapshot=jsonCopy(state,{});snapshot.__cloudLocalWriteAt=Date.now();pendingState=snapshot;pendingUserId=id;
  const stored=writePending(id,snapshot);emit();return stored;
}
function schedule(state){
  if(!activeUserId)return false;
  const snapshot=jsonCopy(state,{});snapshot.__cloudLocalWriteAt=Date.now();pendingState=snapshot;pendingUserId=activeUserId;writePending(activeUserId,snapshot);emit();
  if(hydratedUserId!==activeUserId)return true;
  clearTimeout(saveTimer);
  saveTimer=setTimeout(async()=>{
    const userId=activeUserId,queued=pendingState||readPending(userId);pendingState=null;pendingUserId='';saveTimer=null;
    if(!userId||userId!==hydratedUserId||!queued)return;
    const client=await clientInstance();if(client)await saveNow(userId,queued,client);
  },850);
  return true;
}
function clearIdentity(){activeUserId='';hydratedUserId='';pendingState=null;pendingUserId='';lastSyncAt=null;syncError='';clearTimeout(saveTimer);saveTimer=null;emit()}
function isPasswordRecovery(){
  try{const query=new URLSearchParams(g.location?.search||'');const hash=new URLSearchParams(String(g.location?.hash||'').replace(/^#/,'').replace(/^\//,''));return query.get('auth')==='reset'||hash.get('type')==='recovery'}catch{return false}
}
if(g.addEventListener)g.addEventListener('online',()=>{
  const userId=activeUserId;if(!userId)return;
  const queued=pendingState||readPending(userId)||{};
  if(hydratedUserId===userId){schedule(queued);return}
  void authState().then(auth=>{if(activeUserId===userId&&auth?.user?.id===userId)return hydrate(userId,queued)}).catch(()=>{});
});
g.KingdomCloudSync={configured:isConfigured,client:clientInstance,authState,signUp,signIn,signInWithGoogle,requestPasswordReset,updatePassword,signOut,lastAccount,rememberAccount,hydrate,queueImport,schedule,clearIdentity,isHydrated:id=>String(id||'')===hydratedUserId,isPasswordRecovery,status,mergeRemoteState};
})(typeof window!=='undefined'?window:globalThis);
