// READ ONLY: downloads the booking data with GET requests and saves it in this private scratch folder.
const {open}=require('./api.cjs');const fs=require('fs');
const T=new Date().toISOString().slice(0,10);const FROM=new Date(Date.now()-50*86400000).toISOString().slice(0,10);
(async()=>{const a=await open();const out={};
const pages=async(call,key,limit=100)=>{const all=[];let total=null;for(let p=1;p<=60;p++){const r=await a.get(`${call}&page=${p}&limit=${limit}`);if(r.status!==200||!r.data){console.log('  stop',call,p,r.status,r.message);break}
  const rows=r.data[key]||[];total=r.data.filteredCount??r.data.totalCount??r.data.count??total;all.push(...rows);if(!rows.length||(total!=null&&all.length>=total)||rows.length<Math.min(limit,10))break}return {rows:all,total}};
let r=await pages(`/bookings/appointments&dates=${FROM},2028-12-31`,'appointments');out.appointments=r.rows;console.log('appointments',r.rows.length,'of',r.total);
r=await pages(`/bookings/events&dates=${T},2027-12-31`,'bookings');out.eventBookings=r.rows;console.log('event bookings',r.rows.length,'of',r.total);
r=await pages(`/bookings/packages`,'packageBookings');out.packageBookings=r.rows;console.log('package purchases',r.rows.length,'of',r.total);
r=await pages(`/users/customers`,'users');out.customers=r.rows;console.log('customers',r.rows.length,'of',r.total);
r=await pages(`/coupons`,'coupons');out.coupons=r.rows;console.log('coupons',r.rows.length,'of',r.total);
r=await pages(`/events&dates=${T}`,'events');out.events=r.rows;console.log('upcoming events',r.rows.length,'of',r.total);
const e=await a.get('/entities&types=services,packages,employees,categories');out.entities=e.data;console.log('services',(e.data.categories||[]).reduce((n,c)=>n+(c.serviceList||[]).length,0),'packages',(e.data.packages||[]).length);
fs.writeFileSync(__dirname+'/amelia.json',JSON.stringify(out));
// summaries without personal details
const byStatus=(rows,f)=>rows.reduce((m,x)=>{const k=f(x);m[k]=(m[k]||0)+1;return m},{});
console.log('appointment statuses',byStatus(out.appointments,x=>x.status));
console.log('appointments from today',out.appointments.filter(x=>x.bookingStartDateTime>=T).length);
console.log('first/last appointment',out.appointments.map(x=>x.bookingStartDateTime).sort()[0],out.appointments.map(x=>x.bookingStartDateTime).sort().pop());
console.log('package purchase statuses',byStatus(out.packageBookings,x=>x.status));
console.log('coupon statuses',byStatus(out.coupons,x=>x.status));
await a.close()})();
