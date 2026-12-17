const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const U = '00000000-0000-4000-8000-000000000001';
const V = '00000000-0000-4000-8000-000000000002';
const C = '00000000-0000-4000-8000-000000000003';
const I = '00000000-0000-4000-8000-000000000004';
const M = '00000000-0000-4000-8000-000000000005';
const A = '00000000-0000-4000-8000-000000000006';

function harness(options = {}) {
  const state = { links: [], imageOwner: options.imageOwner ?? U, ...options };
  const calls = [];
  let released = false;
  const rows = async (sql, params = []) => {
    calls.push({ sql, params });
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql)) return [];
    if (/SELECT \* FROM collections/.test(sql)) return [{ id:C, user_id:U, name:'Mine' }];
    if (/SELECT id FROM collections WHERE id/.test(sql)) return state.foreignAlbum ? [] : [{id:C}];
    if (/SELECT COUNT\(\*\).*FROM collections/.test(sql)) return [{count:'0'}];
    if (/SELECT id FROM collections WHERE user_id/.test(sql)) return [];
    if (/FROM analysis_sessions/.test(sql)) {
      return state.foreignAnalysis && /user_id = \$2/.test(sql) ? [] : [{image_id:I,started_at:new Date(Date.now()-(state.expired?31:0)*60000)}];
    }
    if (/FROM moments/.test(sql)) return state.foreignMoment && /user_id = \$2/.test(sql) ? [] : [{id:M,image_url:state.imageUrl || 'https://example.test/own.jpg'}];
    if (/FROM images WHERE user_id/.test(sql)) return state.createImage ? [] : [{id:I}];
    if (/INSERT INTO images/.test(sql)) return [{id:I}];
    if (/SELECT id FROM images WHERE id/.test(sql)) return /user_id = \$2/.test(sql) && state.imageOwner !== params[1] ? [] : [{id:I}];
    if (/SELECT id FROM collection_images/.test(sql)) return state.duplicate ? [{id:'existing'}] : [];
    if (/SELECT COUNT\(\*\).*FROM collection_images/.test(sql)) return [{count: state.full ? 50 : 0}];
    if (/INSERT INTO collection_images/.test(sql)) { state.links.push(params); return []; }
    if (/UPDATE collections/.test(sql)) return [];
    throw new Error('Unexpected SQL: '+sql);
  };
  const client={query:async (...args)=>({rows:await rows(...args)}),release:()=>{released=true;}};
  const db={__esModule:true, default:{connect:async()=>client}, query:rows,queryOne:async(...args)=>(await rows(...args))[0]??null};
  const filename=path.resolve(__dirname,'../src/services/collectionService.ts');
  const code=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
  const module={exports:{}};
  new Function('require','module','exports',code)((id)=>{
    if(id==='../config/database')return db;
    if(id==='../adapters/CloudinaryAdapter')return {cloudinaryAdapter:{}};
    if(id==='../utils/logger')return {__esModule:true,default:{warn(){},error(){}}};
    return require(id);
  },module,module.exports);
  return {service:module.exports,state,calls,released:()=>released};
}

test('own image can be linked using one transaction connection',async()=>{
  const h=harness();const result=await h.service.addImageToCollection(U,C,undefined,I);
  assert.equal(result.imageId,I);assert.equal(h.state.links.length,1);assert(h.released());
  assert(h.calls.some(c=>c.sql==='COMMIT'));
});
for (const [name,opts,args,code] of [
  ['another user image',{imageOwner:V},[undefined,I],'IMAGE_NOT_FOUND'],
  ['unowned image',{imageOwner:null},[undefined,I],'IMAGE_NOT_FOUND'],
  ['another user album',{foreignAlbum:true},[undefined,I],'COLLECTION_NOT_FOUND'],
  ['another user analysis session',{foreignAnalysis:true},[A],'ANALYSIS_NOT_FOUND'],
  ['expired own analysis session',{expired:true},[A],'ANALYSIS_EXPIRED'],
  ['another user Snap',{foreignMoment:true},[undefined,undefined,M],'MOMENT_NOT_FOUND'],
  ['duplicate link',{duplicate:true},[undefined,I],'IMAGE_ALREADY_IN_COLLECTION'],
  ['full album',{full:true},[undefined,I],'COLLECTION_IMAGE_LIMIT_EXCEEDED'],
]) test('rejects '+name,async()=>{
  const h=harness(opts);
  await assert.rejects(()=>h.service.addImageToCollection(U,C,...args),e=>e.code===code);
  assert.equal(h.state.links.length,0);assert(h.released());assert(h.calls.some(c=>c.sql==='ROLLBACK'));
});
test('own Snap URL is resolved by server and recorded as an owned image',async()=>{
  const h=harness({createImage:true});await h.service.addImageToCollection(U,C,undefined,undefined,M);
  const insert=h.calls.find(c=>/INSERT INTO images/.test(c.sql));
  assert.equal(insert.params[0],U);assert.equal(insert.params[2],'https://example.test/own.jpg');
  assert.equal(h.state.links.length,1);
});
test('own data URL is kept intact when converting a Snap to album image',async()=>{
  const imageUrl='data:image/png;base64,'+Buffer.alloc(1000).toString('base64');
  const h=harness({createImage:true,imageUrl});await h.service.addImageToCollection(U,C,undefined,undefined,M);
  const insert=h.calls.find(c=>/INSERT INTO images/.test(c.sql));
  assert.equal(insert.params[2],imageUrl);assert.equal(insert.params[3],'image/png');assert.equal(insert.params[4],1000);
});
test('create rejects another user cover image',async()=>{
  const h=harness({imageOwner:V});await assert.rejects(()=>h.service.createCollection(U,{name:'Mine',coverImageId:I}),e=>e.code==='IMAGE_NOT_FOUND');
  assert(!h.calls.some(c=>/INSERT INTO collections/.test(c.sql)));
});
test('update rejects another user cover image',async()=>{
  const h=harness({imageOwner:V});await assert.rejects(()=>h.service.updateCollection(U,C,{coverImageId:I}),e=>e.code==='IMAGE_NOT_FOUND');
  assert(!h.calls.some(c=>/UPDATE collections/.test(c.sql)));
});
