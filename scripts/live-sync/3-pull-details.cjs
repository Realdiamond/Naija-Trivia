// READ ONLY: full details of each appointment (people count, payment, package link) + public class pages.
const {open,shape}=require('./api.cjs');const fs=require('fs');const d=require('./amelia.json');
(async()=>{const a=await open();const full={};let n=0;
for(const ap of d.appointments){const r=await a.get('/appointments/'+ap.id);if(r.status===200&&r.data&&r.data.appointment){full[ap.id]=r.data.appointment;n++}else console.log('  fail',ap.id,r.status)}
console.log('appointment details',n,'of',d.appointments.length);
const one=Object.values(full)[0];console.log('detail shape:',shape(one).slice(0,700));const bk=one.bookings[0];console.log('booking keys:',Object.keys(bk).join(','));console.log('payments:',shape(bk.payments).slice(0,400));
const ev={};for(const e of d.events){const r=await a.get('/events/'+e.id);if(r.status===200&&r.data&&r.data.event)ev[e.id]=r.data.event}
console.log('event details',Object.keys(ev).length);const e0=Object.values(ev)[0];if(e0)console.log('event periods:',shape(e0.periods),'bookings:',shape(e0.bookings).slice(0,300));
fs.writeFileSync(__dirname+'/amelia_full.json',JSON.stringify({appointments:full,events:ev}));
await a.close()})();
