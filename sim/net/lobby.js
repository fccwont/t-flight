// Main menu > Çok oyunculu: pilot name, then the civil or the military room. onPick('civil' | 'mil')
import { nick, setNick, roomCounts } from './multiplayer.js';

export function openLobby(onPick) {
  document.querySelector('.lobby')?.remove();
  const el = document.createElement('div'); el.className = 'lobby';
  el.innerHTML = '<h3>Çok oyunculu<button title="Kapat">×</button></h3><label>Pilot adı<input maxlength="16" spellcheck="false" placeholder="Pilot"></label>' +
    '<button class="room" data-room="civil"><b>Sivil</b><em></em><span>Yolcu, kargo ve küçük uçaklar. Ateş edilmez.</span></button>' +
    '<button class="room" data-room="mil"><b>Askeri</b><em></em><span>Askeri uçaklar. Oyuncular birbirini vurabilir.</span></button><p></p>';
  if (!document.querySelector('[data-home="f22"]')) el.querySelector('[data-room="mil"]').remove(); // edition without the military aircraft
  const inp = el.querySelector('input'); inp.value = nick();
  const close = () => { clearInterval(t); el.remove(); };
  inp.onkeydown = (e) => e.stopPropagation(); // (flight keys)
  el.querySelector('h3 button').onclick = close;
  for (const b of el.querySelectorAll('.room')) b.onclick = () => { setNick(inp.value.trim()); close(); onPick(b.dataset.room); };
  const poll = async () => {
    if (!el.isConnected || document.getElementById('home').classList.contains('hidden')) return close();
    const c = await roomCounts();
    for (const b of el.querySelectorAll('.room')) { const n = c?.[b.dataset.room]; b.querySelector('em').textContent = c ? `${n} / ${c.max}` : ''; b.disabled = !!c && n >= c.max; }
    el.querySelector('p').textContent = c ? '' : 'Sunucuya şu an ulaşılamıyor. Yine de uçabilirsin, sunucu açılınca kendiliğinden bağlanır.';
  };
  document.getElementById('home').append(el);
  const t = setInterval(poll, 5000); poll();
  (inp.value ? el.querySelector('.room') : inp).focus();
}
