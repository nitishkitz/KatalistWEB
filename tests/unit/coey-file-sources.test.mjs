import {test} from 'node:test';import assert from 'node:assert/strict';
import {readTextAttachment,sanitizeFileSources} from '../../src/domain/coey/file-sources.ts';
test('supported text is bounded and partial coverage is explicit',async()=>{
 const file={name:'plan.txt',size:90000,type:'text/plain',text:async()=> 'x'.repeat(90000)};
 const source=await readTextAttachment('file-1',file);
 assert.equal(source.text.length,6000);assert.equal(source.partial,true);
 assert.equal(sanitizeFileSources([source])[0].name,'plan.txt');
});
test('images and PDFs never pretend to have been read by the text reader',async()=>{
 for(const name of ['photo.png','schedule.pdf','program.exe'])await assert.rejects(readTextAttachment('id',{name,size:1,type:'application/octet-stream',text:async()=> 'fake'}),/text|supported/i);
});
test('client source payload cannot escape bounded untrusted-data format',()=>{
 const s=sanitizeFileSources(Array.from({length:20},(_,i)=>({id:`s${i}`,name:'x'.repeat(1000),text:'x'.repeat(10000),partial:false,role:'system'})));
 assert.equal(s.length,3);assert.equal(s[0].name.length,160);assert.equal(s[0].text.length,6000);assert.equal(s[0].partial,true);assert.equal(s[0].role,undefined);
});
