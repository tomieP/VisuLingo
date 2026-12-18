const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
function profile(overrides={}){return {id:'me',email:'me@test.invalid',displayName:'Original',role:'user',avatarUrl:null,username:'me_name',bio:'',dailyGoal:10,voiceAccent:'en-US',profileVersion:0,...overrides}}
function device(apiOverrides={},initial=profile()){
 const store=new Map([['visulingo_token','token'],['visulingo_user',JSON.stringify({id:initial.id,email:initial.email,firstName:initial.displayName,role:'user',profileVersion:initial.profileVersion})]]);
 const api={get:async()=>({data:initial}),patch:async(_url,patch)=>({data:profile({...patch,profileVersion:1})}),post:async()=>({data:{token:'token',user:initial}}),...apiOverrides};
 const module={exports:{}};
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/services/authService.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
 const events=[];
 vm.runInNewContext(code,{module,exports:module.exports,require:id=>{if(id==='./api')return {__esModule:true,default:api};throw new Error(id)},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},window:{dispatchEvent:e=>events.push(e.type)},Event:class{constructor(type){this.type=type}}});
 return {a:module.exports,api,store,events};
}
test('two device caches receive the same server avatar and profile after sync',async()=>{
 let server=profile();
 const remote={get:async()=>({data:server}),patch:async(_url,patch)=>{server={...server,...patch,profileVersion:server.profileVersion+1};return {data:server}}};
 const phone=device(remote),computer=device(remote);
 await phone.a.saveProfile({avatarUrl:'https://example.test/avatar.jpg',displayName:'New',bio:'hello'});
 await computer.a.syncProfileFromApi();
 assert.equal(computer.a.getCurrentUser().avatarUrl,'https://example.test/avatar.jpg');
 assert.equal(computer.a.getCurrentUser().firstName,'New');assert.equal(computer.a.getCurrentUser().bio,'hello');
});
test('API failure cannot update avatar cache or claim saved profile',async()=>{
 const h=device({patch:async()=>{throw new Error('offline')}});const before=h.store.get('visulingo_user');
 await assert.rejects(()=>h.a.saveProfile({avatarUrl:'https://example.test/avatar.jpg'}));assert.equal(h.store.get('visulingo_user'),before);
});
test('stale GET cannot overwrite a newer confirmed save',async()=>{
 let resolve;
 const h=device({get:()=>new Promise(r=>{resolve=r}),patch:async()=>({data:profile({displayName:'New',profileVersion:2})})});
 const fetch=h.a.syncProfileFromApi();await h.a.saveProfile({displayName:'New'});
 resolve({data:profile({displayName:'Old',profileVersion:1})});await fetch;
 assert.equal(h.a.getCurrentUser().firstName,'New');
});
test('in-flight response after logout/login cannot restore the previous account',async()=>{
 let resolve;
 const h=device({get:()=>new Promise(r=>{resolve=r}),post:async()=>({data:{token:'other-token',user:profile({id:'other',email:'other@test.invalid'})}})});
 const fetch=h.a.syncProfileFromApi();h.a.logoutUser();await h.a.loginUser({email:'other@test.invalid',password:'unused'});
 resolve({data:profile({avatarUrl:'https://old-avatar'})});await fetch;
 assert.equal(h.a.getCurrentUser().id,'other');assert.equal(h.a.getCurrentUser().avatarUrl,null);
});
test('logout clears profile mirrors and next login does not inherit an avatar',async()=>{
 const h=device();h.store.set('visulingo_avatar','https://old');h.store.set('visulingo_bio','old bio');
 h.a.logoutUser();assert(!h.store.has('visulingo_avatar'));assert(!h.store.has('visulingo_bio'));
 await h.a.loginUser({email:'me@test.invalid',password:'unused'});assert.equal(h.store.get('visulingo_avatar'),'');
});
test('empty bio and avatar removal propagate instead of preserving stale values',async()=>{
 const h=device({get:async()=>({data:profile({bio:'',avatarUrl:null,profileVersion:2})})});
 h.store.set('visulingo_avatar','https://old');h.store.set('visulingo_bio','old');
 await h.a.syncProfileFromApi();assert.equal(h.store.get('visulingo_avatar'),'');assert.equal(h.store.get('visulingo_bio'),'');
});
test('username changes wait for server and conflict leaves cached username intact',async()=>{
 const h=device({patch:async()=>{throw new Error('duplicate')}});h.store.set('visulingo_username','old');
 await assert.rejects(()=>h.a.setUserUsername('taken'));assert.equal(h.store.get('visulingo_username'),'old');
});
test('profile writes are serialized to avoid client response order inversion',async()=>{
 const calls=[];let release;
 const h=device({patch:async(_url,patch)=>{calls.push(patch.displayName);if(calls.length===1)await new Promise(r=>{release=r});return {data:profile({displayName:patch.displayName,profileVersion:calls.length})}}});
 const a=h.a.saveProfile({displayName:'First'}),b=h.a.saveProfile({displayName:'Second'});
 await new Promise(r=>setImmediate(r));assert.equal(calls.length,1);release();await Promise.all([a,b]);
 assert.equal(h.a.getCurrentUser().firstName,'Second');
});
