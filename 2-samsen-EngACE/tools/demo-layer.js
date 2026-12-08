/* ===== DEMO MODE: the real server code runs inside the browser with an in-memory store.
   Nothing is saved; reloading the page resets everything. AI feedback is simulated (no API key, no cost).
   Built by tools/build-demo.py from public/index.html and functions/api/[[path]].js. ===== */
(function(){
"use strict";
/* ---------- in-memory stand-in for the R2 bucket ---------- */
function Bucket(){this.m=new Map();}
Bucket.prototype.put=async function(k,v,o){this.m.set(k,{v:String(v),meta:(o&&o.customMetadata)||{},up:new Date()});};
Bucket.prototype.get=async function(k){var x=this.m.get(k);return x?{text:async function(){return x.v;},customMetadata:x.meta,uploaded:x.up}:null;};
Bucket.prototype.head=async function(k){var x=this.m.get(k);return x?{customMetadata:x.meta,uploaded:x.up}:null;};
Bucket.prototype.delete=async function(ks){var m=this.m;(Array.isArray(ks)?ks:[ks]).forEach(function(k){m.delete(k);});};
Bucket.prototype.list=async function(o){
  var m=this.m,p=o.prefix||"",all=Array.from(m.keys()).filter(function(k){return k.indexOf(p)===0;}).sort(),from=o.cursor||o.startAfter;
  var rest=from?all.filter(function(k){return k>from;}):all,lim=o.limit||1000,page=rest.slice(0,lim);
  return {objects:page.map(function(k){return {key:k,customMetadata:m.get(k).meta};}),truncated:rest.length>lim,cursor:page.length?page[page.length-1]:from};
};
var ENV={BUCKET:new Bucket(),GOOGLE_CLIENT_ID:"demo.apps.googleusercontent.com",ADMIN_EMAILS:"teacher@demo.school",KEY_SECRET:"demo-only-secret-not-used-on-the-real-site",
  MAX_AI_CHECKS:"2",MAX_SUBMISSIONS:"1",CLAUDE_MODEL:"claude-haiku-5-5 (demo: simulated)"};
var FAST=false;
/* ---------- free real AI checks: the student's AI check goes to the real server while the site owner allows it
   (DEMO_AI_UNTIL in Cloudflare). Everything else (examples, AI grades, AI reviews) stays simulated. ---------- */
var NET=window.fetch.bind(window),DEMO_AI={on:false,left:0,until:"",msg:""};
function demoDate(d){var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d||"");if(!m)return d||"";return (+m[3])+" "+["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"][+m[2]-1]+" "+m[1];}
function demoAiNote(){
  var el=document.getElementById("demo-ai-note");if(!el)return;
  if(DEMO_AI.on&&DEMO_AI.left>0)el.innerHTML="<b>Free real AI checks</b> until "+demoDate(DEMO_AI.until)+": a student’s AI check (try <b>Emma</b>) and the teacher’s <b>Grade with AI</b> are marked by Claude"+(DEMO_AI.unl?"":" ("+DEMO_AI.left+" left today)")+". The examples and AI reviews are simulated.";
  else el.textContent=(DEMO_AI.msg?DEMO_AI.msg+" ":"")+"AI feedback is simulated.";
}
/* the judging window (DEMO_AI_UNTIL in Cloudflare) also keeps the visitor's demo work in this browser, so a teacher can grade it later */
/* vocabulary reference lists: from the real server (R2: ref/vocab-ref.json) when it has them, otherwise a small built-in sample so the demo still shows the feature */
var MINI_REF={v:1,sources:{cefrj:"CEFR-J Wordlist v1.5 (Tono, 2013)",oct:"Octanove Vocabulary Profile C1/C2 v1.0 (CC BY-SA 4.0)",acl:"Academic Collocation List (Ackermann & Chen, 2013)"},
  w:{considerable:{adjective:"B1|cefrj"},crucial:{adjective:"B2|cefrj"},significant:{adjective:"A2|cefrj"},beneficial:{adjective:"B2|cefrj"},adverse:{adjective:"B2|cefrj"},obtain:{verb:"B1|cefrj"},factor:{noun:"B2|cefrj"},enhance:{verb:"B2|cefrj"},vital:{adjective:"B2|cefrj"},challenge:{noun:"B1|cefrj"},substantial:{adjective:"B1|cefrj"},detrimental:{adjective:"C1|oct"},acquire:{verb:"B1|cefrj"},major:{adjective:"A2|cefrj"},essential:{adjective:"B1|cefrj"},numerous:{adjective:"B2|cefrj"},demonstrate:{verb:"B2|cefrj"},impact:{noun:"A2|cefrj"},effective:{adjective:"B1|cefrj"},widespread:{adjective:"B2|cefrj"}},
  c:["considerable amount","considerable impact","crucial role","crucial factor","significant impact","beneficial effect","adverse effect","obtain information","key factor","enhance performance","vital role","serious challenge","substantial amount","acquire knowledge","major problem","essential element","numerous studies","widespread use","effective method"],mini:true};
var REF_P=NET("/api/ref/vocab",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(j){return j&&j.w?j:MINI_REF;});
function seedRef(ref){ENV.BUCKET.m.set("ref/vocab-ref.json",{v:JSON.stringify(ref),meta:{},up:new Date()});}
var STATUS_P=NET("/api/demo/status",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"})
  .then(function(r){return r.ok?r.json():{on:false};}).catch(function(){return {on:false};});
var IDB={
  db:function(){return new Promise(function(res,rej){var q=indexedDB.open("engace-demo",1);q.onupgradeneeded=function(){q.result.createObjectStore("kv");};q.onsuccess=function(){res(q.result);};q.onerror=function(){rej(q.error);};});},
  run:function(mode,fn){return IDB.db().then(function(db){return new Promise(function(res,rej){var t=db.transaction("kv",mode),st=t.objectStore("kv"),q=fn(st);t.oncomplete=function(){res(q&&q.result);};t.onerror=function(){rej(t.error);};});});},
  get:function(k){return IDB.run("readonly",function(st){return st.get(k);});},
  set:function(k,v){return IDB.run("readwrite",function(st){return st.put(v,k);});},
  del:function(k){return IDB.run("readwrite",function(st){return st.delete(k);});}
};
var SAVE={on:false,t:0,restored:false};
function demoSnapshot(){var out=[];ENV.BUCKET.m.forEach(function(x,k){if(k.indexOf("ref/")===0)return;out.push([k,x.v,x.meta,x.up.getTime()]);});return {v:1,at:Date.now(),entries:out};}
function demoSave(now){if(!SAVE.on)return;clearTimeout(SAVE.t);var go=function(){IDB.set("bucket",demoSnapshot()).catch(function(e){console.warn("demo save",e);});};if(now)go();else SAVE.t=setTimeout(go,700);}
addEventListener("pagehide",function(){if(SAVE.on)demoSave(true);});
function demoSaveNote(){
  var el=document.getElementById("demo-save-note"),rb=document.getElementById("demo-rib-save"),bt=document.getElementById("demo-reset");
  if(SAVE.on){if(el)el.innerHTML="Your demo work is <b>saved in this browser only</b>: write as a student, then sign in as <b>Teacher</b> (now or later) to grade it.";if(rb)rb.textContent="your work is kept in this browser";if(bt)bt.hidden=false;}
}
document.addEventListener("click",function(e){if(e.target&&e.target.id==="demo-reset"){if(!window.confirm("Start the demo again? All the work and grades you added in this browser will be deleted."))return;SAVE.on=false;clearTimeout(SAVE.t);IDB.del("bucket").catch(function(){}).then(function(){location.reload();});}});
STATUS_P.then(function(j){DEMO_AI.on=!!j.on;DEMO_AI.unl=!!j.unlimited;DEMO_AI.left=j.unlimited?999:(j.left||0);DEMO_AI.until=j.until||"";
    if(j.on&&!j.left)DEMO_AI.msg="Today’s free AI checks on this device are used up.";
    var show=function(){demoAiNote();demoSaveNote();};
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",show);else show();});
async function demoCheck(a,essay,words,apiKey,ctx){
  ctx=ctx||{};
  if(!FAST&&DEMO_AI.on&&DEMO_AI.left>0){
    try{
      var r=await NET("/api/demo/check",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({type:a.type,prompt:a.prompt,essay:essay,stage:ctx.stage||"draft1",prev:(ctx.prev||[]).map(function(x){return {id:x.id,headword:x.headword,collocation:x.collocation||"",original:x.original};})})});
      var j=await r.json().catch(function(){return {};});
      if(r.ok&&j.feedback){DEMO_AI.left=j.unlimited?999:(j.left||0);DEMO_AI.msg=DEMO_AI.left?"":"Today’s free AI checks on this device are used up.";demoAiNote();return j.feedback;}
      if(j.off)DEMO_AI.on=false;
      if(j.limit)DEMO_AI.left=0;
      DEMO_AI.msg=j.error||"The real AI check did not work, so this one is simulated.";demoAiNote();
    }catch(e){DEMO_AI.msg="The real AI check could not be reached, so this one is simulated.";demoAiNote();}
  }
  return grade(a,essay,words,apiKey,ctx);   /* simulated */
}
function fakeCorrections(essay){var out=fakeCorrections0(essay);out.forEach(function(c){if(!c.topic&&window.__glab&&window.__glab.topicOf)c.topic=window.__glab.topicOf(c)||0;});return out;}
function fakeCorrections0(essay){
  var R=[
    [/\bit also make\b/i,"it also makes","grammar","Use “makes” after “it” (third person singular)."],
    [/\bpeople is\b/i,"people are","grammar","“People” is plural, so use “are”."],
    [/\bless cars\b/i,"fewer cars","grammar","Use “fewer” with countable nouns."],
    [/\bmore better\b/i,"better","grammar","“Better” is already comparative."],
    [/\bold people\b/i,"elderly people","word choice","“Elderly people” is more polite and academic."],
    [/\bgoverment\b/i,"government","spelling","Spelling: government."],
    [/\benviroment\b/i,"environment","spelling","Spelling: environment."],
    [/\bbecuase\b/i,"because","spelling","Spelling: because."],
    [/\bmakes the air dirty\b/i,"pollutes the air","word choice","One precise verb is more academic."],
    [/\bvery (big|bad|good|important)\b/i,null,"word choice","A stronger adjective is better than “very” + adjective."],
    [/\ba lot of time\b/i,"a great deal of time","word choice","A more formal phrase for academic writing."],
    [/\bcannot work well\b/i,"are less productive","word choice","A more precise, academic phrase."],
    [/\bcheaper tax\b/i,"lower taxes","word choice","Taxes are “lower”, not “cheaper”."],
    [/\bmake people pay money\b/i,"charge drivers a fee","word choice","More precise and natural."],
    [/\bcoding help\b/i,"coding helps","grammar","Use “helps” after a singular subject."],
    [/\bThis make\b/,"This makes","grammar","Use “makes” after “This”."],
    [/\bIt help\b/,"It helps","grammar","Use “helps” after “It”."],
    [/\bmany job\b/i,"many jobs","grammar","Use a plural noun after “many”."],
    [/\bIf we not learn\b/i,"If we do not learn","grammar","Use “do not” to make a negative."],
    [/\bmy friend play\b/i,"my friend plays","grammar","Use “plays” after a singular subject."],
    [/\bit bad for\b/i,"it is bad for","grammar","A verb is missing: “it is bad”."],
    [/\bgood for brain\b/i,"good for the brain","grammar","Add the article “the”."],
    [/\bmore chance\b/i,"a better chance","word choice","“A better chance” is more natural."],
    [/\bwith high salary\b/i,"with a high salary","grammar","Add the article “a”."],
    [/\bsince they are young\b/i,"from a young age","word choice","“From a young age” is the natural phrase."]
  ];
  var up={big:"major",bad:"serious",good:"excellent",important:"essential"},out=[];
  R.forEach(function(r){var m=essay.match(r[0]);if(m&&out.length<10)out.push({type:r[2],original:m[0],suggestion:r[1]||up[m[1].toLowerCase()],explanation:r[3]});});
  return out.sort(function(x,y){return (x.type==="word choice")-(y.type==="word choice");});
}

/* simulated VOCABULARY UPGRADE: picks general words from the student's own sentences (the server then verifies them against the reference lists like a real answer) */
var FAKE_VOCAB=[
  [/\ba lot of\b/i,"a lot of","considerable","adjective","considerable amount",function(s){return s.replace(/a lot of/i,"a considerable amount of");},"too_general","More precise and more academic than “a lot of”."],
  [/\bvery important\b/i,"very important","crucial","adjective","crucial role",function(s){return s.replace(/very important/i,"crucial");},"too_general","“Crucial” says “very important” in one precise academic word."],
  [/\bvery big\b/i,"very big","significant","adjective","significant impact",function(s){return s.replace(/very big/i,"significant");},"too_general","“Significant” is the usual academic word for an important size or effect."],
  [/\bgood for\b/i,"good for","beneficial","adjective","beneficial effect",function(s){return s.replace(/good for/i,"beneficial to");},"too_general","“Beneficial” is more precise than “good” in academic writing."],
  [/\bbad\b/i,"bad","adverse","adjective","adverse effect",function(s){return s.replace(/\bbad\b/i,"adverse");},"too_general","“Adverse” is the academic word for a harmful effect."],
  [/\bget\b/i,"get","obtain","verb","obtain information",function(s){return s.replace(/\bget\b/i,"obtain");},"too_general","“Obtain” is the formal verb for “get”."],
  [/\bthings?\b/i,"thing","factor","noun","key factor",function(s){return s.replace(/\bthings?\b/i,"factor");},"too_general","“Factor” names the thing precisely in an argument."],
  [/\bmake\b.*\bbetter\b/i,"make better","enhance","verb","enhance performance",function(s){return s.replace(/make (.+?) better/i,"enhance $1");},"too_general","“Enhance” replaces the general verb “make … better”."],
  [/\bimportant\b/i,"important","vital","adjective","vital role",function(s){return s.replace(/\bimportant\b/i,"vital");},"repetition","“Vital” gives variety and a stronger academic tone."],
  [/\bproblems?\b/i,"problem","challenge","noun","serious challenge",function(s){return s.replace(/\bproblems?\b/i,"challenge");},"repetition","“Challenge” adds variety when “problem” repeats."]
];
function fakeVocab(essay,stage,prev){
  var sents=String(essay||"").replace(/([.!?])\s+/g,"$1\u0001").split("\u0001"),cands=[],used={},n={draft1:5,draft2:4,final:3,exam:3}[stage]||5;
  (prev||[]).forEach(function(p){used[p.headword]=1;});
  FAKE_VOCAB.forEach(function(r){
    if(cands.length>=n||used[r[2]])return;
    var sent=sents.filter(function(x){return r[0].test(x);})[0];if(!sent)return;used[r[2]]=1;
    cands.push({id:stage+"-v"+(cands.length+1),category:r[6],original:(sent.match(r[0])||[r[1]])[0],original_sentence:sent.trim(),headword:r[2],pos:r[3],collocation:r[4],revised_sentence:r[5](sent).trim(),why:r[7]});
  });
  var uptake=(prev||[]).map(function(p){var re=new RegExp("\\b"+p.headword.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"),"i");return {id:p.id,status:re.test(essay||"")?"used":"not_used",comment:""};});
  return {stage:stage,candidates:cands,uptake:uptake,summary:cands.length?"You use clear words; a few more precise academic choices will lift your range.":"Your vocabulary already avoids very general words here. Keep it up."};
}
function stageOfContent(content){var m=/draft_stage: (\w+)/.exec(content||"");return m?m[1]:"draft1";}
function prevOfContent(content){var m=/previous_vocab_suggestions: (\[.*?\])\n/.exec(content||"");try{return m?JSON.parse(m[1]):[];}catch(e){return [];}}
function fakeFeedback(words,essay,content){
  var e=String(essay||""),w=e.trim().split(/\s+/).filter(Boolean),avg=w.length?w.join("").replace(/[^A-Za-z]/g,"").length/w.length:4;
  var errs=fakeCorrections(e).filter(function(c){return c.type!=="word choice";}).length;
  var base=words<120?4.5:words<200?5:words<250?5.5:6;
  if(avg>=5)base+=1;else if(avg>=4.6)base+=0.5;
  if(errs>=3)base-=0.5;
  base=Math.max(4,Math.min(8,base));
  var b=[base,base+0.5,base,base-0.5].map(function(x){return Math.max(3,Math.min(9,x));});
  return {criteria:{
    task_response:{band:b[0],comment:words<250?"Your position is clear, but the essay is under 250 words, so some ideas are not fully developed.":"You answer the question clearly and keep the same position throughout.",next:"Develop each example: say what happened and why it supports your position."},
    coherence_cohesion:{band:b[1],comment:"Your paragraphs are well organised. Use a wider range of linking words between ideas.",next:"Link each body paragraph back to your thesis instead of starting with Firstly / Secondly."},
    lexical_resource:{band:b[2],comment:"Vocabulary is generally accurate. Try more precise topic words instead of repeating the same ones.",next:"Replace two general words (good, big, thing) with precise topic collocations."},
    grammar:{band:b[3],comment:"You use some complex sentences. Check subject-verb agreement and article use.",next:"Check every verb after he / she / it / this, then add one sentence with although or which."}},
    strengths:["Your thesis answers the question directly.","Each body paragraph has a clear topic sentence."],
    improvements:["Add a specific example in each body paragraph.","Paraphrase the question instead of repeating its words.","Check your verb tenses in the conclusion."],
    next_step:"Add one concrete example to your weakest body paragraph, then check again.",corrections:fakeCorrections(essay||""),vocabulary:fakeVocab(essay,stageOfContent(content),prevOfContent(content))};
}

/* simulated rubric reply for paragraph and essay work (EngACE rubric, 0-4 per criterion) */
function fakeRubric(words,essay,content){
  var e=String(essay||""),min=/Minimum length: (\d+)/.exec(content||""),need=min?+min[1]:100,paras=e.split(/\n\s*\n/).filter(function(x){return x.trim();}).length;
  var errs=fakeCorrections(e).filter(function(c){return c.type!=="word choice";}).length,isEssay=need>=250;
  var c=words<need*0.7?2:words<need?3:4;if(c===4&&errs>=3)c=3;
  var o=isEssay?(paras>=4?4:paras>=3?3:2):(/^(this paragraph|in this paragraph)/i.test(e.trim())?2:3);
  var l=errs>=4?2:errs>=2?3:4,m=/\b(goverment|enviroment|becuase)\b/i.test(e)?3:4;
  return {criteria:{
    content:{score:c,comment:words<need?"Your main idea is clear, but the text is shorter than the minimum, so some points are not fully developed.":"You answer the topic clearly and support each point with specific details.",next:"Add one specific example or detail to each supporting point."},
    organization:{score:o,comment:isEssay?(paras>=4?"Your essay has a clear introduction, body paragraphs and a conclusion.":"Organise your ideas into an introduction, two or three body paragraphs and a conclusion."):"Your paragraph has a topic sentence and supports. Make sure the last sentence clearly concludes the paragraph.",next:"Make sure every sentence supports your topic sentence, and end with a concluding sentence."},
    language:{score:l,comment:"Vocabulary is generally accurate. Check subject-verb agreement and add a few complex sentences.",next:"Fix the verb agreement errors, then join two short sentences with because or although."},
    mechanics:{score:m,comment:m===4?"Spelling and punctuation are almost always correct.":"Check the spelling of a few common words.",next:m===4?"":"Read your text once only for spelling and capital letters."}},
    strengths:["Your main idea is easy to follow.","You use transition signals such as First and Second."],
    improvements:["Add one more specific example.","Check verbs after singular subjects.","Make your concluding sentence restate the main idea in new words."],
    next_step:"Add a specific example to your weakest point, then check again.",corrections:fakeCorrections(e),vocabulary:fakeVocab(e,stageOfContent(content),prevOfContent(content))};
}
/* simulated reply in the same shape as the real model's JSON */
function demoReview(content){
  var m=/pasted (\d+) times \((\d+) characters\); final length (\d+)/.exec(content)||[0,0,0,1],share=(+m[2])/Math.max(1,+m[3]);
  if(share>0.4)return {level:"notable",summary:"Most of the final draft was pasted in, and its language is much more advanced than the student's earlier drafts.",
    signals:["About "+Math.round(share*100)+"% of the final text was pasted in.","Vocabulary and accuracy are far above Draft 1 and Draft 2.","The final draft replaces the earlier drafts instead of improving them."],
    supporting:["The student did write two earlier drafts on the same topic."],
    questions:["Can you explain your main argument in your own words?","Where did you get the example in your second body paragraph?","What does the word “cultivates” mean in your essay?"]};
  return {level:"low",summary:"The final draft develops naturally from the student's earlier drafts.",signals:[],
    supporting:["The final keeps most of Draft 2 and adds the suggested examples.","Errors and vocabulary are consistent with the earlier drafts.","Writing time and typing look normal for the length."],
    questions:["Which change from Draft 1 improved your essay most?","Why did you choose this example?","How would you answer someone who disagrees with you?"]};
}
/*__API__*/
/* ---------- demo data: works, students and finished examples for the teacher to look at ---------- */
var now=Date.now(),iso=function(ms){return new Date(ms).toISOString();},minAgo=function(m){return now-m*60000;};
var wcount=function(x){return (x.trim().match(/\S+/g)||[]).length;};
function call(path,body){return onRequest({env:ENV,request:new Request("https://demo.local/api"+path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)})}).then(function(r){return r.json();});}
function canvasImg(w,h,draw,q){var c=document.createElement("canvas");c.width=w;c.height=h;var g=c.getContext("2d");draw(g,w,h);return c.toDataURL("image/jpeg",q||0.7);}
function face(bg,shirt,skin,turn){return canvasImg(240,180,function(g,w,h){g.fillStyle=bg;g.fillRect(0,0,w,h);g.fillStyle="#cbbba7";g.fillRect(0,128,w,52);
  g.fillStyle=shirt;g.beginPath();g.ellipse(120+(turn||0),182,70,48,0,Math.PI,0);g.fill();g.fillStyle=skin||"#e8c4a0";g.beginPath();g.arc(120+(turn||0),80,32,0,7);g.fill();
  g.fillStyle="#2b2b2b";g.beginPath();g.arc(120+(turn||0),66,33,Math.PI,0);g.fill();});}
function empty(bg){return canvasImg(240,180,function(g,w,h){g.fillStyle=bg;g.fillRect(0,0,w,h);g.fillStyle="#cbbba7";g.fillRect(0,128,w,52);});}
function proc(o){return Object.assign({activeSec:0,pastes:0,pastedChars:0,typedChars:0,deletes:0,sessions:1,away:0,awaySec:0,awayLog:[],plugins:[],fsExits:0,fsSec:0,fsLog:[],fsNA:false,devices:1},o||{});}
async function aiFb(code,essay){var a=await assignments().get(code,{type:"json"});return grade(a,essay,wcount(essay),"demo");}
/* a finished practice record: Draft 1 (timed) → AI check 1 → Draft 2 → AI check 2 → final */
/* v1.2 revision log in the seeded examples: one point used, one point not used with a reason */
function demoRev(fb,n,at,whys){var o=[];
  (fb.improvements||[]).slice(0,1).forEach(function(x){o.push({k:"imp:0",text:String(x).slice(0,300),use:"use",why:whys[0]});});
  var c=(fb.corrections||[])[0],i1=(fb.improvements||[])[1];
  if(c)o.push({k:"cor:0",text:("Mark 1 ("+(c.type||"grammar")+"): “"+(c.original||"")+"”"+(c.explanation?" – "+c.explanation:"")).slice(0,300),use:whys[2]||"not",why:whys[1]});
  else if(i1)o.push({k:"imp:1",text:String(i1).slice(0,300),use:whys[2]||"not",why:whys[3]||whys[1]});
  return o.length>=2?{check:n,at:at,items:o}:null;}
async function practiceRec(code,email,name,o){
  var lim=2400,start=minAgo(o.ago),d1at=start+o.used1*1000,over=o.used1-lim-(o.extra||0);
  var d1={n:1,at:iso(d1at),words:wcount(o.e1),essay:o.e1,usedSec:o.used1,limitSec:lim,extraSec:o.extra||0,overSec:over>15?over:0,process:proc(o.p1)};
  if(d1.overSec)d1.overReason=o.reason;if(o.late)d1.late=true;
  var c1at=d1at+45000,d2at=c1at+o.gap2*60000,c2at=d2at+45000,fat=c2at+o.gap3*60000;
  var d2={n:2,at:iso(d2at),words:wcount(o.e2),essay:o.e2,spentSec:Math.round((d2at-d1at)/1000),process:proc(o.p2)};if(o.late)d2.late=true;
  var rec={email:email,name:name,count:0,items:[],drafts:[d1,d2],timer:{start:start,limitSec:lim,extraSec:o.extra||0},timeLog:[{at:iso(start),kind:"start"}],
    checks:[{n:1,draft:1,at:iso(c1at),words:d1.words,essay:o.e1,feedback:await aiFb(code,o.e1)},{n:2,draft:2,at:iso(c2at),words:d2.words,essay:o.e2,feedback:await aiFb(code,o.e2)}]};
  if(o.rev){var r1=demoRev(rec.checks[0].feedback,1,iso(d2at),["I added a clearer example to my second body paragraph, as the check suggested.","I kept this phrase: I checked it in the Grammar Lab and I think my version is also correct.","not","I did not add a counter-argument: my teacher asked us to focus on two clear reasons first."]);if(r1)d2.revlog=r1;}
  if(o.extra)rec.timeLog.push({at:iso(start+600000),kind:"extra",min:Math.round(o.extra/60),by:"teacher@demo.school"});
  if(o.late){rec.lateReason=o.lateReason;rec.lateAt=iso(d1at);}
  if(o.ef){var it={n:1,at:iso(fat),words:wcount(o.ef),essay:o.ef,feedback:null,spentSec:Math.round((fat-d2at)/1000),process:proc(o.pf)};if(o.late)it.late=true;
    it.aiGrade=Object.assign(await aiFb(code,o.ef),{at:iso(fat+30000),auto:true});rec.items=[it];rec.count=1;
    if(o.rev){var r2=demoRev(rec.checks[1].feedback,2,iso(fat),["I rewrote my conclusion so it repeats my opinion in new words.","I changed this word in my own way instead of copying the suggestion.","adapt","I used this idea my own way: I linked my examples back to my opinion with my own words."]);if(r2)it.revlog=r2;}}
  await putSub(code+"/"+email,rec);
  if(o.atLimitText){var aa=await assignments().get(code,{type:"json"});await gradeAtLimit(aa,code,email,o.atLimitText,"live",iso(start+(lim+(o.extra||0))*1000));}
  if(o.hist)await hists().setJSON(code+"/"+email,{snaps:o.hist.map(function(x){return {at:iso(start+x[0]*60000),s:x[1],w:wcount(x[2]),e:x[2]};})});
  return rec;
}
function growth(text,mins,stage){var w=text.split(/(\s+)/),out=[];for(var i=1;i<=mins.length;i++){out.push([mins[i-1],stage,w.slice(0,Math.ceil(w.length*i/mins.length)).join("").trim()]);}return out;}
async function photos(code,email,list){for(var i=0;i<list.length;i++){var x=list[i],ts=x[0];await snaps().setJSON(code+"/"+email+"/"+ts+"-"+x[1],{at:iso(ts),status:x[1],img:x[1]==="ok"?x[2]:""});}}
  var E5="Many people argue that coding should be part of the school curriculum from a young age. I strongly agree with this view because coding develops logical thinking and prepares students for a future in which technology is everywhere.\n\nFirstly, learning to code trains children to solve problems step by step. When a program does not work, students must find the mistake, test a new idea and try again. This process teaches patience and careful thinking, which are useful in mathematics, science and even daily life. For example, my younger cousin started using Scratch when she was nine, and she now explains her maths homework more clearly because she breaks every problem into smaller parts.\n\nSecondly, coding skills will be valuable in almost every career. Doctors use software to analyse medical images, farmers use apps to check the weather and soil, and banks depend on computer systems. Students who start early will feel confident with technology instead of being afraid of it. Some people worry that the timetable is already too full, but coding can be combined with other subjects, such as using simple programs to draw graphs in mathematics.\n\nIn conclusion, I believe schools should teach coding from a young age, because it improves logical thinking and gives students skills they will need in the future. If schools start early, young people will be ready to create technology, not only use it.";
  var E6="Computers are now part of almost every school subject. Some people think that schools should teach coding to children since they are young. I agree with this idea because coding help students to plan their thinking and it prepares them for work in the future.\n\nFirst, coding is a good way to practise thinking. When students write a program, they have to plan the steps carefully. If the program has a mistake, they need to find it and fix it. This make students become more careful and patient. For example, in my school we learned coding in Grade 7 and I think it helped me to solve maths problems better.\n\nSecond, many jobs in the future will use technology. Companies want workers who can use computers and understand programs. If students learn coding early, they will have more skills than other people and they can get a good job with high salary. Also, coding is fun, so students will enjoy studying.\n\nHowever, some people think young children are too young to learn coding and they should play outside more. I think this is true, but schools can teach coding only one or two hours in a week, so children still have time to play.\n\nIn conclusion, I agree that schools should teach coding to young students. It trains them to think step by step, and it will be useful when they look for work. This make it worth the time in the timetable.";
  var E7="Coding is very popular now. I think school should teach coding to young children because it is good.\n\nFirst, coding is good for brain. Children can think more better when they study coding. Coding is like a game so children like it. My friend play coding game every day and he is very smart.\n\nSecond, coding is important for job. In the future many job use computer. If we not learn coding we cannot find job. Also coding can make money from internet, some people make app and they are rich.\n\nBut some parent think children use computer too much and it bad for eyes. I think they can use computer not too long.\n\nIn conclusion, coding is very good for children and school should teach it. It help children think and get job.";
  var e1="Coding is very popular today. Some people think schools should teach coding to young children. I agree with this idea because coding helps children think logically and it is useful for jobs in the future. First, coding teaches problem solving. Children must break problems into small steps.";
  var e2=e1+" For example, students who build simple games learn to find and fix mistakes. Second, many future jobs need technology skills, so early practice gives students an advantage. In conclusion, I believe coding should be taught from a young age because it develops logical thinking and improves career prospects.";
  var cp="In an economy increasingly shaped by software, it is often argued that children should begin learning to code at primary school. I firmly support this view, as early programming instruction cultivates rigorous problem-solving habits and equips young people for a labour market in which digital fluency is no longer optional. The most compelling argument is cognitive rather than vocational. Writing even a simple program forces a child to decompose a vague goal into precise, ordered steps, and then to test and revise those steps when the result is not what they expected. This cycle of hypothesis, error and correction is exactly the disposition that mathematics and science teachers struggle to instil. Moreover, employers now expect staff to understand how automated systems work. In conclusion, I strongly agree that coding deserves a place in the curriculum from an early age.";  var EX="Heavy traffic is a serious problem in many large cities around the world. This essay will discuss the main problems it causes and suggest some practical solutions.\n\nThe first problem is time. People spend two or three hours every day in their cars, so they have less time for family, exercise and rest. Another problem is pollution. Thousands of cars stopping and starting make the air dirty, and many children in the city have breathing problems. Traffic also costs money, because delivery companies pay more for fuel and workers arrive late.\n\nThere are several ways to solve these problems. Firstly, the government should improve public transport. If trains and buses are cheap, clean and on time, many people will leave their cars at home. Secondly, cities could make drivers pay a fee to enter the centre at busy times, as London does. Finally, companies can let staff work from home one or two days a week, which reduces the number of cars on the road.\n\nIn conclusion, traffic wastes time, damages health and costs money, but better public transport, road fees and flexible working can make a real difference.";
  var LT="Online learning has become very common since many schools closed during the pandemic. Some people think it is better than learning in a classroom, while others believe students learn more at school. This essay will discuss both views and give my opinion.\n\nOn the one hand, online learning is flexible. Students can watch lessons again and study at their own speed, and they do not waste time travelling. It is also useful for students who live far from good schools.\n\nOn the other hand, many students find it hard to concentrate at home. They can play games or use social media during the lesson, and teachers cannot see whether they understand. Students also miss the chance to work with friends and build social skills.\n\nIn my opinion, online learning is a useful tool, but it cannot replace the classroom. The best way is to combine both, so students get flexibility and still learn with their teachers and classmates.";
var CFG_P=NET("/api/config").then(function(r){return r.ok?r.json():{};}).catch(function(){return {};});
var READY=(async function(){
  var st=await STATUS_P,ref=await REF_P,cfg=await CFG_P;if(cfg&&cfg.thai)ENV.THAI_ADMIN="on";
  if(st&&st.on&&window.indexedDB){
    SAVE.on=true;
    if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",demoSaveNote);else demoSaveNote();
    var snap=null;try{snap=await IDB.get("bucket");}catch(e){SAVE.on=false;}
    if(snap&&snap.v===1&&Array.isArray(snap.entries)&&snap.entries.length){
      init(ENV);seedRef(ref);snap.entries.forEach(function(x){ENV.BUCKET.m.set(x[0],{v:x[1],meta:x[2]||{},up:new Date(x[3])});});
      SAVE.restored=true;FAST=false;return;   // the visitor's saved demo, as they left it
    }
  }else if(window.indexedDB){IDB.del("bucket").catch(function(){});}   // judging window closed: back to a fresh demo every time
  FAST=true;init(ENV);seedRef(ref);
  var T="teacher@demo.school|Demo Teacher";
  await call("/admin/add",{idToken:T,kind:"students",entries:[
    {email:"student1@demo.school",name:"Alex Taylor",group:"Grade 11/5",no:"2",sid:"34512"},
    {email:"student2@demo.school",name:"Emma Wilson",group:"Grade 11/5",no:"1",sid:"34508"},
    {email:"student5@demo.school",name:"Daniel Lee",group:"Grade 11/5",no:"3",sid:"34515"},
    {email:"student6@demo.school",name:"Sofia Garcia",group:"Grade 11/5",no:"4",sid:"34519"},
    {email:"student7@demo.school",name:"Lucas Brown",group:"Grade 11/5",no:"5",sid:"34522"},
    {email:"student3@demo.school",name:"Ethan Park",group:"Grade 11/17",no:"1",sid:"34620"},
    {email:"student4@demo.school",name:"Hana Kim",group:"Grade 11/17",no:"2",sid:"34611"}]});
  var C={terms:true,privacy:true};
  var prof=[["student2","Ms.","Emma","Wilson","\u0E40\u0E2D\u0E47\u0E21","Em"],["student5","Mr.","Daniel","Lee","\u0E41\u0E14\u0E19","Dan"],["student6","Ms.","Sofia","Garcia","\u0E42\u0E0B\u0E1F\u0E35\u0E22","Sofi"],
    ["student7","Mr.","Lucas","Brown","\u0E25\u0E39\u0E01\u0E31\u0E2A","Luke"],["student3","Mr.","Ethan","Park","\u0E2D\u0E35\u0E18\u0E32\u0E19","Ethan"],["student4","Ms.","Hana","Kim","\u0E2E\u0E32\u0E19\u0E30","Hana"]];   /* Thai nicknames are used only when THAI_ADMIN is on */
  for(var i=0;i<prof.length;i++){var p=prof[i];await call("/profile",{idToken:p[0]+"@demo.school|"+p[2],title:p[1],enFirst:p[2],enLast:p[3],nickTh:p[4],nickEn:p[5],consent:C});}
  var av=function(bg,shirt,skin){return canvasImg(160,160,function(g){g.fillStyle=bg;g.fillRect(0,0,160,160);g.fillStyle=shirt;g.beginPath();g.ellipse(80,170,62,50,0,Math.PI,0);g.fill();g.fillStyle=skin;g.beginPath();g.arc(80,70,34,0,7);g.fill();g.fillStyle="#2b2b2b";g.beginPath();g.arc(80,56,35,Math.PI,0);g.fill();});};
  var avs=[["student2","#e6f0ea","#2f6f8f","#ecc9a4"],["student5","#eef0f6","#5a6e2f","#e2b98f"],["student6","#f6ece9","#8f2f5f","#f0cfae"],["student7","#e9eef6","#2f4f8f","#d9ad85"],["student4","#f3eef6","#6f2f8f","#efcaa6"]];
  for(i=0;i<avs.length;i++){var x=avs[i],img=av(x[1],x[2],x[3]);await call("/avatar",{idToken:x[0]+"@demo.school|x",img:img,full:img});}
  await call("/teacher/key",{idToken:T,key:"sk-ant-demo-key-for-the-demo-only-DEMO"});
  var mk=function(o){return assignments().setJSON(o.code,Object.assign({note:"",closed:false,ai:true,revlog:true,by:"teacher@demo.school",camera:{mode:"off",every:5}},o));};
  await mk({code:"DEMO26",title:"Opinion essay: coding at school",type:"opinion",mode:"practice",minutes:40,
    prompt:"Some people believe that coding should be taught in school from a young age. To what extent do you agree or disagree?",
    note:"Write at least 250 words. Draft 1 is your 40-minute test; use the AI checks to improve Draft 2 and your final draft.",
    due:iso(now+3*86400e3),camera:{mode:"optional",every:2},atLimit:true,assignTo:{groups:["Grade 11/5"],emails:[]},created:iso(minAgo(3*1440))});
  await mk({code:"EXAM27",title:"Exam: city traffic",type:"probsol",mode:"exam",minutes:30,
    prompt:"Many cities suffer from heavy traffic. What problems does this cause, and what measures could be taken to solve them?",
    due:iso(now+2*86400e3),camera:{mode:"optional",every:2},atLimit:true,assignTo:{groups:["Grade 11/17"],emails:["student2@demo.school"]},created:iso(minAgo(2*1440))});
  await mk({code:"PARA29",title:"Paragraph: cooking at home",type:"paragraph",mode:"practice",minutes:20,
    prompt:"Write a paragraph that explains why teenagers should learn to cook at home. Give two or three reasons with examples.",
    note:"Write 100 to 150 words. Draft 1 is your 20-minute test. Your work is marked with the EngACE paragraph rubric.",
    due:iso(now+4*86400e3),assignTo:{groups:["Grade 11/5"],emails:[]},created:iso(minAgo(2*1440))});
  await mk({code:"LATE28",title:"Discussion: online learning",type:"discussion",mode:"practice",minutes:40,
    prompt:"Some people think online learning is better than learning in a classroom, while others disagree. Discuss both views and give your own opinion.",
    due:iso(now-86400e3),assignTo:{groups:["Grade 11/17"],emails:[]},created:iso(minAgo(6*1440))});
  var para=function(t,n){return t.split("\n\n").slice(0,n).join("\n\n");};
  /* Daniel: a clean example, graded and released */
  await practiceRec("DEMO26","student5@demo.school","Mr. Daniel Lee",{rev:true,ago:2*1440,used1:2280,e1:para(E5,2),e2:para(E5,3),ef:E5,gap2:1300,gap3:900,
    p1:{activeSec:2210,typedChars:1180,deletes:140},p2:{activeSec:2900,typedChars:1500,deletes:180,sessions:2},pf:{activeSec:3560,typedChars:1760,deletes:220,sessions:3},
    hist:growth(para(E5,2),[5,10,15,20,25,30,35],1).concat(growth(para(E5,3),[1330,1340],2)).concat([[2250,3,E5]])});
  for(i=0;i<9;i++)await photos("DEMO26","student5@demo.school",[[minAgo(2*1440)+(i*4+1)*60000,"ok",face("#eef0f6","#5a6e2f","#e2b98f",i%2?6:-4)]]);
  await call("/teacher/grade",{idToken:T,code:"DEMO26",email:"student5@demo.school",n:1,bands:{task_response:"7",coherence_cohesion:"6.5",lexical_resource:"7",grammar:"6.5"},comment:"Clear position and well-chosen examples. Keep working on articles and plural nouns.",release:true});
  /* Pimchanok: Draft 1 went over time with a reason */
  await practiceRec("DEMO26","student6@demo.school","Ms. Sofia Garcia",{ago:1440,used1:2660,reason:"My laptop restarted for an update after 25 minutes, so I lost about 4 minutes.",
    e1:para(E6,2),e2:para(E6,4),ef:E6,gap2:600,gap3:700,atLimitText:para(E6,2).split(" ").slice(0,Math.round(para(E6,2).split(" ").length*0.85)).join(" "),p1:{activeSec:2380,typedChars:1090,deletes:120,away:1,awaySec:95,awayLog:[{at:iso(minAgo(1440)+25*60000),sec:95,closed:true}]},
    p2:{activeSec:2980,typedChars:1420,deletes:150},pf:{activeSec:3400,typedChars:1610,deletes:160,away:1,awaySec:95,awayLog:[{at:iso(minAgo(1440)+25*60000),sec:95,closed:true}]},
    hist:growth(para(E6,2),[6,12,18,24,32,40,44],1).concat([[640,2,para(E6,4)],[1350,3,E6]])});
  for(i=0;i<10;i++)await photos("DEMO26","student6@demo.school",[[minAgo(1440)+(i*4+1)*60000,"ok",face("#f6ece9","#8f2f5f","#f0cfae",i%3?3:-5)]]);
  /* Thanawat: final draft mostly pasted, left the page, writing extension, camera "away" */
  await practiceRec("DEMO26","student7@demo.school","Mr. Lucas Brown",{ago:600,used1:1860,e1:para(E7,3),e2:E7,ef:cp,gap2:120,gap3:30,
    p1:{activeSec:1500,typedChars:640,deletes:40},p2:{activeSec:1900,typedChars:760,deletes:44},
    pf:{activeSec:2010,pastes:1,pastedChars:cp.length-20,typedChars:790,deletes:46,away:6,awaySec:520,plugins:["Grammarly"],
      awayLog:[1,2,3,4,5,6].map(function(k){return {at:iso(minAgo(600)+(20+k*7)*60000),sec:40+k*20,closed:false};})},
    hist:growth(para(E7,3),[5,10,15,20,25,30],1).concat([[160,2,E7],[163,3,E7],[164,3,cp]])});
  await photos("DEMO26","student7@demo.school",[[minAgo(600)+60000,"ok",face("#e9eef6","#2f4f8f","#d9ad85")],[minAgo(600)+180000,"ok",empty("#e9eef6")],[minAgo(600)+300000,"away"],[minAgo(600)+420000,"away"],[minAgo(600)+540000,"ok",face("#e9eef6","#2f4f8f","#d9ad85",8)]]);
  /* Kamonchanok: exam over time and left full screen; late practice work */
  var es=minAgo(1440*1.5),eat=es+1990*1000,rec={email:"student4@demo.school",name:"Ms. Hana Kim",count:1,checks:[],drafts:[],timer:{start:es,limitSec:1800,extraSec:0},timeLog:[{at:iso(es),kind:"start"}],
    items:[{n:1,at:iso(eat),words:wcount(EX),essay:EX,feedback:null,usedSec:1990,limitSec:1800,extraSec:0,overSec:190,overReason:"I was checking my conclusion and did not see the timer.",
      process:proc({activeSec:1900,typedChars:1180,deletes:130,fsExits:2,fsSec:75,fsLog:[{at:iso(es+9*60000),sec:30},{at:iso(es+21*60000),sec:45}],away:2,awaySec:75}),aiGrade:Object.assign(await aiFb("EXAM27",EX),{at:iso(eat+30000),auto:true})}]};
  await putSub("EXAM27/student4@demo.school",rec);
  await gradeAtLimit(await assignments().get("EXAM27",{type:"json"}),"EXAM27","student4@demo.school",EX.split("\n\n").slice(0,3).join("\n\n"),"live",iso(es+1800000));
  await hists().setJSON("EXAM27/student4@demo.school",{snaps:growth(EX,[4,8,12,16,20,24,28,32],1).map(function(x){return {at:iso(es+x[0]*60000),s:1,w:wcount(x[2]),e:x[2]};})});
  for(i=0;i<8;i++)await photos("EXAM27","student4@demo.school",[[es+(i*4+1)*60000,"ok",face("#f3eef6","#6f2f8f","#efcaa6",i%2?4:-3)]]);
  await practiceRec("LATE28","student4@demo.school","Ms. Hana Kim",{ago:600,used1:2100,e1:para(LT,2),e2:para(LT,3),ef:LT,gap2:200,gap3:150,late:true,lateReason:"I was in the school science competition all day yesterday.",
    p1:{activeSec:2050,typedChars:900},p2:{activeSec:2600,typedChars:1180},pf:{activeSec:3100,typedChars:1330}});
  /* Daniel: a paragraph marked with the EngACE rubric */
  var PA="Learning to cook at home is a very useful skill for teenagers. First, cooking helps young people eat more healthily. When they cook, they can choose fresh vegetables and use less sugar and oil than fast food. Second, it saves money. A simple meal of rice, eggs and vegetables costs much less than food from a delivery app. Finally, cooking makes teenagers more independent. Students who can cook for themselves will find it easier to live alone when they go to university. For these reasons, every teenager should learn to cook a few simple dishes at home.";
  var PA1="Cooking at home is good for teenagers. First, it is healthy. They can use fresh vegetables and less oil. Second, it save money because food from delivery app is expensive. Also cooking is fun and my mother cook every day.";
  var pr=await practiceRec("PARA29","student5@demo.school","Mr. Daniel Lee",{ago:1440,used1:1000,e1:PA1,e2:para(PA,1).split(". ").slice(0,6).join(". ")+".",ef:PA,gap2:200,gap3:120,
    p1:{activeSec:980,typedChars:230},p2:{activeSec:1500,typedChars:420},pf:{activeSec:1900,typedChars:560}});
  pr.drafts[0].limitSec=1200;pr.timer.limitSec=1200;pr.outline=[{h:"Brainstorm",v:"healthy food, save money, independent; fresh vegetables, less oil; delivery app costs a lot"},{h:"Topic sentence",v:"Cooking at home is a useful skill for teenagers."},{h:"Major support 1 + detail",v:"Healthy: choose fresh vegetables, less sugar and oil"},{h:"Major support 2 + detail",v:"Saves money: rice, eggs, vegetables vs delivery app"},{h:"Concluding sentence",v:"Every teenager should learn a few simple dishes."}];pr.outlineAt=iso(minAgo(1440));await putSub("PARA29/student5@demo.school",pr);
  await call("/teacher/grade",{idToken:T,code:"PARA29",email:"student5@demo.school",n:1,bands:{content:"4",organization:"4",language:"3",mechanics:"4"},comment:"A well-organised paragraph with a clear topic sentence and specific examples. Try one or two more complex sentences.",release:true});
  await call("/teacher/gbsettings",{idToken:T,settings:{bandFull:9,bandZero:0,round:0.5,full:{DEMO26:10,EXAM27:10,LATE28:10,PARA29:10},over:{DEMO26:{every:5,pts:1,max:3},EXAM27:{every:5,pts:1,max:3}}}});
  FAST=false;
  demoSave(true);
})().catch(function(e){console.error("demo data",e);});
var realFetch=window.fetch.bind(window);
window.fetch=function(u,o){
  if(String(u).indexOf("/api/")===0)return READY.then(function(){return onRequest({env:ENV,request:new Request("https://demo.local"+u,{method:(o&&o.method)||"GET",headers:o&&o.headers,body:o&&o.body})});}).then(function(r){demoSave();return r;});
  return realFetch(u,o);
};
})();
