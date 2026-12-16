import {stripeInvoiceToInput} from '@attestwire/stripe-einvoice';
import {minimalXRechnung,generateXRechnungUBL,validate,validateInput} from '@attestwire/en16931';
import {readFileSync,writeFileSync} from 'node:fs';
// Only pass a finalized invoice obtained from your server or a verified Stripe event.
const doc=JSON.parse(readFileSync(process.argv[2]||'fixtures/stripe.json'));
if(doc.lines.has_more || !doc.status_transitions?.finalized_at)throw Error('Fetch every line of the finalized invoice first');
if(process.argv[2]&&!process.argv[3])throw Error('Provide your own seller/payment mapping file');
const opts=process.argv[3]?JSON.parse(readFileSync(process.argv[3])):{seller:minimalXRechnung.seller,payment:minimalXRechnung.payment,buyerReference:minimalXRechnung.buyerReference};
const {input,notes}=stripeInvoiceToInput(doc,opts);
const result=validateInput(input);
if(!result.valid)throw Error(result.errors.map(e=>e.rule).join(', '));
const xml=generateXRechnungUBL(input);
if(!validate(xml).valid)throw Error('XML failed validation');
console.log('Stripe XML validated. Mapping notes to review:',notes.length);
if(process.argv[4])writeFileSync(process.argv[4],xml,{flag:'wx',mode:0o600});
