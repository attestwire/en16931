// Run explicitly with synthetic XML only. Never read a project directory.
import {readFile} from 'node:fs/promises';
import {validate} from '@attestwire/en16931';
import {validate as managed} from '@attestwire/en16931/hosted';

const [flag,...files]=process.argv.slice(2);
if(flag!=='--send-synthetic' || !files.length || files.length>20 ||
   !files.every(f=>/\.xml$/i.test(f)) || !process.env.ATTESTWIRE_API_KEY?.trim()) {
  console.error('Set ATTESTWIRE_API_KEY and use --send-synthetic with 1 to 20 fictional XML files. Each completed check uses one document.');
  process.exitCode=2;
} else {
  const snapshot=r=>[r.valid,...['errors','warnings','information'].map(k=>r[k].map(x=>x.rule).sort())];
  for(const [i,file] of files.entries()){
    try {
      const bytes=await readFile(file);
      const before=snapshot(validate(bytes));
      const after=snapshot(await managed(bytes,{guidedSample:true,integration:'compare'}));
      if(JSON.stringify(before)!==JSON.stringify(after)){
        console.log(JSON.stringify({position:i+1,local:before,managed:after}));
        process.exitCode=1;
      }
    } catch {
      console.error('Check '+(i+1)+' did not finish. Check the input, key and allowance before retrying. A completed request may have used one document.');
      process.exitCode=2;
      break;
    }
  }
  if(!process.exitCode) console.log('The verdicts and rule IDs agree for all '+files.length+' examples.');
}
