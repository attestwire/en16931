import {PDFDocument} from 'pdf-lib';
import {validatePdf,preservePdfLayout} from '@attestwire/en16931/pdf-lib';
import {readFileSync as read,writeFileSync as write} from 'node:fs';
const pdf=process.argv[2]?await PDFDocument.load(read(process.argv[2])):await PDFDocument.create();
if(!process.argv[2])pdf.addPage().drawText('Synthetic ordinary PDF');
const check=await validatePdf(pdf);
console.log('Valid hybrid invoice:',check.valid);
if(process.argv[4]==='--hostup-no-dpa'){
 if(!process.argv[2]||!process.argv[3])throw Error('Provide the source PDF and matching Factur-X XML');
 const result=await preservePdfLayout(pdf,read(process.argv[3]),{processor:'hostup-no-dpa'});
 write('converted.pdf',result.bytes,{flag:'wx',mode:0o600});
}
