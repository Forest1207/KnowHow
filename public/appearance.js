(() => {
 const $=s=>document.querySelector(s), key='zhiyu-chat-appearance-v1', media=matchMedia('(prefers-color-scheme: dark)'), mobile=matchMedia('(max-width: 760px)');
 let theme='system';try{const saved=localStorage.getItem(key);if(['system','light','dark'].includes(saved))theme=saved}catch{}
 function apply(){document.documentElement.dataset.theme=theme==='system'?(media.matches?'dark':'light'):theme;$('#themeSelect').value=theme}
 $('#themeSelect').onchange=e=>{theme=e.target.value;apply();try{localStorage.setItem(key,theme);$('#appearanceStorage').hidden=true}catch{$('#appearanceStorage').textContent='当前浏览器无法记住外观设置';$('#appearanceStorage').hidden=false}};
 media.addEventListener('change',apply);apply();
 function sync(){const open=mobile.matches?document.body.classList.contains('sidebar-open'):!document.body.classList.contains('sidebar-collapsed');$('#sidebar').inert=!open;$('#menuToggle').setAttribute('aria-expanded',String(open));$('#sidebarShade').hidden=!mobile.matches||!open}
 function closeMobile(){if(mobile.matches){document.body.classList.remove('sidebar-open');sync()}}
 window.closeMobileSidebar=closeMobile;
 $('#menuToggle').onclick=()=>{if(mobile.matches)document.body.classList.toggle('sidebar-open');else document.body.classList.toggle('sidebar-collapsed');sync()};
 $('#closeSidebar').onclick=()=>{if(mobile.matches)document.body.classList.remove('sidebar-open');else document.body.classList.add('sidebar-collapsed');sync();$('#menuToggle').focus()};
 $('#sidebarShade').onclick=closeMobile;mobile.addEventListener('change',()=>{document.body.classList.remove('sidebar-open');sync()});sync();
 function closeAccount(){ $('#accountMenu').hidden=true;$('#accountButton').setAttribute('aria-expanded','false') }
 $('#accountButton').onclick=()=>{const open=$('#accountMenu').hidden;$('#accountMenu').hidden=!open;$('#accountButton').setAttribute('aria-expanded',String(open));if(open)$('#openSettings').focus()};
 document.addEventListener('click',e=>{if(!e.target.closest('.account-area'))closeAccount()});
 function openSettings(panel){closeAccount();if(typeof panel==='string')selectSettingsPanel(panel);if(!$('#settings').open)$('#settings').showModal()}
 window.openSettingsPanel=openSettings;
 $('#openSettings').onclick=()=>openSettings();$('#closeSettings').onclick=()=>$('#settings').close();
 $('#settings').addEventListener('click',e=>{if(e.target===$('#settings')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close()}});
 function selectSettingsPanel(panel){document.querySelectorAll('[data-setting]').forEach(x=>{const active=x.dataset.setting===panel;x.classList.toggle('active',active);x.setAttribute('aria-current',active?'page':'false')});document.querySelectorAll('[data-panel]').forEach(x=>x.hidden=x.dataset.panel!==panel);if(panel==='ai')window.loadAIProviders?.()}
 document.querySelectorAll('[data-setting]').forEach(b=>b.onclick=()=>selectSettingsPanel(b.dataset.setting));
 $('#connectionsAI').onclick=()=>selectSettingsPanel('ai');
 $('#settingsBackup').onclick=()=>{$('#settings').close();$('#backup').showModal()};$('#backupBtn').addEventListener('click',closeAccount);
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeAccount();closeMobile()}});
})();
