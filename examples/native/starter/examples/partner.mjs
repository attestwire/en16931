import {readFileSync,writeFileSync} from 'node:fs';
import {validate} from '@attestwire/en16931';
const [brand,...files]=process.argv.slice(2);
if(!brand||!files.length)throw Error('Provide your agency name then XML or hybrid PDF files');
const rows=files.map((file,i)=>{
 const result=validate(readFileSync(file));
 return 'Document '+(i+1)+' · '+(result.valid?'Passed':'Review')+' · '+result.errors.map(e=>e.rule).join(', ');
});
writeFileSync('readiness.txt',[brand,'Local invoice readiness review',new Date().toISOString(),'Attestwire 1.23.3 · No certification of acceptance',...rows].join('\n'),{flag:'wx',mode:0o600});
