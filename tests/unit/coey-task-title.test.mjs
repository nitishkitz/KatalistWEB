import {test} from 'node:test';import assert from 'node:assert/strict';
import {titleFor} from '../../src/domain/coey/task-title.ts';
const draft=(text,action,over={})=>({textRaw:text,action,participants:[],actionTime:null,eventTime:null,pacePhrase:null,recurrence:null,captureScope:'single',...over});
test('movie identity and sequel number survive an over-shortened action, deadline stays separate',()=>{
 const d=draft('book jailer2 movie tickets by 630 today','book movie tickets',{actionTime:{phrase:'by 630 today'}});
 assert.equal(titleFor(d),'Book jailer2 movie tickets');
 assert.equal(titleFor({...d,action:'Book jailer movie tickets'}),'Book jailer2 movie tickets');
 assert.equal(titleFor(draft('book Jailer 2 movie tickets by 6:30 today','book movie tickets',{actionTime:{phrase:'by 6:30 today'}})),'Book Jailer 2 movie tickets');
});
test('routes, quantities and product context survive; legitimate resolved fields can be removed',()=>{
 assert.equal(titleFor(draft('collect lowest priced flight options from hyd to dubai','collect flight options')),'Collect lowest priced flight options from hyd to dubai');
 assert.equal(titleFor(draft('order 40 bags of fertilizer','order fertilizer')),'Order 40 bags of fertilizer');
 assert.equal(titleFor(draft('Ravi send invoice tomorrow','send invoice',{participants:[{role:'doer',status:'resolved',mention:'Ravi'}],actionTime:{phrase:'tomorrow'}})),'Send invoice');
});
test('split captures do not merge separate tasks; ungrounded actions still fall back',()=>{
 assert.equal(titleFor(draft('buy milk and call Ravi','buy milk',{captureScope:'split'})),'Buy milk');
 assert.equal(titleFor(draft('read the proposal','Book a flight')),'Read the proposal');
});

test('time removal cannot eat a sequel digit inside a name and handles punctuation literally',()=>{
 assert.equal(titleFor(draft('book jailer2 movie tickets','book movie tickets',{actionTime:{phrase:'2'}})),'Book jailer2 movie tickets');
 assert.equal(titleFor(draft('book jailer2 movie tickets by 6:30 (today)','book movie tickets',{actionTime:{phrase:'by 6:30 (today)'}})),'Book jailer2 movie tickets');
});
