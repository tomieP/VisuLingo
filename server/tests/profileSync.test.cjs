const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
function load(db={}){
 const code=ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../src/services/profileService.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 const m={exports:{}};new Function('require','module','exports',code)(id=>{if(id==='../config/database')return db;throw new Error(id)},m,m.exports);return m.exports;
}
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9XkAAAAASUVORK5CYII=';
for(const [name,patch] of [
 ['role escalation',{role:'admin'}],['email mutation',{email:'other@test.invalid'}],['user ID injection',{userId:'other'}],
 ['blank display name',{displayName:'   '}],['long bio',{bio:'x'.repeat(501)}],['invalid username',{username:'a b'}],
 ['HTTP avatar',{avatarUrl:'http://example.test/a.png'}],['script URL',{avatarUrl:'javascript:alert(1)'}],
 ['SVG data URL',{avatarUrl:'data:image/svg+xml;base64,PHN2Zz4='}],['fake PNG bytes',{avatarUrl:'data:image/png;base64,SGVsbG8='}],
 ['bad goal',{dailyGoal:999}],['bad accent',{voiceAccent:'xx'}],['empty patch',{}],
])test('reject '+name,()=>assert.throws(()=>load().validateProfilePatch(patch),e=>e.code==='VALIDATION_ERROR'));
test('accepts valid avatar, normalizes username and permits clearing bio/avatar',()=>{
 const s=load();assert.equal(s.validateProfilePatch({avatarUrl:png}).avatar_url,png);
 assert.equal(s.validateProfilePatch({username:' @Phu.Test '}).username,'phu.test');
 assert.equal(s.validateProfilePatch({bio:''}).bio,'');assert.equal(s.validateProfilePatch({avatarUrl:null}).avatar_url,null);
});
test('profile update uses authenticated ID, partial fields and increments version',async()=>{
 let call;
 const s=load({queryOne:async(sql,params)=>{call={sql,params};return {id:'owner',email:'owner@test.invalid',display_name:'Name',role:'user',status:'active',created_at:new Date(),bio:'',profile_version:2}}});
 const result=await s.updateProfile('owner',{bio:''});
 assert.equal(call.params[0],'owner');assert.match(call.sql,/WHERE id = \$1 AND status = 'active'/);
 assert.match(call.sql,/profile_version = profile_version \+ 1/);assert(!call.sql.includes('SET display_name'));
 assert.equal(result.profileVersion,2);assert.equal(result.bio,'');assert(!('password_hash' in result));
});
test('duplicate username gives a useful conflict without fallback success',async()=>{
 const s=load({queryOne:async()=>{throw Object.assign(new Error('duplicate'),{code:'23505'})}});
 await assert.rejects(()=>s.updateProfile('owner',{username:'taken'}),e=>e.code==='USERNAME_EXISTS'&&e.statusCode===409);
});
test('public profile response excludes email, password and preferences',async()=>{
 const id='00000000-0000-4000-8000-000000000001';
 const s=load({query:async()=>[{id,email:'secret@test.invalid',password_hash:'secret',display_name:'Name',avatar_url:png,bio:'hi',username:'name',daily_goal:20}]});
 const [profile]=await s.getPublicProfiles([id]);assert.equal(profile.avatarUrl,png);
 assert(!('email' in profile));assert(!('password_hash' in profile));assert(!('dailyGoal' in profile));
});
