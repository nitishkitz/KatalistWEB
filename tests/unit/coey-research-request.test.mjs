import {test} from 'node:test';import assert from 'node:assert/strict';import {isResearchRequest,referenceImageQuery} from '../../src/domain/coey/research-request.ts';
test('flight and photo research opens discussion without creating a task',()=>{
 for(const q of ['check flights from hyd to benguluru','Find Hyderabad to Bengaluru flights tomorrow','Can you show me photos of Japan','compare flight tickets'])assert.equal(isResearchRequest(q),true,q);
 for(const q of ['Remind me to check flights','Assign Sudheer to check flights','Create a task to check flights','Book a flight ticket at 8','@Sudheer check flights'])assert.equal(isResearchRequest(q),false,q);
});

test('only explicit public-photo requests auto-search, private task photos do not leave the app',()=>{
 assert.equal(referenceImageQuery('Show me photos of Bengaluru'),'Bengaluru');
 assert.equal(referenceImageQuery('Show me photos of my task'),null);
 assert.equal(referenceImageQuery('What is Bengaluru?'),null);
});

test('free "show me X" text never triggers an automatic public image lookup (privacy)',()=>{
 for(const q of ['show me plant photosynthesis','show me Ramesh salary slip','show me what Ravi sent','Show me the Q3 budget'])assert.equal(referenceImageQuery(q),null,q);
 for(const q of ['show me pending tasks','show me flights from Hyderabad','show me my files','show me overdue'])assert.equal(referenceImageQuery(q),null,q);
 assert.equal(referenceImageQuery('Show me pictures of the Taj Mahal'),'the Taj Mahal');
});

test('delegated flight or photo work stays a Toss (review 7 Dec, finding 1)',()=>{
 const people=['Rohit Verma','Priya Sharma','Sudheer'];
 for(const q of [
  'Check flights for the Pune visit with @Rohit by Friday',
  'Find flight options Hyd to Dubai for Priya\'s trip',
  'check flights to Goa by tomorrow',
  'Compare flight tickets and assign to Sudheer',
  'Get photos of the venue by 5pm',
 ])assert.equal(isResearchRequest(q,people),false,q);
 // Without a known person, a possessive name alone is not a delegation cue.
 assert.equal(isResearchRequest('Find flight options Hyd to Dubai for Priya\'s trip'),true);
 // Plain research still opens a discussion.
 for(const q of ['check flights from hyd to bengaluru','compare flight tickets','Show me photos of Japan'])assert.equal(isResearchRequest(q,people),true,q);
});

test('known-person matching uses whole words only',()=>{
 assert.equal(isResearchRequest('check flights to Rome',['Ro']),true);
 assert.equal(isResearchRequest('check flights to Rome',['Rom']),true);
 assert.equal(isResearchRequest('check flights for Rohit',['Rohit Verma']),false);
});
