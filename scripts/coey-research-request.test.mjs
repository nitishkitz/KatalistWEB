import {test} from 'node:test';import assert from 'node:assert/strict';import {isResearchRequest,referenceImageQuery} from '../src/domain/coey/research-request.ts';
test('flight and photo research opens discussion without creating a task',()=>{
 for(const q of ['check flights from hyd to benguluru','Find Hyderabad to Bengaluru flights tomorrow','Can you show me photos of Japan','compare flight tickets'])assert.equal(isResearchRequest(q),true,q);
 for(const q of ['Remind me to check flights','Assign Sudheer to check flights','Create a task to check flights','Book a flight ticket at 8','@Sudheer check flights'])assert.equal(isResearchRequest(q),false,q);
});

test('only explicit public-photo requests auto-search, private task photos do not leave the app',()=>{
 assert.equal(referenceImageQuery('Show me photos of Bengaluru'),'Bengaluru');
 assert.equal(referenceImageQuery('Show me photos of my task'),null);
 assert.equal(referenceImageQuery('What is Bengaluru?'),null);
});

test('implicit public visual requests auto-load images without intercepting private/task/live-data requests',()=>{
 assert.equal(referenceImageQuery('show me plant photosynthesis'),'plant photosynthesis');
 assert.equal(isResearchRequest('show me plant photosynthesis'),true);
 for(const q of ['show me pending tasks','show me flights from Hyderabad','show me my files','show me overdue'])assert.equal(referenceImageQuery(q),null,q);
});
