async function loadLang(l){
  const res = await fetch('i18n/' + l + '.json');
  const d = await res.json();
  document.querySelectorAll('[data-i18n]').forEach(el=>{
    const v = el.getAttribute('data-i18n').split('.').reduce((o,k)=> o ? o[k] : null, d);
    if(v) el.innerHTML = v;
  });
  document.documentElement.lang = l;
  localStorage.setItem('3pt-lang', l);
  document.querySelectorAll('[data-set-lang]').forEach(b=>{
    const on = b.dataset.setLang === l;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on);
  });
  if(window.restartHeroRotation) window.restartHeroRotation();
}
function initI18n(){
  const saved = localStorage.getItem('3pt-lang') || 'en';
  document.querySelectorAll('[data-set-lang]').forEach(b=>{
    b.addEventListener('click', ()=> loadLang(b.dataset.setLang));
  });
  loadLang(saved);
}
document.addEventListener('DOMContentLoaded', initI18n);
