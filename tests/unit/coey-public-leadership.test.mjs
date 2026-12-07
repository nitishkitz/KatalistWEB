import {test} from 'node:test';import assert from 'node:assert/strict';
import {isCurrentLeadershipQuestion,emperorNameFromOfficialHtml,verifiedLeadershipAnswer} from '../../server/lib/coey/public-leadership.ts';
test('current-office questions require a source and Japan never becomes a fictional presidency',async()=>{
 assert.equal(isCurrentLeadershipQuestion('Who is the president of Japan? Show a photo if available.'),true);
 assert.equal(isCurrentLeadershipQuestion('What is photosynthesis?'),false);
 const urls=[];const fetchImpl=async(input)=>{const url=new URL(input);urls.push(url.hostname);
 if(url.hostname==='www.kunaicho.go.jp')return new Response('<h2>His Majesty the Emperor Naruhito (The 126th Emperor)</h2>');
 if(url.hostname==='en.wikipedia.org')return new Response(JSON.stringify({query:{pages:[{title:'Naruhito',pageimage:'Naruhito.jpg'}]}}));
 return new Response(JSON.stringify({query:{pages:[{pageid:1,title:'File:Naruhito.jpg',imageinfo:[{mime:'image/jpeg',thumburl:'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ab/Naruhito.jpg/480px-Naruhito.jpg',descriptionurl:'https://commons.wikimedia.org/wiki/File:Naruhito.jpg',extmetadata:{Artist:{value:'Photographer'},LicenseShortName:{value:'CC BY 4.0'},LicenseUrl:{value:'https://creativecommons.org/licenses/by/4.0/'}}}]}]}}));};
 const r=await verifiedLeadershipAnswer('Who is the president of Japan?',new AbortController().signal,fetchImpl);
 assert.match(r.text,/Japan has no president/);assert.match(r.text,/\*\*Naruhito\*\*/);assert.equal(r.images.length,1);assert.deepEqual(urls,['www.kunaicho.go.jp','commons.wikimedia.org','en.wikipedia.org','commons.wikimedia.org']);
});
test('a changed official page or unavailable portrait never yields an invented person/image',async()=>{
 assert.equal(emperorNameFromOfficialHtml('<p>Naruhito</p>'),null);
 await assert.rejects(verifiedLeadershipAnswer('Who is the president of Japan?',new AbortController().signal,async()=>new Response('<h1>Unavailable</h1>')));
 const r=await verifiedLeadershipAnswer('Who is the emperor of Japan?',new AbortController().signal,async(input)=>new URL(input).hostname==='www.kunaicho.go.jp'?new Response('<h2>His Majesty the Emperor Naruhito (The 126th Emperor)</h2>'):new Response('Unavailable',{status:503}));
 assert.match(r.text,/Naruhito/);assert.deepEqual(r.images,[]);
 const unsupported=await verifiedLeadershipAnswer('Who is the president of Exampleland?',new AbortController().signal,async()=>{throw new Error('No unconfigured external lookup');});assert.match(unsupported.text,/can’t verify/);
});

test('work questions that mention an office are not treated as leadership lookups (review 7 Dec, finding 3)',()=>{
 for(const q of ['who is handling the CEO deck?','current status of the CEO visit prep','Who is presenting to the president tomorrow?','who\'s on the CEO review list'])assert.equal(isCurrentLeadershipQuestion(q),false,q);
 for(const q of ['Who is the president of Japan?','who\'s the current prime minister of India','Who is the CEO of Infosys?','current emperor of Japan'])assert.equal(isCurrentLeadershipQuestion(q),true,q);
});
