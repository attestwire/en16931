import {checkStripeReadiness} from '@attestwire/en16931/stripe-readiness';
import {pathToFileURL} from 'node:url';

export async function recentInvoices(key,limit=10,send=fetch){
  if(!/^rk_(test|live)_[A-Za-z0-9]+$/.test(key??'')) throw Error('Use a restricted Stripe key with invoice read access in STRIPE_RESTRICTED_KEY.');
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('Choose between 1 and 100 invoices.');
  const response=await send('https://api.stripe.com/v1/invoices?limit='+limit,{
    method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(15000)
  });
  if(!response.ok)throw Error('Stripe returned HTTP '+response.status+'. Check invoice read access or try again later.');
  const list=await response.json();
  if(!Array.isArray(list?.data)||list.data.length>limit)throw Error('Stripe did not return the expected invoice list.');
  return list.data.map(checkStripeReadiness);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    if(args.length>2 || args.length&&args[0]!=='--stripe')throw Error('Run without arguments for the sample or use --stripe 10 for a read-only review.');
    const reports=args.length?await recentInvoices(process.env.STRIPE_RESTRICTED_KEY,Number(args[1]??10)):
      [checkStripeReadiness({id:'in_sample',status:'draft',currency:'eur',customer_name:'Example',customer_email:'billing@example.org',
        customer_address:{line1:'Example 1',city:'Bonn',postal_code:'53111',country:'DE'},lines:{data:[{amount:1200,description:'Support'}]}})];
    console.log(args.length?'Read '+reports.length+' recent invoices, newest first.':'Fictional Stripe draft. Nothing was sent.');
    reports.forEach(({issues},i)=>console.log('List position '+(i+1)+' — '+(issues.length?issues.map(x=>x.fix).join(' '):'No gaps found in these fields.')));
    console.log('This checks selected fields only. Validate the finished XML before delivery.');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
