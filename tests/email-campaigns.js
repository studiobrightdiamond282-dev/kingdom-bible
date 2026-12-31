'use strict';
const assert=require('node:assert/strict');
const {campaignEmail,dueCelebrations,dueProductUpdate,easterSunday,productUpdateEmail}=require('../server/email-campaigns');

assert.deepEqual(easterSunday(2024),{month:3,day:31});
assert.deepEqual(easterSunday(2025),{month:4,day:20});
assert.deepEqual(easterSunday(2026),{month:4,day:5});
assert.deepEqual(easterSunday(2027),{month:3,day:28});
const preferences={celebrationOptIn:true,timeZone:'Africa/Lagos',birthdayMonth:12,birthdayDay:25};
assert.deepEqual(dueCelebrations(preferences,'2026-12-25T07:59:00.000Z'),[],'no celebration sends before 9:00 AM in the saved time zone');
assert.deepEqual(dueCelebrations(preferences,'2026-12-25T08:00:00.000Z'),[
  {kind:'birthday',category:'celebration',campaignKey:'birthday:2026'},
  {kind:'christmas',category:'celebration',campaignKey:'christmas:2026'}
],'birthday and Christmas send at 9:00 AM local time');
assert.deepEqual(dueCelebrations(preferences,'2026-12-25T08:01:00.000Z'),[
  {kind:'birthday',category:'celebration',campaignKey:'birthday:2026'},
  {kind:'christmas',category:'celebration',campaignKey:'christmas:2026'}
],'an hourly scheduler tick within the 9 AM hour does not skip a celebration');
assert.deepEqual(dueCelebrations(preferences,'2026-12-25T09:00:00.000Z'),[],'celebrations are not sent after the recipient-local 9 AM hour');
assert.equal(dueProductUpdate({productUpdatesOptIn:true,timeZone:'Africa/Lagos'},'2026-04-05T07:00:00.000Z','2026-04-05T08:00:00.000Z'),true,'a scheduled product update reaches opted-in recipients at 9:00 AM local time');
assert.equal(dueProductUpdate({productUpdatesOptIn:true,timeZone:'Asia/Kathmandu'},'2026-04-05T03:00:00.000Z','2026-04-05T03:15:00.000Z'),true,'the product-update window also follows UTC+5:45 recipient time zones');
assert.equal(dueProductUpdate({productUpdatesOptIn:true,timeZone:'Africa/Lagos'},'2026-04-05T08:00:00.000Z','2026-04-05T07:59:00.000Z'),false,'product updates never send before their scheduled instant');
assert.equal(dueProductUpdate({productUpdatesOptIn:true,timeZone:'Africa/Lagos'},'2026-04-05T07:00:00.000Z','2026-04-05T09:00:00.000Z'),false,'product updates are not sent outside the recipient-local 9 AM hour');
assert.equal(dueProductUpdate({productUpdatesOptIn:false,timeZone:'Africa/Lagos'},'2026-04-05T07:00:00.000Z','2026-04-05T08:00:00.000Z'),false,'a product update requires its separate explicit opt-in');
assert.equal(dueProductUpdate({productUpdatesOptIn:true,timeZone:'Not/A_Time_Zone'},'2026-04-05T07:00:00.000Z','2026-04-05T08:00:00.000Z'),false,'invalid time zones fail closed for product updates');
assert.deepEqual(dueCelebrations({celebrationOptIn:true,timeZone:'Asia/Kathmandu',birthdayMonth:4,birthdayDay:5},'2026-04-05T03:15:00.000Z'),[
  {kind:'birthday',category:'celebration',campaignKey:'birthday:2026'},
  {kind:'easter',category:'celebration',campaignKey:'easter:2026'}
],'five-minute scheduling preserves local 9:00 AM in a UTC+5:45 time zone');
assert.deepEqual(dueCelebrations({...preferences,celebrationOptIn:false},'2026-12-25T10:00:00.000Z'),[],'explicit opt-in is required');
assert.deepEqual(dueCelebrations({...preferences,timeZone:'Not/A_Time_Zone'},'2026-12-25T10:00:00.000Z'),[],'invalid time zones fail closed');
assert.deepEqual(dueCelebrations({celebrationOptIn:true,timeZone:'Africa/Lagos'},'2026-04-05T08:00:00.000Z'),[
  {kind:'easter',category:'celebration',campaignKey:'easter:2026'}
],'Gregorian Easter Sunday is recognized in the recipient time zone');
assert.deepEqual(dueCelebrations({celebrationOptIn:true,timeZone:'Asia/Tokyo'},'2027-01-01T00:00:00.000Z'),[
  {kind:'new-year',category:'celebration',campaignKey:'new-year:2027'}
],'New Year uses the recipient’s local calendar and 9:00 AM');
assert.deepEqual(dueCelebrations({celebrationOptIn:true,timeZone:'Africa/Lagos',birthdayMonth:2,birthdayDay:29},'2026-02-28T08:00:00.000Z'),[
  {kind:'birthday',category:'celebration',campaignKey:'birthday:2026'}
],'a February 29 birthday is observed on February 28 in non-leap years');
const birthday=campaignEmail({kind:'birthday',name:'Ada <Reader>',unsubscribeUrl:'https://example.test/unsubscribe?t=abc',logoUrl:'https://example.test/logo.png',appUrl:'https://example.test'});
assert.equal(birthday.subject,'A birthday blessing from KINGDOM BIBLE');
assert(birthday.html.includes('Ada &lt;Reader&gt;'),'recipient names are HTML-escaped');
assert(birthday.html.includes('Unsubscribe from celebration emails'));
const product=productUpdateEmail({subject:'New <feature>',message:'Read & study\nToday.',name:'Reader',unsubscribeUrl:'https://example.test/unsubscribe?t=xyz',logoUrl:'https://example.test/logo.png',appUrl:'https://example.test'});
assert(product.html.includes('New &lt;feature&gt;'));
assert(product.html.includes('Read &amp; study<br>Today.'));
assert(product.html.includes('Unsubscribe from product and feature emails'));
console.log('✓ Easter, local 9 AM campaign timing, opt-in checks, birthday handling, branded HTML, and unsubscribe links');
