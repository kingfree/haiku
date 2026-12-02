const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
const titles={home:'同步与备份',account:'同步账户',export:'导出备份',preview:'备份预览',bind:'更换绑定的 Gist'};
const stack=['home'];let authorized=true,bound=true,alternate=false,lastSync='今天 09:41';
function render(){const page=stack.at(-1);all('[data-page]').forEach(n=>n.hidden=n.dataset.page!==page);$('#back').hidden=stack.length===1;$('#lead').hidden=stack.length!==1;$('#title').textContent=titles[page];$('main').scrollTop=0;$('#notice').textContent='';}
function openPage(page){if(page==='export')$('#include').removeAttribute('checked');stack.push(page);render();}
function back(){stack.pop();render();}
function home(msg){stack.splice(1);render();$('#notice').textContent=msg;}
function syncState(){all('.status strong').forEach(n=>n.textContent=authorized&&bound?'同步已开启':'未连接 GitHub');all('[data-last]').forEach(n=>n.textContent=lastSync);all('[data-action="sync"]').forEach(n=>n.textContent=authorized?'立即同步':'连接示例账户');all('.field').forEach(row=>{const label=row.firstElementChild.textContent;if(label==='GitHub 账户')row.lastElementChild.textContent=authorized?'haiku-demo':'未连接';if(label==='当前 Gist')row.lastElementChild.textContent=bound?(alternate?'示例私密 Gist B':'示例私密 Gist'):'尚未绑定';});all('[data-action="account"] small').forEach(n=>n.textContent=authorized?'GitHub · haiku-demo':'未连接 GitHub');for(const op of ['bind','pat','disconnect'])$(`[data-action="${op}"]`).hidden=op==='disconnect'?(!bound&&!authorized):!authorized;}
$('#back').onclick=back;
const prompts={restore:['覆盖本机数据？','现有设置、歌单、来源与插件将被替换。恢复前会自动创建安全备份。','确认覆盖'],pat:['清除 PAT？','保留当前 Gist 绑定。','清除 PAT'],disconnect:['断开同步？','清除本机 PAT 和 Gist 绑定，本地歌单与远端 Gist 均会保留。','断开同步']};let pending;
function ask(key){pending=key;const [title,note,action]=prompts[key];$('dialog h3').textContent=title;$('dialog p').textContent=note;$('#yes').textContent=action;$('dialog').showModal();}
$('#no').onclick=()=>$('dialog').close();$('#yes').onclick=()=>{$('dialog').close();if(pending==='restore'){home('示例恢复完成，已演示恢复前安全备份。');return;}authorized=false;if(pending==='disconnect'){bound=false;lastSync='尚未同步';}syncState();home(pending==='pat'?'示例 PAT 已清除，Gist 绑定保留。':'示例账户已断开同步。');};
all('[data-action]').forEach(btn=>btn.onclick=()=>{const a=btn.dataset.action;if(titles[a]){openPage(a);return;}if(prompts[a]){ask(a);return;}if(a==='sync'){authorized=true;bound=true;lastSync='刚刚';syncState();$('#notice').textContent='示例同步完成。';}if(a==='export-done')home('导出预览完成。');if(a==='bind-done'){alternate=true;bound=true;syncState();back();$('#notice').textContent='示例 Gist 已绑定。';}});
$('#tabs')?.addEventListener('change',e=>{$('#syncTab').hidden=e.detail.value!=='sync';$('#backupTab').hidden=e.detail.value!=='backup';$('#notice').textContent='';});
