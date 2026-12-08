/* PWA install prompt state. The browser controls whether native installation is
   available; callers must still invoke prompt() from a user gesture. */
(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.KingdomPwaInstall=factory();
})(typeof self!=='undefined'?self:this,function(){
  'use strict';

  function isInstalled(env){
    env=env||{};
    const nav=env.navigator||{};
    const doc=env.document||{};
    let displayMode=false;
    try{
      if(typeof env.matchMedia==='function'){
        displayMode=['standalone','fullscreen','minimal-ui'].some(mode=>env.matchMedia('(display-mode: '+mode+')').matches);
      }
    }catch{}
    return nav.standalone===true||displayMode||/^android-app:\/\//i.test(doc.referrer||'');
  }

  function create(env){
    env=env||{};
    let deferred=null,installed=isInstalled(env),started=false,onChange=()=>{};
    const isAppInstalled=()=>installed||isInstalled(env);
    const state=()=>({installed:isAppInstalled(),canPrompt:!isAppInstalled()&&!!deferred});
    const notify=()=>{try{onChange(state())}catch{}};

    function beforeInstallPrompt(event){
      if(!event||typeof event.prompt!=='function'||isAppInstalled())return;
      if(typeof event.preventDefault==='function')event.preventDefault();
      deferred=event;
      notify();
    }
    function appInstalled(){installed=true;deferred=null;notify()}

    function start(callback){
      if(typeof callback==='function')onChange=callback;
      if(started)return state();
      started=true;
      if(typeof env.addEventListener==='function'){
        env.addEventListener('beforeinstallprompt',beforeInstallPrompt);
        env.addEventListener('appinstalled',appInstalled);
      }
      return state();
    }

    async function prompt(){
      if(isAppInstalled())return{outcome:'installed'};
      const event=deferred;
      if(!event)return{outcome:'unavailable'};
      deferred=null;
      notify();
      try{
        /* Called synchronously before the first await to preserve the browser's
           required user activation from the Install button click. */
        const opening=event.prompt();
        if(opening&&typeof opening.then==='function')await opening;
        const choice=await event.userChoice;
        const outcome=choice&&choice.outcome==='accepted'?'accepted':'dismissed';
        if(outcome==='accepted')installed=true;
        notify();
        return{outcome};
      }catch(error){
        notify();
        return{outcome:'error',error};
      }
    }

    return{start,state,isInstalled:isAppInstalled,prompt};
  }

  return{create,isInstalled};
});
