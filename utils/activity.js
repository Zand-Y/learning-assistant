// 本地日期按日历推进，避免在夏令时切换当天把 24 小时当成一天。
(() => {
  LA.activityKey='activity.v1';
  LA.isRecordKey=key=>/^study\.v1\.[a-f0-9]{64}$/.test(key);
  LA.isDigest=id=>typeof id==='string' && /^[a-f0-9]{64}$/.test(id);
  const positive=n=>Number.isFinite(n) && n>0?n:0;
  const digest=async input=>(await LA.recordKey(JSON.stringify(input))).slice(9);
  LA.courseKey=async scope=>Array.isArray(scope) && scope[0] && scope[1]?digest(scope):null;
  LA.partKey=(scope,section)=>digest([scope,String(section)]);
  LA.recordLink=async(header,item,index)=>{
    const course=await LA.courseKey(header.scope);
    if (!course || !header.section) return null;
    return {course,part:await LA.partKey(header.scope,header.section),slot:index+1,format:item.kind};
  };
  LA.cleanLink=data=>{
    if (!LA.isDigest(data?.course) || !LA.isDigest(data.part) ||
        !Number.isSafeInteger(data.slot) || data.slot<1 || data.slot>10000) return null;
    const format=['视频','PDF','PPT','网页'].includes(data.format)?data.format:'文档';
    return {course:data.course,part:data.part,slot:data.slot,format};
  };
  const pad=n=>String(n).padStart(2,'0');
  LA.localDay=(at,offset=0)=>{
    const d=new Date(at);
    if (offset) d.setDate(d.getDate()+offset);
    return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  };
  // 合并后的增量才进入日统计，旧书签总时长不参与。按采样结束时刻向前切分跨日增量。
  LA.addActivity=(prior,at,seconds,course,now=Date.now())=>{
    const today=LA.localDay(now),first=LA.localDay(now,-29);
    const days={};
    for (const [date,bucket] of Object.entries(prior?.days||{})) {
      if (date>=first && date<=today) days[date]={...bucket};
    }
    let since=prior?.since && prior.since<=today?prior.since:today;
    const id=LA.isDigest(course)?course:'unlinked';
    let end=Math.min(at,now),remaining=positive(seconds);
    for (let n=0;n<30 && remaining>0;n++) {
      const midnight=new Date(end-1);
      midnight.setHours(0,0,0,0);
      const day=LA.localDay(midnight);
      if (day<first) break;
      const span=Math.min(remaining,(end-midnight.getTime())/1000);
      if (!(span>0)) break;
      const bucket=days[day]??={};
      bucket[id]=positive(bucket[id])+span;
      if(day<since) since=day;
      remaining-=span;
      end=midnight.getTime();
    }
    return {since,days};
  };
  LA.activitySummary=(records,activity,course,kind='all',now=Date.now())=>{
    const selected=records.filter(r=>!course || r.link?.course===course);
    const total=selected.reduce((sum,r)=>sum+(r.kind==='video'?positive(r.total):0),0);
    const days=Array.from({length:7},(_,i)=>{
      const day=LA.localDay(now,i-6);
      const bucket=activity?.days?.[day]||{};
      const seconds=!activity?.since || day<activity.since ? null : course?positive(bucket[course]):
        Object.values(bucket).reduce((sum,n)=>sum+positive(n),0);
      return {day,seconds};
    });
    const week=days.reduce((sum,d)=>sum+(d.seconds||0),0);
    const rows=selected.filter(r=>kind==='all'||r.kind===kind).sort((a,b)=>b.at-a.at||a.key.localeCompare(b.key));
    return {total,days,week,today:days[6].seconds,rows};
  };
})();
