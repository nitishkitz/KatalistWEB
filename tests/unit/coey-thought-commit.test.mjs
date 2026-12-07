import {test} from 'node:test'; import assert from 'node:assert/strict';
import {createThought,patchThought} from '../../src/domain/coey/conversation.ts';
import {submitThought} from '../../src/domain/coey/thought-commit.ts';
test('Toss freezes the reviewed values, keeps assignee distinct, and does not mistake detail failure for failed creation',async()=>{
 let input,key;
 const d=patchThought(createThought({id:'d',userId:'me',context:'work',title:'Book travel',description:'Budget under 6000'}),{baseRevision:0,source:'user',changes:{assigneeProfileId:'sudheer'}}).draft;
 const result=await submitThought(d,{commit:async(k,item)=>{key=k;input=item;return 'thing-1'},saveDescription:async()=>{throw Error('offline')},attach:async()=>[],isCurrent:()=>true});
 assert.equal(result.thingId,'thing-1'); assert.deepEqual(result.warnings,['Description could not be confirmed.']);
 assert.equal(input.holder_profile_id,'sudheer'); assert.equal(input.mode,'work'); assert.equal(key,'thought:me:d:1');
});
test('unknown commit result throws without pretending it succeeded, and retry uses the identical key',async()=>{
 const d=createThought({id:'d',userId:'me',context:'home',title:'Travel',description:''});let keys=[];
 const deps={commit:async(k)=>{keys.push(k);throw Error('network')},saveDescription:async()=>{},attach:async()=>[],isCurrent:()=>true};
 await assert.rejects(submitThought(d,deps)); await assert.rejects(submitThought(d,deps)); assert.equal(keys[0],keys[1]);
});
test('invalid input and retired identity never send a commit',async()=>{
 let calls=0; const deps={commit:async()=>{calls++;return 'id'},saveDescription:async()=>{},attach:async()=>[],isCurrent:()=>false};
 await assert.rejects(submitThought(createThought({id:'d',userId:'me',context:'home',title:'Travel',description:''}),deps)); assert.equal(calls,0);
});
