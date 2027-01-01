export type FlowItem = {id:number;source:string;score:number|null;decision:string;stage:string|null};
const colors = ["#4f78df","#14ad93","#9360dc","#ea9951","#db617a","#0ea5c6","#848baa"];
const bands = ["80–100","60–79","50–59","Below 50","Unscored"];
const sources = new Map(Object.entries({
  jobtech:"Platsbanken",manual:"Manual",greenhouse:"Greenhouse",lever:"Lever",remotive:"Remotive",arbeitnow:"Arbeitnow",
}));
const decisions = ["Applied","In progress","Saved","Qualified","Needs review","Unverified","Skipped","Dismissed","Other"];
const outcomes = ["Accepted","Offer","Final interview","Technical interview","Screening","Recruiter reply","Awaiting reply","No response","Withdrawn","Rejected"];
function route(j:FlowItem) {
  const score = j.score;
  const band = score===null ? 4 : score>=80 ? 0 : score>=60 ? 1 : score>=50 ? 2 : 3;
  return [sources.get(j.source) ?? "Other source",bands[band],j.decision,j.stage==="Applied" ? "Awaiting reply" : j.stage];
}
type Node = {key:string;label:string;ids:number[];x:number;y:number;height:number;color:string};
type Edge = {key:string;label:string;ids:number[];path:string;color:string;from:string;to:string};

// Every job traverses three columns. Only confirmed applications continue to a recruitment stage.
export function layoutFlow(items:FlowItem[]) {
  const columns = [Array.from(sources.values()).concat("Other source"),bands,decisions,outcomes];
  const paths = items.map(j=>({id:j.id,labels:route(j)}));
  const groups = columns.map((labels,i)=>labels.flatMap((label,k)=>{
    const ids = paths.filter(p=>p.labels[i]===label).map(p=>p.id);
    return ids.length ? [{key:i+"-"+k,label,ids,color:colors[k%colors.length]}] : [];
  }));
  const gap = 48;
  const height = 220 + gap*Math.max(...groups.map(g=>g.length),1);
  const unit = 220/Math.max(1,items.length);
  const nodes:Node[][] = groups.map((group,i)=>{
    const used = group.reduce((sum,n)=>sum+unit*n.ids.length,0)+gap*(group.length-1);
    let y = (height-used)/2;
    return group.map(n=>{
      const h = n.ids.length*unit;
      const node = {...n,x:142+i*213,y,height:h};
      y+=h+gap;
      return node;
    });
  });
  const edges:Edge[] = [];
  for (let i=0;i<3;i++) {
    const incoming = nodes[i+1].map(n=>n.y);
    for (const left of nodes[i]) {
      let a = left.y;
      const members = new Set(left.ids);
      nodes[i+1].forEach((right,k)=>{
        const ids = right.ids.filter(id=>members.has(id));
        if (!ids.length) return;
        const b = incoming[k], h = unit*ids.length, x = left.x+12, end = right.x, mid = (x+end)/2;
        edges.push({ids,key:left.key+"_"+right.key,from:left.key,to:right.key,color:right.color,
          label:left.label+" → "+right.label,
          path:["M",x,a,"C",mid,a,mid,b,end,b,"v",h,"C",mid,b+h,mid,a+h,x,a+h,"Z"].join(" ")});
        a+=h;
        incoming[k]+=h;
      });
    }
  }
  return {nodes,edges,height};
}
