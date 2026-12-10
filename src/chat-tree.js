const validChatTreeId = value => typeof value === 'string' && /^[a-z0-9_-]{1,128}$/i.test(value);

export function readChatParents(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return new Map();
  const parents = new Map(Object.entries(value).filter(([child,parent])=>
    validChatTreeId(child) && validChatTreeId(parent) && child!==parent));
  const visited = new Set();
  for (const child of parents.keys()) {
    const path = new Set();
    for (let id=child; id && !visited.has(id); id=parents.get(id)) {
      if (path.has(id)) { parents.delete(id); break; }
      path.add(id);
    }
    for (const id of path) visited.add(id);
  }
  return parents;
}

export function chatTreeSelectionRoots(ids, parents) {
  const selected = new Set(ids), memo = new Map();
  return [...selected].filter(id=>{
    const path = [];
    let parent = parents.get(id);
    while (parent && !selected.has(parent) && !memo.has(parent)) {
      path.push(parent);
      parent = parents.get(parent);
    }
    const nested = selected.has(parent) || memo.get(parent) === true;
    for (const item of path) memo.set(item,nested);
    return !nested;
  });
}

export function chatTreeDescendants(ids, parents) {
  const children = new Map(), found = new Set(ids), pending = [...found];
  for (const [child,parent] of parents) {
    if (!children.has(parent)) children.set(parent,[]);
    children.get(parent).push(child);
  }
  while (pending.length) for (const child of children.get(pending.pop()) || []) {
    if (!found.has(child)) { found.add(child); pending.push(child); }
  }
  return found;
}

export function chatTreeProject(chat) {
  const id = chat?.projectMembership;
  return typeof id === 'string' && id && id !== 'synthetic:uncategorized' && id === chat.projectId ? id : '';
}

export function chatForest(rows, parents) {
  const nodes = new Map();
  for (const chat of rows) if (!nodes.has(chat.id)) nodes.set(chat.id,{chat,children:[],parent:null,order:nodes.size});
  const roots = [];
  for (const node of nodes.values()) {
    const parent = nodes.get(parents.get(node.chat.id)), project = chatTreeProject(node.chat);
    const attached = parent && node.chat.attachedParentId === parent.chat.id &&
      node.chat.projectId === parent.chat.projectId;
    if (parent && (attached || project && project === chatTreeProject(parent.chat))) {
      node.parent = parent;
      parent.children.push(node);
    } else roots.push(node);
  }
  return {roots,nodes};
}

export function chatFolderRoots(roots, compare = (a,b)=>a.order-b.order) {
  const folders = new Map(), active = new Map();
  const pending = roots.map(node=>[node,false]).reverse();
  while (pending.length) {
    const [node, done] = pending.pop(), folder = node.chat.folder || '';
    const count = active.get(folder) || 0;
    if (done) { active.set(folder,count-1); continue; }
    if (!count) {
      if (!folders.has(folder)) folders.set(folder,[]);
      folders.get(folder).push(node);
    }
    active.set(folder,count+1);
    pending.push([node,true]);
    for (let i=node.children.length-1;i>=0;i--) pending.push([node.children[i],false]);
  }
  for (const entries of folders.values()) entries.sort(compare);
  return folders;
}

export function* visibleChatBranches(roots, collapsed) {
  const pending = roots.map(node=>[node,0]).reverse();
  while (pending.length) {
    const [node,depth] = pending.pop(), open = node.children.length>0 && !collapsed(node);
    yield {node,depth,open};
    if (open) for (let i=node.children.length-1;i>=0;i--) pending.push([node.children[i],depth+1]);
  }
}
