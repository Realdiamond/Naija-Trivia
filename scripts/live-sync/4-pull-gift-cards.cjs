// READ ONLY: active gift cards list, page by page. URLs contain only page / view / paged — never an action or nonce.
const {open}=require('./api.cjs');const fs=require('fs');
const text=(s)=>s.replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&#0?36;/g,'$').replace(/&#8211;|&ndash;/g,'–').replace(/\s+/g,' ').trim();
(async()=>{const a=await open();const cards=[];let cols=null;
for(let pg=1;pg<=40;pg++){const url='https://potterybytolu.com/wp-admin/admin.php?page=pbt-gift-cards&view=active&paged='+pg;
 if(/action|nonce|trash|delete|export/i.test(url))throw new Error('unsafe url');
 const r=await a.raw(url);const h=await r.text();const body=(h.match(/<tbody[^>]*id="the-list"[^>]*>([\s\S]*?)<\/tbody>/)||h.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/)||[])[1]||'';
 const rows=[...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map(m=>m[1]);let n=0;
 for(const row of rows){const cells=[...row.matchAll(/<t[dh][^>]*class=["']([^"']*)["'][^>]*>([\s\S]*?)<\/t[dh]>/g)].map(m=>[m[1],m[2]]);if(cells.length<4)continue;
   const o={};for(const [cls,val] of cells){const k=(cls.match(/column-([\w-]+)/)||[])[1];if(!k)continue;o[k]=k==='code'||k==='gift_card'||k==='title'?text(val.replace(/<div class="row-actions[\s\S]*$/,'')):text(val)}
   const code=(row.match(/PBT-[A-Z]+-[A-Z0-9]+/)||[])[0];if(code){o._code=code;cards.push(o);n++;cols=cols||Object.keys(o)}}
 if(pg===1)console.log('columns:',cols);
 if(!n)break;}
fs.writeFileSync(__dirname+'/giftcards.json',JSON.stringify(cards));
const bal=(s)=>Number(String(s||'').replace(/[^\d.]/g,''))||0;const kB=cols.find(k=>/balance/.test(k));
console.log('active cards:',cards.length,'| with a balance > 0:',cards.filter(c=>bal(c[kB])>0).length,'| total balance $',cards.reduce((s,c)=>s+bal(c[kB]),0).toFixed(2));
console.log('prefixes:',cards.reduce((m,c)=>{const p=c._code.split('-').slice(0,2).join('-');m[p]=(m[p]||0)+1;return m},{}));
const ex=cards.find(c=>bal(c[kB])>0)||cards[0];console.log('example (masked):',JSON.stringify(Object.fromEntries(Object.entries(ex).map(([k,v])=>[k,/email|recipient/.test(k)?'…':/code/.test(k)?String(v).slice(0,10)+'…':v]))));
const z=cards.find(c=>bal(c[kB])===0);if(z)console.log('example $0 (masked):',JSON.stringify(Object.fromEntries(Object.entries(z).map(([k,v])=>[k,/email|recipient/.test(k)?'…':/code/.test(k)?String(v).slice(0,10)+'…':v]))));
await a.close()})();
