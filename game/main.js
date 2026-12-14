/* Midnight Maze — one-file canvas game. Simulation uses a fixed 1/120 s step. */
(() => {
  'use strict';

  const COLS = 28, ROWS = 31, TILE = 16, STEP = 1 / 120;
  const SPEED = 7.5, GHOST_SPEED = 6.5, FRIGHT_TIME = 7.5;
  const DIRS = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] };
  const canvas = document.querySelector('#game'), ctx = canvas.getContext('2d', { alpha: false });
  const ui = { score: document.querySelector('#score'), high: document.querySelector('#high'), level: document.querySelector('#level'), lives: document.querySelector('#lives'), toast: document.querySelector('#toast'), pause: document.querySelector('#pause'), mute: document.querySelector('#mute') };

  // Classic 28x31 maze. X is exterior void; spaces are pellet-free central lanes.
  const maze = [
    '############################',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#o####.#####.##.#####.####o#',
    '#.####.#####.##.#####.####.#',
    '#..........................#',
    '#.####.##.########.##.####.#',
    '#.####.##.########.##.####.#',
    '#......##....##....##......#',
    '######.##### ## #####.######',
    'XXXXX#.##### ## #####.#XXXXX',
    'XXXXX#.##          ##.#XXXXX',
    'XXXXX#.## ###--### ##.#XXXXX',
    '######.## #      # ##.######',
    '      .   #      #   .      ',
    '######.## #      # ##.######',
    'XXXXX#.## ######## ##.#XXXXX',
    'XXXXX#.##          ##.#XXXXX',
    'XXXXX#.## ######## ##.#XXXXX',
    '######.## ######## ##.######',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#.####.#####.##.#####.####.#',
    '#o..##.......  .......##..o#',
    '###.##.##.########.##.##.###',
    '###.##.##.########.##.##.###',
    '#......##....##....##......#',
    '#.##########.##.##########.#',
    '#.##########.##.##########.#',
    '#..........................#',
    '############################',
  ].map(row=>row.split(''));
  if(maze.length!==ROWS||maze.some(row=>row.length!==COLS)) throw new Error('Invalid maze dimensions');

  let pellets = [], pelletCount = 0;
  const pac = { x: 13.5, y: 23.5, dir: 'left', queued: 'left', moving: true, mouth: 0 };
  const spawn = { x: 13.5, y: 23.5 };
  const ghostSpecs = [
    { name:'Blinky', color:'#ff4058', start:{x:13.5,y:11.5}, release:0 },
    { name:'Pinky', color:'#ff8bd7', start:{x:13.5,y:14.5}, release:.7 },
    { name:'Inky', color:'#47e7f2', start:{x:11.5,y:14.5}, release:1.7 },
    { name:'Clyde', color:'#ffad45', start:{x:15.5,y:14.5}, release:2.7 }
  ];
  let ghosts = [], score = 0, lives = 3, level = 1, high = 0;
  try { high = Number(localStorage.getItem('midnightPacHigh') || 0); } catch (_) {}
  let mode = 'ready', wave = 0, waveClock = 0, fright = 0, combo = 0, elapsed = 0;
  let readyTimer = 0, deathTimer = 0, clearTimer = 0, fruitTimer = 0, fruitIndex = 0;
  let paused = false, muted = false, audio = null, wakaClock = 0;
  let shake = 0, shakeTime = 0, hitStop = 0, popups = [], particles = [];

  let eatenCount = 0;
  function rebuildPellets() {
    pellets = Array.from({length:ROWS},(_,y)=>Array.from({length:COLS},(_,x)=> {
      return maze[y][x]==='.'||maze[y][x]==='o'?maze[y][x]:'';
    }));
    pelletCount = pellets.flat().filter(Boolean).length; eatenCount=0;
  }
  function resetActors() {
    Object.assign(pac, {x:spawn.x,y:spawn.y,dir:'left',queued:'left',moving:true,mouth:0});
    ghosts = ghostSpecs.map((s,i)=>({ ...s, x:s.start.x, y:s.start.y, dir:i===0?'left':'up', state:i===0?'active':'house', eaten:false, houseTime:0, think:0 }));
  }
  function newGame() {
    score=0; lives=3; level=1; wave=0; waveClock=0; fright=0; combo=0; fruitIndex=0; fruitTimer=0;
    rebuildPellets(); resetActors(); mode='ready'; readyTimer=0; paused=false; updateHud(); showToast('READY!', 'TAP OR PRESS SPACE');
  }
  rebuildPellets(); resetActors();

  function center(n) { return Math.abs(n - (Math.floor(n) + .5)) < 1e-8; }
  function tileOf(v) { return Math.floor(v); }
  function canMove(x,y,dir,ghost=false) {
    const [dx,dy]=DIRS[dir], cx=tileOf(x), cy=tileOf(y);
    let tx=cx+dx, ty=cy+dy;
    if (ty<0||ty>=ROWS) return false;
    if ((tx<0||tx>=COLS) && (cy!==14||dy!==0)) return false;
    if(tx<0||tx>=COLS) return true;
    const cell=maze[ty][tx];
    if(cell==='#'||cell==='X') return false;
    if(cell==='-' && !ghost) return false;
    return true;
  }
  function moveActor(actor,dir,speed,dt,ghost=false,onCenter=null) {
    if(!dir) return;
    let distance=speed*dt;
    if(actor.queued&&DIRS[actor.queued][0]===-DIRS[dir][0]&&DIRS[actor.queued][1]===-DIRS[dir][1]) dir=actor.queued;
    // Integrate in tile units, stopping at each center to turn or test the next cell.
    // No per-frame recentering: the old 0.085 tolerance exceeded the 0.041-tile step.
    while(distance>1e-8) {
      if(center(actor.x)&&center(actor.y)) {
        actor.x=Math.floor(actor.x)+.5; actor.y=Math.floor(actor.y)+.5;
        if(actor.queued&&actor.queued!==dir&&canMove(actor.x,actor.y,actor.queued,ghost)) dir=actor.queued;
        if(onCenter) dir=onCenter(actor,dir)||dir;
        if(!canMove(actor.x,actor.y,dir,ghost)){actor.moving=false;actor.dir=dir;return;}
      }
      const [dx,dy]=DIRS[dir];
      const nextX=dx>0?Math.floor(actor.x-.5+1e-8)+1.5:dx<0?Math.ceil(actor.x-.5-1e-8)-.5:actor.x;
      const nextY=dy>0?Math.floor(actor.y-.5+1e-8)+1.5:dy<0?Math.ceil(actor.y-.5-1e-8)-.5:actor.y;
      const toCenter=Math.abs(dx?nextX-actor.x:nextY-actor.y);
      const step=Math.min(distance,toCenter);
      actor.x+=dx*step; actor.y+=dy*step; distance-=step;
      if(Math.abs(actor.x)<1e-8) actor.x=0;
      if(Math.abs(actor.y)<1e-8) actor.y=0;
      if(center(actor.x)&&center(actor.y)) {
        actor.x=Math.floor(actor.x)+.5; actor.y=Math.floor(actor.y)+.5;
        if(actor.x<0) actor.x=COLS-.5;
        else if(actor.x>=COLS) actor.x=.5;
      }
      if(step<1e-8) break;
    }
    actor.moving=true; actor.dir=dir;
  }
  function queueDirection(dir) {
    if (!DIRS[dir]) return;
    unlockAudio();
    if(mode==='gameover') newGame();
    pac.queued=dir;
    if(mode==='ready') startPlay();
  }
  function startPlay() { if(mode==='ready'){mode='chase';paused=false;hideToast();} }

  function setScore(value) {
    score += value;
    if (score > high) { high=score; try { localStorage.setItem('midnightPacHigh', String(high)); } catch (_) {} }
    updateHud();
  }
  function updateHud() {
    ui.score.textContent=String(score).padStart(5,'0'); ui.high.textContent=String(high).padStart(5,'0');
    ui.level.textContent=String(level).padStart(2,'0'); ui.lives.textContent=Array.from({length:Math.max(0,lives)},()=> '●').join(' ') || '—'; ui.lives.setAttribute('aria-label',`${lives} lives`);
  }
  function showToast(title,sub='') { ui.toast.innerHTML=`${title}${sub?`<small>${sub}</small>`:''}`; }
  function hideToast() { ui.toast.textContent=''; }

  function unlockAudio() {
    if (!audio) { try { audio=new (window.AudioContext||window.webkitAudioContext)(); } catch (_) { audio=null; } }
    if (audio?.state==='suspended') audio.resume();
  }
  function beep(freq=440,duration=.06,type='square',volume=.025) {
    if (muted||!audio) return;
    const osc=audio.createOscillator(), gain=audio.createGain(); osc.type=type; osc.frequency.setValueAtTime(freq,audio.currentTime);
    gain.gain.setValueAtTime(volume,audio.currentTime); gain.gain.exponentialRampToValueAtTime(.001,audio.currentTime+duration);
    osc.connect(gain); gain.connect(audio.destination); osc.start(); osc.stop(audio.currentTime+duration);
  }
  function sound(name) {
    if (name==='waka') { beep(420,.045,'square',.018); beep(270,.04,'square',.012); }
    if (name==='power') { beep(260,.18,'triangle',.035); setTimeout(()=>beep(510,.22,'triangle',.025),90); }
    if (name==='eat') { beep(720,.07,'square',.035); setTimeout(()=>beep(980,.09,'square',.025),45); }
    if (name==='death') { [440,370,310,240].forEach((f,i)=>setTimeout(()=>beep(f,.16,'sawtooth',.025),i*120)); }
    if (name==='fruit') beep(880,.12,'triangle',.03);
  }
  function feedback(kind,x,y) {
    if (kind==='pellet') { popups.push({x,y,text:'+10',life:.45}); }
    if (kind==='power') { shake=Math.min(1,shake+.22); shakeTime=.28; hitStop=Math.max(hitStop,.035); burst(x,y,'#fff27a',10); }
    if (kind==='ghost') { shake=Math.min(1,shake+.38); shakeTime=.34; hitStop=Math.max(hitStop,.055); burst(x,y,'#69e8ff',14); popups.push({x,y,text:String(200*Math.pow(2,combo-1)),life:.8}); }
    if (kind==='death') { shake=Math.min(1,shake+.72); shakeTime=.55; burst(x,y,'#ffe34f',18); }
  }
  function burst(x,y,color,n) { for(let i=0;i<n;i++){const a=Math.random()*Math.PI*2,s=16+Math.random()*50;particles.push({x:x*TILE,y:y*TILE,vx:Math.cos(a)*s,vy:Math.sin(a)*s,life:.35+Math.random()*.3,color});} }

  function targetFor(g) {
    const px=tileOf(pac.x), py=tileOf(pac.y), pdir=DIRS[pac.dir]||[0,0];
    if (mode==='frightened') return {x:Math.random()*COLS,y:Math.random()*ROWS};
    if (mode==='scatter') return {x:g.name==='Clyde'?1:COLS-2,y:1};
    if (g.name==='Blinky') return {x:px,y:py};
    if (g.name==='Pinky') return {x:px+pdir[0]*4,y:py+pdir[1]*4};
    if (g.name==='Inky') {
      const b=ghosts[0], vx=px+pdir[0]*2-tileOf(b.x), vy=py+pdir[1]*2-tileOf(b.y);
      return {x:px+pdir[0]*2+vx,y:py+pdir[1]*2+vy};
    }
    return Math.hypot(g.x-pac.x,g.y-pac.y)>6?{x:px,y:py}:{x:COLS-2,y:ROWS-2};
  }
  function chooseGhostDir(g) {
    const reverse={left:'right',right:'left',up:'down',down:'up'};
    // Returning eyes use a shortest path through the gate, so corners cannot trap them.
    if(g.state==='eyes') {
      const q=[{x:tileOf(g.x),y:tileOf(g.y),first:null}], seen=new Set();
      for(let i=0;i<q.length;i++) {
        const n=q[i], key=`${n.x},${n.y}`;
        if(seen.has(key)) continue;
        seen.add(key);
        if(n.x===13&&n.y===14) return n.first||'up';
        for(const d of Object.keys(DIRS)) if(canMove(n.x+.5,n.y+.5,d,true)) {
          const [dx,dy]=DIRS[d];
          q.push({x:(n.x+dx+COLS)%COLS,y:n.y+dy,first:n.first||d});
        }
      }
    }
    const options=Object.keys(DIRS).filter(d=>d!==reverse[g.dir]&&canMove(g.x,g.y,d,false));
    if(!options.length) return reverse[g.dir];
    if(mode==='frightened') return options[Math.floor(Math.random()*options.length)];
    const target=targetFor(g);
    options.sort((a,b)=>distanceAfter(a)-distanceAfter(b));
    function distanceAfter(d){const [dx,dy]=DIRS[d];return (g.x+dx-target.x)**2+(g.y+dy-target.y)**2;}
    return options[0];
  }
  function updateGhost(g,dt) {
    if(g.state==='house') {
      g.houseTime+=dt;
      if(g.houseTime<g.release) return;
      g.state='exiting';
    }
    if(g.state==='exiting') {
      // Script the short route inside the house; normal AI starts above the door.
      let distance=GHOST_SPEED*dt;
      const dx=13.5-g.x, horizontal=Math.min(distance,Math.abs(dx));
      g.x+=Math.sign(dx)*horizontal; distance-=horizontal;g.dir=horizontal?'right':'up';
      if(Math.abs(g.x-13.5)<1e-8){g.y=Math.max(11.5,g.y-distance);g.dir='up';}
      if(g.y<=11.5){g.state='active';g.dir='left';}
      return;
    }
    if(g.state==='eyes'&&Math.hypot(g.x-13.5,g.y-14.5)<.06) {
      g.state='house';g.houseTime=0;g.release=1.1;g.x=13.5;g.y=14.5;g.eaten=false;return;
    }
    const eyes=g.state==='eyes';
    const speed=eyes?GHOST_SPEED*1.45:GHOST_SPEED*(mode==='frightened'?.72:1)*(level>3?1.06:1);
    moveActor(g,g.dir,speed,dt,eyes,(actor)=>chooseGhostDir(actor));
  }
  function eatAtPac() {
    const tx=tileOf(pac.x),ty=tileOf(pac.y), p=pellets[ty]?.[tx];
    if (p) {
      pellets[ty][tx]=''; pelletCount--; eatenCount++;
      if(p==='o') {setScore(50);mode='frightened';fright=Math.max(2.6,FRIGHT_TIME-(level-1)*.55);combo=0;waveClock=0; ghosts.forEach(g=>{if(g.state==='active'&&!g.eaten)g.dir=({left:'right',right:'left',up:'down',down:'up'})[g.dir];});sound('power');feedback('power',pac.x,pac.y);}
      else {setScore(10);if(wakaClock<=0){sound('waka');wakaClock=.15;}feedback('pellet',pac.x,pac.y);}
      if(pelletCount<=0) { mode='clear';clearTimer=1.5;showToast('MAZE CLEAR!'); }
    }
    if(fruitTimer>0&&Math.hypot(pac.x-13.5,pac.y-17.5)<.65){fruitTimer=0;setScore(level===1?100:300);sound('fruit');feedback('power',13.5,17.5);}
  }
  function collisions() {
    for(const g of ghosts) if(g.state==='active'&&Math.hypot(g.x-pac.x,g.y-pac.y)<.58) {
      if(mode==='frightened') {combo++;g.state='eyes';g.eaten=true;setScore(200*Math.pow(2,combo-1));sound('eat');feedback('ghost',g.x,g.y);}
      else if(mode==='chase'||mode==='scatter') { loseLife(); return; }
    }
  }
  function loseLife() {
    lives--; updateHud(); mode='death';deathTimer=1.2;sound('death');feedback('death',pac.x,pac.y);showToast('');
  }
  function startNextLevel() {
    level++; rebuildPellets();resetActors();mode='ready';readyTimer=0;wave=0;waveClock=0;fright=0;fruitIndex=0;fruitTimer=0;
    showToast('READY!',`LEVEL ${level}`);updateHud();
  }
  function update(dt) {
    elapsed+=dt; wakaClock-=dt;
    if(shakeTime>0){shakeTime-=dt;shake=Math.max(0,shake-dt*1.7);}
    if(hitStop>0){hitStop-=dt;return;}
    popups.forEach(p=>{p.life-=dt;p.y-=dt*1.5;});popups=popups.filter(p=>p.life>0);
    particles.forEach(p=>{p.life-=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;p.vx*=.96;p.vy*=.96;});particles=particles.filter(p=>p.life>0);
    if(paused)return;
    if(mode==='ready') return;
    if(mode==='death'){deathTimer-=dt;if(deathTimer<=0){if(lives<=0){mode='gameover';showToast('GAME OVER','TAP OR PRESS SPACE');}else{resetActors();mode='ready';readyTimer=.8;showToast('READY!');}}return;}
    if(mode==='clear'){clearTimer-=dt;if(clearTimer<=0)startNextLevel();return;}
    if(mode==='gameover')return;
    if(mode==='chase'||mode==='scatter'){
      const durations=[7,20,7,20,5,20,5,999];waveClock+=dt;
      if(waveClock>=durations[Math.min(wave,7)]){wave++;waveClock=0;mode=wave%2===0?'chase':'scatter';}
    }
    if(mode==='frightened'){fright-=dt;if(fright<=0){mode=wave%2===0?'chase':'scatter';combo=0;}}
    if(fruitIndex<2&&eatenCount>=(fruitIndex===0?70:170)) {fruitIndex++;fruitTimer=9;}
    else if(fruitTimer>0) fruitTimer=Math.max(0,fruitTimer-dt);
    pac.mouth+=dt*12;
    moveActor(pac,pac.dir,SPEED*(level>4?1.05:1),dt,false);
    eatAtPac();
    for(const g of ghosts)updateGhost(g,dt);
    collisions();
  }

  function drawMaze() {
    ctx.fillStyle='#080d29';ctx.fillRect(0,0,COLS*TILE,ROWS*TILE);
    // Build continuous outlines around connected wall shapes. Shared edges disappear,
    // leaving readable corridors and a classic double-line neon maze treatment.
    ctx.lineWidth=1.55;ctx.strokeStyle='#315cff';ctx.shadowColor='#1747ff';ctx.shadowBlur=4;
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++)if(maze[y][x]==='#'){
      const px=x*TILE,py=y*TILE;
      ctx.fillStyle='#101c50';ctx.fillRect(px,py,TILE,TILE);
      ctx.beginPath();
      if(y===0||maze[y-1][x]!=='#'){ctx.moveTo(px,py);ctx.lineTo(px+TILE,py);}
      if(x===COLS-1||maze[y][x+1]!=='#'){ctx.moveTo(px+TILE,py);ctx.lineTo(px+TILE,py+TILE);}
      if(y===ROWS-1||maze[y+1][x]!=='#'){ctx.moveTo(px+TILE,py+TILE);ctx.lineTo(px,py+TILE);}
      if(x===0||maze[y][x-1]!=='#'){ctx.moveTo(px,py+TILE);ctx.lineTo(px,py);}
      ctx.stroke();
    }
    ctx.shadowBlur=0;
    ctx.fillStyle='#211532';ctx.fillRect(11*TILE,13*TILE,6*TILE,3*TILE);
    ctx.strokeStyle='#ff9de4';ctx.lineWidth=2.2;ctx.beginPath();ctx.moveTo(13*TILE+1,12*TILE+8);ctx.lineTo(15*TILE-1,12*TILE+8);ctx.stroke();
    // Pellets sit on lane centers; power dots pulse gently.
    const pulse=.75+.25*Math.sin(elapsed*7);
    for(let y=0;y<ROWS;y++)for(let x=0;x<COLS;x++){
      const p=pellets[y][x];if(!p)continue;ctx.beginPath();ctx.fillStyle=p==='o'?'#fff2a8':'#ffd99a';
      const r=p==='o'?3.4*pulse:1.55;ctx.arc(x*TILE+8,y*TILE+8,r,0,Math.PI*2);ctx.fill();
      if(p==='o'){ctx.shadowColor='#ffe47a';ctx.shadowBlur=8;ctx.fill();ctx.shadowBlur=0;}
    }
    if(fruitTimer>0){ctx.font='13px system-ui';ctx.textAlign='center';ctx.fillStyle='#ff506b';ctx.fillText(level===1?'🍒':'🍓',13.5*TILE,17.5*TILE+5);}
  }
  function drawPac() {
    if(mode==='death'){
      const k=1-Math.max(0,deathTimer)/1.2, r=7.2*(1-k);
      ctx.fillStyle='#ffe34f';ctx.beginPath();ctx.arc(pac.x*TILE,pac.y*TILE,r,0,Math.PI*2);ctx.fill();return;
    }
    const a=DIRS[pac.dir], angle=Math.atan2(a[1],a[0]), mouth=(.12+.24*(.5+.5*Math.sin(pac.mouth*2)));
    const x=pac.x*TILE,y=pac.y*TILE,r=7.1;
    ctx.fillStyle='#ffe34f';ctx.shadowColor='#ffce2e';ctx.shadowBlur=9;ctx.beginPath();ctx.moveTo(x,y);ctx.arc(x,y,r,angle+mouth,angle+Math.PI*2-mouth);ctx.closePath();ctx.fill();ctx.shadowBlur=0;
  }
  function drawGhost(g) {
    const x=g.x*TILE,y=g.y*TILE,r=7;
    if(g.state==='eyes'){
      for(const off of [-2.7,2.7]){ctx.fillStyle='#fff';ctx.beginPath();ctx.ellipse(x+off,y-1,2.5,3.2,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#287bff';ctx.beginPath();ctx.arc(x+off+(g.dir==='left'?-1:1),y,1.1,0,Math.PI*2);ctx.fill();}return;
    }
    const frightened=mode==='frightened', flash=fright<1.8&&Math.floor(elapsed*8)%2===0;
    const color=frightened?(flash?'#f7f7ff':'#2479ff'):g.color;
    ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=frightened?6:5;ctx.beginPath();ctx.arc(x,y-1,r,Math.PI,0);ctx.lineTo(x+r,y+6);
    for(let i=0;i<3;i++)ctx.quadraticCurveTo(x+r-(i+0.5)*r*2/3,y+3,x+r-(i+1)*r*2/3,y+6);
    ctx.lineTo(x-r,y-1);ctx.fill();ctx.shadowBlur=0;
    if(frightened){ctx.fillStyle=flash?'#f45d85':'#fff';ctx.beginPath();ctx.arc(x-2.6,y-1,1,0,7);ctx.arc(x+2.6,y-1,1,0,7);ctx.fill();return;}
    for(const off of [-2.8,2.8]){ctx.fillStyle='#fff';ctx.beginPath();ctx.ellipse(x+off,y-1,2.35,3,0,0,Math.PI*2);ctx.fill();ctx.fillStyle='#1745b5';const d=DIRS[g.dir]||[0,0];ctx.beginPath();ctx.arc(x+off+d[0]*1.2,y-1+d[1]*1.2,1.15,0,Math.PI*2);ctx.fill();}
  }
  function draw() {
    const dpr=Math.min(window.devicePixelRatio||1,3), rect=canvas.getBoundingClientRect(), w=Math.max(1,Math.round(rect.width*dpr)),h=Math.max(1,Math.round(rect.height*dpr));
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
    ctx.setTransform(w/(COLS*TILE),0,0,h/(ROWS*TILE),0,0);
    ctx.save();if(shake>0){const amount=shake*1.4;ctx.translate(Math.sin(elapsed*43)*amount,Math.cos(elapsed*37)*amount);}
    drawMaze();ghosts.forEach(drawGhost);drawPac();
    for(const p of particles){ctx.globalAlpha=Math.max(0,p.life/.6);ctx.fillStyle=p.color;ctx.beginPath();ctx.arc(p.x,p.y,1.4,0,7);ctx.fill();}ctx.globalAlpha=1;
    ctx.textAlign='center';ctx.font='bold 8px system-ui';for(const p of popups){ctx.globalAlpha=Math.min(1,p.life*3);ctx.fillStyle='#fff3a0';ctx.fillText(p.text,p.x*TILE,p.y*TILE-7);}ctx.globalAlpha=1;
    if(paused){ctx.fillStyle='#05091cc9';ctx.fillRect(0,0,COLS*TILE,ROWS*TILE);ctx.fillStyle='#fff';ctx.textAlign='center';ctx.font='bold 22px system-ui';ctx.fillText('PAUSED',COLS*TILE/2,ROWS*TILE/2);ctx.font='9px system-ui';ctx.fillStyle='#afbbdf';ctx.fillText('TAP PAUSE TO RESUME',COLS*TILE/2,ROWS*TILE/2+20);}
    ctx.restore();
  }
  let last=0,acc=0;
  function frame(ts){if(!last)last=ts;acc+=Math.min(.1,(ts-last)/1000);last=ts;while(acc>=STEP){update(STEP);acc-=STEP;}draw();requestAnimationFrame(frame);}
  requestAnimationFrame(frame);

  document.querySelectorAll('.dir').forEach(b=>{const d=b.dataset.dir;b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture?.(e.pointerId);queueDirection(d);});});
  let touch=null;
  canvas.addEventListener('pointerdown',e=>{unlockAudio();touch={x:e.clientX,y:e.clientY};canvas.setPointerCapture?.(e.pointerId);});
  canvas.addEventListener('pointermove',e=>{if(!touch)return;const dx=e.clientX-touch.x,dy=e.clientY-touch.y;if(Math.max(Math.abs(dx),Math.abs(dy))>24){queueDirection(Math.abs(dx)>Math.abs(dy)?(dx>0?'right':'left'):(dy>0?'down':'up'));touch={x:e.clientX,y:e.clientY};}});
  canvas.addEventListener('pointerup',()=>{touch=null;if(mode==='gameover')newGame();if(mode==='ready')startPlay();});
  function togglePause(){unlockAudio();if(mode==='gameover'){newGame();startPlay();return;}if(mode==='ready'){startPlay();return;}paused=!paused;ui.pause.innerHTML=paused?'▶ <span>RESUME</span>':'Ⅱ <span>PAUSE</span>';ui.pause.setAttribute('aria-label',paused?'Resume game':'Pause game');}
  ui.pause.addEventListener('pointerdown',e=>{e.preventDefault();togglePause();});
  ui.mute.addEventListener('pointerdown',e=>{e.preventDefault();muted=!muted;ui.mute.innerHTML=muted?'♩ <span>MUTED</span>':'♫ <span>SOUND</span>';ui.mute.setAttribute('aria-label',muted?'Enable audio':'Mute audio');unlockAudio();});
  window.addEventListener('keydown',e=>{
    const key=e.key.toLowerCase(), map={arrowleft:'left',a:'left',arrowright:'right',d:'right',arrowup:'up',w:'up',arrowdown:'down',s:'down'};
    if(map[key]){e.preventDefault();queueDirection(map[key]);}
    else if(key===' '){e.preventDefault();togglePause();}
    else if(key==='escape')togglePause();
  });
  window.addEventListener('pointerdown',unlockAudio,{once:true});
  window.addEventListener('blur',()=>{if(mode!=='gameover')paused=true;});

  window.__pac = { get state(){const state=paused?'paused':mode;return {score,lives,level,pac:{x:pac.x,y:pac.y},mode:state,state};} };
  updateHud();showToast('READY!', 'TAP OR PRESS SPACE');
})();
