import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createThought, patchThought, commitIdentity, validateEvidence, validateFlightOption } from '../../src/domain/coey/conversation.ts';
import { coeyCapabilities } from '../../server/lib/coey/capabilities.ts';

test('manual draft edits survive stale assistant patches; explicit correction can replace a field', () => {
 const draft=createThought({id:'draft-1',userId:'me',context:'work',title:'Mumbai trip',description:'Confirm venue'});
 const edited=patchThought(draft,{baseRevision:0,source:'user',changes:{title:'My chosen title'}}).draft;
 const stale=patchThought(edited,{baseRevision:0,source:'assistant',changes:{title:'New title'}});
 assert.deepEqual(stale.conflicts,['revision']); assert.equal(stale.draft.title,'My chosen title');
 const conflict=patchThought(edited,{baseRevision:1,source:'assistant',changes:{title:'New title',description:'Travel tomorrow'}});
 assert.deepEqual(conflict.conflicts,['title']); assert.equal(conflict.draft.title,'My chosen title');
 assert.equal(conflict.draft.description,'Travel tomorrow');
 assert.equal(patchThought(edited,{baseRevision:1,source:'user',changes:{title:'Bengaluru'}}).draft.title,'Bengaluru');
});
test('idempotency identity is stable per draft revision, isolated by user, and changes after editing',()=>{
 const a=createThought({id:'d',userId:'a',context:'work',title:'Book flight',description:''});
 assert.equal(commitIdentity(a),commitIdentity({...a}));
 assert.notEqual(commitIdentity(a),commitIdentity({...a,userId:'b'}));
 assert.notEqual(commitIdentity(a),commitIdentity(patchThought(a,{baseRevision:0,source:'user',changes:{description:'New'}}).draft));
});
test('evidence cannot invent a source, private URL or verified availability',()=>{
 assert.equal(validateEvidence({id:'e',kind:'web_page',url:'http://127.0.0.1/admin',retrievedAt:new Date().toISOString()}),false);
 assert.equal(validateEvidence({id:'e',kind:'generated',url:'https://example.com/a',retrievedAt:new Date().toISOString(),availability:'verified_snapshot'}),false);
 assert.equal(validateEvidence({id:'e',kind:'web_page',url:'https://example.com/source',retrievedAt:new Date().toISOString(),availability:'unknown'}),true);
});
test('flight quotes require actual matching evidence, known currency/basis, sane times and amount',()=>{
 const evidence={id:'e',kind:'provider_quote',url:'https://airline.example/flight',retrievedAt:'2026-10-16T10:00:00Z',expiresAt:'2026-10-16T10:10:00Z',availability:'verified_snapshot'};
 const option={id:'f',evidenceId:'e',airline:'Airline',departureAt:'2026-10-17T10:00:00Z',arrivalAt:'2026-10-17T11:00:00Z',amountMinor:450000,currency:'INR',priceBasis:'1 adult economy',bookingUrl:evidence.url};
 assert.equal(validateFlightOption(option,[evidence],Date.parse('2026-10-16T10:01:00Z')),true);
 assert.equal(validateFlightOption({...option,evidenceId:'invented'},[evidence],Date.parse('2026-10-16T10:01:00Z')),false);
 assert.equal(validateFlightOption(option,[evidence],Date.parse('2026-10-16T11:00:00Z')),false);
 assert.equal(validateFlightOption({...option,amountMinor:-1},[evidence],Date.parse('2026-10-16T10:01:00Z')),false);
});
test('unintegrated providers cannot become enabled just because a key is present',()=>{
 const caps=coeyCapabilities({SARVAM_API_KEY:'configured',FLIGHT_API_KEY:'configured'});
 assert.equal(caps.flightQuotes.enabled,false); assert.equal(caps.webSearch.enabled,false);
 assert.equal(caps.imageGenerate.enabled,false); assert.equal(caps.imageUnderstand.enabled,false);
 assert.equal(caps.discussion.enabled,true);
});
