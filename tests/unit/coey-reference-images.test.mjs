import {test} from 'node:test';import assert from 'node:assert/strict';
import {parseReferenceImages,findReferenceImages} from '../../server/lib/coey/reference-images.ts';
const page={pageid:1,title:'File:Plant.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Plant.jpg/640px-Plant.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Plant.jpg',extmetadata:{Artist:{value:'<b>Photographer</b>'},LicenseShortName:{value:'CC BY 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/4.0/'}}}]};
test('reference images come from source metadata with attribution, never model URLs',()=>{
 const [image]=parseReferenceImages({query:{pages:[page]}});assert.equal(image.artist,'Photographer');assert.equal(image.id,'commons:1');assert.equal(image.license,'CC BY 4.0');
 for(const override of [{thumburl:'https://evil.test/fake.jpg'},{descriptionurl:'https://commons.wikimedia.org.evil.test/wiki/File:Plant.jpg'},{mime:'text/html'},{extmetadata:{}}]){
 assert.deepEqual(parseReferenceImages({query:{pages:[{...page,imageinfo:[{...page.imageinfo[0],...override}]}]}}),[]);}
});
test('image lookup calls one fixed public provider and fails closed on provider error',async()=>{
 let url;const images=await findReferenceImages('plant',new AbortController().signal,async(u)=>{url=u;return new Response(JSON.stringify({query:{pages:[page]}}));});
 assert.equal(url.hostname,'commons.wikimedia.org');assert.equal(url.searchParams.get('gsrsearch'),'plant');assert.equal(images.length,1);
 await assert.rejects(findReferenceImages('plant',new AbortController().signal,async()=>new Response('unavailable',{status:503})));
 await assert.rejects(findReferenceImages('x'.repeat(161),new AbortController().signal));
});
