const presets=JSON.parse(document.querySelector('#presets').textContent);
const one=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const control=k=>one(`[data-key="${k}"]`);
const signature=n=>n>0?`+${n}`:String(n);
function mark(name){
  all('[data-preset]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.preset===name)));
  if(one('select'))one('select').value=name;
  if(one('[data-summary]'))one('[data-summary]').textContent=control('eq').hasAttribute('checked')?name:'已关闭';
}
let current='流行';
function apply(name){
  current=name; mark(name);
  all('[data-band]').forEach((b,i)=>{let v=presets[name][i]; b.setAttribute('value',v); b.closest('label').querySelector('output').value=signature(v);});
}
function constraints(){
  for(const [toggle,target] of [['mono','width'],['auto','gain']]){
    const off=control(toggle).hasAttribute('checked');control(target).toggleAttribute('disabled',off);control(target).parentElement.classList.toggle('inactive',off);
  }
  mark(current);
}
all('[data-preset]').forEach(b=>b.onclick=()=>apply(b.dataset.preset));
if(one('select'))one('select').onchange=e=>apply(e.target.value);
all('[data-band]').forEach(b=>{const update=e=>{b.closest('label').querySelector('output').value=signature(Number(e.detail.value));current='已调整';mark(current);};b.addEventListener('input',update);b.addEventListener('change',update);});
function readout(k,v){one(`[data-for="${k}"]`).value=k==='width'?v+'%':signature(Number(v))+(k==='gain'?' dB':'');}
for(const k of ['gain','width','balance']){for(const e of ['input','change'])control(k).addEventListener(e,event=>readout(k,event.detail.value));}
for(const k of ['mono','auto','eq'])control(k).addEventListener('change',constraints);
function showEQ(on){one('#rootpanel').hidden=on;one('#eqpanel').hidden=!on;one('[data-back]').hidden=!on;one('.backicon').hidden=on;one('#title').textContent=on?'均衡器':'播放';one('main').scrollTop=0;}
if(one('[data-open]')){one('[data-open]').onclick=()=>showEQ(true);one('[data-back]').onclick=()=>showEQ(false);}
one('[data-reset]').onclick=()=>one('dialog').showModal();one('[data-cancel]').onclick=()=>one('dialog').close();
one('[data-confirm]').onclick=()=>{control('auto').setAttribute('checked','');control('mono').removeAttribute('checked');for(const [k,v] of [['gain',0],['width',100],['balance',0]]){control(k).setAttribute('value',v);readout(k,v);}apply('平坦');constraints();one('dialog').close();};
constraints();
