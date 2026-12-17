const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
function harness(){
  let user={id:'me'};
  const store=new Map([['visulingo_token','token'],['visulingo_user_albums:me',JSON.stringify([{id:'album',title:'Mine'}])]]);
  global.localStorage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
  global.window={dispatchEvent(){}};
  const snaps=[{id:'own',userId:'me',imageUrl:'https://own',author:{name:'same'}},{id:'other',userId:'other',imageUrl:'https://other',author:{name:'same'}},{id:'unknown',imageUrl:'https://unknown',author:{name:'same'}}];
  const api={calls:[],post:async(...args)=>{api.calls.push(args);return {data:{imageId:'image'}};},get:async()=>({data:{data:[]}})};
  const filename=path.resolve(__dirname,'../src/utils/albums.ts');
  const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const module={exports:{}};
  new Function('require','module','exports',code)((id)=>{
    if(id==='@/services/api')return {__esModule:true,default:api};
    if(id==='@/services/authService')return {getCurrentUser:()=>user};
    if(id==='./moments')return {getMoments:()=>snaps,isFakeMoment:()=>false};
    throw new Error(id);
  },module,module.exports);
  return {a:module.exports,api,store,setUser:id=>{user={id}}};
}
test('picker uses account IDs, excludes same-name and unknown-owner Snaps',()=>{
  const h=harness();assert.deepEqual(h.a.getOwnAlbumSnaps().map(x=>x.id),['own']);
});
test('save helper rejects another user Snap before network/cache mutation',async()=>{
  const h=harness();await assert.rejects(()=>h.a.savePhotoToAlbum('album','https://other',[],undefined,undefined,undefined,'other'));
  assert.equal(h.api.calls.length,0);assert.deepEqual(h.a.getPhotos(),[]);
});
test('own Snap is saved only after server confirmation',async()=>{
  const h=harness();await h.a.savePhotoToAlbum('album','https://own',[],undefined,undefined,undefined,'own');
  assert.equal(h.api.calls[0][1].momentId,'own');assert.equal(h.a.getPhotos()[0].id,'image');
});
test('API rejection does not become a successful local-only save',async()=>{
  const h=harness();h.api.post=async()=>{throw new Error('forbidden')};
  await assert.rejects(()=>h.a.savePhotoToAlbum('album','https://own',[],undefined,undefined,undefined,'own'));
  assert.deepEqual(h.a.getPhotos(),[]);
});
test('API rejection does not fabricate a local album',async()=>{
  const h=harness();const before=h.a.getAlbums();h.api.post=async()=>{throw new Error('offline')};
  await assert.rejects(()=>h.a.createAlbum('new','x'));assert.deepEqual(h.a.getAlbums(),before);
});
test('cache is isolated and shared legacy photos are not adopted by next account',async()=>{
  const h=harness();h.store.set('visulingo_user_photos',JSON.stringify([{id:'legacy'}]));
  await h.a.savePhotoToAlbum('album','https://own',[],undefined,undefined,undefined,'own');
  h.setUser('other');assert.deepEqual(h.a.getPhotos(),[]);assert.deepEqual(h.a.getAlbums(),[]);
});
test('switching accounts during save cannot write another account cache',async()=>{
  const h=harness();h.api.post=async()=>{h.setUser('other');return {data:{imageId:'image'}}};
  await assert.rejects(()=>h.a.savePhotoToAlbum('album','https://own',[],undefined,undefined,undefined,'own'));
  assert(!h.store.has('visulingo_user_photos:other'));assert(!h.store.has('visulingo_user_photos:me'));
});
test('reload restores album photos from API instead of legacy shared photos',async()=>{
  const h=harness();
  h.api.get=async url=>url==='/collections'?{data:{data:[{id:'album',name:'Mine'}]}}:
    {data:{collection:{images:[{id:'image',storagePath:'https://own',detectedObjects:[],addedAt:'2026-12-17'}]}}};
  await h.a.syncCollectionsFromApi();
  assert.equal(h.a.getPhotos('album')[0].id,'image');assert.equal(h.a.getPhotos('album')[0].imageUrl,'https://own');
});
test('URL alone is insufficient to authorize a local photo save',async()=>{
  const h=harness();await assert.rejects(()=>h.a.savePhotoToAlbum('album','https://other',[]));
  assert.equal(h.api.calls.length,0);assert.deepEqual(h.a.getPhotos(),[]);
});
