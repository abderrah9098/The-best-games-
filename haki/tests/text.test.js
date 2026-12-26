const T=require('../text.js'),A=require('assert');
const n=x=>T.normalize(x,'ar');
A.equal(T.numberToArabic(2022),'ألفان واثنان وعشرون');A.equal(T.numberToArabic(88000),'ثمانية وثمانون ألف');A.equal(T.numberToArabic(1250000),'مليون ومئتان وخمسون ألف');A.equal(T.numberToArabic(0),'صفر');A.equal(T.numberToArabic(3000),'ثلاثة آلاف');
A.equal(n('فازت 2-1'),'فازت اثنان، واحد.');A.equal(n('بنسبة 95%.'),'بنسبة خمسة وتسعون بالمئة.');A.equal(n('٣ كتب و ١٢ قلما'),'ثلاثة كتب واثنا عشر قلما.');A.equal(n('88,000 متفرج'),'ثمانية وثمانون ألف متفرج.');A.equal(n('الثمن 3.5$'),'الثمن ثلاثة فاصلة خمسة دولار.');A.equal(n('😀 !!'),'');A.equal(n('مرحبا 😀'),'مرحبا.');A.equal(n('هاتف 0612'),'هاتف صفر ستة واحد اثنان.');
A.equal(T.normalize('In 2022, 12% up','en'),'In 2022, 12% up.');
let s=T.split('مرحبا بك. كيف حالك؟ الثمن 3.5 درهم فقط!\nفقرة ثانية');A.equal(s.map(x=>x.text).join('|').replace(/\s/g,''),'مرحبابك.كيفحالك؟الثمن3.5درهمفقط!|فقرةثانية'.replace(/\s/g,''));
const long='كلمة '.repeat(300);A(T.split(long).every(x=>x.text.length<=180));A.equal(T.split(long).map(x=>x.text).join(' '),long.trim());
A.deepEqual(T.split('  \n '),[]);
const w=T.wordTimes('أهلا بكم، يا أصدقاء.','',1,3,'ar');A.equal(w.length,4);A(Math.abs(w[3].e-3)<1e-9&&w[0].s===1);A.match(T.srt(w),/^1\n00:00:01,000 --> /);console.log(T.srt(w));console.log('text tests pass')
