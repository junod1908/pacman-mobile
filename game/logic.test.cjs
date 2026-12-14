// Actual game logic, exercised in a DOM-free VM. Run: node game/logic.test.cjs
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const DIRS = {left:[-1,0],right:[1,0],up:[0,-1],down:[0,1]};
const STEP = 1/120;
function load() {
  const calls = [], handlers = {};
  const ctx = new Proxy({}, {get:(o,k)=>o[k]??((...args)=>calls.push([k,...args])),set:(o,k,v)=>(o[k]=v,true)});
  const nodes = {};
  const node = s => nodes[s] ??= {textContent:'',innerHTML:'',dataset:{},setAttribute(){},addEventListener(k,f){handlers[s+':'+k]=f;},getBoundingClientRect:()=>({width:390,height:390*31/28}),getContext:()=>ctx};
  const window = {devicePixelRatio:1,addEventListener(k,f){handlers['window:'+k]=f;}};
  const expose = `window.__test = {maze,pac,get pellets(){return pellets},get ghosts(){return ghosts},moveActor,update,updateGhost,drawGhost,eatAtPac,queueDirection,startPlay,get fruitTimer(){return fruitTimer},get fruitIndex(){return fruitIndex},set eatenCount(v){eatenCount=v},set level(v){level=v},set mode(v){mode=v}};`;
  const source = fs.readFileSync(path.join(__dirname,'main.js'),'utf8').replace('  window.__pac = { get state()',expose+'window.__pac = { get state()');
  assert.ok(source.includes(expose),'test injection must expose actual game functions');
  vm.runInNewContext(source,{window,document:{querySelector:node,querySelectorAll:()=>[]},localStorage:{getItem:()=>0,setItem(){}},requestAnimationFrame(){},setTimeout(){},console});
  return {d:window.__test,window,calls,handlers};
}
function walkable(c){return !['#','X','-'].includes(c);}
function close(a,b,msg){assert.ok(Math.abs(a-b)<1e-6,`${msg}: ${a} vs ${b}`);}
function tick(d,seconds,fn=()=>d.update(STEP)){for(let i=0;i<Math.round(seconds/STEP);i++)fn();}
{
  const {d} = load();
  assert.equal(d.maze.length,31);assert.ok(d.maze.every(r=>r.length===28));
  const pellets=d.pellets.flat().filter(Boolean);assert.equal(pellets.length,244);
  const q=[[13,23]],seen=new Set(['13,23']);
  for(let i=0;i<q.length;i++){const [x,y]=q[i];for(const [dx,dy] of Object.values(DIRS)){let nx=x+dx,ny=y+dy;if(nx<0||nx>=28){if(y!==14)continue;nx=(nx+28)%28;}const key=`${nx},${ny}`;if(ny>=0&&ny<31&&walkable(d.maze[ny][nx])&&!seen.has(key)){seen.add(key);q.push([nx,ny]);}}}
  for(let y=0;y<31;y++)for(let x=0;x<28;x++)if(d.pellets[y][x])assert.ok(seen.has(`${x},${y}`),`unreachable pellet ${x},${y}`);
}
{
  const {d} = load();
  for(const speed of [4.68,6.5,6.89,7.5,7.875,9.425])for(const hz of [30,60,120,144]) {
    const p={x:13.5,y:29.5,dir:'left',queued:'left'};
    for(let i=0;i<hz;i++)d.moveActor(p,p.dir,speed,1/hz);
    close(p.x,13.5-speed,`speed ${speed} at ${hz}Hz`);close(p.y,29.5,'stays in lane');
  }
  // Traverse every straight corridor into its terminating wall at several fractional speeds.
  for(const speed of [6.5,7.875,9.425])for(let y=0;y<31;y++)for(let x=0;x<28;x++)if(walkable(d.maze[y][x])&&y!==14)for(const [dir,[dx,dy]] of Object.entries(DIRS)) {
    let endX=x,endY=y;
    while(d.maze[endY+dy]?.[endX+dx]!==undefined&&walkable(d.maze[endY+dy][endX+dx])){endX+=dx;endY+=dy;}
    const a={x:x+.5,y:y+.5,dir,queued:dir};
    d.moveActor(a,dir,speed,60);
    close(a.x,endX+.5,'wall x');close(a.y,endY+.5,'wall y');assert.equal(a.moving,false);
  }
  for(const dir of ['left','right']) {
    const p={x:dir==='left'?.5:27.5,y:14.5,dir,queued:dir};
    d.moveActor(p,dir,7.5,1/7.5);
    close(p.x,dir==='left'?27.5:.5,'tunnel wraps exactly one tile');
  }
  const p={x:13.5,y:23.5,dir:'left',queued:'up'};
  d.moveActor(p,p.dir,7.5,.25);assert.equal(p.dir,'up');close(p.x,12.5,'buffered turn waits for junction');assert.ok(p.y<23.5);
  const r={x:13.25,y:23.5,dir:'left',queued:'right'};d.moveActor(r,r.dir,7.5,STEP);assert.equal(r.dir,'right');assert.ok(r.x>13.25);
}
{
  const {d,window,calls,handlers}=load();
  tick(d,3);assert.equal(window.__pac.state.mode,'ready');close(d.pac.x,13.5,'READY waits for input');assert.equal(d.fruitTimer,0);
  d.ghosts.forEach(g=>{calls.length=0;d.drawGhost(g);assert.ok(calls.some(c=>c[0]==='arc'),`${g.name} visible in READY`);});
  handlers['#game:pointerup']();assert.equal(window.__pac.state.mode,'chase');tick(d,1);
  assert.ok(window.__pac.state.score>0);assert.ok(d.pac.x<10,'Pac moves after canvas tap');assert.equal(typeof window.__pac.state.state,'string');
}
{
  const {d}=load(), released = {};
  for(let i=0;i<5*120;i++)for(const g of d.ghosts){d.updateGhost(g,STEP);assert.ok(!['#','X'].includes(d.maze[Math.floor(g.y)][Math.floor(g.x)]),`${g.name} crossed wall`);if(g.state==='active'&&!(g.name in released))released[g.name]=(i+1)*STEP;}
  assert.equal(Object.keys(released).length,4);assert.ok(released.Pinky<released.Inky&&released.Inky<released.Clyde);assert.ok(released.Clyde<4);
  for(const level of [1,5])for(const mode of ['chase','frightened']){d.level=level;d.mode=mode;for(let i=0;i<30*120;i++)for(const g of d.ghosts){d.updateGhost(g,STEP);assert.ok(walkable(d.maze[Math.floor(g.y)][Math.floor(g.x)]),`${mode} ${g.name} crossed wall at ${g.x},${g.y}`);}}
  console.log('Ghosts active at seconds:',released);
}
{
  const {d}=load();
  for(const [x,y] of [[1.5,1.5],[26.5,1.5],[1.5,29.5],[26.5,29.5],[.5,14.5],[27.5,14.5],[12.5,23.5]]){
    const g={...d.ghosts[0],x,y,state:'eyes',dir:'left',eaten:true};
    for(let i=0;i<30*120&&g.state==='eyes';i++)d.updateGhost(g,STEP);
    assert.equal(g.state,'house',`eyes return from ${x},${y}`);close(g.x,13.5,'eyes house x');close(g.y,14.5,'eyes house y');
  }
}
{
  const {d}=load();d.mode='chase';d.ghosts.length=0;
  d.eatenCount=69;d.update(STEP);assert.equal(d.fruitTimer,0);
  d.eatenCount=70;d.update(STEP);assert.equal(d.fruitIndex,1);close(d.fruitTimer,9,'first fruit lasts 9s');
  tick(d,9);assert.equal(d.fruitTimer,0);
  d.eatenCount=169;d.update(STEP);assert.equal(d.fruitTimer,0);
  d.eatenCount=170;d.update(STEP);assert.equal(d.fruitIndex,2);close(d.fruitTimer,9,'second fruit lasts 9s');
  tick(d,9);assert.equal(d.fruitTimer,0);
}
console.log('PASS: classic maze connectivity, arbitrary-speed movement, walls, turns, tunnel, READY/tap, four ghosts, releases, eyes return, fruit, live debug hook');
