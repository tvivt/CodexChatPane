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
