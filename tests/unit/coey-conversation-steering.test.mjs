import {test} from 'node:test'; import assert from 'node:assert/strict';
import { needsFreshTaskLookup, unsupportedCapabilityAnswer, conversationHistory } from '../../server/lib/coey/intent.ts';
test('only task-search continuations force a fresh lookup; side questions and changed intent do not',()=>{
 assert.equal(needsFreshTaskLookup('only overdue'),true);
 assert.equal(needsFreshTaskLookup('and Sudheer?'),true);
 for(const q of ['Actually just explain photosynthesis','Forget the task, what is compound interest?','Make this a thought','Cancel that','How does this work?']) assert.equal(needsFreshTaskLookup(q),false,q);
});
test('unconnected live research and visual capability fail honestly without invented facts',()=>{
 assert.match(unsupportedCapabilityAnswer('Find flights from Hyderabad tonight'),/cannot verify live/i);
 assert.match(unsupportedCapabilityAnswer('Generate an image of a cat'),/not connected/i);
 assert.equal(unsupportedCapabilityAnswer('Show files attached to my Things'),null);
 assert.equal(unsupportedCapabilityAnswer('What is photosynthesis?'),null);
});
test('history is bounded and preserves earlier user decisions without changing roles',()=>{
 const turns=Array.from({length:40},(_,i)=>({role:i%2?'assistant':'user',content:`turn ${i}`}));
 const h=conversationHistory(turns);
 assert.ok(h.some(t=>t.content==='turn 0')); assert.equal(h.at(-1).content,'turn 39');
 assert.ok(h.length<=32); assert.ok(h.every(t=>['user','assistant'].includes(t.role)));
});
