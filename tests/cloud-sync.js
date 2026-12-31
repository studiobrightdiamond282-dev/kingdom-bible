'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','public','cloud-sync.js'),'utf8');
const schema=fs.readFileSync(path.join(__dirname,'..','supabase','schema.sql'),'utf8');
const audioMigration=fs.readFileSync(path.join(__dirname,'..','supabase','migrations','20261118_audio_preferences.sql'),'utf8');
const store=new Map(),events=[],calls=[];
const localStorage={
  getItem:key=>store.has(String(key))?store.get(String(key)):null,
  setItem:(key,value)=>store.set(String(key),String(value)),
  removeItem:key=>store.delete(String(key)),
  clear:()=>store.clear()
};
const remote={profiles:{},ministry_settings:{},user_workspaces:{}};
let currentSession={access_token:'test-access-token-user-1',user:{id:'auth-user-1',email:'reader@example.com',user_metadata:{display_name:'Reader'}}};
let authCallback=null;
const client={
  auth:{
    getSession:async()=>({data:{session:currentSession},error:null}),
    signUp:async options=>({data:{user:{id:'auth-user-1',email:options.email,user_metadata:options.options.data},session:currentSession},error:null}),
    signInWithPassword:async credentials=>({data:{user:{id:'auth-user-1',email:credentials.email},session:currentSession},error:null}),
    signInWithOAuth:async options=>({data:{provider:options.provider,url:'https://auth.example.test/authorize',redirectTo:options.options.redirectTo},error:null}),
    resetPasswordForEmail:async(email,options)=>({data:{email,options},error:null}),
    updateUser:async({password})=>({data:{user:{id:'auth-user-1',passwordChanged:true}},error:null}),
    signOut:async()=>{currentSession=null;return{error:null}},
    onAuthStateChange:callback=>{authCallback=callback;return{data:{subscription:{unsubscribe(){}}}}}
  },
  from(table){
    let filter=null;const query={select(){return query},eq(column,value){filter={column,value};return query},
      async maybeSingle(){return{data:remote[table]?.[filter?.value]||null,error:null}},
      async upsert(row,options){
        calls.push({table,row:JSON.parse(JSON.stringify(row)),options});
        const id=row.user_id||row.id;remote[table][id]=JSON.parse(JSON.stringify(row));
        return{data:row,error:null};
      }};
    return query;
  }
};
class FakeCustomEvent{constructor(type,options={}){this.type=type;this.detail=options.detail}}
const listeners={};
const window={
  KB_RUNTIME_CONFIG:{supabaseUrl:'https://project.supabase.co',supabaseAnonKey:'sb_publishable_test-key',supabaseGoogleEnabled:true},
  supabase:{createClient:(url,key,options)=>{assert.equal(url,'https://project.supabase.co');assert.equal(key,'sb_publishable_test-key');assert.equal(options.auth.persistSession,true);return client}},
  localStorage,location:{origin:'https://reader.example.test',search:'',hash:''},CustomEvent:FakeCustomEvent,
  dispatchEvent:event=>events.push(event),addEventListener:(type,callback)=>(listeners[type]||(listeners[type]=[])).push(callback)
};
const context={window,localStorage,URL,URLSearchParams,Promise,Date,JSON,Map,Set,encodeURIComponent,decodeURIComponent,setTimeout,clearTimeout,console};
vm.runInNewContext(source,context,{filename:'public/cloud-sync.js'});
const cloud=window.KingdomCloudSync;
assert(source.includes("audio:'audio_preferences'"),'audio preferences are included in the account workspace mapping');
assert.match(schema,/audio_preferences jsonb not null default '\{\}'::jsonb check \(jsonb_typeof\(audio_preferences\) = 'object'\)/,'fresh Supabase workspaces define a checked Audio Bible JSON object');
assert.match(audioMigration,/add column if not exists audio_preferences jsonb not null default '\{\}'::jsonb/i,'existing Supabase workspaces receive an idempotent Audio Bible column migration');

(async()=>{
  assert.equal(cloud.configured(),true,'public runtime config should enable the Supabase client');
  const registered=await cloud.signUp({email:'reader@example.com',password:'never-store-this',name:'Reader Name',referralCode:'KBABC123'});
  assert.equal(registered.session.access_token,'test-access-token-user-1');
  assert.equal(registered.user.user_metadata.display_name,'Reader Name');
  assert.equal(registered.user.user_metadata.referral_code,'KBABC123');
  const account=JSON.stringify(cloud.lastAccount());
  assert(!account.includes('never-store-this'),'account cache must never contain a password');
  const reset=await cloud.requestPasswordReset('reader@example.com');
  assert.equal(reset,true,'password recovery should delegate to Supabase Auth');
  await cloud.updatePassword('new-password-value');
  const oauth=await cloud.signInWithGoogle({referralCode:'kbrefer123'});
  assert.equal(oauth.provider,'google','Google OAuth uses the Supabase provider flow');
  assert.equal(new URL(oauth.redirectTo).searchParams.get('ref'),'KBREFER123','the tracked referral survives the external OAuth round trip');
  assert(authCallback===null,'auth listener is installed by the account shell, not by data serialization');

  remote.profiles['auth-user-1']={id:'auth-user-1',display_name:'Cloud Reader',preferred_translation:'web',language_code:'en',accent:'en-NG',appearance_theme:'sepia',devotional_track:'adult',preferred_ministry_theme:'sunset',preferences:{fontSize:24,emailPreferences:{celebrationOptIn:true,productUpdatesOptIn:false,birthdayMonth:12,birthdayDay:25,timeZone:'Africa/Lagos'}}};
  remote.ministry_settings['auth-user-1']={user_id:'auth-user-1',church_name:'Cloud Church',speaker_name:'A. Pastor',sermon_title:'Grace',theme:'sunset'};
  remote.user_workspaces['auth-user-1']={user_id:'auth-user-1',bookmarks:{'John 3:16':{text:'cloud verse'},'Romans 8:28':{text:'remote'}},highlights:{},notes:{'John 3:16':{text:'remote note'}},prayer_entries:[{id:'prayer-cloud',title:'Church'}],reading_plan_progress:{year:{day:2}},reading_history:[{id:'history-cloud',ref:'John 3:16'}],reading_days:['2026-11-17'],chapters_read:['43:2'],favorites:{},devotional_done:[],quiz_stats:{best:80},custom_plans:[],presentation_history:[],study_history:[],last_reader:{book:43,chapter:3,translation:'web'},audio_preferences:{speed:1.25,repeatMode:'reflect',repeatCount:5,studioVoice:'Kore',listeningPlanId:'whole-bible',planProgress:{'whole-bible':{startedAt:1763337600000,completed:{0:1763337601000}}}}};
  const local={profile:{name:'Old local name',translation:'asv',fontSize:18},audio:{speed:0.75,repeatMode:'off',studioVoice:'Fenrir',planProgress:{}},ministry:{church:'Local Church'},bookmarks:{'John 3:16':{text:'local version'},'Psalm 23:1':{text:'local'}},notes:{'Psalm 23:1':{text:'local note'}},prayers:[{id:'prayer-local',title:'Family'}],planProgress:{faith7:{day:1}},reader:{book:18,chapter:23,translation:'asv'},history:[],readingDays:[],chaptersRead:[],favorites:{},devotionalDone:[],quizStats:{plays:1},customPlans:[],presentationHistory:[],aiHistory:[]};
  const merged=await cloud.hydrate('auth-user-1',local);
  assert.equal(cloud.status().hydratedUserId,'auth-user-1','the account workspace should be marked hydrated');
  assert.equal(merged.profile.name,'Cloud Reader','remote profile name should hydrate for a clean account');
  assert.equal(merged.profile.translation,'web','remote translation should hydrate');
  assert.equal(merged.profile.fontSize,24,'preference JSON should hydrate');
  assert.equal(merged.profile.emailPreferences.celebrationOptIn,true,'campaign opt-in should hydrate from the private profile preference JSON');
  assert.equal(merged.profile.emailPreferences.timeZone,'Africa/Lagos','recipient time zone should hydrate with the account profile');
  assert.equal(merged.ministry.church,'Cloud Church','ministry settings should hydrate');
  assert.equal(merged.bookmarks['John 3:16'].text,'cloud verse','remote duplicate should win when there is no pending local write');
  assert.equal(merged.bookmarks['Psalm 23:1'].text,'local','unuploaded local bookmark should be preserved');
  assert.equal(merged.notes['John 3:16'].text,'remote note');
  assert.equal(merged.notes['Psalm 23:1'].text,'local note');
  assert(merged.prayers.some(item=>item.id==='prayer-cloud')&&merged.prayers.some(item=>item.id==='prayer-local'),'local and cloud prayer entries should merge');
  assert.equal(merged.reader.translation,'web','reader position should hydrate');
  assert.equal(merged.audio.speed,1.25,'account audio preferences should hydrate from the workspace row');
  assert.equal(merged.audio.studioVoice,'Kore','the selected Studio voice should be account-scoped');
  assert.equal(merged.audio.planProgress['whole-bible'].completed[0],1763337601000,'audio listening-plan completion should hydrate for the signed-in account');
  assert(calls.some(call=>call.table==='profiles'&&call.options.onConflict==='id'));
  assert(calls.some(call=>call.table==='ministry_settings'&&call.options.onConflict==='user_id'));
  assert(calls.some(call=>call.table==='user_workspaces'&&call.options.onConflict==='user_id'));
  assert(events.some(event=>event.type==='kingdom-cloud-sync'),'cloud status events should be emitted');

  const edited={...merged,profile:{...merged.profile,emailPreferences:{...merged.profile.emailPreferences,productUpdatesOptIn:true}},audio:{...merged.audio,speed:1.5,planProgress:{...merged.audio.planProgress,'whole-bible':{...merged.audio.planProgress['whole-bible'],completed:{...merged.audio.planProgress['whole-bible'].completed,1:1763424000000}}}},notes:{...merged.notes,'John 3:16':{text:'new local edit'}}};
  assert.equal(cloud.schedule(edited),true,'local-first mutations should queue for cloud save');
  assert.equal(cloud.status().hasPending,true,'pending edits should be visible in status');
  await new Promise(resolve=>setTimeout(resolve,1050));
  assert.equal(remote.user_workspaces['auth-user-1'].notes['John 3:16'].text,'new local edit','debounced changes should reach the authenticated workspace row');
  assert.equal(remote.user_workspaces['auth-user-1'].audio_preferences.speed,1.5,'Audio Bible preferences should save to the signed-in user workspace');
  assert.equal(remote.user_workspaces['auth-user-1'].audio_preferences.planProgress['whole-bible'].completed[1],1763424000000,'listening-plan completion should sync with account workspace updates');
  assert.equal(remote.profiles['auth-user-1'].preferences.emailPreferences.productUpdatesOptIn,true,'campaign consent should persist through the private profile preferences upsert');
  assert.equal(cloud.status().hasPending,false,'successfully saved pending work should be cleared');

  currentSession={access_token:'test-access-token-user-2',user:{id:'auth-user-2',email:'other@example.com',user_metadata:{display_name:'Other'}}};
  remote.profiles['auth-user-2']={id:'auth-user-2',display_name:'Other',preferred_translation:'kjv',preferences:{}};
  remote.ministry_settings['auth-user-2']={user_id:'auth-user-2',church_name:'KINGDOM BIBLE'};
  remote.user_workspaces['auth-user-2']={user_id:'auth-user-2',bookmarks:{},highlights:{},notes:{},prayer_entries:[],reading_plan_progress:{},reading_history:[],reading_days:[],chapters_read:[],favorites:{},devotional_done:[],quiz_stats:{},custom_plans:[],presentation_history:[],study_history:[],last_reader:{},audio_preferences:{}};
  await cloud.hydrate('auth-user-2',{profile:{name:'Other'},bookmarks:{},notes:{},prayers:[]});
  assert.equal(cloud.status().userId,'auth-user-2','switching accounts must change the active cloud identity');
  assert.equal(cloud.status().hydratedUserId,'auth-user-2','the second account must hydrate independently');
  assert.notEqual(remote.user_workspaces['auth-user-2'].notes['John 3:16']?.text,'new local edit','workspace data must not cross account boundaries');
  assert.equal(remote.user_workspaces['auth-user-2'].audio_preferences.planProgress,undefined,'another account receives no listening-plan progress from the previous user');

  currentSession={access_token:'test-access-token-user-3',user:{id:'auth-user-3',email:'legacy@example.com',user_metadata:{display_name:'Legacy Name'}}};
  remote.profiles['auth-user-3']={id:'auth-user-3',display_name:'Auth Provider Name',preferred_translation:'kjv',appearance_theme:'dark',preferences:{fontSize:22}};
  remote.ministry_settings['auth-user-3']={user_id:'auth-user-3',church_name:'Cloud Church',speaker_name:'Remote Speaker',sermon_title:'Remote Sermon',theme:'royal'};
  remote.user_workspaces['auth-user-3']={user_id:'auth-user-3',bookmarks:{'John 3:16':{text:'remote duplicate'},'Romans 8:28':{text:'remote-only'}},highlights:{},notes:{'John 3:16':{text:'remote note'}},prayer_entries:[{id:'prayer-remote',title:'Remote'}],reading_plan_progress:{},reading_history:[],reading_days:[],chapters_read:[],favorites:{},devotional_done:[],quiz_stats:{},custom_plans:[],presentation_history:[],study_history:[],last_reader:{},audio_preferences:{speed:1,planProgress:{}}};
  const imported={profile:{name:'Render Account Name',translation:'asv',fontSize:18},audio:{speed:1.5,studioVoice:'Leda',planProgress:{'custom-reading':{startedAt:1763337600000,completed:{0:1763337601000}}}},ministry:{church:'Legacy Local Church'},bookmarks:{'John 3:16':{text:'legacy duplicate'},'Psalm 23:1':{text:'legacy-only'}},notes:{'John 3:16':{text:'legacy note'}},prayers:[{id:'prayer-local',title:'Legacy Local'}]};
  assert.equal(cloud.queueImport('auth-user-3',imported),true,'legacy Render data queues under the verified Supabase identity before hydration');
  const importedMerge=await cloud.hydrate('auth-user-3',{profile:{},ministry:{},bookmarks:{},notes:{},prayers:[]});
  assert.equal(importedMerge.profile.translation,'asv','a migrated local profile beats a newly created Supabase default');
  assert.equal(importedMerge.profile.name,'Render Account Name','a migrated Render profile is preserved during first cloud hydration');
  assert.equal(importedMerge.ministry.church,'Legacy Local Church','legacy Ministry preferences remain local-first during import');
  assert.equal(importedMerge.audio.studioVoice,'Leda','imported account audio preferences win over the new cloud default');
  assert.equal(importedMerge.audio.planProgress['custom-reading'].completed[0],1763337601000,'legacy listening-plan progress is preserved during account linking');
  assert.equal(importedMerge.bookmarks['John 3:16'].text,'legacy duplicate','a queued local edit wins a duplicate remote bookmark');
  assert.equal(importedMerge.bookmarks['Romans 8:28'].text,'remote-only','remote-only workspace data still merges into the local import');
  assert(importedMerge.prayers.some(item=>item.id==='prayer-local')&&importedMerge.prayers.some(item=>item.id==='prayer-remote'),'legacy and remote prayers merge without losing either list');
  assert.equal(cloud.status().hasPending,false,'the imported local snapshot clears only after successful cloud upsert');
  await cloud.signOut();
  assert.equal(cloud.status().userId,'','sign-out should clear the active cloud identity');
  assert.equal(cloud.lastAccount(),null,'sign-out should remove the cached public account');
  console.log('✓ Supabase Auth wrapper, account-scoped hydrate/save, offline queue, and sign-out');
})().catch(error=>{console.error(error);process.exitCode=1});
