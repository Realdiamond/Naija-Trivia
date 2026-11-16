// Studio admin scripts.

          document.addEventListener('click',e=>{const b=e.target.closest('[data-copy]');if(b){navigator.clipboard.writeText(b.dataset.copy).then(()=>{b.textContent='Copied';setTimeout(()=>b.textContent='Copy',1500)})}});
          document.querySelectorAll('form[data-confirm]').forEach(f=>f.addEventListener('submit',e=>{if(!confirm(f.dataset.confirm))e.preventDefault()}));
          document.querySelectorAll('[data-check-all]').forEach(c=>c.addEventListener('change',()=>document.querySelectorAll('input[name=ids]').forEach(x=>x.checked=c.checked)));
// booking shortcut form
(()=>{const pick=document.getElementById('target-pick');if(!pick)return;
        const url=document.getElementById('target-url');
        const sync=()=>{url.hidden=pick.value!=='';if(pick.value)url.value=pick.value;};
        pick.addEventListener('change',()=>{sync();if(!pick.value){url.value='';url.focus();}});sync();
        document.querySelectorAll('[data-preview]').forEach(i=>i.addEventListener('input',()=>{const o=document.querySelector('[data-out="'+i.dataset.preview+'"]');o.textContent=i.value||(i.dataset.preview==='heading'?'Your text here':i.dataset.preview==='button'?'Book now':'');}));
        const h=document.querySelector('[name=heading]'),s=document.querySelector('[name=slug]');
        if(!s.value)h.addEventListener('input',()=>{if(!s.dataset.touched)s.value=h.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)});
        s.addEventListener('input',()=>s.dataset.touched=1);})();
// confirm before money-moving buttons
document.querySelectorAll('[data-confirm-click]').forEach((b) => b.addEventListener('click', (e) => { if (!confirm(b.dataset.confirmClick)) e.preventDefault(); }));
