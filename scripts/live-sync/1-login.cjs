// Read-only session on the live site: the only form ever submitted is the login form.
const {chromium}=require('playwright');const fs=require('fs');
(async()=>{const [user,pass]=fs.readFileSync(__dirname+'/.cred','utf8').split('\n');
const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1366,height:900}});const p=await ctx.newPage();
await p.goto('https://potterybytolu.com/wp-login.php',{waitUntil:'domcontentloaded'});
await p.fill('#user_login',user);await p.fill('#user_pass',pass);
await Promise.all([p.waitForNavigation({waitUntil:'domcontentloaded',timeout:60000}),p.click('#wp-submit')]);
const url=p.url();const logged=await p.locator('#wpadminbar').count();
const err=await p.locator('#login_error').count()?(await p.locator('#login_error').innerText()).slice(0,200):'';
console.log('after login url:',url.replace(/\?.*/,''),'| admin bar:',logged,'| error:',err);
if(logged){const who=await p.locator('#wp-admin-bar-my-account .display-name').first().innerText().catch(()=>'?');console.log('logged in as:',who);
  const menu=await p.locator('#adminmenu > li > a .wp-menu-name').allInnerTexts();console.log('admin menu:',menu.map(x=>x.replace(/\s+\d+.*$/,'').trim()).filter(Boolean).join(' | '));
  await ctx.storageState({path:__dirname+'/state.json'});}
await b.close()})();
