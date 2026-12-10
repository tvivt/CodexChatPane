export function modelRequestActive(chat) {
  return Boolean(chat.working && !['completed','failed','interrupted'].includes(chat.executionStatus)
    && !(chat.generation?.turnId===chat.turnId && ['tool','compacting','idle','user'].includes(chat.generation?.phase)));
}

export function turnLatestRequest(data, turnId) {
  if(!turnId)return null;
  const turn=data?.turns?.find(turn=>turn.turnId===turnId);
  return turn?.latestRequest!==undefined?turn.latestRequest:turn&&turnId===data.latestTurnId?data.latestRequest:null;
}

export function tooltipRequestSpeeds(latest, previous) {
  const valid = values => values.every(value => Number.isFinite(value) && value >= 0);
  const current = [latest?.requestSpeed, latest?.tokenSpeed];
  if (valid(current)) return current;
  const prior = [previous?.latestRequestSpeed, previous?.latestTokenSpeed];
  return valid(prior) ? prior : [null, null];
}

export function chatSpeedActive(chat) {
  return Boolean(chat.working && !['completed','failed','interrupted'].includes(chat.executionStatus)
    && !(chat.generation?.turnId===chat.turnId && chat.generation?.phase==='user'));
}

export function currentRequestSpeed(chat, data) {
  const speed=chat.turnId?data?.turns?.find(turn=>turn.turnId===chat.turnId)?.recentRequestSpeed:null;
  return Number.isFinite(speed)&&speed>=0?speed:null;
}

export function countActiveSpeedAgents(agents) {
  const byId = new Map(agents.map(agent => [agent.id,agent]));
  const counts = new Map();
  for (const agent of byId.values()) {
    if (!chatSpeedActive(agent)) continue;
    const seen = new Set([agent.id]);
    let parent = agent.parentId;
    while (byId.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      parent = byId.get(parent).parentId;
    }
    if (parent && !seen.has(parent)) counts.set(parent,(counts.get(parent)||0)+1);
  }
  return counts;
}

export function aggregateRequestSpeed(chats,snapshots) {
  const unique=new Map(chats.map(chat=>[chat.id,chat]));
  const entries=[];
  let speed=0,covered=0,agents=0;
  for (const chat of unique.values()) {
    if (!chatSpeedActive(chat)) continue;
    const value=currentRequestSpeed(chat,snapshots.get(chat.id));
    entries.push({chat,speed:value});
    if (chat.parentId) agents++;
    if (value!==null) {speed+=value;covered++;}
  }
  return {speed:entries.length&&!covered?null:speed,active:entries.length,covered,agents,entries};
}
