// READ ONLY. This helper can only send GET ("view") requests to the live site. No browser page is opened,
// so no script on the live site can run and nothing can be clicked, saved or submitted.
const {request}=require('playwright');const fs=require('fs');
exports.open=async()=>{const ctx=await request.newContext({storageState:__dirname+'/state.json'});
 const {nonce}=JSON.parse(fs.readFileSync(__dirname+'/nonce.json','utf8'));
 const base='https://potterybytolu.com/wp-admin/admin-ajax.php?action=wpamelia_api&call=';
 const raw=async(url)=>{if(!/^https:\/\/potterybytolu\.com\//.test(url))throw new Error('wrong host');await new Promise(r=>setTimeout(r,800));return ctx.get(url,{timeout:120000,maxRedirects:0})}; // GET only
 const get=async(call)=>{const r=await raw(base+call+'&wpAmeliaNonce='+nonce);let j=null;try{j=await r.json()}catch{};return {status:r.status(),data:j&&j.data,message:j&&j.message}};
 return {get,raw,close:()=>ctx.dispose()}};
exports.shape=function shape(o,d=0){return Array.isArray(o)?`[${o.length}]`+(o.length&&d<3?' of '+shape(o[0],d+1):''):o&&typeof o==='object'?'{'+Object.keys(o).slice(0,60).map(k=>d<2?k+':'+shape(o[k],d+1):k).join(', ')+'}':typeof o};
