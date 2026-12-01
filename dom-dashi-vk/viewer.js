import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const $ = id => document.getElementById(id);
const stages = {house:'Дом',cabinet:'Шкаф',floor:'Пол',bath:'Ванная',outlet:'Выпуск'};
const stageNames = {house:'Дом целиком',cabinet:'Технический шкаф',floor:'Трасса в перекрытии',bath:'Ванная комната',outlet:'Выпуск под инсталляцией'};
const directions = {house:[1,.85,1.15],cabinet:[.34,.19,1],floor:[.84,.85,1],bath:[.75,.65,.95],outlet:[.88,.45,1]};
const systems = {'В1':['Холодная вода','#176b9b'],'Т3':['Горячая вода','#b94d38'],'К1':['Канализация','#96652c']};
const groups = {
  equipment:['Оборудование',['equipment','fixture']], collector:['Гребёнки',['collector']],
  casing:['Корпуса шкафов',['casing']],doors:['Дверцы',['doors']], insulation:['Изоляция труб',['insulation']],
  floor:['Панели настила',['floor']],frame:['Рёбра и обвязка',['frame']],foundation:['Сваи и опоры',['foundation']],
  wall:['Стены и перегородки',['wall']],cladding:['Внутренняя обшивка',['cladding']],shell:['Фасады и кровля',['shell']]
};
const engineering = new Set(['pipe','fitting','collector','insulation']);
const groupNames = {pipe:'Трубопровод',fitting:'Соединительная деталь',collector:'Распределительная гребёнка',equipment:'Оборудование',fixture:'Сантехнический прибор',casing:'Корпус шкафа',doors:'Дверца',floor:'Настил',frame:'Каркас',wall:'Стена',foundation:'Основание',shell:'Наружная оболочка',cladding:'Внутренняя обшивка',insulation:'Теплоизоляция'};
const equipment = {
  tub:['Ванна',['B1','T1','K-TUB']],basin:['Умывальник',['B2','T2','K-BASIN']],wc:['Инсталляция',['B3','K-WC']],sink:['Кухонная мойка',['B4','T4','K-SINK']],washer:['Стиральная машина',['B5','K-WM']],dish:['Посудомоечная машина',['B4','K-DW']],filter:['Ввод и фильтр',['B0']],boiler:['Водонагреватель',['HW','K-RELIEF']],manifold:['Гребёнки',['MAN-C','MAN-H']],vent:['Вентиляция канализации',['K-VENT']]
};
const labels = {B1:'Х1 · вода к ванне',T1:'Г1 · вода к ванне',B2:'Х2 · вода к умывальнику',T2:'Г2 · вода к умывальнику',B3:'Х3 · вода к бачку',B4:'Х4 · вода к мойке и ПММ',T4:'Г4 · вода к мойке',B5:'Х5 · вода к стиральной машине',B0:'Ввод воды',HW:'Подача к бойлеру','MAN-C':'Гребёнка ХВС','MAN-H':'Гребёнка ГВС','K-TUB':'Слив ванны','K-BASIN':'Слив умывальника','K-WC':'Выпуск унитаза','K-SINK':'Слив мойки','K-WM':'Слив стиральной машины','K-DW':'Слив посудомоечной машины','K-RELIEF':'Сброс бойлера','K-VENT':'Вентиляция'};
const swatches={pipe:'#657e89',fitting:'#54727e',collector:'#607880',insulation:'#99a8a6',fixture:'#c4d2d6',equipment:'#b4c6cc',casing:'#9eaeb0',doors:'#acb9bb',floor:'#b4a691',frame:'#ad9479',foundation:'#919c9e',wall:'#c0b9a7',shell:'#a8b7b9'};
const nets = new Set(Object.keys(systems));
let mode='engineering',alpha=.10;
let stage='cabinet',device='',route='',top=false,cutAxis='',reverse=false,sectionPlane=null,chosen=null,manifest,loaded=false;
const layerSet=new Set(), entries=[],pickMesh=[],meshEntry=new WeakMap(), mats=new Map(),routeCodes=new Set();
let scene,camera,renderer,controls,clipBox,renderQueued=false,areaPlanes=[],dimsOn=window.innerWidth>720;
const callouts=[];
const ray=new THREE.Raycaster(),host=$('canvas-host');
function mappedBox(raw){return new THREE.Box3(new THREE.Vector3(...raw[0]),new THREE.Vector3(...raw[1]));}
function status(s){$('status').textContent=s;$('status').hidden=!s;}
function signedMm(mm){if(!Number.isFinite(mm))return '—';const v=Math.round(mm);return v===0?'±0 мм':(v>0?'+':'−')+Math.abs(v).toLocaleString('ru-RU')+' мм';}
function coordsBox(raw){return Array.isArray(raw)&&raw.length===2&&raw.every(a=>Array.isArray(a)&&a.length===3&&a.every(Number.isFinite));}
function bboxFor(list){const b=new THREE.Box3();for(const e of list){if(coordsBox(e.data.box))b.union(mappedBox(e.data.box));}return b;}
function stageExtent(){const raw=manifest?.scenes?.[stage]?.box;if(!coordsBox(raw))return null;const b=mappedBox(raw);if(stage==='outlet'){b.intersect(new THREE.Box3(new THREE.Vector3(-.69,-.62,-.31),new THREE.Vector3(.69,.46,.43)));}return b;}
function regionClip(){areaPlanes=[];if(loaded&&!device&&stage!=='house'){const b=stageExtent();if(b)for(const axis of ['x','y','z'])for(const sign of [1,-1]){const n=new THREE.Vector3();n[axis]=sign;areaPlanes.push(new THREE.Plane(n,sign>0?-b.min[axis]+.003:b.max[axis]+.003));}}renderer.clippingPlanes=sectionPlane?[...areaPlanes,sectionPlane]:areaPlanes;}
function currentBox(){
 if(device&&stage!=='house'){const b=bboxFor(entries.filter(e=>matched(e.data)&&engineering.has(e.data.group)&&e.shown));if(!b.isEmpty())return b;}
 const b=stageExtent();if(b)return b;
 return bboxFor(entries.filter(e=>e.shown));
}
function draw(){if(renderQueued||!renderer)return;renderQueued=true;requestAnimationFrame(()=>{renderQueued=false;controls?.update();renderer.render(scene,camera);scaleBar();placeLabels();});}
function fit(raw,direction){
 if(!camera||!controls||!raw||raw.isEmpty())return;
 const target=raw.getCenter(new THREE.Vector3()),dims=raw.getSize(new THREE.Vector3());
 const dir=new THREE.Vector3(...direction).normalize(),distance=Math.max(dims.length()*2.2,1.4);
 controls.target.copy(target);camera.up.set(0,top?0:1,top?-1:0);camera.position.copy(target).addScaledVector(dir,distance);camera.lookAt(target);camera.updateMatrixWorld(true);
 let halfW=0,halfH=0;const rotation=camera.quaternion.clone().invert();
 for(const x of [raw.min.x,raw.max.x])for(const y of [raw.min.y,raw.max.y])for(const z of [raw.min.z,raw.max.z]){
  const p=new THREE.Vector3(x,y,z).sub(target).applyQuaternion(rotation);halfW=Math.max(halfW,Math.abs(p.x));halfH=Math.max(halfH,Math.abs(p.y));
 }
 const aspect=host.clientWidth/Math.max(1,host.clientHeight),h=Math.max(.07,halfH,halfW/aspect)*(stage==='cabinet'&&!device?1.09:1.16);
 camera.zoom=1;camera.left=-h*aspect;camera.right=h*aspect;camera.top=h;camera.bottom=-h;camera.near=.001;camera.far=Math.max(160,distance*6);
 camera.updateProjectionMatrix();controls.update();draw();
}
function home(){if(!loaded)return;fit(currentBox(),top?[0,1,0]:directions[stage]);}
function scaleBar(){
 if(!camera||!host.clientWidth)return;const worldPerPx=(camera.right-camera.left)/camera.zoom/host.clientWidth,m=worldPerPx*90;
 const base=10**Math.floor(Math.log10(Math.max(.00001,m)));const num=([5,2,1].find(i=>i*base<=m)||1)*base;
 $('scale').firstElementChild.textContent=num>=1?num.toLocaleString('ru-RU')+' м':Math.round(num*1000)+' мм';$('scale').lastElementChild.style.width=Math.max(1,num/worldPerPx)+'px';
}
function mat(key,color,opacity){
 const id=key+'|'+color+'|'+opacity;if(!mats.has(id)){
  const material=new THREE.MeshLambertMaterial({color,opacity,transparent:opacity<1,depthWrite:opacity>=.99,side:opacity<1?THREE.FrontSide:THREE.DoubleSide});material.forceSinglePass=true;
  mats.set(id,material);
 }
 return mats.get(id);
}
function sysOf(d){return d.system==='B1'?'В1':d.system==='T3'?'Т3':d.system==='K1'?'К1':d.system;}
function codes(d){return Array.from(new Set([...(Array.isArray(d.routes)?d.routes:[]),d.route].filter(v=>typeof v==='string'&&v)));}
function matched(d){const sought=route?[route]:(equipment[device]?.[1]||[]);return codes(d).some(k=>sought.includes(k));}
function groupSwitch(k){return Object.keys(groups).find(g=>groups[g][1].includes(k));}
function inStage(d){return stage==='house'||d.scenes?.includes(stage);}
// Draw repeated native profiles together. Picking keeps each source solid and its Rhino identity.
const batches=new Map(), renderRoot=new THREE.Group();
function flatten(items,material){
 let nv=0,ni=0;
 for(const mesh of items){const g=mesh.geometry;nv+=g.attributes.position.count;ni+=g.index?.count||g.attributes.position.count;}
 const xyz=new Float32Array(3*nv),normals=new Float32Array(3*nv),indices=nv>65535?new Uint32Array(ni):new Uint16Array(ni);
 let off=0,ptr=0;const vec=new THREE.Vector3(),nmat=new THREE.Matrix3();
 for(const mesh of items){
  const g=mesh.geometry,P=g.attributes.position,N=g.attributes.normal,ix=g.index;
  nmat.getNormalMatrix(mesh.matrixWorld);
  const reverse=mesh.matrixWorld.determinant()<0;
  for(let i=0;i<P.count;i++){vec.fromBufferAttribute(P,i).applyMatrix4(mesh.matrixWorld).toArray(xyz,(off+i)*3);if(N)vec.fromBufferAttribute(N,i).applyNormalMatrix(nmat).toArray(normals,(off+i)*3);}
  const count=ix?.count||P.count;
  for(let i=0;i<count;i++){const j=reverse?(i%3===1?i+1:i%3===2?i-1:i):i;indices[ptr++]=off+(ix?ix.getX(j):j);}
  off+=P.count;
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.BufferAttribute(xyz,3));g.setAttribute('normal',new THREE.BufferAttribute(normals,3));g.setIndex(new THREE.BufferAttribute(indices,1));g.computeBoundingSphere();
 const mesh=new THREE.Mesh(g,material);mesh.userData.ownedGeometry=true;return mesh;
}
function release(list){for(const x of list||[]){renderRoot.remove(x);if(x.userData.ownedGeometry)x.geometry.dispose();if(x.isInstancedMesh)x.dispose();}}
function rebatch(){
 const buckets=new Map();
 for(const e of entries){if(!e.shown)continue;for(const m of e.meshes){const material=m.material;if(!buckets.has(material))buckets.set(material,[]);buckets.get(material).push(m);}}
 for(const [k,v] of batches){if(!buckets.has(k)){release(v.draws);batches.delete(k);}}
 for(const [material,items] of buckets){
  let old=batches.get(material);if(old&&items.length===old.sources.length&&items.every((m,i)=>m===old.sources[i]))continue;
  if(old)release(old.draws);const byGeom=new Map(),singles=[],draws=[];
  for(const src of items){const geom=src.geometry;if(!byGeom.has(geom))byGeom.set(geom,[]);byGeom.get(geom).push(src);}
  for(const [geom,list] of byGeom){
   if(list.length<6||list.some(m=>m.matrixWorld.determinant()<0)){singles.push(...list);continue;}
   const m=new THREE.InstancedMesh(geom,material,list.length);list.forEach((v,i)=>m.setMatrixAt(i,v.matrixWorld));m.computeBoundingSphere();draws.push(m);
  }
  if(singles.length===1){const src=singles[0],x=new THREE.Mesh(src.geometry,material);x.matrixAutoUpdate=false;x.matrix.copy(src.matrixWorld);draws.push(x);}
  else if(singles.length)draws.push(flatten(singles,material));
  for(const m of draws){m.renderOrder=items[0].renderOrder;renderRoot.add(m);}
  batches.set(material,{sources:items,draws});
 }
}
function refresh(){
 if(!loaded)return;
 const runBox=device?bboxFor(entries.filter(e=>matched(e.data)&&engineering.has(e.data.group))).expandByScalar(.24):null;
 for(const e of entries){
  const d=e.data,g=d.group,sys=sysOf(d),geom=engineering.has(g),sw=groupSwitch(g),selected=chosen===e;
  const hit=matched(d),inLocal=inStage(d);
  const structure=['wall','shell','cladding','floor','casing','doors','frame','foundation'].includes(g);
  let on=inLocal || (device&&hit) || (device&&structure&&runBox&&!runBox.isEmpty()&&coordsBox(d.box)&&runBox.intersectsBox(mappedBox(d.box)));
  if(sw&&!layerSet.has(sw))on=false;
  if(systems[sys]&&!nets.has(sys))on=false;
  if(device&&geom&&!hit)on=false;
  e.shown=!!on;if(!e.shown&&selected){chosen=null;}
  let opacity=1;
  if(structure){
   const ratio={wall:.39,shell:.38,cladding:.34,floor:.78,casing:.84,doors:.53,frame:1.0,foundation:1.25}[g]||1;
   opacity=alpha>=.995?1:Math.min(.95,Math.max(.012,alpha*ratio));
  }
  if(['fixture','equipment'].includes(g))opacity=mode==='engineering'?.29:.83;
  if(g==='insulation')opacity=.23;
  if(device&&!geom&&!hit&&mode==='engineering')opacity*=.72;
  let col=systems[sys]&&geom?systems[sys][1]:(swatches[g]||'#95a7ae');
  if(mode==='construction'&&structure&&/^#[a-f0-9]{6}$/i.test(d.color||''))col=d.color;
  if(mode==='construction'&&geom&&!device&&!selected)opacity=g==='insulation'?.10:.30;
  if(selected){col='#e47e13';opacity=1;}
  const material=mat(g,col,opacity);
  for(const mesh of e.meshes){mesh.visible=e.shown;mesh.material=material;mesh.renderOrder=opacity<.99?(g==='insulation'?3:1):0;}
 }
 if(!chosen)$('info').hidden=true;rebatch();chooseLabels();regionClip();
 const noItems=!entries.some(e=>e.shown&&(!device||matched(e.data)));
 status(noItems?'В выбранных слоях нет деталей. Включите сеть или сбросьте маршрут.':'');
 $('current').textContent=route?labels[route]||route:device?equipment[device][0]:stageNames[stage];draw();
}
function resetPicked(){chosen=null;$('info').hidden=true;}
function axisReadout(d,p){
 const rows=Array.isArray(d.axis)?d.axis:[];if(rows.length<2)return [];
 const curve=rows.filter(q=>Array.isArray(q)&&q.length===3&&q.every(Number.isFinite)).map(q=>new THREE.Vector3(...q));if(curve.length<2)return [];
 let best=Infinity,at=null,length=0;const line=new THREE.Line3(),nearest=new THREE.Vector3();
 for(let i=1;i<curve.length;i++){
  const a=curve[i-1],b=curve[i],seg=a.distanceTo(b);if(seg<.000001)continue;length+=seg;
  if(!p)continue;line.set(a,b);line.closestPointToPoint(p,true,nearest);const gap=p.distanceToSquared(nearest);
  if(gap<best){best=gap;at=nearest.y;}
 }
 if(length<=0)return [];const out=[];if(at!==null)out.push(['Ось трубы у точки',signedMm(at*1000)]);
 const a=curve[0],b=curve[curve.length-1],span=Math.hypot(a.x-b.x,a.z-b.z);
 if(sysOf(d)==='К1'&&span>.20&&Math.abs(length-a.distanceTo(b))<.001&&Math.abs(a.y-b.y)/span<.20){
  out.push(['Падение', (Math.abs(a.y-b.y)*1000/span).toLocaleString('ru-RU',{maximumFractionDigits:1})+' мм/м']);
 }
 return out;
}
function materialName(d){const m=d.material||'';if(!m||/preview|^vk[- ]|^ВК\s*•/i.test(m))return '';return m;}
function condition(d){
 const n=d.name||'',l=d.layer||'',mk=d.mark||'';
 if(/редукци|переход DN110\/50|115725/i.test(n+' '+(d.sku||''))&&/К1|Редукци|Узел/i.test([l,sysOf(d)].join(' ')))return 'Между осью раструба и лежаком 1,28°. До монтажа подтвердить допустимую посадку или подобрать фасонную часть.';
 if(/Узел::Подводы/.test(l)&&/Умывальник|Ванна/i.test(n))return 'Две боковые ветви Ø50 пересекают три пары щёк рёбер. Раскрой выполняют после согласования узла усиления.';
 if(/вентиляц|фанов/i.test(n)||mk==='КШ-16')return 'Ветвь в шкафу подключена к лежаку. Диаметр вентиляции основного стояка и проход через кровлю требуют согласования.';
 if(/Вертикальный выпуск DN110|Наружный выпуск/i.test(n))return 'Подключение снаружи привязать после получения отметки входа в септик и длины наружной трассы.';
 if(/головк.*фильтр|фильтр.*головк|угольный фильтр 1252|фильтр.*к тройнику/i.test(n)||/CW-CF/.test(mk))return 'Габариты и присоединения головки сверить с паспортом выбранной колонны.';
 if(/предохранительный клапан бойлера|Thermex.*патрубок|подключение бойлера|водонагреват.*клапан/i.test(n)||/CW-WH/.test(mk))return 'Присоединение группы безопасности и пропускную способность сброса сверить с паспортом водонагревателя и клапана.';
 return '';
}
function displayPart(e,p){
 chosen=e;const d=e.data;const sy=sysOf(d);
 $('info').style.setProperty('--part',systems[sy]?.[1]||'#627b85');
 $('info').hidden=false;$('part-group').textContent=[systems[sy]?.[0],groupNames[d.group]].filter(Boolean).join(' · ');
 $('part-name').textContent=d.name||d.mark||groupNames[d.group]||'Деталь';const cs=codes(d);
 const rs=[...new Set(cs.map(v=>labels[v]).filter(Boolean))];$('part-route').textContent=rs.length<=2?rs.join(' / '):'Общая ветвь · '+rs.length+' подключений';
 const message=condition(d);$('condition').textContent=message;$('condition').hidden=!message;
 const values=[['Низ детали',signedMm(d.zMin)],['Верх детали',signedMm(d.zMax)]];if(p)values.unshift(['Отметка выбранной точки',signedMm(p.y*1000)]);
 values.push(...axisReadout(d,p));
 const material=materialName(d);if(material||mode==='construction')values.push(['Материал в модели',material||'Не указан']);
 if(mode==='construction'&&d.layer)values.push(['Слой',d.layer.replaceAll('::',' / ')]);
 if(d.mark)values.push(['Марка',d.mark]);
 if(d.sku)values.push(['Артикул',d.sku]);
 const dl=$('readout');dl.replaceChildren();for(const [a,b] of values){const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=a;dd.textContent=b;dl.append(dt,dd);}
 refresh();
}
function pick(evt){
 if(!loaded)return;const r=host.getBoundingClientRect();
 const p=new THREE.Vector2((evt.clientX-r.left)/r.width*2-1,1-(evt.clientY-r.top)/r.height*2);ray.setFromCamera(p,camera);
 const hits=ray.intersectObjects(pickMesh.filter(m=>m.visible),false).filter(h=>meshEntry.get(h.object)?.shown&&renderer.clippingPlanes.every(plane=>plane.distanceToPoint(h.point)>=-.0005));
 // Inspection through translucent shells picks a solid service pipe first.
 const stop=hits.findIndex(h=>h.object.material.opacity>=.99),inspect=stop<0?hits:hits.slice(0,stop+1);
 const h=(mode==='construction'?inspect.find(x=>['floor','frame','foundation','wall','shell','cladding','casing','doors'].includes(meshEntry.get(x.object).data.group)):null)||inspect.find(x=>engineering.has(meshEntry.get(x.object).data.group)&&meshEntry.get(x.object).data.group!=='insulation')||inspect[0];
 if(h)displayPart(meshEntry.get(h.object),h.point);else{resetPicked();refresh();}
}
function configureCut(reset=false){
 cutAxis=$('cut').value;const bar=$('offset');document.querySelector('.cut-values').hidden=!cutAxis;
 if(!loaded)return;
 if(!cutAxis){sectionPlane=null;regionClip();draw();return;}
 if(reset||!clipBox){clipBox=currentBox();bar.value='500';reverse=false;}
 const lo=clipBox.min[cutAxis],hi=clipBox.max[cutAxis],v=lo+(hi-lo)*Number(bar.value)/1000;
 const n=new THREE.Vector3();n[cutAxis]=reverse?1:-1;sectionPlane=new THREE.Plane(n,reverse?-v:v);regionClip();
 $('cut-label').textContent=cutAxis==='y'?'Отметка сечения':'От ближней грани вида';
 $('cut-measure').textContent=cutAxis==='y'?signedMm(v*1000):Math.round((v-lo)*1000).toLocaleString('ru-RU')+' мм';
 draw();
}
function toggleControl(parent,id,label,checked,callback,sys=''){
 const row=document.createElement('label');row.className='row';const input=document.createElement('input');input.type='checkbox';input.id=id;input.checked=checked;input.addEventListener('change',()=>callback(input.checked));row.append(input);
 if(sys){const sw=document.createElement('span');sw.className='line-key';sw.style.setProperty('--swatch',systems[sys][1]);row.append(sw);}
 row.append(document.createTextNode(label));if(sys){const t=document.createElement('span');t.className='sys-code';t.textContent=sys;row.append(t);}$(parent).append(row);
}
function setDevice(key,code=''){
 device=key;route=code;$('fixture').value=key;$('reset-route').hidden=!key;const list=$('route-types');list.replaceChildren();
 if(key){
  const available=equipment[key][1].filter(k=>routeCodes.has(k));
  for(const k of available){
   const b=document.createElement('button');b.className='route-line';b.textContent=labels[k]||k;b.setAttribute('aria-pressed',String(k===code));
   b.onclick=()=>setDevice(key,k===route?'':k);list.append(b);
  }
  for(const s of Object.keys(systems)){nets.add(s);$('net-'+s).checked=true;}
  if(['manifold','boiler','filter'].includes(key)){layerSet.add('collector');$('layer-collector').checked=true;}
 }
 resetPicked();refresh();home();configureCut(true);
}
function setMode(m){
 mode=m;alpha=m==='engineering'?.10:1;$('mode-eng').setAttribute('aria-pressed',String(m==='engineering'));$('mode-con').setAttribute('aria-pressed',String(m==='construction'));$('transparency').value=String(Math.round(alpha*100));$('alpha').textContent=Math.round(alpha*100)+' %';
 for(const g of Object.keys(groups)){if(g!=='insulation')layerSet.add(g);$('layer-'+g).checked=layerSet.has(g);}
 resetPicked();refresh();
}
function switchStage(k){
 stage=k;top=false;$('plan').textContent='План';for(const b of $('scenes').children)b.setAttribute('aria-pressed',String(b.dataset.stage===k));
 layerSet.clear();for(const g of Object.keys(groups))if(g!=='insulation')layerSet.add(g);for(const g of Object.keys(groups))$('layer-'+g).checked=layerSet.has(g);
 for(const s of Object.keys(systems)){nets.add(s);$('net-'+s).checked=true;}
 $('cut').value='';configureCut();setDevice('');$('panel').classList.remove('mobile-open');$('settings').setAttribute('aria-expanded','false');
}
const landmarks={
 cabinet:[['ХВС · гребёнка',d=>/^ХВС.*3 выход.*корпус/i.test(d.name)],['ГВС · гребёнка',d=>/^ГВС.*корпус/i.test(d.name)],['Стояк мойки',d=>d.mark==='КШ-01'||d.name?.startsWith('КШ-01')]],
 outlet:[['Пятерник',d=>d.name?.startsWith('Пятерник DN')],['Низ выпуска',d=>d.name?.startsWith('Вертикальный выпуск DN110'),'min']],
 bath:[['Ванна · отвод',d=>d.name?.includes('Ванна · подъём')],['Умывальник · отвод',d=>d.name?.includes('Умывальник · подъём')]],
 floor:[['Лежак Ø50',d=>d.name?.includes('лежак • HTsafeEM')],['Ввод воды',d=>d.mark==='B0'||d.name?.includes('Ввод скважины')]], house:[]
};
function chooseLabels(){
 callouts.length=0;const overlay=$('labels');overlay.replaceChildren();if(!dimsOn||!loaded||device||chosen)return;
 const svgNS='http://www.w3.org/2000/svg';
 for(const [text,fn,ext='max'] of (landmarks[stage]||[])){const e=entries.find(x=>x.shown&&fn(x.data));if(!e)continue;
  const d=e.data,mm=ext==='max'?d.zMax:d.zMin;if(!coordsBox(d.box)||!Number.isFinite(mm))continue;
  const loc=mappedBox(d.box).getCenter(new THREE.Vector3());loc.y=mm*.001;
  const svg=document.createElementNS(svgNS,'svg'),ln=document.createElementNS(svgNS,'path'),dot=document.createElementNS(svgNS,'circle');
  const label=document.createElement('span');label.className='callout';const strong=document.createElement('b'),num=document.createElement('small');strong.textContent=text;num.textContent=(ext==='max'?'верх ':'низ ')+signedMm(mm);label.append(strong,num);svg.append(ln,dot);overlay.append(svg,label);dot.setAttribute('r','2.1');const color=systems[sysOf(d)]?.[1]||'#58717c';svg.style.setProperty('--pin',color);callouts.push({loc,ln,dot,label,svg});
 }
}
function placeLabels(){
 const w=host.clientWidth,h=host.clientHeight,placed=[];let i=0;
 for(const pin of callouts){const p=pin.loc.clone().project(camera),a=(p.x+1)*w/2,b=(1-p.y)*h/2;
  const show=p.z>=-1&&p.z<=1&&a>=5&&a<w-5&&b>12&&b<h-12&&renderer.clippingPlanes.every(q=>q.distanceToPoint(pin.loc)>-.004);
  pin.label.hidden=!show;pin.svg.style.display=show?'':'none';if(!show)continue;
  const lx=pin.label.offsetWidth,ly=pin.label.offsetHeight,side=i++%2?-1:1,span=Math.min(92,w*.14);
  let x=side>0?a+span:a-span-lx,y=b-(side>0?27:4);x=Math.max(9,Math.min(w-lx-9,x));y=Math.max(49,Math.min(h-ly-23,y));
  while(placed.some(q=>x<q.x+q.w+5&&x+lx>q.x-5&&y<q.y+q.h+5&&y+ly>q.y-5)&&y+ly+24<h)y+=ly+5;
  placed.push({x,y,w:lx,h:ly});pin.label.style.transform='translate('+x+'px,'+y+'px)';const tx=(x>a?x:x+lx),ty=y+ly/2;
  pin.ln.setAttribute('d','M'+a+' '+b+' L'+(tx+side*-6)+' '+ty+' L'+tx+' '+ty);pin.dot.setAttribute('cx',a);pin.dot.setAttribute('cy',b);
 }
}
function detailLink(){
 const u=new URL(location.href);u.search='';u.hash='';u.searchParams.set('view',stage);
 if(mode==='construction')u.searchParams.set('mode',mode);if(device)u.searchParams.set('fixture',device);if(route)u.searchParams.set('line',route);if(chosen)u.searchParams.set('part',chosen.data.id);return u;
}
function initializeControls(){
 $('share-part').onclick=async()=>{if(!chosen)return;const u=detailLink();try{await navigator.clipboard.writeText(u.href);$('share-part').textContent='Ссылка скопирована';setTimeout(()=>$('share-part').textContent='Ссылка на деталь',1500);}catch{history.replaceState(null,'',u.href);$('share-part').textContent='Ссылка в адресной строке';}};
 $('mode-eng').onclick=()=>setMode('engineering');$('mode-con').onclick=()=>setMode('construction');$('transparency').oninput=e=>{alpha=Number(e.target.value)/100;$('alpha').textContent=e.target.value+' %';refresh();};
 for(const [k,s] of Object.entries(stages)){const b=document.createElement('button');b.dataset.stage=k;b.textContent=s;b.onclick=()=>switchStage(k);$('scenes').append(b);}
 for(const [k,v] of Object.entries(systems))toggleControl('nets','net-'+k,v[0],true,on=>{if(on)nets.add(k);else nets.delete(k);refresh();},k);
 for(const [k,v] of Object.entries(groups))toggleControl('layers','layer-'+k,v[0],false,on=>{if(on)layerSet.add(k);else layerSet.delete(k);refresh();});
 $('dimensions').setAttribute('aria-pressed',String(dimsOn));$('dimensions').onclick=()=>{dimsOn=!dimsOn;$('dimensions').setAttribute('aria-pressed',String(dimsOn));chooseLabels();draw();};
 $('fixture').onchange=e=>setDevice(e.target.value);$('reset-route').onclick=()=>setDevice('');
 $('fit').onclick=home;$('plan').onclick=()=>{top=!top;$('plan').textContent=top?'Объём':'План';home();};
 $('cut').onchange=()=>configureCut(true);$('offset').oninput=()=>configureCut();$('flip').onclick=()=>{reverse=!reverse;configureCut();};
 $('close').onclick=()=>{resetPicked();refresh();};$('part-fit').onclick=()=>{if(chosen)fit(mappedBox(chosen.data.box),top?[0,1,0]:directions[stage]);};
 $('settings').onclick=()=>{const show=$('panel').classList.toggle('mobile-open');$('settings').setAttribute('aria-expanded',String(show));};
 document.addEventListener('keydown',evt=>{if(evt.key==='Escape'){resetPicked();$('panel').classList.remove('mobile-open');$('settings').setAttribute('aria-expanded','false');refresh();}});
}
async function run(){
 initializeControls();switchStage('cabinet');scene=new THREE.Scene();scene.add(renderRoot);camera=new THREE.OrthographicCamera(-1,1,1,-1,.001,160);
 renderer=new THREE.WebGLRenderer({antialias:true,alpha:true,powerPreference:'high-performance'});renderer.setClearColor(0,0);renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.outputColorSpace=THREE.SRGBColorSpace;
 host.append(renderer.domElement);scene.add(new THREE.HemisphereLight(0xf9fcff,0xd3cfc6,1.95));
 const key=new THREE.DirectionalLight(0xffffff,2.1);key.position.set(-4,7,5);scene.add(key);
 const edge=new THREE.DirectionalLight(0xecf5fd,1.1);edge.position.set(6,3,-4);scene.add(edge);
 controls=new OrbitControls(camera,renderer.domElement);controls.minZoom=.12;controls.maxZoom=90;controls.enableDamping=false;controls.screenSpacePanning=true;controls.addEventListener('change',draw);
 let down=null,multi=false;const pointers=new Set();const canvas=renderer.domElement;
 canvas.addEventListener('pointerdown',e=>{pointers.add(e.pointerId);if(pointers.size>1)multi=true;if(!multi)down=[e.clientX,e.clientY];});
 canvas.addEventListener('pointerup',e=>{if(!multi&&down&&e.button===0&&Math.hypot(e.clientX-down[0],e.clientY-down[1])<5)pick(e);pointers.delete(e.pointerId);if(!pointers.size){down=null;multi=false;}});
 canvas.addEventListener('pointercancel',e=>{pointers.delete(e.pointerId);down=null;multi=!!pointers.size;});
 let priorAspect=1;
 new ResizeObserver(()=>{const w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);const aspect=w/h;camera.left*=aspect/priorAspect;camera.right*=aspect/priorAspect;priorAspect=aspect;camera.updateProjectionMatrix();draw();}).observe(host);
 const resp=await fetch('./model.json');if(!resp.ok)throw Error('описание');manifest=await resp.json();
 const ids=new Map(manifest.objects.map(d=>[d.id,d])),mapped=new Map(),assets=(manifest.assets?.length?manifest.assets:[{file:'model.glb'}]).map(x=>typeof x==='string'?x:x.file);const loader=new GLTFLoader();
 for(const d of manifest.objects)for(const c of codes(d))routeCodes.add(c);
 for(const [k,[name,codes]] of Object.entries(equipment))if(codes.some(c=>routeCodes.has(c))){const opt=document.createElement('option');opt.value=k;opt.textContent=name;$('fixture').append(opt);}
 async function loadAsset(file){
  const glb=await loader.loadAsync('./'+file);glb.scene.updateMatrixWorld(true);glb.scene.visible=false;let count=0,totalMeshes=0;
  glb.scene.traverse(mesh=>{
   if(!mesh.isMesh)return;totalMeshes++;let n=mesh;
   while(n&&!ids.has(n.name)&&!ids.has(n.userData?.id))n=n.parent;
   if(!n){mesh.visible=false;return;}
   const d=ids.get(n.name)||ids.get(n.userData.id);
   if(d.asset&&d.asset!==file)throw Error('Несовпадение источника объекта '+d.id);
   if(!mapped.has(d.id)){const entry={data:d,meshes:[],shown:false};entries.push(entry);mapped.set(d.id,entry);}
   const e=mapped.get(d.id);e.meshes.push(mesh);meshEntry.set(mesh,e);pickMesh.push(mesh);count++;
  });
  if(count!==totalMeshes)throw Error('Отсутствует марка геометрии');
 }
 await loadAsset(assets[0]);if(!entries.length)throw Error('Пустая сцена');
 loaded=true;status('');const query=new URLSearchParams(location.search);const start=query.get('view');switchStage(stages[start]?start:'cabinet');
 if(query.get('mode')==='construction')setMode('construction');if(equipment[query.get('fixture')]){const dv=query.get('fixture'),ln=query.get('line');setDevice(dv,equipment[dv][1].includes(ln)?ln:'');}
 if(assets.length>1){$('asset-loading').hidden=false;$('asset-loading').textContent='Загрузка конструкций…';}
 for(let i=1;i<assets.length;i+=2){await Promise.all(assets.slice(i,i+2).map(loadAsset));refresh();}
 if(mapped.size!==ids.size)throw Error('Состав модели не совпадает с перечнем');
 $('asset-loading').hidden=true;document.body.dataset.ready='complete';const id=query.get('part');if(id&&mapped.has(id)){const e=mapped.get(id);const sw=groupSwitch(e.data.group);if(sw){layerSet.add(sw);$('layer-'+sw).checked=true;}refresh();if(e.shown){displayPart(e,null);}}

}
run().catch(e=>{console.error(e);status('Не удалось открыть 3D-модель. Обновите страницу или откройте ссылку в браузере с поддержкой WebGL.');});