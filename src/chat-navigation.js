export function createChatNavigation({open, changed = () => {}}) {
  let ids=[], position=-1, busy=false, pending=0, queue=Promise.resolve(), revision=0;
  function invalidate() { const request=++revision; return ()=>request===revision; }
  function snapshot() {
    return {ids:[...ids],position,busy,back:ids[position-1]||null,forward:ids[position+1]||null};
  }
  function visit(id, direction = 0) {
    const isCurrent=invalidate();
    const run=async()=>{
      const next=position+direction;
      const target=direction?ids[next]:id;
      if (!target) return false;
      busy=true;changed(snapshot());
      try {
        if (await open(target,Boolean(direction),isCurrent) === false) return false;
        if (direction) position=next;
        else if (ids[position]!==target) { ids=ids.slice(0,position+1);ids.push(target);position=ids.length-1; }
        return true;
      } finally { busy=false;changed(snapshot()); }
    };
    const job=(pending++ ? queue.then(run) : run()).finally(()=>pending--);
    queue=job.catch(()=>{});
    return job;
  }
  return {snapshot,invalidate,open:id=>visit(id),go:offset=>visit(null,offset),back:()=>visit(null,-1),forward:()=>visit(null,1)};
}

export function createDesktopFollowGate(now = Date.now) {
  const pending = new Map();
  let desktopId = '', lastEvent = '', revision = 0;
  function expire(time) {
    for (const [id, request] of pending) {
      if (time-request.at>=30_000) pending.delete(id);
    }
  }
  return {
    get revision() { return revision; },
    request(id) {
      const at=now();
      expire(at);
      const request={at};
      pending.set(id,request);
      revision++;
      return () => { if (pending.get(id)===request) pending.delete(id); };
    },
    observe(event,id) {
      if (event===lastEvent) return false;
      lastEvent=event;
      expire(now());
      const matched=pending.get(id);
      const at=Number(event.split(':').at(-1))/1e6;
      if (matched && (!Number.isFinite(at)||at>=matched.at)) {
        pending.delete(id);
        desktopId=id;
        return false;
      }
      if (matched || id===desktopId || [...pending.values()].some(request=>Number.isFinite(at)&&at<request.at)) return false;
      desktopId=id;
      return true;
    }
  };
}
